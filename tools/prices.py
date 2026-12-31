"""국토교통부 아파트 매매 실거래가를 받아 앱 단지에 붙인다. GitHub Actions 가 매일 실행한다(.github/workflows/prices.yml).

사용: DATA_GO_KR_KEY=... python tools/prices.py <지난 결과 폴더>
지난 결과 폴더(prices 브랜치)의 raw/ 를 이어 쓰고, 앱이 읽는 p/<구>.json 과 p/index.json 을 새로 쓴다. d/<구>.json 은 받아 둔 기간(최대 3년)의 모든 거래.
최근 석 달은 날마다 다시 받는다: 신고 기한이 계약 뒤 30일이고, 나중에 해제되는 계약도 있다. 옛 달은 하루에 한 달씩 다시 받는다.
오늘 이미 받았으면 새로 받지 않는다: 예약 실행은 그냥 끝내고, 코드나 data/link.json, data/deals.json 을 올려서 실행됐으면 받아 둔 raw/ 로 결과만 다시 쓴다.
"""
import sys, os, re, json, gzip, time, datetime, collections, statistics, urllib.parse, urllib.request, urllib.error
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from match_reb import names, norm, like

URL = 'https://apis.data.go.kr/1613000/RTMSDataSvcAptTradeDev/getRTMSDataSvcAptTradeDev'
MONTHS, FRESH, KEEP = 36, 3, 5          # 보관할 달, 매일 다시 받는 달, 면적마다 남길 거래 수
YEAR, JOBS, LIMIT = 12, 1500, 25 * 60  # p/ 에 쓰는 기간(달. 가장 최근 계약일부터 한 해), 한 번에 보낼 요청 수, 옛 달을 받는 시간(초). 넘으면 받은 데까지 올리고 다음 날 잇는다
STOP = 45 * 60                          # 최근 석 달도 여기까지만 받는다. 서버가 아주 느린 날 작업 제한 시간(60분)에 걸려 받은 것까지 버리지 않게 한다
CODES = ('11110 11140 11170 11200 11215 11230 11260 11290 11305 11320 11350 11380 11410 11440 11470 11500 11530 11545 11560 11590 11620 11650 11680 11710 11740 '
         '41111 41113 41115 41117 41131 41133 41135 41150 41171 41173 41192 41194 41196 41210 41220 41250 41271 41273 41281 41285 41287 41290 41310 41360 41370 41390 41410 41430 41450 '
         '41461 41463 41465 41480 41500 41550 41570 41590 41591 41593 41595 41597 41610 41630 41650 41670 41800 41820 41830').split()
KST = datetime.timezone(datetime.timedelta(hours=9))

class KeyProblem(Exception): pass

def parse(xml):
    """응답 한 쪽 → (거래 목록, 전체 건수). 거래: [법정동, 지번, 이름, 전용㎡, 계약일 YYMMDD, 만원, 층, 준공연도, 직거래면 1]"""
    root = ET.fromstring(xml)
    err = root.findtext('.//returnAuthMsg') or root.findtext('.//errMsg')
    if err: raise KeyProblem(f"{err} ({root.findtext('.//returnReasonCode') or '-'})")
    if (root.findtext('.//resultCode') or '').strip('0') != '': raise RuntimeError(root.findtext('.//resultMsg') or '알 수 없는 응답')
    out = []
    for it in root.iter('item'):
        g = lambda k: (it.findtext(k) or '').strip()
        if g('cdealType'): continue                                  # 해제된 계약
        out.append([g('umdNm'), g('jibun'), g('aptNm'), round(float(g('excluUseAr')), 2), f"{int(g('dealYear')) % 100:02d}{int(g('dealMonth')):02d}{int(g('dealDay')):02d}",
                    int(g('dealAmount').replace(',', '')), int(g('floor') or 0), int(g('buildYear') or 0)] + [1] * (g('dealingGbn') == '직거래'))
    return out, int(root.findtext('.//totalCount') or 0)

