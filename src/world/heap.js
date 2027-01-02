// Завал. Бетон и кирпич, раскрошенные взрывом, никуда не исчезают: их объём ссыпается вниз и копится насыпью.
// Насыпь — это толщина поверх живой земли (terrain.js), поэтому гора под домом стоит столько же, сколько ровный газон:
// одна поверхность вместо тысяч тел. Склон ползёт, пока не ляжет под углом осыпи, внутрь дома сыплется только через проломы.

import { clamp, noise2, hash } from '../core/math.js';

const WALL = 1e3, EPS = 0.006, REPOSE = 0.66, TALL = 5, LAYS = 8, WIDE = Math.SQRT2; // REPOSE — крутизна, на которой держится битый бетон
const NEAR = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, WIDE], [-1, 1, WIDE], [1, -1, WIDE], [-1, -1, WIDE]];

export class Heap {
  /** land — земля; D — разрушения: спрашиваем, что стоит на пути. */
  constructor(land, { world, R, D }) {
    Object.assign(this, { land, world, D }); const G = land.grid; Object.assign(this, G); this.ray = new R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
    this.tiles = new Map(); this.hot = new Set(); this.gates = new Map(); this.wet = new Map(); this.air = []; this.bank = new Map(); this.least = 0; this.shelf = new Map(); this.over = new Map(); this.time = 0; this.total = 0; this.onGrow = null; land.heap = this;
  }

  tile(o, make) { const i = o % this.W, j = (o - i) / this.W, C = this.CELLS, k = Math.floor(j / C) * 4096 + Math.floor(i / C); let t = this.tiles.get(k); if (!t && make) { t = { a: new Float32Array(C * C), b: new Float32Array(C * C).fill(NaN), m: new Float32Array(C * C) }; this.tiles.set(k, t); } this.at = (j % C) * C + (i % C); return t; }
  /** Толщина завала в узле. */
  amount(o) { const t = this.tile(o); return t ? t.a[this.at] : 0; }
  /** Доля кирпича. */
  /** Отметка для рисования: в толще стены берём ту сторону, где ниже, чтобы завал не торчал наружу. */
  face(o) {
    const t = this.tile(o), at = this.at, a = t ? t.a[at] : 0, { hard, h } = this.land; let y = a > EPS ? t.a[at] + (hard[o] ? this.base(o, t) : h[o]) : h[o];
    if (a > EPS) { // через стену куча не просвечивает: с той стороны ниже — значит, и здесь прижимаем к полу
      if (hard[o]) for (let q = 0; q < 8; q++) { const n = o + NEAR[q][0] + NEAR[q][1] * this.W, u = this.tile(n), b = u ? u.a[this.at] : 0; if (b <= EPS && u && u.b[this.at] === WALL) continue; const Y = this.top(n); if (Y < y - 0.25 && !this.gate(o, n, Y + 0.15, 1)) y = Y; }
      return y + this.lump(this.X0 + (o % this.W) * this.STEP, this.Z0 + Math.floor(o / this.W) * this.STEP, a);
    }
    if (!t || t.b[at] !== WALL) return y; let lo = 1e9; for (let q = 0; q < 4; q++) { const n = o + NEAR[q][0] + NEAR[q][1] * this.W; if (hard[n] && this.base(n) === WALL) continue; const Y = this.top(n); if (Y < lo) lo = Y; } return lo < 1e8 ? Math.max(h[o], lo) : h[o];
  }
  brick(o) { const t = this.tile(o); return t && t.a[this.at] > EPS ? clamp(t.m[this.at] / t.a[this.at], 0, 1) : 0; }
  /** Отметка верха: земля или завал на ней. */
  top(o) { const t = this.tile(o), a = t ? t.a[this.at] : 0; return a > EPS ? this.base(o, t) + a : this.land.h[o]; }
  /** На чём лежит завал: во дворе на земле, в доме на полу первого этажа. */
  base(o, t = this.tile(o, true)) {
    if (!this.land.hard[o]) return this.land.h[o]; const at = this.at; if (t.b[at] === t.b[at]) return t.b[at];
    const i = o % this.W, j = (o - i) / this.W, r = this.ray, by = this.D.byCollider; r.origin.x = this.X0 + i * this.STEP; r.origin.y = 2.3; r.origin.z = this.Z0 + j * this.STEP; r.dir.x = r.dir.z = 0; r.dir.y = -1;
    const h = this.world.castRay(r, 3.5, true, undefined, undefined, undefined, undefined, (c) => { const q = by.get(c.handle); return q ? !!(q.el && !q.cluster) : !this.D.pebbles?.has(c.handle); }); return t.b[at] = !h ? 0 : h.timeOfImpact < 1e-3 ? WALL : clamp(2.3 - h.timeOfImpact, -1, 1.6); // узел внутри стены: туда ничего не насыпать
  }

