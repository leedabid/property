"""실거래로 신고된 이름이 앱의 이름과 많이 다른 단지를 모은다(이름을 바꾼 단지, 마을 이름으로 불리는 단지). 검색과 단지 화면에 쓴다.

사용: python tools/alias.py <prices 폴더>   (git archive origin/prices raw 를 푼 곳)
data/link.json 과 data/deals.json 의 연결을 따라가 data/alias.json 에 name {단지 id: 이름}, law {법정동: [단지 id]} 를 쓴다. households.py, nosale.py 다음에 실행한다.
한 지번에 앱 단지가 둘 이상이면 어느 단지의 이름인지 몰라서 넣지 않는다. 또 지도 자료의 이름이 틀린 곳(NAME)을 바로잡는다.
"""
import sys, re, os, json, gzip, collections, datetime, hashlib

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
MONTHS = 36
# id: (틀린 이름, 맞는 이름). 북한산푸르지오가 두 곳이었는데 녹번동 281(1,230세대, 2015년)이 진짜고, 282(952세대, 2019년)는 실거래에 힐스테이트녹번으로 신고된다
NAME = {'w901478013': ('북한산푸르지오아파트', '힐스테이트녹번아파트')}
SAME = [(r'이-?편한', 'e편한'), ('에스케이', 'sk'), ('엘지', 'lg'), ('지에스', 'gs'), ('더샾', '더샵'), ('케이씨씨', 'kcc'), ('i-?park', '아이파크'), ('에스에이치', 'sh'), ('엘에이치', 'lh'), ('씨티', '시티'), ('레미안', '래미안')]

def flat(s):
    s = re.sub(r'아파트|에이피티|apt|\(\d[\d-]*\)|[\s()\-,.·~]', '', s.lower())
    for a, b in SAME: s = re.sub(a, b, s)
    return s

def other(app, deal, umd):
    """신고된 이름이 앱 이름과 동 이름만 보고는 떠올리기 어려운 이름인가: 앱 이름에 없는 글자가 두 자 넘게 남아야 한다"""
    a, b = flat(app), flat(re.sub(r'주상복합|단지|차|마을|\d', '', deal)); dong = re.sub(r'[동읍면리가\d]+$', '', umd.split()[-1])
    left = [ch for ch in b.replace(dong, '') if ch not in a]
    return len(b) > 3 and len(left) > 1

def main(d):
    P = lambda f: f'{ROOT}/data/{f}.json'
    out = lambda f, o: open(P(f), 'w').write(json.dumps(o, ensure_ascii=False, separators=(',', ':')))
    link, deals = json.load(open(P('link'))), json.load(open(P('deals')))
    s = json.load(open(P('search'))); fixed = 0
    for a in s['apt']:
        if a[1] in NAME and a[0] == NAME[a[1]][0]: a[0] = NAME[a[1]][1]; fixed += 1
    rows = {}
    for g in link:
        j = json.load(open(P(g))); hit = False
        for r in j['rows']:
            if r[0] in NAME and r[1] == NAME[r[0]][0]: r[1] = NAME[r[0]][1]; hit = True
            if r[0] in NAME and r[0] in link[g]: link[g][r[0]][0] = r[1]
            rows[r[0]] = r
        if hit: out(g, j)
    if fixed: out('search', s); out('link', link)
    by = collections.defaultdict(collections.Counter)                     # (시군구 앞 4자리, 동, 지번) → {(이름, 준공연도): 거래 수}
    for f in sorted(os.listdir(f'{d}/raw'))[-MONTHS:]:
        for c, l in json.load(gzip.open(f'{d}/raw/{f}', 'rt')).items():
            for x in l: by[c[:4], x[0], x[1]][x[2], x[7]] += 1
    n = collections.Counter(l[1] for g in link.values() for l in g.values()); al = {}; umd = {}
    for g in link:
        for i, l in link[g].items():
            if n[l[1]] > 1 or i not in rows: continue
            yr = rows[i][7]; t = collections.Counter()
            for (nm, y), k in by.get(tuple(l[1].split('|')), {}).items():
                if not yr or not y or abs(yr - y) <= 2: t[nm] += k
            if t: al[i] = t.most_common(1)[0][0]; umd[i] = l[1].split('|')[1]
        for i, x in deals.get(g, {}).items():
            if i in rows and len(x) == 2: _, umd[i], _, al[i] = x[1].split('|')
    al = {i: re.sub(r'\([^)]*\d+(-\d+|동)\)|\([A-Z,\d]+동\)|\s*\d+동~?$', '', v).strip() for i, v in sorted(al.items()) if other(rows[i][1], v, umd[i])}
    ix = json.load(open(P('index'))); law = {}                            # 앱의 동(행정동)만 보고는 알 수 없는 법정동. '상동 쌍용'처럼 주소로 찾을 때 쓴다
    for g in ix['gu']:
        for i, l in link[g['c']].items():
            if i not in rows: continue
            a, b = g['d'][rows[i][4]][0], l[1].split('|')[1].split()[-1]; c = re.sub(r'\d+가$', '', b)
            if c[:-1] not in a: law.setdefault(c, []).append(i)
    al = {'name': al, 'law': law}; ix['ver'] = datetime.date.today().strftime('%Y%m%d') + '-' + hashlib.sha1(json.dumps([al, ix['ver']], ensure_ascii=False).encode()).hexdigest()[:6]; out('index', ix)
    out('alias', al); print(f'이름 고침 {fixed}곳, 다른 이름 {len(al["name"]):,}곳, 다른 법정동 {sum(map(len, law.values())):,}곳')

if __name__ == '__main__': main(sys.argv[1])
