/* 앱이 끝까지 도는지 보는 시험. 실행: git fetch origin prices && node tests/run.js [시험 이름 일부]
   앱의 전역 함수와 상태(S, P, evalC ...)를 페이지 안에서 바로 불러 본다. 시험마다 새 브라우저 창을 쓴다 */
const assert = require('assert'), { start, price } = require('./lib.js');
const A2 = ['용산구|이촌1동', '동작구|상도1동'];
const base = (o = {}) => ({ lv: { st: 2, sc: 2, sl: 1 }, fl: { price: 15, py: 0, hh: 0, yr: 0 }, areas: A2, seenKey: true, ...o });
const ready = async (p) => { await p.waitForFunction(() => IX && counted() && !trBusy.size, null, { timeout: 15000 }); await p.waitForTimeout(150); };   // 받은 뒤 60ms 모아서 다시 그린다
const text = (p, s = '#screen') => p.evaluate((x) => document.querySelector(x).innerText, s);
const tab = (p, v) => p.click(`#nav [data-v=${v}]`);

/* 84㎡ 거래가 여러 건인 단지 셋을 저장하고 비교 화면을 연다 */
const pick3 = async (p) => { await p.evaluate(() => { for (const r of ranking().ok.filter((x) => (typeOf(x.c.id, 84) || [])[1] > 5).slice(0, 3)) { P.fav[r.c.id] = Date.now(); P.cmp[r.c.id] = 1; } S.cs = 84; view('cmp'); }); await p.waitForFunction(() => cmpL().length === 3 && cmpL().every((c) => DX.get(c.gu) !== null)); await p.waitForTimeout(100); };

