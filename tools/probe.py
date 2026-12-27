import os,json,time,urllib.request,urllib.error,urllib.parse,collections
k=os.environ['DATA_GO_KR_KEY'].strip(); k=k if '%' in k else urllib.parse.quote(k,safe='')
def get(op,**q):
    u=f'https://apis.data.go.kr/1613000/BldRgstHubService/{op}?serviceKey={k}&_type=json&'+urllib.parse.urlencode(q)
    t=time.time()
    try:
        with urllib.request.urlopen(u,timeout=60) as r: s,b=r.status,r.read()
    except urllib.error.HTTPError as e: s,b=e.code,e.read()
    except Exception as e: s,b=type(e).__name__,b''
    print(op,q,s,len(b),round(time.time()-t,1),'s'); return b.decode('utf8','replace').replace(k,'***')
# 은마(대치동 316), 헬리오시티(가락동 913)
for sg,bj,bun in (('11680','10600','0316'),('11710','10700','0913')):
    for n in (100,1000):
        b=get('getBrExposPubuseAreaInfo',sigunguCd=sg,bjdongCd=bj,platGbCd=0,bun=bun,ji='0000',numOfRows=n,pageNo=1)
        try:
            j=json.loads(b)['response']['body']; it=j['items']['item'] if j['items'] else []
            print('total',j['totalCount'],'rows',j['numOfRows'],'got',len(it))
        except Exception as e: print('ERR',type(e).__name__,b[:400]); continue
        if n==100:
            print(json.dumps(it[0],ensure_ascii=False))
            for x in it[:30]: print([x.get(c) for c in ('dongNm','hoNm','flrNoNm','exposPubuseGbCdNm','mainAtchGbCdNm','mainPurpsCdNm','etcPurps','area')])
