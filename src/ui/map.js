// Карта: маленькая в углу и большая на весь экран. Земля берётся из той же раскраски, что и асфальт под ногами,
// дома — по настоящим плитам, поэтому обвалившийся подъезд на карте виден. Нажал на место — ты там.

import { MAP, ROADS, SOLIDS } from '../world/plan.js';

const $ = (id) => document.getElementById(id), MINI = 132; // метров в окошке миникарты

export class Chart {
  /** api: { env, D(), player(), go(x, z), close() } */
  constructor(api) {
    this.api = api; this.mini = $('mini'); this.root = $('atlas'); this.big = $('atlasMap'); this.g = this.mini.getContext('2d'); this.G = this.big.getContext('2d'); this.was = ''; this.ptr = new Map();
    const W = (this.hx = MAP.half[0] + 16) * 2, H = (this.hz = MAP.half[1] + 16) * 2; this.k = Math.min(4, 2048 / Math.max(W, H)); this.w = Math.round(W * this.k); this.h = Math.round(H * this.k); this.view = { x: 0, z: 0, s: 1 };
    $('atlasClose').onclick = () => api.close(); $('atlasIn').onclick = () => this.zoom(1.5); $('atlasOut').onclick = () => this.zoom(1 / 1.5); $('atlasMe').onclick = () => { const p = api.player().pos; Object.assign(this.view, { x: p.x, z: p.z }); this.draw(); };
    const c = this.big; c.addEventListener('pointerdown', (e) => { c.setPointerCapture(e.pointerId); this.ptr.set(e.pointerId, { x: e.clientX, y: e.clientY, ox: e.clientX, oy: e.clientY, t: e.timeStamp }); this.multi = this.ptr.size > 1; });
    c.addEventListener('pointermove', (e) => this.drag(e)); c.addEventListener('pointerup', (e) => this.up(e)); c.addEventListener('pointercancel', (e) => this.ptr.delete(e.pointerId));
    c.addEventListener('wheel', (e) => { e.preventDefault(); this.zoom(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX, e.clientY); }, { passive: false }); addEventListener('resize', () => { if (!this.root.hidden) this.draw(); });
  }

