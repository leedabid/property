"""서울·경기 아파트 단지 자료 만들기.

입력(work 폴더의 parquet): tools/fetch.py 로 받은 Overture Maps 자료
고도: Copernicus DEM GLO-30 (work/dem/*.tif)
선택: work/reb.csv (한국부동산원_공동주택 단지 식별정보_기본정보) 와 work/reb.date (기준일) 가 있으면 세대수·준공연도를 붙인다.
     https://www.data.go.kr/data/15106861/fileData.do
출력: data/index.json, data/search.json, data/<구코드>.json
"""
import sys, os, re, json, math, hashlib, collections, datetime
import numpy as np, shapely, pyarrow.parquet as pq, pyarrow.compute as pc
from shapely import ops

W, OUT = sys.argv[1], sys.argv[2]
RELEASE = '2026-12-16.0'
LAT0 = 37.5
KX, KY = 111320 * math.cos(math.radians(LAT0)), 110990  # 도 → m (거리 오차 약 1% 이내)

def table(n, cols=None, cls=None):
    t = pq.read_table(f'{W}/{n}.parquet', columns=cols)
    if cls: t = t.filter(pc.is_in(t['class'], value_set=__import__('pyarrow').array(cls)))
    return t.to_pylist()
def nm(x):
    v = (x['names'] or {})
    return (dict(v.get('common') or []).get('ko') or v.get('primary') or '').strip()
def geo(rows): return shapely.make_valid(shapely.from_wkb([x['geometry'] for x in rows]))
def metric(g): return shapely.transform(g, lambda a: np.column_stack([(a[:, 0] - 127) * KX, (a[:, 1] - LAT0) * KY]))

# ---------- 행정구역 ----------
da = [x for x in table('da') if x['class'] == 'land' and x['region'] in ('KR-11', 'KR-41')]
DG = [d for d in da if (d['subtype'] == 'county') or (d['region'] == 'KR-41' and d['subtype'] == 'locality' and nm(d).endswith('구'))]
dg = geo(DG)
is_gu = [d['region'] == 'KR-41' and nm(d).endswith('구') for d in DG]
def parent(i):   # 구가 속한 시: 가장 많이 겹치는 시 (바다 쪽 경계가 달라 포함 여부로는 못 찾는 곳이 있음)
    return max((j for j, e in enumerate(DG) if nm(e).endswith('시')), key=lambda j: shapely.area(shapely.intersection(dg[i], dg[j])))
par = {i: parent(i) for i in range(len(DG)) if is_gu[i]}
gus = []
for i, d in enumerate(DG):
    n = nm(d)
    if i in par.values(): continue        # 구가 있는 시는 구 단위로만
    city = nm(DG[par[i]]) if i in par else ''
    gus.append(dict(n=n, city=city, sido='서울' if d['region'] == 'KR-11' else '경기', g=dg[i]))
gus.sort(key=lambda x: (x['sido'] != '서울', x['city'] or x['n'], x['n']))
print('시군구', len(gus))
dl = [x for x in da if x['subtype'] in ('locality', 'neighborhood', 'microhood') and re.search('[동읍면]$', nm(x))]
dgeo = geo(dl)

# ---------- 단지 후보 ----------
BAD = re.compile(r'빌라|연립|다세대|주택|오피스텔|타운하우스|하우스토리빌|기숙사|관사|사택|전원|회관|팬션|펜션|숙소|고시|레지던스|공공주택지구|택지|지구$|구역$|예정|재개발|재건축|철거')
NUM = re.compile(r'^[\s\d\-~,.()]*(동|호|단지|차|블럭|블록|BL)?$|^[A-Za-z가-하]동$|^제?\d+동$')
lu = table('lu')
res = [x for x in lu if x['class'] == 'residential']
rg = geo(res)
bl = table('bl', cls=['apartments'])
bg = geo(bl); bp = shapely.point_on_surface(bg)
t = shapely.STRtree(rg)
bi, ri = t.query(bp, predicate='within')
inside = collections.defaultdict(list)
for b, r in zip(bi, ri): inside[r].append(b)
own = collections.defaultdict(list)
for b, r in zip(bi, ri): own[b].append(r)
covered = np.zeros(len(bl), bool); covered[bi] = True

def clean(n):
    n = re.sub(r'\s*\((?:주|재건축|공사중|건설중)[^)]*\)', '', n)
    return re.sub(r'\s+', ' ', n).strip(' ,.-')
def osm_id(x):
    r = next((s['record_id'] for s in x['sources'] if s.get('record_id') and 'OpenStreetMap' in (s['dataset'] or '')), None)
    return r.split('@')[0] if r else 'g' + hashlib.sha1(x['id'].encode()).hexdigest()[:10]
