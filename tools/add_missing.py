"""지도에서 빠진 단지를 정부 단지 목록(한국부동산원)으로 찾아 넣는다.

사용: python tools/build_data.py <받은 폴더> <빈 폴더>          (<받은 폴더>/shape.pkl 을 만든다)
     python tools/add_missing.py <한국부동산원 CSV> <prices 브랜치 폴더> <받은 폴더> [--write]
     match_place.py 까지 끝난 뒤에 실행한다. 이미 넣은 단지는 다시 넣지 않는다.

OpenStreetMap 에 아파트 건물만 그려져 있고 단지 이름이 없으면 build_data.py 가 뺀다(남성역 두산위브트레지움이 그랬다).
정부 목록에는 좌표가 없으므로, 주변 장소의 주소와 이름으로 자리를 알아내고 아직 어느 단지에도 안 들어간 아파트 동과 맞춰 본다.
자리가 확실하지 않으면 넣지 않는다. 틀린 자리에 있는 단지는 빠진 단지보다 나쁘다.
--write 가 없으면 이미 있는 단지를 빠진 것처럼 가리고 다시 찾아 정확도도 잰다.
"""
import sys, os, re, csv, json, math, pickle, collections, hashlib, datetime
import numpy as np, shapely, pyarrow.parquet as pq, pyarrow.compute as pc
import scipy.sparse as sp, scipy.sparse.csgraph as cs_
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import match_place as mp
from match_reb import norm, names, like, squash
from around import Around, metric, nm, KX, KY, LAT0
from label_point import label_point

DATA, SMALL = mp.DATA, 30                    # 이보다 세대수가 적은 곳은 넣지 않는다
TAIL = re.compile(r'(관리사무[소실]|관리실|입주자대표회의|경로당|노인정|정문|후문|상가(동)?|(제?\d+|[A-Za-z가-하])동)$')

def raw(path):
    """(지번 열쇠, 세대수, 준공연도) → (단지고유번호, 보여 줄 이름)"""
    b = open(path, 'rb').read()
    try: t = b.decode('utf-8-sig')
    except UnicodeDecodeError: t = b.decode('cp949')
    out = collections.defaultdict(list)
    for r in csv.DictReader(t.splitlines()):
        r = {k.strip(): (v or '').strip() for k, v in r.items() if k}; w = r['주소'].split()
        if r['단지종류'] != '1' or len(w) < 3: continue
        num = lambda k: int(re.sub(r'\D', '', r[k]) or 0); y = int((re.sub(r'\D', '', r['사용승인일']) + '0000')[:4])
        ns = [re.sub(r'\s+', ' ', re.sub(r'\([^)]*\)?', '', r[k])).strip(' ,.-') for k in ('단지명_도로명주소', '단지명_건축물대장', '단지명_공시가격')]
        out[f"{r['필지고유번호'][:4]}|{' '.join(w[2:-1])}|{w[-1]}", num('세대수'), y if 1950 < y < 2100 else 0].append((r['단지고유번호'], [n for n in ns if n and not n.isdigit()]))
    return out
ODD = re.compile(r'판매시설|주건축물|사옥|복합빌딩|\d-\d')      # 건축물대장에 이름 대신 적힌 말
def title(ns):
    """번호가 있는 이름, 그다음 긴 이름을 고른다. '현대'처럼 짧은 이름에는 '아파트'를 붙인다"""
    l = [re.sub(r'\s*((?<![가-힣])제?\d+|[A-Z])동$', '', p).strip() for n in ns for p in n.split(',')]
    n = max(l, key=lambda n: (not ODD.search(n), bool(re.search(r'\d', n)), len(n)), default='')
    if re.search(r'(마을|주공|휴먼시아|LH|행복주택)\s*\d+$', n): n += '단지'
    return n if len(n) > 4 or '아파트' in n else n + '아파트'

