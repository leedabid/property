"""건축물대장(국토교통부 건축HUB)에서 전용면적마다 공급면적을 찾는다. GitHub Actions 가 실행한다(.github/workflows/areas.yml).

사용: DATA_GO_KR_KEY=... python tools/areas.py <prices 브랜치 폴더> <지난 결과 폴더>
공급면적 = 전유 + 주건축물의 주거공용(계단, 복도, 벽체, 승강기 등). 주차장, 관리사무소, 대피소 같은 기타공용은 넣지 않는다.
대장은 한 쪽에 100줄(열댓 세대)씩, 세대 순서가 섞여서 나온다. 실거래에 나온 전용면적을 모두 찾을 때까지만 받는다.
하루 요청 한도와 시간 안에서 받은 데까지 저장하고 다음에 잇는다. 결과: a/<구>.json 단지 → {전용㎡: [공급㎡ 가장 작은 것, 가장 큰 것]}
"""
import sys, os, re, json, gzip, time, collections, threading, urllib.parse, urllib.request, urllib.error
from concurrent.futures import ThreadPoolExecutor
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import prices
from match_reb import names, norm

URL = 'https://apis.data.go.kr/1613000/BldRgstHubService/getBrExposPubuseAreaInfo'
LIMIT, PAGES, SEEN = int(os.environ.get('AREA_MIN', 100)) * 60, 8, 2      # 받는 시간(초), 단지마다 받을 쪽 수, 전용면적마다 볼 세대 수
HOME = re.compile('계단|복도|벽체|벽|승강기|승강로|엘리베이|엘레베이|ELEV|E/V|홀|현관|코아|코어')
REST = re.compile('대피|주차|관리|기계|전기|경비|노인|경로|펌프|보일러|창고|부대|복리|주민|커뮤니티|어린이|보육|놀이방|운동|휘트니스|헬스|도서|문고|회의|방재|발전|저수|물탱크|정화조|화장실|변소|통신|MDF|지하실|지하층|지하|쓰레기|재활용|상가|근린|기타공용')

class Stop(Exception): pass

def supply(rows):
    """한 세대의 줄들 → (전용, 공급). 뜻을 모르는 공용이 있거나 주거공용이 없으면 None"""
    own = [r for r in rows if r['exposPubuseGbCd'] == '1']
    if len(own) != 1 or '아파트' not in f"{own[0]['mainPurpsCdNm']}{own[0]['etcPurps']}": return None
    a = float(own[0]['area']); add = 0
    for r in rows:
        if r['exposPubuseGbCd'] != '2' or r['mainAtchGbCd'] != '0': continue
        t = f"{r['etcPurps'] or ''}".strip().upper()
        if HOME.search(t): add += float(r['area'])
        elif not REST.search(t + f"{r['mainPurpsCdNm'] or ''}"): return None
    return (round(a, 2), round(a + add, 2)) if a and 1.08 <= (a + add) / a <= 1.9 else None

def units(items, first, last):
    """한 쪽의 줄을 세대로 묶는다. 앞뒤 끝 세대는 옆 쪽과 나뉘었을 수 있어 뺀다"""
    g = []
    for r in items:
        k = (r['mgmBldrgstPk'], r['dongNm'], r['hoNm'])
        if g and g[-1][0] == k: g[-1][1].append(r)
        else: g.append((k, [r]))
    return [x[1] for x in (g if first else g[1:])][:None if last else -1]

def page(key, k, n):
    code, bj, jibun = k; mt = jibun.startswith('산'); bun, _, ji = jibun.lstrip('산').strip().partition('-')
    if not bun.isdigit() or (ji and not ji.isdigit()): return [], 0
    q = f'{URL}?serviceKey={key}&_type=json&numOfRows=100&pageNo={n}&sigunguCd={code}&bjdongCd={bj}&platGbCd={int(mt)}&bun={int(bun):04d}&ji={int(ji or 0):04d}'
    for t in range(6):                                               # 빈 응답과 끊김이 잦다. 될 때는 2초면 오므로 오래 기다리지 않고 다시 묻는다
        body = b''
        try:
            with urllib.request.urlopen(q, timeout=6) as r: body = r.read()
        except urllib.error.HTTPError as e: body = e.read()
        except Exception: pass
        if b'LIMITED_NUMBER' in body: raise Stop('하루 요청 한도를 다 썼어요')
        if b'NOT_REGISTERED' in body or b'ACCESS_DENIED' in body: raise Stop('이 키로는 건축물대장을 쓸 수 없어요')
        try:
            b = json.loads(body)['response']['body']; it = b['items']['item'] if b.get('items') else []
            return (it if isinstance(it, list) else [it]), int(b['totalCount'])
        except Exception: time.sleep(.5 + t / 2)
    return None

def codes(key, want, have, raw):
    """(시군구 코드, 법정동 이름) → 법정동 코드. 실거래가 응답에 함께 들어 있다"""
    import xml.etree.ElementTree as ET
    need = collections.defaultdict(set)
    for c, u, _ in want:
        if f'{c}|{u}' not in have: need[c].add(u)
    def one(c):
        for ym in sorted(raw, reverse=True):
            if not any(r[0] in need[c] for r in raw[ym].get(c, [])): continue
            for t in range(4):
                try:
                    with urllib.request.urlopen(f'{prices.URL}?serviceKey={key}&LAWD_CD={c}&DEAL_YMD={ym}&pageNo=1&numOfRows=1000', timeout=40) as r: root = ET.fromstring(r.read())
                    break
                except Exception: root = None; time.sleep(2 + t)
            for it in root.iter('item') if root is not None else []:
                u, b = (it.findtext('umdNm') or '').strip(), (it.findtext('umdCd') or '').strip()
                if u in need[c] and len(b) == 5: have[f'{c}|{u}'] = b; need[c].discard(u)
            if not need[c]: return
    with ThreadPoolExecutor(4) as ex: list(ex.map(one, need))
    return have