def fetch(key, code, ym):
    rows, page = [], 1
    while True:
        q = f'{URL}?serviceKey={key}&LAWD_CD={code}&DEAL_YMD={ym}&pageNo={page}&numOfRows=1000'
        for n in range(4):
            try:
                with urllib.request.urlopen(q, timeout=40) as r: body = r.read()
                got, total = parse(body); break
            except urllib.error.HTTPError as e:
                try: parse(e.read())
                except ET.ParseError: pass
                if n == 3: raise RuntimeError(f'HTTP {e.code}') from None
            except KeyProblem: raise
            except Exception as e:                                   # 주소에 키가 있으므로 오류 원문은 남기지 않는다
                if n == 3: raise RuntimeError(type(e).__name__) from None
            time.sleep(2 * 3 ** n)
        rows += got
        if page * 1000 >= total: return rows
        page += 1

def months(today, n):
    y, m = today.year, today.month; out = []
    for _ in range(n):
        out.append(f'{y}{m:02d}'); y, m = (y, m - 1) if m > 1 else (y - 1, 12)
    return out

def attach(link, raw, year, same={}):
    """지번으로 단지를 찾는다. 한 지번에 단지가 여럿이면 이름이 가장 비슷한 하나에만 붙이고, 이름도 준공연도도 다르면 붙이지 않는다.
    same(data/deals.json, tools/match_deals.py)에 지번과 이름이 함께 적힌 거래는 거기 적힌 단지 모두에 붙인다"""
    own = collections.defaultdict(list)
    for gu, l in same.items():
        for i, (_, *keys) in l.items():
            for k in keys: own[k].append((gu, i))
    at = collections.defaultdict(list)
    for gu, l in link.items():
        for i, (n, *keys) in l.items():
            for k in keys: at[k].append((gu, i, names(n) or {norm(n)}))
    out = {gu: collections.defaultdict(lambda: collections.defaultdict(list)) for gu in link}; hit = miss = 0
    for code, rows in raw:
        for umd, jibun, apt, ar, day, won, fl, built, *direct in rows:
            c = at.get(f'{code[:4]}|{umd}|{jibun}', [])
            if o := own.get(f'{code[:4]}|{umd}|{jibun}|{apt}'):
                hit += 1; x = [day, won, fl, 1 if direct else 0, ar]     # 여러 단지에 같은 것을 담는다. middle() 이 한 번만 센다
                for gu, i in o: out[gu][i][int(ar)].append(x)
                continue
            if len(c) > 1:
                s = sorted(((like(x[2], names(apt)), x) for x in c), key=lambda t: -t[0]); c = [s[0][1]] if s[0][0] > s[1][0] else []
            if c and built and year.get(c[0][1]) and abs(built - year[c[0][1]]) > 2 and not like(c[0][2], names(apt)): c = []
            if not c: miss += 1; continue
            hit += 1; out[c[0][0]][c[0][1]][int(ar)].append([day, won, fl, 1 if direct else 0, ar])
    return out, hit, miss

def recent(t):
    """최근 거래 KEEP 건. 직거래가 섞이면 대표 가격을 낼 중개거래도 KEEP 건이 남게 더 담는다"""
    t = sorted(t, key=lambda x: x[0], reverse=True); mid = 0; out = []
    for i, x in enumerate(t):
        if i < KEEP or mid < KEEP and not x[3]: out.append(x)
        mid += not x[3]
    return out

def year_ago(d):
    """꼭 한 해 앞의 날. '261231' → '251231'. 2월 29일은 없는 날이 되지만 글자로 견줄 뿐이라 괜찮다"""
    return f'{int(d[:2]) - 1:02d}{d[2:]}'

def filled(old, want):
    """빈 구 없이 이어서 받아 둔 달. 옛 달을 채우는 중에 일부 구만 긴 흐름이 나오지 않게 한다. 1년치는 늘 쓴다.
    매일 받는 석 달은 따지지 않는다: 달이 바뀐 날 새 달을 한 구라도 못 받으면 3년 흐름이 1년으로 줄기 때문"""
    n = next((j for j, ym in enumerate(want) if j >= FRESH and any(c not in old[ym] for c in CODES)), len(want))
    return want[:max(n, YEAR + 2)]          # 1년은 13개 달에 걸치고, 달이 막 바뀐 날은 가장 최근 계약이 지난달이라 한 달 더 거슬러 간다

