"""한국부동산원 '공동주택 단지 식별정보' CSV(아파트만)를 지도 단지에 붙인다.

이 자료에는 좌표가 없어서 도로명주소, 이름, 동, 단지 옆 길 이름으로 찾는다.
확실한 단서부터 차례로 쓰고, 어느 단계든 후보가 둘 이상이면 붙이지 않는다(틀린 값보다 빈칸이 낫다).
"""
import csv, io, re, collections, difflib

SIDO = ('서울특별시', '경기도')
SAME = [('이편한세상', 'e편한세상'), ('더샾', '더샵'), ('에스케이', 'sk'), ('엘지', 'lg'), ('케이씨씨', 'kcc'), ('엘에이치', 'lh'), ('에스에이치', 'sh'),
        ('지에스', 'gs'), ('푸르지오', '푸르지오'), ('캐슬', '캐슬'), ('주공그린빌', '그린빌'), ('반도유보라', '유보라'), ('아이파크', 'i파크'), ('ipark', 'i파크')]
def norm(n):
    n = re.sub(r'[\s·\-_,.\'"]', '', (n or '').lower())
    for a, b in SAME: n = n.replace(a, b)
    n = re.sub(r'제(?=\d)', '', n)
    n = re.sub(r'(?<=\d)(단지|차)', '', n)
    return re.sub(r'아파트|주상복합|단지|[^0-9a-z가-힣]', '', n)
def names(*ns):
    s = set()
    for n in ns:
        n = re.sub(r'\([\d\-,\s]*동?\)', '', n or '')             # '(29동)', '(121-4)' 는 이름이 아니다
        s |= {norm(n), norm(re.sub(r'\([^)]*\)', '', n))}
    return {x for x in s if len(x) > 1 and not x.isdigit()}
digits = lambda s: sorted(re.findall(r'\d+', s))
stem = lambda d: re.sub(r'\d+|제(?=\d)|본동$|[동읍면가리]$', '', d or '')
squash = lambda s: re.sub(r'\s', '', s or '')

def rows(path):
    b = open(path, 'rb').read()
    try: t = b.decode('utf-8-sig')
    except UnicodeDecodeError: t = b.decode('cp949')
    for r in csv.DictReader(io.StringIO(t)):
        r = {k.strip(): (v or '').strip() for k, v in r.items() if k}
        if r['단지종류'] != '1': continue                            # 1 아파트, 2 연립, 3 다세대
        w = r['주소'].split()
        if len(w) < 3 or w[0] not in SIDO: continue
        m = re.match(r'(.*[로길])\s*(\d+(?:-\d+)?)', r['도로명주소'])
        num = lambda k: int(re.sub(r'\D', '', r[k]) or 0)
        y = int((re.sub(r'\D', '', r['사용승인일']) + '0000')[:4])
        yield dict(key=f"{r['필지고유번호'][:4]}|{' '.join(w[2:-1])}|{w[-1]}", gu=w[1], dong={stem(x) for x in w[2:4] if re.search('[동읍면가리로]$', x)}, road=squash(m[1]) if m else '', no=m[2] if m else '',
                   bd=num('동수'), hh=num('세대수'), yr=y if 1950 < y < 2100 else 0, names=names(r['단지명_공시가격'], r['단지명_건축물대장'], r['단지명_도로명주소']))

def like(a, b):
    """이름이 얼마나 같은가: 3 같음, 2 한쪽이 다른 쪽을 품음, 1 비슷함, 0 다름. 숫자(차수·단지)가 서로 다르면 0"""
    best = 0
    for x in a:
        for y in b:
            if x == y: return 3
            if digits(x) != digits(y): continue                    # 한쪽에만 숫자가 있는 경우를 받아 주면 2차가 1차에 붙는다
            p, q = sorted((re.sub(r'\d', '', x), re.sub(r'\d', '', y)), key=len)
            if len(p) > 1 and p in q: best = 2
            elif best < 1 and len(p) > 2 and len(set(p) & set(q)) * 2 > len(set(p)) and difflib.SequenceMatcher(None, p, q).ratio() >= .7: best = max(best, 1)
    return best

