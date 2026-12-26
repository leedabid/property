"""match_more.py 로도 못 붙인 단지를, 주변 가게의 주소로 알아낸 지번·도로명 위치로 찾는다.

사용: python tools/match_place.py <한국부동산원 CSV> <prices 브랜치 폴더> <place.parquet> [K-apt 단지 기본정보.xlsx] [--write]
     place.parquet: python tools/fetch.py places place place geometry,addresses

한국부동산원 자료에는 좌표가 없다. 그래서 장소 자료(가게 등)의 주소와 좌표로 '이 지번은 여기쯤'이라는 표를 만들고,
위치, 이름, 동 수가 함께 맞는 등록이 하나일 때만 붙인다. 테라스하우스처럼 연립·다세대로 등록된 곳도 본다.
건설사별로 나뉘어 등록된 단지는 동 수의 합이 지도와 같을 때만 세대수를 더한다.
K-apt 파일(https://www.data.go.kr/data/15073271/fileData.do, 매주 금요일 갱신)을 주면, 한국부동산원 자료로 못 찾은 곳만 그 자료로 한 번 더 찾는다.
--write 가 없으면 이미 붙인 단지 셋 중 하나로 정확도만 재 본다(자기 위치는 쓰지 않는다).
"""
import sys, os, re, csv, json, math, collections, statistics, multiprocessing
import pyarrow.parquet as pq, shapely
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from match_reb import rows, names, norm, like, squash
import match_more

DATA = match_more.DATA
FIX = [('레미안', '래미안'), ('프루지오', '푸르지오'), ('에스클래스', 's클래스'), ('sclass', 's클래스'), ('이에스에이', 'esa'), ('타운하우스', ''), ('엔에이치에프', 'nhf')]
BRAND = ('래미안 푸르지오 힐스테이트 자이 i파크 e편한세상 롯데캐슬 더샵 아너스빌 휴먼시아 상떼빌 휴먼빌 어울림 하늘채 스위첸 데시앙 쌍용 우미린 호반 부영 센트레빌 한신 삼성 현대 삼익 한양 대림 벽산 두산 '
         '청구 우성 삼환 극동 동아 신동아 태영 풍림 스타힐스 꿈에그린 리슈빌 반도 중흥 한라 코오롱 금호 경남 동부 선경 삼호 라이프 주공 임광 보성 신안 대우 유원 건영 성원 롯데 엘크루 월드메르디앙 유보라 뜨란채').split()
COMMON = re.compile(r'(마을|타운|신도시|시범|자연앤)')           # 여러 단지가 함께 쓰는 말
stem = lambda d: re.sub(r'\d+|본동$|[동읍면가리]$', '', d)
key = lambda n: (re.sub(r'\d', '', n), tuple(sorted(re.findall(r'\d+', n))))      # 서초10차상지리츠빌 = 서초상지리츠빌10차
dist = lambda a, b: math.hypot((a[0] - b[0]) * 111000, (a[1] - b[1]) * 88300)

# ---------- 이름 ----------
def fix(ns):
    out = set()
    for n in ns:
        for a, b in FIX: n = n.replace(a, b)
        out.add(n)
    return out
def alias(ns):
    """괄호 안 이름과, '101,102동' 같은 동 번호를 뺀 이름도 별명으로 쓴다"""
    s = set()
    for n in filter(None, ns):
        for p in re.findall(r'\(([^)]*)\)', n) + [re.sub(r'\([^)]*\)', '', n), n]:
            s |= names(re.sub(r'(?:제?\d{2,4}|[A-Za-z가-하])\s*(?:[,~\-]\s*\d{2,4}\s*)*동(?=$|[\s,)])', '', p))
    return s
def variants(ns, dongs): return set(ns) | {n[len(d):] for d in dongs for n in ns if d and n.startswith(d) and len(n) - len(d) > 1}
def common(x, y):
    """두 이름이 함께 가진 가장 긴 조각의 길이"""
    best = 0
    for i in range(len(x)):
        while i + best < len(x) and x[i:i + best + 1] in y: best += 1
    return best
def piece(a, b, dongs):
    """동 이름과 흔한 말을 뺀 이름이 몇 글자나 이어서 같은가. 번호가 어긋나는 짝은 보지 않는다"""
    best = 0
    for x in a:
        for y in b:
            p, q = set(re.findall(r'\d+', x)), set(re.findall(r'\d+', y))
            if p and q and not p & q: continue
            x_, y_ = re.sub(r'\d', '', x), re.sub(r'\d', '', y)
            for d in filter(None, dongs): x_, y_ = x_.replace(d, ''), y_.replace(d, '')
            y_ = COMMON.sub(' ', y_); best = max([best] + [common(w, y_) for w in COMMON.sub(' ', x_).split()])
    return best
