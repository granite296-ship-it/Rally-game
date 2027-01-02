// Чем дом отличается от кучи кубиков: что остаётся стоять после взрыва, должно на чём-то держаться.
// 1. Платформенный стык: конец плиты зажат между стенами верхнего и нижнего этажа, поэтому плита обламывается у грани стены, а зажатый конец остаётся.
// 2. Подрезанная кладка: над выбитым местом стена осыпается сводом или по диагонали, а не висит плитой в воздухе.
// 4. Рваный край: плита ломается не по шву с соседней, а зубцами, и каждый раз по-своему.
// 3. Тонкий столб: угол или простенок без перекрытий и поперечных стен волна валит.

import { clamp, noise2 } from '../core/math.js';
import { clipHalfPlane, pointInPoly, polyArea } from './poly.js';

const G = 0.3; // шаг сетки, которой щупаем стену, м
const up = (el) => Math.abs(el.n?.[1] ?? 0) > 0.7;
const boxDist = (lo, hi, p) => Math.hypot(...[0, 1, 2].map((i) => Math.max(lo[i] - p[i], 0, p[i] - hi[i])));

/** Края плиты, зажатые между стенами: [{ axis, at, half, over, under }]. */
function seats(el) {
  if (el.seats) return el.seats; const out = el.seats = []; if (!up(el)) return out;
  const edge = [[0, 0], [0, el.w], [1, 0], [1, el.h]].map(([axis, at]) => ({ axis, at, half: 0, over: [], under: [] }));
  for (const J of el.joints) {
    const W = J.a === el ? J.b : J.a; if (!W || W.kind !== 'wall' || W.soft || Math.abs(J.n[1]) < 0.7) continue;
    const a = el.toLocal(W.toRest(0.05, 0)), b = el.toLocal(W.toRest(W.w - 0.05, 0));
    for (const s of edge) if (Math.abs(a[s.axis] - s.at) < 0.28 && Math.abs(b[s.axis] - s.at) < 0.28) { (W.pos[1] > el.pos[1] ? s.over : s.under).push(W); s.half = Math.max(s.half, W.t / 2); }
  }
  for (const s of edge) if (s.over.length && s.under.length) out.push(s); return out;
}

/** Стоит ли на этом месте стена. */
const stands = (list, p, off) => list.some((W) => { const l = W.toLocal(p); if (l[0] < -0.05 || l[0] > W.w + 0.05) return false; const c = W.locate(clamp(l[0], 0.03, W.w - 0.03), clamp(l[1], 0.08, W.h - 0.08)); return c && !c.cluster && !off?.has(c); });

