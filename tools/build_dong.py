"""지도에서 동을 고를 때 쓰는 동 경계 자료 만들기. build_data.py 를 돌린 뒤에 실행한다.

사용: python tools/build_dong.py <da.parquet, dv.parquet 이 있는 폴더> data
출력: data/<구코드>.b.json = {"d": {"동 번호": [이름표 위도, 경도, 대략 여부, [[위도, 경도, 위도, 경도, ...], ...]]}}

경계가 공개된 동은 그 경계를 쓴다. 경계가 없는 동은 build_data.py 가 단지를 나눈 규칙(가장 가까운 동 이름 위치)을
그대로 넓이로 바꾼 것이라 실제 행정 경계와 다를 수 있다. 이때 '대략 여부'가 1이다.
"""
import sys, os, re, json, math, collections
import numpy as np, shapely, pyarrow.parquet as pq

W, OUT = sys.argv[1], sys.argv[2]
KX = math.cos(math.radians(37.5))
def nm(x):
    v = x['names'] or {}
    return (dict(v.get('common') or []).get('ko') or v.get('primary') or '').strip()
def poly(g): return shapely.union_all([p for p in shapely.get_parts(g) if shapely.get_type_id(p) == 3]) if shapely.get_type_id(g) == 7 else g
geo = lambda rows: shapely.make_valid(shapely.from_wkb([x['geometry'] for x in rows]))

IX = json.load(open(f'{OUT}/index.json'))
da = [x for x in pq.read_table(f'{W}/da.parquet').to_pylist() if x['class'] == 'land' and x['region'] in ('KR-11', 'KR-41')]
GU = [d for d in da if d['subtype'] == 'county' or (d['region'] == 'KR-41' and d['subtype'] == 'locality' and nm(d).endswith('구'))]
gg = geo(GU)
dl = [x for x in da if x['subtype'] in ('locality', 'neighborhood', 'microhood') and re.search('[동읍면]$', nm(x))]
dg = geo(dl); order = {'locality': 0, 'neighborhood': 1, 'microhood': 2}
rank = sorted(range(len(dl)), key=lambda i: (order[dl[i]['subtype']], shapely.area(dg[i])))
dv = [x for x in pq.read_table(f'{W}/dv.parquet').to_pylist() if x['region'] in ('KR-11', 'KR-41') and re.search('[동읍면]$', nm(x))]
vp = shapely.from_wkb([x['geometry'] for x in dv])

good = tot = none = 0; size = 0
for g in IX['gu']:
    c = shapely.Point(g['p'][1], g['p'][0])
    k = next(i for i, x in enumerate(GU) if nm(x) == g['n'] and shapely.contains(gg[i], c))
    G = gg[k]; name = {d[0]: j for j, d in enumerate(g['d'])}; got = {}; rough = set(); left = G
    for i in rank:                                   # build_data.py 와 같은 우선순위로 나눈다
        if not shapely.intersects(dg[i], left): continue
        a = shapely.intersection(dg[i], left); left = shapely.difference(left, dg[i])
        if nm(dl[i]) in name: j = name[nm(dl[i])]; got.setdefault(j, []).append(a)
    own = {j for j in got if shapely.area(shapely.union_all(got[j])) > 1e-6}
    q = [i for i in range(len(dv)) if shapely.contains(G, vp[i])]
    if len(own) < len(name) and len(q) > 1:
        m = shapely.transform(vp[q], lambda a: a * [KX, 1])
        cells = shapely.get_parts(shapely.voronoi_polygons(shapely.multipoints(m), extend_to=shapely.transform(G, lambda a: a * [KX, 1]).envelope))
        for ce in cells:
            i = q[int(np.argmin(shapely.distance(m, shapely.point_on_surface(ce))))]
            i = q[next((n for n, p in enumerate(m) if shapely.contains(ce, p)), q.index(i))]
            if nm(dv[i]) not in name: continue
            j = name[nm(dv[i])]
            a = shapely.intersection(shapely.transform(ce, lambda a: a / [KX, 1]), left)
            if shapely.area(a) > 1e-7: got.setdefault(j, []).append(a); 
            if j not in own: rough.add(j)
    js = sorted(got); parts = [poly(shapely.union_all(got[j])) for j in js]
    try: sm = shapely.coverage_simplify(np.array(parts), .0005)
    except Exception: sm = shapely.simplify(np.array(parts), .0004)
    pts = json.load(open(f'{OUT}/{g["c"]}.json'))['rows']; res = {}
    for j, s, full in zip(js, sm, parts):
        ps = [p for p in shapely.get_parts(s) if shapely.get_type_id(p) == 3 and not p.is_empty]
        if not ps: continue
        big = max(shapely.area(p) for p in ps)
        ps = [p for p in ps if shapely.area(p) > big * .03]
        at = shapely.maximum_inscribed_circle(max(ps, key=shapely.area), .0005).coords[0]
        res[j] = [round(at[1], 5), round(at[0], 5), int(j in rough), [[round(v, 4) for x, y in p.exterior.coords for v in (y, x)] for p in ps]]
    for r in pts:
        tot += 1
        if r[4] in res: good += any(shapely.intersects(shapely.Polygon(list(zip(a[1::2], a[::2]))), shapely.Point(r[3], r[2])) for a in res[r[4]][3])
    miss = [d[0] for j, d in enumerate(g['d']) if j not in res]; none += len(miss)
    f = f'{OUT}/{g["c"]}.b.json'; json.dump({'d': res}, open(f, 'w'), separators=(',', ':')); size += os.path.getsize(f)
    print(g['city'], g['n'], len(res), '/', len(g['d']), '대략', len(rough), '없음', miss, os.path.getsize(f) // 1024, 'KB')
print('단지가 자기 동 경계 안에 있는 비율', round(good / tot, 4), '경계 없는 동', none, '합계 KB', size // 1024)