const T = {
  async '처음 온 사람: 질문 3개를 지나 추천까지'(o) {
    const p = await o(); await p.click('text=시작하기'); await p.waitForSelector('.tile'); await p.click('.tile:has-text("용산")'); await p.click('text=이촌1동');
    await p.click('[data-act=asknext]'); await p.click('text=15억 이하'); await p.click('[data-act=asknext]'); await p.click('text=역이 가까운 곳'); await p.click('[data-act=asknext]');
    await p.waitForSelector('.card'); assert.match(await text(p), /이촌1동 순위/); return p;
  },
  async '모든 화면이 오류 없이 열린다'(o) {
    const p = await o({ state: base({ fav: {} }), key: 1 }); await ready(p);
    for (const v of ['map', 'rank', 'fav', 'tools', 'cond', 'home']) { await p.evaluate((x) => view(x), v); await p.waitForTimeout(150); }
    await tab(p, 'rank'); await p.click('.card'); for (const t of [1, 2, 3, 4, 0]) await p.click(`.sheet .tabs [data-v="${t}"]`);
    await p.click('[data-act=close][aria-label=닫기].icon'); assert.equal(await p.evaluate(() => S.over), ''); return p;
  },
  async '추천 순위에 예산을 넘는 단지가 없다'(o) {
    const p = await o({ state: base() }); await ready(p);
    const r = await p.evaluate(() => { const l = ranking().ok; return { n: l.length, bad: l.filter((x) => !x.ask && cost(x.c).won > 150000).map((x) => x.c.n) }; });
    assert.ok(r.n > 5); assert.deepEqual(r.bad, []); return p;
  },
  async '매매가 안 되는 단지: 순위에서 빼고 까닭을 알리며, 매물 가격을 적으면 다시 넣는다'(o) {
    const p = await o({ state: base({ areas: ['노원구|상계6·7동', '노원구|상계10동', '노원구|상계9동', '노원구|상계8동'], fl: { price: 0, py: 0, hh: 0, yr: 0 } }), key: 1 }); await ready(p);
    const r = await p.evaluate(() => { const c = [...AP.values()].find((x) => x.n === '상계주공15단지아파트'), R = ranking(), e = evalC(c); return { id: c.id, ns: NS[c.id], rent: R.ok.filter((x) => 'rgc'.includes(NS[x.c.id] || '-')).length, n: R.ok.length, out: e.out, badge: badge(e)[0], price: priceT(c.id) }; });
    assert.equal(r.ns, 'g'); assert.equal(r.rent, 0); assert.ok(r.n > 5); assert.equal(r.out, '공무원 임대'); assert.equal(r.badge, '매매 불가'); assert.equal(r.price, '');
    await tab(p, 'rank'); await p.click('[data-act=rents]'); assert.match(await text(p), /상계주공15단지/);
    await p.evaluate((id) => openDet(id), r.id); assert.match(await text(p, '#over'), /매매로 살 수 없는 단지예요/);
    assert.equal(await p.evaluate((id) => { setInfo(id, { p: '5' }); return evalC(AP.get(id)).out; }, r.id), ''); return p;
  },
  async '매매 안 됨 자료를 못 받아도 앱은 그대로 돈다'(o) {
    const p = await o({ state: base() }); await p.route('**/data/nosale.json*', (r) => r.abort()); await p.reload(); await ready(p);
    assert.ok(await p.evaluate(() => ranking().ok.length) > 5); assert.equal(await p.evaluate(() => ranking().outs.filter((r) => r.ns).length), 0);
    await p.unroute('**/data/nosale.json*'); await p.evaluate(() => loadGu(IX.gu.findIndex((g) => g.n === '노원구')));   // 다시 받으면 먼저 연 구에도 바로 적용된다
    assert.ok(await p.evaluate(() => [...AP.values()].filter((c) => guName(c.gu) === '동작구' && nsOf(c)).length) > 3); return p;
  },
  async '실거래가를 못 받으면 알리고, 다시 받으면 채운다'(o) {
    let off = true; const p = await o({ state: base(), net: async (r) => { if (off) { await r.abort(); return true; } } });
    await ready(p); assert.match(await text(p), /실거래가를 못 받았어요/); assert.equal(await p.evaluate(() => ranking().ok.filter(fits).length), 0);
    await tab(p, 'rank'); const t = await text(p); assert.match(t, /실거래가를 못 받았어요/); assert.doesNotMatch(t, /조건을 하나만 풀/);
    off = false; await p.click('[data-act=retr]'); await p.waitForFunction(() => TR.size && !trBusy.size); await p.waitForTimeout(150);
    assert.doesNotMatch(await text(p), /못 받았어요/); assert.ok(await p.evaluate(() => ranking().ok.filter(fits).length) > 0); return p;
  },
  async '연결이 없으면 받아 둔 실거래가를 날짜와 함께 보여 준다'(o) {
    let off = 0; const p = await o({ state: base(), net: async (r) => { if (off === 1) await r.abort(); return off > 0; } });
    await ready(p); await p.waitForTimeout(200); const n = await p.evaluate(() => [ranking().ok.filter(fits).length, SU.size]), late = async () => { await p.reload(); await p.waitForFunction(() => IX && counted() && OLD.size === 2, null, { timeout: 9000 }); await p.waitForTimeout(150); };
    off = 1; await late(); assert.match(await text(p), /새로 받지 못해 20\d\d\.\d\d\.\d\d에 받아 둔/); assert.deepEqual(await p.evaluate(() => [ranking().ok.filter(fits).length, SU.size]), n);
    await tab(p, 'rank'); await p.click('.card'); await p.click('.sheet .tabs [data-v="1"]'); await p.waitForTimeout(200); assert.match(await text(p, '#over'), /받아 둔 실거래가를 보여/);
    off = 2; await late(); assert.match(await text(p), /받아 둔 실거래가/);                                          // 응답이 멈춘 연결: 20초를 기다리지 않는다
    off = 1; await p.reload(); await p.waitForFunction(() => OLD.size === 2 && !trBusy.size); off = 0;
    await p.evaluate(async () => { const k = await keptTr(11), id = Object.keys(k.tr)[0]; k.tr.gone = k.tr[id]; k.su.gone = { 84: [1, 1] }; await keepTr(11, k); }); off = 1; await p.reload(); await p.waitForFunction(() => OLD.size === 2 && !trBusy.size && TR.has('gone')); off = 0;   // 새 자료에서 빠진 단지
    await p.click('[data-act=retr]'); await p.waitForFunction(() => !OLD.size && !trBusy.size); assert.deepEqual(await p.evaluate(() => [TR.has('gone'), SU.has('gone')]), [false, false]); await p.waitForTimeout(150);
    assert.doesNotMatch(await text(p), /받아 둔 실거래가/); assert.equal(await p.evaluate(() => !!TX.kept), false); return p;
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
  async '지도 크게: 위아래를 접고, 단지를 누르면 정보만 나오며, 뒤로 가기로 되돌린다'(o) {
    const p = await o({ state: base(), key: 1 }); await ready(p); await tab(p, 'map'); await p.waitForFunction(() => K.map && LAB.size); await p.waitForTimeout(300);
    const look = () => p.evaluate(() => [$('#topbar').hidden, $('#panel').hidden, S.view]), h = () => p.evaluate(() => $('#map').clientHeight), ctr = () => p.evaluate(() => { const c = K.map.getCenter(); return [c.getLat().toFixed(4), c.getLng().toFixed(4), K.map.getLevel()]; });
    const h0 = await h(), c0 = await ctr(); await p.click('[data-act=wide]:visible'); await p.waitForTimeout(300);
    assert.deepEqual(await look(), [true, true, 'map']); assert.equal(await h() - h0, 126 + 20); assert.deepEqual(await ctr(), c0); assert.equal(await p.evaluate(() => $('#ctl').hidden), true);
    await p.evaluate(() => ACT.lab([...AP.keys()][0])); assert.deepEqual(await look(), [true, false, 'map']); await p.click('[data-act=unsel]'); assert.deepEqual(await look(), [true, true, 'map']);
    await p.goBack(); await p.waitForTimeout(300); assert.deepEqual(await look(), [false, false, 'map']); assert.equal(await h(), h0);
    await p.click('[data-act=wide]:visible'); await p.click('[data-act=wide]:visible'); assert.deepEqual(await look(), [false, false, 'map']); return p;
  },
  async '크게 보기: 비교와 단지 화면도 메뉴를 접어 넓게 보고, 홈과 펴기는 늘 보인다'(o) {
    const p = await o({ state: base(), key: 1 }); await ready(p); await p.setViewportSize({ width: 384, height: 725 }); await pick3(p);
    const h = (q) => p.evaluate((x) => document.querySelector(x).clientHeight, q), fold = () => p.evaluate(() => $('#app').classList.contains('fold')), big = '[data-act=wide]:visible';
    const a = await h('#screen .body'); await p.click(big); assert.ok(await h('#screen .body') - a >= 75); assert.match(await text(p, '#nav'), /메뉴 펴기/);
    await p.evaluate(() => { $('#screen .body').scrollTop = 500; }); await p.waitForTimeout(50);
    assert.ok(await p.evaluate(() => { const t = $('.cmp thead th').getBoundingClientRect(), b = $('#screen .body').getBoundingClientRect(); return Math.abs(t.top - b.top) < 2; }), '비교표의 이름 줄이 붙어 있어야 한다');
    await p.click('.cmp thead button'); assert.equal(await p.evaluate(() => S.over), 'detail'); const d = await h('#over .body'); assert.ok(d > 725 * .75, `${d}px`);      // 접은 채로 단지를 열면 단지 화면도 넓다
    await p.click('#nav [data-act=wide]'); assert.equal(await fold(), false); assert.ok(d - await h('#over .body') > 200); await p.click('#over ' + big); assert.equal(await fold(), true);
    await p.goBack(); await p.waitForTimeout(200); assert.deepEqual([await p.evaluate(() => S.view + S.over), await fold()], ['cmp', true]);
    await p.goBack(); await p.waitForTimeout(200); assert.deepEqual([await p.evaluate(() => S.view), await fold()], ['cmp', false]);      // 뒤로 가기는 먼저 메뉴를 편다
    await p.click(big); await p.click('#nav [data-v=home]'); assert.deepEqual([await p.evaluate(() => S.view), await fold()], ['home', false]); await tab(p, 'rank'); assert.equal(await fold(), false);
    await p.evaluate(() => view('home')); await p.evaluate(() => openDet(ranking().ok[0].c.id)); await p.click('#over ' + big); await p.goBack(); await p.waitForTimeout(200); assert.equal(await fold(), false); return p;
  },
  async '지도 보기 설정: 단추 하나에서 경사와 위성을 켜고, 켠 것이 있으면 단추에 표시한다'(o) {
    const p = await o({ state: base(), key: 1 }); await ready(p); await tab(p, 'map'); await p.waitForFunction(() => K.map && LAB.size); await p.waitForTimeout(300); const on = () => p.evaluate(() => [S.hill, $('#lay').hidden, !!$('#ctl .on')]);
    await p.click('[data-act=lay]'); await p.click('#lay [data-act=hill]'); assert.deepEqual(await on(), [true, true, true]); await p.click('[data-act=lay]'); await p.click('#lay [data-act=hill]'); assert.deepEqual(await on(), [false, true, false]);
    await p.click('[data-act=lay]'); await p.evaluate(() => tapMap(K.map.getCenter())); assert.equal(await p.evaluate(() => $('#lay').hidden), true); await p.click('#topbar .cbar span'); assert.equal(await p.evaluate(() => S.view), 'cond'); return p;
  },
  async '조건을 바꾸면 추천 목록은 맨 위부터'(o) {
    const p = await o({ state: base() }); await ready(p); await tab(p, 'rank'); await p.evaluate(() => { $('#screen .body').scrollTop = 600; });
    await p.click('text=조건 바꾸기'); await p.click('[data-act=want][data-v=pk]'); await p.click('text=추천 보기'); assert.equal(await p.evaluate(() => $('#screen .body').scrollTop), 0); return p;
  },
  async '비교표에 점수와 실제 거리가 함께 나온다'(o) {
    const p = await o({ state: base() }); await ready(p); await p.evaluate(() => { for (const r of ranking().ok.slice(0, 3)) { P.fav[r.c.id] = 1; P.cmp[r.c.id] = 1; } view('fav'); }); await p.click('text=3곳 비교하기'); await p.click('[data-act=ct][data-v="3"]');
    const t = await text(p, 'table'); assert.match(t, /\d+점\s+\S+ \d+m/); assert.match(t, /공원/); for (const k of [0, 1, 2, 3]) { await p.click(`[data-act=ct][data-v="${k}"]`); await p.waitForTimeout(100); } assert.ok(await p.evaluate(() => { const b = $('#screen .body'); return b.scrollWidth <= b.clientWidth; })); return p;
  },
  async '비교: 같은 넓이끼리, 자료와 같은 값과 계약 년월일로 견준다'(o) {
    const p = await o({ state: base() }); await ready(p); await pick3(p);
    const t = await text(p, 'table'); assert.match(t, /전용면적/); assert.match(t, /20\d\d\.\d\d\.\d\d/); assert.doesNotMatch(t, /약 \d+평/);
    const bad = await p.evaluate(() => { const l = cmpL(), z = +document.querySelector('[data-act=cs][aria-pressed=true]').dataset.v, tr = [...document.querySelectorAll('.cmp tbody tr')], row = (n) => [...tr.find((x) => x.children[0].textContent === n).children].slice(1).map((x) => x.innerText); const a = row('전용면적'), d = row('최근 계약'), v = row('대표 가격');
      return l.flatMap((c, i) => { const y = near3(c.id, z); return y && Math.abs(y[0] - z) <= 3 && a[i].includes(m2T(y)) && d[i].includes(dayT(y[2][0])) && d[i].includes(eok(y[2][1])) && v[i].includes(eok(rep(y).won)) && row('필요한 내 돈')[i].includes(eok(needCash(rep(y).won / 10000, midM2(y) > 85, ltvOf(c.gu)).cash)) ? [] : [c.n]; }); }); assert.deepEqual(bad, []);
    await p.click('[data-act=ct][data-v="1"]'); await p.waitForSelector('svg.chart'); assert.equal(await p.locator('svg.chart polyline').count(), 3); await p.locator('svg [data-act=mon]').last().click(); assert.match(await text(p, '.rd'), /년 \d+월/);
    await p.goBack(); await p.waitForTimeout(150); assert.equal(await p.evaluate(() => S.view), 'fav'); return p;
  },
  async '공급면적: 찾은 값만 적고, 평수 조건도 그 값으로 거른다'(o) {
    const p = await o({ state: base(), areas: (f) => { const j = JSON.parse(price('p/' + f.slice(2))), r = {}; for (const id in j) for (const t of j[id]) if (t[0] === 84) for (const x of t.slice(2)) (r[id] = r[id] || {})[x[4]] = [130.04, 131.5]; return r; } });   // 84㎡ 를 모두 39평대로 꾸민다
    await ready(p); await pick3(p); let t = await text(p, 'table'); assert.match(t, /공급면적\s+130\.04~131\.5㎡\s+39\.3~39\.8평/); assert.match(t, /공급 평당\s+[\d,]+만/);
    const bad = await p.evaluate(() => { P.fl.py = [[39, 40]]; const l = pool().filter((c) => (typeOf(c.id, 84) || [])[1]), b = l.filter((c) => !deal(c) || deal(c).m2 !== 84).length; P.fl.py = [[34, 35]]; const x = l.filter((c) => (deal(c) || {}).m2 === 84).length; P.fl.py = 0; return [l.length > 3, b, x]; }); assert.deepEqual(bad, [true, 0, 0]);
    await p.evaluate(() => { SU.clear(); drawScreen(); }); t = await text(p, 'table'); assert.match(t, /공급면적\s+확인 전/); assert.doesNotMatch(t, /39\./); return p;
  },
  async '비교: 전용·공급과 ㎡·평을 바꾸고, 기억하고, 넓이 줄의 자리를 지킨다'(o) {
    const p = await o({ state: base(), areas: (f) => { const j = JSON.parse(price('p/' + f.slice(2))), r = {}; for (const id in j) for (const t of j[id]) if (t[0] === 84) for (const x of t.slice(2)) (r[id] = r[id] || {})[x[4]] = [112.4, 112.4]; return r; } });
    await ready(p); await pick3(p); const on = '#screen .scopes [aria-pressed=true]', rows = () => p.evaluate(() => [...document.querySelectorAll('.cmp tbody tr')].map((x) => x.innerText.replace(/\s+/g, ' ')));
    assert.match(await text(p, on), /^84㎡ 안팎/); assert.ok(await p.evaluate(() => { const r = (q) => document.querySelector(q).getBoundingClientRect(), a = r('#screen .un .seg'), b = r('#screen .un .sub'); return a.height <= 36 && b.left > a.right && b.height < 20 && Math.abs((a.top + a.bottom - b.top - b.bottom) / 2) < 3; }), '단추는 작게, 안내 글은 오른쪽 같은 줄에 한 줄로'); let t = await rows(); assert.match(t[0], /^전용면적 8[\d.~]+㎡ 2[\d.~]+평/); assert.match(t[1], /^공급면적 112\.4㎡ 34\.0평/);
    await p.click('#screen [data-act=au][data-v=p]'); assert.match(await text(p, on), /^25\.4평 안팎/); t = await rows(); assert.match(t[0], /^전용면적 2[\d.~]+평 8[\d.~]+㎡/); assert.match(t[1], /^공급면적 34\.0평 112\.4㎡/);
    await p.click('#screen [data-act=av][data-v=s]'); assert.match(await text(p, on), /^34\.0평\s+전용 25\.4평 안팎/); t = await rows(); assert.match(t[0], /^공급면적/); assert.ok(t.findIndex((x) => /^공급 평당/.test(x)) < t.findIndex((x) => /^전용 평당/.test(x))); assert.match(await text(p), /공급 평당 낮음|한눈에/);
    await p.click('#screen [data-act=au][data-v=""]'); assert.match(await text(p, on), /^112㎡\s+전용 84㎡ 안팎/);
    for (const k of [1, 2]) { await p.click(`[data-act=ct][data-v="${k}"]`); assert.equal(await p.locator('#screen [data-act=av]').count(), 2); }
    await p.click('[data-act=ct][data-v="0"]'); await p.evaluate(() => { P.cmp = {}; const l = [...AP.values()].sort((x, y) => (TR.get(y.id) || []).length - (TR.get(x.id) || []).length).slice(0, 12), a = l.flatMap((x, i) => l.slice(i + 1).map((y) => [x, y])).sort((x, y) => sizes(y).length - sizes(x).length)[0]; for (const c of a) P.fav[c.id] = P.cmp[c.id] = 1; drawScreen(); }); const n = await p.locator('#screen [data-act=cs]').count(); await p.locator('#screen [data-act=cs]').last().click();
    const seen = () => p.evaluate((s) => { const a = document.querySelector(s).getBoundingClientRect(), b = document.querySelector('#screen .scopes').getBoundingClientRect(); return a.left >= b.left - 1 && a.right <= b.right + 1; }, on); assert.ok(n > 1, n); assert.ok(await seen()); await p.click('#screen [data-act=au][data-v=p]'); assert.ok(await seen());
    await p.evaluate(() => { SU.clear(); S.cs = 84; drawScreen(); }); assert.match(await text(p, on), /^공급 확인 전\s+전용 25\.4평/); assert.match(await text(p), /전용 평당/);
    await p.reload(); await ready(p); assert.deepEqual(await p.evaluate(() => [P.av, P.au]), ['s', 'p']); return p;
  },
  async '실거래 탭: 전용·공급과 ㎡·평을 바꾸고, 내려도 넓이 줄이 남는다'(o) {
    const p = await o({ state: base(), areas: (f) => { const j = JSON.parse(price('p/' + f.slice(2))), r = {}; for (const id in j) for (const t of j[id]) if (t[0] === 84) for (const x of t.slice(2)) (r[id] = r[id] || {})[x[4]] = [112.4, 112.4]; return r; } });
    await ready(p); await p.evaluate(() => { const c = ranking().ok.map((r) => r.c).find((x) => { const l = TR.get(x.id) || []; return l.length > 1 && l.some((t) => t[0] === 84 && t[1] > 9); }); openDet(c.id, 1); S.ty = '84'; }); await p.waitForFunction(() => DX.get(AP.get(S.det).gu)); await p.evaluate(() => { S.dn = 40; drawOver(); });
    const on = '.tys [aria-pressed=true]'; assert.match(await text(p, on), /^84[\d.~]*㎡\s+공급 112\.4㎡$/); assert.match(await text(p, '.dl'), /전용면적/);
    await p.click('[data-act=av][data-v=s]'); assert.match(await text(p, on), /^112\.4㎡\s+전용 84/); assert.match(await text(p, '.dl'), /공급면적/); assert.match(await text(p, '.dl tbody tr'), /112\.4㎡/);
    await p.click('[data-act=au][data-v=p]'); assert.match(await text(p, on), /^34\.0평\s+전용 25\.\d/); assert.match(await text(p, '.dl tbody tr'), /34\.0평/); assert.match(await text(p, '.tys [aria-pressed=false]'), /^전용 .*평\s+공급 확인 전$/);
    const top = () => p.evaluate(() => { const b = document.querySelector('#over .body'), t = document.querySelector('.tys'); return [b.scrollTop, Math.round(t.getBoundingClientRect().top - b.getBoundingClientRect().top)]; });
    await p.evaluate(() => { document.querySelector('#over .body').scrollTop = 700; }); const [y, gapY] = await top(); assert.ok(y > 300 && Math.abs(gapY) <= 1, `${y} ${gapY}`);
    await p.locator('.tys [aria-pressed=false]').first().click(); assert.ok((await top())[0] > 200); assert.notEqual(await p.evaluate(() => S.ty), '84');
    await p.reload(); await ready(p); assert.deepEqual(await p.evaluate(() => [P.av, P.au]), ['s', 'p']); await p.evaluate(() => { SU.clear(); openDet(ranking().ok.map((r) => r.c.id).find((id) => TR.has(id)), 1); }); assert.match(await text(p, '#over'), /공급면적을 아직 찾지 못해/); return p;
  },
  async '매물을 적으면 같은 넓이의 최근 실거래와 견준다'(o) {
    const p = await o({ state: base({ fl: { price: 0, py: 0, hh: 0, yr: 0 } }) }); await ready(p); await pick3(p); await p.click('[data-act=ct][data-v="2"]'); await p.locator('text=적기').first().click();
    const won = await p.evaluate(() => typeOf(S.det, 84).slice(2).find((x) => !x[3])[1]); await p.fill('[data-in="i.p"]', String(won / 10000 * 1.1)); assert.match(await text(p, '#gap'), /넓이를 고르면/);
    await p.fill('[data-in="i.a"]', '24'); await p.selectOption('[data-in="i.m"]', '84'); assert.deepEqual(await p.evaluate(() => [info(S.det).a, document.querySelector('[data-in="i.a"]').value]), ['', '']); await p.fill('[data-in="i.a"]', '33.8'); await p.selectOption('[data-in="i.m"]', '84'); assert.equal(await p.evaluate(() => info(S.det).a), '33.8'); assert.match(await text(p, '#gap'), /10% ?\) 높아요/); assert.match(await text(p, '#gap'), /20\d\d\.\d\d\.\d\d 계약/);
    await p.click('[data-act=close][aria-label=닫기].icon'); assert.match(await text(p, 'table'), /\+10%/);
    await p.reload(); await ready(p); assert.equal(await p.evaluate(() => Object.values(P.info)[0].m), '84'); return p;
  },
  async '예전 모양의 실거래 자료와 3년 자료도 읽는다'(o) {
    const base3 = base(), p = await o({ state: base3, net: async (r) => { const u = r.request().url(), f = u.slice(u.indexOf('prices/') + 7); if (f.startsWith('d/')) { await r.abort(); return true; } if (f === 'p/index.json') return false; const j = JSON.parse(price(f)); for (const id in j) for (const t of j[id]) for (let i = 2; i < t.length; i++) t[i] = t[i].slice(0, 3); await r.fulfill({ json: j, headers: { 'access-control-allow-origin': '*' } }); return true; } });
    await ready(p); await pick3(p); assert.match(await text(p, 'table'), /84㎡대/); await p.click('[data-act=ct][data-v="1"]'); await p.waitForTimeout(200); assert.match(await text(p), /목록을 못 받았어요/);
    await p.evaluate(() => { TX.since = '20240101'.slice(0, 6); for (const c of cmpL()) DX.set(c.gu, Object.fromEntries(cmpL().map((x) => [x.id, { 84: [['261201', 100000, 5, 0, 84.9], ['250310', 90000, 5, 0, 84.9], ['240105', 120000, 3, 0, 84.9]] }]))); drawScreen(); });
    assert.match(await text(p), /3년/); await p.click('[data-act=rng][data-v="3"]'); assert.equal(await p.evaluate(() => document.querySelector('svg.chart polyline').getAttribute('points').split(' ').length), 3); assert.match(await text(p, 'table'), /최근 36달 최고\s+12억\s+2024\.01\.05/); return p;
  },
  async '누른 단추에 초점이 남고, 흐름 그래프는 키보드로도 고른다'(o) {
    const p = await o({ state: base() }); await ready(p); await p.evaluate(() => view('cond')); await p.focus('[data-act=want][data-v=pk]'); await p.keyboard.press('Enter');
    assert.equal(await p.evaluate(() => document.activeElement.dataset.v), 'pk');
    await p.evaluate(async () => { const r = ranking().ok.find((x) => (TR.get(x.c.id) || []).some((t) => t[1] > 12)); openDet(r.c.id, 1); });
    await p.waitForFunction(() => DX.get(AP.get(S.det).gu)); await p.evaluate(() => drawOver()); await p.focus('svg [data-act=mon]'); await p.keyboard.press('Enter'); assert.notEqual(await p.evaluate(() => S.mon), ''); return p;
  },
  async '흐름 그래프: 누른 채 밀면 달이 따라 바뀌고, 그 달의 모든 거래와 평균이 나온다'(o) {
    const p = await o({ state: base(), scale: 2 }); await ready(p); const cdp = await p.context().newCDPSession(p), shot = (n) => process.env.SHOT && p.screenshot({ path: `${process.env.SHOT}/${n}.png` });
    const at = (k) => p.evaluate((k) => { const b = document.querySelector('svg.chart').getBoundingClientRect(); return [b.left + b.width * k, b.top + b.height / 2]; }, k), touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ x, y }] });
    /* 화면에 나온 달의 건수와 평균을 원래 자료로 다시 센다 */
    const same = () => p.evaluate(() => { const e = document.querySelector('.ch'), d = CH[e.dataset.ch], m = S.mon; return d.ser.every((s, i) => { const l = s.l.filter((x) => x[0].slice(0, 4) === m), v = l.filter((x) => !x[3]), u = e.querySelectorAll('.ml ul')[i]; return u.children.length === l.length && l.every((x) => u.innerText.includes(eok(x[1]))) && (!v.length || e.querySelector('.rd').innerText.includes(eok(v.reduce((a, x) => a + x[1], 0) / v.length))); }); });
    const drag = async () => {
      const [x, y] = await at(.25), seen = []; await p.evaluate(() => { window.svg0 = document.querySelector('svg.chart'); window.top0 = svg0.getBoundingClientRect().top; }); await touch('touchStart', x, y); await p.waitForTimeout(200); seen.push(await p.evaluate(() => S.mon)); assert.ok(seen[0]); assert.ok(await same());
      for (let i = 1; i <= 8; i++) { await touch('touchMove', x + i * 28, y + i * 3); await p.waitForTimeout(20); seen.push(await p.evaluate(() => S.mon)); assert.ok(await same()); }
      assert.ok(await p.evaluate(() => moving() && svg0.isConnected && Math.abs(svg0.getBoundingClientRect().top - top0) < .5)); await touch('touchEnd'); await p.waitForTimeout(100); assert.ok(new Set(seen).size >= 4, seen.join()); assert.deepEqual(seen, seen.slice().sort()); assert.equal(await p.evaluate(() => S.mon), seen.at(-1));
    };
    await p.evaluate(() => openDet(ranking().ok.map((x) => [x.c.id, Math.max(0, ...(TR.get(x.c.id) || []).map((t) => t[1]))]).sort((a, b) => b[1] - a[1])[0][0], 1)); await p.waitForFunction(() => DX.get(AP.get(S.det).gu)); await p.evaluate(() => { S.rng = 3; drawOver(); $('#over .ch').scrollIntoView({ block: 'center' }); });
    /* 그래프 위에서 위아래로 밀면 화면이 움직이고 달은 고르지 않는다 */
    for (const rest of [0, 200]) { await p.evaluate(() => $('#over .ch').scrollIntoView({ block: 'center' })); const y0 = await p.evaluate(() => $('#over .body').scrollTop), [vx, vy] = await at(.5); await touch('touchStart', vx, vy); await p.waitForTimeout(rest); for (let i = 1; i <= 8; i++) { await touch('touchMove', vx, vy - i * 20); await p.waitForTimeout(8); } await touch('touchEnd'); await p.waitForTimeout(500);
    assert.ok(await p.evaluate(() => $('#over .body').scrollTop) > y0 + 90); assert.equal(await p.evaluate(() => S.mon), ''); assert.equal(await p.evaluate(() => $('#over .ml').innerText), ''); }
    await p.evaluate(() => $('#over .ch').scrollIntoView({ block: 'center' })); await shot('a0'); await drag(); await shot('a1');
    /* 짧게 다시 누르면 지워지고, 한 번 더 누르면 나온다 */
    const r = await p.evaluate(() => { const b = document.querySelector(`.ch rect[data-v="${S.mon}"]`).getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; }); await p.touchscreen.tap(...r); assert.equal(await p.evaluate(() => S.mon), ''); await p.waitForTimeout(100); await p.touchscreen.tap(...r); assert.ok(await same()); assert.ok(await p.evaluate(() => S.mon));
    await p.evaluate(() => { ACT.close(); S.rng = 1; }); await pick3(p); await p.click('[data-act=ct][data-v="1"]'); await p.waitForSelector('svg.chart'); await drag(); await shot('c1');
    if (process.env.SHOT) { await p.evaluate(() => { P.big = true; setBig(); }); await p.waitForTimeout(100); await drag(); await shot('c2'); }
    assert.ok(await p.evaluate(() => { const b = $('#screen .body'); return b.scrollWidth <= b.clientWidth; })); return p;
  },
  async '단추를 누른 채 기다려도 실거래가가 오면 목록이 바뀐다'(o) {
    let go, wait = new Promise((ok) => { go = ok; }); const p = await o({ state: base(), net: async () => { await wait; } });
    await p.waitForFunction(() => IX && !poolMiss().length); await tab(p, 'rank'); await p.click('[data-act=scope][data-v=all]'); assert.equal(await p.evaluate(() => document.activeElement.dataset.act), 'scope');
    go(); await ready(p); assert.match(await text(p), /실거래 \d/); return p;
  },
  async '예산 계산: 한도를 지키고 가격 조건에 넣는다'(o) {
    const p = await o({ state: base({ fl: { price: 0, py: 0, hh: 0, yr: 0 } }) }); await ready(p);
    const g = (x) => p.evaluate((v) => { const b = budget({ r: '4', y: '30', l: 40, m: '', ...v }); return b && [b.p, +b.loan.toFixed(1)]; }, x);
    /* 세금과 중개보수: 5억은 1.1% + 0.4%, 7억은 1.6667%(여수시 2026 세율표), 9억부터 3.3% */
    assert.deepEqual(await p.evaluate(() => [[5], [7], [9], [10], [15], [10, true], [1.9]].map((x) => { const c = buyCost(...x); return [c.tax, c.fee]; })), [[550, 200], [1283, 280], [2970, 450], [3300, 500], [4950, 1050], [3500, 500], [209, 80]]);
    assert.deepEqual(await g({ c: '4.06' }), [4, 0]);                              // 4억 집: 세금 440만 + 중개보수 160만
    assert.deepEqual(await g({ c: '3.075', m: '1000' }), [5, 2]);                  // 집값의 40%
    assert.deepEqual(await g({ c: '9.6', m: '1000' }), [15, 6]); assert.deepEqual(await g({ c: '10', m: '1000' }), [15, 5.6]);   // 15억을 넘으면 한도가 4억으로 준다
    assert.equal(await g({ c: '' }), null); assert.equal(await g({ c: '3', y: '0' }), null);
    await p.evaluate(() => ask(2)); await p.click('text=내 예산을 잘 모르겠어요'); await p.fill('[data-in=bud][data-k=c]', '6'); await p.fill('[data-in=bud][data-k=m]', '200'); await p.click('#budok');
    const d = await p.evaluate(() => { const c = [...AP.values()].find((x) => TR.has(x.id)); S.det = c.id; S.over = 'detail'; S.tab = 1; drawOver(); const e = $('#over').innerText; S.over = ''; drawOver(); return e; }); assert.match(d, /살 때 더 드는 돈\s+약 [\d.,]+[만억] 원/);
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
    await p.evaluate(() => $('#lay').hidden && ACT.lay()).then(() => p.click('#lay [data-act=only]')); const b = await n(); assert.equal(b[0], 0); assert.ok(b[1] >= a[1]); await p.evaluate(() => $('#lay').hidden && ACT.lay()).then(() => p.click('#lay [data-act=only]')); assert.deepEqual(await n(), a); return p;
  },
  async '한눈에 보기: 자료와 어긋나지 않는다'(o) {
    const p = await o({ state: base() }); await ready(p);
    const bad = await p.evaluate(() => [...AP.values()].filter((c) => { const h = glance(c), [g, w = ''] = h.split('살펴볼 점'); return /undefined|NaN|null/.test(h) || (g.includes('거의 평지') && c.sl > 3) || (w.includes('언덕') && c.sl <= 6) || (g.includes('역 가까움') && c.st > 700) || (w.includes('역까지') && c.st < 900); }).map((c) => c.n));
    assert.deepEqual(bad, []); await tab(p, 'rank'); await p.click('.card'); assert.match(await text(p, '.sheet'), /좋은 점/); return p;
  },
  async '이름이 같은 역을 구 이름으로 구분해 찾는다'(o) {
    const p = await o({ state: base() }); await ready(p); await p.click('[data-act=find]'); await p.fill('[data-in=q]', '양평역'); await p.waitForFunction(() => document.querySelectorAll('.list button').length > 1);
    const t = await text(p, '#over'); assert.match(t, /역 · 영등포구/); assert.match(t, /역 · 양평군/); return p;
  },
  async '넓이의 숫자와 단위가 두 줄로 나뉘지 않고, 화면 밖으로 넘치지도 않는다'(o) {
    const p = await o({ state: base({ big: true }) }); await ready(p); await p.setViewportSize({ width: 320, height: 720 }); const id = await p.evaluate(() => { const c = ranking().ok.filter(fits)[0].c; P.fav[c.id] = 1; return c.id; });
    const chk = async (q) => { await p.waitForTimeout(150); const r = await p.evaluate((x) => { const w = document.querySelector(x).getBoundingClientRect(), l = [...document.querySelectorAll(x + ' .nb')]; return [l.length, l.filter((e) => e.getClientRects().length > 1 || e.getBoundingClientRect().right > w.right + 1).map((e) => e.textContent)]; }, q); assert.ok(r[0] > 0, q); assert.deepEqual(r[1], []); };
    await chk('#screen'); await tab(p, 'rank'); await chk('#screen'); await tab(p, 'fav'); await chk('#screen'); await p.evaluate((x) => openDet(x, 1), id); await chk('#over'); return p;
  },
  async '지역 고르기에 동네 가격을 적고, 못 받으면 비운다'(o) {
    const j = { gu: { ...Object.fromEntries(Array.from({ length: 25 }, (_, i) => ['s' + String(i).padStart(2, '0'), { '': [0, 336000] }])), s11: { '': [91000, 124000], 상도1동: [0, 133300] } }, city: { 성남시: [100000, 150000] } }; let ok = true;
    const net = async (r) => { if (!r.request().url().endsWith('p/area.json')) return false; await (ok ? r.fulfill({ body: JSON.stringify(j), contentType: 'application/json', headers: { 'access-control-allow-origin': '*' } }) : r.abort()); return true; };
    const p = await o({ state: base({ big: true }), net }); await ready(p); await p.setViewportSize({ width: 360, height: 740 }); const c = await p.evaluate(() => IX.gu.findIndex((g) => g.c === 's11')); await p.evaluate(() => ask(1));
    const tile = `[data-act=gu][data-v="${c}"]`; await p.waitForSelector(tile + ' .ap'); assert.match(await text(p, tile), /12\.4억/); assert.equal(await p.evaluate(() => document.querySelectorAll('.tile .ap').length), 25);
    assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll('.tile,#over .body')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.innerText)), []);
    await p.click('[data-act=az][data-v="0"]'); assert.match(await text(p, tile), /9\.1억/); await p.click('[data-act=az][data-v="1"]'); await p.click(tile); assert.match(await text(p, '#over'), /상도1동 \d+\s*13\.3억/);
    await p.click('[data-act=sido][data-v="1"]'); assert.match(await text(p, '[data-act=city][data-v=성남시]'), /15억/);
    const g = await o({ state: base({ big: true }), key: 1, net }); await g.setViewportSize({ width: 360, height: 640 }); await ready(g); await tab(g, 'map'); await g.waitForTimeout(300); await g.evaluate(() => { ACT.pickon(); }); await g.waitForTimeout(600); await g.evaluate(() => { S.fg = -1; S.sido = 0; drawMap(); });   // 지도에서 고를 때
    await g.waitForSelector('#panel .ck .ap'); assert.match(await text(g, `#panel [data-act=spot][data-v="g${c}"]`), /12\.4억/); await g.evaluate((x) => { S.fg = x; drawMap(); }, c); assert.match(await text(g, '#panel'), /상도1동 \d+\s*13\.3억/);
    assert.deepEqual(await g.evaluate(() => [...document.querySelectorAll('#panel .ck')].filter((e) => !e.querySelector('.ap') && e.textContent !== `${areaOf(e.dataset.v).n} ${areaOf(e.dataset.v).k}`).map((e) => e.textContent)), []);
    assert.deepEqual(await g.evaluate(() => [...document.querySelectorAll('#panel .ph,#panel .ph button')].filter((e) => e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > innerWidth).map((e) => e.innerText)), []);
    assert.ok(await g.evaluate(() => $('#panel .plist .sub').offsetHeight > 10)); const long = await g.evaluate(() => IX.gu.map((_, i) => i).reduce((m, i) => (guName(i).length > guName(m).length ? i : m))); await g.evaluate((x) => { S.fg = x; drawMap(); }, long);
    assert.deepEqual(await g.evaluate(() => [...document.querySelectorAll('#panel .ph button')].filter((e) => e.getBoundingClientRect().right > innerWidth - 8).map((e) => e.innerText)), []); await g.evaluate((x) => { S.fg = x; drawMap(); }, c);
    await g.click('#panel [data-act=az][data-v="0"]'); assert.doesNotMatch(await text(g, '#panel'), /13\.3억/); assert.deepEqual(g.errors, []);
    ok = false; const q = await o({ state: base(), net }); await ready(q); await q.evaluate(() => ask(1)); await q.waitForTimeout(300); assert.equal(await q.evaluate(() => document.querySelectorAll('.ap,[data-act=az]').length), 0); assert.deepEqual(q.errors, []); return p;
  },
  async '실거래 탭에서 근처의 비슷한 집을 보고, 뒤로 가면 보던 단지로 돌아온다'(o) {
    const p = await o({ state: base({ big: true, areas: ['동작구|상도1동'] }) }); await ready(p); await p.setViewportSize({ width: 360, height: 740 });
    const id = await p.evaluate(() => [...AP.values()].filter((c) => TR.has(c.id) && inArea(c.area).length && vAlike(c, TR.get(c.id)[0]).split('nr"').length > 4)[0].id); await p.evaluate((x) => { openDet(x, 1); S.ty = TR.get(x)[0][0]; drawOver(); }, id); await p.waitForSelector('#over .nr'); await p.evaluate((x) => { window.__t = TR.get(x); }, id);
    const bad = await p.evaluate((x) => { const c = AP.get(x), t = TR.get(x)[0], w = rep(t).won; return [...document.querySelectorAll('.nr')].filter((e) => { const y = AP.get(e.dataset.v), q = typeOf(y.id, e.dataset.k); return y === c || dist(c, y) > 1500 || Math.abs(midM2(q) - midM2(t)) > 3 || Math.abs(rep(q).won - w) > w * .2 || e.scrollWidth > e.clientWidth + 1; }).map((e) => e.innerText); }, id); assert.deepEqual(bad, []);
    assert.equal(await p.evaluate((x) => { const c = AP.get(x), y = [...AP.values()].find((e) => e !== c && dist(c, e) < 1000 && TR.has(e.id)), was = TR.get(y.id), t = (a, w) => [a, 1, ['261201', w, 5, 0, a]]; TR.set(x, [t(84, 100000)]); TR.set(y.id, [t(84.1, 150000), t(85, 105000)]);
      const h = vAlike(c, TR.get(x)[0]).includes(`data-v="${y.id}" data-k="85"`); TR.set(y.id, was); return h; }, id), true); await p.evaluate((x) => { TR.set(x, window.__t); }, id);   // 가장 가까운 넓이가 비싸도 다른 넓이가 맞으면 나온다
    const at = await p.evaluate(() => { document.querySelector('.nr').scrollIntoView({ block: 'center' }); return $('#over .body').scrollTop; }), to = await p.evaluate(() => document.querySelector('.nr').dataset.v); await p.click('#over .nr');
    assert.deepEqual(await p.evaluate(() => [S.det, $('#over .body').scrollTop]), [to, 0]); assert.match(await text(p, '#over .hop'), /다시 보기/); await p.goBack(); await p.waitForFunction((x) => S.det === x, id); assert.ok(Math.abs(await p.evaluate(() => $('#over .body').scrollTop) - at) < 3); assert.equal(await p.evaluate(() => document.querySelectorAll('.hop').length), 0);
    await p.click('#over .nr'); await p.click('#over .hop'); assert.equal(await p.evaluate(() => S.det), id); await p.click('#over .nr'); await p.click('#over .icon[data-act=close]'); assert.equal(await p.evaluate(() => S.over), ''); assert.deepEqual(p.errors, []); return p;
  },
  async '폰을 가로로 돌려도 지도와 내용이 넉넉히 보인다'(o) {
    const p = await o({ state: base({ big: true, work: { n: '회사', lat: 37.5, lng: 127, own: 1 } }), key: 1 }); await ready(p); await p.setViewportSize({ width: 740, height: 360 });
    const h = (q) => p.evaluate((x) => { const r = document.querySelector(x).getBoundingClientRect(); return Math.min(innerHeight, r.bottom) - Math.max(0, r.top); }, q), out = () => p.evaluate(() => [...document.querySelectorAll('#nav button,#ctl button,.foot button,#panel button:not(.plist *,.sel *),.tabs button')].filter((e) => { const r = e.getBoundingClientRect(); return e.offsetParent && (r.bottom > innerHeight + 1 || r.right > innerWidth + 1 || r.top < -1); }).map((e) => e.innerText));
    for (const v of ['home', 'rank', 'fav', 'tools']) { await p.evaluate((x) => view(x), v); assert.ok(await h('#screen .body') > 220, v); assert.deepEqual(await out(), [], v); }
    await p.evaluate(() => view('map')); await p.waitForTimeout(600); assert.ok(await h('#map') > 350); assert.deepEqual(await out(), []); await p.evaluate(() => ACT.pickon()); await p.waitForTimeout(400); assert.deepEqual(await out(), []); assert.ok(await h('.plist') > 100); await p.evaluate(() => { S.fg = IX.gu.map((_, i) => i).reduce((m, i) => (guName(i).length > guName(m).length ? i : m)); drawMap(); });
    assert.ok(await p.evaluate(() => { const l = [...document.querySelectorAll('.ph>*')].map((e) => e.getBoundingClientRect()); return l.every((a, i) => l.every((b, j) => i >= j || a.right <= b.left + 1 || a.bottom <= b.top + 1)); })); assert.deepEqual(await out(), []);
    await p.evaluate(() => openDet(ranking().all[0].c.id, 1)); assert.ok(await h('#over .body') > 250); assert.deepEqual(await out(), []);
    for (const [w, x] of [[568, 320], [640, 360], [667, 375]]) { await p.setViewportSize({ width: w, height: x }); await p.waitForTimeout(150); if (w > 600) assert.deepEqual(await out(), [], w); assert.ok(await p.evaluate(() => { const e = $('.tabs'); return e.scrollWidth <= e.clientWidth + 1 && document.querySelector('.dh').scrollWidth <= document.querySelector('.dh').clientWidth + 1; }), `탭 ${w}`); }
    await p.click('#over .icon[data-act=close]'); await p.setViewportSize({ width: 360, height: 740 }); await p.waitForTimeout(300); assert.deepEqual(await out(), []); assert.deepEqual(p.errors, []); return p;
  },
  async '거래가 옆 단지와 함께 신고된 단지는 그렇다고 알린다'(o) {
    const p = await o({ state: base() }); await ready(p); const id = await p.evaluate(() => { const c = ranking().ok[0].c; TX.mix = [c.id]; openDet(c.id, 1); return c.id; }); assert.match(await text(p, '#over'), /옆 단지의 거래가 섞여/);
    await p.evaluate((x) => { delete TX.mix; openDet(x, 1); }, id); assert.doesNotMatch(await text(p, '#over'), /옆 단지의 거래가 섞여/); return p;
  },
  async '지도 아래 카드에서 실거래가와 넓이가 잘리지 않는다'(o) {
    const p = await o({ state: base(), key: 1 }); await ready(p); await p.setViewportSize({ width: 360, height: 740 }); await p.evaluate(() => view('map')); await p.waitForTimeout(400);
    const cut = () => p.evaluate(() => { const e = $('#panel'), bad = []; let n = 0; for (const c of [...AP.values()].filter((x) => priceT(x.id)).slice(0, 300)) { S.sel = c.id; e.innerHTML = panel(areaOf(c.area)); n++; const w = e.querySelector('.won1'); if (w.scrollWidth > w.clientWidth || w.textContent !== priceT(c.id)) bad.push(w.textContent); } S.sel = ''; return n ? bad : ['가격 없음']; });
    assert.deepEqual(await cut(), []); await p.evaluate(() => { P.big = true; save(); }); await p.reload(); await ready(p); await p.evaluate(() => view('map')); await p.waitForTimeout(400); assert.ok(await p.evaluate(() => !!document.querySelector('.bigtext'))); assert.deepEqual(await cut(), []); return p;
  },
  async '검색하다 닫고 지도를 열면 적던 이름이 남지 않는다'(o) {
    const p = await o(); await p.evaluate(() => openReg(true)); await p.fill('[data-in=q]', '포레온'); await p.waitForTimeout(400); await p.click('#nav [data-v=map]'); await p.waitForTimeout(400); assert.equal(await p.inputValue('[data-in=q]'), ''); return p;
  },
  async '실거래 탭: 대출 한도와 지역 규제에 맞춰 필요한 내 돈을 알려 준다'(o) {
    const p = await o({ state: base() }); await ready(p);
    assert.deepEqual(await p.evaluate(() => IX.gu.map((g, i) => [g, i]).filter(([g, i]) => g.sido !== '서울' && ltvOf(i) === 40).map(([g]) => g.n).sort()), ['과천시', '광명시', '구리시', '기흥구', '동안구', '동탄구', '분당구', '수정구', '수지구', '영통구', '의왕시', '장안구', '중원구', '팔달구', '하남시']);
    assert.ok(await p.evaluate(() => IX.gu.every((g, i) => g.sido !== '서울' || ltvOf(i) === 40)));
    /* 6억: 40% 는 2.4억, 세금 660만 + 중개보수 240만. 20억은 한도 4억, 30억은 2억 */
    const g = (...x) => p.evaluate((v) => { const n = needCash(...v); return [n.loan, n.cash]; }, x);
    assert.deepEqual(await g(6, false, 40), [24000, 36900]); assert.deepEqual(await g(6, false, 70), [42000, 18900]); assert.equal((await g(20, false, 40))[0], 40000); assert.equal((await g(30, false, 70))[0], 20000);
    assert.equal(await p.evaluate(() => { P.ir = 0; const n = needCash(6, false, 40).pay; P.ir = 4.5; return n; }), 67); assert.equal(await p.evaluate(() => needCash(6, false, 40).pay), 1216 / 10 + .4 | 0);
    /* 예산 계산과 같은 규칙이어야 한다: 그 돈으로 살 수 있다고 나와야 함 */
    assert.deepEqual(await p.evaluate(() => [3, 6, 9, 14, 20, 28].filter((x) => { const n = needCash(x, false, 40), b = budget({ ...S.bud, l: 40, c: String(n.cash / 10000), m: '99999' }); return !b || b.p < x - 1e-9; })), []);
    await p.evaluate(() => openDet(ranking().ok[0].c.id, 1)); assert.match(await text(p, '#over'), /필요한 내 돈\s+약 [\d.,]+[만억] 원부터\s+대출 최대 [\d.,]+[만억] 원\s+매달 약 [\d,]+만 원씩 30년/); return p;
  },
  async '대출 이자: 비교와 실거래 탭에서 바로 바꾸고, 어디서나 같은 값을 기억한다'(o) {
    const p = await o({ state: base() }); await ready(p); await pick3(p); await p.evaluate(() => view('cmp')); const box = p.locator('#screen [data-in=ir]'), pays = (q) => p.evaluate((x) => [...document.querySelectorAll(x + ' [data-loan]')].map((e) => [+e.dataset.loan, +e.textContent.replace(/,/g, '')]), q);
    const want = (l, r) => l.map(([w]) => [w, Math.round(w * (r / 1200) / (1 - (1 + r / 1200) ** -360))]);
    let l = await pays('#screen'); assert.ok(l.length > 1); assert.equal(await box.inputValue(), '4.5'); assert.deepEqual(l, want(l, 4.5));
    await box.fill(''); assert.deepEqual(await pays('#screen'), l); await box.pressSequentially('3.8'); assert.equal(await p.evaluate(() => document.activeElement.dataset.in), 'ir'); assert.deepEqual(await pays('#screen'), want(l, 3.8));
    await box.fill('38'); assert.deepEqual(await pays('#screen'), want(l, 3.8)); await box.press('Enter'); assert.equal(await box.inputValue(), '3.8');      // 점을 빠뜨린 값은 쓰지 않는다
    await p.reload(); await ready(p); await p.evaluate(() => openDet(favs()[0], 1)); const d = p.locator('#over [data-in=ir]'); assert.equal(await d.inputValue(), '3.8'); await d.fill('5'); l = await pays('#over'); assert.equal(l.length, 1); assert.deepEqual(l, want(l, 5));
    await p.evaluate(() => ACT.bud()); const b = p.locator('[data-in=bud][data-k=r]'); assert.equal(await b.inputValue(), '5'); await b.fill('4.1'); await b.fill(''); await b.blur(); assert.equal(await b.inputValue(), '4.1'); assert.equal(await p.evaluate(() => P.ir), 4.1);
    assert.deepEqual(await p.evaluate(() => [0, 21, '3', null].map((v) => { adopt({ ir: v }); return P.ir; })), [0, 4.5, 4.5, 4.5]); return p;
  },
  async '내 자금: 내 돈과 대출 방식을 바꾸면 비교와 실거래 탭이 같은 규칙으로 계산한다'(o) {
    const p = await o({ state: base() }); await ready(p);
    /* 6억(40%): 세금 660만 + 중개보수 240만을 더해 6.09억, 대출 한도 2.4억 */
    const g = (q, x = [6, false, 40]) => p.evaluate(([v, y]) => { adopt({ ir: 4.5, ...v }); const n = fund(...y); return [n.loan, n.cash, n.gap, n.cut]; }, [q, x]);
    assert.deepEqual(await g({}), [24000, 36900, null, false]); assert.deepEqual(await g({ my: 3 }), [24000, 36900, -6900, false]); assert.deepEqual(await g({ my: 5 }), [24000, 36900, 13100, false]);
    assert.deepEqual(await g({ my: 5, lm: 'fit' }), [10900, 50000, 0, false]); assert.deepEqual(await g({ my: 3, lm: 'fit' }), [24000, 36900, -6900, true]); assert.deepEqual(await g({ my: 7, lm: 'fit' }), [0, 60900, 9100, false]); assert.deepEqual(await g({ lm: 'fit' }), [24000, 36900, null, false]);
    assert.deepEqual(await g({ my: 5, lm: 'own', la: 1 }), [10000, 50900, -900, false]); assert.deepEqual(await g({ lm: 'own', la: 0 }), [0, 60900, null, false]); assert.deepEqual(await g({ lm: 'own', la: 3 }), [24000, 36900, null, true]);
    const pay = await p.evaluate(() => [50, 100, 9000].map((mp) => { adopt({ lm: 'pay', mp }); const n = fund(6, false, 40); return n.loan * payF() <= mp && (n.loan === n.top || (n.loan + 100) * payF() > mp); })); assert.deepEqual(pay, [true, true, true]);
    assert.deepEqual(await p.evaluate(() => { adopt({ ir: 0, ly: 20 }); const n = fund(6, false, 40); return [n.pay, n.int]; }), [100, 0]);
    assert.deepEqual(await p.evaluate(() => { adopt({ my: '3', la: -1, mp: 1e9, ly: 0, lm: 'toString' }); return [P.my, P.la, P.mp, P.ly, P.lm]; }), [null, null, null, 30, 'max']);
    await p.evaluate((s) => { adopt(s); save(); }, base()); await pick3(p); await p.evaluate(() => view('cmp')); await p.click('text=내 돈 적고 대출 바꿔 보기'); assert.match(await text(p), /취득세 등/); assert.match(await text(p), /내 돈을 적으면 나와요/);
    const my = p.locator('#screen [data-in=my]'); await my.pressSequentially('7.5'); assert.equal(await p.evaluate(() => document.activeElement.dataset.in), 'my'); assert.match(await text(p), /(부족|남음)/); await my.fill('5000'); await my.press('Enter'); assert.equal(await my.inputValue(), '7.5');
    await p.click('[data-act=lm][data-v=own]'); assert.match(await text(p), /대출금을 적으면/); await p.fill('#screen [data-in=la]', '1'); assert.doesNotMatch(await text(p), /대출금을 적으면/); await p.fill('#screen [data-in=ly]', '20');
    const want = await p.evaluate(() => [...document.querySelectorAll('#screen [data-loan]')].map((e) => [+e.dataset.loan, +e.textContent])); assert.ok(want.length > 1); for (const w of want) assert.deepEqual(w, [10000, 63]);
    await p.click('[data-act=ct][data-v="0"]'); assert.match(await text(p), /대출 1억\n매달 63만\n[\d.,]+[억만] (부족|남음)/); await p.fill('#screen [data-in=ir]', '0'); assert.match(await text(p), /대출 1억\n매달 42만/);
    await p.reload(); await ready(p); await p.evaluate(() => openDet(favs()[0], 1)); assert.equal(await p.locator('#over [data-in=my]').inputValue(), '7.5'); assert.match(await text(p, '#over'), /내 돈과 견주면\s+[\d.,]+[억만] (부족|남음)/); await p.click('#over [data-act=lm][data-v=fit]'); assert.match(await text(p, '#over'), /대출 [\d.,]+[억만] 원 \((한도|한도라서)/);
    await p.fill('#over [data-in=my]', ''); assert.match(await text(p, '#over'), /내 돈을 적으면 바로 계산해요/); assert.doesNotMatch(await text(p, '#over'), /내 돈과 견주면/);
    await p.fill('#over [data-in=my]', '4'); await p.evaluate(() => ACT.bud()); assert.equal(await p.inputValue('[data-in=bud][data-k=c]'), '4'); await p.fill('[data-in=bud][data-k=c]', '6'); assert.equal(await p.evaluate(() => P.my), 6);
    const y = p.locator('[data-in=bud][data-k=y]'); await y.fill('60'); await y.blur(); assert.deepEqual([await y.inputValue(), await p.evaluate(() => S.bud.y)], ['20', '20']); return p;      // 벗어난 값은 예산 계산에서도 되돌린다
  },
  async '자금 칸에 벗어난 값을 한 자씩 적어도 적기 전 값으로 되돌린다'(o) {
    const p = await o({ state: { ...base(), my: 5, ly: 30 } }); await ready(p); await pick3(p); await p.evaluate(() => openDet(favs()[0], 1));
    for (const [k, t, v] of [['ly', '60', '30'], ['my', '5000', '5'], ['ir', '45', '4.5']]) for (const wipe of [false, true]) {
      const i = p.locator(`#over [data-in=${k}]`); await i.click(); if (wipe) await i.fill(''); else { await i.press('End'); for (const _ of v) await i.press('Backspace'); }
      await i.pressSequentially(t); await i.blur(); assert.deepEqual([await i.inputValue(), String(await p.evaluate((x) => P[x], k))], [v, v], k);
    }
    const y = p.locator('#over [data-in=ly]'); await y.click(); await y.press('End'); await y.press('Backspace'); await y.press('Backspace'); await y.blur(); assert.equal(await y.inputValue(), '30'); return p;      // 지우다 만 3년으로 남지 않는다
  },
  async '소득을 적으면 은행처럼 DSR 로 대출 한도를 줄이고, 내 예산에도 쓴다'(o) {
    const p = await o({ state: base() }); await ready(p);
    const d = (q) => p.evaluate((v) => { adopt({ ir: 4.5, ly: 30, ...v }); return dsrCap(); }, q), ann = (loan, r, y) => loan * r / 1200 / (1 - (1 + r / 1200) ** (-12 * y)) * 12;
    assert.equal(await d({}), Infinity);      // 안 적으면 막지 않는다
    for (const [q, r, y] of [[{ inc: 6000 }, 7.5, 30], [{ inc: 6000, rk: 'h' }, 6.9, 30], [{ inc: 6000, rk: 'c' }, 5.7, 30], [{ inc: 6000, ly: 40 }, 7.5, 30], [{ inc: 9000, ly: 10, rk: 'c' }, 5.1, 10], [{ inc: 9000, ly: 7, rk: 'c' }, 4.5, 7], [{ inc: 6000, dbt: 600 }, 7.5, 30]]) {
      const v = await d(q), lim = q.inc * .4 - (q.dbt || 0); assert.ok(ann(v, r, y) <= lim + .01 && ann(v + 100, r, y) > lim, JSON.stringify([q, v, ann(v, r, y), lim]));
    }
    assert.equal(await d({ inc: 1000 }), 10000); assert.equal(await d({ inc: 1000, dbt: 400 }), 0);      // 빚이 모두 1억 이하면 DSR 을 따지지 않는다
    assert.deepEqual(await p.evaluate(() => { adopt({ inc: '6000', dbt: -1, rk: 'toString' }); return [P.inc, P.dbt, P.rk]; }), [null, null, 'v']);
    await p.evaluate((s) => { adopt(s); save(); }, base()); await pick3(p); await p.evaluate(() => openDet(favs()[0], 1)); await p.click('#over [data-act=fi]'); await p.locator('#over [data-in=inc]').pressSequentially('3000'); assert.equal(await p.evaluate(() => document.activeElement.dataset.in), 'inc');
    assert.match(await text(p, '#over'), /소득으로는 대출 [\d.,]+[억만] 원까지예요/); const loan = () => p.evaluate(() => +document.querySelector('#over [data-loan]').dataset.loan), a = await loan(); assert.equal(a, await p.evaluate(() => dsrCap())); await p.click('#over [data-act=rk][data-v=c]'); assert.ok(await loan() > a);
    await p.evaluate(() => ACT.bud()); assert.equal(await p.inputValue('[data-k=i]'), '3000'); await p.fill('[data-k=c]', '9'); await p.fill('[data-k=m]', '900'); assert.match(await text(p, '#budo'), /소득으로 본 대출 한도에 맞춘/); const b = await p.evaluate(() => budget(budIn()).p); await p.fill('[data-k=i]', ''); assert.ok(await p.evaluate(() => budget(budIn()).p) > b); return p;
  },
  async '생애최초로 표시하면 규제지역도 70%까지 빌리는 것으로 계산한다'(o) {
    const p = await o({ state: base() }); await ready(p);
    const loan = () => p.evaluate(() => { const c = AP.get(S.det), t = deal(c).t, w = rep(t).won / 10000; return [ltvOf(c.gu), document.querySelector('#over').textContent.replace(/\s+/g, ' ').includes('생애최초라 집값의 70%'), needCash(6, false, ltvOf(c.gu)).loan, needCash(20, false, ltvOf(c.gu)).loan]; });
    await p.evaluate(() => openDet(pool().find((c) => deal(c)).id, 1)); assert.deepEqual(await loan(), [40, false, 24000, 40000]);
    await p.click('[data-act=fst]'); assert.deepEqual(await loan(), [70, true, 42000, 40000]);      // 집값별 한도는 그대로
    await p.reload(); await ready(p); await p.evaluate(() => { ACT.bud(); }); await p.fill('[data-k=c]', '2'); await p.fill('[data-k=m]', '900');
    assert.match(await text(p, '#over'), /40세 미만은 300만 원까지/);
    const b1 = await p.evaluate(() => budget(budIn()).p); assert.equal(await p.locator('[data-act=ltv]').count(), 0); await p.click('[data-act=fst]'); assert.equal(await p.locator('[data-act=ltv][data-v="40"][aria-pressed=true]').count(), 1); assert.equal(await p.inputValue('[data-k=c]'), '2'); assert.ok(b1 > await p.evaluate(() => budget(budIn()).p) + 2);
    await p.evaluate(() => { S.over = ''; drawOver(); }); await pick3(p); await p.evaluate(() => view('cmp')); await p.waitForSelector('[data-act=fst]'); const was = await text(p, '.cmp'); await p.click('[data-act=fst]'); assert.equal(await p.evaluate(() => P.fst), true); assert.notEqual(was, await text(p, '.cmp')); return p;
  },
  async '백업을 복원하면 전 기록으로 되돌릴 수 있다'(o) {
    const p = await o({ state: base() }); await ready(p); const ids = await p.evaluate(() => { const l = ranking().ok.slice(0, 3).map((r) => r.c.id); P.fav = { [l[0]]: 1 }; P.info = { [l[0]]: { memo: '남향' } }; P.work = null; save(); view('fav'); view('tools'); return l; });
    const put = (d) => p.setInputFiles('#restore', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ app: 'apt', v: 2, data: d })) });
    const was = await p.evaluate(() => JSON.stringify(P)); await put({ fav: { [ids[1]]: 1, [ids[2]]: 2 }, info: {}, work: { n: '회사', lat: 37.5, lng: 127, own: 1 }, big: true }); await p.waitForFunction(() => favs().length === 2);
    await p.click('#toast [data-act=undo]'); assert.equal(await p.evaluate(() => JSON.stringify(P)), was); assert.equal(await p.evaluate(() => localStorage.getItem('apt.v2')), was); assert.ok(!(await p.evaluate(() => document.querySelector('.bigtext'))));
    await p.evaluate(() => { P.fav = {}; P.info = {}; save(); }); await put({ fav: { [ids[1]]: 1 } }); await p.waitForFunction(() => favs().length === 1); assert.equal(await p.locator('#toast [data-act=undo]').count(), 0); return p;
  },
  async '계산기에 적은 값은 화면을 다시 그려도 남는다'(o) {
    const p = await o({ state: base() }); await ready(p); await p.evaluate(() => view('tools')); for (const [i, v] of [['ln', '4'], ['lr', '4.2'], ['ly', '30'], ['py', '25']]) await p.fill('#' + i, v);
    const all = () => p.evaluate(() => [...['ln', 'lr', 'ly', 'py', 'm2'].map((i) => $('#' + i).value), $('#lo').innerText].join('|')), was = await all(); assert.match(was, /^4\|4\.2\|30\|25\|82\.6\|.*원리금균등/s); await p.evaluate(() => { document.activeElement.blur(); draw(); }); assert.equal(await all(), was); return p;
  },
  async '질문을 넘기면 다음 질문은 맨 위부터 보인다'(o) {
    const p = await o({ state: base({ big: true }) }); await ready(p); await p.setViewportSize({ width: 360, height: 640 }); const top = () => p.evaluate(() => $('#screen .body').scrollTop), down = () => p.evaluate(() => { const b = $('#screen .body'); b.scrollTop = 9999; return b.scrollTop; });
    await p.evaluate(() => ask(1)); assert.ok(await p.evaluate(() => document.querySelector('.head.ask h1').offsetHeight < 40)); await p.evaluate(() => ask(2)); assert.ok(await down() > 0); await p.evaluate(() => askNext()); assert.equal(await top(), 0); assert.ok(await down() > 0); await p.evaluate(() => askBack()); assert.equal(await top(), 0); return p;
  },
  async '작은 폰과 큰 글씨에서도 지도 단추가 위쪽 상자를 가리지 않는다'(o) {
    const p = await o({ state: base({ big: true, seenKey: false }), key: 1 }); await ready(p); await p.evaluate(() => goArea(picks()[1])); await p.waitForTimeout(400);
    for (const [w, h] of [[360, 640], [320, 568], [390, 844]]) { await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(400);
      const [a, b] = await p.evaluate(() => [$('#ctl').getBoundingClientRect().top, $('#topbar').getBoundingClientRect().bottom]); if (w > 320) assert.ok(a >= b, `${w}x${h}: ${a} < ${b}`);
      assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll('#topbar button')].filter((e) => { const r = e.getBoundingClientRect(); return !e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }).map((e) => e.dataset.act)), []); }
    return p;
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
  async '지도에 이름이 없던 단지도 나온다 (남성역 두산위브트레지움)'(o) {
    const p = await o({ state: base({ lv: {}, fl: { price: 0, py: 0, hh: 0, yr: 0 }, areas: ['동작구|사당3동'] }), key: 1 }); await ready(p);
    const c = await p.evaluate(() => { const r = pool().find((x) => /두산위브\s?트레지움/.test(x.n)); return r && { hh: r.hh, yr: r.yr, la: r.la ?? r.lat, ln: r.ln ?? r.lng }; });
    assert.ok(c, '사당3동에 없음'); assert.equal(c.hh, 451); assert.equal(c.yr, 2011); return p;
  },
  async '나뉘어 등록된 단지와 임대 동의 세대수를 모두 더한다 (이촌코오롱 834, 센트라스 2,529)'(o) {
    const p = await o({ state: base() }); await ready(p); const tsv = (f) => require('fs').readFileSync(`${__dirname}/../tools/${f}.tsv`, 'utf8').split('\n').filter((l) => l && l[0] !== '#').map((l) => l.split('\t')), want = Object.fromEntries([...tsv('households'), ...tsv('kapt')].map((l) => [l[0], +l[1]]));
    assert.equal(want.w412420708, 834); assert.equal(want.w204029926, 2529);
    const bad = await p.evaluate(async (w) => { const m = new Map(); await Promise.all(IX.gu.map(async (g) => { for (const r of (await (await fetch(`data/${g.c}.json`)).json()).rows) m.set(r[0], r[6]); })); return Object.keys(w).filter((i) => m.get(i) !== w[i]); }, want);
    assert.deepEqual(bad, []); return p;
  },
  async '검색: 띄어 적은 말, 동 이름, 다르게 적은 상표, 줄임말로도 찾는다'(o) {
    const p = await o({ state: base() }); await ready(p); await p.evaluate(() => openReg(true)); await p.waitForFunction(() => SR);
    const f = (q) => p.evaluate((x) => search(x).filter((y) => y.id).map((y) => y.t.replace(/아파트|\s/g, '')), q), has = async (q, n) => { const l = await f(q); assert.ok(l.slice(0, 25).some((x) => x.startsWith(n)), `${q}: ${l.slice(0, 5)}`); };
    await has('대치 래미안', '래미안대치팰리스'); await has('강남 자이', '개포자이'); await has('목동 신시가지 7단지', '목동7단지'); await has('노원 주공 5단지', '상계주공5단지'); await has('마래푸', '마포래미안푸르지오'); await has('i-park', '아이파크'); await has('목동신시가지8', '목동신시가지8단지');
    assert.deepEqual(await f('이편한세상 옥수'), await f('e편한세상 옥수')); assert.deepEqual(await f('에스케이뷰'), await f('SK뷰')); assert.ok((await f('대치 래미안')).every((x) => x.includes('래미안'))); assert.equal((await f('대치 없는이름')).length, 0);
    await p.fill('[data-in=q]', '자이'); await p.waitForFunction(() => document.querySelector('#over').textContent.includes('단지가 더 있어요')); await p.fill('[data-in=q]', '대치 자이'); await p.waitForFunction(() => !document.querySelector('#over').textContent.includes('단지가 더 있어요')); return p;
  },
  async '검색: 구나 시 이름을 적으면 그곳의 동 목록을 연다'(o) {
    const p = await o({ state: base() }); await ready(p); await p.evaluate(() => openReg(true)); await p.waitForFunction(() => SR);
    const f = (q) => p.evaluate((x) => searchGu(x).map((y) => y.t), q);
    assert.deepEqual(await f('강남구'), ['강남구']); assert.deepEqual(await f('서울 강남'), ['강남구']); assert.deepEqual(await f('수원 영통구'), ['수원시 영통구']); assert.deepEqual(await f('수원시영통구'), ['수원시 영통구']); assert.equal((await f('성남시')).length, 3); assert.equal((await f('일산')).length, 2);
    for (const q of ['서울', '경기도', '강', '강남역', '강남 자이', '서울 자이']) assert.deepEqual(await f(q), [], q);
    await p.fill('[data-in=q]', '분당구'); await p.click('.list button:has-text("성남시 분당구")'); await p.waitForFunction(() => S.gu >= 0 && !S.q && document.querySelector('#over h2').textContent === '성남시 분당구'); assert.equal(await p.inputValue('[data-in=q]'), '');
    await p.click('#over [aria-label="다시 고르기"]'); assert.ok(await p.isVisible('#over .tile:has-text("분당구")')); return p;
  },
  async '이름이 바뀐 단지는 실거래에 신고된 이름으로도 찾고, 단지 화면에 알려 준다'(o) {
    const p = await o({ state: base() }); await ready(p); await p.evaluate(() => openReg(true)); await p.waitForFunction(() => SR);
    const f = (q) => p.evaluate((x) => search(x).filter((y) => y.id), q), one = async (q, id) => { const x = (await f(q)).find((y) => y.id === id); assert.ok(x, q); return x.s; };
    assert.match(await one('황골마을주공1단지'.slice(0, 7), 'w170451217'), /황골마을주공1/); assert.match(await one('북수원리버파크', 'w300165559'), /북수원리버파크/); assert.match(await one('상동 다정한마을 쌍용', 'w265353330'), /다정한마을/); assert.doesNotMatch(await one('영통포레파크원', 'w170451217'), /황골/);
    assert.equal((await f('북한산푸르지오')).length, 1); assert.equal((await f('힐스테이트녹번')).some((x) => x.id === 'w901478013'), true);
    await p.evaluate(async () => { const x = search('북수원리버파크')[0]; await loadGu(x.gu); openDet(x.id, 3); }); assert.match(await text(p, '#over'), /다른 이름\s+북수원리버파크/);
    /* 처음에 못 받으면 이름으로만 찾다가, 다음에 받으면 바로 쓴다 */
    const q = await o({ state: base() }); await q.route('**/data/alias.json*', (r) => r.abort()); await q.reload(); await ready(q); await q.evaluate(() => loadSearch()); const n = () => q.evaluate(() => [search('북수원리버파크').length, search('대월마을').length > 0].join()); assert.equal(await n(), '0,true');
    await q.unroute('**/data/alias.json*'); await q.evaluate(async () => { await loadSearch(); await alP; }); assert.equal(await n(), '1,true'); return p;
  },
  async '최근 본 단지가 찾기와 저장 화면에 나오고, 누르면 다시 열린다'(o) {
    const p = await o({ state: { ...base(), vs: [['없는단지', '사라진 단지', 's00'], ['x', '<b>', 's00'], ['y', 3, 's00'], 'z'] } }); await ready(p);
    const id = await p.evaluate(() => { const l = pool().slice(0, 12); for (const c of l) openDet(c.id); openDet(l[5].id); closeOver(); openReg(true); return l[5].id; });
    const ids = () => p.$$eval('[data-act=seen]', (l) => l.map((x) => x.dataset.v)); assert.equal((await ids()).length, 4); assert.equal((await ids())[0], id); assert.equal(await p.evaluate(() => new Set(P.vs.map((v) => v[0])).size), 10);
    await p.reload(); await ready(p); await p.evaluate(() => { P.fav = { [P.vs[1][0]]: 1 }; view('fav'); }); assert.equal((await ids()).length, 9);      // 저장한 단지는 두 번 보여 주지 않는다
    await p.click(`[data-act=seen][data-v="${id}"]`); await p.waitForFunction((x) => S.over === 'detail' && S.det === x, id);
    await p.evaluate(() => { closeOver(); P.vs.unshift(['없는단지', '사라진 단지', 's00']); drawScreen(); }); await p.click('[data-v="없는단지"]'); await p.waitForFunction(() => !document.querySelector('[data-v="없는단지"]')); assert.equal(await p.evaluate(() => S.over), '');
    await p.click('[data-act=unseen]'); assert.equal((await ids()).length, 0); return p;
  },
  async '우리 지역 최근 거래: 한 달치를 새 거래부터 보여 주고, 눌렀다 닫으면 보던 자리로 온다'(o) {
    const p = await o({ state: { ...base(), fl: { price: [5, 15], py: 0, hh: 0, yr: 0 } } }); await ready(p); await p.click('[data-act=view][data-v=news]'); await p.waitForSelector('.nr');
    /* 화면과 따로, 받은 자료에서 바로 세어 견준다 */
    const w = await p.evaluate(() => { const l = newsL(), all = []; for (const c of pool()) if (!nsOf(c)) for (const t of TR.get(c.id) || []) for (const x of t.slice(2)) if (dayN(TX.last) - dayN(x[0]) < 30) all.push(x[0]);
      return { n: l.length, all: all.length, sorted: l.every((o, i) => !i || l[i - 1].x[0] >= o.x[0]), prev: l.every((o) => !o.p || (!o.p[3] && o.p[0] <= o.x[0] && o.p !== o.x)), fit: newsL(true).every((o) => fits(evalC(o.c))), few: newsL(true).length, out: l.some((o) => !fits(evalC(o.c))) }; });
    assert.ok(w.n > 0 && w.n === w.all && w.sorted && w.prev && w.fit, JSON.stringify(w)); assert.ok(w.few <= w.n && (!w.out || w.few < w.n));
    assert.equal(await p.$$eval('.nr', (l) => l.length), Math.min(30, w.n)); await p.evaluate(() => { newsL().length > 30 && ACT.nmore(); document.querySelector('#screen .body').scrollTop = 200; });
    const y = () => p.evaluate(() => document.querySelector('#screen .body').scrollTop), was = await y(), b = await p.evaluate(() => { const e = document.querySelectorAll('.nr')[3]; e.click(); return [e.dataset.v, e.dataset.k]; });
    assert.deepEqual(await p.evaluate(() => [S.det, String(S.ty)]), b); await p.goBack(); await p.waitForFunction(() => !S.over && S.view === 'news'); assert.equal(await y(), was);
    await p.evaluate((id) => ACT.show(id), b[0]); await p.goBack(); await p.waitForFunction(() => S.view === 'news'); assert.ok(Math.abs(await y() - was) < 3);
    await p.click('[data-act=nf][data-v="1"]'); assert.equal(await p.$$eval('.nr', (l) => l.length), Math.min(30, w.few));
    /* 새 버전으로 다시 열어도 고른 것과 펼친 만큼이 그대로다 */
    await p.evaluate(() => { S.nn = 60; renew(); }); await p.waitForNavigation(); await p.waitForFunction(() => S.view === 'news' && S.nf && S.nn === 60 && counted()); await p.goBack(); await p.waitForFunction(() => S.view === 'home');
    /* 실거래가 목록을 못 받으면 알리고, 다시 받으면 나온다 */
    let off = true; const q = await o({ state: base(), net: async (r) => { if (!off || !/p\/index\.json/.test(r.request().url())) return false; await r.abort(); return true; } }); await q.waitForFunction(() => counted()); await q.evaluate(() => view('news')); await q.waitForFunction(() => /실거래가를 못 받았어요/.test(document.querySelector('#screen').innerText)); off = false; await q.click('[data-act=retr]'); await q.waitForSelector('.nr'); return p;
  },
  async '저장한 단지의 새 거래: 늦게 신고된 앞선 계약도 알리고, 열어 보면 사라진다'(o) {
    const p = await o({ state: base() }); await ready(p);
    const r = await p.evaluate(() => {
      const c = pool().find((x) => (TR.get(x.id) || []).some((t) => t.length === 7)), id = c.id, keep = JSON.stringify(TR.get(id)), t = () => TR.get(id).find((x) => x.length === 7), set = (f) => { TR.set(id, JSON.parse(keep)); f && f(t()); return fresh(id); }, out = {};
      const ago = (d, n) => { const x = new Date(dayN(d) * 864e5 - n * 864e5).toISOString(); return x.slice(2, 4) + x.slice(5, 7) + x.slice(8, 10); }, top = TR.get(id).flatMap((x) => x.slice(2)).map((x) => x[0]).sort().pop();
      P.fav[id] = 1; seenDeal(id); out.same = set(); const was = P.sd[id];
      out.late = set((x) => { x[2] = [top, 99999, 3, 0, x[2][4]]; x.splice(3, 0, [ago(top, 1), 88888, 4, 0, x[2][4]]); });
      out.old = set((x) => x.push([ago(x[6][0], 1), 77777, 2, 0, x[2][4]]));                     // 취소된 자리에 들어온 더 옛 거래
      out.next = set((x) => x.splice(2, 0, [ago(top, -2), 120000, 9, 0, x[2][4]]));
      P.sd[id] = ago(top, 1); set(); out.str = fresh(id); P.sd[id] = top; out.up = fresh(id) + Array.isArray(P.sd[id]);  // 예전 저장값
      P.sd[id] = []; out.none = fresh(id); P.sd[id] = was; set((x) => x.splice(2, 0, [ago(top, -2), 120000, 9, 0, x[2][4]])); view('fav'); out.row = document.querySelector('#screen').innerText.match(/새 거래 전용 [\d.]+㎡ 12억/) !== null; openDet(id, 1); closeOver(); out.seen = fresh(id); save(); return { ...out, id };
    });
    assert.equal(r.same, ''); assert.match(r.late, /^새 거래 2건, 최근 /); assert.equal(r.old, ''); assert.match(r.next, /^새 거래 전용 [\d.]+㎡ 12억/); assert.match(r.str, /^새 거래/); assert.equal(r.up, 'true'); assert.match(r.none, /^새 거래/); assert.ok(r.row); assert.equal(r.seen, '');
    await p.reload(); await ready(p); assert.ok(await p.evaluate((id) => Array.isArray(P.sd[id]) && P.sd[id].length > 4, r.id)); return p;
  },
  async '보낸 링크를 누르면 같은 단지가 열리고, 닫으면 홈이다'(o) {
    const p = await o({ state: base() }); await ready(p); const sent = (q, id) => q.evaluate(async (x) => { let got; Object.defineProperty(navigator, 'share', { value: async (v) => { got = v; }, configurable: true }); await ACT.share(x); return got.url; }, id);
    const id = await p.evaluate(() => pool()[3].id), u = await sent(p, id); assert.match(u, /^http:\/\/localhost:\d+\/#a=[a-z]\d+\.w?\d+/);
    /* 처음 쓰는 사람의 폰 */
    const q = await o(); await q.goto('about:blank'); await q.goto(u); await q.waitForFunction((x) => S.over === 'detail' && S.det === x && TR.size, id); assert.equal(await q.evaluate(() => location.hash), ''); await q.goBack(); await q.waitForFunction(() => !S.over && S.view === 'home');
    await q.reload(); await q.waitForFunction(() => IX); await q.waitForTimeout(500); assert.equal(await q.evaluate(() => S.over), '');
    /* 이미 열려 있는 앱에서 링크를 눌러도 열린다 */
    await q.evaluate((h) => { location.hash = h; }, new URL(u).hash); await q.waitForFunction((x) => S.over === 'detail' && S.det === x, id); await q.goBack(); await q.waitForFunction(() => !S.over);
    /* 받는 사이 다른 화면으로 가거나 다른 링크를 누르면 먼저 누른 링크는 열지 않는다 */
    await q.evaluate(async ([g, i]) => { const real = loadGu; let go; loadGu = () => new Promise((ok) => { go = ok; }); linked = [g, i]; const a = openLink(); view('tools'); go(); await a; linked = [g, i]; const b = openLink(), one = go; linked = [g, 'zz']; const c = openLink(); one(); await b; go(); await c; loadGu = real; }, new URL(u).hash.slice(3).split('.')); assert.equal(await q.evaluate(() => S.over + S.view), 'tools');
    for (const bad of ['#a=s00.nope', '#a=s99.w1', '#a=s00.%E0%A4', '#a=', '#x']) { await q.goto('about:blank'); await q.goto(u.split('#')[0] + bad); await q.waitForFunction(() => IX); await q.waitForTimeout(400); assert.equal(await q.evaluate(() => S.over + S.view), 'home'); }
    p.errors.push(...q.errors.filter((x) => !/sessionStorage/.test(x))); return p;      // 빈 쪽(about:blank)에서 나는 것은 앱의 오류가 아니다
  },
  async '같은 동 단지와의 평당가 비교는 견준 단지가 짝수여도 가운데값으로 한다'(o) {
    const p = await o({ state: base() }); await ready(p);
    const r = await p.evaluate(() => { const l = inArea(pool()[0].area).filter((x) => !nsOf(x)).slice(0, 5), d = TX.last; for (const x of inArea(l[0].area)) TR.delete(x.id);
      [110, 100, 104, 116, 300].forEach((w, i) => TR.set(l[i].id, [[84, 1, [d, w * 1000, 5, 0, 84]]])); return [vPeer(l[0], TR.get(l[0].id)[0]), (TR.delete(l[4].id), vPeer(l[0], TR.get(l[0].id)[0]))]; });
    assert.match(r[0], /중간쯤인 가격/); assert.match(r[0], /다른 단지 4곳/); assert.equal(r[1], ''); return p;      // 100, 104, 116, 300 의 가운데값은 110
  },
  async '마음에 안 드는 단지를 추천에서 빼면 다음 단지가 올라오고, 다시 넣을 수 있다'(o) {
    const p = await o({ state: base() }); await ready(p); await p.evaluate(() => view('rank')); const l = () => p.evaluate(() => ranking().ok.map((r) => r.c.id)), was = await l(), id = was[0], sh = (n) => p.evaluate((x) => document.querySelector(x).innerText, n);
    await p.click(`.card[data-v="${id}"]`); await p.click('[data-act=no]'); assert.match(await sh('#over'), /추천에서 뺀 단지예요/); assert.match(await sh('#over'), /내가 뺌/); await p.click('#over [data-act=close] >> nth=1'); assert.deepEqual(await l(), was.slice(1)); assert.equal(await p.$(`.card[data-v="${id}"]`), null);
    await p.reload(); await ready(p); assert.deepEqual(await l(), was.slice(1)); await p.evaluate(() => view('rank')); await p.click('[data-act=mines]'); await p.click(`.mini[data-v="${id}"]`); await p.click('#over .warn [data-act=no]'); assert.deepEqual(await l(), was);
    await p.evaluate((x) => { ACT.no(x); ACT.fav(x); }, id); assert.deepEqual(await l(), was);      // 저장하면 마음에 든 것이라 다시 넣는다
    assert.deepEqual(await p.evaluate(() => { adopt({ no: { a: 1, b: 0 } }); const r = Object.keys(P.no); adopt({ no: 'x' }); P.no = {}; return r; }), ['a']); return p;
  },
  async '서비스 워커: 돌아오면 새 버전을 보던 자리에서 열고, 쓰던 중이면 단추로 알린다'(o) {
    const p = await o({ state: base() }); await p.evaluate(async () => { await navigator.serviceWorker.register('sw.js'); await navigator.serviceWorker.ready; }); await p.reload(); await ready(p);
    const v = await p.evaluate(() => UP.v); assert.match(v, /^v\d+$/);
    const back = () => p.evaluate(async () => { while (UP.busy) await new Promise((ok) => setTimeout(ok, 20)); UP.at = 0; document.dispatchEvent(new Event('visibilitychange')); });
    await back(); await p.waitForTimeout(500); assert.equal(await p.evaluate(() => [UP.v, document.querySelector('#upd').hidden].join()), v + ',true');      // 바뀐 것이 없으면 그대로
    await pick3(p); await p.evaluate(() => { view('rank'); openDet(cmpL()[0].id, 1); }); await p.waitForFunction(() => DX.get(AP.get(S.det).gu)); await p.evaluate(() => { const l = TR.get(S.det); S.ty = String(l[l.length - 1][0]); drawOver(); document.querySelector('#over .body').scrollTop = 300; });
    const look = () => p.evaluate(() => [S.view, S.over, S.det, S.tab, S.ty, document.querySelector('#over .body').scrollTop > 200].join('|')), was = await look();
    o.bump(); await Promise.all([p.waitForNavigation(), back()]); await p.waitForFunction((n) => UP.v !== n && S.over === 'detail' && document.querySelector('#over .body').scrollTop > 200, v); assert.equal(await look(), was);
    await p.evaluate(() => { S.over = ''; drawOver(); view('rank'); document.querySelector('#screen .body').scrollTop = 900; }); assert.ok(await p.evaluate(() => document.querySelector('#screen .body').scrollTop > 800));
    o.bump(); await Promise.all([p.waitForNavigation(), back()]); await p.waitForFunction(() => S.view === 'rank' && document.querySelector('#screen .body').scrollTop > 800);      // 목록을 다 받은 뒤 보던 자리로
    await p.evaluate(() => view('tools')); await p.fill('[data-in=ln] >> nth=0', '5'); await p.evaluate(() => document.activeElement.blur()); o.bump(); await back(); await p.waitForFunction(() => !document.querySelector('#upd').hidden); assert.equal(await p.inputValue('[data-in=ln] >> nth=0'), '5');
    await Promise.all([p.waitForNavigation(), p.click('[data-act=renew]')]); await ready(p); await p.evaluate(() => openDet(favs()[0], 1));
    await p.evaluate(() => { ACT.tab('4'); }); await p.fill('[data-in="i.memo"]', '남향'); o.bump(); const now = await p.evaluate(() => UP.v); await back(); await p.waitForFunction(() => !document.querySelector('#upd').hidden);      // 적던 중에는 새로 열지 않는다
    assert.equal(await p.evaluate(() => UP.v), now); await Promise.all([p.waitForNavigation(), p.click('[data-act=renew]')]); await p.waitForFunction((n) => UP.v !== n && S.over === 'detail', now); assert.equal(await p.inputValue('[data-in="i.memo"]'), '남향'); return p;
  },
  async '비교 화면을 손가락으로 미는 동안 자료가 와도 멈추지 않고, 멈춘 뒤에 그린다'(o) {
    const p = await o({ state: base(), key: 1 }); await ready(p); await pick3(p); await p.waitForFunction(() => K.on);
    await p.evaluate(() => { S.ct = 3; for (const k in D) if (D[k].k === 'n') P.lv[k] = 2; CNT.clear(); for (const f of ['keywordSearch', 'categorySearch']) { const g = K.places[f].bind(K.places); K.places[f] = (...x) => setTimeout(() => g(...x), 150); } drawScreen(); need(pool()); });
    await p.evaluate(() => { window.N = 0; new MutationObserver(() => { N++; }).observe($('#screen'), { childList: true }); S.ct = 0; drawScreen(); }); await p.waitForTimeout(50);
    const c = await p.context().newCDPSession(p), t = (type, y) => c.send('Input.dispatchTouchEvent', { type, touchPoints: y ? [{ x: 200, y }] : [] }), n = await p.evaluate(() => N);
    await t('touchStart', 700); for (let i = 1; i <= 40; i++) { await t('touchMove', 700 - i * 10); await p.waitForTimeout(16); }
    const r = await p.evaluate(() => ({ y: $('#screen .body').scrollTop, n: N, left: q.length + busy.size })); await t('touchEnd');
    assert.ok(r.left > 0, '자료가 오는 중이어야 한다'); assert.equal(r.n, n); assert.ok(r.y > 350, `400px 를 밀었는데 ${r.y}px`);
    await p.evaluate(() => { S.ct = 3; drawScreen(); }); await p.waitForFunction(() => !q.length && !busy.size); await p.waitForTimeout(600);
    assert.equal(await p.evaluate(() => { const t = document.createElement('template'); t.innerHTML = vCmp(); return t.innerHTML === $('#screen').innerHTML; }), true);      // 마지막에 온 개수까지 보인다
    const m = await p.evaluate(() => { N = 0; soon(); return new Promise((ok) => setTimeout(() => ok(N), 400)); }); assert.equal(m, 0); return p;      // 바뀐 것이 없으면 새로 그리지 않는다
  },
  async '서비스 워커: 연결이 느리면 보관본으로 연다'(o) {
    const p = await o(); await p.evaluate(async () => { await navigator.serviceWorker.register('sw.js'); await navigator.serviceWorker.ready; }); await p.reload(); await p.waitForTimeout(500); await p.reload(); await p.waitForTimeout(500);
    await o.slow(true); const t = Date.now(); try { await p.reload({ waitUntil: 'domcontentloaded', timeout: 20000 }); await p.waitForSelector('#nav button', { timeout: 10000 }); } finally { await o.slow(false); }
    assert.ok(Date.now() - t < 13000, `${Date.now() - t}ms`); return p;
  },
};
(async () => {
  const L = await start(), want = process.argv[2] || '', l = Object.entries(T).filter(([n]) => n.includes(want)); let bad = 0;
  L.open.slow = L.slow; L.open.bump = L.bump;
  const one = async ([n, f]) => { try { const p = await f(L.open); assert.deepEqual(p.errors, []); console.log('통과  ' + n); } catch (e) { bad++; console.log('실패  ' + n + '\n      ' + String(e.message).split('\n').slice(0, 6).join('\n      ')); } };
  const solo = l.filter(([n]) => n.startsWith('서비스')), q = l.filter((x) => !solo.includes(x));   // 서버를 일부러 느리게 하는 시험은 따로 돌린다
  await Promise.all([0, 1, 2, 3].map(async () => { while (q.length) await one(q.shift()); })); for (const x of solo) await one(x);
  await L.stop(); console.log(bad ? `${bad}개 실패` : `${l.length}개 모두 통과`); process.exit(bad ? 1 : 0);
})();