def brands(ns):
    n = ' '.join(ns); b = {x for x in BRAND if x in n}
    return {x for x in b if not any(x != y and x in y for y in b)}
def clash(a, c):
    """건설사 이름이 다르거나, 양쪽 모두 번호가 있는데 하나도 안 겹치면 다른 단지로 본다"""
    x, y = brands(a['names']), brands(c['names'])
    if x and y and not x & y: return True
    num = lambda ns, dong: {d for n in ns for d in re.findall(r'\d+', re.sub(r'(동탄|판교|위례|운정|태전|세교)2', r'\1', n))}
    p, q = num(a['names'], a), num(c['names'], c)
    return bool(p and q and not p & q)

# ---------- 등록 자료와 지도 단지 ----------
def load(path, prices):
    cand, apt = match_more.load(path, prices); extra = collections.defaultdict(set); addr = {}; where = {}
    b = open(path, 'rb').read()
    try: t = b.decode('utf-8-sig')
    except UnicodeDecodeError: t = b.decode('cp949')
    for r in csv.DictReader(t.splitlines()):
        r = {k.strip(): (v or '').strip() for k, v in r.items() if k}; w = r['주소'].split()
        if len(w) < 3 or w[0] not in ('서울특별시', '경기도'): continue
        n = lambda k: int(re.sub(r'\D', '', r[k]) or 0)
        hh, bd, y = n('세대수'), n('동수'), int((re.sub(r'\D', '', r['사용승인일']) + '0000')[:4]); y = y if 1950 < y < 2100 else 0
        k = f"{r['필지고유번호'][:4]}|{' '.join(w[2:-1])}|{w[-1]}"; ns = {r[c] for c in ('단지명_공시가격', '단지명_건축물대장', '단지명_도로명주소')}
        where[k] = w[1]; m = re.match(r'(.*[로길])\s*(\d+(?:-\d+)?)', r['도로명주소']); addr[k, hh, y] = (squash(m[1]), m[2]) if m else None
        if r['단지종류'] == '1': extra[k, hh] |= alias(ns)
        elif hh and (r['단지종류'] == '2' or bd > 1) and (al := names(*ns) | alias(ns)): cand.append(dict(keys=[k], names=al, bd=bd, hh=hh, yr=y, n=1, row=True))
    for c in cand:
        k = c['keys'][0]
        if c['n'] == 1: c['names'] = c['names'] | extra.get((k, c['hh']), set())
        c['apt'] = 'row' not in c; c['names'] = fix(c['names']); c['road'] = addr.get((k, c['hh'], c['yr'])); c['dong'] = stem(re.sub(r'\d', '', k.split('|')[1].split()[-1])); c['gu'] = where.get(k, '')
    rows_ = collections.defaultdict(list)
    for c in cand:
        if c['n'] == 1 and c['hh'] and c['apt']: rows_[c['keys'][0]].append(c)
    for c in cand:                                                  # match_more 가 한 지번의 등록을 더해 만든 후보도 무엇을 더했는지 안다
        if c['n'] > 1: c['parts'] = rows_[c['keys'][0]]
    for a in apt: a['names'] = fix((names(a['n']) or {norm(a['n'])}) | alias([a['n']])); a['p'] = (a['la'], a['ln']); a['d'] = stem(a['dong'])
    return cand, apt

