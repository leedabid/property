"""매매로 살 수 없는 단지(단지 전체가 임대, 공무원 임대, 사택·관사)를 찾아 data/nosale.json 에 적는다. households.py 다음에 실행한다.

사용: python tools/nosale.py <K-apt 단지 기본정보.xlsx> <prices 브랜치 폴더> [--write]
K-apt 의 '분양형태'(분양, 임대, 혼합, 사택 및 관사 등)를 지번으로 붙이고, 지번을 모르는 단지는 이름과 동·세대수로 찾는다.
'혼합'은 분양 세대를 살 수 있으므로 적지 않는다. 임대로 등록됐어도 중개로 팔린 기록이 있으면 분양으로 바뀌는 중일 수 있어 따로(t) 적는다.
결과: {구: {단지: 종류}}. r 단지 전체 임대, g 공무원 임대, c 사택·관사, t 임대로 등록됐지만 매매 거래가 있음.
--write 가 없으면 지번을 아는 단지를 가리고 이름으로 다시 찾아 정확도도 잰다.
"""
import sys, os, re, json, math, collections, datetime, hashlib, warnings
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from match_reb import names, norm, like

DATA = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../data')
STAFF = re.compile(r'(?<!심)사원\s*(?:아파트|\d|$)|사택|관사(?=\s|$|아파트)|군인\s*아파트')
CIVIL = re.compile(r'공무원|상록(?!수|구|타)')
RENT = re.compile(r'행복주택|청년주택|국민임대|영구임대|공공임대|임대\)?$|임대아파트')
# K-apt 이름만으로는 공무원 임대인지 알 수 없는 곳: 상계주공15단지(2,100세대), 고덕상록. https://www.seoul.co.kr/news/2003/11/27/20031127007001
OFFICIAL = {'w380683634', 'w700805021'}
dist = lambda a, b: math.hypot((a['la'] - b['la']) * 111000, (a['ln'] - b['ln']) * 88300)

def kapt(path):
    import openpyxl
    warnings.simplefilter('ignore'); s = openpyxl.load_workbook(path, read_only=True).worksheets[0]; s.reset_dimensions(); it = s.iter_rows(values_only=True); next(it); head = list(next(it)); out = []
    n = lambda v: int(float(v or 0))
    for r in it:
        r = dict(zip(head, r))
        if r['시도'] not in ('서울특별시', '경기도'): continue
        um = ' '.join(filter(None, (r['읍면'], r['동리']))); name = str(r['단지명'] or '')
        out.append(dict(code=r['단지코드'], gu=r['시군구'], um=um, lots=set(re.findall(re.escape(um) + r' (산?\d+(?:-\d+)?)', r['법정동주소'] or '')), n=name, names=names(name) or {norm(name)}, kind=r['분양형태'] or '',
                        hh=n(r['세대수']), bd=n(r['동수']), yr=int((str(r['사용승인일'] or '') + '0000')[:4]), civil='공무원' in str(r['시행사'])))
    return out

def load(prices):
    ix = json.load(open(f'{DATA}/index.json')); link = json.load(open(f'{DATA}/link.json')); apt = []
    for g in ix['gu']:
        d = json.load(open(f"{prices}/d/{g['c']}.json")); gu = re.sub('시$', '', g['city']) + g['n'] if g['city'] else g['n']
        for r in json.load(open(f"{DATA}/{g['c']}.json"))['rows']:
            t = [x for l in d.get(r[0], {}).values() for x in l]
            apt.append(dict(c=g['c'], gu=gu, id=r[0], n=r[1], la=r[2], ln=r[3], bd=r[5], hh=r[6], yr=r[7], names=names(r[1]) or {norm(r[1])}, keys=[k.split('|')[1:] for k in link.get(g['c'], {}).get(r[0], [None])[1:]],
                            deals=len(t), sold=any(not x[3] for x in t) or len({x[0][:4] for x in t}) > 1 or any(int(x[0][:2]) + 2000 - r[7] > 1 for x in t)))      # 새 건물에서 직거래만 한 달에 몰린 것은 SH 등에 통째로 넘긴 것이다. 오래된 곳이면 살던 사람에게 분양한 것일 수 있다
    return ix, apt

def by_lot(a, lot):
    """같은 지번의 K-apt 단지 가운데 이 단지인 것. 가릴 수 없으면 None"""
    l = list({r['code']: r for um, no in a['keys'] for r in lot.get((a['gu'], um, no), ())}.values())
    if len(l) == 1: return l[0] if not a['sold'] or not a['hh'] or not l[0]['hh'] or .75 < a['hh'] / l[0]['hh'] < 1.34 else None      # 분양 동은 빠지고 임대 동만 등록된 지번이 있다
    if len({r['kind'] for r in l}) == 1: return l[0]
    same = [r for r in l if r['hh'] == a['hh']]
    return same[0] if len(same) == 1 else None

