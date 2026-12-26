"""match_reb.py 로 못 붙인 단지의 세대수, 준공연도, 지번을 이웃 단지의 법정동으로 한 번 더 찾는다.

사용: python tools/match_more.py <한국부동산원 CSV> <prices 브랜치 폴더> [--write]
이미 붙인 단지의 지번에서 그 근처 법정동을 알 수 있으므로, 그 법정동에서 이름이 맞고 동 수가 크게 다르지 않은 곳이 하나일 때만 붙인다.
한 지번에 1, 2단지가 따로 등록돼 있고 지도에는 하나로 그려져 있으면 세대수를 더한다.
--write 가 없으면 이미 붙인 단지로 정확도만 재 본다.
"""
import sys, os, re, json, gzip, glob, math, collections
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from match_reb import rows, names, norm, like

DATA = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../data')

def load(csv, prices):
    ix = json.load(open(f'{DATA}/index.json')); link = json.load(open(f'{DATA}/link.json'))
    alias = collections.defaultdict(set)                           # 지번 → 실거래 자료에 적힌 이름
    for f in glob.glob(f'{prices}/raw/*.json.gz'):
        for code, l in json.load(gzip.open(f, 'rt')).items():
            for r in l: alias[f'{code[:4]}|{r[0]}|{r[1]}', r[7]].add(r[2])
    R = [r for r in rows(csv) if r['hh']]
    for r in R: r['names'] = r['names'] | {re.sub('ii+$', lambda m: str(len(m[0])), n) for n in r['names']}      # 벽산타운ii → 벽산타운2
    lot = collections.defaultdict(list)
    for r in R: lot[r['key']].append(r)
    for (k, y), ns in alias.items():                               # 지번에 단지가 하나뿐일 때만 실거래 이름을 별명으로 쓴다
        if len(lot.get(k, [])) == 1 and abs(lot[k][0]['yr'] - y) <= 1: lot[k][0]['names'] = lot[k][0]['names'] | names(*ns)
    cand = [dict(keys=[r['key']], names=r['names'], bd=r['bd'], hh=r['hh'], yr=r['yr'], n=1) for r in R]
    for k, l in lot.items():
        both = set.intersection(*(r['names'] for r in l))
        if len(l) > 1 and both and max(r['yr'] for r in l) - min(r['yr'] for r in l) <= 1:
            cand.append(dict(keys=[k], names=both, bd=sum(r['bd'] for r in l), hh=sum(r['hh'] for r in l), yr=l[0]['yr'], n=len(l)))
    for (k, y), ns in alias.items():                               # 부동산원 자료에 없는 지번은 실거래의 준공연도와 가격만이라도 붙인다
        if k not in lot and y: cand.append(dict(keys=[k], names=names(*ns), bd=0, hh=0, yr=y, n=0))
    apt = []
    for g in ix['gu']:
        for r in json.load(open(f"{DATA}/{g['c']}.json"))['rows']:
            apt.append(dict(gu=g['c'], id=r[0], n=r[1], la=r[2], ln=r[3], dong=g['d'][r[4]][0], bd=r[5], hh=r[6], yr=r[7], keys=link.get(g['c'], {}).get(r[0], [None])[1:]))
    return cand, apt

def near(a, linked):
    """가까운 단지 12곳(1.2km 안)이 속한 법정동"""
    c = math.cos(math.radians(a['la'])); d = []
    for b in linked:
        y, x = (b['la'] - a['la']) * 111000, (b['ln'] - a['ln']) * 111000 * c
        if b is not a and abs(x) < 1200 and abs(y) < 1200: d.append((x * x + y * y, b['keys'][0].rsplit('|', 1)[0]))
    return {u for _, u in sorted(d)[:12]}

plain = lambda ns: {n for n in ns if not re.search(r'(마을|타운|단지)\d*$', n)}      # '느티마을' 처럼 여러 단지가 함께 쓰는 이름