  /**
   * Дом сложился: весь его бой ложится сразу одной горой — по следу дома, со склонами наружу. o: b — дом, x0..x1 — какая часть рухнула,
   * vol — сколько кубометров, brick — доля кирпича, wait и dur — когда и как долго растёт, cap — выше не поднимается.
   */
  mound(o) { const { b, x0, x1, wait = 0 } = o, S = b.size; this.rise.push({ dur: 3, cap: 8.5, ...o, t: this.time + wait, a: Math.max(0, x0), e: Math.min(S.len, x1), done: 0, hi: 0, plan: null, list: null }); }

  /** Форма горы. Считаем, когда она начинает расти: к этому времени известно, рухнули ли секции по бокам. Большая, поэтому по частям. */
  *shape(g) {
    const { W, H, STEP, X0, Z0 } = this, { hard } = this.land, { b, a, e, vol, cap } = g, S = b.size, D0 = S.depth, seed = b.pos[0] * 0.31 + b.pos[2] * 0.17, far = 17, N = [];
    const side = (x) => { const w = b.toWorld([x, 0, 0]); for (const o of this.rise) { if (o === g) continue; const q = o.b.toRest(w); if (q[0] > o.a - 1 && q[0] < o.e + 1 && Math.abs(q[2]) < o.b.size.depth) return 99; } return 0; }; // соседняя секция тоже лежит: гора общая, склона между ними нет
    const ends = [[a, g.x0 < 0, -2.5], [e, g.x1 > S.len, 2.5]].map(([x, free, d]) => (free ? side(x + d) : -1)), C = [[a - far, -D0 - far], [e + far, -D0 - far], [a - far, D0 + far], [e + far, D0 + far]].map(([x, z]) => b.toWorld([x, 0, z])), lim = (k, f) => f(...C.map((c) => c[k]));
    for (let j = Math.max(2, Math.ceil((lim(2, Math.min) - Z0) / STEP)); j <= Math.min(H - 3, (lim(2, Math.max) - Z0) / STEP); j++) {
      for (let i = Math.max(2, Math.ceil((lim(0, Math.min) - X0) / STEP)); i <= Math.min(W - 3, (lim(0, Math.max) - X0) / STEP); i++) {
        const X = X0 + i * STEP, Z = Z0 + j * STEP, q = b.toRest([X, 0, Z]), dz = D0 - Math.abs(q[2]), l = q[0] - a, r = e - q[0], o = j * W + i; if ((l < 0 && ends[0]) || (r < 0 && ends[1]) || dz < -far || l < -far || r < -far) continue; // к устоявшейся части гора прислоняется, а не заезжает в неё
        const own = dz > -2.4 && q[0] > (ends[0] < 0 ? 0 : -1.5) && q[0] < S.len + (ends[1] < 0 ? 0 : 1.5); if (hard[o] && !own) continue; if (hard[o]) { const t = this.tile(o, true), at = this.at; (t.r ??= new Uint8Array(t.a.length))[at] = 1; if (!(t.b[at] < 1)) t.b[at] = 0; } // стены тут уже не стоят: насыпаем и на их место
        N.push([o, Math.min(dz, ends[0] ? 99 : l, ends[1] ? 99 : r), 0.55 + 0.75 * noise2(X * 0.16 + seed, Z * 0.16, 2), 0.7 + 0.5 * noise2(X * 0.13, Z * 0.13 + seed, 4) + 0.2 * noise2(X * 0.55 + seed, Z * 0.55, 5)]);
      }
      yield;
    }
    const high = (q, skirt, h) => Math.min(h, Math.max(0, q[1] + skirt * q[2]) * 0.58) * q[3], at = (skirt, h) => { let s = 0; for (const q of N) s += high(q, skirt, h); return s * STEP * STEP; };
    let skirt = 6; while (skirt < 13 && at(skirt, cap) < vol) { skirt += 1.4; yield; } let lo = 0.05, hi = cap; for (let i = 0; i < 9; i++) { const m = (lo + hi) / 2; if (at(skirt, m) < vol) lo = m; else hi = m; yield; } // бой большого дома не помещается на его месте и расползается по двору
    yield; const C0 = this.CELLS, sq = new Map(); for (const q of N) { const h = high(q, skirt, hi); if (h <= 0.02) continue; const i = q[0] % W, j = (q[0] - i) / W, k = Math.floor(j / C0) * 4096 + Math.floor(i / C0); let t = sq.get(k); if (!t) sq.set(k, t = { o: [], h: [] }); t.o.push(q[0]); t.h.push(h); }
    g.hi = hi; g.list = [...sq.values()].sort((a, c) => a.o[0] - c.o[0]); g.cells = g.list.flatMap((t) => t.o);
  }
  /** Растущие горы: за кадр — не больше, чем успеваем. */
  grow(ms) {
    const t0 = performance.now(), { hard } = this.land;
    for (let i = this.rise.length - 1; i >= 0; i--) {
      const g = this.rise[i], want = clamp((this.time - g.t) / g.dur, 0, 1); if (want <= 0 || g.risen) continue;
      if (!g.list) { g.plan ??= this.shape(g); while (!g.list) { if (g.plan.next().done && !g.list) g.list = []; if (performance.now() - t0 > ms) return; } }
      const n = g.list.length, total = n * LAYS, to = Math.ceil(want * total); this.land.touched = true; // слой за слоем, квадрат за квадратом
      while (g.done < to) {
        const q = g.list[g.done++ % n], t = this.tile(q.o[0], true), C = this.CELLS; for (let c = 0; c < q.o.length; c++) { const o = q.o[c], i = o % this.W, j = (o - i) / this.W, x = i % C, z = j % C, at = z * C + x; if (hard[o] && !(t.b[at] < 1)) t.b[at] = 0; const m = Math.min(q.h[c] / LAYS, Math.max(0, q.h[c] + 1.2 - t.a[at])); if (m <= 0) continue; t.a[at] += m; t.m[at] += m * g.brick; if (!c || !x || !z) this.mark(o); }
        if (performance.now() - t0 > ms) return;
      }
      if (g.done < total) continue; g.risen = true; this.gates.clear(); const all = g.cells; for (let k = 0; k < all.length; k += 3) this.hot.add(all[k]); this.onRisen?.(g);
    }
    if (this.rise.every((g) => g.risen)) this.rise.length = 0;
  }
  /** Дом над этим местом стоит или уже рухнул целиком. */
  razed(o) { const t = this.tile(o); return !!t?.r?.[this.at]; }
  rise = [];

