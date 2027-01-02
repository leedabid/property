'use strict';
/* 아파트 찾기. 서버 없이 폰에서만 동작한다. 개인 기록은 localStorage, 카카오에서 받은 값은 메모리에만 둔다(저장 금지 조건). */

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/* ' · ' 로 이은 짧은 말들. 줄이 바뀔 때 '84.52' 와 '㎡' 가 나뉘지 않게 말마다 묶는다 */
const dots = (s) => esc(s).split(' · ').map((x) => `<span class="nb">${x}</span>`).join(' · ');
const m = (v) => (v >= 1000 ? (v / 1000).toFixed(1) + 'km' : v + 'm');
const LV = ['끔', '조금', '중요', '필수'];

/* k: d 거리, w 직장, n 카카오 시설 개수, s 경사, q 큰길과의 거리. a=100점, z=0점, lim=필수 기준 시작값.
   n 은 사용자가 거리(P.rad)와 개수(P.lim)를 정한다. lim 은 처음 보여 줄 개수로, 실제 개수를 재 보고 정한 값은 아니다.
   카카오는 분류 하나에 45곳까지만 알려 줘서, 그보다 많은 곳은 '45곳 이상'으로만 안다. max 는 분류 수 x 45. */
const D = {
  st: { t: '지하철·기차역', s: '역', g: 0, k: 'd', a: 300, z: 1500, lim: 700, step: 50, min: 200, max: 1500 },
  bu: { t: '버스정류장', s: '버스', g: 0, k: 'd', a: 100, z: 600, lim: 350, step: 50, min: 100, max: 600 },
  wk: { t: '직장 거리', s: '직장', g: 0, k: 'w', a: 3, z: 25, lim: 14, step: 1, min: 3, max: 25 },
  sc: { t: '초등학교', s: '초등학교', g: 1, k: 'd', a: 300, z: 1200, lim: 500, step: 50, min: 200, max: 1200 },
  ac: { t: '학원', s: '학원', g: 1, k: 'n', lim: 30, min: 1, max: 45, src: ['AC5'] },
  ho: { t: '병원·약국', s: '병원·약국', g: 2, k: 'n', lim: 30, min: 1, max: 90, src: ['HP8', 'PM9'] },
  fo: { t: '음식점·카페', s: '음식점', g: 2, k: 'n', lim: 60, min: 1, max: 90, src: ['FD6', 'CE7'] },
  ma: { t: '마트·편의점', s: '마트', g: 2, k: 'n', lim: 25, min: 1, max: 90, src: ['MT1', 'CS2'] },
  le: { t: '문화시설·헬스장', s: '여가', g: 2, k: 'n', lim: 10, min: 1, max: 90, src: ['CT1', '?헬스장'] },
  sl: { t: '평지', s: '평지', g: 3, k: 's', a: 2, z: 10, lim: 3, step: 1, min: 1, max: 10 },
  pk: { t: '공원·산책', s: '공원', g: 3, k: 'd', a: 100, z: 1000, lim: 550, step: 50, min: 100, max: 1000 },
  qu: { t: '조용함', s: '조용함', g: 3, k: 'q', a: 300, z: 30, lim: 165, step: 15, min: 30, max: 300 },
};
const KEYS = Object.keys(D);
const GROUPS = ['교통', '교육', '생활편의', '환경'];
const RAD = { def: 800, min: 100, max: 1500, step: 100 };   // 개수를 셀 직선거리
const FL = {
  price: { t: '매매 가격', o: [[0, '상관없음'], [6, '6억 이하'], [10, '10억 이하'], [15, '15억 이하']] },
  py: { t: '평수', o: [[0, '20평 미만'], [20, '20평대'], [30, '30평대'], [40, '40평대'], [50, '50평 이상']] },
  hh: { t: '세대수', o: [[0, '상관없음'], [300, '300 이상'], [500, '500 이상'], [1000, '1,000 이상']] },
  yr: { t: '준공연도', o: [[0, '상관없음'], [2000, '2000년~'], [2010, '2010년~'], [2015, '2015년~']] },
};
/* 평수는 [이상, 미만] 구간의 모음이다. 버튼으로 여러 개를, 점으로 한 구간을 고른다. 0 이면 끔 */
const PYM = 60, INF = 999;
const pyBand = (v) => [v, v === 0 ? 20 : v === 50 ? INF : v + 10];
function pyNorm(l) {
  const r = l.filter((x) => x[1] > x[0]).sort((a, b) => a[0] - b[0]).reduce((o, x) => { const e = o[o.length - 1]; if (e && x[0] <= e[1]) e[1] = Math.max(e[1], x[1]); else o.push([...x]); return o; }, []);
  return !r.length || (r[0][0] <= 0 && r[0][1] >= INF) ? 0 : r;
}
const pyHas = (l, b) => !!l && l.some((x) => x[0] <= b[0] && x[1] >= b[1]);
const pyToggle = (l, b) => pyNorm(pyHas(l, b) ? l.flatMap((x) => [[x[0], Math.min(x[1], b[0])], [Math.max(x[0], b[1]), x[1]]]) : [...(l || []), b]);
const pyText = (l) => l.map(([a, b]) => (a <= 0 ? `${b}평 미만` : b >= INF ? `${a}평 이상` : a % 10 === 0 && b === a + 10 ? `${a}평대` : b === a + 1 ? `${a}평` : `${a}~${b - 1}평`)).join(', ');
/* 가격·세대수·준공연도는 [부터, 까지] 이고 양 끝을 포함한다. 0 은 그쪽 끝을 정하지 않은 것, 통째로 0 이면 끔.
   st: 막대의 눈금. 첫 눈금은 '아래로 끝 없음', 마지막 눈금은 '위로 끝 없음'이다. 칸에 적으면 눈금 사이 값도 된다 */
const YR = new Date().getFullYear(), steps = (a, b, s) => Array.from({ length: Math.round((b - a) / s) + 1 }, (_, i) => a + i * s);
const RG = {
  price: { u: '억', lo: '이상', hi: '이하', st: [...steps(0, 20, 0.5), ...steps(21, 30, 1)], ends: ['0억', '12.5억', '30억 이상'], ph: ['예: 6', '예: 11.5'], max: 9999 },
  hh: { u: '세대', lo: '이상', hi: '이하', st: [...steps(0, 1000, 50), ...steps(1100, 2000, 100), 2500, 3000], ends: ['0세대', '800세대', '3,000세대 이상'], ph: ['예: 150', '예: 800'], max: 99999 },
  yr: { u: '년', lo: '부터', hi: '까지', st: steps(1980, YR, 1), ends: ['1980년 이전', Math.round((1980 + YR) / 2) + '년', YR + '년'], ph: ['예: 2005', '예: 2018'], max: 2100 },
};
const rgNorm = (a, b) => (a || b ? (a && b && a > b ? [b, a] : [a, b]) : 0);
const rgChip = (k, v) => (v ? (k === 'price' ? [0, v] : [v, 0]) : 0);
const rgIs = (k, v) => String(P.fl[k]) === String(rgChip(k, v));
const rgHas = (r, v) => v >= r[0] && (!r[1] || v <= r[1]);
const rgText = (k, [a, b]) => { const f = (v) => (k === 'hh' ? v.toLocaleString() : v), g = RG[k]; return a && b ? (a === b ? f(a) + g.u : `${f(a)}~${f(b)}${g.u}`) : a ? `${f(a)}${g.u} ${k === 'yr' ? '이후' : g.lo}` : `${f(b)}${g.u} ${k === 'yr' ? '이전' : g.hi}`; };
/* 숫자 하나는 직접 정하기 전 버전의 저장값 */
const rgAdopt = (k, v) => { const ok = (x) => Math.max(0, Math.min(RG[k].max, num(x))); return Array.isArray(v) ? rgNorm(ok(v[0]), ok(v[1])) : rgChip(k, ok(v)); };
const CHK = ['낮과 밤의 분위기', '실제로 걸어 본 경사', '햇빛이 드는 정도', '층간소음', '주차 여유'];
const SEOUL = [['', '', '강북', '도봉', '노원', '', ''], ['', '은평', '서대문', '종로', '성북', '동대문', '중랑'], ['강서', '마포', '용산', '중구', '성동', '광진', '강동'], ['양천', '영등포', '동작', '서초', '강남', '송파', ''], ['구로', '금천', '관악', '', '', '', '']];

/* ---------- 저장 ---------- */
const MAXA = 40;                     // 관심지역은 40개 동까지. 시설 개수를 단지마다 받아 와서 너무 많으면 오래 걸린다
const SK = 'apt.v2', KK = 'apt.kakaoKey';
const P = { lv: {}, lim: {}, rad: {}, fl: { price: 0, py: 0, hh: 0, yr: 0 }, work: null, rework: false, areas: [], fav: {}, cmp: {}, info: {}, no: {}, recent: [], vs: [], last: null, bk: 0, big: false, sd: {}, fst: false, ir: 4.5, ly: 30, lm: 'max', my: null, la: null, mp: null, inc: null, dbt: null, rk: 'v', seenFirst: false, seenKey: false, sort: '', av: '', au: '' };   // fst: 처음 집을 사는지(생애최초), ir: 대출 이자(연 %), ly: 갚는 기간(년), lm: 대출을 얼마나 받을지(LM), my: 집 사는 데 쓸 내 돈(억), la: 직접 정한 대출금(억), mp: 매달 갚을 수 있는 돈(만원), inc: 1년 소득(만원), dbt: 다른 빚으로 1년에 갚는 돈(만원), 안 적었으면 null, rk: 금리 종류(RK), av: 넓이를 공급면적(s)으로 보기, au: 평(p)으로 보기
const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k, v) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); return true; } catch { return false; } };
const obj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const num = (v) => (typeof v === 'number' && isFinite(v) ? v : 0);
const irOk = (v) => typeof v === 'number' && v >= 0 && v <= 20;      // 대출 이자로 받아들이는 값(NaN 은 걸러진다)
const FR = { my: [0, 1000, '억 단위로 적어 주세요. 5천만 원은 0.5예요'], la: [0, 1000, '억 단위로 적어 주세요. 5천만 원은 0.5예요'], mp: [0, 99999, '만 원 단위로 적어 주세요. 200만 원은 200이에요'], ly: [1, 50, '갚는 기간은 1년부터 50년 사이로 적어 주세요'], inc: [0, 1e6, '만 원 단위로 적어 주세요. 5천만 원은 5000이에요'], dbt: [0, 1e6, '만 원 단위로 적어 주세요. 100만 원은 100이에요'] };      // 자금 칸: [가장 작은 값, 가장 큰 값, 벗어났을 때 안내]
const frOk = (k, v) => typeof v === 'number' && v >= FR[k][0] && v <= FR[k][1];
const BK = { c: 'my', m: 'mp', r: 'ir', y: 'ly', i: 'inc' };      // 내 예산 계산의 칸 -> 저장하는 값
/* 금리 종류마다 스트레스 금리를 얼마나 얹는지(%). 줄은 5년이 갚는 기간에서 차지하는 비율 30% 미만, 50% 미만, 70% 미만. 그보다 길면 얹지 않는다 */
const RK = { v: ['변동', [100, 100, 100]], h: ['5년 고정 뒤 변동', [80, 60, 40]], c: ['5년마다 바뀜', [40, 30, 20]] };
const LM = { max: '한도까지 최대로', fit: '모자란 만큼만', own: '대출금 직접 정하기', pay: '매달 낼 돈에 맞추기' };
const pyAdopt = (v) => (Array.isArray(v) ? pyNorm(v.filter((x) => Array.isArray(x) && x.length === 2 && x.every((y) => typeof y === 'number' && y >= 0)).map((x) => [x[0], Math.min(INF, x[1])])) : num(v) ? pyNorm([pyBand(v === 10 ? 0 : v)]) : 0);   // 숫자 하나는 첫 버전의 저장값
const MAXV = 10;                     // 최근 본 단지(P.vs) 수. 한 줄은 [단지 id, 이름, 구 코드]
/* 저장값이나 백업 파일에서 아는 항목만, 맞는 형식일 때만 가져온다 */
function adopt(o) {
  if (!obj(o)) return false;
  if (obj(o.lv)) { P.lv = {}; for (const k of KEYS) { const v = num(o.lv[k]) | 0; if (v > 0 && v < 4) P.lv[k] = v; } }
  if (obj(o.lim)) { P.lim = {}; for (const k of KEYS) if (D[k].lim && num(o.lim[k])) P.lim[k] = Math.max(D[k].min, Math.min(D[k].max, D[k].k === 'n' ? Math.round(o.lim[k]) : o.lim[k])); }
  if (obj(o.rad)) { P.rad = {}; for (const k of KEYS) if (D[k].k === 'n' && num(o.rad[k])) P.rad[k] = Math.max(RAD.min, Math.min(RAD.max, Math.round(o.rad[k] / RAD.step) * RAD.step)); }
  if (obj(o.fl)) for (const k in FL) P.fl[k] = k === 'py' ? pyAdopt(o.fl.py) : rgAdopt(k, o.fl[k]);
  /* own: 직접 찍었거나 담아 둔 자료에서 고른 직장. 표시가 없는 예전 값은 카카오 검색 결과일 수 있어 쓰지 않고 다시 묻는다 */
  if (obj(o.work) && num(o.work.lat) && num(o.work.lng)) {
    if (o.work.own || o.work.n === '지도에서 고른 곳') { P.work = { n: String(o.work.n || '직장').slice(0, 40), lat: o.work.lat, lng: o.work.lng, own: 1 }; P.rework = false; }
    else P.rework = !P.work;
  } else if (o.rework) P.rework = !P.work;
  for (const f of ['fav', 'cmp']) if (obj(o[f])) { P[f] = {}; for (const id in o[f]) if (o[f][id]) P[f][id] = f === 'fav' ? num(o[f][id]) || 0.5 : 1; }
  if (obj(o.info)) {
    P.info = {};
    for (const id in o.info) { const i = o.info[id]; if (!obj(i)) continue; const r = {};
      for (const k of ['p', 'a', 'm', 'f', 'hh', 'yr', 'memo', 'd']) if (i[k]) r[k] = String(i[k]).slice(0, k === 'memo' ? 4000 : 20);
      if (Array.isArray(i.c)) r.c = CHK.map((_, j) => !!i.c[j]);
      P.info[id] = r; }
  }
  if (obj(o.no)) { P.no = {}; for (const id in o.no) if (o.no[id]) P.no[id] = 1; }      // 사용자가 추천에서 뺀 단지
  if (Array.isArray(o.areas)) P.areas = [...new Set(o.areas.filter((x) => typeof x === 'string'))].slice(0, MAXA);
  if (Array.isArray(o.recent)) P.recent = o.recent.filter((x) => typeof x === 'string').slice(0, 5);
  if (Array.isArray(o.vs)) P.vs = o.vs.filter((x) => Array.isArray(x) && x.length === 3 && x.every((y) => typeof y === 'string' && y && y.length < 60)).slice(0, MAXV);
  if (obj(o.last) && num(o.last.lat) && num(o.last.lng)) P.last = { lat: o.last.lat, lng: o.last.lng, z: Math.max(1, Math.min(12, num(o.last.z) || 4)), area: String(o.last.area || '') };
  if (obj(o.sd)) { P.sd = {}; for (const id in o.sd) { const v = o.sd[id]; if (Array.isArray(v)) P.sd[id] = v.filter((x) => typeof x === 'string' && /^\d+\|\d{6}\|\d+\|-?\d+$/.test(x)).slice(0, 300); else if (/^\d{6}$/.test(v)) P.sd[id] = String(v); } }
  P.bk = num(o.bk); P.big = !!o.big; P.fst = !!o.fst; P.ir = irOk(o.ir) ? o.ir : 4.5; P.ly = frOk('ly', o.ly) ? o.ly : 30; P.lm = typeof o.lm === 'string' && Object.hasOwn(LM, o.lm) ? o.lm : 'max'; for (const k of ['my', 'la', 'mp', 'inc', 'dbt']) P[k] = frOk(k, o[k]) ? o[k] : null; P.rk = typeof o.rk === 'string' && Object.hasOwn(RK, o.rk) ? o.rk : 'v'; P.seenFirst = !!o.seenFirst; P.seenKey = !!o.seenKey; P.sort = String(o.sort || ''); P.av = o.av === 's' ? 's' : ''; P.au = o.au === 'p' ? 'p' : '';
  return true;
}
try { if (adopt(JSON.parse(read(SK) || 'null')) && P.rework) write(SK, JSON.stringify(P)); } catch { /* 깨진 저장값은 건너뛴다 */ }
let warned = false;
const save = () => { if (!write(SK, JSON.stringify(P)) && !warned) { warned = true; say('이 브라우저에 저장할 수 없어요. 창을 닫으면 기록이 사라져요'); } };

/* 큰 글씨: 화면은 app.css 의 .bigtext, 지도 이름표가 겹치는지 볼 때는 BIG 배로 계산한다 */
const BIG = 1.2, setBig = () => document.documentElement.classList.toggle('bigtext', P.big);
setBig();

/* ---------- 상태 ---------- */
const S = { view: 'home', hop: [], ask: null, adv: false, rg: {}, more2: false, over: '', sel: '', det: '', tab: 0, scope: 'all', outOpen: false, rentOpen: false, noOpen: false, area: '', pin: null, sky: false, hill: false, only: false, wide: false, pick: false, fg: -1, fz: 0, fit: 0, prev: null, want: false, sido: 0, city: '', gu: -1, q: '', kq: null, wq: '', wkq: null, top: null, pi: 0, dp: '', da: '', dm: '', dh: '', dy: '', back: false, back2: '', arl: [], more: 30, err: '', az: 1 };
let IX = null;                       // 시·군·구 목록
const GU = new Map();                // 구 번호 -> 단지 배열
const AP = new Map();                // 단지 id -> 단지
const BD = new Map();                // 구 번호 -> 동 경계
let SR = null;                       // 검색 자료

const say = (t, undo) => { const e = $('#toast'); e.textContent = t; e.classList.toggle('undo', !!undo); if (undo) e.insertAdjacentHTML('beforeend', '<button data-act="undo">되돌리기</button>'); e.hidden = false; e.style.bottom = S.pick && !S.over ? 'calc(46% + 74px)' : S.over === 'detail' || S.over === 'reg' || S.view === 'ask' || S.view === 'cond' ? '150px' : ''; clearTimeout(say.t); say.t = setTimeout(() => { e.hidden = true; }, undo ? 6000 : 2800); };

/* ---------- 자료 ---------- */
/* 응답이 오다가 멈춘 연결을 끝없이 기다리지 않는다. 20초가 지나면 실패로 보고 '다시 받기'를 보여 준다 */
const WAIT = 20000;
async function getJSON(u) {
  const a = new AbortController(), t = setTimeout(() => a.abort(), WAIT);
  try { const r = await fetch(u, { signal: a.signal }); if (!r.ok) throw new Error(u + ' ' + r.status); return await r.json(); } finally { clearTimeout(t); }
}
const pending = new Map();
/* 매매로 살 수 없는 단지(tools/nosale.py): [짧은 이름, 설명]. 못 받으면 표시만 없고 다음 구를 받을 때 다시 받는다. t 는 임대로 등록됐지만 매매 거래가 있는 곳이라 빼지 않는다 */
const NST = { r: ['임대 단지', '단지 전체가 임대로 등록된 곳이에요. LH·SH 같은 공공임대나 민간임대라 한 집씩 살 수 없어요. 임대 기간이 끝나면 분양으로 바뀌는 곳도 있어요.'], g: ['공무원 임대', '공무원연금공단이 공무원에게 빌려주는 아파트라 한 집씩 살 수 없어요.'], c: ['사택·관사', '회사나 기관이 직원에게 빌려주는 아파트로 등록된 곳이라 한 집씩 살 수 없어요.'] };
let NS = {}, nsP = null;             // 단지 -> 종류. 늦게 받아도 이미 연 구에 바로 쓰이게 단지에 옮겨 적지 않는다
const needNS = () => (nsP ||= getJSON(`data/nosale.json?v=${IX.ver}`).then((j) => { NS = Object.assign({}, ...Object.values(j)); }).catch(() => { nsP = null; }));
const nsOf = (c) => (NST[NS[c.id]] && !info(c.id).p ? NST[NS[c.id]] : null);   // 매물 가격을 직접 적었으면 파는 집을 본 것이므로 빼지 않는다
const nsB = (c) => (nsOf(c) ? `<div class="box nosale"><b>매매로 살 수 없는 단지예요 · ${nsOf(c)[0]}</b><span class="sub">${nsOf(c)[1]}</span><span class="sub">정부 자료(K-apt) 등으로 가려냈어요. 파는 집을 직접 보셨다면 매물 탭에 가격을 적어 주세요. 그러면 다시 추천에 넣어요.</span></div>` : NS[c.id] === 't' ? '<div class="box blue"><b>임대로 등록됐지만 매매 거래가 있어요</b><span class="sub">임대에서 분양으로 바뀌는 중일 수 있어요. 살 수 있는 집인지 중개사무소에서 먼저 확인해 주세요.</span></div>' : '');
function loadGu(i) {
  if (GU.has(i)) return Promise.resolve(GU.get(i));
  if (!pending.has(i)) pending.set(i, Promise.all([getJSON(`data/${IX.gu[i].c}.json?v=${IX.ver}`), needNS()]).then(([j]) => {
    const list = j.rows.map((r) => ({ id: r[0], n: r[1], s: r[1].length > 5 ? r[1].replace(/\s?아파트$/, '') : r[1], lat: r[2], lng: r[3], area: i + ':' + r[4], gu: i, bd: r[5], hh: r[6], yr: r[7], stN: r[8], st: r[9], bu: r[10], scN: r[11], sc: r[12], pkN: r[13], pk: r[14], big: r[15], qu: r[16], quK: r[17], sl: r[18] }));
    list.forEach((c) => AP.set(c.id, c)); GU.set(i, list); loadTr(i); return list;
  }).finally(() => pending.delete(i)));
  return pending.get(i);
}
/* 실거래가: 매일 아침 GitHub 가 새로 받아 prices 브랜치에 둔다. 못 받아도 앱은 그대로 쓴다 */
const PRICES = 'https://raw.githubusercontent.com/leedabid/property/prices/p/';
const TR = new Map();                // 단지 -> [[전용㎡(소수점 아래 버림), 1년 거래 수, [계약일, 만원, 층, 직거래면 1, 전용㎡]...]...]
let TX = null;                       // 언제 받은 자료인지
/* 건축물대장에서 찾은 공급면적: 단지 -> {전용㎡: [가장 작은 공급㎡, 가장 큰 공급㎡]}. 못 받으면 '확인 전'으로 둔다 */
const SU = new Map(), AREAS = PRICES.replace('/prices/p/', '/areas/a/');
/* 지역 고르기에 적는 구, 시, 동마다의 가격: 최근 반년 거래의 가운데값(만원) [전용 59㎡, 84㎡]. 처음 열 때 한 번 받고, 못 받으면 적지 않는다 */
let AR = null, arBusy = false;
function needAR() { if (AR || arBusy) return; arBusy = true; getJSON(PRICES + 'area.json').then((j) => { if (obj(j.gu) && obj(j.city)) AR = j; }).catch(() => {}).finally(() => { setTimeout(() => { arBusy = false; }, 30000); if (AR && S.over === 'reg' && !typing('#over')) drawOver(); if (AR && S.pick) drawMap(); }); }
const arP = (x) => { const w = x && x[S.az]; return w > 0 ? `<small class="ap">${+(w / 10000).toFixed(1)}억</small>` : ''; };
const arGu = (i, n = '') => AR && arP((AR.gu[IX.gu[i].c] || {})[n]);
const arS = () => (AR ? `<div class="seg two" role="group" aria-label="가격을 볼 넓이">${['59㎡', '84㎡'].map((t, i) => `<button data-act="az" data-v="${i}" aria-label="전용 ${t}" aria-pressed="${S.az === i}">${t}</button>`).join('')}</div>` : '');   // 가격을 볼 넓이
const arB = () => (AR ? `<div class="row between"><span class="sub">최근 반년 실거래의 가운데값이에요. 단지마다 크게 달라요.</span>${arS()}</div>` : '');
const trGu = new Map(), trBusy = new Set();
/* 마지막으로 받은 실거래가를 구마다 보관해 두고, 연결이 끊기거나 느릴 때 받은 날짜와 함께 보여 준다. OLD: 보관본을 쓰는 구 -> 받은 때 */
const OLD = new Map(), KEEP = 4000, keptK = (i) => 'kept/' + IX.gu[i].c;
async function keepTr(i, o) { try { await (await caches.open('apt-price')).put(keptK(i), new Response(JSON.stringify(o))); } catch { /* 보관하지 못해도 앱은 그대로 쓴다 */ } }
async function keptTr(i) { try { const r = await (await caches.open('apt-price')).match(keptK(i)); return r ? await r.json() : null; } catch { return null; } }
function trDraw() { clearTimeout(trDraw.t); trDraw.t = setTimeout(() => { if (moving()) return trDraw(); if (S.view !== 'price' && !typing('#screen') && !typing('#over')) draw(); else { drawMap(); drawLive(); } }, 60); }
function loadTr(i) {
  if (trGu.has(i)) return trGu.get(i);
  trBusy.add(i);
  const put = (j, su) => { for (const id in su) SU.set(id, su[id]); for (const id in j) TR.set(id, j[id]); };
  const p = (async () => {
    let done = false, was = {};
    const old = async () => { if (OLD.has(i)) return; const k = await keptTr(i); if (done || !k || OLD.has(i)) return; was = k; put(k.tr, k.su); if (!TX) TX = { ...k.tx, kept: true }; OLD.set(i, k.tx.at); trDraw(); };
    const late = setTimeout(old, KEEP);
    try {
      const area = getJSON(AREAS + IX.gu[i].c + '.json').catch(() => null);
      if (!TX || TX.kept) TX = await getJSON(PRICES + 'index.json');
      const tx = TX, j = await getJSON(PRICES + IX.gu[i].c + '.json');
      const su = await Promise.race([area, new Promise((ok) => setTimeout(ok, KEEP, null))]);   // 공급면적이 늦으면 가격부터 보여 주고 나중에 채운다
      done = true; if (!was.tr && OLD.has(i)) was = await keptTr(i) || {};
      OLD.delete(i); for (const id in was.tr) TR.delete(id); if (su) for (const id in was.su) SU.delete(id);   // 해제되거나 오래돼 새 자료에서 빠진 거래를 남기지 않는다
      put(j, su);
      const keep = (x) => keepTr(i, { tx, tr: j, su: x || Object.fromEntries((GU.get(i) || []).filter((c) => SU.has(c.id)).map((c) => [c.id, SU.get(c.id)])) });
      if (su) keep(su); else area.then((x) => { if (x) { for (const id in was.su) SU.delete(id); put(null, x); trDraw(); } keep(x); });
    } catch { await old(); trGu.delete(i); }
    clearTimeout(late); trBusy.delete(i); trDraw();
  })();
  trGu.set(i, p); return p;
}
/* 실거래가를 못 받은 구. 이때 가격 조건을 조용히 건너뛰면 예산을 넘는 단지가 1위로 나오므로, 화면에 알리고 다시 받는다 */
const trLost = (l) => l.some((i) => GU.has(i) && !trGu.has(i) && !OLD.has(i));
const oldT = (l) => { const d = l.filter((i) => OLD.has(i)).map((i) => OLD.get(i)).sort()[0]; return d ? `<div class="warn"><span>새로 받지 못해 ${esc(d.slice(0, 10).replace(/-/g, '.'))}에 받아 둔 실거래가를 보여 드려요.</span><button class="link" data-act="retr">다시 받기</button></div>` : ''; };
const poolGus = () => [...new Set(poolAreas().map((a) => +a.split(':')[0]))], poolLost = () => trLost(poolGus());
function retryTr() { const l = [...GU.keys()].filter((i) => !trGu.has(i)); l.forEach(loadTr); return l.length; }
const lostT = () => `<div class="warn"><span>실거래가를 못 받았어요.${P.fl.price || P.fl.py ? ' 가격과 평수 조건은 아직 확인하지 못했어요.' : ''}</span><button class="link" data-act="retr">다시 받기</button></div>`;
/* 받아 둔 기간의 모든 거래. 단지 화면이나 비교 화면을 열 때만 그 구의 것을 받는다: 단지 -> {전용㎡(버림): [TR 과 같은 모양의 거래, 최근 것부터]} */
const DX = new Map();                // 구 번호 -> 거래, null 은 받는 중, false 는 못 받음
async function loadDeals(i) {
  if (DX.get(i) || DX.get(i) === null) return;
  DX.set(i, null);
  try { DX.set(i, await getJSON(PRICES.replace('/p/', '/d/') + IX.gu[i].c + '.json')); } catch { DX.set(i, false); }
  still(() => { if (S.over === 'detail' && S.tab === 1 && !typing('#over')) drawOver(true); if (S.view === 'cmp' && !typing('#screen')) drawScreen(true); });
}
function loadBd(i) {
  const k = 'b' + i;
  if (BD.has(i)) return Promise.resolve();
  if (!pending.has(k)) pending.set(k, getJSON(`data/${IX.gu[i].c}.b.json?v=${IX.ver}`).then((j) => { BD.set(i, j.d); }).finally(() => pending.delete(k)));
  return pending.get(k);
}
const guName = (i) => { const g = IX.gu[i]; return (g.city ? g.city + ' ' : '') + g.n; };
const areaOf = (a) => { const [g, d] = String(a).split(':').map(Number); const G = IX && IX.gu[g]; return G && G.d[d] ? { g, d, n: G.d[d][0], k: G.d[d][1], lat: G.d[d][2], lng: G.d[d][3] } : null; };
const areaKey = (a) => { const x = areaOf(a); return x ? guName(x.g) + '|' + x.n : ''; };      // 자료가 갱신돼도 안 바뀌는 이름
const findArea = (k) => { const [g, n] = String(k).split('|'); const i = IX.gu.findIndex((_, j) => guName(j) === g); const d = i < 0 ? -1 : IX.gu[i].d.findIndex((x) => x[0] === n); return d < 0 ? '' : i + ':' + d; };
/* 관심지역. 이름으로 저장하고, 쓸 때는 '구 번호:동 번호'로 바꾼다 */
let PK = [], PKf = null;
function picks() { if (IX && PKf !== P.areas) { PKf = P.areas; PK = P.areas.map(findArea).filter(Boolean); } return IX ? PK : []; }
const picked = (a) => picks().includes(a);
function setPicks(l) { P.areas = l.map(areaKey); S.top = null; S.more = 30; if (S.scope !== 'all' && !l.includes(S.scope)) S.scope = 'all'; save(); }
function pickAdd(l) {
  const add = l.filter((a) => !picked(a)), room = MAXA - picks().length;
  if (add.length > room) say(`관심지역은 ${MAXA}곳까지 담을 수 있어요`);
  if (add.length && room > 0) setPicks([...picks(), ...add.slice(0, room)]);
}
const pickDel = (l) => setPicks(picks().filter((a) => !l.includes(a)));
/* 빼기는 바로 하고, 잘못 눌렀을 때를 위해 되돌리기를 함께 보여 준다 */
let undoAreas = null, undoFile = '';      // undoFile: 백업을 복원하기 바로 전의 기록
function pickDrop(l) {
  const gone = l.filter(picked); if (!gone.length) return;
  undoFile = ''; undoAreas = { l: picks(), scope: S.scope }; pickDel(gone);
  say(gone.length > 1 ? `${gone.length}곳을 뺐어요` : `${areaOf(gone[0]).n}을 뺐어요`, true);
}
const pickFlip = (a) => (picked(a) ? pickDrop([a]) : pickAdd([a]));
const guAreas = (i) => IX.gu[i].d.map((_, j) => i + ':' + j);
/* 추천할 지역: 관심지역 전체나 그중 하나, 없으면 지금 보는 동 */
const poolAreas = () => (!picks().length ? (S.area ? [S.area] : []) : S.scope !== 'all' && picked(S.scope) ? [S.scope] : picks());
const poolMiss = () => [...new Set(poolAreas().map((a) => +a.split(':')[0]))].filter((i) => !GU.has(i));
async function loadPool() {
  const miss = poolMiss(); if (!miss.length) return;
  const r = await Promise.allSettled(miss.map(loadGu));
  S.err = r.some((x) => x.status === 'rejected') ? '단지 자료를 못 받았어요' : '';
}
/* 좌표가 들어 있는 구와 동 찾기 */
const inRing = (la, ln, n, at) => { let r = false; for (let i = 0, j = n - 1; i < n; j = i++) { const [a, b] = at(i), [c, d] = at(j); if ((a > la) !== (c > la) && ln < (d - b) * (la - a) / (c - a) + b) r = !r; } return r; };
const guAt = (la, ln) => IX.gu.findIndex((g) => la >= g.b[0] && la <= g.b[2] && ln >= g.b[1] && ln <= g.b[3] && inRing(la, ln, g.r.length, (i) => g.r[i]));
function dongAt(la, ln) {
  for (const [g, d] of BD) { const b = IX.gu[g].b; if (la < b[0] || la > b[2] || ln < b[1] || ln > b[3]) continue;
    for (const j in d) if (d[j][3].some((r) => inRing(la, ln, r.length / 2, (i) => [r[2 * i], r[2 * i + 1]]))) return g + ':' + j; }
  return '';
}
const inArea = (a) => (GU.get(+String(a).split(':')[0]) || []).filter((c) => c.area === a);
const dist = (a, b) => { const r = Math.PI / 180, x = (b.lng - a.lng) * r * Math.cos((a.lat + b.lat) / 2 * r), y = (b.lat - a.lat) * r; return Math.hypot(x, y) * 6371000; };

/* ---------- 점수 ---------- */
const on = () => KEYS.filter((k) => P.lv[k] && (k !== 'wk' || P.work)).sort((a, b) => P.lv[b] - P.lv[a]);
const limOf = (k) => P.lim[k] ?? D[k].lim;
const radOf = (k) => P.rad[k] ?? RAD.def;
const info = (id) => P.info[id] || {};
const hhOf = (c) => parseInt(info(c.id).hh, 10) || c.hh || 0;
const myYr = (c) => { const y = parseInt(info(c.id).yr, 10); return y >= 1900 && y <= 2100 ? y : 0; };   // '15'처럼 덜 적은 연도는 쓰지 않는다
const yrOf = (c) => myYr(c) || c.yr || 0;
/* 전용면적으로 어림한 공급 평수: 전용의 1.33배 (전용 84㎡ → 34평, 59㎡ → 24평). 건축물대장에서 공급면적을 못 찾은 곳을 평수 조건으로 고를 때만 쓰고, 화면에는 적지 않는다 */
const pyOf = (m2) => Math.round(m2 * 1.33 / 3.3058);
const eok = (w) => +(w / 10000).toFixed(2) + '억';
/* 계약일 '261219' → 2026.12.19 */
const dayT = (d) => `20${d.slice(0, 2)}.${d.slice(2, 4)}.${d.slice(4)}`;
const PY = 3.305785, pyeong = (m2) => (m2 / PY).toFixed(1) + '평';
/* 실거래 면적 하나(TR 의 한 줄)의 정확한 전용면적. 같은 84㎡ 안에 84.93, 84.97 처럼 여러 타입이 있으면 범위로 적는다 */
const exact = (t) => { const l = t.slice(2).map((x) => x[4]).filter(Boolean); return l.length ? [Math.min(...l), Math.max(...l)] : null; };
const midM2 = (t) => { const e = exact(t); return e ? (e[0] + e[1]) / 2 : t[0]; };
const m2T = (t) => { const e = exact(t); return !e ? `${t[0]}㎡대` : e[0] === e[1] ? `${e[0]}㎡` : `${e[0]}~${e[1]}㎡`; };
const m2P = (t) => { const e = exact(t); return !e ? '' : pyeong(e[0]) === pyeong(e[1]) ? pyeong(e[0]) : `${(e[0] / PY).toFixed(1)}~${pyeong(e[1])}`; };
/* 그 면적의 공급㎡: [작은 것, 큰 것, 일부 타입만 찾았는지]. 하나도 못 찾았으면 null */
function supOf(id, t) {
  const o = SU.get(id), l = [...new Set(t.slice(2).map((x) => x[4]).filter(Boolean))], k = o ? l.filter((a) => o[a]) : [];
  return k.length ? [Math.min(...k.map((a) => o[a][0])), Math.max(...k.map((a) => o[a][1])), k.length < l.length] : null;
}
const supMid = (u) => (u[0] + u[1]) / 2;
const supT = (u) => (u[0] === u[1] ? `${u[0]}㎡` : `${u[0]}~${u[1]}㎡`), supP = (u) => (pyeong(u[0]) === pyeong(u[1]) ? pyeong(u[0]) : `${(u[0] / PY).toFixed(1)}~${pyeong(u[1])}`) + (u[2] ? ' · 일부 타입' : '');
/* 실거래 탭에서 고른 단위(㎡ 또는 평)로 적은 넓이. u 는 [작은 것, 큰 것] */
const arT = (u) => { const [a, b] = u.map((x) => (P.au === 'p' ? (x / PY).toFixed(1) : String(x))), k = P.au === 'p' ? '평' : '㎡'; return a === b ? a + k : `${a}~${b}${k}`; };
/* 전용·공급, ㎡·평 바꾸기. 비교 화면과 실거래 탭이 같은 선택(P.av, P.au)을 쓴다 */
const unitB = (note) => { const sg = (k, v, n) => `<button data-act="${k}" data-v="${v}" aria-pressed="${P[k] === v}">${n}</button>`; return `<div class="row un"><div class="seg sm" role="group" aria-label="넓이 종류">${sg('av', '', '전용') + sg('av', 's', '공급')}</div><div class="seg sm" role="group" aria-label="넓이 단위">${sg('au', '', '㎡') + sg('au', 'p', '평')}</div>${note ? `<span class="sub">${note}</span>` : ''}</div>`; };
const exT = (t) => { const e = exact(t); return e ? arT(e) : P.au === 'p' ? `약 ${pyeong(t[0])}` : t[0] + '㎡대'; };
/* 평수 조건에 쓰는 공급 평수. 찾은 값이 먼저고, 없으면 어림한다 */
const pyT = (id, t) => { const u = supOf(id, t); return u ? Math.floor(supMid(u) / PY) : pyOf(t[0]); };
const typeOf = (id, m2) => (TR.get(id) || []).find((t) => t[0] === +m2) || null;
const inPy = (a) => P.fl.py.some((x) => a >= x[0] && a < x[1]);
/* 면적 하나의 대표 가격: 가장 최근 거래에서 90일 안에 있는 최근 거래(최대 5건)의 가운데값. 가족끼리의 거래가 섞이는 직거래는 뺀다.
   2026-12 자료로 다음 거래를 맞혀 보니, 마지막 한 건만 쓸 때보다 15% 넘게 빗나간 비율이 6.9%에서 4.1%로 줄었다 */