def load_kapt(path, cand, apt):
    """공동주택관리정보시스템의 단지 기본정보. 새 아파트와 임대 단지가 더 들어 있다. 이미 붙인 단지의 지번에 있는 것은 뺀다"""
    import openpyxl, warnings
    warnings.simplefilter('ignore'); code = {}
    for c in cand:
        k = c['keys'][0].split('|'); code[c['gu'], k[1]] = k[0]
    s = openpyxl.load_workbook(path, read_only=True).worksheets[0]; s.reset_dimensions(); it = s.iter_rows(values_only=True); next(it); head = list(next(it)); out = []
    for r in it:
        r = dict(zip(head, r))
        if r['시도'] not in ('서울특별시', '경기도'): continue
        hh, name = int(float(r['세대수'] or 0)), str(r['단지명'] or ''); um = ' '.join(filter(None, (r['읍면'], r['동리']))); y = int((str(r['사용승인일'] or '') + '0000')[:4])
        lots = re.findall(re.escape(um) + r' (산?\d+(?:-\d+)?)', r['법정동주소'] or ''); m = re.search(r'(\S*[로길])\s*(\d+(?:-\d+)?)', r['도로명주소'] or '')
        if not hh or not lots or (r['시군구'], um) not in code: continue
        out.append(dict(keys=list(dict.fromkeys(f"{code[r['시군구'], um]}|{um}|{n}" for n in lots)), names=fix((names(name) or {norm(name)}) | alias([name])), bd=int(float(r['동수'] or 0)), hh=hh, yr=y if 1950 < y < 2100 else 0,
                        n=1, apt=True, kapt=True, road=(m[1], m[2]) if m else None, dong=stem(re.sub(r'\d', '', um.split()[-1]))))
    return out
def joined(kapt, apt):
    """한 지번의 여러 단지를 더한 세대수가 들어간 단지 → (단지, 그 지번의 K-apt 단지들, 이름과 동 수가 같은 자기 자료)"""
    lot = collections.defaultdict(list)
    for c in kapt:
        for k in c['keys']: lot[k].append(c)
    for a in apt:
        l = lot.get(a['keys'][0], []) if len(a['keys']) == 1 and a['hh'] else []
        if len(l) > 1 and sum(c['hh'] for c in l) == a['hh']:
            v = {key(n) for n in variants(a['names'], (a['d'],))}
            yield a, l, [c for c in l if c['bd'] == a['bd'] and v & {key(n) for n in variants(c['names'], (a['d'], c['dong']))}]
def unused(kapt, apt, new):
    """K-apt 단지 가운데 이미 붙인 단지와 같은 지번이고, 그 지번에 하나뿐이거나 이름·세대수가 같은 것을 뺀다"""
    lot = collections.Counter(k for c in kapt for k in c['keys']); use = collections.defaultdict(list)
    for a in apt:
        hh, keys = new.get(id(a), (a['hh'], a['keys']))
        for k in keys if hh else (): use[k].append((a, hh))
    return {id(c) for c in kapt if any(lot[k] == 1 or hh == c['hh'] or like(a['names'], c['names']) > 1 for k in c['keys'] for a, hh in use.get(k, ()))}

