"""아직 실거래가가 안 붙은 단지를, 아직 어느 단지에도 안 붙은 거래의 이름으로 한 번 더 찾는다.

사용: python tools/match_deals.py <prices 브랜치 폴더> [--write]     (add_missing.py 까지 끝난 뒤에 실행한다)
앞 단계는 이름의 숫자가 다르면 붙이지 않아서, 실거래에는 '올림픽파크포레온' 하나로 신고되는데 지도에는 1~4단지로 나뉜 곳이 모두 빠졌다.
여기서는 'n단지'를 뗀 이름이 똑같고, 이웃 단지들의 법정동과 거래의 법정동이 같을 때만 붙인다. 거래 이름에 단지 번호가 있으면 번호가 같은 것만 쓴다.
결과는 data/deals.json: {구: {단지: [섞임, '<구 앞 4자리>|<법정동>|<지번>|<이름>', ...]}}. 섞임이 1이면 다른 단지의 거래가 섞였을 수 있어 앱이 알린다. 비어 있던 준공연도도 채운다.
이름이 크게 달라 위 규칙으로 못 찾는 곳은 tools/same_names.tsv 에 따로 견줘 적어 둔 것을 쓴다. 잘못 이어졌던 단지는 tools/wrong_links.tsv 를 보고 먼저 끊는다. 이미 붙은 단지나 지번은 건너뛴다.
--write 가 없으면 이미 붙은 단지를 안 붙은 것처럼 가리고 다시 찾아 정확도를 잰다.
"""
import sys, os, re, json, gzip, glob, math, collections, datetime, hashlib
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from match_reb import norm

DATA = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../data')
base = lambda n: norm(re.sub(r'제?\d+(\s*[,~·]\s*\d+)*\s*(?=단지)', '', re.sub(r'\([^)]*\)', '', n or '')))
num = lambda n: (re.findall(r'(?<![\d,~·])(\d+)\s*단지', n) or [''])[-1].lstrip('0')      # '1,2단지' 는 한 단지의 번호가 아니다
dist = lambda a, b: math.hypot((a['la'] - b['la']) * 111000, (a['ln'] - b['ln']) * 88500)

# 한 번 더 볼 때 쓰는 이름: '마을', '주공', 동 이름, 숫자를 뗀다. 숫자는 same() 이 따로 본다
def bare(n, umd):
    n = re.sub(r'마을|주공|\d+', '', base(n)); d = re.sub(r'\d', '', umd.split()[-1])[:-1]
    return {x for x in (n, n.replace(d, '', 1)) if len(x) > 1}
nos = lambda n: set(re.findall(r'\d+', re.sub(r'\([^)]*\)', '', n)))
def same(a, l):
    """거래에 적힌 숫자는 지도 이름에도 있어야 하고, 지도의 '2차'는 거래에도 있어야 한다. 1은 자주 빠지므로 봐준다"""
    d = set().union(*map(nos, l)) - {'1'}; cha = set(re.findall(r'(\d+)\s*차', a)) - {'1'}
    return d <= nos(a) and cha <= d

# 한국부동산원 자료에는 옛 동 이름이 남아 있는데 실거래는 모두 새 이름으로 신고된다. 그대로 두면 그 동의 단지가 모두 거래 없는 곳이 된다
RENAMED = {'4159|오산동|': '4159|여울동|'}                            # 화성시 동탄역 둘레
def renamed(k):
    for a, b in RENAMED.items():
        if k.startswith(a): return b + k[len(a):]
    return k

def load(prices):
    link = json.load(open(f'{DATA}/link.json')); apt = []
    for l in link.values():
        for v in l.values(): v[1:] = map(renamed, v[1:])
    for g in json.load(open(f'{DATA}/index.json'))['gu']:
        for r in json.load(open(f"{DATA}/{g['c']}.json"))['rows']:
            apt.append(dict(gu=g['c'], id=r[0], n=r[1], la=r[2], ln=r[3], yr=r[7], b=base(r[1]), keys=link.get(g['c'], {}).get(r[0], [None])[1:]))
    deal = collections.defaultdict(collections.Counter)             # (구, 법정동, 번호 뗀 이름) → (지번, 실거래에 적힌 이름)마다 거래 수
    built = collections.defaultdict(collections.Counter)
    for f in glob.glob(f'{prices}/raw/*.json.gz'):
        for code, l in json.load(gzip.open(f, 'rt')).items():
            for r in l: k = code[:4], r[0], base(r[2]); deal[k][r[1], r[2]] += 1; built[k][r[7]] += 1
    return link, apt, deal, built

def find(todo, known, deal, built, taken):
    """todo 의 단지마다 (구, 법정동, 이름). known 은 이미 지번을 아는 단지, taken 은 이미 쓰인 지번"""
    out = {}; cell = collections.defaultdict(list); near = collections.defaultdict(list)
    for k in deal:
        if not any(f'{k[0]}|{k[1]}|{j}' in taken for j, _ in deal[k]): near[k[:2]].append(k)
    for a in known: cell[int(a['la'] * 80), int(a['ln'] * 80)].append(a)
    for a in todo:
        y, x = int(a['la'] * 80), int(a['ln'] * 80)
        l = sorted((dist(a, b), i, b) for i, b in enumerate(b for p in (-1, 0, 1) for q in (-1, 0, 1) for b in cell[y + p, x + q]))[:12]
        umd = {tuple(k.split('|')[:2]) for d, _, b in l if d < 1200 for k in b['keys']}
        c = [k for u in umd for k in near[u] if len(a['b']) > 2 and k[2] == a['b']] or [k for u in umd for k in near[u] if bare(a['n'], u[1]) & bare(k[2], u[1]) and same(a['n'], [n for _, n in deal[k]])]
        if len(c) == 1 and (not a['yr'] or abs(built[c[0]].most_common(1)[0][0] - a['yr']) <= 1): out[a['id']] = c[0]
    by = collections.defaultdict(list)
    for a in todo:
        if a['id'] in out: by[out[a['id']]].append(a)
    for k, l in list(by.items()):                                    # 이름이 똑같은 곳이 있으면 비슷한 곳은 뺀다
        if any(a['b'] == k[2] for a in l): by[k] = [a for a in l if a['b'] == k[2]]
        elif len(l) > 1: by[k] = []
        for a in l:
            if a not in by[k]: del out[a['id']]
    for k, l in by.items():                                          # 같은 이름이 멀리 떨어져 있으면 다른 단지일 수 있다
        if l and max(dist(a, b) for a in l for b in l) > 1000:
            for a in l: del out[a['id']]
    return out