  /** Здесь уже гора: бой скатывается туда, где ниже и куда не мешает стена. */
  aside(x, z) {
    const { W, H, STEP, X0, Z0 } = this, at = (x, z) => clamp(Math.round((z - Z0) / STEP), 1, H - 2) * W + clamp(Math.round((x - X0) / STEP), 1, W - 2), o = at(x, z), a = this.amount(o); if (a < 2) return null;
    const ray = this.ray, by = this.D.byCollider, T = this.top(o), wall = (c) => { const q = by.get(c.handle); return !!(q?.el && !q.cluster); }, turn = Math.random() * 6.28; let best = null, low = T - 0.9;
    for (let i = 0; i < 7; i++) { const w = turn + i * 2.4, d = 1.6 + i * 0.75, X = x + Math.cos(w) * d, Z = z + Math.sin(w) * d, n = at(X, Z); if (this.land.hard[n] && this.base(n) === WALL) continue; const Y = this.top(n); if (Y >= low) continue; ray.origin.x = x; ray.origin.y = Math.min(T, Y + 1.8); ray.origin.z = z; ray.dir.x = Math.cos(w); ray.dir.y = 0; ray.dir.z = Math.sin(w); if (this.world.castRay(ray, d + 1.3, true, undefined, undefined, undefined, undefined, wall)) continue; low = Y; best = [X, Z]; }
    return best;
  }