cand = []; drop = collections.Counter()
for i, x in enumerate(res):
    n = clean(nm(x)); tag = dict(x['source_tags'] or []); bs = inside.get(i, [])
    if not n or NUM.match(n): drop['이름 없음'] += 1; continue
    apt = '아파트' in n or tag.get('residential') in ('apartments', '주상복합아파트', '임대아파트', '아파트')
    if BAD.search(n) and '아파트' not in n: drop['빌라·오피스텔 등'] += 1; continue
    if tag.get('residential') in ('rural', 'urban', 'single_family', 'terrace') and '아파트' not in n: drop['단독·마을'] += 1; continue
    if '아파트' not in n and re.search(r'빌(\s?\d*차?|[A-Z가-하]?동)?$', n) and len(bs) < 4: drop['○○빌'] += 1; continue
    if not apt and len(bs) < 1: drop['아파트 동 없음'] += 1; continue
    if tag.get('construction') and not bs: drop['공사 중'] += 1; continue
    cand.append(dict(id=osm_id(x), n=n, g=rg[i], b=bs, tag=tag))
print('1차 후보', len(cand), dict(drop))

# 단지 경계가 없는 아파트 건물: 이름이 같은 가까운 건물을 묶는다
grp = collections.defaultdict(list)
for i, x in enumerate(bl):
    if covered[i]: continue
    n = clean(re.sub(r'\s*(제?\s?\d+|[A-Za-z가-하])\s?동$', '', clean(nm(x))))
    if '아파트' in n and not NUM.match(n) and n != '아파트': grp[n].append(i)
for n, ids in grp.items():
    pts = metric(bp[ids]); left = set(range(len(ids)))
    while left:
        cur = [left.pop()]; grow = True
        while grow:
            add = [j for j in left if min(shapely.distance(pts[j], pts[k]) for k in cur) < 200]
            grow = bool(add); cur += add; left -= set(add)
        k = [ids[j] for j in cur]
        cand.append(dict(id=min(osm_id(bl[j]) for j in k), n=n, g=shapely.convex_hull(shapely.union_all(bg[k])), b=k, tag={}))

# 아직 어느 단지에도 안 들어간 아파트 동: 붙어 있는 것끼리 묶고, 안에 있는 건물 이름이나 장소 이름으로 단지명을 찾는다
sido = shapely.union_all(np.array([g['g'] for g in gus])); shapely.prepare(sido)
free = np.where(shapely.contains(sido, bp))[0]
hit = np.unique(shapely.STRtree(np.array([c['g'] for c in cand])).query(bp[free], predicate='within')[0]); free = np.delete(free, hit)
used = {i for c in cand for i in c['b']}; free = np.array([i for i in free if i not in used])
lot = {}                                            # 이름 없는 주거지역 경계가 있으면 그 단위로
for i in free: 
    for r in [r for r in own.get(i, []) if not nm(res[r])][:1]: lot[i] = r
import scipy.sparse as sp, scipy.sparse.csgraph as cs_
mfree = metric(bg[free]); a, b = shapely.STRtree(mfree).query(mfree, predicate='dwithin', distance=45)
same = np.array([lot.get(free[p], -1) == lot.get(free[q], -1) for p, q in zip(a, b)])
lab = cs_.connected_components(sp.coo_matrix((np.ones(same.sum()), (a[same], b[same])), shape=(len(free),) * 2))[1]
pl0 = [x for x in table('pl', ['geometry', 'names', 'operating_status']) if re.search(r'(아파트|단지|\d차)$', nm(x)) and not re.search('정류|앞$|입구|상가|부동산|관리|입주|어린이|산업|공단|농공|출판|건너|맞은|물류|유통|캠핑|관광|먹자|주차', nm(x))]
pt = shapely.STRtree(metric(shapely.from_wkb([x['geometry'] for x in pl0])))
stat = collections.Counter()
for l in range(lab.max() + 1):
    k = np.where(lab == l)[0]
    if len(k) < 2: continue
    stat['묶음'] += 1; stat['동'] += len(k)
    nms = collections.Counter(re.sub(r'\s*(제?\s?\d+|[A-Za-z가-하])\s?동$', '', clean(nm(bl[free[i]]))) for i in k)
    n = next((a for a, c in nms.most_common() if a and not NUM.match(a) and not BAD.search(a) and re.search('아파트|단지|차$', a)), '')
    hull = shapely.convex_hull(shapely.union_all(mfree[k]))
    if not n:
        q = pt.query(shapely.buffer(hull, 15), predicate='intersects')
        n = min((clean(nm(pl0[j])) for j in q), key=len, default='')
    if not n: stat['이름 못 찾음'] += 1; stat['이름 못 찾은 동'] += len(k); continue
    ids = [free[i] for i in k]; stat['이름 찾음'] += 1
    cand.append(dict(id=min(osm_id(bl[j]) for j in ids), n=n, g=shapely.convex_hull(shapely.union_all(bg[ids])), b=ids, tag={}))
