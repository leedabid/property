"""tools/households.tsv 와 tools/kapt.tsv 에 적힌 단지의 세대수, 준공연도, 지번을 바로잡는다. 자료를 다시 만들 때 match_deals.py 다음, 맨 마지막에 실행한다.

사용: python tools/households.py <한국부동산원 CSV> [K-apt 단지 기본정보.xlsx] [--write]
한 단지가 A·B단지, 분양·임대, 동 번호별로 나뉘어 등록된 곳이 많다(이촌코오롱 = 787 + 47). 앞 단계는 그중 하나만 붙이기도 한다.
적힌 등록이 CSV 에 그대로 있고 더한 값이 맞는지 먼저 보고, 하나라도 다르면 아무것도 쓰지 않는다(새 자료를 받았으면 그 줄을 다시 확인한다).
kapt.tsv 는 K-apt 의 단지코드와 세대수로 적었고 나중에 읽어 앞의 값을 덮는다. 임대 동은 옆 지번에 'OO임대', 'OO제2' 로 따로 등록된 곳이 많아,
이름과 준공 시기가 맞고 동 수를 더하면 지도와 맞을 때 더했다. xlsx 를 주면 적힌 값이 그 파일과 같은지도 본다.
"""
import sys, os, re, csv, io, json, datetime, hashlib, collections

HERE = os.path.dirname(os.path.abspath(__file__)); DATA = os.path.join(HERE, '../data')

def registry(path):
    """(지번 열쇠, 세대수) → 등록 수"""
    b = open(path, 'rb').read(); out = collections.Counter()
    try: t = b.decode('utf-8-sig')
    except UnicodeDecodeError: t = b.decode('cp949')
    for r in csv.DictReader(io.StringIO(t)):
        r = {k.strip(): (v or '').strip() for k, v in r.items() if k}; w = r['주소'].split()
        if len(w) > 2 and w[0] in ('서울특별시', '경기도'): out[f"{r['필지고유번호'][:4]}|{' '.join(w[2:-1])}|{w[-1]}", int(re.sub(r'\D', '', r['세대수']) or 0)] += 1
    return out

def load():
    for l in open(f'{HERE}/households.tsv'):
        if l[0] == '#': continue
        i, hh, yr, lots, note, *deal = l.rstrip('\n').split('\t'); lots = [x.replace('_', ' ').rsplit(':', 1) for x in lots.split(' ')]
        yield i, int(hh), int(yr), [(k.lstrip('~'), int(n), k[0] != '~') for k, n in lots], note, deal

def kapt(path):
    """K-apt 단지코드 → 세대수"""
    import openpyxl, warnings
    warnings.simplefilter('ignore'); s = openpyxl.load_workbook(path, read_only=True).worksheets[0]; s.reset_dimensions(); it = s.iter_rows(values_only=True); next(it); h = list(next(it)); c, n = h.index('단지코드'), h.index('세대수')
    return {r[c]: int(float(r[n] or 0)) for r in it}

def load_kapt():
    for l in open(f'{HERE}/kapt.tsv'):
        if l[0] == '#': continue
        i, hh, yr, codes, lots, note = l.rstrip('\n').split('\t'); codes = [x.split(':') for x in codes.split(' ')]
        yield i, int(hh), int(yr), [(c, int(n)) for c, n in codes], [x.replace('_', ' ') for x in lots.split(' ') if x != '-'], note

def main(path, xlsx, write):
    reg = registry(path); have = kapt(xlsx) if xlsx else None; fix = {}; bad = []
    for i, hh, yr, lots, note, deal in load():
        need = collections.Counter((k, n) for k, n, _ in lots)
        if i in fix or sum(n for _, n, _ in lots) != hh or any(reg[x] < c for x, c in need.items()): bad.append((i, note))
        fix[i] = hh, yr, list(dict.fromkeys(k for k, _, on in lots if on)), deal, []
    done = set()
    for i, hh, yr, codes, more, note in load_kapt():
        if i in done or sum(n for _, n in codes) != hh or have and any(c != '등록' and have.get(c) != n for c, n in codes): bad.append((i, note))
        done.add(i); fix[i] = hh, yr, *fix.get(i, (0, 0, [], []))[2:4], more
    ix = json.load(open(f'{DATA}/index.json')); link, same = (json.load(open(f'{DATA}/{f}.json')) for f in ('link', 'deals')); out = {}; seen = set(); n = 0
    for g in ix['gu']:
        o = json.load(open(f"{DATA}/{g['c']}.json"))
        for r in o['rows']:
            if r[0] not in fix: continue
            hh, yr, keys, deal, more = fix[r[0]]; seen.add(r[0]); now = lambda: [r[6], r[7], link[g['c']].get(r[0]), same.get(g['c'], {}).get(r[0])]; was = now()
            r[6], r[7] = hh, yr
            if keys: link[g['c']][r[0]] = [r[1], *keys]
            if more: link[g['c']][r[0]] = list(dict.fromkeys([r[1], *link[g['c']].get(r[0], [])[1:], *more]))
            if deal: same.setdefault(g['c'], {})[r[0]] = [0, *deal]
            if was != now(): n += 1; out[g['c']] = o; print(g['c'], r[1], was[0], '→', hh)
    bad += [(i, '지도에 없음') for i in fix if i not in seen]
    print(f'{len(fix)}곳 가운데 {n}곳이 바뀜'); print(*bad, sep='\n')
    if bad: sys.exit('households.tsv, kapt.tsv 의 위 줄이 자료와 맞지 않아 쓰지 않았어요')
    if not write or not n: return
    dump = lambda f, o: json.dump(o, open(f'{DATA}/{f}.json', 'w'), ensure_ascii=False, separators=(',', ':'))
    for c, o in out.items(): dump(c, o)
    dump('link', link); json.dump(same, open(f'{DATA}/deals.json', 'w'), ensure_ascii=False, indent=0); ix['ver'] = datetime.date.today().strftime('%Y%m%d') + '-' + hashlib.sha1(json.dumps([out, link, same], ensure_ascii=False).encode()).hexdigest()[:6]; dump('index', ix)

if __name__ == '__main__': main(sys.argv[1], next((x for x in sys.argv[2:] if x.endswith('.xlsx')), None), '--write' in sys.argv)
