"""단지 둘레의 역, 버스, 초등학교, 공원, 큰길까지 거리와 경사. build_data.py 와 add_missing.py 가 함께 쓴다."""
import re, math
import numpy as np, shapely, pyarrow as pa, pyarrow.parquet as pq, pyarrow.compute as pc
from shapely import ops
from slope import slopes

LAT0, KX, KY = 37.5, 111320 * math.cos(math.radians(37.5)), 110990      # 도 → m (거리 오차 약 1% 이내)
def nm(x):
    v = (x['names'] or {})
    return (dict(v.get('common') or []).get('ko') or v.get('primary') or '').strip()
def geo(rows): return shapely.make_valid(shapely.from_wkb([x['geometry'] for x in rows]))
def metric(g): return shapely.transform(g, lambda a: np.column_stack([(a[:, 0] - 127) * KX, (a[:, 1] - LAT0) * KY]))
stn = lambda n: n if n.endswith('역') else re.sub(r'\s*\(.*\)$', '', n) + '역'
def nearest(src, geoms):
    t = shapely.STRtree(geoms); (a, b), d = t.query_nearest(src, return_distance=True, all_matches=False)
    r = np.empty(len(src), int); q = np.empty(len(src)); r[a] = b; q[a] = d; return r, q

class Around:
    def __init__(self, W):
        self.W = W
        def table(n, cols=None, cls=None):
            t = pq.read_table(f'{W}/{n}.parquet', columns=cols)
            return (t.filter(pc.is_in(t['class'], value_set=pa.array(cls))) if cls else t).to_pylist()
        inf = table('inf'); lu = table('lu', ['geometry', 'names', 'class'], ['school', 'park'])
        self.st = [x for x in inf if x['class'] in ('subway_station', 'railway_station', 'railway_halt') and nm(x) and not re.search('예정|신호|화물|폐|기지', nm(x))]
        self.sg = metric(shapely.point_on_surface(geo(self.st)))
        self.bus = metric(shapely.point_on_surface(geo([x for x in inf if x['class'] == 'bus_stop'])))
        sch = [(nm(x), x) for x in lu if x['class'] == 'school' and re.search('초등학교', nm(x)) and not re.search('예정|폐교', nm(x))]
        sx = metric(geo([x for _, x in sch])); names = [n for n, _ in sch]
        extra = [x for x in table('pl', ['geometry', 'names', 'operating_status']) if nm(x).endswith('초등학교') and x['operating_status'] != 'permanently_closed']
        eg = metric(geo(extra)); _, ed = nearest(eg, sx)
        add = [i for i in range(len(extra)) if ed[i] > 400]     # 지도에 없는 학교만 보탬
        self.sx = np.concatenate([sx, eg[add]]); self.names = names + [nm(extra[i]) for i in add]
        pk = [x for x in lu if x['class'] == 'park']; pg = metric(geo(pk)); ar = shapely.area(pg)
        ok = ar >= 1000; self.pk = [x for x, o in zip(pk, ok) if o]; self.pg, self.pa = pg[ok], ar[ok]
        print('역', len(self.st), '초등', len(self.names), '(보탬', len(add), ') 버스', len(self.bus), '공원', len(self.pk))

        seg = table('seg', ['geometry', 'subtype', 'class', 'road_flags', 'rail_flags'], ['motorway', 'trunk', 'primary', 'standard_gauge', 'subway', 'light_rail', 'monorail'])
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
        self.lines, self.kind = np.array(lines), kind

    def measure(self, MG, MP):
        """MG: 단지 경계, MP: 이름표 자리 (둘 다 m 좌표)"""
        self.si, self.sd = nearest(MP, self.sg); _, self.bd = nearest(MP, self.bus); self.ci, self.cd = nearest(MP, self.sx)
        self.pi, self.pd = nearest(MG, self.pg); _, self.big = nearest(MG, self.pg[self.pa >= 50000]); self.qi, self.qd = nearest(MG, self.lines)
        self.slope = slopes(self.W, MG, KX, KY, 127, LAT0)      # 단지 안팎 길의 평균 경사 (tools/slope.py)

    def row(self, i):
        """data/<구>.json 한 줄에서 역 이름부터 경사까지"""
        return [stn(nm(self.st[self.si[i]])), int(self.sd[i]), int(self.bd[i]), re.sub('^서울(?=.+초)', '', self.names[self.ci[i]]), int(self.cd[i]),
                nm(self.pk[self.pi[i]]) or '공원', int(self.pd[i]), int(self.big[i] <= 800), int(self.qd[i]), self.kind[self.qi[i]], round(float(self.slope[i]), 1)]