def find(a, um, by, used):
    me = names(a['n']) or {norm(a['n'])}; d = re.sub(r'\d+|본동$|[동읍면가리]$', '', a['dong']); base = {re.sub(r'\d', '', u.split('|')[1])[:-1] for u in um} | {d}
    for p in base: me |= {n[len(p):] for n in me if p and n.startswith(p) and len(n) - len(p) > 1}
    first = {n[:-1] for n in me if re.search(r'\D1$', n)}            # 1차는 자료에 차수 없이 적힌 경우가 있다
    hit = []
    for u in um:
        dong = re.sub(r'\d', '', u.split('|')[1])[:-1]
        for c in by.get(u, []):
            if used.intersection(c['keys']): continue
            them = c['names'] | {n[len(dong):] for n in c['names'] if dong and n.startswith(dong) and len(n) - len(dong) > 1}
            s = like(me, them) or 2 * bool(first & them); q = a['bd'] / c['bd'] if a['bd'] and c['bd'] else 0
            if s == 3 and .4 <= q <= 2.5 or s == 2 and .7 <= q <= 1.4 and (first & them or like(me, plain(them)) == 2) or s == 3 and not c['hh']: hit.append((s, -abs(math.log(q)) if q else 0, c))
    if not hit: return None
    top = max(h[0] for h in hit); hit = sorted((h for h in hit if h[0] == top), key=lambda h: -h[1])
    if len(hit) > 1 and (hit[0][1] < -.2 or hit[0][1] - hit[1][1] < .25): return None      # 이름이 같은 곳이 여럿이면 동 수가 확실히 가까운 하나만
    return hit[0][2]

def main(csv, prices, write):
    cand, apt = load(csv, prices); linked = [a for a in apt if a['keys']]
    by = collections.defaultdict(list)
    for c in cand: by[c['keys'][0].rsplit('|', 1)[0]].append(c)
    owner = collections.Counter(k for a in linked for k in a['keys']); every = set(owner)
    if not write:
        hit = good = 0; bad = []
        for a in linked[::3]:
            c = find(a, near(a, linked), by, {k for k in every if k not in a['keys'] or owner[k] > 1})
            if c: hit += 1; ok = c['hh'] == a['hh']; good += ok; ok or bad.append((a['n'], a['bd'], a['hh'], a['keys'], c['names'], c['bd'], c['hh'], c['keys']))
        print(f'이미 붙인 {len(linked[::3])}곳 가운데 {hit}곳을 다시 찾았고 {good}곳이 같음 ({good / hit:.1%})'); print(*bad[:12], sep='\n')
    got = collections.defaultdict(list)
    for a in apt:
        if a['keys'] or a['hh']: continue
        c = find(a, near(a, linked), by, every)
        if c: got[c['keys'][0]].append((a, c))
    got = [x[0] for x in got.values() if len(x) == 1]              # 지도의 두 단지가 같은 곳을 가리키면 둘 다 비운다
    print(f"빈 단지 {sum(not a['keys'] and not a['hh'] for a in apt)}곳 가운데 {len(got)}곳을 찾음")
    for a, c in sorted(got, key=lambda x: -x[0]['bd'])[:40]: print(a['n'], a['bd'], '→', sorted(c['names'])[:2], c['bd'], c['hh'], c['yr'], c['keys'])
    if not write: return
    link = json.load(open(f'{DATA}/link.json')); new = {(a['gu'], a['id']): c for a, c in got}
    for gu in {a['gu'] for a, _ in got}:
        j = json.load(open(f'{DATA}/{gu}.json'))
        for r in j['rows']:
            if (gu, r[0]) in new: c = new[gu, r[0]]; r[6] = c['hh']; r[7] = c['yr'] or r[7]; link[gu][r[0]] = [r[1], *c['keys']]
        json.dump(j, open(f'{DATA}/{gu}.json', 'w'), ensure_ascii=False, separators=(',', ':'))
    json.dump(link, open(f'{DATA}/link.json', 'w'), ensure_ascii=False, separators=(',', ':'))

if __name__ == '__main__': main(sys.argv[1], sys.argv[2], '--write' in sys.argv)