  /** Насыпать в точку vol кубометров с разбросом r. */
  pour(x, z, vol, brick = 0, r = 0.7) {
    for (let i = 0; i < 3; i++) { const q = this.aside(x, z); if (!q) break; [x, z] = q; r = Math.min(r, 0.45); }
    const { W, H, STEP, X0, Z0 } = this, n = Math.ceil((r * 1.8) / STEP), ci = Math.round((x - X0) / STEP), cj = Math.round((z - Z0) / STEP), L = []; let sum = 0;
    for (let j = Math.max(1, cj - n); j <= Math.min(H - 2, cj + n); j++) for (let i = Math.max(1, ci - n); i <= Math.min(W - 2, ci + n); i++) { const dx = (X0 + i * STEP - x) / r, dz = (Z0 + j * STEP - z) / r, w = Math.exp(-dx * dx - dz * dz); if (w < 0.03 || (this.land.hard[j * W + i] && this.base(j * W + i) === WALL)) continue; L.push([j * W + i, w]); sum += w; }
    if (!sum) return; const k = vol / (sum * STEP * STEP); this.total += vol; this.land.touched = true;
    for (const [o, w] of L) { const t = this.tile(o, true), at = this.at; if (this.land.hard[o]) this.base(o, t); const m = Math.min(w * k, Math.max(0, TALL - t.a[at])); t.a[at] += m; t.m[at] += m * brick; /* выше TALL не растёт: остальное ушло в пустоты под кучей */ this.mark(o); this.hot.add(o); }
  }
  mark(o) { const i = o % this.W, j = (o - i) / this.W, C = this.CELLS, a = Math.floor(i / C), b = Math.floor(j / C); for (const tx of i % C ? [a] : [a - 1, a]) for (const tz of j % C ? [b] : [b - 1, b]) if (tx >= 0 && tz >= 0 && tx < this.TX && tz < this.TZ) { const k = tz * this.TX + tx; if (!this.wet.has(k)) this.wet.set(k, 0); } }

  /** Пройдёт ли щебень из узла в узел: у дома могут мешать стены. */
  gate(o, n, y, foot = 0) {
    if (!this.land.hard[o] && !this.land.hard[n]) return true; const e = Math.abs(n - o), key = (Math.min(o, n) * 4 + (e === 1 ? 0 : e === this.W ? 1 : e === this.W + 1 ? 2 : 3)) * 2 + foot, g = this.gates.get(key); if (g !== undefined) return g;
    const { W, STEP, X0, Z0 } = this, i = o % W, j = (o - i) / W, a = n % W, b = (n - a) / W, r = this.ray, by = this.D.byCollider, l = Math.hypot(a - i, b - j); r.origin.x = X0 + i * STEP; r.origin.y = y + 0.1; r.origin.z = Z0 + j * STEP; r.dir.x = (a - i) / l; r.dir.y = 0; r.dir.z = (b - j) / l;
    const ok = !this.world.castRay(r, l * STEP, true, undefined, undefined, undefined, undefined, (c) => { const q = by.get(c.handle); return !!(q?.el && !q.cluster); }); this.gates.set(key, ok); return ok;
  }