const dayN = (d) => Date.UTC(2000 + +d.slice(0, 2), +d.slice(2, 4) - 1, +d.slice(4)) / 864e5;
function rep(t) {
  const all = t.slice(2), mid = all.filter((x) => !x[3]), l = mid.length ? mid : all, v = l.filter((x) => dayN(l[0][0]) - dayN(x[0]) <= 90).map((x) => x[1]).sort((a, b) => a - b), h = v.length >> 1;
  return { won: v.length % 2 ? v[h] : (v[h - 1] + v[h]) / 2, k: v.length, lo: v[0], hi: v[v.length - 1] };
}
/* 화면과 조건에 쓸 실거래: 고른 평수 → 고른 가격에 맞는 면적 중 거래가 가장 많은 것 */
function deal(c) {
  let l = TR.get(c.id); if (!l || nsOf(c)) return null;   // 임대 단지의 거래는 건물째 넘긴 것이라 가격으로 쓰지 않는다
  if (P.fl.py) { l = l.filter((t) => inPy(pyT(c.id, t))); if (!l.length) return null; }
  l = l.map((t) => ({ t, m2: t[0], n: t[1], ...rep(t) }));
  const r = P.fl.price, ok = r ? l.filter((t) => rgHas(r, t.won / 10000)) : l, gap = (t) => (t.won / 10000 < r[0] ? r[0] - t.won / 10000 : t.won / 10000 - r[1]);   // 맞는 면적이 없으면 고른 가격에 가장 가까운 면적
  return { ...(ok[0] || l.reduce((a, b) => (gap(b) < gap(a) ? b : a))), over: !ok.length };
}
/* 견줄 때 쓰는 가격(만원)과 전용 평당가. 직접 적은 가격이 먼저다. 모르면 0. 공급면적은 모르는 단지가 있어 줄을 세울 때는 쓰지 않는다 */
function cost(c) {
  const i = info(c.id), p = parseFloat(i.p), own = p && i.m && typeOf(c.id, i.m), t = p ? null : deal(c);
  if (p) return { won: p * 10000, per: own ? p * 10000 * PY / midM2(own) : i.a ? p * 10000 * 1.33 / i.a : 0 };   // 공급 평수만 적은 예전 기록은 전용으로 어림해 바꾼다
  return t ? { won: t.won, per: t.won * PY / midM2(t.t) } : { won: 0, per: 0 };
}
const CNT = new Map();               // '단지|항목|거리' -> 개수, -1 은 실패. 저장하지 않는다
const CAP = 45, FULL = new Set();    // 카카오가 한 분류에서 알려 주는 최대 개수, 그 한도에 걸린 항목
const cntT = (c, k) => { const v = CNT.get(cid(c, k)); return v ? v.toLocaleString() + '곳' + (FULL.has(cid(c, k)) ? ' 이상' : '') : '지도 자료에 없음 (0곳)'; };
const cid = (c, k) => c.id + '|' + k + '|' + radOf(k);
/* undefined: 아직, null: 못 받음 */
function val(c, k) {
  if (D[k].k === 'w') return P.work ? dist(c, P.work) / 1000 : undefined;
  if (D[k].k === 'n') { const v = CNT.get(cid(c, k)); return v === -1 ? null : v; }
  return c[k];
}
function score(c, k) {
  const d = D[k], v = val(c, k);
  if (v == null) return null;
  if (d.k === 'n') { const l = limOf(k); return Math.round(v < l ? 80 * v / l : 100 - 20 * l / v); }   // 정한 개수를 채우면 80점, 그 뒤로는 천천히 100점에 가까워진다
  const s = 100 * (d.z - v) / (d.z - d.a) + (k === 'pk' && c.big ? 20 : 0);
  return Math.round(Math.max(0, Math.min(100, s)));
}
function ev(c, k) {
  const v = val(c, k);
  if (v === undefined) return K.on ? '카카오에서 받는 중이에요' : '카카오 지도를 켜면 받아 와요';
  if (v === null) return '연결이 끊겨 못 받았어요. 총점에는 넣지 않았어요';
  switch (D[k].k) {
    case 'w': return `${P.work.n}까지 직선 ${v.toFixed(1)}km`;
    case 's': return `단지 안팎 길의 평균 경사 ${v}% (참고용)`;
    case 'q': return `${c.quK ? '지상 철길' : '큰길'}까지 단지 경계에서 직선 ${m(v)}`;
    case 'n': return `직선 ${m(radOf(k))} 안 ${cntT(c, k)} · 기준 ${limOf(k)}곳`;
  }
  if (k === 'st') return `${c.stN} 직선 ${m(v)}`;
  if (k === 'sc') return `${c.scN} 직선 ${m(v)}`;
  if (k === 'pk') return `${c.pkN} ${v ? '직선 ' + m(v) : '바로 옆'}${c.big ? ' · 800m 안에 큰 공원 있음' : ''}`;
  return `가장 가까운 정류장 직선 ${m(v)}`;
}
function limT(k) {
  const l = limOf(k);
  return { d: `직선 ${m(l)} 이내`, w: `직선 ${l}km 이내`, s: `경사 ${l}% 이하`, q: `큰길에서 직선 ${l}m 이상`, n: `직선 ${m(radOf(k))} 안 ${l}곳 이상` }[D[k].k];
}
function evalC(c) {
  const keys = on(), i = info(c.id), f = P.fl; let hold = '', sum = 0, w = 0, wait = 0; const rows = [], off = [], no = (v, l) => off.push([v, l]);   // off: 기준을 벗어난 항목의 [값, 기준]
  for (const k of keys) {
    const s = score(c, k), v = val(c, k);
    if (s !== null) { sum += s * P.lv[k]; w += P.lv[k]; rows.push({ k, s }); } else if (v === undefined) wait++;
    if (P.lv[k] === 3) {
      const l = limOf(k);
      if (s === null) hold = hold || D[k].s + (v === null ? ' 자료 없음' : K.on ? ' 세는 중' : ' 확인 전');
      else if ('qn'.includes(D[k].k) ? v < l : v > l) no(`${D[k].s === '평지' ? '경사' : k === 'qu' ? '큰길' : D[k].s} ${{ s: v + '%', w: v.toFixed(1) + 'km', n: v + '곳' }[D[k].k] || m(v)}`, `${{ s: l + '%', w: l + 'km', n: l + '곳' }[D[k].k] || m(l)} ${'qn'.includes(D[k].k) ? '이상' : '이하'}`);
    }
  }
  const p = parseFloat(i.p), a = parseFloat(i.a) || (p && i.m ? (typeOf(c.id, i.m) ? pyT(c.id, typeOf(c.id, i.m)) : pyOf(+i.m)) : 0), hh = hhOf(c), yr = yrOf(c), un = [], t = deal(c);
  if (f.price) { if (!p) { if (!t) un.push('가격'); else if (t.over) no(`실거래 ${eok(t.won)}`, rgText('price', f.price)); } else if (!rgHas(f.price, p)) no(`가격 ${p}억`, rgText('price', f.price)); }
  if (f.py) { if (!a) { if (!t) un.push('평수'); } else if (!f.py.some((x) => a >= x[0] && a < x[1])) no(`${a}평`, pyText(f.py)); }
  if (f.hh) { if (!hh) un.push('세대수'); else if (!rgHas(f.hh, hh)) no(`${hh.toLocaleString()}세대`, rgText('hh', f.hh)); }
  if (f.yr) { if (!yr) un.push('준공연도'); else if (!rgHas(f.yr, yr)) no(`${yr}년`, rgText('yr', f.yr)); }
  const ns = nsOf(c), my = !ns && !!P.no[c.id]; if (ns || my) off.length = 0;
  const out = ns ? ns[0] : my ? '추천에서 뺀 단지예요' : off.map(([v, l]) => `${v} (기준 ${l})`).join(', ');
  /* ask: 고른 집 조건에 맞는지 모르는 단지. 자료 자체를 안 받은 항목은 모든 단지가 모르므로 여기서 따지지 않는다 */
  const ask = out ? '' : un.filter((x) => (x === '가격' || x === '평수' ? TX || !trBusy.size : IX.reb)).join('·');
  return { c, out, ns: !!ns, no: my, why: ns ? ns[0] : my ? '뺀 단지' : off.length ? off[0][0] : '', hold: out ? '' : hold, ask, s: w ? Math.round(sum / w) : null, rows, n: rows.length, N: keys.length, wait, un };
}
const fits = (r) => !r.out && !r.hold && !r.ask;   // 고른 조건에 맞는 것을 모두 확인한 단지
const tone = (s) => (s == null ? 't0' : s >= 75 ? 't3' : s >= 55 ? 't2' : 't1');
const outN = (r) => (r.ns ? '매매 불가' : r.no ? '내가 뺌' : '조건 밖');
/* 이름표와 카드에 넣을 점수 칸 */
function badge(r) {
  if (r.out) return [outN(r), 't0 no'];           // 순위에 없는 점수를 보여 주면 추천 단지와 헷갈린다
  if (!r.N) return r.ask ? ['?', 'tq'] : null;
  if (r.wait && K.on) return ['…', 't0'];
  if (r.hold) return ['?', 't0'];
  return r.s === null ? ['-', 't0'] : r.ask ? [r.s + '?', 'tq'] : [r.s, tone(r.s)];
}
/* 경사: 단지 화면과 지도의 경사 보기가 같은 구분을 쓴다 */
const HILL = [['h1', 3, '거의 평지'], ['h2', 6, '조금 비탈'], ['h3', INF, '언덕']];
const hill = (c) => HILL.find((x) => c.sl <= x[1]);
const mark = (r) => (S.hill ? [r.c.sl + '%', hill(r.c)[0]] : badge(r));
function basic(c) {
  const hh = hhOf(c), yr = yrOf(c), a = [];
  if (hh) a.push(hh.toLocaleString() + '세대'); else if (c.bd) a.push(c.bd + '개 동');
  if (yr) a.push(yr + '년');
  return a.join(' · ') || c.stN + ' ' + m(c.st);
}
/* 목록과 이름표에 넣는 가격 한 줄. 직접 적은 매물 가격이 먼저다 */
function priceT(id, short) {
  const i = info(id), c = AP.get(id), t = !i.p && c && deal(c), z = (x) => (short ? `${x[0]}㎡` : `전용 ${m2T(x)}`);
  if (t) return `${short ? '' : '실거래 '}${eok(t.won)} · ${z(t.t)}`;
  const own = i.m && typeOf(id, i.m); return [i.p ? `${short ? '' : '매물 '}${i.p}억` : '', own ? z(own) : i.a ? i.a + '평' : ''].filter(Boolean).join(' · ');
}
/* 그 가격과 같은 면적에서 가장 최근에 계약한 거래 */
const lastT = (c) => { const i = info(c.id), t = i.p ? i.m && typeOf(c.id, i.m) : (deal(c) || {}).t; return t ? `최근 계약 ${dayT(t[2][0])} · ${eok(t[2][1])} · ${t[2][2]}층` : ''; };
const houseL = () => Object.keys(FL).filter((k) => P.fl[k]).map((k) => (k === 'py' ? pyText(P.fl.py) : rgText(k, P.fl[k])));
const wantL = () => on().map((k) => (P.lv[k] === 3 ? D[k].s + ' ' + limT(k).replace(/^(직선|경사|큰길에서 직선) /, '') : D[k].s));
/* 위쪽 막대에 넣는 짧은 요약. 다 적으면 두 줄이 넘어 읽기 어렵다 */
function condText() {
  const a = [...houseL(), ...wantL()];
  return a.length > 4 ? a.slice(0, 3).join(', ') + ` 외 ${a.length - 3}개` : a.join(', ');
}
const nCond = () => on().length + Object.values(P.fl).filter(Boolean).length;