def main(src, d):
    key = os.environ.get('DATA_GO_KR_KEY', '').strip()
    if not key: sys.exit('DATA_GO_KR_KEY 비밀값이 없어요.')
    key = key if '%' in key else urllib.parse.quote(key, safe=''); t0 = time.monotonic()
    raw = {f[:6]: json.load(gzip.open(f'{src}/raw/{f}', 'rt')) for f in os.listdir(f'{src}/raw')}
    data = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../data')
    link = json.load(open(f'{data}/link.json')); at = {}
    for gu, l in link.items():
        for i, (n, *keys) in l.items():
            for k in keys: at.setdefault(k, []).append((gu, i))
    want = collections.defaultdict(collections.Counter)              # (시군구, 법정동, 지번) → 실거래에 나온 전용면적과 거래 수
    for m in raw.values():
        for c, rows in m.items():
            for r in rows:
                if f'{c[:4]}|{r[0]}|{r[1]}' in at: want[(c, r[0], r[1])][r[3]] += 1
    f = f'{d}/state.json'; st = json.load(open(f)) if os.path.exists(f) else dict(code={}, got={})
    bj = codes(key, want, st['code'], raw); got = st['got']; stop = []; lock = threading.Lock(); calls = [0]
    def lack(k):
        """더 찾을 전용면적이 있고 볼 쪽이 남았는지"""
        g = got.get('|'.join(k)); 
        if not g: return True
        if not g['a'] and g['odd'] >= 20: return False               # 대장에 주거공용이 따로 안 적힌 단지
        return g['n'] < min(PAGES, -(-g['t'] // 100)) and any(sum(g['a'].get(str(a), {}).values()) < SEEN for a in want[k])
    def one(j):
        k, deep = j
        while lack(k) and got.get('|'.join(k), dict(n=0))['n'] < deep and not stop and time.monotonic() - t0 < LIMIT:
            g = got.get('|'.join(k)) or dict(n=0, t=0, a={}, odd=0); n = g['n'] + 1
            try: r = page(key, (k[0], bj[f'{k[0]}|{k[1]}'], k[2]), n)
            except Stop as e: stop.append(str(e)); return
            calls[0] += 1
            if r is None: return                                     # 못 받은 단지는 다음에 다시
            it, total = r
            for u in units(it, n == 1, n * 100 >= total):
                s = supply(u)
                if s: x = g['a'].setdefault(str(s[0]), {}); x[str(s[1])] = x.get(str(s[1]), 0) + 1
                else: g['odd'] += 1
            g['n'], g['t'] = n, total
            with lock: got['|'.join(k)] = g
    todo = [k for k in want if lack(k) and f'{k[0]}|{k[1]}' in bj]; todo.sort(key=lambda k: (k[0][0] != '1', -sum(want[k].values())))   # 서울부터, 거래가 많은 단지부터
    with ThreadPoolExecutor(8) as ex:
        for n in range(1, PAGES + 1): list(ex.map(one, [(k, n) for k in todo]))   # 모든 단지를 한 쪽씩 먼저 보고, 덜 찾은 곳을 더 본다. 같은 단지를 겹쳐 세지 않게 한 바퀴씩 끝낸다
    os.makedirs(f'{d}/a', exist_ok=True); json.dump(st, open(f, 'w'), ensure_ascii=False, separators=(',', ':'))
    out = {gu: {} for gu in link}; ok = tot = 0
    for k, w in want.items():
        g = got.get('|'.join(k)); tot += sum(w.values())
        if not g: continue
        for a, n in w.items():
            x = g['a'].get(str(a), {}); top = float(max(x, key=x.get, default=0)); most = max(x.values(), default=0); s = [float(v) for v, c in x.items() if abs(float(v) - top) <= .03 * top or (c >= .05 * sum(x.values()) and not (c == 1 < most and abs(float(v) - top) > .12 * top))]   # 드물고 동떨어진 값, 한 세대만 크게 다른 값은 공용면적이 덜 적힌 세대로 본다
            if not s: continue
            ok += n
            for gu, i in at[f'{k[0][:4]}|{k[1]}|{k[2]}']:
                x = out[gu].setdefault(i, {}).setdefault(f'{a:g}', [min(s), max(s)]); x[0] = min(x[0], *s); x[1] = max(x[1], *s)   # 84.0 은 앱이 84 로 찾는다
    for gu, o in out.items(): json.dump(o, open(f'{d}/a/{gu}.json', 'w'), separators=(',', ':'))
    left = sum(lack(k) for k in want)
    print(f'요청 {calls[0]:,}건, {(time.monotonic() - t0) / 60:.0f}분. 지번 {len(want):,}곳 중 {len(want) - left:,}곳 끝. 거래 {tot:,}건 중 {ok:,}건의 공급면적을 앎.', *stop)

if __name__ == '__main__': main(*sys.argv[1:3])
