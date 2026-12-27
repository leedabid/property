/* 앱이 끝까지 도는지 보는 시험. 실행: git fetch origin prices && node tests/run.js [시험 이름 일부]
   앱의 전역 함수와 상태(S, P, evalC ...)를 페이지 안에서 바로 불러 본다. 시험마다 새 브라우저 창을 쓴다 */
const assert = require('assert'), { start } = require('./lib.js');
const A2 = ['용산구|이촌1동', '동작구|상도1동'];
const base = (o = {}) => ({ lv: { st: 2, sc: 2, sl: 1 }, fl: { price: 15, py: 0, hh: 0, yr: 0 }, areas: A2, seenKey: true, ...o });
const ready = async (p) => { await p.waitForFunction(() => IX && counted() && !trBusy.size, null, { timeout: 15000 }); await p.waitForTimeout(150); };   // 받은 뒤 60ms 모아서 다시 그린다
const text = (p, s = '#screen') => p.evaluate((x) => document.querySelector(x).innerText, s);
const tab = (p, v) => p.click(`#nav [data-v=${v}]`);

const T = {
  async '처음 온 사람: 질문 3개를 지나 추천까지'(o) {
    const p = await o(); await p.click('text=시작하기'); await p.waitForSelector('.tile'); await p.click('.tile:has-text("용산")'); await p.click('text=이촌1동');
    await p.click('[data-act=asknext]'); await p.click('text=15억 이하'); await p.click('[data-act=asknext]'); await p.click('text=역이 가까운 곳'); await p.click('[data-act=asknext]');
    await p.waitForSelector('.card'); assert.match(await text(p), /이촌1동 순위/); return p;
  },
  async '모든 화면이 오류 없이 열린다'(o) {
    const p = await o({ state: base({ fav: {} }), key: 1 }); await ready(p);
    for (const v of ['map', 'rank', 'fav', 'tools', 'cond', 'home']) { await p.evaluate((x) => view(x), v); await p.waitForTimeout(150); }
    await tab(p, 'rank'); await p.click('.card'); for (const t of [1, 2, 0]) await p.click(`.sheet .tabs [data-v="${t}"]`);
    await p.click('[data-act=close][aria-label=닫기].icon'); assert.equal(await p.evaluate(() => S.over), ''); return p;
  },
  async '추천 순위에 예산을 넘는 단지가 없다'(o) {
    const p = await o({ state: base() }); await ready(p);
    const r = await p.evaluate(() => { const l = ranking().ok; return { n: l.length, bad: l.filter((x) => !x.ask && cost(x.c).won > 150000).map((x) => x.c.n) }; });
    assert.ok(r.n > 5); assert.deepEqual(r.bad, []); return p;
  },
  async '실거래가를 못 받으면 알리고, 다시 받으면 채운다'(o) {
    let off = true; const p = await o({ state: base(), net: async (r) => { if (off) { await r.abort(); return true; } } });
    await ready(p); assert.match(await text(p), /실거래가를 못 받았어요/); assert.equal(await p.evaluate(() => ranking().ok.filter(fits).length), 0);
    await tab(p, 'rank'); const t = await text(p); assert.match(t, /실거래가를 못 받았어요/); assert.doesNotMatch(t, /조건을 하나만 풀/);
    off = false; await p.click('[data-act=retr]'); await p.waitForFunction(() => TR.size && !trBusy.size); await p.waitForTimeout(150);
    assert.doesNotMatch(await text(p), /못 받았어요/); assert.ok(await p.evaluate(() => ranking().ok.filter(fits).length) > 0); return p;
  },
  async '연결이 돌아오면 실거래가를 스스로 다시 받는다'(o) {
    let off = true; const p = await o({ state: base(), net: async (r) => { if (off) { await r.abort(); return true; } } });
    await ready(p); off = false; await p.evaluate(() => dispatchEvent(new Event('online'))); await p.waitForFunction(() => TR.size > 0, null, { timeout: 5000 }); return p;
  },
  async '응답이 멈춘 연결은 20초 뒤에 포기한다'(o) {
    const p = await o({ state: base(), net: async () => true }); await p.waitForFunction(() => trBusy.size > 0);
    await p.waitForFunction(() => !trBusy.size, null, { timeout: 25000 }); await p.waitForTimeout(150); assert.match(await text(p), /실거래가를 못 받았어요/); return p;
  },
  async '지도에 다녀와도 추천 목록의 자리와 정렬이 남는다'(o) {
    const p = await o({ state: base(), key: 1 }); await ready(p); await tab(p, 'rank'); await p.selectOption('select', 'price');
    await p.evaluate(() => { $('#screen .body').scrollTop = 900; }); await p.evaluate(() => document.querySelectorAll('.card')[6].click());
    await p.click('text=지도에서 보기'); await p.waitForTimeout(300); assert.equal(await p.evaluate(() => S.view), 'map');
    await p.goBack(); await p.waitForTimeout(300); assert.deepEqual(await p.evaluate(() => [S.view, $('#screen .body').scrollTop]), ['rank', 900]);
    await tab(p, 'rank'); assert.equal(await p.evaluate(() => $('#screen .body').scrollTop), 0);                      // 같은 메뉴를 다시 누르면 맨 위
    await p.goBack(); await p.waitForTimeout(200); assert.equal(await p.evaluate(() => S.view), 'home');
    await p.reload(); await ready(p); assert.equal(await p.evaluate(() => S.sort), 'price'); return p;
  },
  async '조건을 바꾸면 추천 목록은 맨 위부터'(o) {
    const p = await o({ state: base() }); await ready(p); await tab(p, 'rank'); await p.evaluate(() => { $('#screen .body').scrollTop = 600; });
    await p.click('text=조건 바꾸기'); await p.click('[data-act=want][data-v=pk]'); await p.click('text=추천 보기'); assert.equal(await p.evaluate(() => $('#screen .body').scrollTop), 0); return p;
  },
  async '비교표에 점수와 실제 거리가 함께 나온다'(o) {
    const p = await o({ state: base() }); await ready(p); await p.evaluate(() => { for (const r of ranking().ok.slice(0, 3)) { P.fav[r.c.id] = 1; P.cmp[r.c.id] = 1; } view('fav'); });
    const t = await text(p, 'table'); assert.match(t, /\d+점 · \S+ \d+m/); assert.match(t, /공원/); assert.ok(await p.evaluate(() => { const b = $('#screen .body'); return b.scrollWidth <= b.clientWidth; })); return p;
  },
  async '누른 단추에 초점이 남고, 흐름 그래프는 키보드로도 고른다'(o) {
    const p = await o({ state: base() }); await ready(p); await p.evaluate(() => view('cond')); await p.focus('[data-act=want][data-v=pk]'); await p.keyboard.press('Enter');
    assert.equal(await p.evaluate(() => document.activeElement.dataset.v), 'pk');
    await p.evaluate(async () => { const r = ranking().ok.find((x) => (TR.get(x.c.id) || []).some((t) => t[1] > 12)); openDet(r.c.id); await loadFlow(r.c.gu); S.tab = 1; drawOver(); });
    await p.waitForFunction(() => HX.get(AP.get(S.det).gu)); await p.evaluate(() => drawOver()); await p.focus('svg [data-act=mon]'); await p.keyboard.press('Enter'); assert.notEqual(await p.evaluate(() => S.mon), ''); return p;
  },
  async '단추를 누른 채 기다려도 실거래가가 오면 목록이 바뀐다'(o) {
    let go, wait = new Promise((ok) => { go = ok; }); const p = await o({ state: base(), net: async () => { await wait; } });
    await p.waitForFunction(() => IX && !poolMiss().length); await tab(p, 'rank'); await p.click('[data-act=scope][data-v=all]'); assert.equal(await p.evaluate(() => document.activeElement.dataset.act), 'scope');
    go(); await ready(p); assert.match(await text(p), /실거래 \d/); return p;
  },
  async '예산 계산: 한도를 지키고 가격 조건에 넣는다'(o) {
    const p = await o({ state: base({ fl: { price: 0, py: 0, hh: 0, yr: 0 } }) }); await ready(p);
    const g = (x) => p.evaluate((v) => { const b = budget({ r: '4', y: '30', l: 40, m: '', ...v }); return b && [b.p, +b.loan.toFixed(1)]; }, x);
    assert.deepEqual(await g({ c: '4' }), [4, 0]);                                 // 대출 없음
    assert.deepEqual(await g({ c: '3', m: '1000' }), [5, 2]);                      // 집값의 40%
    assert.deepEqual(await g({ c: '9', m: '1000' }), [15, 6]); assert.deepEqual(await g({ c: '10', m: '1000' }), [15, 5]);   // 15억을 넘으면 한도가 4억으로 준다
    assert.deepEqual(await g({ c: '5', m: '100' }), [7, 2]);                       // 월 100만, 4%, 30년이면 약 2.09억
    assert.equal(await g({ c: '' }), null); assert.equal(await g({ c: '3', y: '0' }), null);
    await p.evaluate(() => ask(2)); await p.click('text=내 예산을 잘 모르겠어요'); await p.fill('[data-in=bud][data-k=c]', '6'); await p.fill('[data-in=bud][data-k=m]', '200'); await p.click('#budok');
    assert.match(await text(p), /맞는 단지/); assert.match(await p.evaluate(() => houseL().join()), /^\d+(\.\d)?억 이하$/); assert.equal(await p.evaluate(() => S.view + S.over), 'ask'); return p;
  },
  async '집 조건 직접 정하기: 양 끝을 정하고, 잘못 적은 값은 바로잡는다'(o) {
    const p = await o({ state: base({ fl: { price: 15, py: 0, hh: 300, yr: 2010 } }) }), fl = (k) => p.evaluate((x) => P.fl[x], k), box = (k, e) => p.locator(`[data-in=rg][data-k=${k}][data-e="${e}"]`), dot = (k, e) => p.locator(`[data-in=rgs][data-k=${k}][data-e="${e}"]`);
    await ready(p); assert.deepEqual([await fl('price'), await fl('hh'), await fl('yr')], [[0, 15], [300, 0], [2010, 0]]);   // 예전 저장값(숫자 하나)
    await p.evaluate(() => view('cond')); assert.equal(await p.locator('.rgb').count(), 0);                                   // 단추에 있는 값이면 접힌 채로
    await p.click('[data-act=rg][data-v=hh]'); await box('hh', 0).fill('150'); await box('hh', 1).pressSequentially('800'); assert.deepEqual(await fl('hh'), [150, 800]);
    await box('hh', 0).fill('900'); assert.deepEqual(await fl('hh'), [150, 800]); await box('hh', 0).blur(); assert.deepEqual(await fl('hh'), [800, 900]);
    await box('hh', 0).fill('155'); await dot('hh', 1).fill('10'); assert.deepEqual(await fl('hh'), [155, 500]);              // 점을 옮겨도 반대쪽에 적은 값은 그대로
    await p.click('[data-act=rg][data-v=yr]'); await box('yr', 1).fill('2018'); await box('yr', 0).fill('20'); await box('yr', 0).blur(); assert.deepEqual(await fl('yr'), [2010, 2018]);
    await box('yr', 0).fill('1990');
    const [n, bad] = await p.evaluate(() => { const l = ranking().ok.filter(fits).map((r) => r.c); return [l.length, l.filter((c) => hhOf(c) < 155 || hhOf(c) > 500 || yrOf(c) < 1990 || yrOf(c) > 2018 || deal(c).won > 150000).length]; });
    assert.ok(n > 0); assert.equal(bad, 0);
    await p.evaluate(() => { S.bud = { c: '6', m: '200', r: '4', y: '30', l: 40 }; ACT.budok(); }); assert.equal((await fl('price'))[0], 0); await p.reload(); await ready(p); assert.deepEqual(await fl('hh'), [155, 500]); return p;
  },
  async '가격을 확인하던 중에 지역을 되돌려도 멈추지 않는다'(o) {
    const p = await o({ state: base() }); await ready(p); await tab(p, 'rank'); await p.evaluate(() => { pickDrop([picks()[0]]); ACT.price(); }); assert.equal(await p.evaluate(() => S.view), 'price');
    await p.click('[data-act=undo]'); await p.waitForSelector('.card'); assert.equal(await p.evaluate(() => S.view), 'rank'); return p;
  },
  async '지도에서 맞는 곳만 보기: 조건 밖 이름표만 숨긴다'(o) {
    const p = await o({ state: base({ fl: { price: [0, 12], py: 0, hh: [300, 0], yr: 0 } }), key: 1 }); await ready(p); await p.evaluate(() => goArea(picks()[1])); await p.waitForSelector('.lb.out');
    const n = () => p.evaluate(() => [document.querySelectorAll('.lb.out').length, document.querySelectorAll('.lb:not(.out)').length]), a = await n();
    await p.click('[data-act=only]'); const b = await n(); assert.equal(b[0], 0); assert.ok(b[1] >= a[1]); await p.click('[data-act=only]'); assert.deepEqual(await n(), a); return p;
  },
  async '한눈에 보기: 자료와 어긋나지 않는다'(o) {
    const p = await o({ state: base() }); await ready(p);
    const bad = await p.evaluate(() => [...AP.values()].filter((c) => { const h = glance(c), [g, w = ''] = h.split('살펴볼 점'); return /undefined|NaN|null/.test(h) || (g.includes('거의 평지') && c.sl > 3) || (w.includes('언덕') && c.sl <= 6) || (g.includes('역 가까움') && c.st > 700) || (w.includes('역까지') && c.st < 900); }).map((c) => c.n));
    assert.deepEqual(bad, []); await tab(p, 'rank'); await p.click('.card'); assert.match(await text(p, '.sheet'), /좋은 점/); return p;
  },
  async '망가진 저장값으로도 열린다'(o) {
    const p = await o({ state: { lv: { st: 9, zz: 1 }, fl: { price: 'x', py: [[3]], hh: null }, areas: [1, '없는구|없는동'], fav: { nope: 1 }, info: { nope: { yr: '15' } }, sort: 'constructor', last: { lat: 'a' } } });
    await p.waitForTimeout(800); for (const v of ['rank', 'fav', 'cond', 'home']) await tab(p, v === 'cond' ? 'home' : v); assert.equal(await p.evaluate(() => S.sort), 'score'); return p;
  },
  async '시설 개수를 못 받으면 알리고 다시 받는다'(o) {
    const p = await o({ state: base({ lv: { ac: 2 } }), key: 1 }); await p.evaluate(() => { window.__fail = true; }); await ready(p); await p.evaluate(() => { CNT.clear(); need(pool()); }); await p.waitForTimeout(600);
    await tab(p, 'rank'); await p.waitForTimeout(400); assert.match(await text(p), /시설 개수를 못 받았어요/); await p.evaluate(() => { window.__fail = false; }); await p.click('[data-act=retry]');
    await p.waitForFunction(() => !ranking().all.some((r) => r.wait || r.n < r.N), null, { timeout: 10000 }); return p;
  },
  async '서비스 워커: 연결이 느리면 보관본으로 연다'(o) {
    const p = await o(); await p.evaluate(async () => { await navigator.serviceWorker.register('sw.js'); await navigator.serviceWorker.ready; }); await p.reload(); await p.waitForTimeout(500); await p.reload(); await p.waitForTimeout(500);
    await o.slow(true); const t = Date.now(); try { await p.reload({ waitUntil: 'domcontentloaded', timeout: 20000 }); await p.waitForSelector('#nav button', { timeout: 10000 }); } finally { await o.slow(false); }
    assert.ok(Date.now() - t < 13000, `${Date.now() - t}ms`); return p;
  },
};
(async () => {
  const L = await start(), want = process.argv[2] || '', l = Object.entries(T).filter(([n]) => n.includes(want)); let bad = 0;
  L.open.slow = L.slow;
  const one = async ([n, f]) => { try { const p = await f(L.open); assert.deepEqual(p.errors, []); console.log('통과  ' + n); } catch (e) { bad++; console.log('실패  ' + n + '\n      ' + String(e.message).split('\n').slice(0, 6).join('\n      ')); } };
  const solo = l.filter(([n]) => n.startsWith('서비스')), q = l.filter((x) => !solo.includes(x));   // 서버를 일부러 느리게 하는 시험은 따로 돌린다
  await Promise.all([0, 1, 2, 3].map(async () => { while (q.length) await one(q.shift()); })); for (const x of solo) await one(x);
  await L.stop(); console.log(bad ? `${bad}개 실패` : `${l.length}개 모두 통과`); process.exit(bad ? 1 : 0);
})();
