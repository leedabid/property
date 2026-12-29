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

# 오늘 받은 뒤 코드를 올린 때: 받지 않고 다시 쓰기만
d, n, a, b, was, now = run('push', today=True); assert not n and was == now and b['at'] == a['at'] and b['n'] > 6000 and b['since'] == a['since'], (n, a, b); area(d)
# 실거래에 이름 하나로 신고되는 단지(올림픽파크포레온 1~4단지)는 모두에 붙고, 섞였을 수 있다고 표시한다
l = [json.load(open(f'{d}/p/s01.json')).get(i) for i in ('w1428384209', 'w1428384215', 'w1428384208', 'w628196160')]; assert l[0] and all(x == l[0] for x in l) and 'w628196160' in b['mix']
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