# ---------- 주소 → 위치 ----------
INI = 'g kk n d tt r m b pp s ss _ j jj ch k t p h'.replace('_', '-').split(); INI[11] = ''
MID = 'a ae ya yae eo e yeo ye o wa wae oe yo u wo we wi yu eu ui i'.split()
FIN = ['', *'k k k n n n t l k m l l l p l m p p t t ng t t k t p t'.split()]
LINK = {1: 'g', 2: 'kk', 4: 'n', 7: 'd', 8: 'r', 16: 'm', 17: 'b', 19: 's', 20: 'ss', 21: 'ng', 22: 'j', 23: 'ch', 25: 't', 26: 'p', 27: ''}
def roman(w):
    """주소의 로마자 표기(논현 → nonhyeon). 소리가 바뀌는 흔한 경우만 다룬다"""
    s = [ord(c) - 44032 for c in w]; out = ''
    if any(x < 0 or x > 11171 for x in s): return ''
    s = [(x // 588, x // 28 % 21, x % 28) for x in s]
    for i, (l, v, t) in enumerate(s):
        ini = INI[l]; p = FIN[s[i - 1][2]] if i else ''; fin = FIN[t]
        if p == 'l' and l in (5, 2) or p == 'n' and l == 5: ini = 'l'
        elif l == 5 and p: ini = 'n'
        if i + 1 < len(s):
            n = s[i + 1][0]
            if n == 11: fin = LINK.get(t, fin)
            elif n in (2, 5, 6): fin = {'k': 'ng', 'p': 'm', 't': 'n'}.get(fin, fin)
            if n == 5 and fin == 'n': fin = 'l'
        out += ini + MID[v] + fin
    return out

def addresses(parquet, cand):
    """장소 자료의 주소를 읽어 {('길' 또는 '지번', 이름): [(번호, 좌표)]} 로 만든다"""
    dongs = {c['keys'][0].split('|')[1].split()[-1] for c in cand}; roads = {c['road'][0] for c in cand if c['road']}
    rd, rr = collections.defaultdict(set), collections.defaultdict(set)
    for d in dongs:
        if (m := re.fullmatch(r'([가-힣]+)([동리가])', d)) and roman(m[1]): rd[roman(m[1]) + roman(m[2])].add(d)
    for r in roads: rr[''.join(p if p.isdigit() else roman(p) or '?' for p in re.findall(r'\d+|[가-힣]+', r))].add(r)
    LEFT, RIGHT = r'(?<![\d-])(\d+(?:-\d+)?)(?:번지)?[,\s]*\|', r'\|[,\s]*(\d+(?:-\d+)?)(?![\w-])'
    t = pq.read_table(parquet, columns=['geometry', 'addresses']).to_pylist(); g = shapely.from_wkb([x['geometry'] for x in t]); out = collections.defaultdict(set)
    for x, ln, la in zip(t, shapely.get_x(g), shapely.get_y(g)):
        f = ((x['addresses'] or [{}])[0] or {}).get('freeform') or ''; hit = set()
        for m in re.finditer(r'([가-힣]+\d*[가-힣]*[로길](?:\s?\d+[가-힣]?(?:번)?길)?)\s*(지하\s*)?(\d+(?:-\d+)?)(?![\d]*\s?(?:번?길|층|호|동))', f):
            if squash(m[1]) in roads and not m[2]: hit.add(('길', squash(m[1]), m[3]))
        for m in re.finditer(r'([가-힣]+\d*(?:동\d?가?|리|가))\s*(산\s*)?(\d+(?:-\d+)?)(?!\s?(?:동|층|호|\d))', f):
            if m[1] in dongs and not m[2]: hit.add(('지번', m[1], m[3]))
        if not hit and re.search('[a-z]{3}', f):
            q = f.lower(); m = re.search(r"([a-z][a-z'\-]*?)-?(ro|daero)[\s,]*(?:(\d+)\s?([a-z]{2})?-?\s?(beon)?-?\s?gil)?", q)
            if m: kind, v = '길', rr.get(re.sub(r"[-']", '', m[1]) + m[2] + (f"{m[3]}{m[4] or ''}{m[5] or ''}gil" if m[3] else ''), ())
            elif m := re.search(r"([a-z][a-z'\-]*?)-?\s?(dong|ri)\b", q): kind, v = '지번', rd.get(re.sub(r"[-']", '', m[1]) + m[2], ())
            if m and v and (kind == '지번' or len(v) == 1):
                rest = q[:m.start()] + ' | ' + q[m.end():]; b = re.search(LEFT, rest) or re.search(RIGHT, rest)
                if b: hit |= {(kind, z, b[1]) for z in v}
        for kind, n, no in hit: out[kind, n].add((number(no), (float(la), float(ln)), None))
    return out
def number(s):
    v = [int(x) for x in re.findall(r'\d+', s)][:2]
    return (*v, 0, 0)[:2] if v else (-1, s)

def parts(c):
    """이 자료를 쓰면 함께 쓴 것으로 볼 등록들. 더한 값과 그 조각이 서로 다른 단지에 들어가면 세대수가 두 번 세어진다"""
    return {(x['keys'][0], x['hh']) for x in c.get('parts', [])} | ({(c['keys'][0], c['hh'])} if 'split' not in c else set())

class Finder:
    def __init__(self, cand, apt, parquet):
        ix = json.load(open(f'{DATA}/index.json')); self.box = {g['c']: g['b'] for g in ix['gu']}; self.apt = apt; self.taken = set(); self.skip = None; self.memo = {}; self.seen = {}; self.grid = {}
        self.at = {k: list(v) for k, v in addresses(parquet, cand).items()}; road = {(c['keys'][0], c['hh'], c['yr']): c['road'] for c in cand if c['n'] == 1 and 'kapt' not in c}
        self.codes, self.own, self.by = (collections.defaultdict(x) for x in (set, set, list)); self.roads = collections.defaultdict(set)
        for a in apt:                                               # 이미 붙인 단지도 주소의 위치를 알려 준다
            for k in a['keys']: self.codes[a['gu']].add(k[:4]); self.own[k].add(a['id'])
            if a['hh']: self.taken |= {(k, a['hh']) for k in a['keys']}
            if len(a['keys']) == 1:
                k = a['keys'][0]; _, um, no = k.split('|'); r = road.get((k, a['hh'], a['yr'])); self.roads[a['id']].add(r and r[0])
                for q, n in [(('지번', um.split()[-1]), no)] + ([(('길', r[0]), r[1])] if r else []): self.at.setdefault(q, []).append((number(n), a['p'], a['id']))
        for c in cand:
            self.by[c['keys'][0][:4]].append(c)
            if c['n'] > 1 and 'kapt' not in c and (c['keys'][0], c['hh']) in self.taken: self.taken |= parts(c)

    def locate(self, c, gu, me=None):
        """등록 자료 하나의 위치 후보 [(좌표, 오차m, 근거 수)]. 주소가 똑같은 곳이 없으면 같은 길의 가까운 번호로 어림한다(번호 하나에 약 10m)"""
        b = self.box[gu]; inside = lambda p: b[0] - .01 < p[0] < b[2] + .01 and b[1] - .01 < p[1] < b[3] + .01; out = []
        def mid(ps):                                                # 주소가 틀린 장소가 섞이므로 가장 많이 모인 곳의 가운데
            best = max(ps, key=lambda p: sum(dist(p, q) < 150 for q in ps)); m = [q for q in ps if dist(best, q) < 150]
            return (statistics.median(q[0] for q in m), statistics.median(q[1] for q in m)), len(m)
        def see(q):
            if (q, gu) not in self.seen: self.seen[q, gu] = [x for x in self.at.get(q, ()) if inside(x[1])]
            return [(n, p) for n, p, i in self.seen[q, gu] if i is None or i != me]
        _, um, no = c['keys'][0].split('|'); no = number(no)
        if e := [p for n, p in see(('지번', um.split()[-1])) if n == no]: p, n = mid(e); out.append((p, 0, n))
        if c['road']:
            no = number(c['road'][1]); l = see(('길', c['road'][0]))
            if e := [p for n, p in l if n == no]: p, n = mid(e); out.append((p, 0, n))
            if e := sorted((abs(n[0] - no[0]), p) for n, p in l if n != no and abs(n[0] - no[0]) <= 12): p, n = mid([p for x, p in e if x <= e[0][0] + 2]); out.append((p, 40 + e[0][0] * 10, n))
        return out

    def prepare(self, gu):
        cell, none = collections.defaultdict(list), []
        for c in (c for code in self.codes[gu] for c in self.by[code]):
            l = self.memo[id(c), gu] = self.locate(c, gu)
            if not l: none.append(c)
            for q in {(int(p[0] / .008) + i, int(p[1] / .01) + j) for p, *_ in l for i in (-1, 0, 1) for j in (-1, 0, 1)}: cell[q].append(c)
        self.grid[gu] = cell, none

    def options(self, a, taken, me=None):
        """단지 근처에 있거나, 위치는 모르지만 이름이 맞는 등록 자료"""
        if a['gu'] not in self.grid: self.prepare(a['gu'])
        cell, none = self.grid[a['gu']]; out = []
        for c in cell.get((int(a['la'] / .008), int(a['ln'] / .01)), []) + none:
            if self.skip is None and ('kapt' in c or parts(c) & taken) or self.skip is not None and ('kapt' not in c or id(c) in self.skip): continue
            l = self.memo[id(c), a['gu']]
            if me in self.own.get(c['keys'][0], ()) or me and (c['road'] or [0])[0] in self.roads.get(me, ()): l = self.locate(c, a['gu'], me)
            o = dict(c=c, d=None, e=0, n=0, far=0, q=a['bd'] / c['bd'] if a['bd'] and c['bd'] else 0)
            if l:
                ds = [(dist(a['p'], p), e, n) for p, e, n in l]; o['d'], o['e'], o['n'] = min(ds, key=lambda x: x[0] + x[1])
                if o['d'] > o['e'] * 1.3 + 350:                     # 새 아파트는 옛 주소 때문에 위치가 어긋나기도 한다. 긴 이름과 동 수가 같으면 이름만으로 본다
                    if o['d'] > 1500 or not c['apt'] or a['bd'] != c['bd'] or a['bd'] < 2 or not any(len(k[0]) >= 6 for k in {key(n) for n in a['names']} & {key(n) for n in c['names']}): continue
                    o['d'] = None; l = []
                o['far'] = max((d for d, e, n in ds if not e and n > 1), default=0) if l else 0      # 지번과 도로명이 서로 먼 곳을 가리키면 믿지 않는다
            elif not (c['apt'] and c['n'] == 1 and a['bd'] >= 5 and a['bd'] == c['bd']) and not {key(x)[0][-2:] for x in a['names']} & {key(x)[0][-2:] for x in c['names']}: continue
            dongs = a['d'], c['dong']; x, y = variants(a['names'], dongs), variants(c['names'], dongs); same = {key(n) for n in x} & {key(n) for n in y}
            o['s'] = 3 if same else like(x, y); o['len'] = max((len(k[0]) for k in same), default=0); o['nth'] = '차' in a['n'] and any(k[1] for k in same) and not any(n.endswith('동') for n in c['names'])
            if not l and not same and not (c['apt'] and c['n'] == 1 and a['bd'] >= 5 and a['bd'] == c['bd']): continue
            o['piece'] = 9 if same else piece(x, y, dongs); out.append(o)
        return out

    def grade(self, a, o):
        """붙일 만한 근거의 종류. 작을수록 확실하고, 0 이면 붙이지 않는다"""
        c, s, d, e, q, w = o['c'], o['s'], o['d'], o['e'], o['q'], o['piece']; r = abs(math.log(q)) if q else None; exact = e == 0; bd = a['bd']
        if o['far'] > 600: return 0
        round_ = re.search(r'([2-9]|\d\d)차', a['n']); other = round_ and not any(round_[1] in re.findall(r'\d+', n) for n in c['names'])      # 지도에는 2차인데 자료에는 차수가 없다
        if s == 3:
            if d is None and o['nth'] and o['len'] >= 6: return 6          # '서초10차 상지리츠빌' 처럼 차수까지 같은 긴 이름은 동 수가 달라도 같은 곳
            if d is None: return 6 if bd >= 2 and o['len'] >= 5 and r is not None and r < (.35 if o['len'] >= 7 else .12) or o['len'] >= 6 and r is None else 0
            if (r is None or r < .5) and d < 350 + e and (bd != 1 or o['len'] >= 5 or d < 160): return 1
            return 2 if o['len'] >= 4 and exact and d < 100 and (not q or q >= .6 or o['len'] >= 6) else 0
        if d is None: return 9 if w >= (4 if len(brands(a['names']) & brands(c['names'])) > 1 else 6) and not other and not clash(a, c) else 0
        if s == 2 and r is not None and r < .35 and d < (150 if exact else 200) and (bd >= 3 and w >= 2 or exact and d < 80 and r == 0 and w >= 3): return 3
        if other or clash(a, c): return 0
        if s == 1 and r is not None and r < .12 and bd >= 3 and exact and d < 120: return 4
        if w >= 3 and r is not None and r < .12 and bd >= 2 and exact and d < 100: return 5
        if s == 2 and r is None and exact and d < 70: return 7
        if w >= 4 and r == 0 and bd >= 3 and d < e + 150: return 8
        return 5 if r == 0 and bd >= 4 and exact and d < 60 and (w >= 2 or c['apt']) else 0

    def split(self, a, P):
        """한 지번에 건설사별로 나뉘어 등록된 단지: 지도 이름에 든 건설사가 모두 있고 동 수의 합이 같을 때만 더한다"""
        want = brands(a['names']); lots = collections.defaultdict(list); hit = []
        if len(want) < 2: return None
        for o in P:
            if o['c']['n'] == 1 and o['c']['hh'] and o['d'] is not None and o['d'] < 120 + o['e'] and o['far'] < 600: lots[o['c']['keys'][0]].append(o['c'])
        for l in lots.values():
            m = [[c for c in l if brands(c['names']) & want == {b}] for b in want]
            if all(len(x) == 1 for x in m) and sum(x[0]['bd'] for x in m) == a['bd']: hit.append([x[0] for x in m])
        return self.total(hit[0]) if len(hit) == 1 else None

    def total(self, l): return dict(l[0], keys=sorted({c['keys'][0] for c in l}), hh=sum(c['hh'] for c in l), bd=sum(c['bd'] for c in l), parts=l, split=True)

    def find(self, a, taken, me=None):
        if re.search(r'\d동$', a['n']): return None                  # 지도에 단지의 한 동만 따로 그려진 곳
        P = self.options(a, taken, me)
        if c := self.split(a, P): return c
        g = [(self.grade(a, o), o) for o in P]; top = min((x for x, _ in g if x), default=0)
        if not top: return None
        h = [o for x, o in g if x == top]; parts = [o for o in h if o['c']['n'] == 1 and o['c']['hh']]; c = [o['c'] for o in parts]
        if len(parts) > 1 and top <= 2 and all(o['d'] is not None and o['d'] < 120 + o['e'] for o in parts) and sum(x['bd'] for x in c) == a['bd'] and max(x['yr'] for x in c) - min(x['yr'] for x in c) <= 1: return self.total(c)
        off = lambda o: abs(math.log(o['q'])) if o['q'] else 9
        h.sort(key=off)
        if len(h) > 1 and (off(h[0]) > .2 or off(h[1]) - off(h[0]) < .25): return None     # 비슷한 곳이 여럿이면 동 수가 확실히 가까운 하나만
        if a['bd'] >= 3 and h[0]['c']['bd'] == 1 and top != 2 and not (top == 6 and h[0]['nth']): return None
        if top == 2 and h[0]['q'] > 1 and any(o is not h[0] and o['s'] == 3 and o['d'] is not None for o in P): return None      # 동마다 따로 등록된 단지의 한 동일 수 있다
        return h[0]['c']


def halves(cand, apt):
    """전에 붙인 것 가운데 나뉜 등록의 한쪽 세대수만 들어간 단지: 그 지번의 동 수 합이 지도와 같으면 합으로 고친다"""
    lot = collections.defaultdict(list); use = collections.Counter(k for a in apt for k in a['keys'])
    for c in cand:
        if c['n'] == 1 and c['hh'] and c['apt']: lot[c['keys'][0]].append(c)
    for a in apt:
        l = lot.get(a['keys'][0], []) if len(a['keys']) == 1 and use[a['keys'][0]] == 1 else []
        mine = [c for c in l if c['hh'] == a['hh'] and c['bd'] < a['bd']]
        if len(l) > 1 and mine and sum(c['bd'] for c in l) == a['bd'] and max(c['yr'] for c in l) - min(c['yr'] for c in l) <= 1: yield a, sum(c['hh'] for c in l), [(c['bd'], c['hh']) for c in l]

def work(job):
    """구 하나를 맡는다. job: (구, 재 보기인지, 이미 쓴 자료, 볼 단지 번호)"""
    gu, test, taken, ids = job; out = []
    for i in ids:
        a = F.apt[i]; c = F.find(a, {x for x in taken if x[0] not in a['keys']}, a['id']) if test else F.find(a, taken)
        if c: out.append((i, c))
    return out
def spread(pool, l, test, taken):
    by = collections.defaultdict(list)
    for i in l: by[F.apt[i]['gu']].append(i)
    return [x for r in pool.imap_unordered(work, [(g, test, taken, ids) for g, ids in sorted(by.items(), key=lambda x: -len(x[1]))]) for x in r]

def main(csv_, prices, parquet, kapt, write):
    global F
    cand, apt = load(csv_, prices); kapt = load_kapt(kapt, cand, apt) if kapt else []; f = F = Finder(cand + kapt, apt, parquet); pool = multiprocessing.get_context('fork').Pool()
    if not write:
        l = [i for i, a in enumerate(apt) if a['keys'] and a['hh']][::3]; hit = good = 0; bad = []
        for i, c in spread(pool, l, True, f.taken):
            a = apt[i]; hit += 1; ok = c['hh'] == a['hh']; good += ok; ok or bad.append((a['n'], a['bd'], a['hh'], a['keys'], '→', sorted(c['names'])[:2], c['bd'], c['hh'], c['keys']))
        print(f'이미 붙인 {len(l)}곳 가운데 {hit}곳을 다시 찾았고 {good}곳이 같음 ({good / hit:.1%})'); print(*bad, sep='\n')
        if kapt:
            f.skip = set(); pool2 = multiprocessing.get_context('fork').Pool(); got = [(apt[i], c) for i, c in spread(pool2, l, True, set())]; f.skip = None
            bad = [(a, c) for a, c in got if abs(a['hh'] - c['hh']) > max(3, a['hh'] * .03)]
            print(f'K-apt 자료로는 {len(got)}곳을 찾았고 {len(got) - len(bad)}곳의 세대수가 3% 안에서 같음 ({1 - len(bad) / len(got):.1%})'); print(*((a['n'], a['bd'], a['hh'], a['keys'], 'K-apt', sorted(c['names'])[:2], c['bd'], c['hh'], c['keys'][:2]) for a, c in bad), sep='\n')
    fixed = list(halves(cand, apt)); print(f'나뉜 등록의 한쪽만 들어간 단지 {len(fixed)}곳'); print(*((a['n'], a['bd'], a['hh'], '→', hh, l) for a, hh, l in fixed), sep='\n')
    new, taken = {}, set(f.taken)
    for _ in range(3):                                              # 찾은 것을 빼면 남은 후보가 하나로 줄어드는 곳이 있다
        got = collections.defaultdict(list)
        for i, c in spread(pool, [i for i, a in enumerate(apt) if not a['hh'] and id(a) not in new], False, taken):
            a = apt[i]
            if a['keys'] and not c['hh']: continue
            for p in parts(c): got[p].append((a, c))
        n = len(new)
        for x in got.values():
            if len(x) == 1 and all(len(got[p]) == 1 for p in parts(x[0][1])): new[id(x[0][0])] = x[0]
        taken |= {p for _, c in new.values() for p in parts(c)}
        if len(new) == n: break
    if kapt:
        sums = list(joined(kapt, apt)); split = [(a, m[0]) for a, _, m in sums if len(m) == 1]; fixed += [(a, c['hh'], None) for a, c in split]
        print(f'여러 단지를 더한 값이 들어간 단지 {len(split)}곳'); print(*((a['n'], a['bd'], a['hh'], '→', c['hh']) for a, c in split), sep='\n')
        f.skip = unused(kapt, apt, {i: (c['hh'], c['keys']) for i, (_, c) in new.items()}) | {id(c) for a, l, m in sums for c in (m if len(m) == 1 else l)}; by = collections.defaultdict(list); got = collections.defaultdict(list)
        for c in kapt:
            for k in c['keys']: by[k].append(c)
        for a in apt:                                               # 지번은 아는데 세대수만 없던 새 아파트
            keys = new[id(a)][1]['keys'] if id(a) in new else a['keys']; l = {id(c): c for k in keys for c in by.get(k, ())}
            if not a['hh'] and keys and not (id(a) in new and new[id(a)][1]['hh']) and len(l) == 1 and (not a['bd'] or .6 <= a['bd'] / max(1, next(iter(l.values()))['bd']) <= 1.7) and like(a['names'], (c := next(iter(l.values())))['names']): got[id(c)].append((a, dict(c, keys=keys)))
        done = {id(a) for l in got.values() for a, _ in l}; pool = multiprocessing.get_context('fork').Pool()
        for i, c in spread(pool, [i for i, a in enumerate(apt) if not a['hh'] and not (id(a) in new and new[id(a)][1]['hh']) and id(a) not in done], False, set()): got[c['keys'][0], c['hh']].append((apt[i], c))
        for l in got.values():
            if len(l) == 1:                                         # 실거래로 알아낸 지번이 있으면 함께 남긴다
                a, c = l[0]; old = new[id(a)][1]['keys'] if id(a) in new else a['keys']; new[id(a)] = a, dict(c, keys=list(dict.fromkeys([*old, *c['keys']])))
    print(f"세대수가 빈 단지 {sum(not a['hh'] for a in apt)}곳 가운데 {len(new)}곳을 찾음 (세대수 있음 {sum(c['hh'] > 0 for _, c in new.values())}곳)")
    for a, c in new.values(): print(a['gu'], a['dong'], a['n'], a['bd'], 'K-apt' if 'kapt' in c else '→', sorted(c['names'])[:2], c['bd'], c['hh'], c['yr'], c['keys'], sep='\t')
    if not write: return
    link = json.load(open(f'{DATA}/link.json')); put = {(a['gu'], a['id']): (c['hh'], c['yr'], c['keys']) for a, c in new.values()} | {(a['gu'], a['id']): (hh, a['yr'], a['keys']) for a, hh, _ in fixed}
    for gu in {g for g, _ in put}:
        j = json.load(open(f'{DATA}/{gu}.json'))
        for r in j['rows']:
            if (gu, r[0]) in put: hh, yr, keys = put[gu, r[0]]; r[6] = hh; r[7] = yr or r[7]; link[gu][r[0]] = [r[1], *keys]
        json.dump(j, open(f'{DATA}/{gu}.json', 'w'), ensure_ascii=False, separators=(',', ':'))
    json.dump(link, open(f'{DATA}/link.json', 'w'), ensure_ascii=False, separators=(',', ':'))

if __name__ == '__main__': main(*sys.argv[1:4], next((x for x in sys.argv[4:] if x.endswith('.xlsx')), None), '--write' in sys.argv)
