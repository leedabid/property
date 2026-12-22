import sys,time,os
for k in list(os.environ):
    if k.startswith('AWS_'): del os.environ[k]
import pyarrow.dataset as ds, pyarrow.fs as fs, pyarrow.parquet as pq, pyarrow.compute as pc
from urllib.parse import urlparse
theme,typ,out=sys.argv[1:4]; cols=sys.argv[4].split(',')
p=urlparse(os.environ.get('HTTPS_PROXY') or os.environ['https_proxy'])
s=fs.S3FileSystem(anonymous=True,region='us-west-2',tls_ca_file_path=os.path.expanduser('~/.ccr/ca-bundle.crt'),
  proxy_options=dict(scheme=p.scheme,host=p.hostname,port=p.port,**({'username':p.username,'password':p.password} if p.username else {}))) if True else None
t=time.time()
d=ds.dataset(f'overturemaps-us-west-2/release/2026-12-16.0/theme={theme}/type={typ}/',filesystem=s,format='parquet')
if cols==['?']: print(d.schema); sys.exit()
f=(pc.field('bbox','xmin')<127.9)&(pc.field('bbox','xmax')>126.35)&(pc.field('bbox','ymin')<38.32)&(pc.field('bbox','ymax')>36.88)
x=d.to_table(columns=cols,filter=f); pq.write_table(x,f'{sys.argv[5] if len(sys.argv)>5 else "/tmp/w"}/{out}.parquet'); print(out,x.num_rows,round(time.time()-t),'s',flush=True)
