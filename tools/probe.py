import os,json,time,urllib.request,urllib.error,urllib.parse,collections
from concurrent.futures import ThreadPoolExecutor
k=os.environ['DATA_GO_KR_KEY'].strip(); k=k if '%' in k else urllib.parse.quote(k,safe='')
def get(**q):
    u=f'https://apis.data.go.kr/1613000/BldRgstHubService/getBrExposPubuseAreaInfo?serviceKey={k}&_type=json&numOfRows=100&'+urllib.parse.urlencode(q); log=[]
    for n in range(5):
        t=time.time()
        try:
            with urllib.request.urlopen(u,timeout=30) as r: b=r.read()
            j=json.loads(b)['response']['body']; it=j['items']['item'] if j['items'] else []
            return (it if isinstance(it,list) else [it]),int(j['totalCount']),log+[round(time.time()-t,1)]
        except Exception as e: log.append(f'{type(e).__name__} {round(time.time()-t,1)}'); time.sleep(1.5)
    return [],-1,log
C=[('은마','11680','10600','0316','0000'),('헬리오','11710','10700','0913','0000'),('이촌한가람','11170','12900','0404','0000'),('상도삼호','11590','10200','0407','0000')]
for nm,sg,bj,bun,ji in C:
    a=dict(sigunguCd=sg,bjdongCd=bj,platGbCd=0,bun=bun,ji=ji)
    it,tot,lg=get(**a,pageNo=1); print('==',nm,tot,lg)
    if it: print(json.dumps(it[0],ensure_ascii=False))
    for p in {1,max(1,tot//200)}:
        it,_,lg=get(**a,pageNo=p); print('page',p,lg)
        for x in it[:26]: print([str(x.get(c)).strip() for c in ('dongNm','hoNm','flrNoNm','exposPubuseGbCdNm','mainAtchGbCdNm','mainPurpsCdNm','etcPurps','area')])
        print('dong/ho',[(str(x['dongNm']).strip(),str(x['hoNm']).strip()) for x in it[::12]])
        print('kinds',collections.Counter((x['exposPubuseGbCdNm'],x['mainAtchGbCdNm'],x['mainPurpsCdNm'],str(x['etcPurps'])) for x in it).most_common(20))
a=dict(sigunguCd='11680',bjdongCd='10600',platGbCd=0,bun='0316',ji='0000')
for th in (4,10):
    t=time.time()
    with ThreadPoolExecutor(th) as ex: r=list(ex.map(lambda p:get(**a,pageNo=p),range(3,43)))
    print('threads',th,'40 pages',round(time.time()-t,1),'s','fail',sum(x[1]<0 for x in r),'retry',sum(len(x[2])-1 for x in r))
