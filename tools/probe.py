import os,json,time,urllib.request,urllib.error,urllib.parse,collections,itertools
from concurrent.futures import ThreadPoolExecutor
k=os.environ['DATA_GO_KR_KEY'].strip(); k=k if '%' in k else urllib.parse.quote(k,safe='')
B=[('11305','10100','1353'),('11290','13600','0222'),('11680','10600','0316'),('11590','10200','0407'),('11710','10700','0913')]
it=itertools.count()
def one(to):
    n=next(it); s,b,j=B[n%5]; t=time.time()
    u=f'https://apis.data.go.kr/1613000/BldRgstHubService/getBrExposPubuseAreaInfo?serviceKey={k}&_type=json&numOfRows=100&pageNo={1+n%20}&sigunguCd={s}&bjdongCd={b}&platGbCd=0&bun={j}&ji=0000'
    try:
        with urllib.request.urlopen(u,timeout=to) as r: x=r.read()
        try: json.loads(x)['response']['body']['totalCount']; e='ok'
        except Exception: e=f'bad{len(x)}'
    except urllib.error.HTTPError as h: e=f'{h.code} '+h.read().decode('utf8','replace')[60:130].replace('\n',' ')
    except Exception as h: e=type(h).__name__
    return e,time.time()-t
for th,to in ((3,25),(8,25),(8,5),(20,5),(20,25)):
    end=time.time()+40; o=[]
    def w(_):
        while time.time()<end: o.append(one(to))
    t=time.time()
    with ThreadPoolExecutor(th) as ex: list(ex.map(w,range(th)))
    el=time.time()-t; c=collections.Counter(e for e,_ in o); ok=[d for e,d in o if e=='ok']
    print(th,to,f'ok/min {60*len(ok)/el:.0f}',f'mean ok {sum(ok)/max(1,len(ok)):.1f}s max {max(ok or [0]):.1f}',c.most_common(6),flush=True)