def tsv(f): return [x.rstrip('\n').split('\t') for x in open(os.path.join(DATA, '../tools', f)) if x[0] != '#']

def main(prices, write):
    link, apt, deal, built = load(prices); fix = {i: (int(h), int(y)) for i, h, y, _ in tsv('wrong_links.tsv')}
    for a in apt:
        if a['id'] in fix: a['keys'] = []; a['yr'] = fix[a['id']][1]; link.get(a['gu'], {}).pop(a['id'], None)
    known = [a for a in apt if a['keys']]; todo = [a for a in apt if not a['keys']]
    taken = {k for a in known for k in a['keys']}
    if not write:
        hit = bad = 0; wrong = []
        for part in range(5):                                        # 다섯 묶음으로 나눠 가리고 다시 찾는다
            hide = [a for i, a in enumerate(known) if i % 5 == part]; ids = {a['id'] for a in hide}
            rest = [a for a in known if a['id'] not in ids]
            for i, k in find(hide, rest, deal, built, {k for a in rest for k in a['keys']}).items():
                a = next(a for a in hide if a['id'] == i); ok = any(f'{k[0]}|{k[1]}|{j}' in a['keys'] for j, _ in deal[k]); hit += ok; bad += not ok
                if not ok: wrong.append((a['n'], a['keys'], k, dict(deal[k])))
        print(f'가린 단지로 재 본 정확도: 찾은 {hit + bad}곳 중 틀림 {bad}곳'); print(*wrong[:40], sep='\n')
    out = find(todo, known, deal, built, taken); by = collections.defaultdict(list)
    for a in todo:
        if a['id'] in out: by[out[a['id']]].append(a)
    new = collections.defaultdict(dict); year = {}
    for k, l in by.items():
        for a in l:
            use = {x: c for x, c in deal[k].items() if num(x[1]) == num(a['n'])}; mix = 0
            if not use: use = {x: c for x, c in deal[k].items() if not num(x[1]) or not num(a['n'])}; mix = 1   # 실거래나 지도 한쪽에만 번호가 있다
            lot = [0] if not use else [int(re.sub(r'\D', '', j.split('-')[0]) or 0) for j, _ in use]
            if not use or max(lot) - min(lot) > (15 if len({num(n) for _, n in use}) < 2 else 60): continue         # 번지가 멀리 떨어져 있으면 이름만 같은 다른 단지일 수 있다
            new[a['gu']][a['id']] = [int(mix or len([b for b in l if num(b['n']) == num(a['n'])]) > 1), *sorted(f'{k[0]}|{k[1]}|{j}|{n}' for j, n in use)]
            if not a['yr']: year[a['id']] = built[k].most_common(1)[0][0]
            print(sum(use.values()), a['n'], new[a['gu']][a['id']])
    gu = {a['id']: a for a in todo}; hand = collections.defaultdict(lambda: [0])
    for k, mix, ids, _ in tsv('same_names.tsv'):
        for i in ids.split():
            if i in gu and k.rsplit('|', 1)[0] not in taken: hand[i][0] |= int(mix); hand[i].append(k)
    for i, l in hand.items():
        a = gu[i]; new[a['gu']][i] = l; y = collections.Counter()
        for k in l[1:]: c, u, _, n = k.split('|', 3); y.update(built[c, u, base(n)])
        if y and not a['yr']: year[i] = y.most_common(1)[0][0]
    new = {g: l for g, l in new.items() if l}
    print(f'새로 붙인 단지 {sum(map(len, new.values()))}곳, 거래 {sum(sum(deal[k].values()) for k in by):,}건')
    if not write: return
    json.dump(new, open(f'{DATA}/deals.json', 'w'), ensure_ascii=False, indent=0)
    json.dump(link, open(f'{DATA}/link.json', 'w'), ensure_ascii=False, separators=(',', ':'))
    for gu in {*new, *(a['gu'] for a in apt if a['id'] in fix)}:
        f = f'{DATA}/{gu}.json'; o = json.load(open(f))
        for r in o['rows']:
            if r[0] in fix: r[6], r[7] = fix[r[0]]
            r[7] = r[7] or year.get(r[0], 0)
        json.dump(o, open(f, 'w'), ensure_ascii=False, separators=(',', ':'))
    ix = json.load(open(f'{DATA}/index.json')); ix['ver'] = datetime.date.today().strftime('%Y%m%d') + '-' + hashlib.sha1(json.dumps([new, year, fix], ensure_ascii=False).encode()).hexdigest()[:6]
    json.dump(ix, open(f'{DATA}/index.json', 'w'), ensure_ascii=False, separators=(',', ':'))

if __name__ == '__main__': main(sys.argv[1], '--write' in sys.argv)