def by_name(todo, free, known):
    """지번을 모르는 단지: 같은 구, 이웃 단지들과 같은 법정동에서 이름과 규모가 맞는 것이 서로 하나뿐일 때만"""
    cell = collections.defaultdict(list); at = collections.defaultdict(list); hit = collections.defaultdict(list); out = {}
    for b in known: cell[int(b['la'] * 80), int(b['ln'] * 80)].append(b)
    for r in free: at[r['gu']].append(r)
    for a in todo:
        y, x = int(a['la'] * 80), int(a['ln'] * 80)
        near = sorted(((dist(a, b), b['id'], b) for p in (-1, 0, 1) for q in (-1, 0, 1) for b in cell[y + p, x + q] if b['gu'] == a['gu']))[:12]
        um = {k[0] for k in a['keys']} or {k[0] for d, _, b in near if d < 1200 for k in b['keys']}; l = []
        for r in at[a['gu']]:
            if a['yr'] and r['yr'] and abs(a['yr'] - r['yr']) > 1: continue
            dong = [re.sub(r'\d|[동리읍면]$', '', w) for w in r['um'].split()]; v = lambda ns: ns | {n.replace(d, '', 1) for n in ns for d in dong if len(d) > 1 and len(n.replace(d, '', 1)) > 2}
            s = like(v(a['names']), v(r['names'])); hh = a['hh'] and a['hh'] == r['hh']; bd = a['bd'] > 1 and a['bd'] == r['bd']; no = a['hh'] and r['hh'] and not .8 < a['hh'] / r['hh'] < 1.25
            if no: continue
            if r['um'] in um and (s == 3 or s == 2 and (hh or bd or min(a['bd'], r['bd']) > 3 and .75 < a['bd'] / r['bd'] < 1.34) or hh and a['hh'] >= 100 and (bd or s)): l.append((s, bool(hh) + bd, r))
        if l:
            m = max(x[:2] for x in l); l = [x[2] for x in l if x[:2] == m]
            if len(l) == 1: hit[l[0]['code']].append((a, l[0]))
    for l in hit.values():
        if len(l) == 1: out[l[0][0]['id']] = l[0][1]
    return out

def kind(a, r):
    if r is None or r['kind'] == '': r = None
    k = r['kind'] if r else ''; text = a['n'] + ' ' + (r['n'] if r else '')
    if k in ('분양', '혼합'): return ''
    if k == '임대':
        if a['sold']: return 't'
        return 'c' if STAFF.search(text) else 'g' if r['civil'] or CIVIL.search(text) or a['id'] in OFFICIAL else 'r'
    if a['sold']: return ''
    if a['id'] in OFFICIAL: return 'g'
    if k or STAFF.search(a['n']): return 'c'
    return 'c' if '공무원' in a['n'] else 'r' if RENT.search(a['n']) else ''

def main(path, prices, write):
    K = kapt(path); ix, apt = load(prices); lot = collections.defaultdict(list)
    for r in K:
        for no in r['lots']: lot[r['gu'], r['um'], no].append(r)
    got = {a['id']: r for a in apt if (r := by_lot(a, lot))}; known = [a for a in apt if a['keys']]
    if not write:
        n = bad = miss = 0
        for part in range(5):
            hide = {a['id'] for i, a in enumerate(x for x in apt if x['id'] in got) if i % 5 == part}; use = {r['code'] for i, r in got.items() if i not in hide}
            f = by_name([{**a, 'keys': []} for a in apt if a['id'] in hide], [r for r in K if r['code'] not in use], [a for a in known if a['id'] not in hide])
            for a in apt:
                if a['id'] not in hide: continue
                t, g = kind(a, got[a['id']]), kind(a, f.get(a['id'])); n += bool(g); miss += bool(t and not g)
                if g and not t: bad += 1; print('  틀림', a['gu'], a['n'], g, f.get(a['id'], {}).get('n'), '/', got[a['id']]['n'])
        print(f'가리고 다시 찾기: 표시한 {n}곳 중 틀림 {bad}곳, 놓침 {miss}곳')
    use = {r['code'] for r in got.values()} | {r['code'] for a in known for k in a['keys'] for r in lot.get((a['gu'], *k), ())}
    more = by_name([a for a in apt if a['id'] not in got], [r for r in K if r['code'] not in use], known); out = {}; cnt = collections.Counter()
    for a in apt:
        r = got.get(a['id']) or more.get(a['id']); k = kind(a, r)
        if not k: continue
        how = '지번' if a['id'] in got else '이름' if r else '단지 이름만'; out.setdefault(a['c'], {})[a['id']] = k; cnt[k] += 1; cnt[how] += 1
        print(k, how, a['gu'], a['n'], a['hh'], a['yr'], a['bd'], f"거래 {a['deals']}", '←', (r['n'], r['um'], r['hh'], r['yr'], r['bd']) if r else '')
    left = [r for r in K if r['kind'] in ('임대', '사택 및 관사 등') and r['code'] not in use and r['code'] not in {x['code'] for x in more.values()}]
    print(dict(cnt), '못 붙인 임대·사택', len(left))
    for r in sorted(left, key=lambda r: -r['hh']): print('  남음', r['gu'], r['um'], r['n'], r['hh'], r['yr'], r['bd'])
    if not write: return
    json.dump(out, open(f'{DATA}/nosale.json', 'w'), ensure_ascii=False, separators=(',', ':'))
    ix['ver'] = datetime.date.today().strftime('%Y%m%d') + '-' + hashlib.sha1(json.dumps([out, ix['ver']], ensure_ascii=False).encode()).hexdigest()[:6]
    json.dump(ix, open(f'{DATA}/index.json', 'w'), ensure_ascii=False, separators=(',', ':'))

if __name__ == '__main__': main(sys.argv[1], sys.argv[2], '--write' in sys.argv)