def placed(W):
    """장소 이름 → 위치들. '○○아파트 관리사무소', '○○아파트 101동' 도 그 단지의 위치로 본다"""
    t = pq.read_table(f'{W}/pl.parquet', columns=['geometry', 'names', 'operating_status']).to_pylist(); g = metric(shapely.from_wkb([x['geometry'] for x in t])); out = collections.defaultdict(list)
    for x, p in zip(t, g):
        n = re.sub(r'\([^)]*\)', '', nm(x)).strip()
        if x['operating_status'] == 'permanently_closed': continue
        while (m := TAIL.sub('', n).strip()) != n and m: n = m
        if len(k := norm(n)) > 2: out[k].append((p.x, p.y))
    return out

near = lambda a, b: math.hypot(a[0] - b[0], a[1] - b[1])
def mid(ps):
    """가장 많이 모인 곳의 가운데와 그 수"""
    best = max(ps, key=lambda p: sum(near(p, q) < 150 for q in ps)); m = [q for q in ps if near(best, q) < 150]
    return (float(np.median([q[0] for q in m])), float(np.median([q[1] for q in m]))), len(m)

class Missing:
    def __init__(self, csv_, prices, W):
        self.cand, self.apt = mp.load(csv_, prices); self.F = mp.Finder(self.cand, self.apt, f'{W}/pl.parquet'); self.places = placed(W); self.raw = raw(csv_)
        self.W = W; S = pickle.load(open(f'{W}/shape.pkl', 'rb')); self.g = metric(shapely.from_wkb(S['g'])); self.ids = {i: k for k, i in enumerate(S['ids'])}; self.gt = shapely.STRtree(self.g)
        self.bg = metric(shapely.from_wkb(S['bg'])); self.bp = shapely.point_on_surface(self.bg); self.own = S['own']; self.lot = S['lot']; self.villa = S['villa']; self.bid = S['bid']; self.bt = shapely.STRtree(self.bp)
        self.xy = lambda p: ((p[1] - 127) * KX, (p[0] - LAT0) * KY)
        for a in self.apt: a['xy'] = self.xy(a['p'])
        z = [x for x in pq.read_table(f'{W}/lu.parquet', columns=['geometry', 'class', 'names']).to_pylist() if x['class'] in ('residential', 'construction', 'commercial')]
        self.zones = list(zip([x['class'] for x in z], [nm(x) for x in z], metric(shapely.from_wkb([x['geometry'] for x in z])))); self.zt = shapely.STRtree([g for _, _, g in self.zones])
        t = pq.read_table(f'{W}/bl.parquet', columns=['geometry', 'class']); t = t.filter(pc.not_equal(pc.fill_null(t['class'], ''), 'apartments'))
        self.all = metric(shapely.from_wkb(t['geometry'].to_numpy(zero_copy_only=False))); self.allt = shapely.STRtree(self.all)
        self.linked = [a for a in self.apt if a['keys']]; self.lt = shapely.STRtree(shapely.points([a['xy'] for a in self.linked]))
        self.tree = shapely.STRtree(shapely.points([a['xy'] for a in self.apt])); self.gus = collections.defaultdict(set)
        for a in self.linked: self.gus[a['keys'][0][:4]].add(a['gu'])
        self.onkey = collections.defaultdict(list)
        for a in self.apt:
            for k in a['keys']: self.onkey[k].append(a)

    def clusters(self, free):
        """아직 단지에 안 들어간 아파트 동을 붙어 있는 것끼리 묶는다 (build_data.py 와 같은 규칙)"""
        a, b = shapely.STRtree(self.bg[free]).query(self.bg[free], predicate='dwithin', distance=45); same = self.lot[free[a]] == self.lot[free[b]]
        lab = cs_.connected_components(sp.coo_matrix((np.ones(same.sum()), (a[same], b[same])), shape=(len(free),) * 2))[1]; out = np.full(len(self.bg), -1); out[free] = lab
        return out

    def groups(self):
        """단지 목록을 지번으로 모은다. 한 지번에 같은 이름으로 동마다 따로 등록된 것은 더한다"""
        lot = collections.defaultdict(list)
        for c in self.cand:
            if c['n'] == 1 and c['apt'] and c['hh']: lot[c['keys'][0]].append(c)
        for k, l in lot.items():
            sets = []
            while l:
                c = l[0]; m = [x for x in l if x is c or set(x['names']) & set(c['names']) and abs(x['yr'] - c['yr']) <= 1]; l = [x for x in l if not any(x is y for y in m)]; sets.append(m)
            for m in sets:                                         # alone: 이 지번에 단지가 하나뿐
                yield dict(m[0], hh=sum(x['hh'] for x in m), bd=sum(x['bd'] for x in m), names=set.union(*(set(x['names']) for x in m)), m=m, alone=len(sets) == 1)

    def evidence(self, c, me=None):
        """자리의 근거: 지번이 같은 장소, 도로명주소가 같은 장소, 이름이 같은 장소"""
        code, um, no = c['keys'][0].split('|'); lot, road, name = [], [], []; no = mp.number(no)
        boxes = [self.F.box[g] for g in self.gus[code]]; inside = lambda p: any(b[0] - .005 < p[0] < b[2] + .005 and b[1] - .005 < p[1] < b[3] + .005 for b in boxes)
        lot = [self.xy(p) for n, p, i in self.F.at.get(('지번', um.split()[-1]), ()) if n == no and i is None and inside(p)]
        for x in c['m']:
            if x['road']: road += [self.xy(p) for n, p, i in self.F.at.get(('길', x['road'][0]), ()) if n == mp.number(x['road'][1]) and i is None and inside(p)]
        own = {v for n in c['names'] for v in (n, c['dong'] + n) if len(v) > 2}; back = lambda q: (q[1] / KY + LAT0, q[0] / KX + 127)
        for n in own: name += [(q, len(n)) for q in self.places.get(n, ()) if inside(back(q))]
        return lot, road, name

    def around(self, xy, me=None):
        """이 자리 둘레 단지들의 법정동"""
        i = self.lt.query(shapely.Point(xy), predicate='dwithin', distance=1200); l = sorted((near(self.linked[j]['xy'], xy), j) for j in i if self.linked[j]['id'] != me)[:12]
        return {self.linked[j]['keys'][0].rsplit('|', 1)[0] for _, j in l}

    def find(self, c, lab, me=None):
        """(근거 등급, 자리, 동 번호들). 확실하지 않으면 등급 0 과 이유"""
        lot, road, name = self.evidence(c); um = c['keys'][0].rsplit('|', 1)[0]
        L, R = mid(lot) if lot else None, mid(road) if road else None
        tries = []
        for q, ln in name:                                         # 이름과 주소가 같은 곳을 가리킴
            ok = [x for x in (L, R) if x and near(x[0], q) < 200]
            if ok: tries.append((1, q))
            elif not (L or R) and ln >= 4 and um in self.around(q, me): tries.append((2, q))
        if tries: t = min(x for x, _ in tries); tries = [(t, mid([q for x, q in tries if x == t])[0])]
        elif L and R and near(L[0], R[0]) < 120: tries = [(3, R[0])]
        elif L or R:
            if L and R:                                            # 한쪽 주소가 틀렸다. 동 수가 맞는 쪽이 하나뿐이면 그쪽
                two = [r for x in (L, R) if c['bd'] >= 5 and (r := self.site(c, 4, x[0], lab, me))[0]]
                return (7, *two[0][1:]) if len(two) == 1 else (0, '지번과 도로명이 먼 곳', None)
            x = R or L; tries = [(4, x[0])]
        if not tries: return 0, '자리를 모름', None
        return self.site(c, *tries[0], lab, me)

    def site(self, c, t, q, lab, me):
        """근거가 가리키는 자리에 이 단지를 놓을 수 있는지 본다"""
        um = c['keys'][0].rsplit('|', 1)[0]; pt = shapely.Point(q); seen = self.around(q, me)
        if seen and um not in seen: return 0, '법정동이 다름', None
        if any(k == 'construction' for k, _, _ in self.zone(pt)): return 0, '헐고 새로 짓는 중', None
        # 이미 앱에 있는 단지 자리인가
        for j in self.gt.query(pt, predicate='dwithin', distance=10):
            if j != self.ids.get(me): return 0, '이미 있는 단지 자리', None
        for j in self.tree.query(pt, predicate='dwithin', distance=600):
            a = self.apt[j]
            if a['id'] == me: continue
            x, y = mp.variants(a['names'], (a['d'], c['dong'])), mp.variants(c['names'], (a['d'], c['dong']))
            if not a['hh'] and (like(x, y) or mp.piece(x, y, (a['d'], c['dong'])) >= 3) or a['hh'] and near(a['xy'], q) < 300 and like(x, y) == 3 and a['hh'] >= c['hh'] and um == (a['keys'] or ['|'])[0].rsplit('|', 1)[0]: return 0, '이미 있을 수 있음', None
        # 그 자리의 아파트 동
        i = self.bt.query(pt, predicate='dwithin', distance=250 if c['bd'] > 4 else 120); i = i[lab[i] >= 0]
        if len(i):
            d = shapely.distance(self.bg[i], pt); k = lab[i[np.argmin(d)]]; far = d.min(); all_ = np.where(lab == k)[0]; r = abs(math.log(len(all_) / max(1, c['bd'])))
            if far < (60 if t <= 3 else 25):
                if r < .36 or len(all_) < c['bd'] and t <= 3 and len(all_) >= c['bd'] * .5: return t, q, all_
                if len(all_) > c['bd']:                            # 옆 단지와 한 덩어리로 묶임: 가까운 동부터 등록된 수만큼
                    if t <= 2: return t, q, all_[np.argsort(shapely.distance(self.bg[all_], pt))[:max(1, c['bd'])]]
                    return 0, '동 수가 다름', None
                if t > 2: return 0, '동 수가 다름', None
        # 주상복합처럼 '아파트' 로 표시되지 않은 곳: 이름이 같은 구역이나, 그 자리에 있는 큰 건물 하나
        for k, n, g in self.zone(pt):
            if n and shapely.area(g) < (2e5 if k == 'residential' else 3e4) and mp.piece(mp.variants(names(n), (c['dong'],)), c['names'], (c['dong'],)) >= 3: return 8, q, g
        if t in (1, 3) and c['bd'] <= 3:
            b = [self.all[i] for i in self.allt.query(pt, predicate='dwithin', distance=2)]; b = [g for g in b if shapely.area(g) >= max(300, c['hh'] * 2)]
            if len(b) == 1: return 8, q, b[0]
        return 0, '건물이 없음', None

    def zone(self, pt): return [self.zones[i] for i in self.zt.query(pt, predicate='within')]

    def rest(self, todo, lab, hidden={}):
        """주소로 못 찾은 단지를 남은 동 묶음과 견준다. 법정동과 동 수가 맞는 짝이 서로 하나뿐일 때만 고른다.
        자리를 전혀 모르고 동 수만 같은 곳은 스무 곳에 하나꼴로 1km 넘게 틀려서 쓰지 않는다"""
        n = collections.Counter(lab[lab >= 0].tolist()); big = [k for k, v in n.items() if v >= 3]; at = {}; order = np.argsort(lab, kind='stable'); start = np.searchsorted(lab[order], big)
        for k, i in zip(big, start):
            b = order[i:i + n[k]]; g = shapely.convex_hull(shapely.union_all(self.bg[b])); q = shapely.centroid(g)
            if len(self.gt.query(q, predicate='intersects')) and not any(self.g[h].intersects(q) for h in hidden.values()): continue
            at[k] = (b, g, (q.x, q.y), self.around((q.x, q.y)))
        by = collections.defaultdict(list)
        for k, (_, _, _, ums) in at.items():
            for u in ums: by[u].append(k)
        pick = collections.defaultdict(list); full = collections.defaultdict(list)
        for j, (c, me) in enumerate(todo):
            um = c['keys'][0].rsplit('|', 1)[0]; code = c['keys'][0][:4]; near_ = []
            for gu in self.gus[code]:
                for x in c['m']: near_ += [(self.xy(p), e) for p, e, _ in self.F.locate(x, gu, me) if e]
            for k in by[um]:
                b, g, _, _ = at[k]; ok = c['bd'] >= 3 and abs(len(b) - c['bd']) <= c['bd'] * .1
                if ok and any(shapely.distance(g, shapely.Point(p)) < e + 60 for p, e in near_): pick[j].append((5, k)); full[k].append(j)
                elif abs(len(b) - c['bd']) <= max(1, c['bd'] * .15) and not near_: full[k].append(j)      # 비슷한 경쟁자가 있으면 고르지 않는다
        for j, l in pick.items():
            if len(l) == 1 and len(set(full[l[0][1]])) == 1: yield j, l[0][0], at[l[0][1]][2], at[l[0][1]][0]

