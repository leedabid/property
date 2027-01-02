"""tools/prices.py 시험. 정부 서버 대신 받아 둔 raw/ 를 돌려준다.
사용: git fetch origin prices && python tests/prices.py"""
import sys, os, datetime, subprocess, tempfile, json, gzip, collections, contextlib, io
sys.dont_write_bytecode = True
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'); sys.path.insert(0, f'{ROOT}/tools')
import prices
os.environ['DATA_GO_KR_KEY'] = 'x'

def run(event, clock=None, fail=False, today=False):
    """main 을 한 번 돌리고 (폴더, 달마다 받은 구 수, 전 index, 뒤 index, 받기 전 raw)를 돌려준다. clock 은 요청 하나에 흐르는 초"""
    d = tempfile.mkdtemp(); subprocess.run(f'git -C {ROOT} archive origin/prices raw p | tar x -C {d}', shell=True, check=True)
    day = datetime.datetime.now(prices.KST) - datetime.timedelta(days=not today); ix = json.load(open(f'{d}/p/index.json')); ix['at'] = day.strftime('%Y-%m-%d 00:00'); json.dump(ix, open(f'{d}/p/index.json', 'w'))
    raw = lambda: {f[:6]: json.load(gzip.open(f'{d}/raw/{f}', 'rt')) for f in sorted(os.listdir(f'{d}/raw'))}
    was, n, t = raw(), collections.Counter(), [0.0]
    def fetch(key, code, ym):
        n[ym] += 1; t[0] += clock or 0
        if fail is True or fail == ym: raise RuntimeError('HTTP 500')
        return was.get(ym, {}).get(code, [])[1:]                     # 하나 줄여서, 새로 받은 달인지 알아본다
    prices.fetch = fetch; prices.time = type('T', (), dict(monotonic=staticmethod(lambda: t[0]), sleep=staticmethod(lambda s: None)))
    os.environ['GITHUB_EVENT_NAME'] = event
    with contextlib.redirect_stdout(io.StringIO()): prices.main(d)
    return d, n, ix, json.load(open(f'{d}/p/index.json')), was, raw()

def area(d): a = json.load(open(f'{d}/p/area.json')); assert len(a['gu']) > 60 and '성남시' in a['city'], (len(a['gu']), list(a['city']))

# 달이 바뀐 날 새 달을 몇 구만 못 받아도 3년 흐름은 그대로고, 옛 달이 비면 그 앞까지만 쓴다
w = prices.months(datetime.date(2027, 1, 1), 36); full = {ym: dict.fromkeys(prices.CODES, []) for ym in w}; assert w[:2] == ['202701', '202612'] and prices.filled(full, w) == w
full['202701'].popitem(); assert prices.filled(full, w) == w; full[w[20]].popitem(); assert prices.filled(full, w) == w[:20]
full[w[5]].popitem(); x = prices.filled(full, w); assert x[-1][2:] <= prices.year_ago('261230')[:4] and len(x) == 14      # 옛 달이 비어도 가장 최근 계약일부터 1년은 늘 들어 있다
# 오늘 받은 뒤 코드를 올린 때: 받지 않고 다시 쓰기만
d, n, a, b, was, now = run('push', today=True); assert not n and was == now and b['at'] == a['at'] and b['n'] > 6000 and b['since'] == a['since'], (n, a, b); area(d)
# p/ 의 거래 수는 가장 최근 계약일부터 꼭 1년치다(달이 막 바뀌어 새 달이 비어 있어도 줄지 않는다)
f = prices.year_ago(b['last']); assert f == f"{int(b['last'][:2]) - 1:02d}{b['last'][2:]}"
for gu in ('s00', 's21', 'g39'):
    p, q = (json.load(open(f'{d}/{x}/{gu}.json')) for x in 'pd'); assert {(i, t[0]): t[1] for i, l in p.items() for t in l} == {(i, int(m)): k for i, o in q.items() for m, l in o.items() if (k := sum(x[0] > f for x in l))}, gu