  flow(o) {
    const t = this.tile(o), at = this.at, a = t ? t.a[at] : 0; if (a < EPS) return; const { W } = this, in0 = this.land.hard[o], T = this.base(o, t) + a, rep = REPOSE * (0.72 + 0.62 * hash(o % 977, (o / W) | 0, 5)) * this.STEP; let best = 0.02, to = -1; const hard = (n) => this.land.hard[n];
    for (let q = 0; q < 8; q++) { const [dx, dz, l] = NEAR[q], n = o + dx + dz * W; if (l > 1 && (in0 || this.land.hard[n])) continue; const u = this.tile(n), b = u ? u.a[this.at] : 0, Y = b > EPS || this.land.hard[n] ? this.base(n) + b : this.land.h[n], d = T - Y - rep * l; if (d > best && !(hard(n) && this.base(n) === WALL) && (this.gate(o, n, Math.max(T - Math.min(a, 0.5) * 0.5, Y)))) { best = d; to = n; } }
    if (to < 0 && a > 3.8) for (let q = 0; q < 4; q++) { const n = o + NEAR[q][0] + NEAR[q][1] * W, d = T - this.top(n) - rep; if (d > 1.5 && d > best && !(hard(n) && this.base(n) === WALL)) { best = d; to = n; } } // заперт со всех сторон, а бой уже под четыре метра: продавит любую перегородку
    if (to < 0) return; const i = to % W, j = (to - i) / W; if (i < 1 || j < 1 || i > W - 2 || j > this.H - 2) return;
    const m = Math.min(a, best * (a > 3 ? 0.7 : 0.45)), s = t.m[at] * (m / a), u = this.tile(to, true), v = this.at; t.a[at] -= m; t.m[at] -= s; u.a[v] += m; u.m[v] += s; this.mark(o); this.mark(to); this.hot.add(o); this.hot.add(to);
    for (const [dx, dz] of NEAR) { const n = o + dx + dz * W; if (!this.hot.has(n) && this.amount(n) > EPS) this.hot.add(n); }
  }

  /**
   * Сверху сыплется vol кубометров битого материала из точки p со скоростью v. Где упадёт, там и ляжет;
   * задержалось на перекрытии — ждёт там, пока перекрытие цело.
   */
  drop(p, v, vol, brick = 0, r = 0.8, slid = false) {
    if (vol < 0.002 || this.air.length > 900) return; const ray = this.ray, by = this.D.byCollider; let [x, y, z] = p; const fall = Math.sqrt(Math.max(0.05, y) / 4.9), go = Math.hypot(v[0], v[2]) * fall * 0.3;
    const solid = (c) => { const q = by.get(c.handle); return q ? !!(q.el && (!q.cluster || q.cluster.frozen)) : !this.D.pebbles?.has(c.handle); };
    if (go > 0.3) { const l = Math.hypot(v[0], v[2]), d = Math.min(go, 4.5); ray.origin.x = x; ray.origin.y = y; ray.origin.z = z; ray.dir.x = v[0] / l; ray.dir.y = 0; ray.dir.z = v[2] / l; const h = this.world.castRay(ray, d, true, undefined, undefined, undefined, undefined, solid), s = h ? Math.max(0, h.timeOfImpact - 0.25) : d; x += (v[0] / l) * s; z += (v[2] / l) * s; }
    ray.origin.x = x; ray.origin.y = y; ray.origin.z = z; ray.dir.x = ray.dir.z = 0; ray.dir.y = -1; const h = this.world.castRay(ray, 90, true, undefined, undefined, undefined, undefined, solid); if (!h) return;
    const Y = y - h.timeOfImpact, q = by.get(h.collider.handle), t = Math.sqrt(Math.max(0, y - Y) / 4.9); // выше полутора метров — это ещё чей-то этаж
    if (q?.el && Y > 1.7 && !slid && !q.cluster && this.slide(q.el.building, x, Y, z, vol, brick, r)) return;
    if (q?.el && Y > 1.7 && (!q.cluster || Y > 3.5)) { const s = this.shelf.get(h.collider.handle); if (s) { const k = vol / (s.vol + vol); s.x += (x - s.x) * k; s.z += (z - s.z) * k; s.vol += vol; s.brick += (brick - s.brick) * k; this.load(s, q); } else { const c = h.collider.translation(); this.shelf.set(h.collider.handle, { x, y: Y + 0.15, z, vol, brick, sup: { h: h.collider.handle, o: q, x: c.x, y: c.y, z: c.z } }); } this.onShelf?.({ x, y: Y, z, vol, brick, r }); return; }
    this.air.push({ t: this.time + t, x, z, vol, brick, r });
  }