isarr = lambda b: isinstance(b, np.ndarray)      # 아파트 동 번호들인지, 구역이나 건물 모양 하나인지
def shape(M, b):
    """단지 경계: 동을 감싼 모양, 또는 구역·건물 모양 그대로"""
    return shapely.convex_hull(shapely.union_all(M.bg[b])) if isarr(b) else b

LOST = ('자리를 모름', '건물이 없음', '지번과 도로명이 먼 곳')
def absent(M):
    """정부 목록에는 있는데 앱에는 없는 단지"""
    for c in M.groups():
        if c['hh'] >= SMALL and not any(a['hh'] in (c['hh'], *(x['hh'] for x in c['m'])) or like(a['names'], c['names']) or c['alone'] for a in M.onkey[c['keys'][0]]): yield c

def check(M, every=3):
    """이미 있는 단지를 가리고 다시 찾아 실제 경계와 견준다"""
    one = [a for a in M.linked if len(a['keys']) == 1 and a['hh'] >= SMALL and len(M.onkey[a['keys'][0]]) == 1 and a['id'] in M.ids][::every]; by = {c['keys'][0]: c for c in M.groups() if c['hh'] >= SMALL}
    base = np.where((M.own < 0) & ~M.villa)[0]; mine = collections.defaultdict(list); st = collections.defaultdict(list); why = collections.Counter()
    for i, o in enumerate(M.own): mine[o].append(i)
    hide = [M.ids[a['id']] for a in one]; lab = M.clusters(np.concatenate([base, *[np.array(mine[h], int) for h in hide]]).astype(int))
    def add(a, c, t, q, b):
        p = label_point(shape(M, b)); st[t].append((shapely.distance(p, M.g[M.ids[a['id']]]), a['n'], a['gu'], a['bd'], c['bd'], a['keys'][0]))
    lost, gone = [], set()
    for a in one:
        c = by.get(a['keys'][0])
        if not c or c['hh'] != a['hh']: continue
        t, q, b = M.find(c, lab, a['id'])
        if not t:
            why[q] += 1
            if q in LOST: lost.append((c, a['id']))
            continue
        if isarr(b): gone |= set(b.tolist())
        add(a, c, t, q, b)
    lab[list(gone)] = -1; name = {a['id']: a for a in one}
    todo = lost + [(c, None) for c in absent(M) if M.find(c, lab)[1] in LOST]
    for j, t, q, b in M.rest(todo, lab, {i: M.ids[i] for i in name}):
        if todo[j][1]: add(name[todo[j][1]], todo[j][0], t, q, b)
    for k, l in sorted(st.items()):
        far = [x for x in l if x[0] > 50]; print('다시 찾기: 등급', k, len(l), '곳, 경계에서 50m 넘게 벗어난 곳', len(far), f'({len(far) / len(l):.1%})'); print(*sorted(far, reverse=True)[:6], sep='\n')
    print('못 찾은 이유', dict(why))