/** Плиту уносит: отрезать от её кусков то, что зажато в стыке. Вернёт куски, которые улетают. */
export function stub(D, b, cells) {
  let by = null; for (const c of cells) if (c.el.kind === 'slab' && !c.cluster && !c.dead && c.z1 - c.z0 > c.el.t * 0.9 && seats(c.el).length) { by ??= new Map(); const a = by.get(c.el); if (a) a.push(c); else by.set(c.el, [c]); }
  if (!by) return cells; const off = D.falling, lost = new Set(), extra = [];
  for (const [el, list] of by) {
    const cut = new Map(), keep = [];
    for (const c of list) {
      let rest = c.poly; const parts = [];
      for (const s of seats(el)) {
        const k = s.axis, sign = s.at ? -1 : 1; let near = 1e9, a = 1e9, z = -1e9; for (let i = 0; i < c.poly.length; i += 2) { const d = (c.poly[i + k] - s.at) * sign; if (d < 0.03) { a = Math.min(a, c.poly[i + 1 - k]); z = Math.max(z, c.poly[i + 1 - k]); } near = Math.min(near, d); }
        if (near > 0.03 || z - a < 0.08) continue; let ok = 0, n = 0; for (let t = a + Math.min(0.1, (z - a) / 2); t < z; t += 0.4) { const p = k ? el.toRest(t, s.at + sign * 0.02) : el.toRest(s.at + sign * 0.02, t); n++; if (stands(s.over, p, off) && stands(s.under, p, off)) ok++; } if (ok < n * 0.6) continue;
        const w = s.half + 0.01 + 0.10 * D.rng(), lean = (D.rng() - 0.5) * 0.12 / Math.max(0.5, z - a), nx = k ? lean : sign, ny = k ? sign : lean, d = s.at * sign + w + lean * (a + z) / 2; // обломана неровно: где ровно по стене, где торчит на ладонь
        const inside = clipHalfPlane(rest, nx, ny, d), outside = clipHalfPlane(rest, -nx, -ny, -d); if (!inside || !outside || Math.abs(polyArea(inside)) < 0.012 || Math.abs(polyArea(outside)) < 0.004) continue;
        parts.push(inside); rest = outside;
      }
      if (parts.length) { keep.push(parts.length); cut.set(c, [...parts, rest]); }
    }
    if (!cut.size) continue;
    const hit = [...cut.keys()], held = new Set(), go = new Set(); let prev = null, i = 0;
    const fresh = b.recut(el, hit, (c) => cut.get(c), (n, c) => { if (c !== prev) { prev = c; i = 0; } const last = i++ === cut.get(c).length - 1; (last ? go : held).add(n); n.crack = Math.max(c.crack, 0.8); });
    D.swapColliders(b, hit, fresh, null, go); for (const c of hit) lost.add(c); for (const c of go) extra.push(c);
    for (const J of el.joints) { const W = J.a === el ? J.b : J.a; if (!W || Math.abs(J.n[1]) < 0.7) continue; for (const w of J.pts) { const mine = J.a === el ? 'ca' : 'cb', o = J.a === el ? w.cb : w.ca; if (!o || o.cluster || o.dead) continue; const l = el.toLocal(w.p); for (const c of held) if (pointInPoly(c.poly, l[0], l[1], 0.02)) { w[mine] = c; w.ok = true; break; } } } // зажатый конец держит вес стены, что бы ни случилось со сваркой
    D.stain(el); b.dirty = true;
  }
  return lost.size ? cells.filter((c) => !lost.has(c)).concat(extra) : cells;
}

/** Осмотреть стены рядом со взрывом. blow — сила волны 0..1 (0 — только осыпание без опоры). */
export function ruin(D, b, P, r, blow, late, only = null) { // only — осматривать не всё
  if (b.razing) return; const p = b.toRest(P), list = [];
  if (late) { const F = []; for (const el of b.elements) if ((el.kind === 'wall' || el.kind === 'slab') && !el.soft && !el.spine && el.cells.size && (!only || only(el))) { const d = boxDist(el.lo, el.hi, p); if (d < r) F.push([d, el]); } F.sort((a, c) => a[0] - c[0]); D.enqueue(F.map(([d, el], i) => ({ at: D.time + 0.05 + 0.006 * i, run: () => fray(D, b, el, p, P, r) }))); }
  for (const el of b.elements) if (el.kind === 'wall' && !el.soft && !el.spine && !up(el) && el.cells.size && (!only || only(el)) && boxDist(el.lo, el.hi, p) < r) list.push([boxDist(el.lo, el.hi, p), el]);
  list.sort((a, c) => a[0] - c[0]); D.enqueue(list.map(([d, el], i) => ({ at: D.time + 0.004 * i, run: () => judge(D, b, el, p, P, r, blow) })));
}

/** Сетка: где стена ещё стоит. 1 — стоит, 2 — проём по проекту, 0 — выбито. */
function raster(el) {
  const nx = Math.max(1, Math.round(el.w / G)), ny = Math.max(1, Math.round(el.h / G)), gx = el.w / nx, gy = el.h / ny, a = new Uint8Array(nx * ny);
  for (const c of el.cells) { if (c.cluster) continue; const P = c.poly; let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (let i = 0; i < P.length; i += 2) { x0 = Math.min(x0, P[i]); x1 = Math.max(x1, P[i]); y0 = Math.min(y0, P[i + 1]); y1 = Math.max(y1, P[i + 1]); }
    for (let j = Math.max(0, Math.floor(y0 / gy - 0.5)); j < ny && (j + 0.5) * gy <= y1; j++) for (let i = Math.max(0, Math.floor(x0 / gx - 0.5)); i < nx && (i + 0.5) * gx <= x1; i++) if (!a[j * nx + i] && pointInPoly(P, (i + 0.5) * gx, (j + 0.5) * gy, 2e-3)) a[j * nx + i] = 1; }
  for (const h of el.holes) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const x = (i + 0.5) * gx, y = (j + 0.5) * gy; if (!a[j * nx + i] && x > h.x && x < h.x + h.w && y > h.y && y < h.y + h.h) a[j * nx + i] = 2; }
  return { a, nx, ny, gx, gy };
}