def match(path, cand, gus, gi, dong, roads):
    R = [r for r in rows(path) if r['hh']]
    known = {r['gu'] for r in R}
    def place(g):                                                  # '수원시 팔달구' 는 자료에 '수원팔달구', 새로 생긴 화성시의 구는 '화성시' 로 적혀 있다
        k = re.sub('시$', '', g['city']) + g['n'] if g['city'] else g['n']
        return k if k in known else g['city']
    by_gu = collections.defaultdict(list)
    for i, r in enumerate(R): by_gu[r['gu']].append(i)
    out, used = {}, set()
    pairs = collections.defaultdict(list)                          # 단지마다 이름이나 주소가 닿는 후보와 단서
    for c, x in enumerate(cand):
        t = x['tag']; st, no = squash(t.get('addr:street')), squash(t.get('addr:housenumber'))
        nm = names(x['n']) or {norm(x['n'])}; d = stem(dong[c]); nb = len(x['b'])
        nm |= {n[len(d):] for n in nm if d and n.startswith(d) and len(n) - len(d) > 1}
        for i in by_gu[place(gus[gi[c]])]:
            r = R[i]; addr = bool(st) and (st, no) == (r['road'], r['no']); s = like(nm, r['names'])
            road = r['road'] in roads[c] or st == r['road'] != ''
            if s or addr or road and nb == r['bd']: pairs[c].append((i, dict(addr=addr, s=s, road=road, dong=d in r['dong'], bd=nb == r['bd'], near=nb and .5 <= r['bd'] / nb <= 2, big=nb >= 5, long=max(map(len, nm)) >= 4)))
    steps = [
        ('주소+이름', lambda e: e['addr'] and e['s']),
        ('주소+동수', lambda e: e['addr'] and e['bd']),
        ('이름+길', lambda e: e['s'] == 3 and e['road']),
        ('이름+동', lambda e: e['s'] == 3 and e['dong']),
        ('비슷한 이름+길+동', lambda e: e['s'] and e['road'] and e['dong']),
        ('품은 이름+길', lambda e: e['s'] == 2 and e['road'] and e['near']),
        ('비슷한 이름+동+동수', lambda e: e['s'] and e['dong'] and e['bd']),
        ('길+동+동수', lambda e: e['road'] and e['dong'] and e['bd'] and e['big']),
        ('구에서 하나뿐인 이름', lambda e: e['s'] == 3 and e['long']),
    ]
    for _, ok in steps:
        hit = collections.defaultdict(list)
        for c, ps in pairs.items():
            if c in out: continue
            h = [i for i, e in ps if i not in used and ok(e)]
            if len(h) > 1:                                         # 여럿이면 이름이 똑같은 것, 그다음 동 수까지 같은 것 하나만 남을 때 고른다
                e = dict(ps); h = [i for i in h if e[i]['s'] == 3] or h
                if len(h) > 1: h = [i for i in h if e[i]['bd']]
            if len(h) == 1: hit[h[0]].append(c)
        for i, cs in hit.items():
            if len(cs) == 1: out[cs[0]] = i; used.add(i)
    # 한 단지가 동마다 따로 등록된 경우: 동 수의 합이 지도와 같으면 더하고, 확인되지 않으면 비운다
    twin = collections.defaultdict(set)
    for i, r in enumerate(R):
        for n in r['names']: twin[r['gu'], r['road'].split('로')[0], n].add(i)
    info, link = {}, {}                                            # link: 실거래가를 붙일 때 쓰는 '지역코드 4자리|법정동|지번'
    for c, i in list(out.items()):
        r, nb = R[i], len(cand[c]['b'])
        same = {i} | {j for n in r['names'] for j in twin[r['gu'], r['road'].split('로')[0], n] if R[j]['dong'] & r['dong'] and abs(R[j]['yr'] - r['yr']) <= 1}
        if len(same) > 1 and nb >= 2 and sum(R[j]['bd'] for j in same) == nb and not (same - {i}) & used:
            info[c] = sum(R[j]['hh'] for j in same), r['yr']; link[c] = sorted({R[j]['key'] for j in same})
        elif nb >= 3 and (r['bd'] == 1 or len(same) > 1 and r['bd'] < nb / 2): continue
        else: info[c] = r['hh'], r['yr']; link[c] = [r['key']]
    return info, link
