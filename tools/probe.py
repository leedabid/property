import functools
import os,json,time,urllib.request,urllib.error,urllib.parse,collections
from concurrent.futures import ThreadPoolExecutor
k=os.environ['DATA_GO_KR_KEY'].strip(); k=k if '%' in k else urllib.parse.quote(k,safe='')
def get(**q):
    u=f'https://apis.data.go.kr/1613000/BldRgstHubService/getBrExposPubuseAreaInfo?serviceKey={k}&_type=json&numOfRows=100&'+urllib.parse.urlencode(q); log=[]
    for n in range(4):
        t=time.time()
        try:
            with urllib.request.urlopen(u,timeout=20) as r: b=r.read()
            j=json.loads(b)['response']['body']; it=j['items']['item'] if j['items'] else []
            return (it if isinstance(it,list) else [it]),int(j['totalCount']),log+[round(time.time()-t,1)]
        except Exception as e: log.append(f'{type(e).__name__} {round(time.time()-t,1)}'); time.sleep(1.5)
    return [],-1,log
print=functools.partial(print,flush=True)
C=[('은마','11680','10600','0316','0000'),('헬리오','11710','10700','0913','0000'),('이촌한가람','11170','12900','0404','0000'),('상도삼호','11590','10200','0407','0000'),('대치래미안','11680','10600','1027','0000'),('광교','41117','10300','0600','0000')]
def one(c):
    nm,sg,bj,bun,ji=c; a=dict(sigunguCd=sg,bjdongCd=bj,platGbCd=0,bun=bun,ji=ji); o=[]
    it,tot,lg=get(**a,pageNo=1); o.append(f'== {nm} {tot} {lg}')
    if it:
        o.append(json.dumps(it[0],ensure_ascii=False))
        o.append('dong/ho '+str([(str(x['dongNm']).strip(),str(x['hoNm']).strip()) for x in it[::12]]))
        it2,_,lg=get(**a,pageNo=max(1,tot//200)); o.append(f'mid {lg}')
        for x in (it2 or it)[:22]: o.append(str([str(x.get(c)).strip() for c in ('dongNm','hoNm','exposPubuseGbCdNm','mainAtchGbCdNm','mainPurpsCdNm','etcPurps','area')]))
        o.append('kinds '+str(collections.Counter((x['exposPubuseGbCdNm'],x['mainAtchGbCdNm'],x['mainPurpsCdNm'],str(x['etcPurps'])) for x in it+it2).most_common(16)))
        x=it[0]; r=get(**a,dongNm=str(x['dongNm']).strip(),hoNm=str(x['hoNm']).strip(),pageNo=1); o.append(f'filter {len(r[0])} {r[1:]}')
    print('\n'.join(o))
with ThreadPoolExecutor(6) as ex: list(ex.map(one,C))