print('경계 없는 아파트', dict(stat))

# 다른 단지를 품은 큰 구역(○○마을, ○○지구)은 뺀다. 이름이 같은 가까운 것은 합친다
cg = np.array([c['g'] for c in cand]); cp = shapely.point_on_surface(cg)
a, b = shapely.STRtree(cg).query(cp, predicate='within')
kids = collections.defaultdict(set)
for p, q in zip(a, b):
    if p != q and shapely.area(cg[p]) < shapely.area(cg[q]) * .8: kids[q].add(p)
dead = {q for q, s in kids.items() if len(s) >= 2}
for q, s in kids.items():
    if len(s) == 1: dead.add(next(iter(s)) if '마을' not in cand[q]['n'][-3:] else q)
cand = [c for i, c in enumerate(cand) if i not in dead]
key = lambda n: re.sub(r'아파트|\s', '', n)
by = collections.defaultdict(list)
for c in cand: by[key(c['n'])].append(c)
out = []
for k, cs in by.items():
    while cs:
        c = cs.pop(0); m = metric(np.array([c['g']]))[0]; rest = []
        for d in cs:
            if shapely.distance(m, metric(np.array([d['g']]))[0]) < 120:
                c['g'] = shapely.union_all([c['g'], d['g']]); c['b'] = list(set(c['b']) | set(d['b'])); c['tag'] = {**d['tag'], **c['tag']}
            else: rest.append(d)
        cs = rest; out.append(c)
cand = out
G = np.array([c['g'] for c in cand]); P = shapely.centroid(G)

# ---------- 구·동 배정 ----------
gi = np.full(len(cand), -1)
a, b = shapely.STRtree(np.array([g['g'] for g in gus])).query(P, predicate='within'); gi[a] = b
di = np.full(len(cand), -1); a, b = shapely.STRtree(dgeo).query(P, predicate='within')
size = shapely.area(dgeo)
order = {'locality': 0, 'neighborhood': 1, 'microhood': 2}
for p, q in zip(a, b):
    o = di[p]
    if o < 0 or (order[dl[q]['subtype']], size[q]) < (order[dl[o]['subtype']], size[o]): di[p] = q
keep = np.where(gi >= 0)[0]
cand = [cand[i] for i in keep]; G, P, gi, di = G[keep], P[keep], gi[keep], di[keep]
dv = [x for x in table('dv') if x['region'] in ('KR-11', 'KR-41') and re.search('[동읍면]$', nm(x))]
dpt = shapely.from_wkb([x['geometry'] for x in dv]); dvg = np.full(len(dv), -1)
a, b = shapely.STRtree(np.array([g['g'] for g in gus])).query(dpt, predicate='within'); dvg[a] = b
dong = []
for i, c in enumerate(cand):
    t = c['tag'].get('addr:subdistrict') or c['tag'].get('addr:town') or ''
    if di[i] >= 0: dong.append(nm(dl[di[i]])); continue
    if re.search('[가-힣][동읍면]$', t): dong.append(t); continue
    j = np.where(dvg == gi[i])[0]
    dong.append(nm(dv[j[np.argmin(shapely.distance(metric(dpt[j]), metric(P[i:i + 1])[0]))]]) if len(j) else '기타')
MG, MP = metric(G), metric(P); N = len(cand); print('단지', N)

# ---------- 거리 ----------
def nearest(src, geoms):
    t = shapely.STRtree(geoms); (a, b), d = t.query_nearest(src, return_distance=True, all_matches=False)
    r = np.empty(len(src), int); q = np.empty(len(src)); r[a] = b; q[a] = d; return r, q