function judge(D, b, el, p, P, r, blow) {
  const g = raster(el), { a, nx, ny, gx, gy } = g, at = (i, j) => (i < 0 || j < 0 || i >= nx || j >= ny ? 0 : a[j * nx + i]); let n1 = 0; for (const v of a) if (v === 1) n1++; if (!n1) return;
  // на чём стоит нижний ряд: смотрим на стыки с плитой и стеной под ней; справа и слева — на поперечные стены, сверху — на перекрытие
  const base = new Int8Array(nx), cap = new Int8Array(nx), side = []; // 1 — держит, -1 — было и пропало
  const live = (c) => c && !c.cluster && !c.dead;
  for (const J of el.joints) { const o = J.a === el ? J.b : J.a; if (o?.soft) continue;
    for (const w of J.pts) { const l = el.toLocal(w.p), i = clamp(Math.floor(l[0] / gx), 0, nx - 1), mine = J.a === el ? w.ca : w.cb, his = J.a === el ? w.cb : w.ca, ok = live(mine) && (!o || live(his));
      if (Math.abs(J.n[1]) > 0.7) { const low = l[1] < el.h / 2, A = low ? base : cap; let good = ok; if (ok && !low && o && up(o)) { const q = o.toLocal(w.p), s = [el.n[0], el.n[1], el.n[2]], d = [s[0] * o.u[0] + s[1] * o.u[1] + s[2] * o.u[2], s[0] * o.v[0] + s[1] * o.v[1] + s[2] * o.v[2]]; good = [0.7, -0.7].some((k) => live(o.locate(q[0] + d[0] * k, q[1] + d[1] * k))); } // огрызок в стыке столб не держит, нужна плита
        if (good) A[i] = 1; else if (!A[i]) A[i] = -1; } else if (ok && o && !up(o)) { const q = o.toLocal(w.p), k = q[0] < o.w / 2 ? 0.9 : -0.9; side.push([i, clamp(Math.floor(l[1] / gy), 0, ny - 1), live(o.locate(clamp(q[0] + k, 0, o.w), clamp(q[1], 0.02, o.h - 0.02)))]); } } }
  const any = base.some((v) => v), reach = el.reinf ? 2 : 1, regions = [];
  if (any) { // подрезанное место: ряд за рядом вверх, нависать кладка может на кирпич за ряд, панель — вдвое дальше
    for (let i = 0; i < nx; i++) if (!base[i]) base[i] = base[i - 1] || base[i + 1] || 0;
    let sup = Array.from({ length: nx }, (_, i) => base[i] === 1 && at(i, 0) > 0); const fall = new Int16Array(nx).fill(0), dead = []; let m = 0;
    for (let j = 0; j < ny; j++) { if (j) { const was = sup; sup = was.map((_, i) => { const v = at(i, j); if (!v) return false; for (let k = -reach; k <= reach; k++) if (was[i + k] && at(i + k, j) ) return true; return false; }); for (const [i, y, good] of side) if (good && y === j) for (let k = -2; k <= 2; k++) if (at(i + k, j) === 1) sup[i + k] = true; }
      for (let i = 0; i < nx; i++) if (at(i, j) === 2 && sup[i] && !(at(i - 1, j) || i === 0) && !(at(i + 1, j) || i === nx - 1)) sup[i] = false;
      for (let i = 0; i < nx; i++) if (at(i, j) === 1 && !sup[i]) { dead.push(j * nx + i); fall[i] = j + 1; m++; } }
    if (m >= 3) { const S = new Set(dead); regions.push((x, y) => { const i = clamp(Math.floor(x / gx), 0, nx - 1), j = clamp(Math.floor(y / gy), 0, ny - 1); return S.has(j * nx + i); }); }
  }
  let tip = 0;
  if (blow > 0) { // тонкие столбы: в каждом ряду ищем узкие куски, которых не держат ни плита, ни поперечная стена
    const need = el.reinf ? 1.0 : 1.55, thin = new Uint8Array(nx * ny); let m = 0;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { if (at(i, j) !== 1) continue; let e = i; while (e + 1 < nx && at(e + 1, j) === 1) e++;
      const held = (e - i + 1) * gx >= need || side.some(([q, y, good]) => good && Math.abs(y - j) < 2 && q >= i - 1 && q <= e + 1) || (j >= ny - 2 && cap.slice(i, e + 1).some((v) => v === 1)) || (j < 1 && base.slice(i, e + 1).some((v) => v === 1)) || at(i - 1, j) === 2 && at(e + 1, j) === 2; if (!held) for (let q = i; q <= e; q++) { thin[j * nx + q] = 1; m++; } i = e; }
    if (m * gy * gx > 0.35) { // столб целиком: снизу вверх по связным рядам
      const seen = new Uint8Array(nx * ny), S = new Set();
      for (let o = 0; o < nx * ny; o++) { if (!thin[o] || seen[o]) continue; const q = [o], all = []; seen[o] = 1; let lo = 1e9, hi = -1; while (q.length) { const c = q.pop(), i = c % nx, j = (c - i) / nx; all.push(c); lo = Math.min(lo, j); hi = Math.max(hi, j); for (const [x, y] of [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]]) { const z = y * nx + x; if (x >= 0 && x < nx && y >= 0 && y < ny && thin[z] && !seen[z]) { seen[z] = 1; q.push(z); } } }
        const tall = (hi - lo + 1) * gy; if (tall < 1.1) continue; let roof = false; for (const c of all) { const i = c % nx, j = (c - i) / nx; if (j === hi && (hi < ny - 1 ? at(i, hi + 1) === 1 : cap[i] === 1)) roof = true; }
        const w = b.toWorld(el.toRest(((all[0] % nx) + 0.5) * gx, ((lo + hi) / 2) * gy)), d = Math.hypot(w[0] - P[0], w[1] - P[1], w[2] - P[2]); if (roof ? d > r * 0.45 * blow : d > r * (0.5 + 0.5 * blow)) continue;
        const foot = lo + Math.round(0.6 + 2.2 * D.rng()); for (const c of all) if ((c - (c % nx)) / nx >= foot) S.add(c); tip = Math.max(tip, 1.2 + 2.4 * blow * (1 - d / (r * 1.2))); }
      if (S.size > 2) regions.push((x, y) => S.has(clamp(Math.floor(y / gy), 0, ny - 1) * nx + clamp(Math.floor(x / gx), 0, nx - 1)));
    }
  }
  if (!regions.length) return; drop(D, b, el, (x, y) => regions.some((f) => f(x, y)), g, p, P, tip);
}