  /** Лёг у пролома — съезжает наружу: если до фасада рукой подать и стены там больше нет, сыплется дальше вниз, под дом. */
  slide(b, x, y, z, vol, brick, r) {
    if (Math.random() < 0.15) return false; const S = b.size, p = b.toRest([x, y, z]), { ray } = this; let d = 4.4, a = 0, s = 0; for (const [q, i, k] of [[p[0], 0, -1], [S.len - p[0], 0, 1], [p[2] + S.depth, 2, -1], [S.depth - p[2], 2, 1]]) if (q >= -0.5 && q < d) { d = q; a = i; s = k; }
    if (!s) return false; d = Math.max(0, d); const w = [0, 0, 0], u = b.toWorld([0, 0, 0]); w[a] = s; const o = b.toWorld(w), ex = o[0] - u[0], ez = o[2] - u[2], go = d + 0.7;
    ray.origin.x = x; ray.origin.y = y + 0.55; ray.origin.z = z; ray.dir.x = ex; ray.dir.y = 0; ray.dir.z = ez; if (this.world.castRay(ray, go, true, undefined, undefined, undefined, undefined, (c) => { const q = this.D.byCollider.get(c.handle); return q ? !!q.el && !q.cluster : !this.D.pebbles?.has(c.handle); })) return false;
    const l = go + Math.random() * (0.6 + Math.sqrt(y) * 0.5), side = (Math.random() - 0.5) * 1.6, X = x + ex * l - ez * side, Z = z + ez * l + ex * side; this.onSlide?.(x + ex * go, y + 0.2, z + ez * go, brick); this.drop([X, y + 0.3, Z], [0, 0, 0], vol, brick, Math.min(1.4, r + 0.3), true); return true;
  }

  /** Перекрытие держит только то, на что рассчитано: больше четверти тонны боя на метр — и оно уходит вниз вместе с кучей. */
  load(s, q) {
    const el = q.el; if (q.cluster || el.kind !== 'slab' || s.broke) return; let sum = 0; for (const c of el.cells) { const v = c.collider && !c.cluster ? this.shelf.get(c.collider.handle) : null; if (v) sum += v.vol; }
    if (sum < 0.15 * el.w * el.h) return; if (this.time < (this.fallAt || 0) || this.D.crowded) { this.over.set(s, q); return; } this.fallAt = this.time + 0.2; // тесно — подождёт, пока уляжется предыдущее
    s.broke = true; this.fell = (this.fell || 0) + 1; this.onCollapse?.(el, s);
  }