def main(csv_, prices, W, write):
    M = Missing(csv_, prices, W)
    if not write: check(M)
    free = np.where((M.own < 0) & ~M.villa)[0]; lab = M.clusters(free); why = collections.Counter(); got = []
    lost = []
    for c in absent(M):
        t, q, b = M.find(c, lab)
        if t: got.append((t, c, q, b))
        elif q in LOST: lost.append((c, None))
        else: why[q, '300세대 이상' if c['hh'] >= 300 else ''] += 1
    for *_, b in got:
        if isarr(b): lab[b] = -1
    hit = set()
    for j, t, q, b in M.rest(lost, lab): got.append((t, lost[j][0], q, b)); hit.add(j)
    for j, (c, _) in enumerate(lost):
        if j not in hit: why['자리를 모름', '300세대 이상' if c['hh'] >= 300 else ''] += 1
    got.sort(key=lambda x: (x[0], -x[1]['hh'])); taken, spots, out = set(), [], []
    for t, c, q, b in got:                                          # 한 동을 두 단지가 가지지 않게
        if isarr(b):
            n = len(b); b = np.array([i for i in b if i not in taken], int)
            if len(b) < max(1, n * .5): why['동이 겹침', ''] += 1; continue
            taken |= set(b.tolist())
        g = shape(M, b); p = label_point(g)
        if any(shapely.distance(p, s) < 25 for s in spots): why['자리가 겹침', ''] += 1; continue
        spots.append(p); out.append((t, c, g, p, b))
    print('못 넣은 곳', *why.most_common(), sep='\n')
    print('찾은 곳', len(out), sorted(collections.Counter(x[0] for x in out).items()), '세대', sum(x[1]['hh'] for x in out))
    M.out = out
    if write: save(M, W)
    return M