/** Соседняя панель отвалилась ровно по шву — обломать открывшийся край зубцами. */
function fray(D, b, el, p, P, r) {
  const sides = [[], [], [], []]; let n = 0; // слева, справа, снизу, сверху
  for (const J of el.joints) { const o = J.a === el ? J.b : J.a; if (!o || o.soft) continue;
    for (const w of J.pts) { if (w.bare) continue; const mine = J.a === el ? w.ca : w.cb, his = J.a === el ? w.cb : w.ca; if (!mine || mine.cluster || mine.dead || (his && !his.cluster && !his.dead)) continue; const l = el.toLocal(w.p), k = l[0] < 0.14 ? 0 : l[0] > el.w - 0.14 ? 1 : l[1] < 0.14 ? 2 : l[1] > el.h - 0.14 ? 3 : -1; w.bare = true; if (k < 0 || (k === 2 && !up(el))) continue; sides[k].push(l[k < 2 ? 1 : 0]); n++; } }
  if (n < 3) return; const A0 = up(el) ? 1.45 : el.reinf ? 0.55 : 0.8, far = boxDist(el.lo, el.hi, p), A = Math.min(A0, Math.min(el.w, el.h) * 0.4) * clamp(1.25 - far / r, 0.4, 1), s = el.id * 7.3 + D.rng() * 90, W = el.w, H = el.h;
  const deep = (k, t) => { const q = 0.5 + 0.9 * noise2(t * 0.75 + s, k * 9, 3) + 0.55 * noise2(t * 2.3 + s, k * 9 + 4, 3); return A * clamp(q, -0.2, 1.3); };
  const near = (L, t) => { for (const v of L) if (Math.abs(v - t) < 0.34) return true; return false; };
  const inside = (x, y) => (sides[0].length > 1 && x < deep(0, y) && near(sides[0], y)) || (sides[1].length > 1 && W - x < deep(1, y) && near(sides[1], y)) || (sides[2].length > 1 && y < deep(2, x) && near(sides[2], x)) || (sides[3].length > 1 && H - y < deep(3, x) && near(sides[3], x));
  drop(D, b, el, inside, null, p, P, 0, 0.3);
}