  /** Рядом рвануло: стены могли упасть, всё лежащее вокруг проверяем заново. */
  stir(x, z, r) {
    this.gates.clear(); const { W, H, STEP, X0, Z0 } = this; for (let j = Math.max(1, Math.ceil((z - r - Z0) / STEP)); j <= Math.min(H - 2, (z + r - Z0) / STEP); j++) for (let i = Math.max(1, Math.ceil((x - r - X0) / STEP)); i <= Math.min(W - 2, (x + r - X0) / STEP); i++) { const o = j * W + i, t = this.tile(o); if (!t) continue; if (t.a[this.at] > EPS) this.hot.add(o); else if (t.b[this.at] === t.b[this.at]) { t.b[this.at] = NaN; this.mark(o); } }
  }
  /** Воронка в завале: вынимает из него чашу. */
  dig(x, z, r, depth) {
    const { W, H, STEP, X0, Z0 } = this; if (!this.tiles.size) return 0; let out = 0;
    for (let j = Math.max(1, Math.ceil((z - r - Z0) / STEP)); j <= Math.min(H - 2, (z + r - Z0) / STEP); j++) for (let i = Math.max(1, Math.ceil((x - r - X0) / STEP)); i <= Math.min(W - 2, (x + r - X0) / STEP); i++) {
      const o = j * W + i, t = this.tile(o), at = this.at, a = t ? t.a[at] : 0; if (a < EPS) continue; const d = ((X0 + i * STEP - x) ** 2 + (Z0 + j * STEP - z) ** 2) / (r * r); if (d >= 1) continue; const m = Math.min(a, depth * (1 - d)); t.m[at] *= 1 - m / a; t.a[at] -= m; out += m * STEP * STEP; this.mark(o); this.hot.add(o);
    }
    this.total -= out; return out;
  }

  /** Горсть боя от одного попадания холмом не ложится — лежат просто обломки. Насыпь растёт, когда рядом накопилось least кубометров. */
  save(q) {
    if (!this.least) { this.pour(q.x, q.z, q.vol, q.brick, q.r); return; } const B = this.bank, i = Math.floor(q.x / 3), j = Math.floor(q.z / 3), key = (a, b) => a * 4096 + b; let c = B.get(key(i, j)); if (!c) B.set(key(i, j), c = { vol: 0, list: [], open: false });
    c.vol += q.vol; if (c.open) { this.pour(q.x, q.z, q.vol, q.brick, q.r); return; } c.list.push(q); let sum = 0; const near = []; for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) { const u = B.get(key(a, b)); if (u) { sum += u.vol; near.push(u); } }
    if (sum < this.least) return; for (const u of near) if (!u.open) { u.open = true; for (const p of u.list) this.pour(p.x, p.z, p.vol, p.brick, p.r + 0.3); u.list.length = 0; }
  }

  /** Раз в кадр, не дольше ms миллисекунд. Возвращает true, если поверхность изменилась. */
  update(dt, ms = 1.2) {
    this.time += dt; const t0 = performance.now(); if (this.rise.length) this.grow(1.4);
    if (this.air.length) this.air = this.air.filter((q) => { if (q.t > this.time) return true; this.save(q); this.onPour?.(q); return false; });
    if (this.time > (this.shelfAt || 0)) { this.shelfAt = this.time + 0.4; for (const [k, s] of this.shelf) if (!this.D.holds(s.sup)) { this.shelf.delete(k); this.drop([s.x, s.y, s.z], [0, 0, 0], s.vol, s.brick, 1); } }
    if (this.over.size && this.time >= (this.fallAt || 0) && !this.D.crowded) { const [s, q] = this.over.entries().next().value; this.over.delete(s); if (!q.dead && this.shelf.get(s.sup.h) === s) this.load(s, q); }
    if (this.time > (this.gateAt || 0) && this.gates.size) { this.gateAt = this.time + 2.5; this.gates.clear(); }
    let n = 0; for (const o of this.hot) { this.hot.delete(o); this.flow(o); if ((++n & 15) === 0 && performance.now() - t0 > ms) break; }
    for (const [k, t] of this.wet) { if (t > this.time) continue; if (this.hot.size) this.wet.set(k, this.time + 0.16); else this.wet.delete(k); this.land.build(k, true); this.onGrow?.(k); return true; } // не больше квадрата за кадр
    return false;
  }

  /** Неровность поверхности: завал весь в буграх. */
  lump(x, z, a) { return Math.min(1, a * 2.2) * (0.13 * noise2(x * 1.3, z * 1.3, 9) + 0.10 * noise2(x * 3.1, z * 3.1, 11)); }
  clear() { this.rise.length = 0; this.tiles.clear(); this.hot.clear(); this.gates.clear(); this.wet.clear(); this.shelf.clear(); this.over.clear(); this.bank.clear(); this.air.length = this.total = 0; }
}