def save(M, W):
    """data/ 의 구 파일, index.json, search.json, link.json 에 줄을 더한다. 이미 있는 단지의 줄과 순서는 그대로 둔다"""
    A = Around(W); G = np.array([x[2] for x in M.out]); P = np.array([x[3] for x in M.out]); A.measure(G, P)
    load = lambda f: json.load(open(f'{DATA}/{f}.json')); ix, sr, link = load('index'), load('search'), load('link'); dongs = Dongs(W, ix); add = collections.defaultdict(list)
    for i, (t, c, g, p, b) in enumerate(M.out):
        la, ln = p.y / KY + LAT0, p.x / KX + 127; k, d = dongs.find(la, ln, M.gus[c['keys'][0][:4]])
        if d is None: print('동을 못 정함', c['keys']); continue
        r = [x for m in c['m'] for x in M.raw[m['keys'][0], m['hh'], m['yr']]]; n = title([x for _, ns in r for x in ns])
        add[k].append([f'k{min(x for x, _ in r)}', n, round(la, 5), round(ln, 5), d, c['bd'], c['hh'], c['yr'], *A.row(i)]); link[ix['gu'][k]['c']][add[k][-1][0]] = [n, c['keys'][0]]
    for k, l in add.items():
        g = ix['gu'][k]; j = load(g['c']); j['rows'] = sorted(j['rows'] + l, key=lambda r: r[1]); g['k'] = len(j['rows'])
        for r in l: g['d'][r[4]][1] += 1; sr['apt'].append([r[1], r[0], k, r[4]])
        json.dump(j, open(f"{DATA}/{g['c']}.json", 'w'), ensure_ascii=False, separators=(',', ':'))
    sr['apt'].sort(key=lambda x: (x[2], x[0]))
    ix['ver'] = datetime.date.today().strftime('%Y%m%d') + '-' + hashlib.sha1(json.dumps([ix['gu'], sr, link], ensure_ascii=False).encode()).hexdigest()[:6]
    for f, x in (('index', ix), ('search', sr), ('link', link)): json.dump(x, open(f'{DATA}/{f}.json', 'w'), ensure_ascii=False, separators=(',', ':'))
    print('더한 단지', sum(map(len, add.values())), ix['ver'])

class Dongs:
    """새 단지가 들어갈 구와 동. 동 경계(<구>.b.json) 안이거나, 틈이면 가장 가까운 동"""
    def __init__(self, W, ix):
        self.g = []
        for g in ix['gu']:
            d = json.load(open(f"{DATA}/{g['c']}.b.json"))['d']
            self.g.append((g['c'], {int(k): shapely.union_all([shapely.make_valid(shapely.Polygon(list(zip(a[1::2], a[::2])))) for a in v[3]]) for k, v in d.items()}))
    def find(self, la, ln, gus):
        p = shapely.Point(ln, la); l = [(shapely.distance(s, p), k, d) for k, (c, ds) in enumerate(self.g) if c in gus for d, s in ds.items()]
        m = min(l, default=(1, 0, None)); return (m[1], m[2]) if m[0] < .003 else (0, None)

if __name__ == '__main__': main(*sys.argv[1:4], '--write' in sys.argv)
