/* 화면의 단추와 칸을 아무 순서로나 눌러 멈추거나 이상한 글자(undefined 등)가 나오는지 본다. node tests/monkey.js [초]. 가려진 단추도 누르므로 실제로는 못 누르는 순서일 수 있다 */
const { start } = require('./lib.js');
(async () => { const L = await start(), out = new Map(), end = Date.now() + (+process.argv[2] || 30) * 1000;
 const run = async (seed) => { let x = seed * 7919 + 1; const rnd = () => (x = (x * 48271) % 2147483647) / 2147483647;
  while (Date.now() < end) { const st = seed % 3 ? { lv: { st: 2, ac: seed % 2 ? 3 : 1 }, fl: { price: 12, py: [[20, 30]], hh: 300, yr: 0 }, areas: ['노원구|상계1동', '동작구|상도1동', '강남구|대치1동'], fav: {} } : null;
   const p = await L.open({ state: st, key: seed % 4 !== 0 }); await p.evaluate(() => { window.open = () => null; navigator.share = async () => {}; HTMLAnchorElement.prototype.click = () => {}; }); await p.waitForTimeout(800); const log = [];
   for (let i = 0; i < 150 && Date.now() < end; i++) {
    const r = await p.evaluate(([a, b]) => { if (b < .06) { history.back(); return 'back'; }
      const l = [...document.querySelectorAll('[data-act]')].filter((e) => !e.disabled && e.offsetParent && !['delkey', 'pick', 'big', 'here', 'key'].includes(e.dataset.act)); 
      if (b < .12) { const s = [...document.querySelectorAll('input[data-in]:not([type=range]),input[type=range],textarea')].filter((e) => e.offsetParent); const e = s[Math.floor(a * s.length)]; if (e) { e.focus(); e.value = e.type === 'range' ? e.max * a : ['역삼', '12', '0', '', '현대', '.', '2015'][Math.floor(a * 7)]; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); return 'in ' + e.dataset.in + '=' + e.value; } }
      const by = {}; l.forEach((e) => (by[e.dataset.act] = by[e.dataset.act] || []).push(e)); const ks = Object.keys(by), g = by[ks[Math.floor(a * ks.length)]]; if (!g) return 'none!'; const e = g[Math.floor(b * g.length)], s = e.dataset.act + ' ' + (e.dataset.v || '') + ' ' + (e.dataset.k || ''); e.dispatchEvent(new MouseEvent('click', { bubbles: true })); return s; }, [rnd(), rnd()]).catch((e) => 'EVAL ' + e.message.slice(0, 80));
    log.push(r); await p.waitForTimeout(25 + rnd() * 60);
    const bad = await p.evaluate(() => { const t = document.querySelector('#app').innerText, m = t.match(/.{0,30}(undefined|NaN|\bnull\b|Infinity|\[object).{0,20}/); const s = document.querySelector('#screen'), o = document.querySelector('#over'); return m ? 'TEXT ' + m[0] : S.view !== 'map' && !o.innerHTML && !s.innerText.trim() ? 'EMPTY ' + S.view : ''; }).catch(() => '');
    const e = [...p.errors.splice(0), ...(bad ? [bad] : [])]; for (const y of e) { if (y.includes('sessionStorage')) continue; if (!out.has(y)) out.set(y, [seed, log.slice(-7).join(' > ')]); }
   } run.n = (run.n || 0) + log.length; await p.context().close(); } };
 await Promise.all([1, 2, 3, 4, 5, 6].map(run)); console.log(run.n, 'steps'); for (const [k, v] of out) console.log(k, '\n   ', ...v); await L.stop(); process.exit(out.size ? 1 : 0); })();