/* ---------- 카카오 ---------- */
const K = { on: false, state: '', map: null, places: null, aim: null, size: '' };
let q = [], run = 0, bad = 0;
function kakaoStart() {
  const key = read(KK);
  if (!key || K.on || K.state === 'load') return;
  K.state = 'load'; drawNoMap();
  const s = document.createElement('script');
  const fail = (why) => { clearTimeout(t); s.remove(); K.state = why; drawNoMap(); drawMap(); };
  const t = setTimeout(() => fail('slow'), 15000);
  s.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${encodeURIComponent(key)}&libraries=services&autoload=false`;
  s.onerror = () => fail(navigator.onLine === false ? 'slow' : 'key');
  s.onload = () => {
    if (!window.kakao || !kakao.maps) return fail('key');
    kakao.maps.load(() => { if (K.state !== 'load') return; clearTimeout(t); K.state = ''; K.on = true; K.places = new kakao.maps.services.Places(); drawNoMap(); if (S.view === 'map') { openMap(); if (S.want && !S.over) openPick(); } else { draw(); fill(); } });
  };
  document.head.append(s);
}
/* 시설 개수: 화면에 보이는 단지부터 몇 건씩 나눠 받는다 */
function need(list) {
  if (!K.on) return;
  const keys = on().filter((k) => D[k].k === 'n'), had = new Set(q.map((x) => x.id));
  const add = [];
  for (const c of list) for (const k of keys) { const id = cid(c, k); if (!CNT.has(id) && !had.has(id) && !busy.has(id)) add.push({ id, k, c, r: radOf(k) }); }
  q = add.concat(q.filter((x) => P.lv[x.k] && x.r === radOf(x.k))).slice(0, 5000);      // 방금 본 곳이 먼저
  while (run < 5 && q.length) next();
}
const busy = new Set();
function one(c, src, radius) {
  return new Promise((ok, no) => {
    const t = setTimeout(() => no(new Error('time')), 8000);
    const cb = (_, st, pg) => { clearTimeout(t); const X = kakao.maps.services.Status; if (st === X.OK) ok(pg.totalCount); else if (st === X.ZERO_RESULT) ok(0); else no(new Error(st)); };
    const o = { location: new kakao.maps.LatLng(c.lat, c.lng), radius, size: 1 };
    try { src[0] === '?' ? K.places.keywordSearch(src.slice(1), cb, o) : K.places.categorySearch(src, cb, o); } catch (e) { clearTimeout(t); no(e); }
  });
}
async function next() {
  const x = q.shift(), id = x.id; run++; busy.add(id);
  try { const v = await Promise.all(D[x.k].src.map((s) => one(x.c, s, x.r))); CNT.set(id, v.reduce((a, b) => a + b, 0)); if (v.some((n) => n >= CAP)) FULL.add(id); bad = 0; }
  catch { CNT.set(id, -1); if (++bad >= 4) { q.forEach((y) => CNT.set(y.id, -1)); q = []; } }
  run--; busy.delete(id);
  soon(); if (q.length) next();
}
function retry() { for (const [k, v] of CNT) if (v === -1) CNT.delete(k); bad = 0; need(S.view !== 'map' ? pool() : visible().concat(pool())); draw(); }
/* 손가락으로 밀거나 밀던 힘으로 움직이는 동안 화면을 새로 그리면 그 자리에서 멈춘다. 뒤늦게 온 자료는 움직임이 끝난 뒤에 그린다.
   앱이 스스로 옮긴 자리는 치지 않는다: 손을 댄 뒤 이어지는 움직임만 본다 */
const MV = { down: false, at: 0, ch: false }, moving = () => { const d = Date.now() - MV.at; return MV.ch || d < (MV.down ? 5000 : 250); };
for (const t of ['touchstart', 'touchmove', 'touchend', 'touchcancel', 'wheel']) document.addEventListener(t, (e) => { if (e.touches) MV.down = e.touches.length > 0; MV.at = Date.now(); }, { capture: true, passive: true });
document.addEventListener('scroll', () => { if (moving()) MV.at = Date.now(); }, { capture: true, passive: true });
const still = (f) => { if (moving()) setTimeout(still, 120, f); else f(); };
let soonT = 0;
const soon = () => { if (!soonT) soonT = setTimeout(function go() {
  if ((S.view !== 'map' || S.over) && moving()) { soonT = setTimeout(go, 120); return; }
  soonT = 0; if (S.view === 'map') drawMap(); else if (S.view === 'rank' || S.view === 'home' || S.view === 'cmp' || S.view === 'news') drawScreen(true); else drawLive(); if (S.over === 'detail' && S.tab === 0) drawOver(true);
}, 250); };

/* ---------- 지도 ---------- */
const LAB = new Map();               // 화면에 올라간 이름표
const NAMES = 5, DONGS = 7;          // 이 단계까지 단지 이름, 동 묶음. 그보다 멀면 구 묶음
/* 카카오는 지도 칸이 숨겨져 있거나 크기가 바뀐 줄 모르면 엉뚱한 자리를 가운데로 잡는다.
   그래서 옮길 곳(K.aim)을 적어 두고, 칸이 보일 때 크기를 다시 재게 한 다음 가운데를 맞춘다. 손으로 지도를 움직이면 K.aim 은 지운다 */
function place() {
  const e = $('#map'), w = e.clientWidth, h = e.clientHeight; if (!K.map || !w || !h) return;
  const a = K.aim, c = K.map.getCenter(); K.size = w + 'x' + h; K.map.relayout();
  if (!a) return K.map.setCenter(c);
  if (K.map.getLevel() !== a.z) K.map.setLevel(a.z);
  const t = $('#topbar').getBoundingClientRect(), up = a.sel && t.height ? (t.bottom - e.getBoundingClientRect().top) / 2 : 0;   // 고른 단지는 위쪽 검색 상자에 가리지 않는 자리의 가운데로. 3단계에서 1px 이 1m
  K.map.setCenter(new kakao.maps.LatLng(a.lat + up * 2 ** (a.z - 3) / 111000, a.lng));
}
function moveTo(lat, lng, z, sel = false) { K.aim = { lat, lng, z, sel }; place(); }
function openMap() {
  if (!IX || !K.on) return;
  $('#mapview').hidden = false;
  if (!K.map) {
    const a = K.aim || P.last || { lat: 37.4995, lng: 127.063, z: 4 };
    K.map = new kakao.maps.Map($('#map'), { center: new kakao.maps.LatLng(a.lat, a.lng), level: a.z });
    K.map.setMaxLevel(12);
    kakao.maps.event.addListener(K.map, 'idle', idle);
    kakao.maps.event.addListener(K.map, 'click', (e) => tapMap(e.latLng));
    for (const t of ['pointerdown', 'wheel']) $('#map').addEventListener(t, () => { K.aim = null; }, { capture: true, passive: true });
    new ResizeObserver(() => { const e = $('#map'); if (S.view === 'map' && e.clientHeight && K.size !== e.clientWidth + 'x' + e.clientHeight) { place(); idle(); } }).observe($('#map'));
  }
  place();
  if (S.move && !S.pick && !S.pin && picks().length) { S.move = false; if (picks().length > 1) return showPicks(); return goArea(picks()[0]); }
  idle();
}
const bounds = (pad) => { const b = K.map.getBounds(), s = b.getSouthWest(), n = b.getNorthEast(), h = (n.getLat() - s.getLat()) * pad, w = (n.getLng() - s.getLng()) * pad; return [s.getLat() - h, s.getLng() - w, n.getLat() + h, n.getLng() + w]; };
const hit = (b, lat, lng) => lat > b[0] && lat < b[2] && lng > b[1] && lng < b[3];
/* 지금 지도에 무엇을 그릴지: 단지, 동, 구 */
const tier = () => { const z = K.map.getLevel(); return z <= NAMES && !S.pick ? 'apt' : z <= DONGS || S.fg >= 0 ? 'dong' : 'gu'; };
const seeGu = () => { const b = bounds(0); return IX.gu.map((_, i) => i).filter((i) => cross(IX.gu[i].b, b)); };
const dongGu = () => (K.map.getLevel() <= DONGS ? seeGu() : S.fg >= 0 ? [S.fg] : []);
function fitTo(b, pad) { K.aim = null; K.map.setBounds(new kakao.maps.LatLngBounds(new kakao.maps.LatLng(b[0], b[1]), new kakao.maps.LatLng(b[2], b[3])), ...pad); }
const PAD = () => [$('#topbar').offsetHeight + 14, 8, 8, 8];
/* 구 하나에 맞춘다. 넓은 군은 멀리서 보게 되지만 그 구의 동은 계속 보여 준다 */
function focusGu(i) {
  S.fg = i; S.sido = IX.gu[i].sido === '서울' ? 0 : 1; S.fit = Date.now();
  fitTo(IX.gu[i].b, PAD()); S.fz = K.map.getLevel(); idle();
}
function focusAll(pred) {
  S.fg = -1; S.fit = S.fz = 0; const l = IX.gu.filter(pred); if (!l.length) return;
  fitTo([Math.min(...l.map((g) => g.b[0])), Math.min(...l.map((g) => g.b[1])), Math.max(...l.map((g) => g.b[2])), Math.max(...l.map((g) => g.b[3]))], [$('#topbar').offsetHeight, 0, 0, 0]); idle();
}
let tapped = 0;
function tapMap(p) {
  if (S.lay) { tapped = Date.now(); return ACT.lay(); }      // 펼친 설정을 닫으려고 누른 것
  if (S.pin) { S.pin.at = { lat: +p.getLat().toFixed(5), lng: +p.getLng().toFixed(5) }; return drawMap(); }
  if (!IX || Date.now() - tapped < 250) return;             // 경계와 지도가 함께 알려 줄 때 한 번만
  tapped = Date.now();
  const la = p.getLat(), ln = p.getLng(), t = tier();
  if (t === 'apt') { if (S.sel) { S.sel = ''; drawMap(); } return; }
  const g = guAt(la, ln);
  if (t === 'dong') {
    const a = dongAt(la, ln);
    if (a && dongGu().includes(+a.split(':')[0])) return S.pick ? (pickFlip(a), drawMap()) : goArea(a);
    if (g >= 0 && !dongGu().includes(g)) return focusGu(g);
    return say(g >= 0 ? '이곳에는 담긴 아파트가 없어요' : '서울과 경기도만 볼 수 있어요');
  }
  const near = K.map.getLevel() < 10 && !S.pick ? dongAt(la, ln) : ''; if (picked(near)) return goArea(near);
  if (g >= 0) return K.map.getLevel() > 10 && IX.gu[g].sido === '서울' ? focusAll((x) => x.sido === '서울') : focusGu(g);
  say('서울과 경기도만 볼 수 있어요');
}
function openPick() {
  if (!K.on || !IX) return openReg();
  S.want = false; S.over = ''; S.sel = ''; S.pin = null; S.pick = true; S.view = 'map'; S.fg = -1;
  draw(); openMap();
  S.prev = P.last && { ...P.last };
  const a = areaOf(S.area) || areaOf(picks()[0]);
  if (a) focusGu(a.g); else focusAll((g) => g.sido === '서울');
}
/* 고르기를 끝내고 고른 곳이 다 보이게 한다 */
function endPick(show) {
  if (S.ask) { S.pick = false; S.fg = -1; return show ? askNext() : ask(1, S.ask.one); }
  S.pick = false; S.fg = -1; draw(); place();
  const l = picks();
  if (show && l.length === 1) return goArea(l[0]);
  if (show && l.length) return showPicks();
  const b = S.prev; if (b) moveTo(b.lat, b.lng, b.z);
  idle();
}
async function showPicks() {
  const l = picks(); await Promise.allSettled([...new Set(l.map((a) => +a.split(':')[0]))].map(loadBd));
  const la = [], ln = [];
  for (const a of l) { const x = areaOf(a), d = (BD.get(x.g) || {})[x.d]; la.push(x.lat); ln.push(x.lng); if (d) for (const r of d[3]) r.forEach((v, i) => (i % 2 ? ln : la).push(v)); }
  fitTo([Math.min(...la), Math.min(...ln), Math.max(...la), Math.max(...ln)], [$('#topbar').offsetHeight + 14, 20, 20, 20]);
  const g = new Set(l.map((a) => a.split(':')[0])); if (g.size === 1) { S.fg = +[...g][0]; S.fz = K.map.getLevel(); S.fit = Date.now(); }
  idle();
}
function visible() {
  if (!K.map || tier() !== 'apt') return [];
  const b = bounds(.12), r = [];
  for (const [i, l] of GU) if (cross(IX.gu[i].b, b)) for (const c of l) if (hit(b, c.lat, c.lng)) r.push(c);
  return r;
}
const cross = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
async function idle() {
  const z = K.map.getLevel(), ce = K.map.getCenter(), at = { lat: ce.getLat(), lng: ce.getLng() };
  if (S.fg >= 0 && Date.now() - S.fit < 800) S.fz = z;              // 방금 맞춘 구는 지도가 자리 잡을 때까지 그대로 둔다
  else if (z <= DONGS) { S.fg = z > NAMES || S.pick ? guAt(at.lat, at.lng) : -1; S.fz = DONGS; }
  else if (S.fg >= 0) { const f = IX.gu[S.fg].b; if (z > S.fz || !hit(f, at.lat, at.lng)) S.fg = -1; }
  if (S.fg >= 0 && S.pick) S.sido = IX.gu[S.fg].sido === '서울' ? 0 : 1;
  const nb = [...new Set([...(tier() === 'dong' ? dongGu() : []), ...picks().map((a) => +a.split(':')[0]).filter((i) => cross(IX.gu[i].b, bounds(0)))])].filter((i) => !BD.has(i));
  if (nb.length) Promise.allSettled(nb.map(loadBd)).then(() => { if (S.view === 'map') drawMap(); });
  if (S.pick) return drawMap();
  if (z <= NAMES) {
    const b = bounds(.12), miss = IX.gu.map((g, i) => i).filter((i) => cross(IX.gu[i].b, b) && !GU.has(i));
    if (miss.length) {
      drawMap();
      const r = await Promise.allSettled(miss.map(loadGu));
      S.err = r.some((x) => x.status === 'rejected') ? '단지 자료를 못 받았어요' : '';
      const c2 = K.map.getCenter(); if (c2.getLat() !== at.lat || c2.getLng() !== at.lng || K.map.getLevel() !== z) return;   // 그사이 지도가 움직였으면 다음 idle 이 처리
    }
    if (!S.pin) {
      let best = null, bd = 1500;
      for (const c of visible()) { const d = dist(c, at); if (d < bd) { bd = d; best = c; } }
      const sc = AP.get(S.sel);
      if (sc) setArea(sc.area); else if (best) setArea(best.area);
    }
    if (!S.pin && picks().length) { await loadPool(); need(pool()); }
    if (!S.pin) { need(inArea(S.area)); need(visible().sort((x, y) => dist(x, at) - dist(y, at))); }
  }
  else if (!S.pin && picks().length) { await loadPool(); need(pool()); }
  if (!S.pin) { P.last = { ...rough(at), z, area: areaKey(S.area) }; save(); }
  drawMap();
}
/* 마지막에 본 자리는 100m 남짓으로 뭉뚱그려 남긴다. 카카오에서 찾은 곳의 좌표가 그대로 저장되지 않게 한다 */
const rough = (p) => ({ lat: +p.lat.toFixed(3), lng: +p.lng.toFixed(3) });
function setArea(a) {
  if (!areaOf(a)) return;
  if (a === S.area) return;
  S.area = a; S.top = null; S.more = 30;
  const k = areaKey(a); P.recent = [k, ...P.recent.filter((x) => x !== k)].slice(0, 5); save();
}
/* 곳으로 가기. 지도가 없어도 동네 추천은 볼 수 있게 자료는 받는다 */
async function goTo(lat, lng, z, o = {}) {
  leave(); S.from = o.from || '';
  S.over = ''; S.move = false; S.view = o.view || 'map'; S.sel = o.sel || ''; S.pick = false; S.fg = -1;
  P.last = { ...rough({ lat, lng }), z, area: '' };
  if (o.area) { setArea(o.area); P.last.area = areaKey(o.area); }
  save();
  K.aim = { lat, lng, z, sel: !!o.sel };
  draw();
  if (S.view === 'map') openMap();      // 지도 칸이 화면에 나온 뒤에 옮긴다
  if (o.area && !K.on) { try { await loadGu(+o.area.split(':')[0]); S.err = ''; } catch { S.err = '단지 자료를 못 받았어요'; } draw(); }
}
const goArea = (a) => { const x = areaOf(a); if (x) goTo(x.lat, x.lng, 4, { area: a }); };
async function goApt(id, gu) { try { await loadGu(gu); } catch { return say('단지 자료를 못 받았어요. 연결을 확인해 주세요'); } const c = AP.get(id); if (c) goTo(c.lat, c.lng, 3, { area: c.area, sel: c.id }); }

function put(key, lat, lng, cls, html, aria, z, act, arg) {
  let o = LAB.get(key);
  if (o && (o.lat !== lat || o.lng !== lng)) { o.ov.setMap(null); LAB.delete(key); o = null; }
  if (!o) {
    const el = document.createElement('button'); el.type = 'button'; el.dataset.act = act; el.dataset.v = arg;
    /* 카카오는 이름표를 올릴 때의 크기로 자리를 잡아서, 누른 뒤 커지면 옆으로 밀린다. 크기가 0인 상자에 담고 가운데 맞춤은 CSS 로 한다 */
    const box = document.createElement('div'); box.className = 'at' + (act === 'lab' || act === 'wpin' ? ' up' : ''); box.append(el);
    o = { el, h: '', lat, lng, ov: new kakao.maps.CustomOverlay({ position: new kakao.maps.LatLng(lat, lng), content: box, xAnchor: 0, yAnchor: 0, clickable: true, zIndex: z }) };
    o.ov.setMap(K.map); LAB.set(key, o);
  }
  if (o.h !== html) { o.el.innerHTML = o.h = html; }
  if (o.el.className !== cls) o.el.className = cls;
  if (o.a !== aria) o.el.setAttribute('aria-label', o.a = aria);
  if (o.z !== z) o.ov.setZIndex(o.z = z);
  o.live = true;
}
function drawLabels() {
  if (!K.map) return;
  for (const o of LAB.values()) o.live = false;
  const z = K.map.getLevel(), b = bounds(.12), F = P.big ? BIG : 1;
  if (S.pin) { const a = S.pin.at; if (a) put('wpin', a.lat, a.lng, 'wpin', '<b>직장</b><i></i>', '직장 위치', 9, 'wpin', ''); }   // 직장을 고르는 동안에는 이름표를 치운다
  else if (tier() !== 'apt') {
    const pr = K.map.getProjection(), box = [], l = [], gu = tier() === 'gu', far = z >= 10;
    const top = S.pick || !nCond() || z > 8 ? [] : ranking().ok.filter((r) => r.s !== null && !r.wait && !r.ask).slice(0, 10);
    for (const r of top) {                                         // 멀리서도 관심지역의 상위 단지는 점수로 보여 준다
      const p = pr.containerPointFromCoords(new kakao.maps.LatLng(r.c.lat, r.c.lng)), w = (S.hill ? 24 : 17) * F, q = { l: p.x - w, r: p.x + w, t: p.y - 27 * F, b: p.y }, sel = r.c.id === S.sel;
      if (!sel && box.some((o) => over(q, o))) continue;
      const bg = mark(r); box.push(q); put(r.c.id, r.c.lat, r.c.lng, 'lb small' + (sel ? ' sel' : ''), `<span class="c"><span class="sc ${bg[1]}">${bg[0]}</span></span>`, `${r.c.n} ${r.s}점${S.hill ? ` 경사 ${r.c.sl}%` : ''}`, sel ? 9 : 5, 'lab', r.c.id);
    }
    if (gu) {
      const grp = new Map();                                       // 아주 멀면 시 단위로, 서울은 하나로
      IX.gu.forEach((g, i) => {
        const n = far && g.city ? g.city : z > 10 && g.sido === '서울' ? '서울' : g.n, k = far && g.city ? g.city : n === '서울' ? n : i, o = grp.get(k);
        const on = guAreas(i).filter(picked).length;
        if (o) { o.k += g.k; o.on += on; o.la += g.p[0]; o.ln += g.p[1]; o.c++; } else grp.set(k, { n, k: g.k, on, la: g.p[0], ln: g.p[1], c: 1, v: typeof k === 'number' ? 'g' + k : 'c' + k });
      });
      if (!far) for (const a of picks()) { const x = areaOf(a), e = (BD.get(x.g) || {})[x.d]; l.push({ n: x.n, k: 1e4 + x.k, on: 1, la: e ? e[0] : x.lat, ln: e ? e[1] : x.lng, v: 'd' + a }); }
      for (const o of grp.values()) l.push({ ...o, n: far && o.n.length > 2 ? o.n.replace(/[시군구]$/, '') : o.n, la: o.la / o.c, ln: o.ln / o.c });
    } else for (const i of dongGu()) IX.gu[i].d.forEach((d, j) => { const e = (BD.get(i) || {})[j]; l.push({ n: d[0], k: d[1], on: picked(i + ':' + j) ? 1 : 0, la: e ? e[0] : d[2], ln: e ? e[1] : d[3], v: 'd' + i + ':' + j }); });
    l.sort((x, y) => !!y.on - !!x.on || y.k - x.k);
    for (const o of l) {                                           // 겹치면 이름만, 그래도 겹치면 뺀다. 이름이 없어도 경계를 누를 수 있다
      if (!hit(b, o.la, o.ln)) continue;
      const p = pr.containerPointFromCoords(new kakao.maps.LatLng(o.la, o.ln)), at = (w, h) => ({ l: p.x - w * F, r: p.x + w * F, t: p.y - h * F, b: p.y + h * F });
      const wide = at(Math.max(o.n.length * 7, 28) + 12, 22), slim = at(o.n.length * 6 + 6, 11), free = (r) => !box.some((x) => over(r, x));
      const full = !S.pick && !far && o.k < 1e4 && free(wide); if (!full && !free(slim)) continue;
      box.push(full ? wide : slim);
      put(o.v, o.la, o.ln, 'cl' + (full ? '' : ' slim') + (o.on ? ' on' : ''), `<b>${esc(o.n)}</b>${full ? `단지 ${o.k}곳` : ''}`, `${o.n} 단지 ${o.k % 1e4}곳${o.on ? ', 관심지역에 담김' : ''}`, 4, 'spot', o.v);
    }
  } else {
    const pr = K.map.getProjection(), placed = [];
    const see = visible().map((c) => ({ ...evalC(c), p: pr.containerPointFromCoords(new kakao.maps.LatLng(c.lat, c.lng)) }));
    const rk = (r) => (r.c.id === S.sel ? 1e5 : r.out ? -1e3 : (P.fav[r.c.id] ? 200 : 0) + (r.s ?? 0) + Math.min(r.c.bd, 60) / 2 - (r.ask ? 100 : 0));
    see.sort((x, y) => rk(y) - rk(x));
    let small = 0;
    for (const r of see) {
      const { c, p } = r, sel = c.id === S.sel, bg = mark(r), i = info(c.id), out = r.out && !sel && !S.hill;   // 경사를 볼 때는 조건 밖 단지도 경사를 보여 준다
      if (S.only && out) continue;
      const miss = !r.ask || S.hill ? '' : r.un.length > 2 ? '확인 필요' : r.ask + ' 모름', pt = i.p || !i.a ? priceT(c.id, true) : '', w = (Math.max(Math.min(118, c.s.length * 12), miss.length * 10) + (S.hill ? 60 : bg ? 46 : 16)) * F, h = (pt ? 60 : 45) * F;
      const box = { l: p.x - w / 2, r: p.x + w / 2, t: p.y - h, b: p.y }, sw = (S.hill ? 24 : 17) * F, spot = { l: p.x - sw, r: p.x + sw, t: p.y - 27 * F, b: p.y };
      const full = sel || (!out && !placed.some((o) => over(box, o)));
      const nm = z <= 3 ? c.s : '', rw = Math.max(r.why.length * 5.5 + 8, Math.min(59, nm.length * 6) + 8) * F, tip = { l: p.x - rw, r: p.x + rw, t: p.y - (nm ? 43 : 27) * F, b: p.y }, tell = out && !placed.some((o) => over(tip, o));   // 자리가 있으면 × 대신 빠진 까닭을 적는다
      placed.push(full ? box : tell ? tip : spot);
      let cls, html;
      if (full) { cls = 'lb' + (sel ? ' sel' : ''); html = `<span class="c">${bg ? `<span class="sc ${bg[1]}">${bg[0]}</span>` : ''}<span class="x"><b>${esc(c.s)}</b>${miss ? `<u>${esc(miss)}</u>` : esc(basic(c))}${pt ? `<em>${esc(pt)}</em>` : ''}</span></span>`; }
      else if (out) { cls = 'lb out'; html = `<span class="c">${tell ? (nm ? `<b>${esc(nm)}</b>` : '') + esc(r.why) : '×'}</span>`; }
      else { small++; cls = 'lb ' + (bg ? 'small' : 'dot'); html = `<span class="c">${bg ? `<span class="sc ${bg[1]}">${bg[0]}</span>` : ''}</span>`; }
      if (S.hill && r.out && !sel) cls += ' fade'; else if (r.ask && !S.hill) cls += ' ask';
      put(c.id, c.lat, c.lng, cls, html, `${c.n} ${basic(c)}${S.hill ? ` 경사 ${c.sl}%` : ''}${r.out ? ` ${outN(r)}, ${r.why}` : (r.s !== null ? ` ${r.s}점` : '') + (r.ask ? ` 확인 필요, ${r.ask} 모름` : '')}`, sel ? 9 : full ? 5 : tell ? 2 : out ? 1 : 3, 'lab', c.id);
    }
    drawLabels.small = small;
  }
  drawShapes();
  for (const [k, o] of LAB) if (!o.live) { o.ov.setMap(null); LAB.delete(k); }
}
/* 구와 동 경계. 담은 동은 색을 채운다 */
const SH = new Map();
function drawShapes() {
  for (const o of SH.values()) o.live = false;
  const pt = (r) => r.map((x) => new kakao.maps.LatLng(x[0], x[1])), pairs = (r) => { const l = []; for (let i = 0; i < r.length; i += 2) l.push(new kakao.maps.LatLng(r[i], r[i + 1])); return l; };
  const shape = (key, path, st) => {
    let o = SH.get(key); const k = JSON.stringify(st);
    if (!o) { const g = new kakao.maps.Polygon({ path: path(), strokeColor: '#1D3A8A', fillColor: '#1D3A8A', ...st }); g.setMap(K.map); kakao.maps.event.addListener(g, 'click', (e) => tapMap(e.latLng)); SH.set(key, o = { g, k }); }
    else if (o.k !== k) { o.g.setOptions(st); o.k = k; }
    o.live = true;
  };
  if (!S.pin) {
    const t = tier(), dg = new Set(t === 'dong' ? dongGu() : []);
    if (t !== 'apt') for (const i of seeGu()) { const n = guAreas(i).some(picked); shape('g' + i, () => pt(IX.gu[i].r), dg.has(i) ? { strokeWeight: 3, strokeOpacity: .7, strokeStyle: 'solid', fillOpacity: .01 } : { strokeWeight: 2, strokeOpacity: .55, strokeStyle: 'solid', fillOpacity: n ? .14 : .05 }); }
    const line = (i, j) => { const d = (BD.get(i) || {})[j], on = picked(i + ':' + j); if (!d || (t === 'apt' && !on)) return; shape('d' + i + ':' + j, () => d[3].map(pairs), { strokeWeight: on ? 3 : 1, strokeOpacity: on ? .9 : .55, strokeStyle: d[2] ? 'shortdash' : 'solid', fillOpacity: t === 'apt' ? .04 : on ? .32 : .03 }); };
    if (t === 'dong') for (const i of dg) for (const j in BD.get(i) || {}) line(i, j);
    for (const a of picks()) { const x = areaOf(a); if (!dg.has(x.g) && cross(IX.gu[x.g].b, bounds(0))) line(x.g, x.d); }
  }
  for (const [k, o] of SH) if (!o.live) { o.g.setMap(null); SH.delete(k); }
}
const over = (a, b) => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;

/* ---------- 화면 그리기 ---------- */
const ic = (p, z = 20) => `<svg aria-hidden="true" width="${z}" height="${z}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
const I = { ok: '<path d="M5 12l5 5 9-10"/>', search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l5 5"/>', plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>', loc: '<circle cx="12" cy="12" r="4"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>', home: '<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/>', star: '<path d="M12 3.5l2.7 5.6 6.1.8-4.5 4.2 1.1 6-5.4-3-5.4 3 1.1-6L3.200 9.900l6.100-.8z"/>', map: '<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14"/>', list: '<path d="M8 6h13M8 12h13M8 18h13M3.500 6h.01M3.500 12h.01M3.500 18h.01"/>', tool: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>', back: '<path d="M15 5l-7 7 7 7"/>', down: '<path d="M6 9l6 6 6-6"/>', up: '<path d="M6 15l6-6 6 6"/>', wide: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>', small: '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>', lay: '<path d="M12 4l9 5-9 5-9-5zM3 14l9 5 9-5"/>' };
const cbar = () => `<button class="cbar" data-act="view" data-v="cond"><span>${esc(condText()) || '고른 조건이 없어요'}${P.rework && P.lv.wk ? ' <b>직장을 다시 정해 주세요</b>' : ''}</span><b class="link">조건 바꾸기</b></button>`;
const closeB = `<button class="icon" data-act="close" aria-label="닫기">${ic(I.x, 22)}</button>`;

function draw() {
  drawNav(); drawScreen(); drawOver(); drawNoMap(); drawMap();
}
/* 크게 보기: 어느 화면이든 아래 메뉴와 제목 줄을 접는다. 접으면 메뉴 자리에 홈과 '메뉴 펴기'만 있는 얇은 줄이 남는다.
   지도는 고르는 중이거나 알릴 오류가 있으면 접지 않는다. 모양은 app.css 의 .fold */
const BIGV = ['map', 'rank', 'fav', 'cmp', 'news'];
const folded = () => S.wide && (S.over === 'detail' || (BIGV.includes(S.view) && !(S.view === 'map' && (!K.on || S.pick || S.pin || S.err))));
const setFold = () => { if ($('#app').classList.contains('fold') !== folded()) drawNav(); };
const wideB = () => `<button class="icon savb" data-act="wide" aria-label="${S.wide ? '메뉴 펴기' : '메뉴를 접고 크게 보기'}">${ic(S.wide ? I.small : I.wide, 20)}<small>${S.wide ? '작게' : '크게'}</small></button>`;
function drawNav() {
  const f = folded(); $('#app').classList.toggle('fold', f);
  if (f) { $('#nav').innerHTML = `<button data-act="view" data-v="home" aria-label="홈">${ic(I.home, 22)}</button><button data-act="wide">${ic(I.up, 18)}메뉴 펴기</button>`; return; }
  $('#nav').innerHTML = [['home', '홈', 'home'], ['map', '지도', 'map'], ['rank', '추천', 'list'], ['fav', '저장', 'star'], ['tools', '더보기', 'tool']].map(([v, t, i]) => {
    const a = S.view === v || (v === 'home' && ['cond', 'ask', 'news'].includes(S.view)) || (v === 'rank' && S.view === 'price') || (v === 'fav' && S.view === 'cmp');
    return `<button data-act="view" data-v="${v}"${a ? ' aria-current="page"' : ''}>${ic(I[i], 22)}${t}</button>`;
  }).join('');
}
/* 적는 중인 칸이 있으면 화면을 새로 그리지 않는다. 단추나 체크 칸에 초점이 남은 것은 적는 중이 아니다 */
function typing(q) { const f = document.activeElement; return $(q).contains(f) && f.matches('input:not([type=checkbox]),textarea,select'); }
/* 화면을 새로 그려도 방금 누른 단추에 초점을 돌려준다. 안 그러면 화면 읽기 기능과 키보드는 누를 때마다 맨 위로 돌아간다 */
function focusKey(e) { const f = document.activeElement; return f && f.dataset && f.dataset.act && e.contains(f) ? ['act', 'v', 'k'].filter((x) => f.dataset[x] !== undefined).map((x) => `[data-${x}="${CSS.escape(f.dataset[x])}"]`).join('') : ''; }
const refocus = (e, k) => { const f = k && e.querySelector(k); if (f) f.focus({ preventScroll: true }); };
/* 추천과 저장 목록은 다른 화면에 다녀와도 보던 자리에서 이어 본다. 조건이나 지역을 바꿨으면 처음부터 */
const SCR = {}, scrKey = () => JSON.stringify([nearKey(), S.sort]);
function leave() { const e = $('#screen'), b = e.querySelector('.body'); if (b && !e.hidden && ['rank', 'fav', 'news'].includes(S.view)) SCR[S.view] = { k: scrKey(), y: b.scrollTop, more: S.view === 'news' ? S.nn : S.more }; e.dataset.v = ''; }
const backTo = (v) => (SCR[v] && SCR[v].k === scrKey() ? SCR[v] : null);
/* quiet: 뒤늦게 온 자료 때문에 그릴 때. 보이는 내용이 그대로면 손대지 않는다 */
const HT = { s: '', o: '' };
function drawScreen(quiet) {
  setFold();
  const map = S.view === 'map'; $('#mapview').hidden = !map; $('#screen').hidden = map;
  if (map) return;
  if (S.view === 'price' && !S.top) { S.view = 'rank'; drawNav(); }      // 가격을 확인하던 중에 지역이나 조건이 바뀌면 확인할 목록이 없어진다
  const e = $('#screen'), b = e.querySelector('.body'), fk = focusKey(e), keep = b && e.dataset.v === S.view ? b.scrollTop : (backTo(S.view) || { y: 0 }).y;
  /* 더보기의 계산기에 적은 값은, 뒤늦게 온 자료가 화면을 다시 그려도 지워지지 않게 옮겨 적는다 */
  const was = S.view === 'tools' && e.dataset.v === 'tools' ? [...e.querySelectorAll('input[data-in]')].map((x) => [x.id, x.value]) : [];
  const h = { home: vHome, ask: vAsk, cond: vCond, rank: vRank, price: vPrice, fav: vFav, cmp: vCmp, news: vNews, tools: vTools }[S.view]();
  if (quiet === true && h === HT.s && e.dataset.v === S.view) return;
  const side = e.querySelector('.scopes')?.scrollLeft || 0; e.innerHTML = HT.s = h;
  const same = e.dataset.v === S.view; e.dataset.v = S.view; const n = e.querySelector('.body'); if (n) n.scrollTop = keep;
  const sc = S.view === 'cmp' && e.querySelector('.scopes'); if (sc) { const a = sc.querySelector('[aria-pressed=true]'); if (same) sc.scrollLeft = side; const x = a.offsetLeft - sc.offsetLeft; if (x < sc.scrollLeft || x + a.offsetWidth > sc.scrollLeft + sc.clientWidth) sc.scrollLeft = x - (sc.clientWidth - a.offsetWidth) / 2; }      // 비교의 넓이 줄: 옆으로 민 자리를 지키고, 고른 넓이는 늘 보이게 한다
  for (const [i, v] of was) $('#' + i).value = v;
  if (was.length) loan();
  refocus(e, fk);
}
const guideLink = '<a href="https://claude.ai/artifact/RBAdNAyaGhQj49GMZagaLg" target="_blank" rel="noopener">준비 안내</a>';
function keyForm() {
  return `<label class="fld">카카오 JavaScript 키<input id="key" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="여기에 붙여 넣기"></label>
<button class="btn pri" data-act="key">지도 켜기</button>
<p class="sub">카카오에 등록할 주소: <code>${esc(location.origin)}</code></p>
<p class="sub">키는 이 폰에만 저장돼요. 받는 방법은 ${guideLink}에 있어요.</p>`;
}
function drawNoMap() {
  const e = $('#nomap'); e.hidden = K.on; if (K.on) { e.innerHTML = ''; return; }
  if (e.contains(document.activeElement) && document.activeElement.id === 'key') return;
  const why = K.state === 'load' ? '<h2>지도를 불러오고 있어요</h2>'
    : K.state === 'slow' ? '<h2>지도에 연결하지 못했어요</h2><p class="sub">인터넷 연결을 확인하고 다시 눌러 주세요.</p><button class="btn pri" data-act="again">다시 연결</button>'
    : (K.state === 'key' ? `<h2>카카오가 이 키를 받아 주지 않았어요</h2><ol class="sub"><li>REST API 키가 아니라 <b>JavaScript 키</b>인지</li><li>카카오 개발자 사이트의 JavaScript SDK 도메인에 <code>${esc(location.origin)}</code> 이 있는지</li><li>카카오맵 사용 설정이 켜져 있는지 확인해 주세요.</li></ol>` : '<h2>카카오맵을 한 번만 연결하면 돼요</h2>') + keyForm();
  e.innerHTML = `<div class="box">${why}</div>`;
}
const markKey = () => `<div class="hkey mkey"><span><i class="t3"></i>잘 맞음</span><span><i class="t2"></i>보통</span><span><i class="t1"></i>아쉬움</span><span><i class="dash"></i>점선: 조건에 안 맞거나 자료가 없음</span><button class="link" data-act="key0">알겠어요</button></div>`;
const hillKey = () => `<div class="hkey">${tier() === 'apt' ? '<b>단지 길 경사</b>' + HILL.map(([c, l, t], i) => `<span><i class="${c}"></i>${t} ${i < 2 ? `~${l}%` : `${HILL[1][1]}% 넘음`}</span>`).join('') : '확대하면 단지마다 경사(%)가 보여요'}</div>`;
/* 지도를 크게: 위 상자와 아래 칸을 접는다. 단지를 누르면 그 단지 정보만 아래에 잠깐 나온다. 고르는 중이거나 알릴 오류가 있으면 접지 않는다 */
const bigMap = () => S.wide && K.on && !S.pick && !S.pin && !S.err;
/* 지도에 겹쳐 보는 것들은 '보기' 단추 하나에 모은다. 늘 펼쳐 두면 지도를 가린다 */
$('#ctl').insertAdjacentHTML('beforebegin', '<div id="lay" role="group" aria-label="지도 보기 설정" hidden></div>');
function layB() {
  const apt = K.map && tier() === 'apt' && nCond() && !S.hill, b = (a, t, on) => `<button data-act="${a}" aria-pressed="${on}"><i>${on ? ic(I.ok, 16) : ''}</i>${t}</button>`;
  return `${apt ? b('only', '조건에 맞는 곳만', S.only) : ''}${b('hill', '경사', S.hill)}${b('sky', '위성 사진', S.sky)}${!S.hill && nCond() ? b('key1', '이름표 색 설명', !P.seenKey) : ''}`;
}
function drawMap() {
  setFold(); if (S.view !== 'map') return;
  const pk = picks(), A = areaOf(S.area), t = S.pick ? `<div class="s"><b class="grow" style="padding-left:14px;font-size:16px">관심지역 고르기</b><button class="find" style="flex:none" data-act="find">${ic(I.search, 18)}이름으로 찾기</button><button class="icon" data-act="nopick" aria-label="고르기 닫기">${ic(I.x, 20)}</button></div>` : `<div class="s"><button class="area" data-act="${pk.length ? 'areas' : 'reg'}"><span>${esc(pk.length > 1 ? `관심지역 ${pk.length}곳` : pk.length ? areaOf(pk[0]).n : A ? A.n : '지역 고르기')}</span>${ic(I.down, 16)}</button><button class="find" data-act="find">${ic(I.search, 18)}동, 역, 아파트 찾기</button></div>${cbar()}${!K.map ? '' : S.hill ? hillKey() : !P.seenKey && tier() === 'apt' && nCond() ? markKey() : ''}`;
  const tb = $('#topbar'); tb.hidden = !!S.pin || bigMap(); if (tb.h !== t) tb.innerHTML = tb.h = t;
  $('#ctl').hidden = !K.on || bigMap(); const wb = $('#wide'); wb.hidden = !K.on || S.pick || !!S.pin || !!S.err || S.wide; if (!wb.h) wb.innerHTML = wb.h = ic(I.wide, 18) + '크게 보기';
  const plain = S.pick || S.pin, lay = $('#lay'), lh = plain || !S.lay || bigMap() || !K.on ? '' : layB(); lay.hidden = !lh; if (lay.h !== lh) lay.innerHTML = lay.h = lh;
  const ch = `${plain ? `<button data-act="sky">${S.sky ? '지도' : '위성'}</button>` : `<button class="savb${S.hill || S.sky || S.only ? ' on' : ''}" data-act="lay" aria-expanded="${!!S.lay}" aria-label="지도 보기 설정">${ic(I.lay, 20)}<small>보기</small></button>`}<button data-act="zin" aria-label="확대">${ic(I.plus)}</button><button data-act="zout" aria-label="축소">${ic(I.minus)}</button><button data-act="here" aria-label="지금 있는 곳">${ic(I.loc)}</button>`;
  if ($('#ctl').h !== ch) $('#ctl').innerHTML = $('#ctl').h = ch;
  const ct = $('#ctl'); ct.classList.remove('wide'); ct.classList.toggle('wide', !ct.hidden && !tb.hidden && ct.offsetTop < tb.offsetTop + tb.offsetHeight + 6);   // 작은 폰이나 큰 글씨에서 위쪽 상자의 단추를 가리면 두 줄로 놓는다
  if (K.map) drawLabels();
  const h = S.pick ? pickPanel() : panel(A), p = $('#panel'); p.hidden = bigMap() && !AP.has(S.sel); p.classList.toggle('pick', S.pick);
  if (p.h !== h) { const o = p.querySelector('.plist'), y = o && p.k === S.fg + '/' + S.sido ? o.scrollTop : 0; p.innerHTML = p.h = h; const n = p.querySelector('.plist'); if (n) n.scrollTop = y; const c = p.querySelector('.sel'); if (c) c.scrollLeft = 1e5; }
  p.k = S.fg + '/' + S.sido;
}
const byGu = (l) => { const g = new Map(); for (const a of l) { const i = +a.split(':')[0]; g.has(i) ? g.get(i).push(a) : g.set(i, [a]); } return [...g]; };
/* 구를 통째로 담았으면 칩 하나로 묶어 한 번에 뺄 수 있게 한다 */
const selChips = () => byGu(picks()).map(([i, l]) => (l.length > 1 && l.length === IX.gu[i].d.length ? `<button data-act="drop" data-v="g${i}" aria-label="${esc(guName(i))} 전체 빼기">${esc(IX.gu[i].n)} 전체${ic(I.x, 16)}</button>` : l.map((a) => `<button data-act="drop" data-v="${a}" aria-label="${esc(areaOf(a).n)} 빼기">${esc(areaOf(a).n)}${ic(I.x, 16)}</button>`).join(''))).join('');
const selRow = () => `<div class="row selr"><div class="sel">${selChips()}</div>${picks().length > 1 ? `<button class="link" data-act="areas">${picks().length}곳 정리</button>` : ''}</div>`;
const areaChip = (a, p = '') => { const x = areaOf(a), on = picked(a); return `<button class="opt ck" data-act="flip" data-v="${a}" aria-pressed="${on}">${esc(x.n)} <small>${x.k}</small>${p}</button>`; };
const AN = '<span class="sub">최근 반년 실거래의 가운데값이에요.</span>';
/* 지도 아래 목록. 지도가 움직이면 가운데에 있는 구의 동으로 바뀐다 */
function pickPanel() {
  needAR(); const l = picks(), g = S.fg; let head, list;
  if (g >= 0) {
    const all = guAreas(g), full = all.every(picked), rough = Object.values(BD.get(g) || {}).some((d) => d[2]);
    head = `<button class="link up" data-act="up">${ic(I.back, 18)}${esc(guName(g))}</button><button class="link" data-act="guall">${full ? '전체 빼기' : '전체 담기'}</button>${arS()}`;
    list = `${AR ? AN : ''}<div class="wrap">${all.map((a) => areaChip(a, AR ? arGu(g, areaOf(a).n) : '')).join('')}</div>${rough ? '<span class="sub">점선으로 그린 경계는 실제와 조금 다를 수 있어요.</span>' : ''}`;
  } else {
    head = `<div class="seg wide">${['서울', '경기도'].map((t, i) => `<button data-act="psido" data-v="${i}" aria-pressed="${S.sido === i}">${t}</button>`).join('')}</div>${arS() || '<span class="sub">지도나 목록에서 고르세요</span>'}`;
    list = `${AR ? AN : ''}<div class="wrap">${IX.gu.map((x, i) => [x, i]).filter(([x]) => (x.sido === '서울') === (S.sido === 0)).map(([, i]) => { const n = guAreas(i).filter(picked).length; return `<button class="opt ck" data-act="spot" data-v="g${i}">${esc(guName(i))}${n ? ` <small class="n">${n}</small>` : ''}${arGu(i) || ''}</button>`; }).join('')}</div>`;
  }
  const k = l.reduce((n, a) => n + areaOf(a).k, 0);
  return `${l.length ? `${selRow()}` : '<span class="sub hint">살고 싶은 동을 누르면 담겨요. 여러 곳을 담아도 돼요.</span>'}<div class="row between ph">${head}</div><div class="plist">${list}</div><div class="row pf">${l.length ? '<button class="btn" data-act="drop" data-v="all">모두 빼기</button>' : ''}<button class="btn pri grow" data-act="donepick"${l.length ? '' : ' disabled'}>${l.length ? `${l.length}곳 보기 · 단지 ${k.toLocaleString()}곳` : '동을 1곳 이상 골라 주세요'}</button></div>`;
}
/* 관심지역이 있으면 그 전체를, 없으면 지금 보는 동을 요약한다 */
const rankB = (none) => { if (none) return '<button class="btn pri grow" style="min-height:42px" data-act="view" data-v="rank">맞는 단지 찾아 보기</button>'; const n = picks().length; return `<button class="btn pri grow" style="min-height:42px" data-act="view" data-v="rank">${n ? (n > 1 ? `관심지역 ${n}곳 ` : esc(areaOf(picks()[0]).n) + ' ') : ''}추천 보기</button>`; };
function panel(A) {
  if (!K.on) A = A || areaOf(picks()[0]);
  /* 적던 이름이 지워지지 않게, 찍은 뒤의 내용은 다시 찍어도 바뀌지 않는다 */
  if (S.pin) return S.pin.at ? '<label class="row wname"><b>이름</b><input type="text" id="wn" maxlength="20" autocomplete="off" enterkeyhint="done" placeholder="예: 우리 회사"></label><div class="row"><button class="btn" data-act="nopin">취소</button><button class="btn pri grow" data-act="setpin">여기로 정하기</button></div>'
    : `<b class="t">지도에서 직장 자리를 눌러 주세요</b><span class="sub">${S.pin.n ? esc(S.pin.n) + ' 근처로 옮겼어요' : '지도를 움직이고 확대해서 찾을 수 있어요'}</span><button class="btn" data-act="nopin">취소</button>`;
  if (S.err) return `<div class="warn"><span>${esc(S.err)}. 연결을 확인해 주세요.</span><button class="link" data-act="reload">다시 받기</button></div>`;
  const c = AP.get(S.sel);
  if (c) {
    /* 가격이 잘리지 않게 한 줄을 따로 준다. 동 이름과 초등학교 거리는 단지 화면에 있다 */
    const r = evalC(c), bg = badge(r), pr = priceT(c.id), at = `${esc(areaOf(c.area).n)} · ${esc(basic(c))}`;
    const l = r.out ? outN(r) + ': ' + r.out : !r.N && !r.ask ? '점수로 매길 조건을 고르지 않았어요' : r.wait && K.on ? '점수 계산 중이에요' : r.hold ? '확인 필요: ' + r.hold : r.ask ? `확인 필요: ${r.ask} 자료가 없어 조건에 맞는지 몰라요` : r.s === null ? '점수 없음' : r.n < r.N ? `${r.N}개 중 ${r.n}개 항목으로 계산` : `${r.N}개 항목 모두 반영`;
    return `<div class="row"><div class="grow"><b class="t">${esc(c.s)}</b>${pr ? `<div class="sub won1">${esc(pr).split(' · ').map((x) => `<span class="nb">${x}</span>`).join(' · ')}</div>` : `<div class="sub">${at}</div>`}<div class="sub">${S.hill ? `단지 길 경사 평균 ${c.sl}% · ${hill(c)[2]} (참고용)` : pr ? [...new Set([esc(basic(c)), `${esc(c.stN)} ${m(c.st)}`])].join(' · ') : `${esc(c.stN)} ${m(c.st)} · ${esc(c.scN)} ${m(c.sc)}`}</div></div>${bg && !r.out ? `<span class="big ${bg[1]}">${bg[0]}</span>` : ''}<button class="icon" data-act="unsel" aria-label="닫기">${ic(I.x)}</button></div><div class="row"><span class="grow" style="font-size:13px;font-weight:600">${esc(l)}</span><button class="btn pri" style="min-height:40px" data-act="det" data-v="${esc(c.id)}">자세히</button></div>`;
  }
  if (!K.on) return A ? `<b class="t">${esc(guName(A.g))} ${esc(A.n)} · 단지 ${A.k}곳</b><span class="sub">지도 없이도 추천 목록은 볼 수 있어요.</span><button class="btn pri" style="min-height:42px" data-act="view" data-v="rank">추천 목록 보기</button>` : '<b class="t">동네를 먼저 골라 주세요</b><button class="btn pri" data-act="reg">동네 고르기</button>';
  const z = K.map ? K.map.getLevel() : 4;
  const n = picks().length;
  if (z > NAMES) return n ? `<b class="t">관심지역 ${n}곳${nCond() && !poolMiss().length ? ` · 맞는 단지 ${ranking().ok.filter(fits).length}곳` : ''}</b><span class="sub">지도를 누르면 그 동네로 들어가요.</span><div class="row"><button class="btn" style="min-height:42px" data-act="pickon">지역 바꾸기</button>${rankB()}</div>`
    : `<b class="t">누르면 그 동네로 들어가요</b><span class="sub">지금은 ${tier() === 'gu' ? '구' : '동'}별 단지 수예요.</span><button class="btn pri" style="min-height:42px" data-act="pickon">지도에서 관심지역 고르기</button>`;
  if (!A) return '<b class="t">이 근처에는 담긴 단지가 없어요</b><span class="sub">서울과 경기도의 아파트 자료가 들어 있어요.</span>';
  if (!nCond()) return `<b class="t">${esc(A.n)} · 단지 ${A.k}곳</b><span class="sub">조건을 고르면 점수로 추천해 드려요.</span><button class="btn pri" style="min-height:42px" data-act="view" data-v="cond">조건 고르기</button>`;
  const rs = inArea(S.area).map(evalC), wait = rs.filter((r) => r.wait).length, lost = rs.some((r) => r.n + r.wait < r.N), ok = rs.filter(fits), ask = rs.filter((r) => r.ask && !r.hold).length;
  if (wait) return `<b class="t">${esc(A.n)} 점수를 매기는 중이에요</b><div class="bar"><i style="width:${Math.round(100 * (rs.length - wait) / rs.length)}%;background:var(--navy)"></i></div><span class="sub">${rs.length}곳 중 ${rs.length - wait}곳 끝. 기다리는 동안 단지를 눌러 볼 수 있어요.</span>`;
  return `<b class="t">${esc(A.n)} · 맞는 단지 ${ok.length}곳${ask ? ` · 확인 필요 ${ask}곳` : ''}</b>${(P.fl.price || P.fl.py) && trLost([A.g]) ? '<div class="warn" style="padding:0 6px 0 12px"><span>실거래가를 못 받았어요.</span><button class="link" style="min-height:32px" data-act="retr">다시 받기</button></div>' : OLD.has(A.g) ? oldT([A.g]) : lost ? '<div class="warn" style="padding:0 6px 0 12px"><span>일부 시설 개수를 못 받았어요.</span><button class="link" style="min-height:32px" data-act="retry">다시 받기</button></div>' : `<span class="sub">${S.only ? '조건에 안 맞는 단지는 지도에서 숨겼어요.' : !ok.length && !picks().length ? '어떤 조건 때문인지, 가까운 어디에 있는지 찾아 드려요.' : ask ? '점선 이름표(?)는 자료가 없어 확인이 필요해요.' : drawLabels.small > 2 ? '숫자만 보이는 곳은 확대하면 이름이 나와요.' : '이름표를 누르면 단지 정보가 보여요.'}</span>`}<div class="row"><button class="btn" style="min-height:42px" data-act="flip" data-v="${S.area}" aria-pressed="${picked(S.area)}">${picked(S.area) ? '지역 빼기' : '+ 지역 담기'}</button>${rankB(!ok.length && !picks().length)}</div>`;
}

const endT = (k, v) => ({ s: v + '%', w: v + 'km' }[D[k].k] || m(v));
/* 점 두 개로 평수 범위를 정한다. 버튼으로 떨어진 구간을 함께 고르면 막대도 나뉘어 보인다 */
const pyEnds = () => { const l = P.fl.py; return l ? [Math.min(l[0][0], PYM), Math.min(l[l.length - 1][1] - (l[l.length - 1][1] >= INF ? 0 : 1), PYM)] : [0, PYM]; };
const pyBar = () => (P.fl.py || [[0, INF]]).map(([a, b]) => { const e = b >= INF ? PYM : b - 1; return `<i class="${P.fl.py ? 'on' : ''}" style="left:${a / PYM * 100}%;right:${100 - Math.max(e, a) / PYM * 100}%"></i>`; }).join('');
/* 내 예산 계산: 가진 돈, 매달 갚을 돈으로 살 수 있는 가장 비싼 집값을 찾는다. 적은 값은 자금 계산(fundB)과 함께 쓴다.
   집값별 대출 한도와 LTV 는 금융위원회 설명(2026-08-14, korea.kr newsId=148970085) 기준. 바뀌면 여기만 고친다 */
const LOAN = { at: '2026년 8월', cap: (p) => (p <= 15 ? 6 : p <= 25 ? 4 : 2), ltv: [40, 70] };
/* 집을 살 때 집값 말고 드는 돈(만원). p 는 억, big 은 전용 85㎡ 초과. 집이 한 채가 되는 경우의 유상거래 세율이고 감면은 넣지 않는다.
   취득세: 지방세법 제11조(6억까지 1%, 9억까지 가액 x 2/3 - 3 %, 그 위 3%). 지방교육세는 취득세의 10%, 농어촌특별세는 85㎡ 초과만 집값의 0.2%.
   중개보수: 공인중개사법 시행규칙과 서울 조례의 상한(부가세 별도). 2026년 12월에 확인했고, 바뀌면 여기만 고친다 */
function buyCost(p, big) {
  const rate = p <= 6 ? 1 : p <= 9 ? +(p * 2 / 3 - 3).toFixed(4) : 3, tax = p * 100 * (rate * 1.1 + (big ? .2 : 0));
  const fee = p < .5 ? Math.min(25, p * 60) : p < 2 ? Math.min(80, p * 50) : p * (p < 9 ? 40 : p < 12 ? 50 : p < 15 ? 60 : 70);
  return { tax: Math.round(tax), fee: Math.round(fee), sum: Math.round(tax + fee) };
}
/* 집값의 40% 까지만 빌릴 수 있는 규제지역: 서울 전체와 경기 15곳. 나머지는 70%.
   경기 12곳은 2025-10-16, 동탄·기흥·구리는 2026-07-01 부터(금융위 2026-06-30). 2026-12-18 에 그대로 두기로 한 것까지 확인했다. 바뀌면 여기만 고친다 */
const TIGHT = new Set(['과천시', '광명시', '구리시', '의왕시', '하남시', '분당구', '수정구', '중원구', '영통구', '장안구', '팔달구', '동안구', '수지구', '기흥구', '동탄구']);
const tight = (g) => IX.gu[g].sido === '서울' || TIGHT.has(IX.gu[g].n);
/* 생애최초는 규제지역에서도 70% 이고 집값별 한도는 똑같다(금융위 10.15 대책 FAQ, 2026-06-30 규제지역 추가 때도 유지). 12월 31일에 확인 */
const ltvOf = (g) => LOAN.ltv[tight(g) && !P.fst ? 0 : 1];
const fstB = () => `<label class="row item" style="min-height:44px;gap:10px"><input type="checkbox" data-act="fst"${P.fst ? ' checked' : ''}><span>생애 처음 집을 사요 <span class="sub nb">규제지역도 70%까지</span></span></label>`;
/* 감면: 지방세특례제한법 제36조의3. 40세 미만 300만 원은 2026-12-29 본회의 통과, 2027-01-01 이후 잔금(취득)분부터 */
const fstT = (p = 0) => (P.fst ? (p > 12 ? '' : ' 12억 이하 집이면 생애최초 취득세 감면(200만 원까지, 40세 미만은 300만 원까지)도 받을 수 있는데 계산에는 넣지 않았어요. 3년 안에 팔거나 세를 주면 다시 내야 해요.') + ' 부부 모두 집을 가진 적이 없어야 하고, 여섯 달 안에 들어가 살아야 해요.' : '');
const budIn = () => ({ ...S.bud, l: P.fst ? LOAN.ltv[1] : S.bud.l });
/* p 억짜리 집을 한도까지 빌려 살 때 필요한 내 돈과 매달 갚을 돈(만원). 이자(P.ir)와 기간(P.ly)은 어디서나 같은 값을 쓴다 */
const payF = () => { const i = P.ir / 1200, n = Math.round(P.ly * 12); return i ? i / (1 - (1 + i) ** -n) : 1 / n; };      // 대출 1만 원에 매달 갚을 돈
const payOf = (loan) => Math.round(loan * payF());
const payB = (n) => `<span data-loan="${n.loan}">${n.pay.toLocaleString()}</span>`;
const irI = () => `<input inputmode="decimal" data-in="ir" value="${P.ir}" aria-label="대출 이자 (연 %)" autocomplete="off" enterkeyhint="done">`, irB = () => `<span class="ir">연 ${irI()} %</span>`;
/* 소득으로 본 대출 한도(만원). 은행은 1년에 갚는 돈이 소득의 40%(DSR)를 넘지 않게 빌려 주고, 수도권 집 담보대출은 이자에 3%p(스트레스 금리)를 얹어 30년까지로 따진다.
   금융위 2025-06-27(no010101/84824, 30년), 2025-10-15(85432, 3%p), 2025-05-20(84617, 금리 종류별 비율). 2027년 상반기도 같은 것을 2027-01-02에 보도로 확인. 바뀌면 여기와 RK 만 고친다.
   빚이 모두 1억 이하면 DSR 을 따지지 않으므로, 다른 빚이 없으면 1억까지는 막지 않는다 */
const DSR = { pct: 40, st: 3, free: 10000, max: 30 };
const dsrY = () => Math.min(P.ly, DSR.max), dsrS = () => { const f = 5 / dsrY(); return P.rk === 'v' ? DSR.st : f >= .7 ? 0 : DSR.st * RK[P.rk][1][f < .3 ? 0 : f < .5 ? 1 : 2] / 100; };
function dsrCap() {
  if (P.inc === null) return Infinity;
  const i = (P.ir + dsrS()) / 1200, n = Math.round(dsrY() * 12), mon = Math.max(0, P.inc * DSR.pct / 100 - (P.dbt || 0)) / 12;
  return Math.max(P.dbt ? 0 : DSR.free, down100(mon * (i ? (1 - (1 + i) ** -n) / i : n)));
}
const down100 = (w) => Math.floor(w / 100 + 1e-6) * 100;      // 100만 원 아래는 버린다
function needCash(p, big, l) {
  const loan = down100(Math.min(LOAN.cap(p), p * l / 100) * 10000);
  return { loan, cash: Math.round(p * 10000) - loan + buyCost(p, big).sum, pay: payOf(loan) };
}
/* 내 돈과 고른 대출 방식(P.lm)에 맞춘 계산(만원). top 은 한도, cut 은 한도에 막혀 원하는 만큼 못 빌릴 때, gap 은 내 돈에서 필요한 내 돈을 뺀 것(모자라면 음수).
   방식에 필요한 칸이 비어 있으면 한도까지 빌리는 것으로 계산하고 화면에 알린다(fundN) */
const LN = { fit: 'my', own: 'la', pay: 'mp' }, lmOf = () => (LN[P.lm] && P[LN[P.lm]] === null ? 'max' : P.lm);
function fund(p, big, l) {
  const c = buyCost(p, big), top = Math.min(needCash(p, big, l).loan, dsrCap()), total = Math.round(p * 10000) + c.sum, my = P.my === null ? null : Math.round(P.my * 10000), lm = lmOf();
  const want = lm === 'fit' ? Math.max(0, total - my) : lm === 'own' ? Math.min(total, Math.round(P.la * 10000)) : lm === 'pay' ? Math.min(total, down100(P.mp / payF())) : top, loan = Math.min(want, top), cash = total - loan;
  return { ...c, top, total, loan, cash, cut: want > top, gap: my === null ? null : my - cash, pay: payOf(loan), int: Math.max(0, Math.round(loan * (payF() * Math.round(P.ly * 12) - 1))) };
}
const cashT = (g) => (g < 0 ? `${manS(-g)} 부족` : g ? `${manS(g)} 남음` : '딱 맞음');
const fundN = () => dsrT() + (P.ly > DSR.max ? `<span class="sub">은행의 수도권 집 담보대출은 ${DSR.max}년까지만 돼요.</span>` : '') + (lmOf() === P.lm ? '' : `<span class="sub">${{ my: '내 돈', la: '대출금', mp: '매달 낼 수 있는 돈' }[LN[P.lm]]}을 적으면 바로 계산해요. 지금은 한도까지 빌리는 것으로 보여 드려요.</span>`);
const dsrT = () => (P.inc === null ? '' : `<span>소득으로는 <b>대출 ${manT(dsrCap())}</b>까지예요. <span class="sub">1년에 갚는 돈이 소득의 ${DSR.pct}%를 넘지 않게, 이자에 ${+dsrS().toFixed(2)}%p를 얹어 은행처럼 계산했어요.</span></span>`);
/* 소득 칸은 눌러야 펼쳐진다. 한 번 적으면 펼친 채로 둔다 */
const incB = (f) => (!S.fi && P.inc === null ? '<button class="btn sm" style="margin:0" data-act="fi">내 소득으로 대출이 나올지도 따져 보기</button>' : `<div class="g2">${f('inc', '1년 소득 (만 원, 세금 떼기 전)', '예: 6000')}${f('dbt', '다른 빚으로 1년에 갚는 돈 (만 원)', '없으면 비워 두기')}</div><div class="col" style="gap:6px"><span class="sub">대출 금리 종류 (모르면 변동. 한도가 가장 적게 나와요)</span><div class="chips" style="grid-template-columns:repeat(3,1fr)" role="group" aria-label="대출 금리 종류">${Object.keys(RK).map((k) => `<button class="opt" data-act="rk" data-v="${k}" aria-pressed="${P.rk === k}">${RK[k][0]}</button>`).join('')}</div></div>`);
/* 자금 칸. 비교 화면과 실거래 탭이 함께 쓴다. 적는 동안에는 칸을 그대로 두고 data-fd 를 붙인 곳만 새로 그린다(drawFund) */
function fundB(t) {
  const f = (k, n, ph) => `<label class="fld">${n}<input inputmode="decimal" data-in="${k}" value="${P[k] ?? ''}" placeholder="${ph}" autocomplete="off" enterkeyhint="done"></label>`;
  return `<div class="box">${f('my', '집 사는 데 쓸 내 돈 (억)', '예: 5')}<div class="col" style="gap:6px"><span class="sub">대출은 얼마나 받을까요?</span><div class="g2" role="group" aria-label="대출 방식">${Object.keys(LM).map((k) => `<button class="opt" data-act="lm" data-v="${k}" aria-pressed="${P.lm === k}">${LM[k]}</button>`).join('')}</div></div>${P.lm === 'own' ? f('la', '대출금 (억)', '예: 2. 대출 없이는 0') : P.lm === 'pay' ? f('mp', '매달 낼 수 있는 돈 (만 원)', '예: 200') : ''}<div class="g2"><label class="fld">대출 이자 (연 %)${irI()}</label>${f('ly', '갚는 기간 (년)', '예: 30')}</div>${t ? fstB() : ''}${incB(f)}<div class="col" style="gap:6px" data-fd>${fundN()}</div><span class="sub">적은 값은 이 폰에만 저장돼요. 백업 파일을 만들면 함께 들어가요.</span></div>`;
}
/* 칸을 떠날 때: 벗어난 값(ok 가 거짓)이면 적기 전 값으로 되돌린다 */
function endFund(k, ok) { if (!ok && k in WAS) { P[k] = WAS[k].v; save(); if (S.over !== 'bud') drawFund(); } delete WAS[k]; }
/* 적은 값을 기억한다. 비우면 안 적은 것으로 보고, 이자와 기간은 비우거나 벗어난 값이면 전에 적은 값을 그대로 쓴다 */
const WAS = {};
function setFund(k, t) {
  const s = dec(t), w = WAS[k];
  WAS[k] = { s, v: w && Math.abs(s.length - w.s.length) === 1 && (s.startsWith(w.s) || w.s.startsWith(s)) ? w.v : P[k] };      // 5000을 한 자씩 적으면 500이 먼저 저장된다. 이어서 적거나 지우는 동안에는 처음 값을 기억해 둔다
  const v = parseFloat(s), ok = k === 'ir' ? irOk(v) : frOk(k, v);
  if (ok) P[k] = v; else if (!s && k !== 'ir' && k !== 'ly') P[k] = null; else return;
  save(); if (S.over !== 'bud') drawFund();
}
function drawFund() {
  const o = S.over === 'detail', e = $(o ? '#over' : '#screen'), t = document.createElement('template'), h = o ? oDetail() : S.view === 'cmp' ? vCmp() : ''; if (!h) return;
  t.innerHTML = h; const a = e.querySelectorAll('[data-fd]'), b = t.content.querySelectorAll('[data-fd]'); if (a.length !== b.length) return;
  a.forEach((x, i) => { if (x.innerHTML !== b[i].innerHTML) x.innerHTML = b[i].innerHTML; }); HT[o ? 'o' : 's'] = h;
}
const manS = (w) => (w >= 10000 ? eok(w) : w.toLocaleString() + '만');
const manT = (w) => `<span class="nb">${w >= 10000 ? eok(w) : w.toLocaleString() + '만'} 원</span>`;
S.bud = { c: '', m: '', r: '4.5', y: '30', l: 40 };
function budget({ c, m: pay, r, y, l }) {
  const cash = parseFloat(c) || 0, mon = parseFloat(pay) || 0, i = parseFloat(r) / 1200, n = Math.round(parseFloat(y) * 12);
  if (!(cash > 0) || !(i >= 0) || !(n > 0)) return null;
  const pays = (mon / 10000) * (i ? (1 - (1 + i) ** -n) / i : n), inc = dsrCap() / 10000, can = Math.min(pays, inc), lim = (p) => Math.min(can, LOAN.cap(p), p * l / 100);
  let p = 0; for (let x = 1; x <= 5000; x++) { if (x / 10 + buyCost(x / 10).sum / 10000 - lim(x / 10) > cash + 1e-9) break; p = x / 10; }      // 필요한 내 돈은 집값이 오를수록 늘기만 하므로 처음 넘는 곳에서 멈춘다
  if (!p) return null;
  const cost = buyCost(p), loan = Math.max(0, p + cost.sum / 10000 - cash), next = p + .1;
  return { p, cost, loan, pay: loan * 10000 * (i ? i / (1 - (1 + i) ** -n) : 1 / n), why: can <= Math.min(LOAN.cap(next), next * l / 100) ? (inc < pays ? '소득으로 본 대출 한도' : '매달 갚을 돈') : LOAN.cap(next) <= next * l / 100 ? '집값별 대출 한도' : '집값의 ' + l + '% 한도' };
}
function budT() {
  const b = budget(budIn()); if (!b) return '<span class="sub">가진 돈과 매달 갚을 수 있는 돈을 적으면 계산해요.</span>';
  return `<span class="sub">살 수 있는 집값</span><b style="font-size:24px;color:var(--navy)">약 ${b.p}억까지</b><span>${b.loan > 0 ? `대출 ${+b.loan.toFixed(1)}억, 매달 약 ${Math.round(b.pay).toLocaleString()}만 원` : '대출 없이 살 수 있는 금액이에요'}</span><span class="sub">취득세 등 ${manT(b.cost.tax)}과 중개보수 최대 ${manT(b.cost.fee)}을 내 돈에서 먼저 뺐어요.${b.loan > 0 ? ` ${b.why}에 맞춘 금액이에요.` : ''}</span>`;
}
function oBud() {
  const b = S.bud, f = (k, t, ph) => `<label class="fld">${t}<input inputmode="decimal" data-in="bud" data-k="${k}" value="${esc(b[k])}" placeholder="${ph}"></label>`;
  return `<div class="dim"><button class="gap" data-act="close" aria-label="닫기"></button><div class="sheet" role="dialog" aria-label="내 예산 계산"><div class="row" style="padding:12px 6px 8px 16px"><h2 class="grow" style="font-size:19px">내 예산 계산</h2>${closeB}</div><div class="body" style="padding-top:4px"><div class="g2">${f('c', '집 사는 데 쓸 내 돈 (억)', '예: 4')}${f('m', '매달 갚을 수 있는 돈 (만 원)', '예: 200')}${f('r', '대출 이자 (연 %)', '예: 4.5')}${f('y', '갚는 기간 (년)', '예: 30')}${f('i', '1년 소득 (만 원)', '몰라도 돼요')}</div>
${fstB()}${P.fst ? '' : `<div class="col" style="gap:6px"><span class="sub">집값에서 빌릴 수 있는 비율</span><div class="g2">${LOAN.ltv.map((x) => `<button class="opt" data-act="ltv" data-v="${x}" aria-pressed="${b.l === x}">${x === 40 ? '40% (서울·규제지역)' : '70% (그 밖의 지역)'}</button>`).join('')}</div></div>`}
<div class="box blue" style="gap:4px" id="budo" aria-live="polite">${budT()}</div>
<p class="sub">세금은 집이 한 채가 되고 전용 85㎡ 이하일 때로 계산했어요. 이미 집이 있으면 세금이 훨씬 커질 수 있어요. 이사비와 수리비는 넣지 않았어요. 이자는 예시이니 은행에서 본 값으로 바꿔 주세요.${fstT()}</p>
<p class="sub">집값별 대출 한도(15억까지 6억, 25억까지 4억, 그 위는 2억)는 ${LOAN.at} 금융위원회 설명 기준이에요. 소득과 다른 빚에 따라 실제 한도는 더 적을 수 있고 규제도 바뀔 수 있으니, 계약 전에 은행에서 꼭 확인해 주세요. 적은 값은 이 폰에만 저장되고, 백업 파일을 만들면 함께 들어가요.</p></div>
<div class="foot"><button class="btn pri grow" data-act="budok" id="budok"${budget(budIn()) ? '' : ' disabled'}>이 금액을 가격 조건으로 쓰기</button></div></div></div>`;
}
const drawBud = () => { $('#budo').innerHTML = budT(); $('#budok').disabled = !budget(budIn()); };
/* 가격 조건 바로 아래, 평수 위에 놓인다 */
const budB = () => `<button class="btn row between" data-act="bud"><span>내 예산을 잘 모르겠어요</span><span class="sub">계산해 보기</span></button>`;
function vPy() {
  const [a, b] = pyEnds();
  return `${budB()}<div class="col" style="gap:6px"><div class="row between"><span>평수 <span class="sub">여러 개 고를 수 있어요</span></span><b id="pyT" style="color:var(--navy)">${P.fl.py ? pyText(P.fl.py) : '모두'}</b></div>
<div class="chips" style="grid-template-columns:repeat(5,1fr)">${FL.py.o.map((o) => `<button class="opt" style="font-size:12.5px;letter-spacing:-.4px" data-act="py" data-v="${o[0]}" aria-pressed="${pyHas(P.fl.py, pyBand(o[0]))}">${o[1]}</button>`).join('')}</div>
<div class="rng"><div class="trk" id="pyB">${pyBar()}</div><input type="range" data-in="pyL" min="0" max="${PYM}" value="${a}" aria-label="가장 작은 평수"${a > PYM / 2 ? ' style="z-index:3"' : ''}><input type="range" data-in="pyH" min="0" max="${PYM}" value="${b}" aria-label="가장 큰 평수"></div>
<div class="row between sub"><span>0평</span><span>30평</span><span>60평 이상</span></div></div>`;
}
/* 조건을 고르는 동안 맞는 단지 수를 바로 알려 준다. 다 고른 뒤에야 0곳인 것을 알게 되는 일을 막는다 */
const counted = () => IX && poolAreas().length && !poolMiss().length && !((P.fl.price || P.fl.py) && poolGus().some((i) => trBusy.has(i) && !OLD.has(i)));
function liveT() {
  if (S.err) return '단지 자료를 못 받아 아직 셀 수 없어요';
  if (IX && !poolAreas().length) return '지역을 고르면 맞는 단지 수를 세어 드려요';
  if (!counted()) return '맞는 단지를 세고 있어요';
  if ((P.fl.price || P.fl.py) && poolLost()) return '실거래가를 못 받아 가격 조건을 확인하지 못했어요';
  const R = ranking(), n = R.ok.filter(fits).length, w = R.hold.length;
  if (!n && w) return `필수 조건을 확인하고 있어요 (${w}곳)`;
  return `맞는 단지 <b>${n.toLocaleString()}곳</b>${!n ? ' · 조건을 조금 줄여 보세요' : n < 3 ? ' · 조건을 줄이면 더 나와요' : ''}`;
}
const drawLive = () => { const e = $('#live'); if (e) e.innerHTML = liveT(); };
/* 정한 거리 안의 실제 개수를 이미 세어 봤으면, 개수를 정할 때 참고하게 가운데 값을 보여 준다 */
function usual(k) {
  const l = pool().map((c) => CNT.get(cid(c, k))).filter((v) => v >= 0).sort((a, b) => a - b);
  return l.length < 3 ? '' : `${picks().length ? '관심지역' : '보던 동네'} 단지 ${l.length}곳을 세어 보니 가운데 값이 ${l[l.length >> 1].toLocaleString()}곳${l[l.length >> 1] >= D[k].max ? ' 이상' : ''}이에요.`;
}
const vCnt = (k, lv) => `<div class="lim"><b data-lt="${k}">${limT(k)}</b><input type="range" data-in="rad" data-k="${k}" min="${RAD.min}" max="${RAD.max}" step="${RAD.step}" value="${radOf(k)}" aria-label="${D[k].t} 개수를 셀 거리"><div class="row between sub"><span>${m(RAD.min)}</span><span>${m(RAD.max)}</span></div><label class="row cnt"><input inputmode="numeric" data-in="cnt" data-k="${k}" value="${limOf(k)}" aria-label="${D[k].t} 개수">곳 이상</label><span class="sub">${lv === 3 ? '이보다 적은 단지는 추천에서 빠져요.' : '이만큼 있으면 80점이고, 더 많을수록 100점에 가까워져요.'} <span data-us="${k}">${usual(k)}</span></span></div>`;
/* 빠른 시작: 자주 함께 고를 만한 조건 묶음. 탈락시키는 필수는 넣지 않는다. 묶음은 우리가 정한 것이다 */
const PRE = [['출퇴근 편하게', { st: 2, bu: 1, wk: 2 }], ['아이 키우기 좋게', { sc: 2, ac: 2, pk: 1, sl: 1 }], ['조용하고 걷기 편하게', { sl: 2, pk: 2, qu: 1, ho: 1 }]];
const isPre = (o) => KEYS.every((k) => (P.lv[k] || 0) === (o[k] || 0));
const bigB = () => `<button class="opt" style="padding:0 12px;flex:none" data-act="big" aria-pressed="${P.big}">큰 글씨</button>`;
/* 단추로 고르고, 더 세밀하게는 '직접 정하기'를 펼쳐 점이나 숫자로 양 끝을 정한다. 단추에 없는 값이면 펼친 채로 둔다 */
const rgOpen = (k) => S.rg[k] ?? !FL[k].o.some((o) => rgIs(k, o[0]));
const rgNear = (k, v) => RG[k].st.reduce((b, x, i, l) => (Math.abs(x - v) < Math.abs(l[b] - v) ? i : b), 0);
const rgEnds = (k) => { const [a, b] = P.fl[k] || [0, 0]; return [a ? rgNear(k, a) : 0, b ? rgNear(k, b) : RG[k].st.length - 1]; };
const rgBar = (k) => { const [a, b] = rgEnds(k), n = RG[k].st.length - 1; return `<i class="${P.fl[k] ? 'on' : ''}" style="left:${a / n * 100}%;right:${100 - b / n * 100}%"></i>`; };
const rgHint = (k) => {
  if (k !== 'yr' || !P.fl.yr) return '한쪽만 정해도 돼요.';
  const [a, b] = P.fl.yr, o = a && Math.max(0, YR - a), n = b && Math.max(0, YR - b);
  return `올해 기준으로 지은 지 ${a && b ? (o === n ? `${o}년` : `${n}~${o}년`) : a ? `${o}년 이내` : `${n}년 이상`}인 단지예요.`;
};
function vRg(k) {
  const g = RG[k], [a, b] = rgEnds(k), n = g.st.length - 1, v = P.fl[k] || [0, 0], open = rgOpen(k);
  const box = (i) => `<label class="row"><input inputmode="${k === 'price' ? 'decimal' : 'numeric'}" data-in="rg" data-k="${k}" data-e="${i}" value="${v[i] || ''}" placeholder="${g.ph[i]}" aria-label="${FL[k].t} ${i ? g.hi : g.lo}"><span>${g.u}${k === 'yr' ? '' : ' '}${i ? g.hi : g.lo}</span></label>`;
  const dot = (i, x) => `<input type="range" data-in="rgs" data-k="${k}" data-e="${i}" min="0" max="${n}" value="${x}" aria-label="${FL[k].t} ${i ? g.hi : g.lo}"${!i && x > n / 2 ? ' style="z-index:3"' : ''}>`;
  return `<div class="col" style="gap:6px"><div class="row between rgh"><span>${FL[k].t} <b data-rt="${k}">${P.fl[k] ? rgText(k, P.fl[k]) : ''}</b></span><button class="link" data-act="rg" data-v="${k}" aria-expanded="${open}" aria-label="${FL[k].t} ${open ? '접기' : '직접 정하기'}">${open ? '접기' : '직접 정하기'}</button></div>
<div class="chips" style="grid-template-columns:repeat(4,1fr)">${FL[k].o.map((o) => `<button class="opt${o[0] ? '' : ' off'}" data-act="fl" data-k="${k}" data-v="${o[0]}" aria-pressed="${rgIs(k, o[0])}">${o[1]}</button>`).join('')}</div>
${open ? `<div class="lim rgb"><div class="g2">${box(0)}${box(1)}</div><div class="rng"><div class="trk" data-rb="${k}">${rgBar(k)}</div>${dot(0, a)}${dot(1, b)}</div><div class="row between sub">${g.ends.map((x) => `<span>${x}</span>`).join('')}</div><span class="sub" data-rh="${k}">${rgHint(k)}</span></div>` : ''}</div>`;
}
/* 적거나 점을 옮기는 중에는 화면을 새로 그리지 않고 바뀐 곳만 고친다 */
function rgSet(k, v, skip) {
  P.fl[k] = v; S.rg[k] = true; S.top = null; save();
  const q = (a) => $(`[data-${a}="${k}"]`), l = v || [0, 0], ends = rgEnds(k);
  q('rt').textContent = v ? rgText(k, v) : ''; q('rb').innerHTML = rgBar(k); q('rh').textContent = rgHint(k);
  document.querySelectorAll(`[data-in=rg][data-k=${k}]`).forEach((e) => { if (e !== skip) e.value = l[+e.dataset.e] || ''; });
  document.querySelectorAll(`[data-in=rgs][data-k=${k}]`).forEach((e) => { const i = +e.dataset.e; if (e !== skip) e.value = ends[i]; if (!i) e.style.zIndex = ends[0] > (RG[k].st.length - 1) / 2 ? 3 : ''; });
  document.querySelectorAll(`[data-act=fl][data-k=${k}]`).forEach((b) => b.setAttribute('aria-pressed', rgIs(k, +b.dataset.v)));
  drawLive();
}
/* 칸에 적힌 값. 다 적지 않은 연도는 null */
const rgRead = (e) => { const v = parseFloat(e.value) || 0; return e.dataset.k === 'yr' && v && (v < 1900 || v > RG.yr.max) ? null : Math.min(RG[e.dataset.k].max, v); };
const vFl = (ks) => ks.map((k) => (k === 'py' ? vPy() : vRg(k))).join('');
/* 쉬운 말로 고르는 단추. 누르면 '중요'로 켜지고, 세기와 거리는 '더 자세히 정하기'에서 바꾼다 */
const WANT = { st: '역이 가까운 곳', bu: '버스 타기 편한 곳', wk: '직장이 가까운 곳', sc: '초등학교가 가까운 곳', ac: '학원이 많은 곳', ho: '병원·약국이 많은 곳', ma: '마트·편의점이 많은 곳', fo: '음식점·카페가 많은 곳', le: '헬스장·문화시설이 많은 곳', pk: '공원이 가까운 곳', sl: '언덕이 적은 곳', qu: '큰길에서 떨어진 조용한 곳' };
const wantN = (k) => (k === 'wk' ? (P.work ? P.work.n : '위치를 정해 주세요') : P.lv[k] === 3 ? '필수: ' + limT(k) : P.lv[k] === 1 ? '조금만 반영' : '');
const vWant = () => `<div class="col" style="gap:8px"><span class="sub">잘 모르겠으면 이 중에서 골라 보세요.</span><div class="wrap">${PRE.map(([t, o], i) => `<button class="opt ck" data-act="pre" data-v="${i}" aria-pressed="${isPre(o)}">${t}</button>`).join('')}</div></div><div class="g2 wants">${Object.keys(WANT).map((k) => { const v = P.lv[k], n = v ? wantN(k) : ''; return `<button class="want" data-act="want" data-v="${k}" aria-pressed="${!!v}"><i>${v ? ic(I.ok, 14) : ''}</i><span>${WANT[k]}${n ? `<small>${esc(n)}</small>` : ''}</span></button>`; }).join('')}</div>${P.lv.wk ? `<div class="row between"><span class="sub">${P.work ? '직장: ' + esc(P.work.n) : P.rework ? '저장 방식이 바뀌어 전에 정한 직장을 지웠어요. 한 번만 다시 정해 주세요' : '직장 위치를 정해야 점수에 넣어요'}</span><button class="link" data-act="wk">${P.work ? '바꾸기' : '정하기'}</button></div>` : ''}`;
function vAdv() {
  return GROUPS.map((t, g) => `<div class="col"><h2>${t}</h2>${KEYS.filter((k) => D[k].g === g).map((k) => {
    const d = D[k], lv = P.lv[k] || 0;
    return `<div class="item"><div class="row between"><span>${d.t}</span><div class="seg">${LV.map((x, i) => `<button data-act="lv" data-k="${k}" data-v="${i}" aria-pressed="${lv === i}" aria-label="${d.t} ${x}">${x}</button>`).join('')}</div></div>${d.k === 'n' && lv ? vCnt(k, lv) : lv === 3 ? `<div class="lim"><b data-lt="${k}">${limT(k)}</b><input type="range" data-in="lim" data-k="${k}" min="${d.min}" max="${d.max}" step="${d.step}" value="${limOf(k)}" aria-label="${d.t} 필수 기준"><div class="row between sub"><span>${endT(k, d.min)}</span><span>${endT(k, d.max)}</span></div></div>` : ''}${k === 'wk' && lv ? `<div class="row between"><span class="sub">${P.work ? '직장: ' + esc(P.work.n) : P.rework ? '저장 방식이 바뀌어 전에 정한 직장을 지웠어요. 한 번만 다시 정해 주세요' : '위치를 정해야 점수에 넣어요'}</span><button class="link" data-act="wk">${P.work ? '바꾸기' : '정하기'}</button></div>` : ''}</div>`;
  }).join('')}</div>`).join('');
}
function vCond() {
  const n = nCond();
  return `<div class="head"><h1>조건 바꾸기</h1>${n ? '<button class="link" data-act="reset">모두 끄기</button>' : ''}</div><div class="body"><h2>집 조건</h2>${vFl(['price', 'py', 'hh', 'yr'])}<p class="sub">${TX ? '가격은 최근 1년 실거래가로 보고, 평수는 공급면적이에요. 공급면적을 못 찾은 단지는 전용면적으로 어림해요. ' : ''}자료가 없어 모르는 단지는 '확인 필요'로 남겨 둬요.</p><h2>중요하게 볼 것</h2>${vWant()}<button class="btn row between" data-act="adv" aria-expanded="${S.adv}"><span>더 자세히 정하기</span><span class="sub">${S.adv ? '접기' : '중요한 정도, 거리, 개수'}</span></button>${S.adv ? `<p class="sub"><b>필수</b>로 정하면 기준을 벗어난 단지를 추천에서 빼요.</p>${vAdv()}` : ''}</div><div class="foot col"><span class="live" id="live">${liveT()}</span><div class="row"><button class="btn" data-act="view" data-v="map">지도에서 보기</button><button class="btn pri grow" data-act="view" data-v="rank">추천 보기</button></div></div>`;
}

/* ---------- 홈과 질문 세 가지 ---------- */
/* n: 1 지역, 2 예산과 넓이, 3 중요한 것. one: 홈에서 한 가지만 바꾸러 온 경우 */
function ask(n, one) {
  S.ask = { n, one: !!one }; S.view = 'ask'; S.pick = false; S.pin = null; S.fg = -1; S.over = '';
  const b = $('#screen .body'); if (b) b.scrollTop = 0;                   // 앞 질문에서 내린 만큼 다음 질문의 위쪽이 가려지지 않게
  if (n === 1) openReg();
  draw(); fill();
}
function askNext() {
  const a = S.ask;
  if (a.n === 1) { const x = areaOf(picks()[0]); S.scope = 'all'; S.move = true; P.last = { ...rough(x), z: 4, area: picks()[0] ? areaKey(picks()[0]) : '' }; save(); }   // 다음에 지도를 열면 고른 지역부터 보여 준다
  if (a.one) view('home'); else if (a.n < 3) ask(a.n + 1); else view('rank');
}
function askBack() { const a = S.ask; if (a.n === 1 && S.over === 'reg' && (S.q || S.gu >= 0 || S.city)) { if (S.q) S.q = ''; else if (S.gu >= 0) S.gu = -1; else S.city = ''; return drawOver(); } if (a.one || a.n === 1) view('home'); else ask(a.n - 1); }
const askHead = (t) => `<div class="head ask"><button class="icon" data-act="askback" aria-label="뒤로">${ic(I.back, 22)}</button><h1 class="grow">${t}</h1>${S.ask.one ? '' : `<span class="sub">${S.ask.n} / 3</span>`}</div>${S.ask.one ? '' : `<div class="steps" aria-hidden="true">${[1, 2, 3].map((i) => `<i class="${i <= S.ask.n ? 'on' : ''}"></i>`).join('')}</div>`}`;
function vAsk() {
  const { n, one } = S.ask; if (n === 1) return '';
  return askHead(n === 2 ? '예산과 넓이는요?' : '무엇이 중요하세요?') + `<div class="body">${n === 2 ? vFl(['price', 'py']) + (S.more2 || P.fl.hh || P.fl.yr ? vFl(['hh', 'yr']) : '<button class="btn row between" data-act="more2"><span>세대수·준공연도도 정하기</span><span class="sub">안 정해도 돼요</span></button>') + '<p class="sub">매매 기준이에요. 전용면적 <span class="nb">59㎡는</span> <span class="nb">약 24평</span>, <span class="nb">84㎡는</span> <span class="nb">약 34평</span>으로 봐요. 잘 모르겠으면 그대로 두고 넘어가도 돼요.</p>' : '<p class="sub">3개 안팎으로 고르면 단지마다 차이가 잘 보여요.</p>' + vWant()}</div><div class="foot col"><span class="live" id="live">${liveT()}</span><button class="btn pri" data-act="asknext">${one ? '다 골랐어요' : n === 2 ? '다음' : '추천 보기'}</button></div>`;
}
const areasT = () => { const l = picks(), A = areaOf(S.area); return l.length ? areaOf(l[0]).n + (l.length > 1 ? ` 외 ${l.length - 1}곳` : '') : A ? A.n + ' (마지막에 본 동네)' : ''; };
function vHome() {
  const head = `<div class="head"><h1>아파트 찾기</h1>${bigB()}</div>`, find = `<button class="btn row hfind" data-act="find">${ic(I.search, 18)}<span>아파트, 동, 역 이름으로 찾기</span></button>`;
  const nf = favs().length, news = favs().filter((id) => AP.has(id) && fresh(id)).length, fav = nf ? `<button class="btn row between" data-act="view" data-v="fav"><span>저장한 단지 ${nf}곳</span>${news ? `<span class="tag">새 거래 ${news}곳</span>` : ''}</button>` : '';
  if (!nCond() && !P.areas.length && !(P.last && P.last.area)) return head + `<div class="body"><div class="box blue"><h2 style="font-size:20px">질문 3개에 답하면<br>맞는 아파트를 찾아 드려요</h2><ol class="q3"><li>어느 지역에서 찾으세요?</li><li>예산과 넓이는요?</li><li>무엇이 중요하세요?</li></ol><button class="btn pri" data-act="ask" data-v="1">시작하기</button><span class="sub">서울과 경기도 아파트를 매매 기준으로 찾아요. 고른 내용은 언제든 바꿀 수 있어요.</span></div>${find}<button class="btn" data-act="view" data-v="map">지도부터 둘러보기</button>${fav}</div>`;
  const row = (n, t, v) => `<button class="hrow" data-act="ask1" data-v="${n}"><span class="sub">${t}</span><b class="${v ? '' : 'none'}">${esc(v || (n === 1 ? '골라 주세요' : '상관없음'))}</b><em>바꾸기</em></button>`;
  const w = wantL(), h = houseL();
  let res;
  if (S.err) res = `<div class="warn"><span>${esc(S.err)}. 연결을 확인해 주세요.</span><button class="link" data-act="reload">다시 받기</button></div>`;
  else if (IX && !poolAreas().length) res = '<button class="btn pri" data-act="ask1" data-v="1">지역 고르기</button>';
  else if (!counted()) res = '<div class="box"><b>맞는 단지를 찾고 있어요</b></div>';
  else if ((P.fl.price || P.fl.py) && poolLost()) res = lostT();
  else {
    const R = ranking(), ok = R.ok.filter(fits), wait = R.all.some((r) => r.wait) && K.on, top = wait ? [] : ok.slice(0, 3);
    res = oldT(poolGus()) + `<div class="box"><h2 style="font-size:18px">${ok.length ? `맞는 단지 ${ok.length.toLocaleString()}곳` : R.hold.length ? '필수 조건을 확인하고 있어요' : '딱 맞는 단지가 없어요'}</h2>${ok.length ? (wait ? '<span class="sub">순위를 매기고 있어요.</span>' : '') : R.hold.length ? '' : '<span class="sub">어떤 조건을 풀면 되는지, 가까운 다른 동네는 어떤지 알려 드릴게요.</span>'}${top.map((r, i) => `<button class="htop" data-act="det" data-v="${esc(r.c.id)}"><b>${i + 1}</b><span class="grow"><b>${esc(r.c.s)}</b><span class="sub">${dots([areaOf(r.c.area).n, priceT(r.c.id)].filter(Boolean).join(' · '))}</span></span>${r.s === null ? '' : `<strong class="${tone(r.s)}">${r.s}점</strong>`}</button>`).join('')}<div class="row"><button class="btn" data-act="view" data-v="map">지도에서 보기</button><button class="btn pri grow" data-act="view" data-v="rank">${ok.length ? '추천 모두 보기' : '해결 방법 보기'}</button></div></div>`;
  }
  return head + `<div class="body">${find}<div class="box" style="gap:0"><h2>지금 찾는 집</h2>${row(1, '지역', IX ? areasT() : '…')}${row(2, '예산·집', h.join(', '))}${row(3, '중요한 것', w.length > 4 ? w.slice(0, 3).join(', ') + ` 외 ${w.length - 3}개` : w.join(', '))}<div class="row between hmore"><button class="link" data-act="view" data-v="cond">조건 한눈에 보기</button><button class="link" data-act="ask" data-v="1">질문으로 다시 고르기</button></div></div>${res}${newsB()}${fav}</div>`;
}

/* 관심지역의 최근 거래: 가장 최근 계약일부터 30일. 앞 거래는 같은 단지, 같은 넓이의 바로 전 중개거래다(최근 1년 안) */
const NEWS = 30;
function newsL(fit) {
  if (!TX || !TX.last) return [];
  const end = dayN(TX.last), l = [];
  for (const c of pool()) {
    const tr = TR.get(c.id); if (!tr || nsOf(c) || (fit && !fits(evalC(c)))) continue;
    for (const t of tr) { if (fit && P.fl.py && !inPy(pyT(c.id, t))) continue; const a = t.slice(2); a.forEach((x, i) => { if (end - dayN(x[0]) < NEWS) l.push({ c, t, x, p: a.slice(i + 1).find((y) => !y[3]), one: i === a.length - 1 && t[1] === a.length, cut: i === a.length - 1 && t[1] > a.length }); }); }
  }
  return l.sort((a, b) => (a.x[0] === b.x[0] ? b.x[1] - a.x[1] : a.x[0] < b.x[0] ? 1 : -1));
}
const newsB = () => { const l = counted() && !poolGus().some((i) => trBusy.has(i) && !OLD.has(i)) ? newsL() : [], n = l.length; return n ? `<button class="btn row between" data-act="view" data-v="news"><span>우리 지역 최근 거래</span><span class="tag">한 달 ${n.toLocaleString()}건${l.some((o) => o.cut) ? ' 이상' : ''}</span></button>` : ''; };
function vNews() {
  const l = poolAreas(), h = `<div class="head" style="padding-left:4px"><button class="icon" data-act="view" data-v="home" aria-label="홈으로">${ic(I.back, 22)}</button><h1 class="grow">최근 거래</h1>${wideB()}</div>`;
  if (!l.length) return h + '<div class="body"><h2>아직 고른 지역이 없어요</h2><button class="btn pri" data-act="reg">지역 고르기</button></div>';
  if (!counted() || poolGus().some((i) => trBusy.has(i) && !OLD.has(i))) return h + `<div class="body"><h2>${S.err ? '단지 자료를 못 받았어요' : '거래를 받고 있어요'}</h2>${S.err ? '<button class="btn pri" data-act="reload">다시 받기</button>' : ''}</div>`;
  if (!TX || !TX.last) return h + `<div class="body">${lostT()}</div>`;
  const a = newsL(S.nf), row = ({ c, t, x, p, one }) => { const d = p && !x[3] ? x[1] - p[1] : 0; return `<button class="row between nr" data-act="newd" data-v="${esc(c.id)}" data-k="${t[0]}"><span class="col" style="gap:2px;min-width:0"><b>${esc(c.s)}</b><span class="sub">${dots([areaOf(c.area).n, `전용 ${x[4] ? x[4] + '㎡' : t[0] + '㎡대'}`, x[2] + '층'].join(' · '))}</span></span><span class="col" style="gap:2px;text-align:right;flex:none"><b>${eok(x[1])}</b><span class="sub">${x[3] ? '직거래' : !p ? (one ? '1년 안 첫 거래' : '') : d ? `앞 거래보다 ${d > 0 ? '+' : '-'}${manS(Math.abs(d))}` : '앞 거래와 같음'}</span></span></button>`; };
  let day = ''; const rows = a.slice(0, S.nn).map((o) => { const n = o.x[0] !== day; day = o.x[0]; return (n ? `<h2 style="font-size:15px;margin-top:6px">${dayT(day)}</h2>` : '') + row(o); }).join('');
  return h + `<div class="body">${poolLost() ? lostT() : oldT(poolGus())}<span class="sub">${esc(l.length > 1 ? `${areaOf(l[0]).n} 외 ${l.length - 1}곳` : areaOf(l[0]).n)}에서 ${dayT(TX.last)}까지 한 달 동안 계약한 매매예요. 신고는 계약 뒤 30일까지 할 수 있어 며칠 사이의 거래는 더 늘어날 수 있어요.</span>
${nCond() ? `<div class="seg half">${[['전체', false], ['조건에 맞는 단지만', true]].map(([t, v]) => `<button data-act="nf" data-v="${v ? 1 : ''}" aria-pressed="${S.nf === v}">${t}</button>`).join('')}</div>` : ''}
${a.length ? `<div class="col" style="gap:0">${rows}</div>${a.length > S.nn ? '<button class="btn" data-act="nmore">더 보기</button>' : ''}<span class="sub">앞 거래는 같은 단지, 같은 넓이의 바로 전 거래예요(직거래는 빼요). ${a.some((o) => o.cut) ? '거래가 아주 많은 넓이는 최근 몇 건만 나오고, 단지를 누르면 모두 볼 수 있어요. ' : ''}층과 방향, 수리 상태가 달라 가격이 다를 수 있어요.</span>` : `<div class="box"><b>${S.nf ? '조건에 맞는 단지에는 한 달 안의 거래가 없어요' : '한 달 안의 거래가 없어요'}</b></div>`}</div>`;
}

const pool = () => poolAreas().flatMap(inArea);
Object.assign(S, { nf: false, nn: 30, sort: 'score', prel: null, near: null, mon: '', ty: '', rng: 1, dn: 10, cs: 0, ct: 0 });   // 추천 정렬, 빠른 시작을 누르기 전의 조건, 가까운 동네, 흐름 그림에서 누른 달, 단지 화면에서 고른 면적, 흐름 기간(년), 보여 줄 거래 수, 비교하는 면적과 탭
/* 정렬: 값이 작은 순서로 놓는다. 값을 모르는 단지는 0 이고 맨 뒤로 보낸다 */
const SORT = { score: ['점수 높은 순'], price: ['가격 낮은 순', (c) => cost(c).won], per: ['전용 평당가 낮은 순', (c) => cost(c).per], hh: ['세대수 많은 순', (c) => -hhOf(c)], yr: ['새 아파트 순', (c) => -yrOf(c)] };
const setSort = () => { S.sort = Object.hasOwn(SORT, P.sort) ? P.sort : 'score'; };
setSort();
function ranking(by = 'score') {
  const all = pool().map(evalC), A = areaOf(S.area), f = SORT[by][1], v = new Map(f ? all.map((r) => [r, f(r.c) || Infinity]) : []);
  const first = (a, b) => { const x = v.get(a), y = v.get(b); return !f || x === y ? 0 : x - y; };
  return { all, ok: all.filter((r) => !r.out && !r.hold).sort((a, b) => !!a.ask - !!b.ask || first(a, b) || (b.s ?? -1) - (a.s ?? -1) || (A ? dist(a.c, A) - dist(b.c, A) : 0)), hold: all.filter((r) => r.hold), outs: all.filter((r) => r.out) };
}
/* 맞는 단지가 적을 때, 조건을 하나씩 풀면 몇 곳이 늘어나는지 실제로 다시 세어 본다 */
function relax(now) {
  const list = pool(), count = () => list.map(evalC).filter(fits).length, l = [];
  for (const k of on()) if (P.lv[k] === 3) { P.lv[k] = 2; l.push({ k, t: `${D[k].t} 필수를 중요로`, n: count() - now }); P.lv[k] = 3; }
  for (const k in FL) if (P.fl[k]) { const v = P.fl[k]; P.fl[k] = 0; l.push({ k, t: `${FL[k].t} 조건 끄기`, n: count() - now }); P.fl[k] = v; }
  return l.filter((x) => x.n > 0).sort((a, b) => b.n - a.n).slice(0, 3);
}
function vRelax(R) {
  const sure = R.ok.filter(fits).length, l = relax(sure);
  return `<div class="box"><b>${sure ? `맞는 단지가 ${sure}곳뿐이에요` : R.ok.length ? '조건에 맞는 것을 확인한 단지가 없어요' : '조건에 맞는 단지가 없어요'}</b><span class="sub">${l.length ? '조건을 하나만 풀면 이만큼 늘어나요.' : '조건을 하나만 풀어서는 늘지 않아요. 두 가지 이상 풀거나 관심지역을 더 담아 보세요.'}</span>${l.map((x) => `<button class="btn row between" style="text-align:left" data-act="relax" data-v="${x.k}"><span>${x.t}</span><b style="color:var(--navy)">+${x.n}곳</b></button>`).join('')}</div>`;
}
/* 맞는 단지가 적을 때, 5km 안의 다른 동에서 모든 조건이 확인된 단지를 찾는다. 카카오로 세는 시설 개수는 담은 뒤에 센다 */
const NEAR = 5000;
const nearKey = () => JSON.stringify([poolAreas(), P.lv, P.lim, P.fl, P.work, Object.keys(P.no)]);
async function findNear() {
  const key = nearKey(); if (S.near && S.near.key === key) return;
  const A = poolAreas().map(areaOf), me = S.near = { key, l: null, err: false };
  if (!A.length) return;
  const far = (d) => Math.min(...A.map((a) => dist(a, d))), pad = NEAR / 88000;
  const gus = IX.gu.map((_, i) => i).filter((i) => A.some((a) => cross(IX.gu[i].b, [a.lat - pad, a.lng - pad, a.lat + pad, a.lng + pad])));
  const got = await Promise.allSettled(gus.map(async (i) => { await loadGu(i); await loadTr(i); }));
  if (S.near !== me) return;
  me.err = got.some((x) => x.status === 'rejected') || (!!(P.fl.price || P.fl.py) && trLost(gus));
  const pre = new Set(poolAreas()), by = new Map();
  for (const i of gus) for (const c of GU.get(i) || []) {
    if (pre.has(c.area)) continue;
    const e = evalC(c); if (e.out || e.un.length) continue;
    by.set(c.area, [...(by.get(c.area) || []), c]);
  }
  me.l = [...by].map(([a, l]) => ({ a, l: l.sort((x, y) => hhOf(y) - hhOf(x)), d: far(areaOf(a)) })).filter((x) => x.d <= NEAR).sort((x, y) => x.d - y.d).slice(0, 6);
  still(() => { if (S.view === 'rank') drawScreen(true); });
}
function vNear() {
  const n = S.near && S.near.key === nearKey() ? S.near : null;
  if (!n || !n.l) { setTimeout(findNear, 0); return '<div class="box"><b>가까운 동네에서도 찾고 있어요</b></div>'; }
  const cnt = KEYS.some((k) => P.lv[k] === 3 && D[k].k === 'n');
  return `<div class="box"><b>${n.l.length ? '조건에 맞는 단지가 있는 가까운 동네' : '5km 안의 다른 동네에도 맞는 단지가 없어요'}</b><span class="sub">${n.l.length ? '누르면 관심지역에 담고 함께 순위를 매겨요.' + (cnt ? ' 시설 개수는 담은 뒤에 세요.' : '') : '조건을 풀거나 더 먼 지역을 담아 보세요.'}${n.err ? ' 일부 지역은 자료를 못 받아 빠졌어요.' : ''}</span>${n.l.map((x) => `<button class="btn row between" style="text-align:left;padding:8px 14px" data-act="addnear" data-v="${x.a}"><span>${esc(guName(areaOf(x.a).g))} ${esc(areaOf(x.a).n)}<br><span class="sub" style="font-weight:400">${esc(x.l[0].s)}${x.l.length > 1 ? ` 외 ${x.l.length - 1}곳` : ''}</span></span><span class="sub" style="flex:none">직선 ${m(Math.round(x.d))}</span></button>`).join('')}</div>`;
}
const mini = (r) => `<button class="mini" data-act="det" data-v="${esc(r.c.id)}"><b>${esc(r.c.s)}</b><span class="sub" style="text-align:right">${esc(r.out || r.hold)}</span></button>`;
function vRank() {
  const l = poolAreas(), pk = picks(), A = areaOf(l[0]), h = `<div class="head"><h1 class="grow">추천</h1>${A ? `<button class="link" data-act="${pk.length ? 'areas' : 'reg'}">지역 바꾸기</button>` : ''}${wideB()}</div>${cbar()}`;
  if (!A) return h + '<div class="body"><h2>아직 고른 지역이 없어요</h2><button class="btn pri" data-act="reg">지역 고르기</button></div>';
  if (poolMiss().length) return h + `<div class="body"><h2>${S.err ? '단지 자료를 못 받았어요' : '단지 자료를 받고 있어요'}</h2>${S.err ? '<button class="btn pri" data-act="reload">다시 받기</button>' : ''}</div>`;
  const R = ranking(S.sort), sure = R.ok.some(fits), rent = R.outs.filter((r) => r.ns), mine = R.outs.filter((r) => r.no), outs = R.outs.filter((r) => !r.ns && !r.no), few = R.ok.filter(fits).length < 3 && outs.length > 0, many = pk.length > 1, self = (x) => (x === '가격' || x === '평수' ? !TX : !IX.reb), un = [...new Set(R.ok.flatMap((r) => r.un))], blank = un.filter(self), lack = un.filter((x) => !self(x)), wait = R.all.some((r) => r.wait), lost = R.all.some((r) => r.n + r.wait < r.N), noTr = poolLost(), hint = few && !wait && !(noTr && (P.fl.price || P.fl.py));
  const top = R.ok.slice(0, 5), done = top.filter((r) => info(r.c.id).p).length;
  const chips = (r) => {
    const a = r.rows.slice().sort((x, y) => y.s - x.s);
    const t = !info(r.c.id).p && deal(r.c);
    return a.filter((x) => x.s >= 75).slice(0, 3).map((x) => `<span class="tag">${D[x.k].s} 좋음</span>`).join('') + a.filter((x) => x.s < 50).slice(-1).map((x) => `<span class="tag no">${D[x.k].s} 아쉬움</span>`).join('') + (t && t.n < 3 ? `<span class="tag na">1년 거래 ${t.n}건</span>` : '') + (r.ask ? `<span class="tag ask">확인 필요: ${esc(r.ask)} 모름</span>` : '');
  };
  const check = done < top.length && !wait ? `<div class="box blue"><b style="font-size:16px">상위 ${top.length}곳의 ${TX ? '지금 나온 매물 가격도' : '가격과 평수를'} 확인해 볼까요?</b><span class="sub">${P.fl.price ? `적은 가격이 고른 범위(${rgText('price', P.fl.price)})를 벗어나면 목록에서 빠져요.` : '적은 가격은 목록과 비교표에 나와요.'}</span><button class="btn pri" data-act="price">확인 시작 (${done}/${top.length})</button></div>` : '';
  return h + `<div class="body"><div class="row between"><h2 class="grow" style="font-size:17px">${l.length > 1 ? `관심지역 ${l.length}곳 순위` : `${esc(guName(A.g))} ${esc(A.n)} 순위`}</h2>${R.ok.length > 1 ? `<select class="srt" aria-label="정렬" data-in="sort">${Object.keys(SORT).map((k) => `<option value="${k}"${S.sort === k ? ' selected' : ''}>${SORT[k][0]}</option>`).join('')}</select>` : ''}</div>
${many ? `<div class="scopes"><button class="opt" data-act="scope" data-v="all" aria-pressed="${l.length > 1}">전체</button>${pk.map((a) => `<button class="opt" data-act="scope" data-v="${a}" aria-pressed="${l.length === 1 && l[0] === a}">${esc(areaOf(a).n)}</button>`).join('')}</div>` : ''}
${many && l.length === 1 ? `<button class="btn" data-act="drop" data-v="${l[0]}">${esc(A.n)} 빼기</button>` : ''}
${wait && !K.on ? `<div class="warn"><span>시설 개수는 카카오 지도를 켜야 받아 와요. 지금은 나머지 항목으로만 계산했어요.</span><button class="link" data-act="view" data-v="map">켜기</button></div>` : wait ? '<div class="warn" style="padding:10px 12px">시설 개수를 받는 중이라 순위가 바뀔 수 있어요.</div>' : lost ? '<div class="warn"><span>일부 시설 개수를 못 받았어요.</span><button class="link" data-act="retry">다시 받기</button></div>' : ''}
${noTr ? lostT() : oldT(poolGus())}
${hint && !sure ? vRelax(R) + vNear() : ''}
${hint || R.ok.length ? '' : `<div class="box"><b>${R.hold.length ? '아직 확인이 끝난 단지가 없어요' : '조건에 맞는 단지가 없어요'}</b><span class="sub">${R.hold.length ? (!wait ? '필수로 고른 시설 개수를 못 받았어요. 위의 다시 받기를 눌러 주세요.' : K.on ? '필수로 고른 시설 개수를 세고 있어요.' : '필수로 고른 시설 개수는 카카오 지도를 켜야 셀 수 있어요.') : '필수 기준을 넓히거나 관심지역을 더 담아 보세요.'}</span></div>`}
${R.ok.length > 1 && (S.sort === 'price' || S.sort === 'per') ? `<span class="sub">${P.fl.py ? '' : '평수를 고르지 않아 단지마다 거래가 가장 많은 평수로 견줘요. '}가격을 모르는 단지는 맨 뒤에 있어요.</span>` : ''}
${on().length && R.ok.length ? '<span class="sub">점수는 고른 조건에 맞는 정도예요. 100점이 가장 좋아요.</span>' : ''}
${R.ok.slice(0, S.more).map((r, i) => { const b = badge(r), p = priceT(r.c.id), per1 = S.sort === 'per' && cost(r.c).per ? `전용 평당 ${Math.round(cost(r.c).per).toLocaleString()}만` : ''; return `<button class="card" data-act="det" data-v="${esc(r.c.id)}"><span class="top">${b ? `<span class="big ${b[1]}">${b[0]}</span>` : ''}<span class="col"><b>${i + 1}. ${esc(r.c.s)}</b>${p || per1 ? `<span class="pr">${dots([p, per1].filter(Boolean).join(' · '))}</span>` : ''}<span class="sub">${esc(areaOf(r.c.area).n)} · ${esc(basic(r.c))}</span><span class="sub">${esc(r.c.stN)} ${m(r.c.st)}</span></span></span>${chips(r) ? `<span class="tags">${chips(r)}</span>` : ''}${r.n < r.N && r.s !== null ? `<span class="sub">${r.N}개 중 ${r.n}개 항목으로 계산했어요</span>` : ''}</button>${i === top.length - 1 ? check : ''}`; }).join('')}
${R.ok.length > S.more ? '<button class="btn" data-act="more">더 보기</button>' : ''}
${hint && sure ? vRelax(R) + vNear() : ''}
${blank.length && !noTr ? `<div class="warn" style="padding:10px 12px"><span>${blank.join(', ')} 조건은 직접 적은 단지에만 적용돼요. 아직 안 적은 곳도 목록에 남아 있어요.</span></div>` : ''}
${lack.length && !noTr ? `<div class="warn" style="padding:10px 12px"><span>${lack.map((x) => `${x === '가격' ? '최근 1년 실거래가' : x === '평수' ? '고른 평수의 최근 1년 거래가' : x + ' 자료가'} 없는 단지 ${R.ok.filter((r) => r.un.includes(x)).length}곳`).join(', ')}은 조건에 맞는지 몰라서 목록 뒤쪽에 '확인 필요'로 남겨 뒀어요.</span></div>` : ''}
${R.hold.length ? `<h2>확인 필요</h2><span class="sub">필수 조건을 아직 확인하지 못해 순위에 넣지 않았어요.</span>${R.hold.map(mini).join('')}` : ''}
${outs.length ? `<button class="btn" data-act="outs" aria-expanded="${S.outOpen}">조건에서 빠진 단지 ${outs.length}곳 ${S.outOpen ? '접기' : '보기'}</button>${S.outOpen ? outs.map(mini).join('') : ''}` : ''}
${mine.length ? `<button class="btn" data-act="mines" aria-expanded="${S.noOpen}">내가 뺀 단지 ${mine.length}곳 ${S.noOpen ? '접기' : '보기'}</button>${S.noOpen ? '<span class="sub">단지를 누르면 다시 추천에 넣을 수 있어요.</span>' + mine.map((r) => mini({ ...r, out: '다시 보기' })).join('') : ''}` : ''}
${rent.length ? `<button class="btn" data-act="rents" aria-expanded="${S.rentOpen}">매매로 살 수 없는 단지 ${rent.length}곳 ${S.rentOpen ? '접기' : '보기'}</button>${S.rentOpen ? '<span class="sub">단지 전체가 임대이거나 사택이라 순위에서 뺐어요.</span>' + rent.map(mini).join('') : ''}` : ''}</div>`;
}

/* 만원 → 전용 평당가 */
const perT = (won, t) => (won && t ? Math.round(won * PY / midM2(t)).toLocaleString() + '만' : '');
const supPer = (won, u) => Math.round(won * PY / supMid(u)).toLocaleString() + '만';
const perNote = (id) => { const x = perT(parseFloat(S.dp) * 10000, typeOf(id, S.dm)); return x ? `전용 평당 ${x} 원 · 오늘 날짜로 저장돼요` : '확인한 날짜는 자동으로 저장돼요.'; };
/* 매물의 면적 고르기: 실거래가 있던 면적 중에서 고른다 */
const typeSel = (id, k, v) => `<label class="fld">넓이 (전용면적)<select data-in="${k}"><option value="">고르기</option>${(TR.get(id) || []).slice().sort((a, b) => a[0] - b[0]).map((t) => `<option value="${t[0]}"${+v === t[0] ? ' selected' : ''}>${m2T(t)} (${m2P(t) || pyeong(t[0])})</option>`).join('')}</select></label>`;
function vPrice() {
  const c = AP.get(S.top[S.pi]), last = S.pi >= S.top.length - 1;
  return `<div class="head" style="padding-left:4px"><button class="icon" data-act="view" data-v="rank" aria-label="추천 목록으로">${ic(I.back, 22)}</button><h1 class="grow">가격 확인</h1><span class="sub">${S.pi + 1} / ${S.top.length}</span></div><div class="body">
<div class="row" style="gap:6px">${S.top.map((_, i) => `<i style="flex:1;height:5px;border-radius:3px;background:${i <= S.pi ? 'var(--navy)' : '#CCD3DF'}"></i>`).join('')}</div>
<div><h2 style="font-size:22px">${esc(c.n)}</h2><span class="sub">${esc(areaOf(c.area).n)} · ${esc(basic(c))}</span></div>
<b>1. 매물 화면에서 가격 보기</b>${links(c)}${S.back ? '<div class="box blue">보고 온 가격을 바로 적어 주세요.</div>' : ''}
<b>2. 본 가격 적기 (매매)</b><div class="g2"><label class="fld">가격 (억)<input inputmode="decimal" data-in="dp" value="${esc(S.dp)}" placeholder="예: 9.8"></label>${TR.has(c.id) ? typeSel(c.id, 'dm', S.dm) : `<label class="fld">평수 (공급면적)<input inputmode="decimal" data-in="da" value="${esc(S.da)}" placeholder="예: 32"></label>`}<label class="fld">세대수 (선택)<input inputmode="numeric" data-in="dh" value="${esc(S.dh)}" placeholder="${hhOf(c) || '예: 840'}"></label><label class="fld">준공연도 (선택)<input inputmode="numeric" data-in="dy" value="${esc(S.dy)}" placeholder="${yrOf(c) || '예: 2009'}"></label></div><span class="sub" id="per">${perNote(c.id)}</span></div>
<div class="foot"><button class="btn" data-act="skip">건너뛰기</button><button class="btn pri grow" id="sp" data-act="saveP"${parseFloat(S.dp) ? '' : ' disabled'}>${last ? '저장하고 목록 보기' : '저장하고 다음 단지'}</button></div>`;
}
const links = (c) => `<div class="g2"><button class="btn" data-act="naver" data-v="${esc(c.id)}">네이버 부동산</button><button class="btn" data-act="kb" data-v="${esc(c.id)}">KB부동산</button></div><span class="sub">KB부동산은 단지 이름을 복사한 뒤 열어요.</span>`;
const scoreT = (r) => (r.out ? outN(r) : r.hold ? '확인 필요' : r.s === null ? (r.ask ? '확인 필요' : '점수 없음') : r.s + '점' + (r.ask ? ' (확인 필요)' : ''));

/* 관심 단지에 새 실거래가 올라왔는지: 마지막으로 단지 화면을 열었을 때 있던 거래(P.sd)와 견준다. 신고는 계약 뒤 30일까지 할 수 있어 이미 본 거래보다 앞선 계약이 나중에 올라오기도 하므로,
   계약일만 견주지 않는다. 예전에는 계약일 하나만 적어 두었다(글자) */
const dealKeys = (id) => (TR.get(id) || []).flatMap((t) => t.slice(2).map((x) => ({ k: [t[0], x[0], x[1], x[2]].join('|'), a: String(t[0]), x })));
function newDeals(id) {
  const o = P.sd[id], l = dealKeys(id); if (!o) return [];
  if (!Array.isArray(o)) return l.filter((y) => y.x[0] > o);
  const was = new Set(o), by = {}; let top = '';
  for (const k of o) { const [a, d] = k.split('|'); (by[a] = by[a] || []).push(d); if (d > top) top = d; }
  if (!top && TX) top = TX.last;                                              // 거래가 하나도 없을 때 저장한 단지
  /* 넓이마다 최근 몇 건만 있어서, 취소된 거래의 빈자리에 더 옛 거래가 들어온 것은 새 거래가 아니다. 두 달 넘게 앞선 계약도 마찬가지 */
  return l.filter((y) => !was.has(y.k) && dayN(top || y.x[0]) - dayN(y.x[0]) < 60 && !((by[y.a] || []).length >= 5 && y.x[0] < by[y.a].reduce((p, q) => (p < q ? p : q))));
}
function seenDeal(id) { const l = dealKeys(id).map((y) => y.k); const c = AP.get(id);
  if ((l.length || (c && TX && trGu.has(c.gu) && !trBusy.has(c.gu))) && P.fav[id] && !(P.sd[id] && !l.length) && String(P.sd[id]) !== String(l)) { P.sd[id] = l; save(); } }
function fresh(id) {
  const l = newDeals(id).sort((a, b) => (a.x[0] < b.x[0] ? 1 : -1)); if (!l.length) { if (!Array.isArray(P.sd[id])) seenDeal(id); return ''; }
  return `새 거래 ${l.length > 1 ? l.length + '건, 최근 ' : ''}전용 ${l[0].x[4] || l[0].a}㎡ ${eok(l[0].x[1])} · ${dayT(l[0].x[0])}`;
}
const favs = () => Object.keys(P.fav).sort((a, b) => P.fav[a] - P.fav[b]);
/* 비교표에 넣는 실제 값. 점수만 있으면 무엇이 얼마나 다른지 알 수 없다 */
function fact(c, k) {
  const v = val(c, k); if (v == null) return '';
  return { st: () => `${c.stN} ${m(v)}`, sc: () => `${c.scN} ${m(v)}`, pk: () => (v ? m(v) : '바로 옆'), wk: () => v.toFixed(1) + 'km', sl: () => v + '%' }[k]?.() ?? (D[k].k === 'n' ? cntT(c, k) : m(v));
}
const redrawSeen = () => { if (S.over === 'reg') drawOver(); else drawScreen(); };
function seenApt(c) { const v = [c.id, c.s.slice(0, 50), IX.gu[c.gu].c]; P.vs = [v, ...P.vs.filter((x) => x[0] !== c.id)].slice(0, MAXV); save(); }
const guOf = (code) => IX.gu.findIndex((g) => g.c === code);
/* 최근 본 단지. 이름과 구만 적어 두어 단지 자료를 받지 않고도 바로 보여 준다 */
function vSeen(few) {
  const l = P.vs.filter((v) => IX && guOf(v[2]) >= 0 && (few || !P.fav[v[0]])); if (!l.length) return '';
  if (few) return `<h2>최근 본 단지</h2><div class="tags">${l.slice(0, 4).map((v) => `<button class="opt" style="padding:0 14px" data-act="seen" data-v="${esc(v[0])}">${esc(v[1])}</button>`).join('')}</div>`;   // 찾기 화면은 구 목록이 밀리지 않게 몇 곳만
  return `<div class="row between"><h2>최근 본 단지</h2><button class="link" data-act="unseen">모두 지우기</button></div><div class="list">${l.map((v) => `<button data-act="seen" data-v="${esc(v[0])}"><b>${esc(v[1])}</b><span>${esc(guName(guOf(v[2])))}</span></button>`).join('')}</div>`;
}
function vFav() {
  const ids = favs(), l = ids.map((id) => AP.get(id)).filter(Boolean), cp = l.filter((c) => P.cmp[c.id]).slice(0, 3);
  const old = ids.length && Date.now() - P.bk > 7 * 864e5;
  return `<div class="head"><h1>저장한 단지</h1>${ids.length ? wideB() : ''}</div><div class="body">${old ? `<div class="warn"><span>${P.bk ? '백업한 지 7일이 넘었어요.' : '아직 백업한 적이 없어요.'} 기록은 이 폰에만 있어요.</span><button class="link" data-act="backup">백업</button></div>` : ''}
${ids.length ? '<span class="sub">2~3곳을 체크하고 아래 단추를 누르면 비교해요.</span>' + l.map((c) => `<div class="row" style="background:#fff;border:1px solid var(--line);border-radius:10px;gap:0"><label style="width:48px;height:56px;display:grid;place-items:center"><input type="checkbox" data-act="cmp" data-v="${esc(c.id)}"${P.cmp[c.id] ? ' checked' : ''} aria-label="${esc(c.n)} 비교하기"></label><button class="grow col" style="min-height:56px;padding:8px 14px 8px 0;justify-content:center;gap:2px;align-items:flex-start;border:0;background:none;text-align:left" data-act="det" data-v="${esc(c.id)}"><b>${esc(c.n)}</b><span class="sub">${dots([scoreT(evalC(c)), priceT(c.id)].filter(Boolean).join(' · '))}</span>${lastT(c) ? `<span class="sub">${dots(lastT(c))}</span>` : ''}${fresh(c.id) ? `<span class="tag">${esc(fresh(c.id))}</span>` : ''}</button></div>`).join('') + (l.length < ids.length ? `<span class="sub">${S.favBusy ? '저장한 단지를 불러오고 있어요.' : `${ids.length - l.length}곳은 지금 자료에서 찾지 못했어요. 적어 둔 기록은 그대로 있어요.`}</span>` : '') : '<h2>저장한 단지가 없어요</h2><span class="sub">단지 화면에서 별 모양의 저장 단추를 누르면 여기에 모여요.</span>'}${vSeen()}</div>${l.length > 1 ? `<div class="foot"><button class="btn pri grow" data-act="view" data-v="cmp"${cp.length > 1 ? '' : ' disabled'}>${cp.length > 1 ? `${cp.length}곳 비교하기` : '비교할 단지를 2곳 이상 체크해 주세요'}</button></div>` : ''}`;
}
/* ---------- 비교 ---------- */
const CO = ['#2A56C6', '#C2410C', '#0F8A6B'];       // 단지 색. 색을 구별하기 어려워도 알 수 있게 늘 번호와 함께 쓴다
const cmpL = () => favs().map((id) => AP.get(id)).filter((c) => c && P.cmp[c.id]).slice(0, 3);
const no = (i) => `<i class="no" style="background:${CO[i]}">${i + 1}</i>`;
/* 견줄 수 있는 넓이: 전용 3㎡ 안쪽을 같은 넓이로 본다. 거래가 많은 면적을 중심으로 묶는다 */
const near3 = (id, z) => (TR.get(id) || []).filter((t) => Math.abs(t[0] - z) <= 3).sort((a, b) => Math.abs(a[0] - z) - Math.abs(b[0] - z) || b[1] - a[1])[0] || null;
function sizes(l) {
  const by = new Map(); for (const c of l) for (const t of TR.get(c.id) || []) by.set(t[0], (by.get(t[0]) || 0) + t[1]);
  const o = []; for (const [z, n] of [...by].sort((a, b) => b[1] - a[1])) if (!o.some((x) => Math.abs(x.z - z) <= 3)) o.push({ z, n, k: l.filter((c) => near3(c.id, z)).length });
  const both = o.filter((x) => x.k > 1); return (both.length ? both : o).sort((a, b) => a.z - b.z);
}
/* 비교에 쓰는 공급면적: 같은 넓이에 직접 적은 평수가 있으면 그 값(네 번째가 1), 없으면 건축물대장 값 */
const supC = (c, t) => { const x = info(c.id); return !t ? null : x.a && +x.m === t[0] ? [x.a * PY, x.a * PY, false, 1] : supOf(c.id, t); };
/* 비교에서 고르는 넓이 단추. 묶음은 늘 전용면적이고, 공급을 고르면 그 묶음 단지들의 공급면적을 크게 적는다 */
function sizeB(l, x, on) {
  const us = P.av ? l.map((c) => supC(c, near3(c.id, x.z))).filter(Boolean).map(supMid) : [], f = (v) => (P.au ? (v / PY).toFixed(1) : String(Math.round(v))), k = P.au ? '평' : '㎡', e = `${f(x.z)}${k} 안팎`, a = us.length && f(Math.min(...us)), b = us.length && f(Math.max(...us)), n = x.k < l.length ? `${x.k}곳` : '';
  return `<button class="opt${P.av ? ' ty' : ''}" data-act="cs" data-v="${x.z}" aria-pressed="${on}">${P.av ? `${us.length ? (a === b ? a : `${a}~${b}`) + k : '공급 확인 전'}<small>전용 ${e}${n && ' · ' + n}</small>` : e + (n && ` <small>${n}</small>`)}</button>`;
}
function vCmp() {
  const l = cmpL(), head = `<div class="head" style="padding-left:4px"><button class="icon" data-act="view" data-v="fav" aria-label="저장한 단지로">${ic(I.back, 22)}</button><h1 class="grow">비교</h1>${wideB()}</div>`;
  if (l.length < 2) return head + '<div class="body"><h2>비교할 단지를 2곳 이상 체크해 주세요</h2><button class="btn pri" data-act="view" data-v="fav">저장한 단지로 가기</button></div>';
  const zs = sizes(l), z = zs.find((x) => x.z === S.cs) || zs.slice().sort((a, b) => b.k - a.k || (P.fl.py ? inPy(pyOf(b.z)) - inPy(pyOf(a.z)) : 0) || b.n - a.n)[0], ts = l.map((c) => (z ? near3(c.id, z.z) : null)), rp = ts.map((t) => t && rep(t)), ds = l.map((c, i) => (ts[i] ? dealsOf(c, ts[i][0]) : [])), rs = l.map(evalC), us = l.map((c, i) => supC(c, ts[i])), miss = '<span class="sub">없음</span>';
  /* 칸: 큰 글씨 하나와 작은 설명. best 는 클수록 좋은 값이고, 모르면 null */
  const cell = (b, s) => `<b>${String(b).replace(/^([\d.]+~)([\d.]+(?:㎡|평))$/, '$1<wbr><span style="white-space:nowrap">$2</span>')}</b>${s ? `<span class="sub">${String(s).replace(/([\d.]+~)([\d.]+(?:㎡|평))/g, '$1<wbr><span class="nb">$2</span>').replace('일부 타입', '<span class="nb">일부 타입</span>')}</span>` : ''}`;
  const line = (n, get, best) => { const v = l.map((c, i) => get(c, i)), b = best ? l.map((c, i) => best(c, i) ?? null) : [], known = b.filter((x) => x !== null), mx = Math.max(...known), win = known.length > 1 && known.some((x) => x !== mx); return `<tr><th scope="row">${n}</th>${v.map((x, i) => `<td${win && b[i] === mx ? ' class="best"' : ''}>${x || miss}</td>`).join('')}</tr>`; };
  const table = (rows) => `<table class="cmp"><thead><tr><th scope="col"><span class="sub">비교</span></th>${l.map((c, i) => `<th scope="col"><button data-act="det" data-v="${esc(c.id)}">${no(i)}${esc(c.s)}</button></th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>`;
  const needs = l.map((c, i) => (ts[i] ? fund(rp[i].won / 10000, midM2(ts[i]) > 85, ltvOf(c.gu)) : null)), perW = (i) => (ts[i] ? rp[i].won * PY / midM2(ts[i]) : 0), neg = (v) => (v ? -v : null);
  const pick = zs.length ? `${oldT(l.map((c) => c.gu))}<div class="col" style="gap:6px">${unitB('전용면적이 비슷한 집끼리 비교해요')}<div class="scopes" role="group" aria-label="넓이 고르기">${zs.map((x) => sizeB(l, x, x === z)).join('')}</div>${ts.some((t) => !t) ? `<span class="sub">${l.filter((_, i) => !ts[i]).map((c) => esc(c.s)).join(', ')}에는 1년 안에 이 넓이의 거래가 없어요.</span>` : ''}</div>` : l.some((c) => trBusy.has(c.gu)) ? '<span class="sub">실거래가를 받고 있어요.</span>' : trLost(l.map((c) => c.gu)) ? lostT() : '<span class="sub">세 단지 모두 최근 1년 실거래가를 찾지 못했어요.</span>'.replace('세 단지', '고른 단지');
  const leg = '<span class="sub">파란 칸이 더 유리한 값이에요.</span>'; let h = '';
  if (S.ct === 0) {
    /* 한 줄 결론: 값을 둘 이상 알고, 가장 좋은 곳이 하나일 때만 적는다 */
    const win = (t, val, show) => { const v = l.map((c, i) => val(c, i) || 0), k = v.filter(Boolean); if (k.length < 2) return ''; const mn = Math.min(...k); if (k.filter((x) => x === mn).length > 1) return ''; const i = v.indexOf(mn); return `<div class="wn"><span class="sub">${t}</span><b>${no(i)}${esc(l[i].s)}</b><span>${show(l[i], i)}</span></div>`; };
    const sum = win('가격 낮음', (c, i) => rp[i] && rp[i].won, (c, i) => eok(rp[i].won)) + (P.av && ts.every((t, i) => !t || us[i]) ? win('공급 평당 낮음', (c, i) => us[i] && rp[i].won / supMid(us[i]), (c, i) => supPer(rp[i].won, us[i])) : win('전용 평당 낮음', (c, i) => perW(i), (c, i) => Math.round(perW(i)).toLocaleString() + '만')) + win('역 가까움', (c) => c.st, (c) => m(c.st)) + win('새 아파트', (c) => (yrOf(c) ? 3000 - yrOf(c) : 0), (c) => yrOf(c) + '년') + win('큰 단지', (c) => (hhOf(c) ? 1e6 - hhOf(c) : 0), (c) => hhOf(c).toLocaleString() + '세대');
    const two = (a, b) => (P.av ? [b, a] : [a, b]), un = (m2, py) => (P.au && py ? cell(py, m2) : cell(m2, py));      // 고른 종류를 먼저, 고른 단위를 크게
    h = `${sum ? `<div class="box" style="gap:0;padding:6px 14px"><h2 style="padding:6px 0">한눈에</h2>${sum}</div>` : ''}${table([
      ...two(line('전용면적', (c, i) => ts[i] && un(m2T(ts[i]), m2P(ts[i]) || (P.au ? exT(ts[i]) : ''))),
        line('공급면적', (c, i) => { const u = us[i]; if (!u) return ts[i] && '<span class="sub">확인 전</span>'; const a = u[3] ? u[0].toFixed(1) + '㎡' : supT(u), b = supP(u.slice(0, 2)), n = u[3] ? ' · 직접 입력' : u[2] ? ' · 일부 타입' : ''; return P.au ? cell(b, a + n) : cell(a, b + n); })),
      line('최근 계약', (c, i) => ts[i] && cell(eok(ts[i][2][1]), `${dayT(ts[i][2][0])}<br>${ts[i][2][2]}층${ts[i][2][3] ? ' 직거래' : ''}`)),
      line('대표 가격', (c, i) => ts[i] && cell(eok(rp[i].won), rp[i].k > 1 ? `최근 ${rp[i].k}건 가운데값` : '1건'), (c, i) => rp[i] && -rp[i].won),
      line('필요한 내 돈', (c, i) => { const n = needs[i]; return n && cell(eok(n.cash), `대출 ${eok(n.loan)}<br>매달 ${payB(n)}만${n.gap === null ? '' : `<br><span class="${n.gap < 0 ? 'lack' : 'left'}">${cashT(n.gap)}</span>`}`); }, (c, i) => needs[i] && -needs[i].cash).replace('<tr', '<tr data-fd'),
      needs.some(Boolean) ? `<tr><th scope="row">대출 이자</th><td colspan="${l.length}"><label class="row">${irB()}<span class="sub">눌러서 바꿔요 · ${P.ly}년 동안 갚기</span></label></td></tr><tr><th scope="row">내 자금</th><td colspan="${l.length}"><button class="btn sm" style="margin:0" data-act="ct" data-v="4">${P.my === null ? '내 돈 적고 대출 바꿔 보기' : `내 돈 ${P.my}억 · 대출 바꿔 보기`}</button></td></tr>` : '',
      ...two(line('전용 평당', (c, i) => ts[i] && cell(perT(rp[i].won, ts[i])), (c, i) => neg(perW(i))),
        line('공급 평당', (c, i) => (us[i] ? cell(supPer(rp[i].won, us[i])) : ts[i] && '<span class="sub">확인 전</span>'), (c, i) => (us[i] ? -rp[i].won / supMid(us[i]) : null))),
      line('세대수', (c) => hhOf(c) && cell(hhOf(c).toLocaleString()), (c) => hhOf(c) || null),
      line('준공', (c) => yrOf(c) && cell(yrOf(c) + '년'), (c) => yrOf(c) || null),
      line('가까운 역', (c) => cell(m(c.st), esc(c.stN)), (c) => -c.st),
      line('총점', (c, i) => esc(scoreT(rs[i])), (c, i) => (rs[i].out ? null : rs[i].s))])}${leg}${l.some((c) => tight(c.gu)) && ts.some(Boolean) ? fstB() : ''}<span class="sub">대표 가격은 석 달 안 최근 거래(최대 5건)의 가운데값이고 직거래는 뺐어요. 필요한 내 돈은 ${lmOf() === 'max' ? '대출을 한도까지 받고' : '자금에서 고른 대출로'} 세금과 중개보수를 더한 어림값이고, 규제지역인지에 따라 대출이 달라요. 공급면적은 건축물대장에서 전용면적에 계단, 복도, 벽체 같은 주거공용을 더한 값이에요. 찾지 못한 곳은 어림하지 않고 "확인 전"으로 둬요.</span>`;
  } else if (S.ct === 1) {
    const ready = ds.every((x) => x), ok = l.map((c, i) => i).filter((i) => ds[i] && ds[i].length);
    h = !ready ? (ds.includes(false) ? noDeals : '<span class="sub">거래를 받고 있어요.</span>') : !ok.length ? '' : `<div class="row between"><h2>가격 흐름</h2>${rngB()}</div><div class="lg">${ok.map((i) => `<span>${no(i)}${esc(l[i].s)}</span>`).join('')}</div>${chart(ok.map((i) => ({ n: l[i].s, co: CO[i], l: ds[i] })), 'c')}${table([
      line('최근 반년', (c, i) => { if (!ts[i]) return ''; const x = half(ds[i]); return x.pct === null ? cell('거래 적음', `${x.n1}건 → ${x.n2}건`) : cell(Math.abs(x.pct) < 1 ? '비슷' : `${Math.abs(x.pct)}% ${x.pct > 0 ? '오름' : '내림'}`, `${eok(x.w1)} → ${eok(x.w2)}`); }),
      line('1년 거래', (c, i) => ts[i] && cell(ts[i][1] + '건')),
      line(span() > 12 ? `최근 ${span()}달 최고` : '1년 최고', (c, i) => { const t = ds[i].filter((x) => !x[3]).reduce((p, x) => (!p || x[1] > p[1] ? x : p), null); return t && cell(eok(t[1]), dayT(t[0])); }),
      line('최근 계약', (c, i) => ds[i].slice(0, 5).map((x) => `<span class="dv"><b>${eok(x[1])}</b><span class="sub">${dayT(x[0])}<br>${x[2]}층${x[3] ? ' 직거래' : ''}</span></span>`).join(''))])}<span class="sub">최근 반년은 그 앞 반년과 가운데값을 견준 거예요. 층과 동이 섞여 있어 참고용이에요.</span>`;
  } else if (S.ct === 2) {
    const same = (c, i) => { const g = gap(c); return g && ts[i] === g.t ? g : null; };
    h = table([
      line('매물 가격', (c) => (info(c.id).p ? cell(esc(info(c.id).p) + '억', `${esc(info(c.id).d)} 확인`) : '<span class="sub">안 적음</span>'), (c, i) => (same(c, i) ? -parseFloat(info(c.id).p) : null)),
      line('넓이·층', (c) => { const x = info(c.id), t = x.m && typeOf(c.id, x.m); const u = P.av && supC(c, t); return t || x.f ? cell(!t ? '' : !u ? exT(t) : u[3] && !P.au ? u[0].toFixed(1) + '㎡' : arT(u.slice(0, 2)), [t && (u ? '공급' : '전용'), x.f && esc(x.f) + '층'].filter(Boolean).join(' · ')) : ''; }),
      line('최근 실거래', (c, i) => ts[i] && cell(eok(ts[i][2][1]), dayT(ts[i][2][0]))),
      line('실거래와 차이', (c, i) => { const g = same(c, i); return g ? cell(`${g.d > 0 ? '+' : g.d < 0 ? '-' : ''}${eok(Math.abs(g.d))}`, `${g.d > 0 ? '+' : ''}${g.pct}%`) : info(c.id).p ? `<span class="sub">${info(c.id).m ? '넓이가 달라 견주지 않아요' : '넓이를 골라 주세요'}</span>` : ''; }, (c, i) => { const g = same(c, i); return g && -g.pct; }),
      line('매물 보기', (c) => `<button class="btn sm" data-act="naver" data-v="${esc(c.id)}">네이버</button><button class="btn sm" data-act="det" data-v="${esc(c.id)}" data-k="2">적기</button>`)]) + leg + '<span class="sub">매물은 공식으로 받아 올 수 있는 자료가 없어요. 네이버에서 보고 적으면 실거래와 바로 견줘 드려요.</span>';
  } else if (S.ct === 4) {
    h = !needs.some(Boolean) ? '' : `<h2>내 돈으로 계산하기</h2>${fundB(l.some((c, i) => needs[i] && tight(c.gu)))}<div data-fd>${table([
      line('내 돈과 견주면', (c, i) => { const n = needs[i]; return n && (n.gap === null ? '<span class="sub">내 돈을 적으면 나와요</span>' : `<b class="${n.gap < 0 ? 'lack' : 'left'}">${cashT(n.gap)}</b>`); }),
      line('필요한 내 돈', (c, i) => needs[i] && cell(manS(needs[i].cash)), (c, i) => needs[i] && -needs[i].cash),
      line('대출', (c, i) => needs[i] && cell(manS(needs[i].loan), needs[i].cut ? '한도라서 여기까지' : `한도 ${manS(needs[i].top)}`)),
      line('매달 갚을 돈', (c, i) => needs[i] && `<b>${payB(needs[i])}만</b>`, (c, i) => needs[i] && -needs[i].pay),
      line('이자 합계', (c, i) => needs[i] && cell(manS(needs[i].int), `${P.ly}년 동안`)),
      line('대표 가격', (c, i) => needs[i] && cell(eok(rp[i].won))),
      line('취득세 등', (c, i) => needs[i] && cell(manS(needs[i].tax))),
      line('중개 보수', (c, i) => needs[i] && cell(manS(needs[i].fee), '최대')),
      line('모두 더하면', (c, i) => needs[i] && cell(manS(needs[i].total), '집값, 세금, 중개보수'))])}</div>${leg}<span class="sub">필요한 내 돈은 모두 더한 값에서 대출을 뺀 금액이에요. 집이 한 채가 될 때의 세금이고, 이미 집이 있으면 세금이 커지고 대출이 안 될 수 있어요. 대출 한도는 ${LOAN.at} 기준으로 규제지역은 집값의 ${P.fst ? '70%(생애최초)' : '40%'}, 그 밖은 70%이고, 15억까지 6억, 25억까지 4억, 그 위는 2억을 넘지 않아요. 소득과 다른 빚에 따라 더 적게 나올 수 있으니 은행에서 확인해 주세요.${fstT(Math.min(...rp.filter(Boolean).map((x) => x.won / 10000)))}</span>`;
  } else h = table([line('총점', (c, i) => esc(scoreT(rs[i])), (c, i) => (rs[i].out ? null : rs[i].s)),
    ...on().map((k) => line(k === 'sl' ? '경사' : D[k].s, (c) => { const s = score(c, k); return s === null ? '<span class="sub">못 받음</span>' : cell(s + '점', esc(fact(c, k))); }, (c) => score(c, k))),
    ...['st', 'sc', 'bu', 'pk', 'qu', 'sl'].filter((k) => !on().includes(k)).map((k) => line({ sl: '경사', qu: '큰길에서' }[k] || D[k].s, (c) => esc(fact(c, k)), (c) => (k === 'qu' ? c[k] : -c[k]))),
    line('메모', (c) => esc(info(c.id).memo))]) + leg + '<span class="sub">거리는 모두 직선거리예요.</span>';
  return head + `<div class="tabs five">${[['핵심', 0], ['자금', 4], ['실거래 추세', 1], ['매물', 2], ['동네·점수', 3]].map(([t, k]) => `<button data-act="ct" data-v="${k}" aria-pressed="${S.ct === k}">${t}</button>`).join('')}</div><div class="body">${S.ct !== 3 ? pick : ''}${h}</div>`;
}
/* 관심 단지는 여러 구에 흩어져 있을 수 있어 검색 자료로 구를 찾아 받는다 */
async function loadFavs() {
  const miss = favs().filter((id) => !AP.has(id)); if (!miss.length || S.favBusy) return;
  S.favBusy = true;
  try { await loadSearch(); const g = new Set(SR.apt.filter((a) => miss.includes(a[1])).map((a) => a[2])); await Promise.all([...g].map(loadGu)); } catch { say('저장한 단지를 불러오지 못했어요. 연결을 확인해 주세요'); }
  S.favBusy = false; if (S.view === 'home') drawScreen(); if (S.view === 'fav') { need(favs().map((id) => AP.get(id)).filter(Boolean)); drawScreen(); }
}

function vTools() {
  return `<div class="head"><h1>더보기</h1></div><div class="body">
<div class="box"><div class="row between"><div><b style="font-size:16px">글씨 크기</b><div class="sub">화면과 지도 이름표가 함께 커져요.</div></div>${bigB()}</div></div>
<div class="box"><b style="font-size:16px">백업</b><span class="sub">${P.bk ? '마지막 백업: ' + new Date(P.bk).toLocaleDateString('ko-KR') : '아직 백업한 적이 없어요.'} 저장한 단지 ${favs().length}곳과 적은 내용은 이 폰에만 있어요.</span><button class="btn pri" data-act="backup">백업 파일 저장</button><button class="btn" data-act="pick">백업 파일에서 복원</button><span class="sub">카카오 키는 백업에 넣지 않아요.</span></div>
<div class="box"><b style="font-size:16px">대출 계산</b><div class="g2"><label class="fld">대출금 (억)<input inputmode="decimal" data-in="ln" id="ln" placeholder="예: 4"></label><label class="fld">연 이자 (%)<input inputmode="decimal" data-in="ln" id="lr" placeholder="예: 4.2"></label><label class="fld">기간 (년)<input inputmode="numeric" data-in="ln" id="ly" placeholder="예: 30"></label></div><div id="lo" class="sub">세 칸을 채우면 갚는 방식별로 계산해요.</div></div>
<div class="box"><b style="font-size:16px">평 ↔ ㎡</b><div class="g2"><label class="fld">평<input inputmode="decimal" data-in="py" id="py"></label><label class="fld">㎡<input inputmode="decimal" data-in="m2" id="m2"></label></div></div>
<div class="box"><b style="font-size:16px">카카오맵 연결</b><span class="sub">${K.on ? '연결되어 있어요.' : read(KK) ? '키는 있지만 아직 연결되지 않았어요.' : '아직 키를 넣지 않았어요.'}</span>${read(KK) ? '<button class="btn" data-act="delkey">저장된 키 지우기</button>' : '<button class="btn" data-act="view" data-v="map">키 넣으러 가기</button>'}</div>
<div class="box"><b style="font-size:16px">자료 출처</b><div class="sub">단지 이름과 위치, 역, 학교, 버스정류장, 공원, 큰길: © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> 기여자, <a href="https://overturemaps.org" target="_blank" rel="noopener">Overture Maps Foundation</a> (${IX ? esc(IX.src) : ''} 기준, ODbL). 일부 학교와 단지 이름은 Overture 장소 자료(CDLA Permissive 2.0)로 보탰어요.</div><div class="sub">경사: Copernicus DEM GLO-30 (© DLR e.V. 2010-2014, © Airbus Defence and Space GmbH 2014-2018, EU와 ESA의 COPERNICUS 제공). 단지 안과 50m 둘레에 있는 길의 평균이에요. 건물 높이가 섞여 있어 참고용이에요.</div><div class="sub">실거래가: 국토교통부 아파트 매매 실거래가 상세 자료${TX ? ` (${esc(TX.at)}에 받음)` : ''}. 해제된 계약은 뺐어요. 전용면적은 신고된 값 그대로예요.</div><div class="sub">공급면적: 국토교통부 건축물대장. 같은 전용면적의 세대를 찾아 전용면적에 주거공용(계단, 복도, 벽체 등)을 더했어요. 주차장과 관리사무소 같은 기타공용은 뺐어요. 모든 세대를 본 것은 아니라 조금 다른 타입이 있을 수 있어요. 못 찾은 단지는 평수 조건으로 고를 때만 전용면적의 1.33배로 어림해요.</div><div class="sub">세대수와 준공연도: ${IX && IX.reb ? '한국부동산원 공동주택 단지 식별정보 (' + esc(IX.reb) + ' 기준). 연결하지 못한 단지는 비어 있어요. 임대 단지, 사택 구분과 일부 단지의 세대수는 국토교통부 공동주택 단지 기본 정보(K-apt, 2026-12-25 기준)예요. 세대수에는 같은 단지의 임대 동도 더했어요.' : '아직 담지 못했어요. 단지 화면에서 직접 적을 수 있어요.'}</div><div class="sub">지도와 시설 개수: 카카오맵. 볼 때마다 새로 받고 저장하지 않아요.</div><div class="sub">지도 자료에 이름이 없는 단지는 빠질 수 있어요. 거리는 모두 직선거리예요.</div></div></div>`;
}

/* ---------- 겹쳐 뜨는 화면 ---------- */
function drawOver(quiet) {
  setFold();
  const e = $('#over'), fk = focusKey(e), f = document.activeElement, keep = e.contains(f) && f.dataset.in ? [f.dataset.in, f.selectionStart] : null, b = e.querySelector('.body'), same = e.dataset.v === S.over + S.tab + S.det, top = b && same ? b.scrollTop : 0, ty = same && e.querySelector('.tys'), left = ty ? ty.scrollLeft : -1;
  if (keep && b && (f.dataset.in === 'q' || f.dataset.in === 'wq') && e.dataset.v === S.over + S.tab + S.det && drawAround(f)) return;
  const h = S.over ? { reg: oReg, areas: oAreas, work: oWork, detail: oDetail, bud: oBud }[S.over]() : ''; if (quiet === true && same && h === HT.o) return;
  e.innerHTML = HT.o = h; e.dataset.v = S.over + S.tab + S.det;
  const n = e.querySelector('.body'), tn = e.querySelector('.tys'), on1 = tn && tn.querySelector('[aria-pressed=true]'); if (n) n.scrollTop = top;
  refocus(e, fk);
  if (tn) tn.scrollLeft = left >= 0 ? left : on1.offsetLeft - (tn.clientWidth - on1.offsetWidth) / 2;   // 옆으로 민 자리를 지키고, 처음에는 고른 넓이가 보이게 한다
  if (keep) { const i = e.querySelector(`[data-in="${keep[0]}"]`); if (i) { i.focus(); try { i.setSelectionRange(keep[1], keep[1]); } catch { /* 숫자 칸 */ } } }
}
/* 검색 칸에 적는 동안에는 칸을 그대로 두고 나머지만 새로 그린다. 칸을 새로 만들면 천지인 자판이 조합하던 글자가 끊겨 ㅋ 이 ㄱㄱ 이 된다 */
function drawAround(f) {
  const t = document.createElement('template'); t.innerHTML = { reg: oReg, work: oWork }[S.over]();
  const g = t.content.querySelector(`[data-in="${f.dataset.in}"]`); if (!g || g.getAttribute('value') !== f.value) return false;
  const old = f.parentElement, now = g.parentElement, box = old.parentElement, l = [...now.parentElement.children], i = l.indexOf(now), top = box.querySelector('.body').scrollTop;
  for (const x of [...box.children]) if (x !== old) x.remove();
  old.before(...l.slice(0, i)); old.after(...l.slice(i + 1)); box.querySelector('.body').scrollTop = top;
  return true;
}
/* 실거래로 신고된 다른 이름(tools/alias.py): 단지 -> 이름. 못 받아도 앱은 그대로 쓴다 */
let AL = {}, alP = null; const LAW = {};      // LAW: 앱의 동 이름과 다른 법정동
const needAl = () => (alP ||= getJSON(`data/alias.json?v=${IX.ver}`).then((j) => { AL = j.name; for (const d in j.law) for (const i of j.law[d]) LAW[i] = d; if (SR) tagApt(); if (S.over === 'detail' && AL[S.det] && !typing('#over')) drawOver(); }).catch(() => { alP = null; }));
const tagApt = () => SR.apt.forEach((a) => { a[5] = (guName(a[2]) + IX.gu[a[2]].d[a[3]][0] + ' ' + (LAW[a[1]] || '')).replace(/\s/g, ''); a[6] = AL[a[1]] ? norm(AL[a[1]]) : ''; });      // 다른 이름은 검색 자료보다 늦게 올 수 있다
const loadSearch = async () => { if (SR) needAl(); else { const [j] = await Promise.all([getJSON(`data/search.json?v=${IX.ver}`), needAl()]); j.apt.forEach((a) => { a[4] = norm(a[0]); }); j.dong.forEach((a) => { a[4] = a[0].replace(/\d+/g, ''); }); SR = j; tagApt(); } };
/* 같은 상표를 다르게 적은 이름을 하나로 맞춘다. 줄임말은 뜻이 하나뿐인 것만 */
const SAME = [[/이편한|e-편한/g, 'e편한'], [/에스케이/g, 'sk'], [/엘지/g, 'lg'], [/지에스/g, 'gs'], [/케이씨씨/g, 'kcc'], [/더샾|thesharp/g, '더샵'], [/ipark/g, '아이파크'], [/레미안/g, '래미안'], [/(목동)?신시가지/g, '목동']];
const NICK = { 마래푸: '마포래미안푸르지오', 래대팰: '래미안대치팰리스', 아리팍: '아크로리버파크', 올파포: '올림픽파크포레온', 둔촌주공: '올림픽파크포레온', 경자이: '경희궁자이', 올림픽선수촌: '올림픽선수기자촌' };
const norm = (s) => SAME.reduce((t, [a, b]) => t.replace(a, b), s.toLowerCase().replace(/아파트|\s/g, '').replace(/i-park/g, 'ipark'));
/* 아직 다 적지 않은 낱자(ㅋ, 천지인의 점)는 빼고 찾는다 */
const typed = (t) => t.replace(/[\u3131-\u318E\u1100-\u11FF\u00B7\u2025\s]+$/, '');
function search(t, apts = true) {
  search.more = false; if (!SR) return null;
  t = typed(t);
  const s = t.replace(/\s/g, ''), a = norm(t); if (!s) return [];
  const r = [], set = new Set();
  for (const d of SR.dong) if (d[0].includes(s) || d[4].includes(s)) { const k = d[1] + d[0]; if (!set.has(k)) { set.add(k); r.push({ t: d[0], s: guName(d[1]), lat: d[2], lng: d[3], z: 4, w: (d[0].startsWith(s) ? 0 : 1) + d[0].length / 100 }); } }
  r.sort((x, y) => x.w - y.w).splice(8);
  const st = SR.st.filter((x) => x[0].includes(s)).sort((x, y) => x[0].length - y[0].length).slice(0, 6).map((x) => { const g = guAt(x[1], x[2]); return { t: x[0], s: '역' + (g < 0 ? '' : ' · ' + guName(g)), lat: x[1], lng: x[2], z: 4 }; });
  /* 단지: 이어 적은 이름이 먼저고, 띄어 적은 말은 이름이나 구·동에 모두 있으면 된다(대치 래미안) */
  const k = NICK[a] || a, w = t.split(/\s+/).map(norm).filter(Boolean), named = (x, y) => x[4].includes(y) || x[6].includes(y), fit = (x) => (x[4].includes(k) ? (x[4].startsWith(k) ? 1 : 2) : x[6].includes(k) ? 3 : w.length > 1 && w.some((y) => named(x, y)) && w.every((y) => named(x, y) || x[5].includes(y)) ? 4 : 0);
  const hit = apts && a ? SR.apt.map((x) => [fit(x), x]).filter((x) => x[0]).sort((x, y) => x[0] - y[0] || x[1][4].length - y[1][4].length) : []; search.more = hit.length > 25;
  const ap = hit.slice(0, 25).map(([, x]) => x).map((x) => ({ t: x[0], s: `${guName(x[2])} ${IX.gu[x[2]].d[x[3]][0]}${x[6] && !w.every((y) => x[4].includes(y) || x[5].includes(y)) && !x[4].includes(k) ? ` · ${AL[x[1]]}` : ''}`, id: x[1], gu: x[2] }));
  return /역$/.test(s) ? [...st, ...ap, ...r] : [...r, ...st, ...ap];
}
/* 시·군·구 이름: 누르면 그곳의 동 목록을 연다. "서울"처럼 너무 넓은 말만 적으면 내지 않는다 */
function searchGu(t) {
  const w = typed(t).split(/\s+/).filter((x) => x.length > 1), s = w.join(''); if (!w.length || w.length < typed(t).split(/\s+/).filter(Boolean).length) return [];
  return IX.gu.map((g, i) => [g, i]).filter(([g, i]) => { const l = guName(i).split(' '), wide = (x) => (g.sido + (g.sido === '경기' ? '도' : '시')).startsWith(x), own = (x) => l.some((y) => y.startsWith(x)); return l.join('').startsWith(s) || (w.some(own) && w.every((x) => own(x) || wide(x))); })
    .map(([, i]) => ({ t: guName(i), s: '동 목록 보기', open: i }));
}
let FOUND = [];
const results = (l, act) => { FOUND = l; return `<div class="list">${l.map((o, i) => `<button data-act="${act}" data-v="${i}"><b>${esc(o.t)}</b><span>${esc(o.s)}</span></button>`).join('')}</div>`; };
const field = (id, v, ph) => `<div style="padding:0 12px 10px;background:#fff"><input type="search" data-in="${id}" value="${esc(v)}" placeholder="${ph}" aria-label="${ph}" enterkeyhint="search" autocomplete="off"></div>`;
const kakaoMore = (l) => (K.on ? (l === null ? '<button class="btn" data-act="kfind">카카오에서 더 찾기</button>' : l === 0 ? '<span class="sub">카카오에서 찾는 중이에요.</span>' : l.length ? '' : '<span class="sub">카카오에서도 찾지 못했어요.</span>') : '');
function oReg() {
  let h = ''; if (IX) needAR();
  if (!IX) return `<div class="full"><div class="head" style="padding-right:8px"><h1>어느 지역을 볼까요?</h1>${closeB}</div><div class="body"><b>${S.err ? '단지 자료를 못 받았어요' : '동네 목록을 받고 있어요'}</b>${S.err ? '<button class="btn pri" data-act="reload">다시 받기</button>' : ''}</div></div>`;
  if (S.q.trim()) {
    const l = search(S.q), g = searchGu(S.q);
    h = l === null ? '<span class="sub">찾을 준비를 하고 있어요.</span>' : results([...g, ...l, ...(S.kq || [])], 'found') + (search.more ? '<span class="sub">단지가 더 있어요. "대치 래미안"처럼 동 이름을 함께 적어 보세요.</span>' : '') + (g.length || l.length || (S.kq && S.kq.length) ? '' : `<span class="sub">${typed(S.q) ? '담긴 자료에는 없어요.' : '한 글자 넘게 적으면 찾아 드려요.'}</span>`) + (typed(S.q) ? kakaoMore(S.kq) : '');
  } else {
    const g = IX.gu, seoul = g.map((x, i) => [x, i]).filter(([x]) => x.sido === '서울'), gg = g.map((x, i) => [x, i]).filter(([x]) => x.sido !== '서울');
    if (S.gu >= 0) h = `<div class="row"><button class="icon" data-act="gu" data-v="-1" aria-label="다시 고르기">${ic(I.back, 22)}</button><h2 class="grow" style="font-size:18px">${esc(guName(S.gu))}</h2><button class="link" data-act="guall">${guAreas(S.gu).every(picked) ? '모두 빼기' : '전체 담기'}</button></div>${S.ask ? '<span class="sub">동을 잘 모르면 전체 담기를 누르세요.</span>' : ''}${arB()}<div class="wrap">${guAreas(S.gu).map((a) => areaChip(a, AR ? arGu(S.gu, areaOf(a).n) : '')).join('')}</div>`;
    else if (S.city) h = `<div class="row"><button class="icon" data-act="city" data-v="" aria-label="다시 고르기">${ic(I.back, 22)}</button><h2 style="font-size:18px">${esc(S.city)}</h2></div>${arB()}<div class="g2">${gg.filter(([x]) => x.city === S.city).map(([x, i]) => `<button class="tile" data-act="gu" data-v="${i}">${esc(x.n)}${arGu(i) || ''}</button>`).join('')}</div>`;
    else {
      const rc = P.recent.map((k) => [k, findArea(k)]).filter((x) => x[1]);
      h = (K.on ? `<button class="btn pri row" style="justify-content:center" data-act="pickon">${ic(I.map)}지도를 보며 고르기</button>` : '') + (S.ask ? '' : vSeen(true)) + (rc.length ? `<h2>최근 본 동네</h2><div class="tags">${S.ask ? '' : rc.map(([, a]) => `<button class="opt" style="padding:0 14px;background:var(--soft);color:var(--navy);border-color:var(--navy);font-weight:600" data-act="cdong" data-v="${a}">${esc(areaOf(a).n)}</button>`).join('')}${S.ask ? rc.map(([, a]) => areaChip(a)).join('') : ''}</div>` : '')
        + (S.sido === 0 ? `<span class="sub">구를 누르세요. 실제 위치와 비슷하게 놓았어요.</span>${arB()}<div class="chips gus">${SEOUL.flat().map((t) => { const x = t && seoul.find(([y]) => y.n === (t === '중구' ? t : t + '구')); return x ? `<button class="tile${t.length > 2 ? ' l3' : ''}" data-act="gu" data-v="${x[1]}">${t}${arGu(x[1]) || ''}</button>` : '<i></i>'; }).join('')}</div>`
          : `<span class="sub">시·군을 누르세요. 가나다 순서예요.</span>${arB()}<div class="chips" style="grid-template-columns:repeat(4,1fr)">${[...new Set(gg.map(([x]) => x.city || x.n))].sort((a, b) => a.localeCompare(b, 'ko')).map((n) => { const x = gg.find(([y]) => !y.city && y.n === n); return x ? `<button class="tile" data-act="gu" data-v="${x[1]}">${n.replace(/[시군]$/, '')}${arGu(x[1]) || ''}</button>` : `<button class="tile" data-act="city" data-v="${n}">${n.replace(/시$/, '')}${AR ? arP(AR.city[n]) : ''}</button>`; }).join('')}</div>`)
        + (K.on || S.ask ? `<button class="btn row" style="justify-content:center" data-act="here">${ic(I.loc)}${S.ask ? '지금 있는 동네 담기' : '지금 있는 곳에서 보기'}</button>` : '');
    }
  }
  const foot = S.ask ? `<div class="foot col">${picks().length ? selRow() : ''}<button class="btn pri" data-act="asknext"${picks().length ? '' : ' disabled'}>${!picks().length ? '지역을 1곳 이상 골라 주세요' : S.ask.one ? '다 골랐어요' : '다음'}</button></div>` : '';
  return `<div class="full">${S.ask ? askHead('어느 지역에서 찾으세요?') : `<div class="head" style="border:0;padding-right:8px"><h1>어디를 찾으세요?</h1>${closeB}</div>`}${field('q', S.q, '구, 동, 역, 아파트 이름')}${S.q.trim() ? '' : `<div class="tabs">${['서울', '경기도'].map((t, i) => `<button data-act="sido" data-v="${i}" aria-pressed="${S.sido === i}">${t}</button>`).join('')}</div>`}<div class="body" style="padding:16px 12px">${h}</div>${S.ask ? (S.q.trim() ? '' : foot) : picks().length && !S.q.trim() ? `<div class="foot col">${selRow()}<button class="btn pri" data-act="donereg">관심지역 ${picks().length}곳 추천 보기</button></div>` : ''}</div>`;
}
/* 담은 지역 정리. 뺀 줄도 닫을 때까지 자리에 남겨 두어 바로 다시 담을 수 있다 */
function oAreas() {
  const n = picks().length, k = picks().reduce((t, a) => t + areaOf(a).k, 0);
  const b = (v, on, t) => `<button class="btn ${on ? 'rm' : 'pri'}" data-act="${on ? 'arm' : 'aback'}" data-v="${v}" aria-label="${esc(t)} ${on ? '빼기' : '다시 담기'}">${on ? '빼기' : '다시 담기'}</button>`;
  const h = byGu(S.arl).map(([i, l]) => {
    const on = l.some(picked);
    return `<div class="arg"><div class="row between"><h2>${esc(guName(i))}</h2>${l.length > 1 ? `<button class="link" data-act="${on ? 'arm' : 'aback'}" data-v="g${i}">${on ? '모두 빼기' : '모두 다시 담기'}</button>` : ''}</div>${l.map((a) => { const x = areaOf(a), y = picked(a); return `<div class="row between ar${y ? '' : ' gone'}"><span><b>${esc(x.n)}</b> <span class="sub">단지 ${x.k}곳</span></span>${b(a, y, x.n)}</div>`; }).join('')}</div>`;
  }).join('');
  return `<div class="dim"><button class="gap" data-act="close" aria-label="닫기"></button><div class="sheet" role="dialog" aria-label="담은 지역"><div class="row" style="padding:12px 6px 8px 16px"><div class="grow"><h2 style="font-size:19px">담은 지역 ${n}곳</h2><span class="sub">${n ? `단지 ${k.toLocaleString()}곳에서 추천해요` : '모두 뺐어요. 다시 담거나 새로 골라 주세요'}</span></div>${n > 1 ? '<button class="link" data-act="arm" data-v="all">모두 빼기</button>' : ''}${closeB}</div><div class="body" style="padding-top:4px">${h}</div><div class="foot">${S.pick ? '' : '<button class="btn" data-act="reg">지역 더 담기</button>'}<button class="btn pri grow" data-act="close">완료</button></div></div></div>`;
}
function oWork() {
  const l = S.wq.trim() ? search(S.wq) : [];
  return `<div class="full" style="z-index:50"><div class="head" style="border:0;padding-right:8px"><h1>직장이 어디예요?</h1>${closeB}</div>${field('wq', S.wq, '역, 회사, 건물 이름')}<div class="body" style="padding:16px 12px">${K.on ? '<button class="btn" data-act="pin">지도에서 직접 고르기</button>' : ''}${S.wq.trim() ? (l === null ? '<span class="sub">찾을 준비를 하고 있어요.</span>' : results([...l, ...(S.wkq || [])], 'wfound') + kakaoMore(S.wkq)) : ''}<span class="sub">직장 위치는 이 폰에만 저장돼요. 카카오에서 찾은 곳은 지도만 옮겨 드려요. 자리를 직접 누르고 이름을 적으면 저장돼요.</span></div></div>`;
}
/* ---------- 실거래 추세 ---------- */
const med = (l) => { const v = l.slice().sort((a, b) => a - b), h = v.length >> 1; return v.length % 2 ? v[h] : (v[h - 1] + v[h]) / 2; };
const mIx = (d) => +d.slice(0, 2) * 12 + +d.slice(2, 4) - 1, mKey = (i) => String(Math.floor(i / 12)).padStart(2, '0') + String(i % 12 + 1).padStart(2, '0'), mT = (k) => `20${k.slice(0, 2)}년 ${+k.slice(2)}월`;
/* 단지의 한 면적에서 받아 둔 모든 거래. 아직 안 받았으면 null, 못 받았으면 false */
const dealsOf = (c, m2) => { const g = DX.get(c.gu); return g ? (g[c.id] || {})[m2] || [] : g === false ? false : null; };
/* 최근 반년과 그 앞 반년의 가운데값. 직거래는 빼고, 양쪽 모두 5건은 있어야 오르내림을 말한다 */
function half(l) {
  const end = dayN(TX.last), g = [[], []]; for (const x of l) { const d = end - dayN(x[0]); if (!x[3] && d < 366) g[d < 183 ? 0 : 1].push(x[1]); }
  const [b, a] = g; return { n1: a.length, n2: b.length, w1: a.length ? med(a) : 0, w2: b.length ? med(b) : 0, pct: a.length < 5 || b.length < 5 ? null : Math.round(1000 * (med(b) - med(a)) / med(a)) / 10 };
}
const pctT = (p) => (p === null ? '거래가 적어 말하기 어려워요' : Math.abs(p) < 1 ? '거의 그대로예요' : `${Math.abs(p)}% ${p > 0 ? '올랐어요' : '내렸어요'}`);
const span = () => mIx(TX.last) - (TX.since ? +TX.since.slice(2, 4) * 12 + +TX.since.slice(4) - 1 : mIx(TX.last) - 11) + 1;   // 받아 둔 달 수
const rngB = () => (span() > 12 ? `<div class="seg wide">${[1, 3].map((y) => `<button data-act="rng" data-v="${y}" aria-pressed="${S.rng === y}">${y === 1 ? '1년' : span() >= 36 ? '3년' : '전체'}</button>`).join('')}</div>` : '');
/* 흐름 그림. 점은 거래 한 건(여러 단지를 견줄 때는 생략), 선은 달마다의 가운데값. 직거래는 빈 점으로 그리고 선에는 넣지 않는다 */
function chart(ser, id) {
  const last = mIx(TX.last), n = S.rng === 1 ? 12 : Math.max(12, span()), first = last - n + 1, one = ser.length === 1;
  ser = ser.map((s) => { const l = s.l.filter((x) => mIx(x[0]) >= first), by = new Map(); for (const x of l) if (!x[3]) { const k = mIx(x[0]); by.has(k) ? by.get(k).push(x[1]) : by.set(k, [x[1]]); } return { ...s, l, by: [...by].sort((a, b) => a[0] - b[0]).map(([k, v]) => [k, med(v), v.length]) }; });
  const all = ser.flatMap((s) => (one ? s.l.map((x) => x[1]) : s.by.map((x) => x[1]))); if (!all.length) return '<span class="sub">이 기간에는 거래가 없어요.</span>';
  let lo = Math.min(...all), hi = Math.max(...all); const st = [1000, 2000, 5000, 1e4, 2e4, 5e4, 1e5, 2e5].find((x) => (Math.ceil(hi / x) - Math.floor(lo / x)) <= 4) || 5e5; lo = Math.floor(lo / st) * st; hi = Math.ceil(hi / st) * st; if (hi === lo) hi += st;
  const L = 42, R = 312, T = 10, B = 132, w = (R - L) / n, x = (k) => L + (k - first + .5) * w, xd = (d) => L + (mIx(d) - first + (+d.slice(4) - .5) / 31) * w, y = (v) => B - (B - T) * (v - lo) / (hi - lo), f = (v) => v.toFixed(1);
  let g = ''; for (let v = lo; v <= hi; v += st) g += `<path d="M${L} ${f(y(v))}H${R}" stroke="#D9DEE7"/><text x="${L - 5}" y="${f(y(v) + 3.5)}" text-anchor="end">${eok(v)}</text>`;
  const tick = n > 18 ? 12 : 3; for (let k = last; k >= first; k -= tick) g += `<text x="${f(x(k))}" y="147" text-anchor="${k === last ? 'end' : 'middle'}"${k === last ? ` dx="${f(w / 2)}"` : ''}>${mKey(k).replace(/(..)(..)/, '20$1.$2')}</text>`;
  for (const s of ser) {
    if (one) g += s.l.map((a) => `<circle cx="${f(xd(a[0]))}" cy="${f(y(a[1]))}" r="2.5" ${a[3] ? `fill="#fff" stroke="${s.co}"` : `fill="${s.co}" fill-opacity=".35"`}/>`).join('');
    g += `<polyline points="${s.by.map((a) => f(x(a[0])) + ',' + f(y(a[1]))).join(' ')}" fill="none" stroke="${s.co}" stroke-width="2" stroke-linejoin="round"/>` + (n > 18 && s.by.length > 1 ? '' : s.by.map((a) => `<circle cx="${f(x(a[0]))}" cy="${f(y(a[1]))}" r="4" fill="${s.co}" stroke="#fff" stroke-width="1.5"/>`).join(''));
  }
  const ks = [...new Set(ser.flatMap((s) => s.l.map((a) => mIx(a[0]))))].sort((a, b) => a - b), d = CH[id] = { ser, one, ks, first, w, L, T, B, x, xd, y, f }, pk = S.mon && ks.includes(mIx(S.mon)) ? mIx(S.mon) : -1;
  g += `<g class="pk">${monMark(d, pk)}</g>`;
  for (const k of ks) g += `<rect data-act="mon" data-v="${mKey(k)}" x="${f(x(k) - w / 2)}" y="0" width="${f(w)}" height="${B}" fill="transparent" role="button" tabindex="0" aria-label="${esc(mT(mKey(k)) + ' ' + ser.map((s) => `${one ? '' : s.n + ' '}${monSay(s, k)}`).join(', '))}"/>`;
  return `<div class="ch" data-ch="${id}"><div class="rd">${monSum(d, pk)}</div><svg class="chart" viewBox="0 0 320 152" role="group" aria-label="달마다 거래 가격의 가운데값">${g}</svg><div class="ml">${monList(d, pk)}</div></div>`;
}
/* 그림에서 고른 달. 평균과 가운데값은 직거래를 빼고 낸다. 손을 댄 채 밀 때는 그림을 새로 만들지 않고 이 세 칸만 바꾼다(새로 만들면 누르고 있던 손가락을 놓친다) */
const CH = {}, avg = (l) => l.reduce((a, b) => a + b, 0) / l.length;
const monOf = (s, k) => { const l = s.l.filter((a) => mIx(a[0]) === k).sort((a, b) => b[0] - a[0]), v = l.filter((a) => !a[3]).map((a) => a[1]); return { l, n: v.length, av: v.length ? eok(avg(v)) : '', md: v.length ? eok(med(v)) : '' }; };
const monSay = (s, k) => { const q = monOf(s, k); return q.n ? `평균 ${q.av}, 가운데값 ${q.md} (${q.l.length}건)` : q.l.length ? `직거래 ${q.l.length}건` : '거래 없음'; };
const monMark = (d, k) => (k < 0 ? '' : `<path d="M${d.f(d.x(k))} ${d.T}V${d.B}" stroke="#55607A" stroke-dasharray="3 3"/>` + d.ser.map((s) => { const q = monOf(s, k); return (d.one ? q.l.map((a) => `<circle cx="${d.f(d.xd(a[0]))}" cy="${d.f(d.y(a[1]))}" r="3" fill="${a[3] ? '#fff' : s.co}" stroke="${a[3] ? s.co : '#fff'}"/>`).join('') : '') + (q.n ? `<circle cx="${d.f(d.x(k))}" cy="${d.f(d.y(med(q.l.filter((a) => !a[3]).map((a) => a[1]))))}" r="5.5" fill="${s.co}" stroke="#fff" stroke-width="1.5"/>` : ''); }).join(''));
function monSum(d, k) {
  if (k < 0) return '<span class="sub">그림을 누른 채 옆으로 밀면 달마다 거래가 나와요.</span>';
  const t = `<b>${mT(mKey(k))}</b>`, q = d.ser.map((s) => monOf(s, k));
  if (d.one) return `<div>${t} <span class="sub">거래 ${q[0].l.length}건</span></div><div>${q[0].n ? `<b class="av">평균 ${q[0].av}</b> <span class="sub">가운데값 ${q[0].md}</span>` : '<span class="sub">직거래만 있어 평균을 내지 않았어요</span>'}</div>`;
  return `<div>${t} <span class="sub">평균</span></div><div class="lg">${d.ser.map((s, i) => `<span>${no(CO.indexOf(s.co))}${q[i].n ? `<b>${q[i].av}</b>` : `<span class="sub">${q[i].l.length ? '직거래만' : '거래 없음'}</span>`}</span>`).join('')}</div>`;
}
function monList(d, k) {
  if (k < 0) return '';
  const q = d.ser.map((s) => monOf(s, k)), row = (a) => `<li><span class="sub">${+a[0].slice(4)}일</span> <b>${eok(a[1])}</b> <span class="sub">${a[2]}층${a[3] ? ' 직거래' : ''}</span></li>`, ul = (l) => `<ul>${l.map(row).join('')}</ul>`;
  return (d.one ? ul(q[0].l) : `<div class="mc" style="grid-template-columns:repeat(${q.length},minmax(0,1fr))">${q.map((x, i) => `<div>${no(CO.indexOf(d.ser[i].co))}<span class="sub">${x.l.length ? x.l.length + '건' : '거래 없음'}</span>${ul(x.l)}</div>`).join('')}</div>`) + (q.some((x) => x.n && x.n < x.l.length) ? '<span class="sub">직거래는 평균과 가운데값에서 뺐어요.</span>' : '');
}
/* 그림 밀기. 손가락은 잠깐 누르고 있거나 옆으로 밀 때 고르기 시작한다. 위아래로 밀면 브라우저가 화면을 옮기고 pointercancel 을 보내므로 고르지 않는다(app.css 의 touch-action) */
let CG = null, cgAt = 0;
function monTo(g, px) {
  if (!g.e.isConnected) return;
  const d = CH[g.e.dataset.ch], b = g.e.querySelector('svg').getBoundingClientRect(), k = d.first + ((px - b.left) / b.width * 320 - d.L) / d.w - .5, n = d.ks.reduce((p, x) => (Math.abs(x - k) < Math.abs(p - k) ? x : p));
  g.on = true; if (S.mon === mKey(n)) return;
  S.mon = mKey(n); monPut(g.e, n);
}
function monPut(e, k) {
  const d = CH[e.dataset.ch], l = e.querySelector('.ml'); e.querySelector('.pk').innerHTML = monMark(d, k); e.querySelector('.rd').innerHTML = monSum(d, k); l.innerHTML = monList(d, k);
  if (CG) l.style.minHeight = (CG.h = Math.max(CG.h, l.offsetHeight)) + 'px';       // 미는 동안 목록이 줄었다 늘었다 해서 화면이 튀지 않게
}
document.addEventListener('pointerdown', (e) => {
  const v = e.target.closest('svg.chart'); if (!v || !e.isPrimary || e.button) return;
  const g = CG = { e: v.closest('.ch'), id: e.pointerId, x: e.clientX, y: e.clientY, was: S.mon, t: Date.now(), on: false, mv: false, h: 0 }; MV.ch = true;
  if (e.pointerType === 'mouse') monTo(g, e.clientX); else g.w = setTimeout(() => { if (CG === g) monTo(g, g.x); }, 130);
});
document.addEventListener('pointermove', (e) => {
  const g = CG; if (!g || e.pointerId !== g.id) return; const dx = Math.abs(e.clientX - g.x), dy = Math.abs(e.clientY - g.y);
  if (dx > 5) g.mv = true; if (g.on || (dx > 5 && dx > dy)) monTo(g, e.clientX); else if (dy > 5) clearTimeout(g.w);
});
for (const t of ['pointerup', 'pointercancel']) document.addEventListener(t, (e) => {
  const g = CG; if (!g || e.pointerId !== g.id) return; clearTimeout(g.w);
  if (t === 'pointerup') { cgAt = Date.now(); monTo(g, e.clientX); if (!g.mv && g.was === S.mon && cgAt - g.t < 300) { S.mon = ''; monPut(g.e, -1); } }      // 고른 달을 짧게 다시 누르면 지운다
  else if (g.on && !g.mv && g.was !== S.mon && Date.now() - g.t < 500 && g.e.isConnected) { S.mon = g.was; monPut(g.e, g.was ? mIx(g.was) : -1); }      // 잠깐 머물다 위아래로 민 것은 고른 것이 아니다. 오래 누르고 본 달은 남긴다
  CG = null; MV.ch = false; g.e.querySelector('.ml').style.minHeight = '';
});
document.addEventListener('click', (e) => { if (Date.now() - cgAt < 500 && e.target.closest('svg.chart')) e.stopPropagation(); }, true);
document.addEventListener('contextmenu', (e) => { if (e.target.closest('svg.chart')) e.preventDefault(); });
const redrawTrade = () => { if (S.over) drawOver(); else drawScreen(); };
const noDeals = '<div class="warn"><span>거래 전체 목록을 못 받았어요.</span><button class="link" data-act="redeal">다시 받기</button></div>';
/* 같은 동에서 비슷한 넓이(전용 12㎡ 안쪽)의 전용 평당가와 견준다 */
function vPeer(c, t) {
  const l = inArea(c.area).filter((x) => x !== c && !nsOf(x)).flatMap((x) => (TR.get(x.id) || []).filter((y) => Math.abs(y[0] - t[0]) <= 12).slice(0, 1)).map((y) => rep(y).won * PY / midM2(y)).sort((a, b) => a - b);
  if (l.length < 4) return '';
  const mid = med(l), me = rep(t).won * PY / midM2(t), d = Math.round(100 * (me - mid) / mid);
  return `<div class="box"><b>${esc(areaOf(c.area).n)}에서 ${Math.abs(d) < 3 ? '중간쯤인 가격이에요' : `중간보다 ${Math.abs(d)}% ${d > 0 ? '비싸요' : '싸요'}`}</b><span class="sub">비슷한 넓이의 다른 단지 ${l.length}곳과 전용 평당가로 견줬어요. 준공연도, 단지 크기, 위치 차이는 따지지 않았어요.</span></div>`;
}
/* 근처(직선 1.5km)에서 넓이(전용 3㎡ 안쪽)와 가격(20% 안쪽)이 비슷한 단지. 가까운 것부터 5곳. 구 경계 너머는 이미 받아 둔 구만 나온다 */
function vAlike(c, t) {
  const me = rep(t).won, z = midM2(t), l = [];
  for (const x of AP.values()) {
    if (x === c || Math.abs(x.lat - c.lat) > .0136 || !TR.has(x.id) || nsOf(x)) continue; const d = dist(c, x); if (d > 1500) continue;
    const y = TR.get(x.id).filter((q) => Math.abs(midM2(q) - z) <= 3 && Math.abs(rep(q).won - me) <= me * .2).sort((a, b) => Math.abs(midM2(a) - z) - Math.abs(midM2(b) - z))[0];
    if (y) l.push({ x, y, d, w: rep(y).won });
  }
  if (!l.length) return '';
  return `<div class="col" style="gap:4px"><h2>근처의 비슷한 집</h2><span class="sub">직선 1.5km 안에서 넓이가 거의 같고 가격 차이가 20% 안쪽인 단지예요.</span><div class="box" style="gap:0;padding:0 14px">${l.sort((a, b) => a.d - b.d).slice(0, 5).map(({ x, y, d, w }, i, a) => { const g = Math.round((w - me) / 100) * 100; return `<button class="row between nr" data-act="peer" data-v="${esc(x.id)}" data-k="${y[0]}"${i === a.length - 1 ? ' style="border:0"' : ''}><span><b>${esc(x.s)}</b><br><span class="sub">${dots(`직선 ${m(Math.round(d / 10) * 10)} · ${basic(x)}`)}</span></span><span><b>${eok(w)}</b><br><span class="sub">${g ? `${eok(Math.abs(g))} ${g > 0 ? '비싸요' : '싸요'}` : '비슷해요'}</span></span></button>`; }).join('')}</div></div>`;
}
/* 단지 화면의 실거래 탭: 면적 하나를 골라 최근 계약, 흐름, 계약 목록을 본다 */
function vTrade(c) {
  if (nsOf(c)) return '<span class="sub">한 집씩 사고파는 단지가 아니라 실거래가를 보여 드리지 않아요.</span>';
  const tr = TR.get(c.id);
  if (!tr) return trLost([c.gu]) ? lostT() : trBusy.has(c.gu) ? '<span class="sub">실거래가를 받고 있어요.</span>' : '<span class="sub">최근 1년 실거래가를 찾지 못했어요. 거래가 없었거나 단지를 연결하지 못한 경우예요.</span>';
  const t = typeOf(c.id, S.ty) || (deal(c) || {}).t || tr[0], r = rep(t), su = supOf(c.id, t), lv = ltvOf(c.gu), nc = fund(r.won / 10000, midM2(t) > 85, lv), a = t[2], l = dealsOf(c, t[0]), list = l || t.slice(2), h = l && half(l), top = l && l.filter((x) => !x[3]).reduce((p, x) => (!p || x[1] > p[1] ? x : p), null), dn = top ? Math.round(1000 * (top[1] - r.won) / top[1]) / 10 : 0;
  const f2 = (n, m, p) => `<div class="fact"><span class="sub">${n}</span><span>${m ? `<b>${P.au ? p : m}</b><br><span class="sub">${P.au ? m : p}</span>` : '<span class="sub">확인 전</span>'}</span></div>`, fe = f2('전용면적', m2T(t), m2P(t) || '약 ' + pyeong(t[0])), fs = f2('공급면적', su && supT(su), su && supP(su));
  const one = (x) => { const u = P.av && (SU.get(c.id) || {})[x[4]]; return u ? arT(u) : P.av ? '<span class="sub">확인 전</span>' : x[4] ? arT([x[4], x[4]]) : exT(t); };
  return `${oldT([c.gu])}${unitB()}
${TX && TX.mix && TX.mix.includes(c.id) ? '<div class="box blue"><span>실거래가 이 단지 번호로 따로 신고되지 않아, 이름이 같은 옆 단지의 거래가 섞여 있을 수 있어요.</span></div>' : ''}
${P.av && !tr.some((x) => supOf(c.id, x)) ? '<span class="sub">이 단지는 공급면적을 아직 찾지 못해 전용면적으로 보여 드려요.</span>' : ''}
<div class="scopes tys" role="group" aria-label="넓이 고르기">${tr.slice().sort((x, y) => x[0] - y[0]).map((x) => { const u = supOf(c.id, x), e = '전용 ' + exT(x); return `<button class="opt ty" data-act="ty" data-v="${x[0]}" aria-pressed="${x === t}">${P.av ? (u ? arT(u.slice(0, 2)) : e) : exT(x)}<small>${P.av && u ? e : u ? '공급 ' + arT(u.slice(0, 2)) : '공급 확인 전'}</small></button>`; }).join('')}</div>
<div class="box" style="gap:0;padding:4px 14px"><div class="fact"><span class="sub">최근 계약</span><span><b class="won">${eok(a[1])}</b><br><span class="sub">${dayT(a[0])} · ${a[2]}층${a[3] ? ' · 직거래' : ''}</span></span></div><div class="fact"><span class="sub">대표 가격</span><span><b>${eok(r.won)}</b><br><span class="sub">${r.k > 1 ? `석 달 안 최근 ${r.k}건의 가운데값` : t[1] > 1 ? '석 달 안 1건' : '1년 동안 1건뿐이라 참고만 해 주세요'}</span></span></div>${(P.av ? [fs, fe] : [fe, fs]).join('')}<div class="fact"><span class="sub">평당 가격</span><span>${P.av && su ? `<b>공급 ${supPer(r.won, su)} 원</b><br><span class="sub">전용 ${perT(r.won, t)} 원</span>` : `<b>전용 ${perT(r.won, t)} 원</b>${su ? `<br><span class="sub">공급 ${supPer(r.won, su)} 원</span>` : ''}`}</span></div><div class="fact"><span class="sub">1년 거래</span><b>${t[1]}건</b></div></div>
<h2>내 돈으로 계산하기</h2>${fundB(tight(c.gu))}
<div class="box" style="gap:0;padding:4px 14px" data-fd>${nc.gap === null ? '' : `<div class="fact"><span class="sub" style="white-space:nowrap">내 돈과 견주면</span><b class="${nc.gap < 0 ? 'lack' : 'left'}">${cashT(nc.gap)}</b></div>`}<div class="fact"><span class="sub" style="white-space:nowrap">필요한 내 돈</span><span><b>약 ${manT(nc.cash)}${lmOf() === 'max' ? '부터' : ''}</b><br><span class="sub">${lmOf() === 'max' ? '대출 최대' : '대출'} ${manT(nc.loan)}${lmOf() === 'max' ? '' : nc.cut ? ' (한도라서 여기까지)' : ` (한도 ${manT(nc.top)})`}<br>매달 약 ${payB(nc)}만 원씩 ${P.ly}년</span></span></div><div class="fact" style="border:0"><span class="sub" style="white-space:nowrap">살 때 더 드는 돈</span><span><b>약 ${manT(nc.sum)}</b><br><span class="sub">취득세 등 ${manT(nc.tax)}<br>중개보수 최대 ${manT(nc.fee)}</span></span></div></div>
<span class="sub">대표 가격으로 사서 집이 한 채가 될 때예요. 이미 집이 있으면 세금이 커지고 대출이 안 될 수 있어요. 대출은 ${lv === 40 ? '규제지역이라 집값의 40%' : tight(c.gu) ? '생애최초라 집값의 70%' : '집값의 70%'}와 집값별 한도 안에서, 이자는 위에 적은 값으로 어림했어요. 소득과 다른 빚에 따라 더 적게 나올 수 있으니 은행에서 확인해 주세요.${fstT(r.won / 10000)}</span>
<div class="row between"><h2>가격 흐름</h2>${rngB()}</div>
${l ? `<div class="col" style="gap:4px"><b style="color:var(--navy)">${h.pct === null ? '거래가 적어 오르내림을 말하기 어려워요' : `최근 반년이 앞 반년보다 ${pctT(h.pct).replace('거의 그대로예요', '크게 다르지 않아요')}`}</b><span class="sub">${h.pct === null ? `앞 반년 ${h.n1}건, 최근 반년 ${h.n2}건` : `가운데값 ${eok(h.w1)}(${h.n1}건) → ${eok(h.w2)}(${h.n2}건)`}${top && dn >= 1 ? `. 지금 대표 가격은 받아 둔 ${span() > 12 ? `${span()}달` : '1년'} 중 가장 높았던 ${eok(top[1])}(${dayT(top[0])})보다 ${dn}% 낮아요` : ''}</span>${chart([{ n: c.s, co: CO[0], l }], 'd')}<span class="sub">점 하나가 거래 한 건이고, 선은 달마다의 가운데값이에요.</span></div>` : l === false ? noDeals : '<span class="sub">흐름을 받고 있어요.</span>'}
${vPeer(c, t)}
${vAlike(c, t)}
<div class="col" style="gap:4px"><h2>계약 목록</h2><table class="dl"><thead><tr><th scope="col">계약일</th><th scope="col">가격</th><th scope="col">층</th><th scope="col">${P.av ? '공급' : '전용'}면적</th></tr></thead><tbody>${list.slice(0, S.dn).map((x) => `<tr><td>${dayT(x[0])}</td><td><b>${eok(x[1])}</b>${x[3] ? ' <span class="sub">직거래</span>' : ''}</td><td>${x[2]}층</td><td>${one(x)}</td></tr>`).join('')}</tbody></table>${list.length > S.dn ? `<button class="btn" data-act="dmore">더 보기 (${list.length - S.dn}건 남음)</button>` : ''}
<span class="sub" style="padding-top:6px">국토교통부 실거래가, ${esc(OLD.get(c.gu) || TX.at)}에 받음. 계약 후 30일 안에 신고하므로 최근 계약은 늦게 나올 수 있어요. 해제된 계약은 뺐어요.</span></div>`;
}
/* 직접 적은 매물 가격을 같은 면적의 실거래와 견준다: [차이(만원), %, 최근 계약] */
function gap(c) { const i = info(c.id), p = parseFloat(i.p), t = p && i.m && typeOf(c.id, i.m); if (!t) return null; const a = t.slice(2).find((x) => !x[3]) || t[2], d = Math.round(p * 10000 - a[1]); return { d, pct: Math.round(1000 * d / a[1]) / 10, a, t }; }
const gapT = (g) => (g.d ? `${eok(Math.abs(g.d))} (${Math.abs(g.pct)}%) ${g.d > 0 ? '높아요' : '낮아요'}` : '같아요');
const oldDay = (d) => { const x = /^(\d{4})\.(\d\d)\.(\d\d)$/.exec(d || ''); return x ? Math.floor((Date.now() - new Date(+x[1], x[2] - 1, +x[3])) / 864e5) : 0; };
function gapB(c) {
  const i = info(c.id), g = gap(c); if (!parseFloat(i.p)) return '<b>아직 적은 매물이 없어요</b><span class="sub">위에서 매물을 보고 가격과 넓이를 적으면, 같은 넓이의 최근 실거래와 바로 견줘 드려요.</span>';
  const old = oldDay(i.d) >= 14 ? `<span class="sub">적은 지 ${oldDay(i.d)}일 지났어요. 아직 있는 매물인지 다시 확인해 주세요.</span>` : '';
  if (!g) return `<b>매물 ${esc(i.p)}억</b><span class="sub">${TR.has(c.id) ? '넓이를 고르면 같은 넓이의 실거래와 견줘 드려요.' : '이 단지는 최근 1년 실거래가 없어 견줄 수 없어요.'}</span>${old}`;
  return `<b style="font-size:16px">매물이 최근 실거래${g.d ? '보다' : '와'} ${gapT(g)}</b><span class="sub">매물 ${esc(i.p)}억${i.f ? ` · ${esc(i.f)}층` : ''} (${esc(i.d)} 확인)<br>실거래 ${eok(g.a[1])} · ${g.a[2]}층 (${dayT(g.a[0])} 계약)<br>둘 다 전용 ${m2T(g.t)}예요. 층, 방향, 수리 상태에 따라 차이가 날 수 있어요.</span>${old}`;
}
/* 한눈에 보기: 고른 조건과 상관없이 담긴 자료만으로 좋은 점과 살펴볼 점을 짧게 적는다. 점수 75 이상이면 좋은 점, 40 아래면 살펴볼 점 */
function glance(c) {
  const good = [], bad = [], put = (k, g, b) => { const s = score(c, k); if (s >= 75) good.push(g); else if (s < 40) bad.push(b); };
  put('st', `역 가까움 ${m(c.st)}`, `역까지 ${m(c.st)}`); put('sc', `초등학교 가까움 ${m(c.sc)}`, `초등학교까지 ${m(c.sc)}`); put('pk', c.pk ? `공원 가까움 ${m(c.pk)}` : '바로 옆이 공원', `공원까지 ${m(c.pk)}`);
  put('qu', `큰길에서 떨어짐 ${m(c.qu)}`, `${c.quK ? '지상 철길' : '큰길'}까지 ${m(c.qu)}`);
  const h = hill(c)[0], hh = hhOf(c), old = yrOf(c) ? YR - yrOf(c) : -1;
  if (h === 'h1') good.push(`거의 평지 ${c.sl}%`); else if (h === 'h3') bad.push(`언덕 ${c.sl}%`);
  if (hh >= 1000) good.push(`큰 단지 ${hh.toLocaleString()}세대`); else if (hh && hh < 150) bad.push(`작은 단지 ${hh}세대`);
  if (old >= 0 && old <= 10) good.push(`지은 지 ${old ? old + '년' : '1년 안'}`); else if (old >= 30) bad.push(`지은 지 ${old}년`);
  const row = (t, l, k) => (l.length ? `<div class="gl"><b>${t}</b><span class="tags">${l.map((x) => `<span class="tag${k}">${esc(x)}</span>`).join('')}</span></div>` : '');
  return good.length + bad.length ? `<div class="box" style="gap:8px">${row('좋은 점', good, '')}${row('살펴볼 점', bad, ' no')}</div>` : '';
}
function oDetail() {
  const c = AP.get(S.det), r = evalC(c), i = info(c.id), bg = badge(r) || ['-', 't0'], A = areaOf(c.area); let h = '';
  if (S.tab === 0) {
    h = glance(c) + `<b>${r.no ? '' : r.out ? outN(r) + ': ' + esc(r.out) : r.ask ? `확인 필요: ${esc(r.ask)} 자료가 없어 조건에 맞는지 몰라요. 매물과 정보에서 직접 적을 수 있어요` : !r.N ? '점수로 매길 조건을 고르지 않았어요' : r.wait && K.on ? '점수를 계산하고 있어요' : `고른 조건 ${r.N}개 중 ${r.n}개로 계산했어요`}</b>` + on().map((k) => { const s = score(c, k); return `<div class="col" style="gap:5px"><div class="row between"><b>${D[k].t} <span class="sub">${LV[P.lv[k]]}${P.lv[k] === 3 ? ' · ' + limT(k) : ''}</span></b><b>${s === null ? '-' : s + '점'}</b></div>${s === null ? '' : `<div class="bar"><i class="${tone(s)}" style="width:${s}%"></i></div>`}<span class="sub">${esc(ev(c, k))}</span></div>`; }).join('')
      + `<p class="sub" style="padding-top:12px;border-top:1px solid var(--line)">거리는 모두 직선거리입니다. 실제로 걷는 길은 길찾기로 확인해 주세요.</p>` + (r.ns || r.no ? '' : `<button class="btn" data-act="no" data-v="${esc(c.id)}">마음에 안 들어요. 추천에서 빼기</button>`);
  } else if (S.tab === 1) h = vTrade(c);
  else if (S.tab === 2) h = `<b>1. 지금 나온 매물 보기</b>${links(c)}<b>2. 본 매물 적기 (매매)</b><div class="g2"><label class="fld">가격 (억)<input inputmode="decimal" data-in="i.p" value="${esc(i.p)}" placeholder="예: 9.8"></label>${TR.has(c.id) ? typeSel(c.id, 'i.m', i.m) : ''}<label class="fld">층 (선택)<input inputmode="numeric" data-in="i.f" value="${esc(i.f)}" placeholder="예: 11"></label><label class="fld">공급면적 (평, 선택)<input inputmode="decimal" data-in="i.a" value="${esc(i.a)}" placeholder="예: 33.8"></label></div><div class="box blue" id="gap" aria-live="polite">${gapB(c)}</div><span class="sub">매물은 공식으로 받아 올 수 있는 자료가 없어 직접 보고 적어야 해요. 적은 가격은 추천과 비교에도 쓰여요. 지우면 다시 실거래가를 써요.</span>`;
  else if (S.tab === 3) {
    const f = (t, v, s) => `<div class="fact"><span class="sub">${t}</span><span><b>${esc(v)}</b>${s ? `<br><span class="sub">${esc(s)}</span>` : ''}</span></div>`, hh = hhOf(c), yr = yrOf(c), none = [!hh && '세대수', !yr && '준공연도'].filter(Boolean);
    h = `<div>${AL[c.id] ? f('다른 이름', AL[c.id], '실거래가는 이 이름으로 신고돼요') : ''}${hh ? f('세대수', hh.toLocaleString() + '세대', i.hh ? '직접 입력' : '정부 자료 · 임대 포함, 일부는 빠졌을 수 있어요') : ''}${yr ? f('준공', yr + '년', myYr(c) ? '직접 입력' : IX.reb ? '정부 자료 또는 지도 자료' : '지도 자료') : ''}
${c.bd ? f('아파트 동 수', c.bd + '개', c.hh / c.bd > 350 ? '지도에 그려진 동만 세어 실제보다 적을 수 있어요' : '') : ''}${f('가까운 역', `${c.stN} ${m(c.st)}`)}${f('가까운 초등학교', `${c.scN} ${m(c.sc)}`, '배정 학교와 다를 수 있어요')}${f('버스정류장', m(c.bu))}${f('공원', `${c.pkN} ${c.pk ? m(c.pk) : '바로 옆'}`)}${f('단지 길 경사', '평균 ' + c.sl + '%', hill(c)[2] + ' · 단지 안과 50m 둘레의 길을 평균했어요. 가장 가파른 곳은 이보다 심할 수 있어요')}${f(c.quK ? '지상 철길까지' : '큰길까지', m(c.qu))}<span class="sub">거리는 모두 직선거리예요.</span></div>
<div class="box${none.length ? ' blue' : ''}"><b style="font-size:16px">${none.length ? none.join(', ') + '는 아직 없어요' : '다르면 직접 고치기'}</b><div class="g2"><label class="fld">세대수<input inputmode="numeric" data-in="i.hh" value="${esc(i.hh)}" placeholder="${c.hh || '예: 840'}"></label><label class="fld">준공연도<input inputmode="numeric" data-in="i.yr" value="${esc(i.yr)}" placeholder="${c.yr || '예: 2009'}"></label></div></div>`;
  } else h = `<label class="fld">메모<textarea rows="3" data-in="i.memo" placeholder="직접 가 보고 느낀 점">${esc(i.memo)}</textarea></label><div class="col"><h2>가서 확인할 것</h2>${CHK.map((x, j) => `<label class="row item" style="min-height:48px;gap:12px"><input type="checkbox" data-act="chk" data-v="${j}"${i.c && i.c[j] ? ' checked' : ''}>${x}</label>`).join('')}</div>`;
  const fav = !!P.fav[c.id];
  return `<div class="dim"><button class="gap" data-act="close" aria-label="닫기"></button><div class="sheet" role="dialog" aria-label="${esc(c.n)}"><div class="row dh" style="padding:14px 6px 2px 16px;gap:10px">${r.N || r.out || r.ask ? `<span class="big ${bg[1]}" style="width:52px;height:52px">${bg[0]}</span>` : ''}<div class="grow"><h2 style="font-size:19px;line-height:1.35;overflow-wrap:anywhere">${esc(c.s)}</h2></div><button class="icon savb" data-act="fav" data-v="${esc(c.id)}" aria-label="단지 저장" aria-pressed="${fav}">${ic(I.star, 22).replace('fill="none"', fav ? 'fill="currentColor"' : 'fill="none"')}<small>${fav ? '저장됨' : '저장'}</small></button>${wideB()}${closeB}</div><div class="row between dp" style="padding:0 6px 4px 16px"><div class="grow">${priceT(c.id) ? `<b style="color:var(--navy)">${dots(priceT(c.id))}</b>` : ''}${lastT(c) ? `<div class="sub lt">${dots(lastT(c))}</div>` : ''}<div class="sub">${dots(`${guName(A.g)} ${A.n} · ${basic(c)}`)}</div></div><button class="link" data-act="share" data-v="${esc(c.id)}">보내기</button></div><div class="tabs">${['점수', '실거래', '매물', '정보', '메모'].map((t, k) => `<button data-act="tab" data-v="${k}" aria-pressed="${S.tab === k}">${t}</button>`).join('')}</div><div class="body">${S.hop.length ? `<button class="link hop" data-act="hop">${ic(I.back, 16)}${esc((AP.get(S.hop[S.hop.length - 1].id) || {}).s || '')} 다시 보기</button>` : ''}${S.tab < 4 ? nsB(c) : ''}${r.no ? `<div class="warn"><span>추천에서 뺀 단지예요.</span><button class="link" data-act="no" data-v="${esc(c.id)}">다시 넣기</button></div>` : ''}${h}</div><div class="foot">${K.on ? `<button class="btn grow" data-act="show" data-v="${esc(c.id)}">지도에서 보기</button>` : ''}${P.work ? `<button class="btn grow" data-act="route" data-v="${esc(c.id)}">직장까지 길찾기</button>` : `<button class="btn grow" data-act="naver" data-v="${esc(c.id)}">네이버 부동산</button>`}</div></div></div>`;
}

/* ---------- 동작 ---------- */
const go = (u) => window.open(u, '_blank', 'noopener');
const nameFor = (c) => (/^(현대|삼성|한양|우성|성원|삼익|극동|동아|신동아|대우|주공|쌍용|벽산|장미|한신|롯데|두산|건영|대림|경남|금호|동산|효성)/.test(c.n) && c.n.length <= 7 ? areaOf(c.area).n.replace(/\d+/g, '') + ' ' : '') + c.n;
const setInfo = (id, o) => { P.info[id] = { ...info(id), ...o }; if ('p' in o) P.info[id].d = o.p ? new Date().toLocaleDateString('ko-KR', { year: 'numeric', month: '2-digit', day: '2-digit' }).replace(/\s/g, '').replace(/\.$/, '') : ''; save(); };
/* 맞는 단지를 세는 화면에서 쓸 자료를 받는다 */
const COUNTS = ['home', 'ask', 'cond', 'rank', 'news'];
function fill() { if (IX && COUNTS.includes(S.view)) loadPool().then(() => { if (!COUNTS.includes(S.view)) return; need(pool()); still(() => { if (!COUNTS.includes(S.view)) return; if (typing('#screen')) drawLive(); else drawScreen(true); }); }); }
const condBack = () => (S.ask ? ask(3, S.ask.one) : view('cond'));
function view(v) {
  const same = S.view === v && !S.over; leave(); if (same) delete SCR[v];      // 보고 있는 메뉴를 다시 누르면 맨 위로
  S.view = v; S.lay = false; if (!BIGV.includes(v)) S.wide = false; S.from = ''; S.ask = null; S.pin = null; S.over = ''; S.pick = false; S.fg = -1; if (v === 'map') P.seenFirst = true; save();
  if (v === 'news') S.nn = (backTo(v) || { more: 30 }).more;
  if (v === 'rank') S.more = (backTo(v) || { more: 30 }).more;
  if (v !== 'map') fill();
  const first = v === 'map' && !S.area && !P.last && !picks().length;
  if (first && read(KK) && K.state !== 'key') S.want = true;
  else if (first) { S.over = 'reg'; S.q = ''; S.kq = null; S.gu = -1; S.city = ''; if (IX) loadSearch().then(drawOver, () => {}); }
  draw();
  if (v === 'map') { kakaoStart(); openMap(); if (S.want && K.on) openPick(); }
  if (v === 'fav') loadFavs();
  if (v === 'cmp') { S.mon = ''; const l = cmpL(); l.forEach((c) => loadDeals(c.gu)); need(l); }
}
function openReg(focus) { S.over = 'reg'; S.q = ''; S.kq = null; S.gu = -1; S.city = ''; drawOver(); if (!IX) return; loadSearch().then(() => { if (S.over === 'reg' && S.q) drawOver(); }, () => say('검색 자료를 못 받았어요. 연결을 확인해 주세요')); if (focus) { const i = $('[data-in=q]'); if (i) i.focus(); } }
function openDet(id, tab = 0, hop = []) { S.hop = hop; S.mon = S.ty = ''; S.dn = 10; if (AP.has(id)) { loadDeals(AP.get(id).gu); seenDeal(id); } S.det = id; S.tab = tab; S.over = 'detail'; const c = AP.get(id); if (c) { seenApt(c); need([c]); needAl(); } drawOver(); }
function setWork(n, lat, lng) { P.work = { n, lat, lng, own: 1 }; P.rework = false; save(); S.pin = null; S.over = ''; condBack(); say('직장을 ' + n + '(으)로 정했어요'); }
function startPin(n, lat, lng) { S.pin = { n: n || '', at: null }; S.over = ''; S.sel = ''; S.view = 'map'; S.pick = false; S.fg = -1; draw(); openMap(); if (!K.map) return; if (lat) moveTo(lat, lng, 4); else { K.aim = null; K.map.setLevel(4); } }
function nextPrice() { S.dp = S.da = S.dm = S.dh = S.dy = ''; S.back = false; if (S.pi >= S.top.length - 1) { S.top = null; view('rank'); } else { S.pi++; drawScreen(); } }

const areaSet = (v, l) => (v === 'all' ? l : v[0] === 'g' ? l.filter((a) => a.startsWith(v.slice(1) + ':')) : [v]);
function redrawAreas() { if (S.over) drawOver(); else if (S.view === 'map' && K.map) idle(); else draw(); if (S.view === 'rank' && !S.over) loadPool().then(() => { need(pool()); drawScreen(); }); }
/* 지역 정리는 열었던 화면으로 돌아간다 */
/* 근처 단지로 넘어왔으면 보던 단지의 보던 자리로 돌아간다 */
function hopBack() { const h = S.hop[S.hop.length - 1]; openDet(h.id, 1, S.hop.slice(0, -1)); S.ty = h.ty; S.dn = h.dn; drawOver(); $('#over .body').scrollTop = h.y; }
function closeOver() {
  if (S.over === 'reg' && S.ask) return askBack();
  const was = S.over; S.over = was === 'areas' ? S.back2 : ''; if (!S.over && !BIGV.includes(S.view)) S.wide = false; draw();
  if (was === 'areas') redrawAreas();
}
const ACT = {
  renew: () => { SS.set('apt.up', UP.t + '|' + Date.now()); renew(); }, renew0: () => { $('#upd').hidden = true; },
  view: (v) => view(v), ask: (v) => ask(+v), ask1: (v) => ask(+v, true), asknext: () => askNext(), askback: () => askBack(),
  want: (k) => { if (P.lv[k]) delete P.lv[k]; else P.lv[k] = 2; S.top = null; save(); drawScreen(); fill(); if (k === 'wk' && P.lv.wk && !P.work) ACT.wk(); },
  adv: () => { S.adv = !S.adv; drawScreen(); }, key0: () => { P.seenKey = true; save(); drawMap(); }, key1: () => { P.seenKey = !P.seenKey; S.lay = false; save(); drawMap(); },
  close: () => { closeOver(); }, reg: () => (K.on ? openPick() : openReg()), pickon: () => openPick(), nopick: () => endPick(false), donepick: () => endPick(true), donereg: () => { S.scope = 'all'; view('rank'); }, find: () => openReg(true),
  lv: (v, k) => { P.lv[k] = +v; if (!P.lv[k]) delete P.lv[k]; S.top = null; save(); drawScreen(); fill(); if (k === 'wk' && +v && !P.work) ACT.wk(); },
  py: (v) => { P.fl.py = pyToggle(P.fl.py, pyBand(+v)); S.top = null; save(); drawScreen(); },
  pre: (i) => { const o = PRE[i][1]; if (isPre(o)) { P.lv = S.prel || {}; S.prel = null; } else { if (!PRE.some((x) => isPre(x[1]))) S.prel = { ...P.lv }; P.lv = { ...o }; } S.top = null; save(); drawScreen(); fill(); if (P.lv.wk && !P.work) ACT.wk(); },
  big: () => { P.big = !P.big; save(); setBig(); draw(); },
  addnear: (a) => { pickAdd(picks().length ? [a] : [S.area, a]); S.scope = 'all'; say(`${areaOf(a).n}을 관심지역에 담았어요`); $('#screen .body').scrollTop = 0; loadPool().then(() => { need(pool()); drawScreen(); }); },
  share: async (id) => {
    const c = AP.get(id), p = priceT(id), t = `${c.n}\n${guName(c.gu)} ${areaOf(c.area).n} · ${basic(c)}${p ? '\n' + p : ''}\n${c.stN} 직선 ${m(c.st)}`, url = `${location.origin}${location.pathname}#a=${IX.gu[c.gu].c}.${encodeURIComponent(c.id)}`;      // 받은 사람이 누르면 이 앱에서 같은 단지가 열린다(openLink)
    try { if (navigator.share) return await navigator.share({ title: c.n, text: t, url }); await navigator.clipboard.writeText(t + '\n' + url); say('단지 정보를 복사했어요. 메시지에 붙여 넣으세요'); } catch (e) { if (e.name !== 'AbortError') say('이 브라우저에서는 보낼 수 없어요'); }
  },
  mon: (v) => { S.mon = S.mon === v ? '' : v; redrawTrade(); }, rng: (v) => { S.rng = +v; S.mon = ''; redrawTrade(); }, ty: (v) => { S.ty = v; S.mon = ''; S.dn = 10; drawOver(); }, av: (v) => { P.av = v; save(); redrawTrade(); }, au: (v) => { P.au = v; save(); redrawTrade(); }, dmore: () => { S.dn += 20; drawOver(); },
  cs: (v) => { S.cs = +v; S.mon = ''; drawScreen(); }, ct: (v) => { S.ct = +v; S.mon = ''; drawScreen(); $('#screen .body').scrollTop = 0; }, redeal: () => { for (const [i, v] of DX) if (v === false) loadDeals(i); redrawTrade(); },
  relax: (k) => { if (FL[k]) P.fl[k] = 0; else P.lv[k] = 2; S.top = null; save(); drawScreen(); say(FL[k] ? `${FL[k].t} 조건을 껐어요` : `${D[k].t}: 필수를 중요로 낮췄어요`); },
  reset: () => { P.lv = {}; for (const k in FL) P.fl[k] = 0; S.top = null; save(); drawScreen(); say('조건을 모두 껐어요'); },
  flip: (a) => { pickFlip(a); if (S.over === 'reg') drawOver(); else { if (!S.pick && picked(a)) say(`${areaOf(a).n}을 관심지역에 담았어요`); if (K.map) idle(); else draw(); } },
  drop: (v) => { pickDrop(areaSet(v, picks())); redrawAreas(); },
  undo: () => { if (undoFile) { Object.assign(P, JSON.parse(undoFile)); undoFile = ''; $('#toast').hidden = true; save(); setBig(); setSort(); S.top = null; return view('fav'); } if (!undoAreas) return; setPicks([...new Set([...undoAreas.l, ...picks()])].slice(0, MAXA)); S.scope = undoAreas.scope; undoAreas = null; $('#toast').hidden = true; redrawAreas(); },
  areas: () => { if (!picks().length) return ACT.reg(); S.back2 = S.over; S.arl = picks(); S.over = 'areas'; $('#toast').hidden = true; drawOver(); },
  arm: (v) => { pickDel(areaSet(v, S.arl)); drawOver(); }, aback: (v) => { pickAdd(areaSet(v, S.arl)); drawOver(); },
  guall: () => { const i = S.over === 'reg' ? S.gu : S.fg; if (i < 0) return; const l = guAreas(i); l.every(picked) ? pickDrop(l) : pickAdd(l); S.over === 'reg' ? drawOver() : drawMap(); },
  up: () => focusAll((g) => (g.sido === '서울') === (S.sido === 0)), psido: (v) => { S.sido = +v; focusAll((g) => (g.sido === '서울') === (S.sido === 0)); drawMap(); },
  spot: (v) => { const k = v.slice(1); if (v[0] === 'd') { if (S.pick) { pickFlip(k); drawMap(); } else goArea(k); } else if (v[0] === 'g') focusGu(+k); else focusAll((g) => (k === '서울' ? g.sido === '서울' : g.city === k)); },
  fl: (v, k) => { P.fl[k] = rgChip(k, +v); S.top = null; save(); drawScreen(); }, rg: (k) => { S.rg[k] = !rgOpen(k); drawScreen(); }, more2: () => { S.more2 = true; drawScreen(); },
  key: () => { const v = $('#key').value.trim(); if (!/^[0-9a-z]{20,64}$/i.test(v)) return say('키 모양이 달라요. JavaScript 키를 그대로 붙여 넣어 주세요'); if (!write(KK, v)) return say('이 브라우저에는 키를 저장할 수 없어요'); $('#key').blur(); K.state = ''; kakaoStart(); },
  again: () => { K.state = ''; kakaoStart(); }, delkey: () => { write(KK, null); say('키를 지웠어요. 앱을 다시 열면 적용돼요'); drawScreen(); },
  lab: (id) => { S.sel = S.sel === id ? '' : id; const c = AP.get(id); if (S.sel && c) setArea(c.area); drawMap(); }, unsel: () => { S.sel = ''; drawMap(); },
  cdong: (a) => goArea(a),
  zin: () => { K.aim = null; K.map.setLevel(K.map.getLevel() - 1, { animate: true }); }, zout: () => { K.aim = null; K.map.setLevel(K.map.getLevel() + 1, { animate: true }); },
  sky: () => { S.sky = !S.sky; S.lay = false; K.map.setMapTypeId(S.sky ? kakao.maps.MapTypeId.HYBRID : kakao.maps.MapTypeId.ROADMAP); drawMap(); },
  wide: () => { S.wide = !S.wide; S.lay = false; if (S.wide && S.view === 'map' && !S.over) S.sel = ''; drawNav(); if (S.over) drawOver(); drawMap(); },
  lay: () => { S.lay = !S.lay; drawMap(); },
  only: () => { S.only = !S.only; S.lay = false; drawMap(); },
  hill: () => { S.hill = !S.hill; S.lay = false; const t = kakao.maps.MapTypeId.TERRAIN; S.hill ? K.map.addOverlayMapTypeId(t) : K.map.removeOverlayMapTypeId(t); drawMap(); },
  here: () => { const add = !!S.ask; if (!navigator.geolocation) return say('이 브라우저에서는 위치를 쓸 수 없어요'); say('지금 있는 곳을 찾고 있어요'); navigator.geolocation.getCurrentPosition((p) => { const o = { lat: p.coords.latitude, lng: p.coords.longitude }; if (!add) goTo(o.lat, o.lng, 4); else if (S.ask) askAt(o); }, () => say('위치를 알 수 없어요. 위치 권한을 확인해 주세요'), { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }); },
  bud: () => { Object.assign(S.bud, { c: String(P.my ?? ''), m: String(P.mp ?? ''), i: String(P.inc ?? ''), r: String(P.ir), y: String(P.ly) }); if (!S.bud.own && picks().length) S.bud.l = Math.min(...picks().map((a) => LOAN.ltv[tight(areaOf(a).g) ? 0 : 1])); S.over = 'bud'; drawOver(); }, fst: () => { P.fst = !P.fst; save(); redrawTrade(); }, lm: (v) => { P.lm = v; save(); redrawTrade(); }, rk: (v) => { P.rk = v; save(); redrawTrade(); }, fi: () => { S.fi = true; redrawTrade(); }, ltv: (v) => { S.bud.l = +v; S.bud.own = true; drawOver(); },
  budok: () => { const b = budget(budIn()); if (!b) return; S.over = ''; ACT.fl(b.p, 'price'); drawOver(); say(`가격 조건을 ${b.p}억 이하로 정했어요`); },
  retr: () => { retryTr(); draw(); }, retry, reload: () => { S.err = ''; if (!IX) return boot(); if (S.over === 'reg') return drawOver(); if (S.view === 'map' && K.map) return idle(); if (poolMiss().length) return loadPool().then(() => { need(pool()); draw(); }); const A = areaOf(S.area); if (A) loadGu(A.g).then(draw, () => { S.err = '단지 자료를 못 받았어요'; draw(); }); },
  det: (id, k) => openDet(id, +k || 0), tab: (v) => { S.tab = +v; drawOver(); }, more: () => { S.more += 30; drawScreen(); }, outs: () => { S.outOpen = !S.outOpen; drawScreen(); }, rents: () => { S.rentOpen = !S.rentOpen; drawScreen(); },
  scope: (v) => { S.scope = v; S.more = 30; S.top = null; drawScreen(); const b = $('.scopes [aria-pressed=true]'); if (b) b.scrollIntoView({ block: 'nearest', inline: 'center' }); },
  price: () => { S.top = ranking(S.sort).ok.slice(0, 5).filter((r) => !info(r.c.id).p).map((r) => r.c.id); if (!S.top.length) return; S.pi = 0; S.dp = S.da = S.dm = S.dh = S.dy = ''; S.back = false; S.view = 'price'; draw(); }, skip: nextPrice,
  saveP: () => { const id = S.top[S.pi], p = parseFloat(S.dp); if (!p) return; setInfo(id, { p: S.dp, ...(S.dm ? { m: S.dm, a: '' } : parseFloat(S.da) ? { a: S.da } : {}), ...(parseFloat(S.dh) ? { hh: S.dh } : {}), ...(parseFloat(S.dy) ? { yr: S.dy } : {}) }); if (P.fl.price && !rgHas(P.fl.price, p)) say(`${AP.get(id).n}: 고른 가격(${rgText('price', P.fl.price)})을 벗어나 목록에서 빠졌어요`); nextPrice(); },
  naver: (id) => { go('https://m.land.naver.com/search/result/' + encodeURIComponent(nameFor(AP.get(id)))); if (S.view === 'price') { S.back = true; drawScreen(); } },
  kb: async (id) => { const n = nameFor(AP.get(id)); let ok = false; try { const w = navigator.clipboard.writeText(n); go('https://kbland.kr/map'); await w; ok = true; } catch { /* 아래에서 안내 */ } say(ok ? '단지 이름을 복사했어요. KB부동산 검색창에 붙여 넣으세요' : `KB부동산에서 "${n}"을 검색해 주세요`); if (S.view === 'price') { S.back = true; drawScreen(); } },
  route: (id) => { const c = AP.get(id), n = (s) => encodeURIComponent(s.replace(/[,/]/g, ' ')); go(`https://map.kakao.com/link/by/traffic/${n(c.n)},${c.lat},${c.lng}/${n(P.work.n)},${P.work.lat},${P.work.lng}`); },
  show: (id) => { const c = AP.get(id), from = ['rank', 'fav', 'cmp', 'news'].includes(S.view) ? S.view : ''; goTo(c.lat, c.lng, 3, { area: c.area, sel: c.id, from }); },
  fav: (id) => { if (P.fav[id]) { delete P.fav[id]; delete P.cmp[id]; delete P.sd[id]; } else { P.fav[id] = Date.now(); if (P.no[id]) { delete P.no[id]; S.top = null; say('저장해서 추천에도 다시 넣었어요'); } seenDeal(id); } save(); drawOver(); if (S.view === 'fav') drawScreen(); },
  cmp: (id) => { if (P.cmp[id]) delete P.cmp[id]; else if (favs().filter((x) => P.cmp[x]).length >= 3) say('비교는 3곳까지 할 수 있어요'); else P.cmp[id] = 1; save(); drawScreen(); },
  seen: async (id) => {
    const v = P.vs.find((x) => x[0] === id), at = S.over + S.view; if (!v) return;
    try { await loadGu(guOf(v[2])); } catch { return say('단지 자료를 못 받았어요. 연결을 확인해 주세요'); }
    if (S.over + S.view !== at) return;                                          // 받는 사이 다른 화면으로 갔으면 그대로 둔다
    if (AP.has(id)) return openDet(id);
    P.vs = P.vs.filter((x) => x !== v); save(); say('이 단지는 지금 자료에 없어요'); redrawSeen();
  },
  no: (id) => { if (P.no[id]) delete P.no[id]; else P.no[id] = 1; S.top = null; save(); say(P.no[id] ? '추천에서 뺐어요' : '추천에 다시 넣었어요'); draw(); const b = $('#over .body'); if (b) b.scrollTop = 0; },
  mines: () => { S.noOpen = !S.noOpen; drawScreen(); },
  nf: (v) => { S.nf = !!v; S.nn = 30; drawScreen(); }, nmore: () => { S.nn += 30; drawScreen(); }, newd: (id, k) => { openDet(id, 1); S.ty = k; drawOver(); $('#over .body').scrollTop = 0; },
  unseen: () => { P.vs = []; save(); redrawSeen(); },
  peer: (id, k) => { const b = $('#over .body'); openDet(id, 1, [...S.hop, { id: S.det, ty: S.ty, dn: S.dn, y: b ? b.scrollTop : 0 }].slice(-9)); S.ty = k; drawOver(); $('#over .body').scrollTop = 0; }, hop: () => hopBack(),
  chk: (j) => { const c = CHK.map((_, k) => !!(info(S.det).c || [])[k]); c[j] = !c[j]; setInfo(S.det, { c }); },
  az: (v) => { S.az = +v; S.over ? drawOver() : drawMap(); }, sido: (v) => { S.sido = +v; S.gu = -1; S.city = ''; drawOver(); }, gu: (v) => { S.gu = +v; drawOver(); $('#over .body').scrollTop = 0; }, city: (v) => { S.city = v; drawOver(); },
  found: (i) => { const o = FOUND[i]; if (o.open >= 0) { const g = IX.gu[o.open]; Object.assign(S, { q: '', kq: null, sido: g.sido === '서울' ? 0 : 1, city: g.city || '', gu: o.open }); drawOver(); $('#over .body').scrollTop = 0; } else if (S.ask && !S.pick) askAt(o); else if (S.pick) pickFound(o); else if (o.id) goApt(o.id, o.gu); else goPlace(o); },
  wk: () => { S.over = 'work'; S.wq = ''; S.wkq = null; drawOver(); loadSearch().then(() => { if (S.over === 'work' && S.wq) drawOver(); }, () => {}); },
  wfound: async (i) => { const o = FOUND[i]; if (o.kakao) return startPin(o.t, o.lat, o.lng); if (o.id) { try { await loadGu(o.gu); } catch { return say('단지 자료를 못 받았어요'); } const c = AP.get(o.id); return setWork(o.t, c.lat, c.lng); } setWork(o.t, o.lat, o.lng); },
  pin: () => startPin(), nopin: () => condBack(),
  wpin: () => {}, setpin: () => { const a = S.pin && S.pin.at; if (a) setWork($('#wn').value.trim() || '직장', a.lat, a.lng); },
  kfind: () => { const w = S.over === 'work', f = w ? 'wkq' : 'kq', t = (w ? S.wq : S.q).trim(); if (!t) return; S[f] = 0; drawOver(); K.places.keywordSearch(t, (d, st) => { if ((w ? S.wq : S.q).trim() !== t) return; S[f] = st === kakao.maps.services.Status.OK ? d.slice(0, 15).map((x) => ({ t: x.place_name, s: x.road_address_name || x.address_name || '', lat: +x.y, lng: +x.x, z: 3, kakao: 1 })) : []; if (st === kakao.maps.services.Status.ERROR) say('카카오에 연결하지 못했어요'); drawOver(); }); },
  pick: () => $('#restore').click(),
  backup: () => { P.bk = Date.now(); save(); const a = document.createElement('a'), d = new Date(), u = URL.createObjectURL(new Blob([JSON.stringify({ app: 'apt', v: 2, at: d.toISOString(), data: P }, null, 1)], { type: 'application/json' })); a.href = u; a.download = `아파트찾기-백업-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(u), 10000); say('백업 파일을 만들었어요. 다운로드 폴더를 확인해 주세요'); draw(); },
};
/* 고른 곳이 속한 동을 관심지역에 담는다. 경계가 비어 있으면 그 구에서 가장 가까운 동으로 한다 */
async function addAt(o) {
  let a = '', at = o;
  if (o.id) { const x = SR.apt.find((y) => y[1] === o.id); a = x[2] + ':' + x[3]; at = areaOf(a); }
  else { const g = guAt(o.lat, o.lng); if (g >= 0) { await loadBd(g).catch(() => {}); a = dongAt(o.lat, o.lng) || guAreas(g).sort((x, y) => dist(areaOf(x), o) - dist(areaOf(y), o))[0]; } }
  if (!a) say('서울과 경기도만 볼 수 있어요');
  else if (picked(a)) say(`${areaOf(a).n}은 이미 담았어요`);
  else { pickAdd([a]); if (picked(a)) say(`${guName(+a.split(':')[0])} ${areaOf(a).n}을 담았어요`); }
  return at;
}
async function askAt(o) { await addAt(o); if (!S.ask || S.ask.n !== 1) return; S.q = ''; S.kq = null; drawOver(); }
/* 관심지역을 고르다가 검색했으면 그 자리의 동을 담고 지도로 보여 준다 */
async function pickFound(o) {
  S.over = ''; drawOver();
  const at = await addAt(o);
  moveTo(at.lat, at.lng, 6); idle();
}
/* 지도가 없을 때 장소를 고르면 가장 가까운 단지의 동네를 고른다 */
async function goPlace(o) {
  if (K.on) return goTo(o.lat, o.lng, o.z);
  const i = IX.gu.map((g, j) => [Math.min(...g.d.map((d) => dist({ lat: d[2], lng: d[3] }, o))), j]).sort((a, b) => a[0] - b[0]).slice(0, 2).map((x) => x[1]);
  try { await Promise.all(i.map(loadGu)); } catch { return say('단지 자료를 못 받았어요. 연결을 확인해 주세요'); }
  const c = i.flatMap((j) => GU.get(j)).sort((a, b) => dist(a, o) - dist(b, o))[0]; if (c) goArea(c.area);
}

document.addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (!b || b.disabled) return; if (b.closest('#map')) e.stopPropagation(); ACT[b.dataset.act](b.dataset.v, b.dataset.k); });
const dec = (e) => { const v = e.value.replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1').slice(0, 7); if (v !== e.value) e.value = v; return v; };
document.addEventListener('input', (e) => {
  const t = e.target, k = t.dataset.in; if (!k) return;
  if (k === 'q' || k === 'wq') { S[k] = t.value; S[k === 'q' ? 'kq' : 'wkq'] = null; clearTimeout(S.qt); S.qt = setTimeout(drawOver, e.isComposing ? 250 : 120); }
  else if (k === 'rg') {
    const x = t.dataset.k; if (x === 'price') dec(t); else { const v = t.value.replace(/\D/g, '').slice(0, x === 'yr' ? 4 : 5); if (v !== t.value) t.value = v; }
    const [a, b] = [...document.querySelectorAll(`[data-in=rg][data-k=${x}]`)].map(rgRead);
    if (a !== null && b !== null && !(a && b && a > b)) rgSet(x, rgNorm(a, b), t);   // 덜 적은 값은 다 적을 때까지 기다린다
  }
  else if (k === 'rgs') {
    const x = t.dataset.k, st = RG[x].st, n = st.length - 1, i = +t.dataset.e, o = $(`[data-in=rgs][data-k=${x}][data-e="${1 - i}"]`); if (i ? +t.value < +o.value : +t.value > +o.value) t.value = o.value;
    const l = [...(P.fl[x] || [0, 0])], at = +t.value; l[i] = at === (i ? n : 0) ? 0 : st[at];   // 옮긴 쪽만 바꿔서, 칸에 적은 반대쪽 값은 그대로 둔다
    if (l[0] && l[1] && l[0] > l[1]) l[i] = l[1 - i];
    rgSet(x, rgNorm(l[0], l[1]), t);
  }
  else if (k === 'lim') { P.lim[t.dataset.k] = +t.value; S.top = null; save(); $(`[data-lt=${t.dataset.k}]`).textContent = limT(t.dataset.k); drawLive(); }
  else if (k === 'rad') { const x = t.dataset.k; P.rad[x] = +t.value; S.top = null; save(); $(`[data-lt=${x}]`).textContent = limT(x); $(`[data-us=${x}]`).textContent = usual(x); drawLive(); clearTimeout(S.rt); S.rt = setTimeout(() => need(pool()), 400); }   // 거리를 다 옮긴 뒤에 다시 센다
  else if (k === 'cnt') { const x = t.dataset.k, v = t.value.replace(/\D/g, '').slice(0, 3); if (v !== t.value) t.value = v; if (+v > D[x].max) say(`카카오는 종류마다 ${CAP}곳까지만 알려 줘서 ${D[x].max}곳까지 정할 수 있어요`); if (+v) { P.lim[x] = Math.min(D[x].max, +v); S.top = null; save(); $(`[data-lt=${x}]`).textContent = limT(x); drawLive(); } }
  else if (k === 'pyL' || k === 'pyH') {
    const L = $('[data-in=pyL]'), H = $('[data-in=pyH]'); if (+L.value > +H.value) t.value = (k === 'pyL' ? H : L).value;
    P.fl.py = pyNorm([[+L.value, +H.value >= PYM ? INF : +H.value + 1]]); S.top = null; save(); L.style.zIndex = +L.value > PYM / 2 ? 3 : '';
    $('#pyT').textContent = P.fl.py ? pyText(P.fl.py) : '모두'; $('#pyB').innerHTML = pyBar(); drawLive();
    document.querySelectorAll('[data-act=py]').forEach((b) => b.setAttribute('aria-pressed', pyHas(P.fl.py, pyBand(+b.dataset.v))));
  }
  else if (k === 'dh' || k === 'dy') S[k] = dec(t);
  else if (k === 'dp' || k === 'da') { S[k] = dec(t); $('#sp').disabled = !parseFloat(S.dp); $('#per').textContent = perNote(S.top[S.pi]); }
  else if (k === 'dm') { S.dm = t.value; $('#per').textContent = perNote(S.top[S.pi]); }
  else if (k === 'i.memo') setInfo(S.det, { memo: t.value });
  else if (k === 'i.m') {   // 고른 넓이와 15% 넘게 다른 공급 평수는 전에 본 다른 매물의 것이라 지운다
    const q = typeOf(S.det, t.value), e = q ? pyT(S.det, q) : pyOf(+t.value), old = t.value && info(S.det).a && Math.abs(info(S.det).a - e) > e * .15; setInfo(S.det, { m: t.value, ...(old ? { a: '' } : {}) }); if (old) $('[data-in="i.a"]').value = '';
    $('#gap').innerHTML = gapB(AP.get(S.det)); }
  else if (k.startsWith('i.')) { setInfo(S.det, { [k.slice(2)]: dec(t) }); if ($('#gap')) $('#gap').innerHTML = gapB(AP.get(S.det)); }
  else if (k === 'py') { const v = parseFloat(dec(t)); $('#m2').value = v ? (v * 3.305785).toFixed(1) : ''; }
  else if (k === 'm2') { const v = parseFloat(dec(t)); $('#py').value = v ? (v / 3.305785).toFixed(1) : ''; }
  else if (k === 'ln') { dec(t); loan(); }
  else if (k === 'bud') { S.bud[t.dataset.k] = dec(t); setFund(BK[t.dataset.k], t); drawBud(); }
  else if (k === 'ir' || FR[k]) setFund(k, t);
});
function loan() {
  const L = parseFloat($('#ln').value) * 1e8, r = parseFloat($('#lr').value) / 1200, n = Math.round(parseFloat($('#ly').value) * 12);
  if (!(L > 0) || !(r >= 0) || !(n > 0)) { $('#lo').textContent = '세 칸을 채우면 갚는 방식별로 계산해요.'; return; }
  const w = (v) => Math.round(v / 1e4).toLocaleString() + '만 원', e = r ? L * r / (1 - (1 + r) ** -n) : L / n;
  $('#lo').innerHTML = `<table><thead><tr><th>방식</th><th>매달</th><th>총이자</th></tr></thead><tbody><tr><th>원리금균등</th><td>${w(e)}</td><td>${w(e * n - L)}</td></tr><tr><th>원금균등</th><td>첫 달 ${w(L / n + L * r)}, 점점 줄어요</td><td>${w(L * r * (n + 1) / 2)}</td></tr><tr><th>만기일시</th><td>${w(L * r)}</td><td>${w(L * r * n)}</td></tr></tbody></table>`;
}
document.addEventListener('change', async (e) => {
  if (e.target.dataset.in === 'rg') {   // 다 적은 뒤: 앞뒤가 바뀌었으면 바로잡고, 네 자리가 아닌 연도는 되돌린다
    const x = e.target.dataset.k, [a, b] = [...document.querySelectorAll(`[data-in=rg][data-k=${x}]`)].map(rgRead);
    if (a === null || b === null) say('준공연도는 2015처럼 네 자리로 적어 주세요');
    return rgSet(x, a === null || b === null ? P.fl[x] : rgNorm(a, b));
  }
  if (e.target.dataset.in === 'ir' || (e.target.dataset.in === 'bud' && e.target.dataset.k === 'r')) {   // 비우거나 너무 큰 값이면 전에 적은 이자로 되돌린다
    const ok = irOk(parseFloat(e.target.value)); if (!ok) say('대출 이자는 0부터 20 사이로 적어 주세요');
    endFund('ir', ok);
    e.target.value = P.ir; if (e.target.dataset.in === 'bud') { S.bud.r = String(P.ir); drawBud(); }
    return;
  }
  const bk = e.target.dataset.in === 'bud' ? e.target.dataset.k : '', fk = BK[bk] || e.target.dataset.in;
  if (FR[fk]) { const v = e.target.value; const ok = v ? frOk(fk, parseFloat(v)) : fk !== 'ly'; if (!ok) say(FR[fk][2]); endFund(fk, ok); e.target.value = P[fk] ?? ''; if (bk) { S.bud[bk] = e.target.value; drawBud(); } return; }   // 벗어난 값은 전에 적은 값으로 되돌린다
  if (e.target.dataset.in === 'cnt') { e.target.value = limOf(e.target.dataset.k); return; }   // 비우거나 0을 적으면 전에 정한 개수로 되돌린다
  if (e.target.dataset.in === 'sort') { S.sort = P.sort = e.target.value; save(); S.more = 30; S.top = null; e.target.blur(); drawScreen(); return; }
  if (e.target.id !== 'restore') return;
  const f = e.target.files[0]; if (!f) return;
  try { const j = JSON.parse(await f.text()); const was = JSON.stringify(P), had = favs().length || Object.keys(P.info).length; if (j.app !== 'apt' || !adopt(j.data)) throw 0; undoFile = had ? was : ''; undoAreas = null; S.top = null; save(); setBig(); setSort(); view('fav'); say(`복원했어요. 저장한 단지 ${favs().length}곳`, !!had); }
  catch { say('이 앱에서 만든 백업 파일이 아니에요'); }
  e.target.value = '';
});
document.addEventListener('keydown', (e) => { const g = e.target.closest('svg [data-act]'); if (g && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); ACT[g.dataset.act](g.dataset.v); } if (e.key === 'Escape' && S.over) ACT.close(); if (e.key === 'Enter' && e.target.id === 'key') ACT.key(); if (e.key === 'Enter' && (e.target.id === 'wn' || e.target.dataset.in === 'ir' || FR[e.target.dataset.in])) e.target.blur(); if (e.key === 'Enter' && e.target.type === 'search') e.target.blur(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) return; retryTr(); if (S.view === 'price') drawScreen(); });
addEventListener('online', retryTr);
/* 뒤로 가기: 겹친 화면부터 닫고, 그다음 홈으로 */
/* 받은 링크(#a=구.단지)로 열었으면 그 단지를 연다. 주소는 바로 지워 두어 새로 고치거나 뒤로 갈 때 다시 열리지 않는다 */
const LINK = /^#a=([a-z]\d+)\.([\w%-]+)$/;
let linked = (LINK.exec(location.hash) || []).slice(1);
const cleanUrl = () => (location.hash ? location.pathname + location.search : undefined);
async function openLink() {
  const [g, d] = linked; linked = []; if (!g) return;
  const i = guOf(g), me = openLink.n = (openLink.n || 0) + 1, at = S.over + S.view + S.det, moved = () => openLink.n !== me || S.over + S.view + S.det !== at; let id = '';   // 받는 사이 다른 링크를 누르거나 다른 화면으로 갔으면 그대로 둔다
  try { id = decodeURIComponent(d); } catch { /* 깨진 주소 */ }
  try { if (i >= 0) await loadGu(i); } catch { if (!moved()) say('단지 자료를 못 받았어요. 링크를 다시 눌러 주세요'); return; }
  if (moved()) return;
  if (i < 0 || !AP.has(id)) say('링크의 단지를 찾지 못했어요. 이름으로 찾아보세요'); else { openDet(id); loadTr(i); }
}
history.replaceState({ b: 1 }, '', cleanUrl()); history.pushState({ b: 2 }, '');
addEventListener('popstate', () => { const k = LINK.exec(location.hash); if (k) { linked = k.slice(1); history.replaceState({ b: 2 }, '', cleanUrl()); if (IX) openLink(); return; } if (S.over) { history.pushState({ b: 2 }, ''); return S.over === 'detail' && S.hop.length ? hopBack() : closeOver(); } else if (S.pick) { history.pushState({ b: 2 }, ''); return endPick(false); } else if (S.view === 'home') return history.back(); history.pushState({ b: 2 }, ''); if (S.pin) condBack(); else if (folded()) ACT.wide(); else if (S.view === 'ask') askBack(); else view(S.view === 'price' ? 'rank' : S.view === 'cmp' ? 'fav' : S.view === 'map' && S.from ? S.from : 'home'); });

/* ---------- 새 버전 ----------
   폰에서는 앱을 다시 열어도 뒤에 남아 있던 옛 화면이 그대로 나올 때가 많다. 돌아올 때마다 서버의 app.js 가 바뀌었는지 보고,
   아무것도 누르거나 적지 않았으면 보던 자리를 지키며 새로 열고, 그렇지 않으면 단추로 알린다. APPV 는 sw.js 가 app.js 앞에 붙여 준 지금 버전 */
const UP = { v: self.APPV || '', at: 0, back: Date.now(), born: Date.now(), busy: false, touch: false }, SS = { get: (k) => { try { return sessionStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { v === null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, v); return true; } catch { return false; } } };
const calm = () => !UP.touch && Date.now() - UP.back < 15000 && ['home', 'rank', 'fav', 'cmp', 'news', 'tools', 'map'].includes(S.view) && (!S.over || S.over === 'detail') && !S.pick && !S.pin && !typing('#app') && !($('#key') || {}).value && !(S.view === 'tools' && [...document.querySelectorAll('#screen input[data-in]')].some((x) => x.value));   // 계산기에 적은 값은 저장되지 않는다
function renew() {
  const y = (q) => { const b = document.querySelector(q + ' .body'); return b ? b.scrollTop : 0; }, d = S.over === 'detail' && AP.get(S.det);
  SS.set('apt.back', JSON.stringify({ v: S.view, wide: S.wide, y: y('#screen'), more: S.more, nn: S.nn, nf: S.nf, ct: S.ct, cs: S.cs, rng: S.rng, scope: S.scope, d: d ? { id: d.id, gu: d.gu, tab: S.tab, ty: S.ty, dn: S.dn, y: y('#over') } : 0 }));
  save(); location.reload();
}
async function newVer() {
  if (UP.busy || document.hidden || Date.now() - UP.at < 20000) return; UP.busy = true; UP.at = Date.now();
  const get = (u, o) => fetch(u, { ...o, signal: AbortSignal.timeout(15000) }).then((r) => { if (!r.ok) throw 0; return r; });
  try {
    const t = ((await get('app.js', { method: 'HEAD', cache: 'no-store' })).headers.get('etag') || '').replace(/^W\/|"/g, ''); if (!t) return;
    if (!UP.v) UP.v = t;
    const [last, when] = (SS.get('apt.up') || '|0').split('|'), fresh = t !== UP.v && !(last === t && Date.now() - when < 6e5);   // 새로 열어도 옛 파일이 오면 10분 동안은 되풀이하지 않는다
    if (!fresh && !(t === UP.v && Date.now() - UP.born > 432e5 && calm())) return;                                              // 12시간 넘게 켜 둔 화면은 실거래가도 옛것이라 새로 연다
    const [js] = await Promise.all(['app.js', 'app.css', location.pathname + location.search].map((u) => get(u, { cache: 'no-cache' }).then((r) => r.text())));
    const got = /^'use strict';self\.APPV="([^"]*)"/.exec(js); if (got && got[1] !== t) { UP.at = 0; return; }                              // 연결이 느려 보관본이 왔다. 다음에 다시 본다
    if (calm()) { if (SS.set('apt.up', t + '|' + Date.now())) renew(); } else if (fresh) { UP.t = t; $('#upd').hidden = false; }
  } catch { /* 연결이 없으면 다음에 돌아올 때 다시 본다 */ } finally { UP.busy = false; }
}
/* 새로 열기 전에 보던 화면으로 돌아간다 */
async function comeBack() {
  const o = JSON.parse(SS.get('apt.back') || 'null'); SS.set('apt.back', null); if (!obj(o)) return;
  for (const k of ['ct', 'cs', 'rng', 'scope', 'wide']) if (o[k] !== undefined) S[k] = o[k];
  /* 목록이 다 그려져야 그 자리까지 내려갈 수 있어서, 닿을 때까지 10초 동안 다시 해 본다 */
  const put = async (q, y) => { for (let i = 0; y && i < 67 && !UP.touch; i++) { const b = document.querySelector(q + ' .body'); if (b) { b.scrollTop = y; if (Math.abs(b.scrollTop - y) < 2) return; } await new Promise((ok) => setTimeout(ok, 150)); } }, v = ['rank', 'fav', 'cmp', 'news', 'tools', 'map', 'cond'].includes(o.v) ? o.v : 'home';
  if (v === 'cmp') { await loadFavs(); while (S.favBusy) await new Promise((ok) => setTimeout(ok, 100)); }
  if (UP.touch) return;                                                       // 그사이 다른 것을 눌렀으면 그대로 둔다
  if (v !== 'home') { view(v); S.more = o.more || 30; S.nn = o.nn || 30; S.nf = !!o.nf; if (v !== 'map') drawScreen(); } put('#screen', o.y);
  if (obj(o.d)) {
    await loadGu(o.d.gu); if (UP.touch || !AP.has(o.d.id)) return;
    openDet(o.d.id, o.d.tab); S.ty = o.d.ty; S.dn = o.d.dn; const c = AP.get(o.d.id); await Promise.all([loadTr(c.gu), loadDeals(c.gu)]).catch(() => {});
    if (!UP.touch && S.over === 'detail') { drawOver(); put('#over', o.d.y); }
  }
}
for (const t of ['pointerdown', 'keydown']) addEventListener(t, () => { UP.touch = true; }, { capture: true, passive: true });
const cameBack = () => { if (document.hidden) return; UP.back = Date.now(); UP.touch = false; newVer(); };
document.addEventListener('visibilitychange', cameBack); addEventListener('pageshow', (e) => { if (e.persisted) cameBack(); });
setTimeout(newVer, 6000); setInterval(newVer, 6e5);

/* 어디서든 처음 그릴 때는 저장된 화면부터 보여 주고, 자료는 뒤이어 받는다 */
async function boot() {
  drawNav(); if (S.view === 'map') kakaoStart(); else drawScreen();
  try { IX = await getJSON('data/index.json'); } catch { S.err = '단지 자료를 못 받았어요'; drawScreen(); drawOver(); drawMap(); return; }
  S.err = '';
  if (P.last && P.last.area) { const a = findArea(P.last.area); if (a) { S.area = a; loadGu(+a.split(':')[0]).then(() => { if (K.map) idle(); else draw(); }, () => { S.err = '단지 자료를 못 받았어요'; draw(); }); } }
  if (S.view === 'map') view('map');
  else { if (!typing('#screen')) drawScreen(); if (S.over) drawOver(); if (S.view === 'fav') loadFavs(); fill(); if (S.view === 'home') loadFavs(); }   // 적고 있던 칸은 건드리지 않는다
  if (read(KK)) kakaoStart();
  if (linked.length) { SS.set('apt.back', null); openLink(); } else comeBack().catch(() => {});
}
boot();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