inf = table('inf'); pl = table('pl', ['geometry', 'names', 'basic_category', 'operating_status'])
st = [x for x in inf if x['class'] in ('subway_station', 'railway_station', 'railway_halt') and nm(x) and not re.search('예정|신호|화물|폐|기지', nm(x))]
sg = metric(shapely.point_on_surface(geo(st)))
si, sd = nearest(MP, sg)
bs = [x for x in inf if x['class'] == 'bus_stop']
_, bd = nearest(MP, metric(shapely.point_on_surface(geo(bs))))
sch = [(nm(x), x) for x in lu if x['class'] == 'school' and re.search('초등학교', nm(x)) and not re.search('예정|폐교', nm(x))]
sx = metric(geo([x for _, x in sch])); names = [n for n, _ in sch]
extra = [x for x in pl if nm(x).endswith('초등학교') and x['operating_status'] != 'permanently_closed']
eg = metric(geo(extra)); _, ed = nearest(eg, sx)
add = [i for i in range(len(extra)) if ed[i] > 400]     # 지도에 없는 학교만 보탬
sx = np.concatenate([sx, eg[add]]); names += [nm(extra[i]) for i in add]
ci, cd = nearest(MP, sx)
pk = [x for x in lu if x['class'] == 'park']; pg = metric(geo(pk)); pa = shapely.area(pg)
ok = pa >= 1000; pk = [x for x, o in zip(pk, ok) if o]; pg, pa = pg[ok], pa[ok]
pi, pd = nearest(MG, pg); _, big = nearest(MG, pg[pa >= 50000])
print('역', len(st), '초등', len(names), '(보탬', len(add), ') 버스', len(bs), '공원', len(pk))

seg = table('seg', ['geometry', 'subtype', 'class', 'road_flags', 'rail_flags', 'names'], ['motorway', 'trunk', 'primary', 'standard_gauge', 'subway', 'light_rail', 'monorail'])
lines, kind = [], []
for x, g in zip(seg, metric(shapely.from_wkb([x['geometry'] for x in seg]))):
    hid = []
    for f in (x['road_flags'] or []) + (x['rail_flags'] or []):
        if {'is_tunnel', 'is_covered', 'is_abandoned', 'is_disused', 'is_under_construction'} & set(f['values'] or []): hid.append(f['between'] or [0, 1])
    p, parts = 0, []
    for s, e in sorted(hid):
        if s > p: parts.append((p, s))
        p = max(p, e)
    if p < 1: parts.append((p, 1))
    for s, e in parts:
        lines.append(g if (s, e) == (0, 1) else ops.substring(g, s, e, normalized=True)); kind.append(0 if x['subtype'] == 'road' else 1)
qi, qd = nearest(MG, np.array(lines))

# ---------- 경사: 단지를 가운데 두고 600m 떨어진 두 지점의 높이 차, 4개 축 중 가장 가파른 것 ----------
# 한쪽 끝만 보면 산자락의 평평한 단지가 급경사로 나와서 양쪽을 함께 본다. 고르게 기운 땅은 실제 경사와 같다
# 고도 자료에 건물 높이가 섞여 있어, 주변 150m 안의 낮은 값(하위 20%)을 땅 높이로 본다
import tifffile, scipy.ndimage as nd
dem = {}
def ground(la, lo):
    k = (math.floor(la), math.floor(lo))
    if k not in dem:
        f = f'{W}/dem/N{k[0]}E{k[1]}.tif'; z = tifffile.imread(f).astype('float32')
        dem[k] = nd.percentile_filter(z, 20, size=(5, 5))
    z = dem[k]; h, w = z.shape
    y = min(max((k[0] + 1 - la) * h - .5, 0), h - 1.001); x = min(max((lo - k[1]) * w - .5, 0), w - 1.001)
    i, j = int(y), int(x); u, v = y - i, x - j
    return (z[i, j] * (1 - u) + z[i + 1, j] * u) * (1 - v) + (z[i, j + 1] * (1 - u) + z[i + 1, j + 1] * u) * v
slope = []
for p in P:
    at = lambda a: ground(p.y + 300 * math.sin(a) / KY, p.x + 300 * math.cos(a) / KX)
    slope.append(max(abs(at(a) - at(a + math.pi)) for a in np.arange(4) * math.pi / 4) / 6)

# ---------- 세대수·준공연도 (있을 때만) ----------
info, link = {}, {}; rebdate = ''
if os.path.exists(f'{W}/reb.csv'):
    from match_reb import match
    rebdate = open(f'{W}/reb.date').read().strip()          # 받은 파일 이름 끝의 날짜 (예: 2026-08-31)
    named = [x for x in table('seg', ['geometry', 'subtype', 'names']) if x['subtype'] == 'road' and x['names']]
    a, b = shapely.STRtree(metric(shapely.from_wkb([x['geometry'] for x in named]))).query(MG, predicate='dwithin', distance=80)
    roads = [set() for _ in cand]
    for p, q in zip(a, b): roads[p].add(nm(named[q]).replace(' ', ''))
    info, link = match(f'{W}/reb.csv', cand, gus, gi, dong, roads)
    print('세대수 연결', len(info), '/', N)