# 실거래에 이름 하나로 신고되는 단지(올림픽파크포레온 1~4단지)는 모두에 붙고, 섞였을 수 있다고 표시한다
l = [json.load(open(f'{d}/p/s01.json')).get(i) for i in ('w1428384209', 'w1428384215', 'w1428384208', 'w628196160')]; assert l[0] and all(x == l[0] for x in l) and 'w628196160' in b['mix']
# 이름이 크게 다른 단지(tools/same_names.tsv)는 모두 이어져 있고, 옆 단지에 잘못 이어졌던 곳(tools/wrong_links.tsv)은 제 거래만 갖는다
dl = {i: x[1:] for g in json.load(open(f'{ROOT}/data/deals.json')).values() for i, x in g.items()}; lk = json.load(open(f'{ROOT}/data/link.json')); tsv = lambda f: [x.rstrip('\n').split('\t') for x in open(f'{ROOT}/tools/{f}') if x[0] != '#']
assert not [r for r in tsv('same_names.tsv') for i in r[2].split() if r[0] not in dl.get(i, [])] and not [r for r in tsv('wrong_links.tsv') if any(r[0] in g for g in lk.values())]
# 법정동 이름이 바뀌면 그 동의 단지가 모두 거래 없는 곳이 된다(화성 오산동 → 여울동). 단지가 여럿인 동은 1년 안에 거래가 있어야 한다
VILLA = {'4128|정발산동'}                                            # 낮은 연립주택이라 아파트 거래로 신고되지 않는다
u = collections.Counter(k.rsplit('|', 1)[0] for g in lk.values() for v in g.values() for k in v[1:]); seen = {f'{c[:4]}|{r[0]}' for ym in sorted(now)[-13:] for c, l in now[ym].items() for r in l}
assert not [k for k, m in u.items() if m >= 5 and k not in seen | VILLA], [k for k, m in u.items() if m >= 5 and k not in seen | VILLA]
g = json.load(open(f'{d}/p/s00.json')); h = {tuple(x) for t in g['w432735924'] for x in t[2:]}; s = {tuple(x) for t in g['w436407134'] for x in t[2:]}; assert h and s and not h & s
# 오늘 받은 뒤의 예약 실행: 아무것도 안 함. 아직 안 받은 날 코드를 올리면 받는다
d, n, a, b, was, now = run('schedule', today=True); assert not n and a == b and was == now, (n, a, b)
d, n, a, b, was, now = run('push'); assert len(n) >= 4 and b['at'] != a['at'], (n, a, b)
# 매일: 최근 석 달과 옛 달 하나
d, n, a, b, was, now = run('schedule'); assert len(n) >= 4 and min(n.values()) >= 1 and b['at'] != a['at'], (n, a, b); area(d)
# 서버가 아주 느린 날: 45분에 멈추고, 못 받은 구는 지난 자료를 그대로 둔다
d, n, a, b, was, now = run('schedule', clock=60); m = sum(n.values()); assert 40 <= m <= 50 and b['at'] == a['at'], (m, a, b); area(d)
ym = max(was); same = sum(was[ym].get(c) == now[ym].get(c) for c in prices.CODES); assert same >= len(prices.CODES) - 50 and all(now[y].keys() >= was[y].keys() for y in was if y in now), same
# 가장 최근 달만 실패한 날: 받은 날짜를 그대로 두어 다음 예약이 다시 받는다
ym = datetime.datetime.now(prices.KST).strftime('%Y%m'); d, n, a, b, was, now = run('schedule', fail=ym); assert b['at'] == a['at'] and b['fail'] == len(prices.CODES) and now[ym] == was[ym], (a, b)
# 거의 다 실패한 날: 지난 자료를 그대로 둔다
try: run('schedule', fail=True); assert False, '멈추지 않음'
except SystemExit as e: assert '그대로' in str(e)
print('실거래가 받기 시험 통과')

# 단지 자료끼리 맞는다: 구와 동의 단지 수, 검색, 지번이 모두 같은 단지를 가리키고 번호가 겹치지 않는다
D = f'{ROOT}/data'; load = lambda f: json.load(open(f'{D}/{f}.json')); ix = load('index'); seen = {}
for k, g in enumerate(ix['gu']):
    l = load(g['c'])['rows']; assert len(l) == g['k'] and collections.Counter(r[4] for r in l) == collections.Counter({i: d[1] for i, d in enumerate(g['d']) if d[1]}), g['n']
    for r in l: assert r[0] not in seen and len(r) == 19, r; seen[r[0]] = (r[1], k, r[4])
assert sorted((a[1], a[0], a[2], a[3]) for a in load('search')['apt']) == sorted((i, *v) for i, v in seen.items())
for f in ('link', 'deals'):
    for c, l in load(f).items(): assert all(i in seen and ix['gu'][seen[i][1]]['c'] == c for i in l), (f, c)
law = {i: d for d, l in load('alias')['law'].items() for i in l}        # 행정동 이름과 다른 법정동으로도 찾을 수 있다(tools/alias.py 를 빠뜨리면 걸린다)
LK = load('link')
for g in ix['gu']:
    for i, v in LK[g['c']].items():
        b = v[1].split('|')[1].split()[-1].rstrip('가').rstrip('0123456789'); assert b[:-1] in g['d'][seen[i][2]][0] or i in law, (v, g['d'][seen[i][2]][0])
print('단지 자료 시험 통과', len(seen), '곳')
