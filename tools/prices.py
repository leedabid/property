"""국토교통부 아파트 매매 실거래가를 받아 앱 단지에 붙인다. GitHub Actions 가 매일 실행한다(.github/workflows/prices.yml).

사용: DATA_GO_KR_KEY=... python tools/prices.py <지난 결과 폴더>
지난 결과 폴더(prices 브랜치)의 raw/ 를 이어 쓰고, 앱이 읽는 p/<구>.json 과 p/index.json 을 새로 쓴다. h/<구>.json 은 면적별 1년 흐름.
최근 석 달은 날마다 다시 받는다: 신고 기한이 계약 뒤 30일이고, 나중에 해제되는 계약도 있다.
"""
import sys, os, re, json, gzip, time, datetime, statistics, collections, urllib.parse, urllib.request, urllib.error
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from match_reb import names, norm, like

URL = 'https://apis.data.go.kr/1613000/RTMSDataSvcAptTradeDev/getRTMSDataSvcAptTradeDev'
MONTHS, FRESH, KEEP = 12, 3, 5          # 보관할 달, 매일 다시 받는 달, 면적마다 남길 거래 수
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

def attach(link, raw, year):
    """지번으로 단지를 찾는다. 한 지번에 단지가 여럿이면 이름이 가장 비슷한 하나에만 붙이고, 이름도 준공연도도 다르면 붙이지 않는다"""
    at = collections.defaultdict(list)
    for gu, l in link.items():
        for i, (n, *keys) in l.items():
            for k in keys: at[k].append((gu, i, names(n) or {norm(n)}))
    out = {gu: collections.defaultdict(lambda: collections.defaultdict(list)) for gu in link}; hit = miss = 0
    for code, rows in raw:
        for umd, jibun, apt, ar, day, won, fl, built, *direct in rows:
            c = at.get(f'{code[:4]}|{umd}|{jibun}', [])
            if len(c) > 1:
                s = sorted(((like(x[2], names(apt)), x) for x in c), key=lambda t: -t[0]); c = [s[0][1]] if s[0][0] > s[1][0] else []
            if c and built and year.get(c[0][1]) and abs(built - year[c[0][1]]) > 2 and not like(c[0][2], names(apt)): c = []
            if not c: miss += 1; continue
            hit += 1; out[c[0][0]][c[0][1]][int(ar)].append([day, won, fl, *direct])
    return out, hit, miss

def flow(types):
    """면적별 1년 흐름: {전용㎡: [앞 반년 건수, 가운데값, 뒤 반년 건수, 가운데값, [[달, 가운데값, 건수]...]]}. 3건이 안 되면 뺀다. 직거래는 시세와 다를 수 있어 넣지 않는다"""
    o = {}
    for a, t in types.items():
        t = sorted(x for x in t if len(x) < 4)
        if len(t) < 3: continue
        by = collections.defaultdict(list)
        for x in t: by[x[0][:4]].append(x[1])
        y, m = divmod(int(NOW[:2]) * 12 + int(NOW[2:]) - 1 - 6, 12); cut = f'{y:02d}{m + 1:02d}'      # 여섯 달 전 달까지가 앞 반년
        p, q = [x[1] for x in t if x[0][:4] <= cut], [x[1] for x in t if x[0][:4] > cut]; med = lambda l: round(statistics.median(l)) if l else 0
        o[a] = [len(p), med(p), len(q), med(q), [[k, med(v), len(v)] for k, v in sorted(by.items())]]
    return o

def recent(t):
    """최근 거래 KEEP 건. 직거래가 섞이면 대표 가격을 낼 중개거래도 KEEP 건이 남게 더 담는다"""
    t = sorted(t, key=lambda x: x[0], reverse=True); mid = 0; out = []
    for i, x in enumerate(t):
        if i < KEEP or mid < KEEP and len(x) < 4: out.append(x)
        mid += len(x) < 4
    return out