def middle(d, data, out, last):
    """p/area.json: 구, 시, 동마다 최근 반년 거래의 가운데값(만원) [전용 59㎡, 84㎡]. 지역 고르기 화면에 쓴다. 직거래는 빼고 5건이 안 되면 0"""
    ix = json.load(open(f'{data}/index.json'))['gu']; day = datetime.datetime.strptime(last, '%y%m%d') - datetime.timedelta(days=183); first = day.strftime('%y%m%d')
    med = lambda v: round(statistics.median(v)) if len(v) >= 5 else 0
    o = dict(gu={}, city={}); city = collections.defaultdict(lambda: ([], []))
    seen = set()
    for g in ix:
        dong = {r[0]: g['d'][r[4]][0] for r in json.load(open(f"{data}/{g['c']}.json"))['rows']}; by = collections.defaultdict(lambda: ([], []))
        for i, types in out.get(g['c'], {}).items():
            for t in types.values():
                for x in t:
                    j = 0 if 57 <= x[4] < 62 else 1 if 82 <= x[4] < 87 else -1
                    if j < 0 or x[3] or x[0] < first or i not in dong or id(x) in seen: continue
                    seen.add(id(x))
                    by[dong[i]][j].append(x[1]); by[''][j].append(x[1])
                    if g['city']: city[g['city']][j].append(x[1])
        o['gu'][g['c']] = {n: [med(v[0]), med(v[1])] for n, v in by.items() if len(v[0]) >= 5 or len(v[1]) >= 5}
    o['city'] = {n: [med(v[0]), med(v[1])] for n, v in city.items()}
    json.dump(o, open(f'{d}/p/area.json', 'w'), ensure_ascii=False, separators=(',', ':'))

def write(d, old, want):
    """앱이 읽는 p/<구>.json(1년 거래 요약)과 d/<구>.json(모든 거래)을 쓴다. 거래: [계약일, 만원, 층, 직거래면 1, 전용㎡]"""
    for x in 'pd': os.makedirs(f'{d}/{x}', exist_ok=True)
    data = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../data')
    link = json.load(open(f'{data}/link.json')); year = {r[0]: r[7] for gu in link for r in json.load(open(f'{data}/{gu}.json'))['rows']}
    same = json.load(open(f'{data}/deals.json')); mix = [i for l in same.values() for i, x in l.items() if x[0]]
    out, hit, miss = attach(link, [(c, r) for ym in want for c, r in old[ym].items()], year, same)
    n = 0; last = max((x[0] for l in out.values() for types in l.values() for t in types.values() for x in t), default=''); direct = 0
    first = year_ago(last) if last else ''                              # 달로 자르면 달이 바뀐 날 새 달이 비어 11달치만 남는다
    for gu, l in out.items():
        o = {}
        for i, types in l.items():                                   # 단지 → [[전용㎡, 1년 거래 수, 거래...]...] 거래 많은 면적부터
            y = {a: v for a, t in types.items() if (v := [x for x in t if x[0] > first])}
            if not y: continue
            o[i] = [[a, len(t), *recent(t)] for a, t in sorted(y.items(), key=lambda x: -len(x[1]))]
            direct += sum(x[3] for t in y.values() for x in t)
        n += len(o); json.dump(o, open(f'{d}/p/{gu}.json', 'w'), separators=(',', ':'))
        json.dump({i: {a: sorted(t, key=lambda x: x[0], reverse=True) for a, t in types.items()} for i, types in l.items()}, open(f'{d}/d/{gu}.json', 'w'), separators=(',', ':'))
    middle(d, data, out, last)
    print(f'{len(want)}달 거래 {hit + miss:,}건 중 {hit:,}건을 연결. 1년 안에 거래된 단지 {n:,}곳. 1년 직거래 {direct:,}건. 가장 최근 계약일 {last}')
    return n, last, mix

