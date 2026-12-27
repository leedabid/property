/* 시험용 가짜 카카오 지도. 실제 SDK 를 받지 않고 앱이 쓰는 기능만 흉내 낸다. 실제 카카오맵에서의 모습은 폰에서 확인해야 한다 */
(() => {
  const LatLng = class { constructor(a, b) { this.a = a; this.b = b; } getLat() { return this.a; } getLng() { return this.b; } };
  const LatLngBounds = class { constructor(s, n) { this.s = s; this.n = n; } getSouthWest() { return this.s; } getNorthEast() { return this.n; } };
  const mpp = (z) => 2 ** (z - 3), KX = 88000, KY = 111000;            // 3단계에서 1px 이 1m
  const fire = (o, n, e) => (o.ev && o.ev[n] || []).forEach((f) => f(e));
  const Map = class {
    constructor(el, o) { this.el = el; this.c = o.center; this.z = o.level; this.w = el.clientWidth; this.h = el.clientHeight; this.ov = new Set(); this.types = []; window.__map = this; }
    later() { this.lay(); clearTimeout(this.t); this.t = setTimeout(() => fire(this, 'idle'), 30); }
    lay() { for (const o of this.ov) o.lay(); }
    setMaxLevel(v) { this.max = v; } getLevel() { return this.z; } getCenter() { return this.c; }
    setLevel(z) { this.z = Math.max(1, Math.min(this.max || 14, z)); this.later(); } setCenter(c) { this.c = c; this.later(); }
    relayout() { this.w = this.el.clientWidth; this.h = this.el.clientHeight; this.lay(); }
    pt(p) { const k = mpp(this.z); return { x: this.w / 2 + (p.b - this.c.b) * KX / k, y: this.h / 2 - (p.a - this.c.a) * KY / k }; }
    getProjection() { return { containerPointFromCoords: (p) => this.pt(p) }; }
    getBounds() { const k = mpp(this.z), x = this.w / 2 * k / KX, y = this.h / 2 * k / KY; return new LatLngBounds(new LatLng(this.c.a - y, this.c.b - x), new LatLng(this.c.a + y, this.c.b + x)); }
    setBounds(b, t = 0, r = 0, d = 0, l = 0) { const s = b.s, n = b.n; this.c = new LatLng((s.a + n.a) / 2, (s.b + n.b) / 2); let z = 1; while (z < 14 && ((n.b - s.b) * KX / mpp(z) > this.w - l - r || (n.a - s.a) * KY / mpp(z) > this.h - t - d)) z++; this.setLevel(z); }
    setMapTypeId(v) { this.type = v; } addOverlayMapTypeId(v) { this.types.push(v); } removeOverlayMapTypeId(v) { this.types = this.types.filter((x) => x !== v); }
  };
  const CustomOverlay = class {
    constructor(o) { this.o = o; this.el = document.createElement('div'); this.el.style.cssText = 'position:absolute'; this.el.append(o.content); this.setZIndex(o.zIndex); }
    setZIndex(z) { this.el.style.zIndex = z; } lay() { const p = this.m.pt(this.o.position); this.el.style.left = p.x + 'px'; this.el.style.top = p.y + 'px'; }
    setMap(m) { if (this.m) { this.m.ov.delete(this); this.el.remove(); } this.m = m; if (m) { m.ov.add(this); m.el.append(this.el); this.lay(); } }
  };
  const Polygon = class { constructor(o) { this.o = o; } setMap(m) { this.m = m; } setOptions(o) { Object.assign(this.o, o); } };
  /* 개수는 자리마다 늘 같은 값이 나오게 한다. window.__fail 이면 실패를 돌려준다 */
  const count = (o, s) => Math.floor(Math.abs(Math.sin(o.location.a * 9e3 + o.location.b * 7e3 + s.length)) * 60 * o.radius / 800);
  const Places = class {
    ask(s, cb, o) { setTimeout(() => { window.__calls = (window.__calls || 0) + 1; if (window.__fail) return cb([], 'ERROR'); const n = Math.min(45, count(o, s)); cb([], n ? 'OK' : 'ZERO_RESULT', { totalCount: n }); }, 5); }
    categorySearch(s, cb, o) { this.ask(s, cb, o); }
    keywordSearch(s, cb, o) { if (o) return this.ask(s, cb, o); setTimeout(() => cb([{ place_name: s + ' 가짜 장소', address_name: '서울', y: '37.5', x: '127.03' }], 'OK'), 5); }
  };
  window.kakao = { maps: { load: (f) => setTimeout(f, 5), LatLng, LatLngBounds, Map, CustomOverlay, Polygon, MapTypeId: { HYBRID: 1, ROADMAP: 2, TERRAIN: 3 },
    event: { addListener: (o, n, f) => { o.ev = o.ev || {}; (o.ev[n] = o.ev[n] || []).push(f); } }, services: { Places, Status: { OK: 'OK', ZERO_RESULT: 'ZERO_RESULT', ERROR: 'ERROR' } } } };
})();