def write(d, old, want):
    """앱이 읽는 p/<구>.json(최근 거래)과 h/<구>.json(1년 흐름)을 쓴다"""
    global NOW
    NOW = want[0][2:]; os.makedirs(f'{d}/p', exist_ok=True); os.makedirs(f'{d}/h', exist_ok=True)
    data = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../data')
    link = json.load(open(f'{data}/link.json')); year = {r[0]: r[7] for gu in link for r in json.load(open(f'{data}/{gu}.json'))['rows']}
    out, hit, miss = attach(link, [(c, r) for ym in want for c, r in old[ym].items()], year)
    n = 0; last = ''; direct = 0
    for gu, l in out.items():
        o = {}
        for i, types in l.items():                                   # 단지 → [[전용㎡, 1년 거래 수, [계약일, 만원, 층, 직거래면 1]...]...] 거래 많은 면적부터
            o[i] = [[a, len(t), *recent(t)] for a, t in sorted(types.items(), key=lambda x: -len(x[1]))]
            last = max([last] + [t[2][0] for t in o[i]]); direct += sum(len(x) > 3 for t in types.values() for x in t)
        n += len(o); json.dump(o, open(f'{d}/p/{gu}.json', 'w'), separators=(',', ':'))
        json.dump({i: f for i, t in l.items() if (f := flow(t))}, open(f'{d}/h/{gu}.json', 'w'), separators=(',', ':'))
    print(f'거래 {hit + miss:,}건 중 {hit:,}건을 {n:,}개 단지에 연결. 직거래 표시 {direct:,}건. 가장 최근 계약일 {last}')
    return n, last

def main(d):
    key = os.environ.get('DATA_GO_KR_KEY', '').strip()
    if not key: sys.exit('DATA_GO_KR_KEY 비밀값이 없어요. 저장소 Settings > Secrets and variables > Actions 에 넣어 주세요.')
    key = key if '%' in key else urllib.parse.quote(key, safe='')
    now = datetime.datetime.now(KST); want = months(now, MONTHS); os.makedirs(f'{d}/raw', exist_ok=True)
    old = {}
    for ym in want:
        f = f'{d}/raw/{ym}.json.gz'
        old[ym] = json.load(gzip.open(f, 'rt')) if os.path.exists(f) else {}
    jobs = [(c, ym) for j, ym in enumerate(want) for c in CODES if j < FRESH or c not in old[ym]]
    bad = collections.Counter()
    def one(j):
        try: return j, fetch(key, *j)
        except KeyProblem as e: return j, e
        except Exception as e: bad[str(e)[:60]] += 1; return j, None
    first = one(jobs[0])
    if isinstance(first[1], KeyProblem): sys.exit(f'API가 키를 받아 주지 않았어요: {first[1]}')
    with ThreadPoolExecutor(4) as ex: done = [first, *ex.map(one, jobs[1:])]
    for (c, ym), rows in done:
        if isinstance(rows, KeyProblem): bad[str(rows)] += 1
        elif rows is not None: old[ym][c] = rows
    fail = sum(bad.values()); print(f'요청 {len(jobs)}건, 실패 {fail}건', dict(bad))
    if fail > len(jobs) / 4: sys.exit('실패가 많아 지난 자료를 그대로 둡니다.')
    for f in os.listdir(f'{d}/raw'):
        if f[:6] not in want: os.remove(f'{d}/raw/{f}')
    for ym in want:
        with open(f'{d}/raw/{ym}.json.gz', 'wb') as f: f.write(gzip.compress(json.dumps(old[ym], ensure_ascii=False, separators=(',', ':')).encode(), mtime=0))
    n, last = write(d, old, want)
    json.dump(dict(at=now.strftime('%Y-%m-%d %H:%M'), last=last, n=n, fail=fail), open(f'{d}/p/index.json', 'w'))

if __name__ == '__main__': main(sys.argv[1])