def main(d):
    idx = f'{d}/p/index.json'; now = datetime.datetime.now(KST); how = os.environ.get('GITHUB_EVENT_NAME')
    ix = json.load(open(idx)) if os.path.exists(idx) else {}
    if ix.get('at', '')[:10] == now.strftime('%Y-%m-%d') and how in ('push', 'schedule'):
        if how == 'schedule': print('오늘 이미 받았어요:', ix['at']); return
        old = {f[:6]: json.load(gzip.open(f'{d}/raw/{f}', 'rt')) for f in os.listdir(f'{d}/raw')}
        ix['n'], ix['last'], ix['mix'] = write(d, old, [ym for ym in sorted(old, reverse=True) if ym >= ix['since']]); json.dump(ix, open(idx, 'w')); return
    key = os.environ.get('DATA_GO_KR_KEY', '').strip()
    if not key: sys.exit('DATA_GO_KR_KEY 비밀값이 없어요. 저장소 Settings > Secrets and variables > Actions 에 넣어 주세요.')
    key = key if '%' in key else urllib.parse.quote(key, safe='')
    want = months(now, MONTHS); os.makedirs(f'{d}/raw', exist_ok=True)
    old = {}
    for ym in want:
        f = f'{d}/raw/{ym}.json.gz'
        old[ym] = json.load(gzip.open(f, 'rt')) if os.path.exists(f) else {}
    # 직거래 표시를 담기 전에 받은 달은 한 번 더 받는다(어느 달이든 직거래는 있다)
    bare = {ym for ym in want if old[ym] and not any(len(x) > 8 for r in old[ym].values() for x in r)}
    again = want[FRESH + now.toordinal() % (MONTHS - FRESH)]             # 석 달이 지나 해제된 계약도 빠지게, 옛 달을 하루에 하나씩 돌아가며 다시 받는다
    k = now.toordinal() * 7 % len(CODES); codes = CODES[k:] + CODES[:k]  # 시간이 모자란 날 늘 같은 구가 밀리지 않게 시작하는 구를 바꾼다
    jobs = [(c, ym) for j, ym in enumerate(want) for c in codes if j < FRESH or ym in bare or c not in old[ym]][:JOBS]
    jobs += [(c, again) for c in CODES if (c, again) not in set(jobs)]
    bad = collections.Counter(); t0 = time.monotonic(); fresh = set(want[:FRESH]); late = collections.Counter()
    def one(j):
        if time.monotonic() - t0 > (STOP if j[1] in fresh else LIMIT): late[j[1]] += 1; return j, None
        try: return j, fetch(key, *j)
        except KeyProblem as e: return j, e
        except Exception as e: bad[str(e)[:60]] += 1; return j, None
    first = one(jobs[0])
    if isinstance(first[1], KeyProblem): sys.exit(f'API가 키를 받아 주지 않았어요: {first[1]}')
    with ThreadPoolExecutor(4) as ex: done = [first, *ex.map(one, jobs[1:])]
    half = {ym for (c, ym), rows in done if ym in bare and not isinstance(rows, list)}   # 일부 구만 다시 받은 달을 섞으면 다음 날 나머지를 건너뛰므로, 다 받은 날에 바꾼다
    for (c, ym), rows in done:
        if ym in half: continue
        if isinstance(rows, KeyProblem): bad[str(rows)] += 1
        elif rows is not None: old[ym][c] = rows
    fail = sum(bad.values()); print(f'요청 {len(jobs)}건, 실패 {fail}건, 다음으로 미룸 {sum(late.values())}건, {(time.monotonic() - t0) / 60:.0f}분', dict(bad), '못 받은 최근 달', {ym: n for ym, n in late.items() if ym in fresh})
    if fail > len(jobs) / 4: sys.exit('실패가 많아 지난 자료를 그대로 둡니다.')
    for f in os.listdir(f'{d}/raw'):
        if f[:6] not in want: os.remove(f'{d}/raw/{f}')
    for ym in want:
        with open(f'{d}/raw/{ym}.json.gz', 'wb') as f: f.write(gzip.compress(json.dumps(old[ym], ensure_ascii=False, separators=(',', ':')).encode(), mtime=0))
    use = filled(old, want); n, last, mix = write(d, old, use)
    at = now.strftime('%Y-%m-%d %H:%M'); short = collections.Counter(ym for (c, ym), rows in done if ym in fresh and not isinstance(rows, list))
    if max(short.values(), default=0) > len(CODES) / 4 and ix: at = ix['at']   # 최근 석 달 가운데 한 달이라도 많이 못 받은 날은 새로 받았다고 적지 않고 다음 예약 때 다시 받는다
    json.dump(dict(at=at, last=last, since=use[-1], n=n, fail=fail, mix=mix), open(idx, 'w'))

if __name__ == '__main__': main(sys.argv[1])