/** Отпустить часть стены, где inside(x, y): крупные куски на границе рвём по неровной линии, связи с остальным домом рубим. */
function drop(D, b, el, inside, g, p, P, tip, fine = 0.42) {
  const live = () => [...el.cells].filter((c) => !c.cluster), share = (c) => { const P = c.poly, n = P.length; let k = inside(c.cx, c.cy) ? 2 : 0, m = 2; for (let i = 0; i < n; i += 2) { m++; if (inside(c.cx + (P[i] - c.cx) * 0.7, c.cy + (P[i + 1] - c.cy) * 0.7)) k++; } return k / m; };
  const torn = live().filter((c) => { if (c.area < 0.2) return false; const s = share(c); return s > 0.08 && s < 0.92 || (c.area > 1.5 && (s >= 0.08 || !g)); });
  if (torn.length) { const line = (x, y) => { let q = inside(x, y) ? -1 : 1, d = 1.2; for (const [u, v] of [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]]) for (let k = 0.15; k < d; k += 0.15) if ((inside(x + u * k, y + v * k) ? -1 : 1) !== q) { d = k; break; } return q * d + 0.12 * noise2(x * 2.1 + el.id, y * 2.1, 7); };
    const c = torn[0], res = b.fracture(el, torn, c.cx, c.cy, { hole: 0, reach: 40, fine: el.bond ? 0.32 : fine, coarse: el.bond ? 1.0 : 1.5, vary: 0.35, tear: line }); if (res.fresh.length) D.swapColliders(b, res.hit, res.fresh, null); }
  const go = new Set(live().filter((c) => share(c) > 0.55)); if (!go.size) return; let cut = false;
  for (const c of go) for (const w of c.nb) { const o = w.a === c ? w.b : w.a; if (!go.has(o) && !w.broken) { w.broken = true; cut = true; } else if (D.rng() < 0.25) { w.broken = true; cut = true; } } // и сам кусок трескается на части
  for (const J of el.joints) for (const w of J.pts) if (w.ok && (go.has(w.ca) || go.has(w.cb))) { w.ok = false; cut = true; }
  if (!cut) return; if (tip) { const q = el.toLocal(p), s = q[2] > 0 ? -1 : 1, n = b.toWorld([el.pos[0] + el.n[0] * s, el.pos[1], el.pos[2] + el.n[2] * s]), o = b.toWorld(el.pos); for (const c of go) { const w = b.toWorld(c.pos), d = Math.max(1, Math.hypot(w[0] - P[0], w[2] - P[2])), k = tip * (0.5 + 0.5 * clamp(c.cy / el.h, 0, 1)); c.tip = [((w[0] - P[0]) / d * 0.6 + (n[0] - o[0]) * 0.4) * k, 0, ((w[2] - P[2]) / d * 0.6 + (n[2] - o[2]) * 0.4) * k]; } }
  D.stain(el); D.fixDecor([el]); b.dirty = true; D.due(b, 0.1);
}