  /** Земля и дома. Рисуется один раз после постройки, следы боя ложатся поверх при каждом открытии. */
  paper() {
    const { env } = this.api, { k, w, h, hx, hz } = this, cv = document.createElement('canvas'); cv.width = w; cv.height = h; const g = cv.getContext('2d'), I = g.createImageData(w, h), P = I.data, S = env.splat, N = env.N, span = MAP.span;
    const base = [62, 76, 52], road = [118, 116, 110], walk = [150, 143, 126], soil = [96, 84, 62]; let o = 0;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++, o += 4) {
      const a = Math.floor((((i + 0.5) / k - hx) / span + 0.5) * N), b = Math.floor((((j + 0.5) / k - hz) / span + 0.5) * N), q = (b * N + a) * 4, out = a < 0 || b < 0 || a >= N || b >= N, r = out ? 0 : S[q] / 255, t = out ? 0 : S[q + 1] / 255, d = out ? 0 : (S[q + 2] / 255) * 0.5;
      for (let c = 0; c < 3; c++) { let v = base[c]; v += (soil[c] - v) * d; v += (walk[c] - v) * t; v += (road[c] - v) * r; P[o + c] = v; } P[o + 3] = 255;
    }
    g.putImageData(I, 0, 0); g.setTransform(k, 0, 0, k, w / 2, h / 2);
    g.strokeStyle = 'rgba(232,226,208,.55)'; g.lineWidth = 0.35; g.setLineDash([2.5, 3]); for (const r of ROADS) if (!r.dirt && r.w > 5) { g.beginPath(); r.line.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p))); g.stroke(); } g.setLineDash([]);
    g.fillStyle = 'rgba(38,62,34,.78)'; for (const t of env.copse.trees) { g.beginPath(); g.arc(t.x, t.z, 1.9 * (t.s || 1), 0, 7); g.fill(); }
    g.fillStyle = 'rgba(0,0,0,.35)'; for (const [x, z, a, b, r] of SOLIDS) this.box(g, x + 1.1, z + 1.1, a, b, r);
    for (const [x, z, a, b, r] of SOLIDS) { g.fillStyle = '#d8cfb8'; this.box(g, x, z, a, b, r); g.strokeStyle = '#4c463a'; g.lineWidth = 0.4; g.stroke(); }
    return cv;
  }
  box(g, x, z, a, b, r) { const c = Math.cos(r), s = Math.sin(r); g.beginPath(); [[-a, -b], [a, -b], [a, b], [-a, b]].forEach(([u, v], i) => { const X = x + u * c + v * s, Z = z - u * s + v * c; if (i) g.lineTo(X, Z); else g.moveTo(X, Z); }); g.closePath(); g.fill(); }

  /** Где дом уже обвалился и где земля выгорела. */
  scars(g) {
    const D = this.api.D(), { env } = this.api, n = env.mN, M = env.marks, st = Math.ceil(n / 512), m = Math.floor(n / st), cv = this.burnt ??= document.createElement('canvas'); cv.width = cv.height = m; const c = cv.getContext('2d'), I = c.createImageData(m, m);
    for (let j = 0, o = 0; j < m; j++) for (let i = 0; i < m; i++, o += 4) { const q = (j * st * n + i * st) * 2; I.data[o] = 24; I.data[o + 1] = 20; I.data[o + 2] = 16; I.data[o + 3] = Math.min(235, M[q] * 1.2); } c.putImageData(I, 0, 0); g.drawImage(cv, -MAP.span / 2, -MAP.span / 2, MAP.span, MAP.span);
    for (const b of D.buildings) {
      if (!b.scarred) continue; const at = new Map(); for (const el of b.elements) { if (el.kind !== 'slab' && el.kind !== 'roof') continue; const key = `${Math.round(el.pos[0])}:${Math.round(el.pos[2])}`; let q = at.get(key); if (!q) at.set(key, q = { el, all: 0, live: 0 }); q.all += el.w * el.h; for (const c of el.cells) if (!c.cluster && !c.dead) q.live += c.area ?? 0; }
      for (const { el, all, live } of at.values()) { const k = 1 - live / all; if (k < 0.04) continue; g.fillStyle = `rgba(${150 - 90 * k},${44 - 16 * k},${26 - 6 * k},${Math.min(0.92, 0.25 + k)})`; g.beginPath(); [[0, 0], [el.w, 0], [el.w, el.h], [0, el.h]].forEach(([u, v], i) => { const p = b.toWorld(el.toRest(u, v)); if (i) g.lineTo(p[0], p[2]); else g.moveTo(p[0], p[2]); }); g.closePath(); g.fill(); }
    }
  }

  me(g, x, y, yaw, r) { g.save(); g.translate(x, y); g.rotate(-yaw); g.beginPath(); g.moveTo(0, -r); g.lineTo(r * 0.72, r * 0.8); g.lineTo(0, r * 0.36); g.lineTo(-r * 0.72, r * 0.8); g.closePath(); g.fillStyle = '#e2572a'; g.strokeStyle = '#fff'; g.lineWidth = Math.max(1.5, r * 0.2); g.stroke(); g.fill(); g.restore(); }

  /** Миникарта: север вверху, стрелка показывает, куда смотришь. */
  tick(on) {
    if (this.mini.hidden === on) this.mini.hidden = !on; if (!on) return; const P = this.api.player(), key = `${P.pos.x.toFixed(1)} ${P.pos.z.toFixed(1)} ${P.yaw.toFixed(2)}`; if (key === this.was && this.base) return; this.was = key; this.base ??= this.paper();
    const c = this.mini, s = Math.round(c.clientWidth * Math.min(2, devicePixelRatio || 1)) || 200; if (c.width !== s) c.width = c.height = s; const g = this.g, q = MINI * this.k; g.fillStyle = '#3e4c34'; g.fillRect(0, 0, s, s); g.imageSmoothingQuality = 'medium';
    g.drawImage(this.base, (P.pos.x + this.hx) * this.k - q / 2, (P.pos.z + this.hz) * this.k - q / 2, q, q, 0, 0, s, s); this.me(g, s / 2, s / 2, P.yaw, s * 0.065);
  }
  /** Дома отстроены или карта поменялась — всё рисуем заново. */
  stale() { this.base = null; this.was = ''; }

  show(on) { this.root.hidden = !on; if (!on) { this.ptr.clear(); return; } const c = this.big, p = this.api.player().pos, fit = Math.min(c.clientWidth / (this.hx * 2), c.clientHeight / (this.hz * 2)); this.fit = fit; this.view = { x: p.x, z: p.z, s: Math.max(fit, Math.min(c.clientWidth, c.clientHeight) / 330) }; this.base ??= this.paper(); this.seen = document.createElement('canvas'); this.seen.width = this.w; this.seen.height = this.h; const g = this.seen.getContext('2d'); g.drawImage(this.base, 0, 0); g.setTransform(this.k, 0, 0, this.k, this.w / 2, this.h / 2); this.scars(g); this.draw(); }

  draw() {
    const c = this.big, d = Math.min(2, devicePixelRatio || 1), W = c.clientWidth, H = c.clientHeight, v = this.view; if (c.width !== Math.round(W * d) || c.height !== Math.round(H * d)) { c.width = Math.round(W * d); c.height = Math.round(H * d); }
    const lim = (x, half, size) => { const m = Math.max(0, half - size / v.s / 2); return Math.min(m, Math.max(-m, x)); }; v.x = lim(v.x, this.hx, W); v.z = lim(v.z, this.hz, H);
    const g = this.G; g.setTransform(d, 0, 0, d, 0, 0); g.fillStyle = '#1a1814'; g.fillRect(0, 0, W, H); g.imageSmoothingQuality = 'high'; g.drawImage(this.seen, W / 2 - (v.x + this.hx) * v.s, H / 2 - (v.z + this.hz) * v.s, this.hx * 2 * v.s, this.hz * 2 * v.s);
    const P = this.api.player(), p = P.pos; this.me(g, W / 2 + (p.x - v.x) * v.s, H / 2 + (p.z - v.z) * v.s, P.yaw, 13);
    const m = [200, 100, 50, 20, 10].find((q) => q * v.s < W * 0.25) || 10; g.fillStyle = '#f1ece0'; g.fillRect(16, H - 18, m * v.s, 3); g.font = '700 15px "PT Sans Narrow", sans-serif'; g.fillText(`${m} м`, 16, H - 24);
  }
  zoom(k, X, Y) { const c = this.big.getBoundingClientRect(), v = this.view, s = Math.min(14, Math.max(this.fit, v.s * k)); if (X != null) { const dx = X - c.left - c.width / 2, dy = Y - c.top - c.height / 2; v.x += dx / v.s - dx / s; v.z += dy / v.s - dy / s; } v.s = s; this.draw(); }
  drag(e) {
    const p = this.ptr.get(e.pointerId); if (!p) return; const L = [...this.ptr.values()], v = this.view;
    if (L.length > 1) { const q = L.find((o) => o !== p), a = Math.hypot(p.x - q.x, p.y - q.y), b = Math.hypot(e.clientX - q.x, e.clientY - q.y); p.x = e.clientX; p.y = e.clientY; if (a > 8 && b > 8) this.zoom(b / a, (p.x + q.x) / 2, (p.y + q.y) / 2); return; }
    v.x -= (e.clientX - p.x) / v.s; v.z -= (e.clientY - p.y) / v.s; p.x = e.clientX; p.y = e.clientY; this.draw();
  }
  up(e) {
    const p = this.ptr.get(e.pointerId); if (!p) return; this.ptr.delete(e.pointerId); if (this.multi) { this.multi = this.ptr.size > 0; return; } if (Math.hypot(e.clientX - p.ox, e.clientY - p.oy) > 9 || e.timeStamp - p.t > 600) return;
    const c = this.big.getBoundingClientRect(), v = this.view; this.api.go(v.x + (e.clientX - c.left - c.width / 2) / v.s, v.z + (e.clientY - c.top - c.height / 2) / v.s);
  }
}