# ---------- 저장 ----------
def year(t):
    m = re.match(r'(19[6-9]\d|20[0-2]\d)', t.get('start_date', '')); return int(m[1]) if m else 0
short = lambda s: re.sub(r'^(서울|경기)\S*\s', '', s)[:24]
os.makedirs(OUT, exist_ok=True)
for f in os.listdir(OUT):
    if f.endswith('.json') and not f.endswith('.b.json'): os.remove(f'{OUT}/{f}')
idx, search, allrows = [], [], []
stn = lambda n: n if n.endswith('역') else re.sub(r'\s*\(.*\)$', '', n) + '역'
for k, g in enumerate(gus):
    code = ('s' if g['sido'] == '서울' else 'g') + f'{k:02d}'
    me = np.where(gi == k)[0]; dn = sorted({dong[i] for i in me})
    rows = []
    for i in sorted(me, key=lambda i: cand[i]['n']):
        c = cand[i]; hh, yr = info.get(i, (0, year(c['tag'])))
        d = dn.index(dong[i])
        rows.append([c['id'], c['n'], round(P[i].y, 5), round(P[i].x, 5), d, len(c['b']), hh, yr,
                     stn(nm(st[si[i]])), int(sd[i]), int(bd[i]), re.sub('^서울(?=.+초)', '', names[ci[i]]), int(cd[i]),
                     nm(pk[pi[i]]) or '공원', int(pd[i]), int(big[i] <= 800), int(qd[i]), kind[qi[i]], round(float(slope[i]), 1)])
        search.append([c['n'], c['id'], k, d])
    allrows.append(rows); b = g['g'].bounds
    dd = []
    for j, n in enumerate(dn):
        q = [r for r in rows if r[4] == j]; dd.append([n, len(q), round(float(np.median([r[2] for r in q])), 5), round(float(np.median([r[3] for r in q])), 5)])
    json.dump(dict(rows=rows), open(f'{OUT}/{code}.json', 'w'), ensure_ascii=False, separators=(',', ':'))
    c = shapely.point_on_surface(g['g'])
    if rows: c = shapely.Point(np.median([r[3] for r in rows]), np.median([r[2] for r in rows]))
    ring = shapely.simplify(max(shapely.get_parts(g['g']), key=shapely.area), .0015)
    idx.append(dict(c=code, n=g['n'], city=g['city'], sido=g['sido'], k=len(rows), p=[round(c.y, 5), round(c.x, 5)], b=[round(v, 4) for v in (b[1], b[0], b[3], b[2])], d=dd,
                    r=[[round(y, 4), round(x, 4)] for x, y in ring.exterior.coords]))
if link:                                             # tools/prices.py 가 실거래가를 단지에 붙일 때 쓴다: 구 → 단지 id → [이름, 지번 열쇠...]
    json.dump({('s' if gus[k]['sido'] == '서울' else 'g') + f'{k:02d}': {cand[i]['id']: [cand[i]['n'], *link[i]] for i in sorted(link) if gi[i] == k} for k in range(len(gus))},
              open(f'{OUT}/link.json', 'w'), ensure_ascii=False, separators=(',', ':'))
stations = {}
for x, p in zip(st, shapely.point_on_surface(geo(st))):
    if any(shapely.contains(g['g'], p) for g in gus): stations.setdefault(stn(nm(x)), [round(p.y, 5), round(p.x, 5)])
ver = datetime.date.today().strftime('%Y%m%d') + '-' + hashlib.sha1(json.dumps([idx, search, allrows], ensure_ascii=False).encode()).hexdigest()[:6]
json.dump(dict(ver=ver, src=RELEASE[:10], reb=rebdate, gu=idx), open(f'{OUT}/index.json', 'w'), ensure_ascii=False, separators=(',', ':'))
places = []                                          # 동 이름 검색용(법정동 포함)
for x, p, k in zip(dv, dpt, dvg):
    if k >= 0: places.append([nm(x), int(k), round(p.y, 5), round(p.x, 5)])
json.dump(dict(dong=places, apt=search, st=[[n, *p] for n, p in sorted(stations.items())]), open(f'{OUT}/search.json', 'w'), ensure_ascii=False, separators=(',', ':'))
print(ver, '파일 합계 KB', sum(os.path.getsize(f'{OUT}/{f}') for f in os.listdir(OUT)) // 1024, '가장 큰 구 KB', max(os.path.getsize(f'{OUT}/{x["c"]}.json') for x in idx) // 1024)
