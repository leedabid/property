/* 앱을 로컬에서 띄우고 폰 크기 브라우저로 연다. 실거래가는 prices 브랜치의 것을(PRICE_DIR 이 있으면 그 폴더의 것을), 카카오는 kakao-fake.js 를 쓴다 */
const http = require('http'), fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..'), KEY = 'a'.repeat(32), PRICE = 'https://raw.githubusercontent.com/leedabid/property/prices/';
const TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const memo = new Map();
const price = (f) => { if (!memo.has(f)) memo.set(f, process.env.PRICE_DIR ? fs.readFileSync(path.join(process.env.PRICE_DIR, f)) : execFileSync('git', ['show', 'origin/prices:' + f], { cwd: ROOT, maxBuffer: 1e8, stdio: ['ignore', 'pipe', 'ignore'] })); return memo.get(f); };
async function start() {
  let lag = 0, ver = 1;
  const srv = http.createServer((q, r) => { const f = path.join(ROOT, decodeURIComponent(new URL(q.url, 'http://x').pathname).replace(/\/$/, '/index.html')); if (!f.startsWith(ROOT) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); } setTimeout(() => { r.writeHead(200, { 'content-type': TYPE[path.extname(f)] || 'text/plain', etag: `W/"v${ver}"` }); fs.createReadStream(f).pipe(r); }, lag); });
  await new Promise((ok) => srv.listen(0, ok));
  const browser = await chromium.launch(), url = `http://localhost:${srv.address().port}/`;
  /* o.state: 저장된 기록(P), o.key: 카카오 키 있음, o.net: 실거래가 요청을 가로챌 때(true 를 돌려주면 직접 처리한 것) */
  const open = async (o = {}) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ko-KR', timezoneId: 'Asia/Seoul', deviceScaleFactor: o.scale || 1, hasTouch: true });
    const page = await ctx.newPage(); page.errors = [];
    page.on('pageerror', (e) => page.errors.push(e.message));
    await page.route(PRICE + '**', async (r) => { if (o.net && await o.net(r)) return; try { await r.fulfill({ body: price(r.request().url().slice(PRICE.length)), contentType: 'application/json', headers: { 'access-control-allow-origin': '*' } }); } catch { await r.abort().catch(() => {}); } });
    await page.route(PRICE.replace('prices/', 'areas/') + '**', async (r) => { const f = r.request().url().split('/areas/')[1]; try { await r.fulfill({ body: o.areas ? JSON.stringify(o.areas(f)) : execFileSync('git', ['show', 'origin/areas:' + f], { cwd: ROOT, maxBuffer: 1e8, stdio: ['ignore', 'pipe', 'ignore'] }), contentType: 'application/json', headers: { 'access-control-allow-origin': '*' } }); } catch { await r.abort().catch(() => {}); } });
    await page.route('https://dapi.kakao.com/**', (r) => r.fulfill({ path: path.join(__dirname, 'kakao-fake.js'), contentType: 'text/javascript' }));
    await page.addInitScript(([s, k]) => { if (sessionStorage.t) return; sessionStorage.t = 1; if (s) localStorage.setItem('apt.v2', JSON.stringify(s)); if (k) localStorage.setItem('apt.kakaoKey', k); }, [o.state || null, o.key ? KEY : '']);
    await page.goto(url);
    return page;
  };
  return { open, url, bump: () => { ver++; }, slow: (v) => { lag = v ? 15000 : 0; }, stop: async () => { await browser.close(); srv.close(); } };
}
module.exports = { start, price };
