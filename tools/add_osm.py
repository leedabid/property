"""첫 자료를 만든 뒤 OpenStreetMap 에 새로 그려진 단지를 더하고, 자리나 지번이 틀린 단지를 고친다. 목록은 tools/osm_added.tsv.

사용: python tools/add_osm.py <받은 폴더> [--write]     (households.py 다음, nosale.py 앞에 실행한다)
<받은 폴더>에는 build_data.py 가 쓰는 inf, lu, pl, seg.parquet 과 dem/ 이 있어야 한다. 단지 경계는 Overpass 에서 바로 받는다.
이미 들어 있는 단지는 다시 더하지 않는다. --write 가 없으면 있는 단지 몇 곳의 거리를 다시 재서 자료와 같은지 견준다.
"""
import sys, os, json, datetime, hashlib, urllib.request, urllib.parse, collections
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np, shapely
from around import Around, metric, KX, KY, LAT0
from add_missing import Dongs, DATA
from label_point import label_point

API = ('https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter')
def outline(ids):
    """OSM 번호 → 단지 경계(m 좌표). 점으로만 있으면 둘레 30m 를 단지로 본다"""
    q = '[out:json][timeout:90];(' + ''.join(f"{'node' if i[0] == 'n' else 'way'}({i[1:]});" for i in ids) + ');out geom;'
    for u in API:
        try: r = json.load(urllib.request.urlopen(u, urllib.parse.urlencode({'data': q}).encode(), timeout=120)); break
        except Exception as e: print(u, e)
    else: sys.exit('Overpass 에서 경계를 못 받음')
    out = {}
    for e in r['elements']:
        if e['type'] == 'node': out[f"n{e['id']}"] = shapely.buffer(metric(np.array([shapely.Point(e['lon'], e['lat'])]))[0], 30)
        else: out[f"w{e['id']}"] = metric(np.array([shapely.make_valid(shapely.Polygon([(p['lon'], p['lat']) for p in e['geometry']]))]))[0]
    return out

load = lambda f: json.load(open(f'{DATA}/{f}.json'))
def dump(f, o): json.dump(o, open(f'{DATA}/{f}.json', 'w'), ensure_ascii=False, separators=(',', ':'))

def main(W, write):
    L = [x.rstrip('\n').split('\t') for x in open(os.path.join(DATA, '../tools/osm_added.tsv')) if x[0] != '#']
    ix, sr, link, deals = load('index'), load('search'), load('link'), load('deals'); gu = [load(g['c'])['rows'] for g in ix['gu']]; at = {r[0]: (k, r) for k, l in enumerate(gu) for r in l}
    new = [x for x in L if x[0] == '더하기' and x[1] not in at]; test = [] if write else [i for i in list(at) if i[0] == 'w'][::700]
    G = outline([x[1] for x in new] + test); lost = [x[1:3] for x in new if x[1] not in G]
    if lost: sys.exit(f'경계가 없는 단지: {lost}')
    test = [i for i in test if i in G]; g = np.array([G[i] for i in [x[1] for x in new] + test]); p = np.array([label_point(x) for x in g]); A = Around(W); A.measure(g, p)
    for n, i in enumerate(test, len(new)): print('지금', at[i][1][8:]); print('다시', A.row(n))
    D = Dongs(W, ix); codes = collections.defaultdict(set)
    for c, l in link.items():
        for v in l.values(): codes[v[1][:4]].add(c)
    for n, (_, i, name, key, bd, hh, yr) in enumerate(new):
        la, ln = p[n].y / KY + LAT0, p[n].x / KX + 127; k, d = D.find(la, ln, codes[key[:4]])
        if d is None: sys.exit(f'동을 못 정함: {name}')
        r = [i, name, round(la, 5), round(ln, 5), d, int(bd), int(hh), int(yr), *A.row(n)]; gu[k].append(r); link[ix['gu'][k]['c']][i] = [name, key]; sr['apt'].append([name, i, k, d]); at[i] = k, r
        ix['gu'][k]['d'][d][1] += 1; print('더함', ix['gu'][k]['n'], ix['gu'][k]['d'][d][0], r)
    for x in L:
        if x[1] not in at: continue
        k, r = at[x[1]]; c = ix['gu'][k]['c']
        if x[0] == '빼기':
            gu[k].remove(r); ix['gu'][k]['d'][r[4]][1] -= 1; sr['apt'] = [a for a in sr['apt'] if a[1] != x[1]]; link[c].pop(x[1], None); deals.get(c, {}).pop(x[1], None); print('뺌', r[:8])
        if x[0] == '고치기':
            _, i, name, keys, bd, hh, yr = x; old = r[:8]
            if name: r[1] = name; sr['apt'] = [[name, *a[1:]] if a[1] == i else a for a in sr['apt']]
            for j, v in ((5, bd), (6, hh), (7, yr)):
                if v: r[j] = int(v)
            link[c][i] = [r[1], *keys.split(',')]; deals.get(c, {}).pop(i, None); print('고침', old, '→', r[:8], link[c][i])
    if not write: return
    for g_, l in zip(ix['gu'], gu): l.sort(key=lambda r: r[1]); g_['k'] = len(l); j = load(g_['c']); j['rows'] = l; dump(g_['c'], j)
    sr['apt'].sort(key=lambda a: (a[2], a[0])); dump('search', sr); dump('link', link); json.dump(deals, open(f'{DATA}/deals.json', 'w'), ensure_ascii=False, indent=0)
    ix['ver'] = datetime.date.today().strftime('%Y%m%d') + '-' + hashlib.sha1(json.dumps([gu, link, deals], ensure_ascii=False).encode()).hexdigest()[:6]; dump('index', ix)

if __name__ == '__main__': main(sys.argv[1], '--write' in sys.argv)
