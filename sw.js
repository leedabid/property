/* 자료 파일(?v=버전)은 한 번 받으면 다시 받지 않는다. 앱 파일은 새 버전을 먼저 확인하고, 연결이 없으면 보관본을 쓴다. */
const C = 'apt-1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  const v = u.searchParams.get('v');
  /* app.js 앞에 자기 버전을 적어 준다. 열려 있는 앱이 새 버전이 나왔는지 견줄 때 쓴다 */
  const mark = async (r) => { const t = (r.headers.get('etag') || '').replace(/^W\/|"/g, ''); return !r.ok || !t || !u.pathname.endsWith('/app.js') ? r : new Response(`'use strict';self.APPV=${JSON.stringify(t)};${await r.text()}`, { headers: { 'content-type': 'text/javascript; charset=utf-8' } }); };
  e.respondWith((async () => mark(await (async () => {
    const c = await caches.open(C);
    if (v) { const hit = await c.match(e.request); if (hit) return hit; }
    const net = (async () => {
      const r = await fetch(e.request, v ? {} : { cache: 'no-cache' });
      if (r.ok) {
        const copy = r.clone();
        e.waitUntil((async () => {
          await c.put(e.request, copy);
          if (v) for (const k of await c.keys()) { const o = new URL(k.url).searchParams.get('v'); if (o && o !== v) await c.delete(k); }
        })());
      }
      return r;
    })();
    /* 연결이 느리면 4초만 기다리고 보관본으로 먼저 연다. 새 파일은 뒤에서 마저 받아 다음에 쓴다 */
    const old = v ? null : await c.match(e.request);
    if (!old) return net;
    e.waitUntil(net.catch(() => {}));
    return Promise.race([net.then((r) => (r.ok ? r : old), () => old), new Promise((ok) => setTimeout(ok, 4000, old))]);
  })()))());
});
