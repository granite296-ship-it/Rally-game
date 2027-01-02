// Сборка меша из ячеек: лицевые грани, торцы, рваные изломы, арматура, декор.

import { exposedSpans, edgeOf } from './Structure.js';
import { noise2, hash, smoothstep, lerp, clamp } from '../core/math.js';
import { L } from '../world/layers.js';
import { BOND, rowAt, lineOf, snapX } from './bond.js';

/** Вершина занимает 32 байта: положение, нормаль (int8), uv, поверхность (цвет + слой), кромка (расстояние + вид). */
class Writer {
  constructor(cap = 60000) { this.alloc(cap); this.n = 0; }
  alloc(cap) {
    const old = this.cap ? this : null;
    const p = new Float32Array(cap * 3), n = new Int8Array(cap * 4), u = new Float32Array(cap * 2), s = new Uint8Array(cap * 4), e = new Uint16Array(cap * 2);
    if (old) { p.set(this.p); n.set(this.nr); u.set(this.u); s.set(this.s); e.set(this.e); }
    this.p = p; this.nr = n; this.u = u; this.s = s; this.e = e; this.cap = cap;
  }
  v(x, y, z, nx, ny, nz, u, v, layer, dist, kind, tint) {
    if (this.n >= this.cap) this.alloc(this.cap * 2);
    const i = this.n++, a = i * 3, b = i * 2, c = i * 4;
    this.p[a] = x; this.p[a + 1] = y; this.p[a + 2] = z;
    this.nr[c] = nx * 127; this.nr[c + 1] = ny * 127; this.nr[c + 2] = nz * 127;
    this.u[b] = u; this.u[b + 1] = v;
    this.s[c] = tint >> 16; this.s[c + 1] = (tint >> 8) & 255; this.s[c + 2] = tint & 255; this.s[c + 3] = layer;
    this.e[b] = dist >= 2 ? 65535 : dist * 32767; this.e[b + 1] = kind * 16383;
  }
  take() {
    const n = this.n; this.n = 0;
    return { count: n, position: this.p.slice(0, n * 3), normal: this.nr.slice(0, n * 4), uv: this.u.slice(0, n * 2), aSurf: this.s.slice(0, n * 4), aEdge: this.e.slice(0, n * 2) };
  }
}
const W = new Writer();
const KIND = { none: 0, web: 1.25, seam: 2, rim: 3, chip: 3.7 }; // (0..1] — трещина по краю ячейки; web — лицо битой кладки: вместо расстояния до края в вершине лежит, насколько стена растрескалась

// Поле искажений: делает линии излома рваными, но одинаковыми у соседних ячеек.
function warp(el, x, y, out) {
  const m = el._maskOff ? 0 : smoothstep(0.0, 0.2, el.distToOutline(x, y));
  const s = el.id * 7;
  out[0] = x + m * (noise2(x * 2.9, y * 2.9, s) * 0.075 + noise2(x * 8, y * 8, s + 4) * 0.026 + noise2(x * 21, y * 21, s + 1) * 0.013);
  out[1] = y + m * (noise2(x * 2.9 + 40, y * 2.9, s + 2) * 0.075 + noise2(x * 8 + 40, y * 8, s + 5) * 0.026 + noise2(x * 21 + 40, y * 21, s + 3) * 0.013);
  out[2] = m;
  return out;
}

const P = [0, 0, 0];
function put(el, org, x, y, z, nx, ny, nz, u, v, layer, dist, kind, tint) {
  const { o, u: U, v: Y, n: N } = el;
  W.v(
    o[0] + U[0] * x + Y[0] * y + N[0] * z - org[0], o[1] + U[1] * x + Y[1] * y + N[1] * z - org[1], o[2] + U[2] * x + Y[2] * y + N[2] * z - org[2],
    U[0] * nx + Y[0] * ny + N[0] * nz, U[1] * nx + Y[1] * ny + N[1] * nz, U[2] * nx + Y[2] * ny + N[2] * nz,
    u, v, layer, dist, kind, tint);
}

/** cells — ячейки одной детали; same(cell) — принадлежит ли сосед той же детали; origin — начало координат. */
export function buildCells(cells, same, origin) {
  const a = [0, 0, 0], b = [0, 0, 0];
  for (const c of cells) {
    const el = c.el, h = el.t / 2, ne = c.poly.length / 2, tint = el.tint, tint2 = el.tint2 ?? 0xffffff;
    const spans = exposedSpans(c, same), plain = COARSE && el.bond && c.z1 - c.z0 > el.t - 1e-3 && spans.every((s) => c.ext[s[2]]), fresh = !el.pristine && !plain; // plain — кусок со всех сторон в стене, зубчатого края у него нет
    if (fresh) for (const s of spans) if (!c.ext[s[2]]) { const [x0, y0, x1, y1] = edgeOf(c, s[2]), l = Math.hypot(x1 - x0, y1 - y0); if (l > 1e-4) utility(el, origin, lerp(x0, x1, s[0]), lerp(y0, y1, s[0]), lerp(x0, x1, s[1]), lerp(y0, y1, s[1]), (y1 - y0) / l, (x0 - x1) / l); }
    if (fresh && el.bond) { brickwork(el, c, same, origin); continue; }
    const open = new Map();
    for (const s of spans) { let q = open.get(s[2]); if (!q) open.set(s[2], q = []); q.push(s); }
    const cw = fresh ? warp(el, c.cx, c.cy, P) : [c.cx, c.cy, 1];
    const cx = cw[0], cy = cw[1];
    for (let i = 0; i < ne; i++) {
      const [x0, y0, x1, y1] = edgeOf(c, i);
      const ex = x1 - x0, ey = y1 - y0, len = Math.hypot(ex, ey);
      if (len < 1e-5) continue;
      const nx = ey / len, ny = -ex / len, ext = c.ext[i];
      // точки вдоль ребра: концы + границы открытых участков + шаг ~12 см на изломе
      const ts = [0, 1], op = open.get(i) || [];
      for (const s of op) { ts.push(s[0], s[1]); if (!ext) { const k = Math.ceil(((s[1] - s[0]) * len) / (COARSE ? 0.5 : 0.13)); for (let q = 1; q < k; q++) ts.push(lerp(s[0], s[1], q / k)); } }
      ts.sort((p, q) => p - q);
      let t0 = ts[0];
      if (fresh) warp(el, x0, y0, a); else { a[0] = x0; a[1] = y0; }
      for (let q = 1; q < ts.length; q++) {
        const t1 = ts[q];
        if (t1 - t0 < 1e-4) continue;
        const px = lerp(x0, x1, t1), py = lerp(y0, y1, t1);
        if (fresh) warp(el, px, py, b); else { b[0] = px; b[1] = py; }
        const tm = (t0 + t1) / 2, isOpen = op.some((s) => tm > s[0] && tm < s[1]);
        const kind = isOpen && !ext ? KIND.rim : ext ? (el.seam && isSeam(el, x0, y0, x1, y1) ? KIND.seam : KIND.none) : c.crack;
        // высота треугольника от центра — для рисования трещин в шейдере
        const ux = b[0] - a[0], uy = b[1] - a[1], ul = Math.hypot(ux, uy) || 1;
        const dist = Math.abs((cx - a[0]) * uy - (cy - a[1]) * ux) / ul;
        const uo = el.uo, vo = el.vo, e = isOpen ? 0 : LAP, ax = a[0] + nx * e, ay = a[1] + ny * e, bx = b[0] + nx * e, by = b[1] + ny * e;
        put(el, origin, cx, cy, h, 0, 0, 1, cx + uo, cy + vo, el.front, dist, kind, tint);
        put(el, origin, ax, ay, h, 0, 0, 1, a[0] + uo, a[1] + vo, el.front, 0, kind, tint);
        put(el, origin, bx, by, h, 0, 0, 1, b[0] + uo, b[1] + vo, el.front, 0, kind, tint);
        const kb = kind === KIND.seam ? KIND.none : kind;
        put(el, origin, cx, cy, -h, 0, 0, -1, -cx + uo, cy + vo, el.back, dist, kb, tint2);
        put(el, origin, bx, by, -h, 0, 0, -1, -b[0] + uo, b[1] + vo, el.back, 0, kb, tint2);
        put(el, origin, ax, ay, -h, 0, 0, -1, -a[0] + uo, a[1] + vo, el.back, 0, kb, tint2);
        if (isOpen) {
          if (ext) {
            const u0 = t0 * len, u1 = t1 * len, st = kind === KIND.seam ? 0x3a3835 : el.side === L.METAL ? 0xa8acae : 0xffffff; // торцы в шве промазаны мастикой
            quad(el, origin, a, b, h, -h, nx, ny, u0, u1, el.side, st);
          } else rough(el, origin, a, b, h, nx, ny, t0 * len + x0, t1 * len + x0);
        }
        a[0] = b[0]; a[1] = b[1]; a[2] = b[2];
        t0 = t1;
      }
      if (!ext && el.reinf && !COARSE) for (const s of op) rebar(el, origin, lerp(x0, x1, s[0]), lerp(y0, y1, s[0]), lerp(x0, x1, s[1]), lerp(y0, y1, s[1]), nx, ny, c.vol < 0.05 ? 0.35 : 0.8);
    }
  }
}

// ---------------------------------------------------------------- кирпичная кладка
const SIDE = [[0, 0], [0, 0]];
let COARSE = false; // стена для взгляда издали, тени и отражения: трещины идут прямо, а не по швам, и ряды между ними слиты
/** Кирпич ряда r в слое l: какое место фотографии натянуть на его торец. Возвращает [u посередине, полуширина, ряд на фото]. */
function pickBrick(lay, r, l, id) {
  const G = BOND[lay], k = hash(r, l, id), t = ((r + l) % 2) + 2 * Math.floor(k * 8), J = G.j[((t % 2) + 2) % 2], i = Math.floor(hash(r + 5, l, id) * J.length), a = J[i], b = J[i + 1] ?? J[0] + 1;
  return [((a + b) / 2) * G.w, ((b - a) / 2) * G.w - 0.008, t];
}
/** Оттенок кирпича: внутри стены кирпич красный, на изломе свежий, без уличной грязи. */
function hue(el, l, r, id, k = 1) {
  const q = k * (0.84 + 0.26 * hash(r, id, l + 3)), t = l === 0 && BOND[el.front] ? el.tint : l === el.bond.n - 1 && BOND[el.back] ? el.tint2 ?? 0xffffff : 0xf2dccb, f = (v) => Math.min(255, Math.round(v * q));
  return (f(t >> 16) << 16) | (f((t >> 8) & 255) << 8) | f(t & 255);
}

/**
 * Кусок битой кладки рисуем ряд за рядом: каждый ряд кончается на своём шве, поэтому край выходит зубчатым, как в жизни,
 * а по толщине стены кирпичи выступают и западают. Соседние куски считают край одинаково, щелей между ними нет.
 */
function brickwork(el, c, same, org) {
  const B = el.bond, n = B.n, h = el.t / 2, dz = el.t / n, l0 = Math.round((h - c.z1) / dz), l1 = Math.round((h - c.z0) / dz), P = c.poly, ne = P.length / 2, zt = (l) => h - dz * l;
  const spans = exposedSpans(c, same), open = (i, t) => spans.some((s) => s[2] === i && t > s[0] && t < s[1]), ys = new Set(), id = Math.round(c.cx * 40) + el.id * 3; let y0 = 1e9, y1 = -1e9;
  for (let i = 0; i < ne; i++) { y0 = Math.min(y0, P[i * 2 + 1]); y1 = Math.max(y1, P[i * 2 + 1]); ys.add(P[i * 2 + 1]); }
  const sides = []; // боковые рёбра: [ребро, x0, y0, x1, y1, прямое и не по краю стены]
  for (let i = 0; i < ne; i++) {
    const [ax, ay, bx, by] = edgeOf(c, i); if (Math.abs(by - ay) < 1e-5) continue; const inner = Math.abs(bx - ax) < 1e-5; sides.push([i, ax, ay, bx, by, inner]);
    for (const s of spans) if (s[2] === i) { ys.add(lerp(ay, by, s[0])); ys.add(lerp(ay, by, s[1])); }
    if (inner) for (const o of el.outline) if (Math.abs(o[0] - ax) < 2e-3 && Math.abs(o[2] - ax) < 2e-3) for (const y of [o[1], o[3]]) if (y > Math.min(ay, by) && y < Math.max(ay, by)) ys.add(y);
  }
  for (let r = rowAt(el, y0) + 1; lineOf(el, r) < y1 - 1e-3; r++) ys.add(lineOf(el, r));
  const Y = [...ys].filter((y) => y > y0 - 1e-6 && y < y1 + 1e-6).sort((a, b) => a - b), rows = [];
  for (let k = 1; k < Y.length; k++) {
    const a = Y[k - 1], b = Y[k]; if (b - a < 2e-3) { Y[k] = a; continue; } const m = (a + b) / 2, r = rowAt(el, m), S = { a, b, r, L: null, R: null };
    for (const [i, ax, ay, bx, by, inner] of sides) {
      if ((m - ay) * (m - by) > 0) continue; const at = (y) => lerp(ax, bx, (y - ay) / (by - ay)), edge = !inner || el.distToOutline(at(m), m) < 2e-3, o = open(i, (m - ay) / (by - ay)), right = by > ay, X = [];
      const flat = COARSE && !o && !edge; for (let l = l0; l < l1; l++) { let x = edge ? 0 : flat ? ax : snapX(el, ax, r + l); if (!edge && o) { const q = hash(r, l, Math.round(ax * 50)), k = hash(l + 9, r, Math.round(ax * 50)); x -= (right ? 1 : -1) * (k < 0.34 ? 0.04 + 0.11 * q : 0.026 * q * q); } X.push(x); } // у края пролома каждый третий кирпич расколот
      S[right ? 'R' : 'L'] = { edge, open: o, X, sk: !edge && o ? (hash(r * 3 + (right ? 1 : 0), Math.round(ax * 50), 3) - 0.5) * 0.06 : 0, x0: at(a), x1: at(b), side: i, soft: COARSE && (edge || !o) };
    }
    if (!S.L || !S.R) continue; const W = rows[rows.length - 1];
    if (COARSE && W && W.b === a && S.L.soft && S.R.soft && W.L.soft && W.R.soft && ['L', 'R'].every((q) => W[q].side === S[q].side && W[q].edge === S[q].edge && W[q].open === S[q].open) && l0 === 0 && l1 === n) { W.b = b; W.L.x1 = S.L.x1; W.R.x1 = S.R.x1; continue; }
    rows.push(S); if (!S.L.edge && !S.R.edge) S.L.X.forEach((x, l) => { if (S.R.X[l] < x) S.L.X[l] = S.R.X[l] = (x + S.R.X[l]) / 2; if (S.R.X[l] - x < 0.07) S.L.sk = S.R.sk = 0; }); // в ряду не осталось ни одного кирпича
  }
  if (!rows.length) return;
  if (rows.length === 1 && COARSE && rows[0].b - rows[0].a > 0.05) { const S = rows[0], m = (S.a + S.b) / 2, half = (e, lo) => { const x = (e.x0 + e.x1) / 2; return lo ? { ...e, x1: x } : { ...e, x0: x }; }; rows.splice(0, 1, { ...S, b: m, L: half(S.L, true), R: half(S.R, true) }, { ...S, a: m, L: half(S.L, false), R: half(S.R, false) }); } // верхняя и нижняя трещины рисуются каждая в своём ряду
  const xa = (s, l) => (s.edge ? s.x0 : s.X[l - l0] - s.sk), xb = (s, l) => (s.edge ? s.x1 : s.X[l - l0] + s.sk), worn = el.haze ? (x, y) => el.worn(x, y) : null; // край внизу и вверху ряда
  const top = [], bot = []; // открытые участки верхнего и нижнего рёбер: [от, до, край ли стены, упирается ли в угол слева, справа]
  for (const s of spans) {
    const [ax, ay, bx, by] = edgeOf(c, s[2]); if (Math.abs(by - ay) > 1e-5) continue; const p = lerp(ax, bx, s[0]), q = lerp(ax, bx, s[1]), lo = Math.min(p, q), hi = Math.max(p, q), X0 = Math.min(ax, bx), X1 = Math.max(ax, bx), cuts = [lo, hi];
    for (const o of el.outline) if (Math.abs(o[1] - ay) < 2e-3 && Math.abs(o[3] - ay) < 2e-3) for (const x of [o[0], o[2]]) if (x > lo + 2e-3 && x < hi - 2e-3) cuts.push(x); cuts.sort((m, n) => m - n); // ребро может идти частью по краю окна, частью по излому
    for (let k = 1; k < cuts.length; k++) if (cuts[k] - cuts[k - 1] > 1e-4) (bx < ax ? top : bot).push([cuts[k - 1], cuts[k], el.distToOutline((cuts[k - 1] + cuts[k]) / 2, ay) < 2e-3, cuts[k - 1] < X0 + 1e-3, cuts[k] > X1 - 1e-3]);
  }
  const kindOf = (s) => (!s.edge && s.open ? KIND.chip : 0), last = rows.length - 1;
  rows.forEach((S, k) => {
    const { a, b, r, L: A, R: Z } = S, up = rows[k + 1], kl = kindOf(A), kr = kindOf(Z), kt = k === last ? (top.some((t) => !t[2]) ? KIND.chip : 0) : 0, kb = k ? 0 : bot.some((t) => !t[2]) ? KIND.chip : 0;
    // лицо и изнанка
    for (const [l, z, s, layer, tint] of [[l0, c.z1, 1, el.front, el.tint], [l1 - 1, c.z0, -1, el.back, el.tint2 ?? 0xffffff]]) {
      const whole = s > 0 ? l0 === 0 : l1 === n, lx0 = xa(A, l), lx1 = xb(A, l), rx0 = Math.max(lx0, xa(Z, l)), rx1 = Math.max(lx1, xb(Z, l)); if (rx0 - lx0 < 1e-4 && rx1 - lx1 < 1e-4) continue;
      if (whole) strip(el, org, z, s, layer, tint, a, b, lx0, lx1, rx0, rx1, kl, kr, kt, kb, a + el.vo, b + el.vo, worn);
      else { const lay = B.lays[l], G = BOND[lay], t = r + l, v = (y) => (t + (y - lineOf(el, r)) / B.h) * G.h + G.ph; strip(el, org, z, s, lay, hue(el, l, r, id), a, b, lx0, lx1, rx0, rx1, 0, 0, 0, 0, v(a), v(b)); }
    }
    // торцы излома: каждый кирпич отдельно, слои по толщине выступают по-разному
    for (const [s, d] of [[A, -1], [Z, 1]]) {
      if (!s.open) continue;
      if (s.edge) { SIDE[0][0] = s.x0; SIDE[0][1] = a; SIDE[1][0] = s.x1; SIDE[1][1] = b; const ex = s.x1 - s.x0, ey = b - a, q = Math.hypot(ex, ey), up0 = d > 0; quad(el, org, SIDE[up0 ? 0 : 1], SIDE[up0 ? 1 : 0], c.z1, c.z0, (d * ey) / q, (-d * ex) / q, up0 ? a : b, up0 ? b : a, el.side, el.side === L.METAL ? 0xa8acae : 0xffffff); continue; }
      for (let l = l0; l < l1; l++) {
        const x = s.X[l - l0], k0 = s.sk, lay = B.lays[l], G = BOND[lay], [u, w, t] = pickBrick(lay, r, l, id), q = Math.min(w, dz / 2), v = (y) => (t + (y - lineOf(el, r)) / B.h) * G.h + G.ph, z0 = zt(l), z1 = zt(l + 1), tint = hue(el, l, r, id);
        face4(el, org, d > 0 ? [[x - k0, a, z0], [x - k0, a, z1], [x + k0, b, z1], [x + k0, b, z0]] : [[x - k0, a, z1], [x - k0, a, z0], [x + k0, b, z0], [x + k0, b, z1]], d, 0, 0, [[u - q, v(a)], [u + q, v(a)], [u + q, v(b)], [u - q, v(b)]], lay, tint);
        if (l + 1 < l1) { const y = s.X[l + 1 - l0], e = (x - y) * d; if (Math.abs(e) > 2e-3) { const nz = e > 0 ? -1 : 1, lo = Math.min(x, y), hi = Math.max(x, y), m = e > 0 ? l : l + 1, lm = B.lays[m], Gm = BOND[lm], vm = (yy) => (r + m + (yy - lineOf(el, r)) / B.h) * Gm.h + Gm.ph; face4(el, org, nz > 0 ? [[lo - k0, a, z1], [hi - k0, a, z1], [hi + k0, b, z1], [lo + k0, b, z1]] : [[hi - k0, a, z1], [lo - k0, a, z1], [lo + k0, b, z1], [hi + k0, b, z1]], 0, 0, nz, [[lo, vm(a)], [hi, vm(a)], [hi, vm(b)], [lo, vm(b)]], lm, hue(el, m, r, id)); } }
      }
    }
    // уступы между рядами
    if (up) for (const [s, q, d] of [[A, up.L, -1], [Z, up.R, 1]]) for (let l = l0; l < l1; l++) { const x = xb(s, l), y = xa(q, l), e = (x - y) * d; if (e > 2e-3 && (q.open || q.edge)) bed(el, org, x, y, b, l, 1, r, id); else if (e < -2e-3 && (s.open || s.edge)) bed(el, org, x, y, b, l, -1, r + 1, id); }
  });
  // верх и низ куска
  for (const [list, S, ny] of [[top, rows[last], 1], [bot, rows[0], -1]]) {
    const y = ny > 0 ? S.b : S.a, x = ny > 0 ? xb : xa, far = S.r + ny, A = S.L, Z = S.R;
    for (const [lo, hi, ext, cl, cr] of list) {
      if (ext) { // край стены: если боковые стороны ровные, хватает одной полосы, иначе у каждого слоя своя длина
        const one = (!cl || A.edge) && (!cr || Z.edge);
        for (let l = l0; l < (one ? l0 + 1 : l1); l++) { const p = cl ? x(A, l) : lo, q = cr ? x(Z, l) : hi; if (q - p < 1e-3) continue; SIDE[0][0] = ny > 0 ? q : p; SIDE[1][0] = ny > 0 ? p : q; SIDE[0][1] = SIDE[1][1] = y; quad(el, org, SIDE[0], SIDE[1], one ? c.z1 : zt(l), one ? c.z0 : zt(l + 1), 0, ny, SIDE[0][0], SIDE[1][0], el.side, el.side === L.METAL ? 0xa8acae : 0xffffff); } continue; }
      for (let l = l0; l < l1; l++) bed(el, org, cl ? x(A, l) : snapX(el, lo, far + l), cr ? x(Z, l) : snapX(el, hi, far + l), y, l, ny, S.r, id, true);
    }
    for (const [s, d] of [[A, -1], [Z, 1]]) { // угол, где зуб этого ряда выступает за соседний
      if (s.edge || list.some((t) => t[d < 0 ? 3 : 4])) continue;
      for (let l = l0; l < l1; l++) { const p = x(s, l), q = snapX(el, edgeX(s, sides, d), far + l); if ((p - q) * d > 2e-3) bed(el, org, p, q, y, l, ny, S.r, id); }
    }
  }
}
/**
 * Обломок кладки собран из кирпичей поштучно. С краёв часть кирпичей выпала, часть расколота, углы сбиты наискось,
 * слои по толщине обрываются в разных местах — ровных срезов у битой стены не бывает.
 */
const CUT = [];
function lump(el, cells, same, org) {
  const B = el.bond, n = B.n, dz = el.t / n, H = el.t / 2, rows = new Map(), edges = [], seed = Math.round(cells[0].cx * 53) + Math.round(cells[0].cy * 37) * 7 + el.id * 11; CUT.length = 0;
  let area = 0; for (const c of cells) area += c.area; const many = cells.length > 1, soft = clamp(area / 0.3, 0.5, 1);
  for (const c of cells) {
    const sp = exposedSpans(c, same), P = c.poly, ne = P.length / 2, bare = new Array(ne).fill(false); // bare — ребро целиком на изломе
    for (const [a, b, i] of sp) { if (c.ext[i]) continue; const e = edgeOf(c, i); edges.push([lerp(e[0], e[2], a), lerp(e[1], e[3], a), lerp(e[0], e[2], b), lerp(e[1], e[3], b)]); if (b - a > 0.9) bare[i] = true; }
    for (let i = 0; i < ne; i++) { // сбитые углы: плоскость наискось, по толщине тоже с наклоном
      const p = (i + ne - 1) % ne; if (!bare[i] || !bare[p] || hash(seed, i, 3) > 0.82) continue; const e = edgeOf(c, i), f = edgeOf(c, p), l1 = Math.hypot(e[2] - e[0], e[3] - e[1]), l0 = Math.hypot(f[2] - f[0], f[3] - f[1]), q = lerp(0.12, 0.5, hash(seed, i, 7)) * soft, w = lerp(0.12, 0.5, hash(seed, i, 9)) * soft;
      const ax = lerp(e[0], e[2], q), ay = lerp(e[1], e[3], q), bx = lerp(f[2], f[0], w), by = lerp(f[3], f[1], w), nx = ay - by, ny = bx - ax, l = Math.hypot(nx, ny); if (l < 0.05 || l1 < 0.1 || l0 < 0.1) continue; const s = (e[0] - ax) * nx + (e[1] - ay) * ny > 0 ? 1 / l : -1 / l; CUT.push([nx * s, ny * s, (hash(seed, i, 11) - 0.5) * 1.5, nx * s * ax + ny * s * ay]);
    }
    let y0 = 1e9, y1 = -1e9; for (let i = 1; i < P.length; i += 2) { y0 = Math.min(y0, P[i]); y1 = Math.max(y1, P[i]); }
    const l0 = Math.round((H - c.z1) / dz), l1 = Math.round((H - c.z0) / dz);
    for (const slim of [false, true]) for (let r = rowAt(el, y0 + 1e-3); lineOf(el, r) < y1 - 1e-3 && !(slim && rows.size); r++) { // slim — кусок тоньше кирпича: без подгонки к швам, иначе от него не осталось бы ничего
      const a = Math.max(y0, lineOf(el, r)), b = Math.min(y1, lineOf(el, r + 1)), m = (a + b) / 2; if (b - a < (slim ? 0.003 : 0.012)) continue; let L = null, R = null;
      for (let i = 0; i < ne; i++) { const [ax, ay, bx, by] = edgeOf(c, i); if ((m - ay) * (m - by) > 0 || Math.abs(by - ay) < 1e-6) continue; const x = lerp(ax, bx, (m - ay) / (by - ay)), s = [x, c.ext[i] || el.distToOutline(x, m) < 2e-3]; if (by > ay) R = s; else L = s; }
      if (!L || !R) continue;
      for (let l = l0; l < l1; l++) { const x0 = L[1] || slim ? L[0] : snapX(el, L[0], r + l), x1 = R[1] || slim ? R[0] : snapX(el, R[0], r + l); if (x1 - x0 < (slim ? 0.002 : 0.03)) continue; const k = r * 64 + l; let q = rows.get(k); if (!q) rows.set(k, q = []); q.push({ r, l, a, b, x0, x1, e0: L[1], e1: R[1] }); }
    }
  }
  // куски одного ряда, стоящие вплотную, — один брус; потом из него выбиваем кирпичи
  const near = (x, y) => { let e = 0; for (const s of edges) { const dx = s[2] - s[0], dy = s[3] - s[1], t = clamp(((x - s[0]) * dx + (y - s[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1), d = (x - s[0] - dx * t) ** 2 + (y - s[1] - dy * t) ** 2; if (d < 0.14) e += Math.exp(-d / 0.017); } return e; };
  const carve = (hard) => {
    let all = 0, kept = 0; const out = new Map();
    for (const [k, list] of rows) {
      list.sort((p, q) => p.x0 - q.x0); const run = []; for (const q of list) { const p = run[run.length - 1]; if (p && Math.abs(p.x1 - q.x0) < 0.02 && Math.abs(p.a - q.a) < 1e-3 && Math.abs(p.b - q.b) < 1e-3) { p.x1 = q.x1; p.e1 = q.e1; } else run.push({ ...q }); }
      const res = []; for (const q of run) {
        const { r, l } = q, y = (q.a + q.b) / 2, z = H - dz * (l + 0.5), J = B.j[(((r + l) % 2) + 2) % 2], xs = [q.x0]; for (let f = Math.floor((q.x0 + el.uo) / B.w) - 1; f <= (q.x1 + el.uo) / B.w + 1; f++) for (const j of J) { const x = (f + j) * B.w - el.uo; if (x > q.x0 + 0.03 && x < q.x1 - 0.03) xs.push(x); } xs.push(q.x1);
        let cur = null; for (let i = 1; i < xs.length; i++) {
          const a = xs[i - 1], b = xs[i], x = (a + b) / 2, id = Math.round(x * 40), h = hash(r, id, l + seed), outer = l === 0 || l === n - 1; let gone = near(x, y) * (outer ? 1.12 : 0.86) * hard * (0.3 + 0.7 * h) > 0.6; all++;
          if (!gone) for (const c of CUT) if (c[0] * x + c[1] * y + c[2] * z > c[3] + (h - 0.5) * 0.07) { gone = true; break; }
          if (gone) { if (cur) cur.brk = h; cur = null; continue; } kept++;
          if (cur && !(area < 2.2 && hash(r, id, l * 5 + 1) < 0.42)) { cur.x1 = b; cur.w1 = b - a; cur.e1 = i === xs.length - 1 && q.e1; } else res.push(cur = { r, l, dz: (h - 0.5) * 0.016, tone: 0.84 + 0.24 * hash(id, r, seed), a: q.a, b: q.b, x0: a, x1: b, w0: b - a, w1: b - a, e0: i === 1 && q.e0, e1: i === xs.length - 1 && q.e1 });
        }
      }
      if (res.length) out.set(k, res);
    }
    return [out, kept / Math.max(1, all)];
  };
  let [keep, part] = carve(soft); if (part < 0.55) { CUT.length = Math.min(CUT.length, 1); [keep, part] = carve(soft * 0.75); } if (part < 0.5) { CUT.length = 0; [keep, part] = carve(0.45); } if (part < 0.6) [keep] = carve(0);
  const hidden = (k, a, b, q) => { const L = keep.get(k); return !!L && L.some((p) => p.x0 - p.j0 <= a + 1e-4 && p.x1 + p.j1 >= b - 1e-4 && p.a <= q.a + 1e-3 && p.b >= q.b - 1e-3); }, over = (k, a, b) => { const L = keep.get(k); return !!L && L.some((p) => p.x0 - p.j0 <= a + 1e-4 && p.x1 + p.j1 >= b - 1e-4); };
  for (const L of keep.values()) for (const q of L) { // концы: целый кирпич торчит, расколотый обломан наискось
    const end = (flat, w, s) => { const h = hash(q.r * 3 + s, Math.round((s ? q.x1 : q.x0) * 40), q.l + seed); if (flat) return [0, 0, 0, 0]; const broke = h < 0.5 && w > 0.1, d = broke ? w * (0.2 + 0.9 * h) : h * 0.012, j = broke ? 0.05 : 0.008; return [0, 1, 2, 3].map((i) => d + j * (hash(q.r + i * 7, q.l + s * 3, seed) - 0.5)); };
    q.L = end(q.e0, Math.min(q.w0, q.x1 - q.x0), 0); q.R = end(q.e1, Math.min(q.w1, q.x1 - q.x0), 1); const m = Math.max(...q.L) + Math.max(...q.R), w = q.x1 - q.x0; if (m > w * 0.7) { const f = (w * 0.7) / m; q.L = q.L.map((v) => v * f); q.R = q.R.map((v) => v * f); } q.j0 = -Math.max(0, ...q.L); q.j1 = -Math.max(0, ...q.R);
  }
  for (const L of keep.values()) for (const q of L) {
    const { r, l, a, b } = q, z0 = H - dz * l + q.dz, z1 = z0 - dz, lay = B.lays[l], G = BOND[lay], id = seed + Math.round(q.x0 * 20), xl = (i) => q.x0 + q.L[i], xr = (i) => q.x1 - q.R[i]; // углы: 0 — низ лицо, 1 — низ изнанка, 2 — верх лицо, 3 — верх изнанка
    const t = r + l, v = (y) => (t + (y - lineOf(el, r)) / B.h) * G.h + G.ph, red = hue(el, l, r, id), A = q.x0 + 0.0, Z = q.x1;
    // лицо и изнанка бруса
    if (!hidden(r * 64 + l - 1, A, Z, q)) { const own = l === 0 && hash(r, id, 5) > 0.16; lumpFace(el, org, [[xl(0), a, z0], [xr(0), a, z0], [xr(2), b, z0], [xl(2), b, z0]], 0, 0, 1, own ? el.front : lay, own ? shade(el.tint, q.tone) : red, own ? (p) => [p[0] + el.uo, p[1] + el.vo] : (p) => [p[0] + el.uo, v(p[1])]); }
    if (!hidden(r * 64 + l + 1, A, Z, q)) { const own = l === n - 1 && hash(r, id, 6) > 0.3; lumpFace(el, org, [[xr(1), a, z1], [xl(1), a, z1], [xl(3), b, z1], [xr(3), b, z1]], 0, 0, -1, own ? el.back : lay, own ? shade(el.tint2 ?? 0xffffff, q.tone) : red, own ? (p) => [-p[0] + el.uo, p[1] + el.vo] : (p) => [-p[0] + el.uo, v(p[1])]); }
    // постели: на открытых остался раствор — светлее и серее кирпича
    const bedv = (p) => [p[0], G.ph + t * G.h + ((z0 - p[2]) / dz) * G.h], grey = mortar(hue(el, l, r, id, 0.95), hash(r, id, 8));
    if (!over((r + 1) * 64 + l, A, Z)) lumpFace(el, org, [[xl(2), b, z0], [xr(2), b, z0], [xr(3), b, z1], [xl(3), b, z1]], 0, 1, 0, lay, grey, bedv);
    if (!over((r - 1) * 64 + l, A, Z)) lumpFace(el, org, [[xr(0), a, z0], [xl(0), a, z0], [xl(1), a, z1], [xr(1), a, z1]], 0, -1, 0, lay, grey, bedv);
    // торцы
    for (const s of [0, 1]) { const [u, w, tt] = pickBrick(lay, r, l, id + s), h = Math.min(w, dz / 2), ve = (y) => (tt + (y - lineOf(el, r)) / B.h) * G.h + G.ph, uv = (p) => [u + ((p[2] - (z0 + z1) / 2) / dz) * 2 * h * (s ? -1 : 1), ve(p[1])]; lumpFace(el, org, s ? [[xr(0), a, z0], [xr(1), a, z1], [xr(3), b, z1], [xr(2), b, z0]] : [[xl(1), a, z1], [xl(0), a, z0], [xl(2), b, z0], [xl(3), b, z1]], s ? 1 : -1, 0, 0, lay, hue(el, l, r, id + s), uv); }
  }
}
const shade = (t, k) => (Math.min(255, (t >> 16) * k) << 16) | (Math.min(255, ((t >> 8) & 255) * k) << 8) | Math.min(255, (t & 255) * k);
/** Налипший раствор: цвет кирпича уходит в серый. */
function mortar(t, k) { const q = 0.25 + 0.6 * k, r = t >> 16, g = (t >> 8) & 255, b = t & 255, m = (r + g + b) / 3; return (Math.round(lerp(r, m * 0.96, q)) << 16) | (Math.round(lerp(g, m * 0.95, q)) << 8) | Math.round(lerp(b, m * 0.9, q)); }
/** Грань бруса; плоскость чуть перекошена, поэтому нормаль считаем, а не берём готовую. */
function lumpFace(el, org, p, fx, fy, fz, layer, tint, uv) {
  const ax = p[1][0] - p[0][0], ay = p[1][1] - p[0][1], az = p[1][2] - p[0][2], bx = p[2][0] - p[0][0], by = p[2][1] - p[0][1], bz = p[2][2] - p[0][2]; let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx; const l = Math.hypot(nx, ny, nz); if (l < 1e-9) { nx = fx; ny = fy; nz = fz; } else { nx /= l; ny /= l; nz /= l; }
  for (const i of [0, 1, 2, 0, 2, 3]) { const t = uv(p[i]); put(el, org, p[i][0], p[i][1], p[i][2], nx, ny, nz, t[0], t[1], layer, 9, 0, tint); }
}

/** Где проходит боковой край до подгонки к шву. */
function edgeX(s, sides, d) { for (const [, ax, ay, , by, inner] of sides) if (inner && (by > ay ? 1 : -1) === d) return ax; return s.X[0]; }

/** Постель ряда: верх или низ кирпичей слоя l от x0 до x1. */
function bed(el, org, x0, x1, y, l, ny, r, id, keep = false) {
  if (keep && x1 - x0 < 1e-3) return; const a = Math.min(x0, x1), b = Math.max(x0, x1), B = el.bond, dz = el.t / B.n, z0 = el.t / 2 - dz * l, z1 = z0 - dz, lay = B.lays[l], G = BOND[lay], v0 = (r + l) * G.h + G.ph, v1 = v0 + G.h;
  face4(el, org, ny > 0 ? [[a, y, z0], [b, y, z0], [b, y, z1], [a, y, z1]] : [[b, y, z0], [a, y, z0], [a, y, z1], [b, y, z1]], 0, ny, 0, ny > 0 ? [[a, v0], [b, v0], [b, v1], [a, v1]] : [[b, v0], [a, v0], [a, v1], [b, v1]], lay, hue(el, l, r, id, 0.9));
}
function face4(el, org, p, nx, ny, nz, uv, layer, tint) { for (const i of [0, 1, 2, 0, 2, 3]) put(el, org, p[i][0], p[i][1], p[i][2], nx, ny, nz, uv[i][0], uv[i][1], layer, 9, 0, tint); }

/** Полоса лица высотой в ряд. k* — вид краёв: слева, справа, сверху, снизу (0 — край не виден). */
/** Нахлёст соседних кусков лица: без него в стыках разной нарезки просвечивают светлые точки. */
const LAP = 0.0007;
function strip(el, org, z, s, layer, tint, y0, y1, l0, l1, r0, r1, kl, kr, kt, kb, v0, v1, worn) {
  const w = Math.min(0.22, Math.max(0, Math.min(r0 - l0, r1 - l1)) / 2.02), H = y1 - y0;
  const q = (a0, a1, b0, b1, d00, d10, d11, d01, k) => { // a — левый край внизу и вверху, b — правый
    if (b0 - a0 < 1e-5 && b1 - a1 < 1e-5) return; const V = [[a0 - LAP, y0 - LAP, v0, d00], [b0 + LAP, y0 - LAP, v0, d10], [b1 + LAP, y1 + LAP, v1, d11], [a1 - LAP, y1 + LAP, v1, d01]];
    for (const i of s > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) { const p = V[i]; put(el, org, p[0], p[1], z, 0, 0, s, (s > 0 ? p[0] : -p[0]) + el.uo, p[2], layer, p[3], k, tint); }
  };
  const a0 = kl ? l0 + w : l0, a1 = kl ? l1 + w : l1, b0 = kr ? r0 - w : r0, b1 = kr ? r1 - w : r1;
  if (kl) q(l0, l1, a0, a1, 0, w, w, 0, kl); if (kt) q(a0, a1, b0, b1, H, H, 0, 0, kt); else if (kb) q(a0, a1, b0, b1, 0, 0, H, H, kb); else if (worn && worn((a0 + b0) / 2, (y0 + y1) / 2) > 0.01) q(a0, a1, b0, b1, worn(a0, y0), worn(b0, y0), worn(b1, y1), worn(a1, y1), KIND.web); else q(a0, a1, b0, b1, 9, 9, 9, 9, 0); if (kr) q(b0, b1, r0, r1, w, 0, 0, w, kr);
}

function isSeam(el, x0, y0, x1, y1) { // только внешний контур панели, не проёмы
  const e = 0.02, w = el.w, h = el.h;
  return (x0 < e && x1 < e) || (x0 > w - e && x1 > w - e) || (y0 < e && y1 < e) || (y0 > h - e && y1 > h - e);
}

function quad(el, org, a, b, z0, z1, nx, ny, u0, u1, layer, tint) {
  const v0 = 0, v1 = z0 - z1;
  put(el, org, a[0], a[1], z0, nx, ny, 0, u0, v0, layer, 9, 0, tint);
  put(el, org, a[0], a[1], z1, nx, ny, 0, u0, v1, layer, 9, 0, tint);
  put(el, org, b[0], b[1], z1, nx, ny, 0, u1, v1, layer, 9, 0, tint);
  put(el, org, a[0], a[1], z0, nx, ny, 0, u0, v0, layer, 9, 0, tint);
  put(el, org, b[0], b[1], z1, nx, ny, 0, u1, v1, layer, 9, 0, tint);
  put(el, org, b[0], b[1], z0, nx, ny, 0, u1, v0, layer, 9, 0, tint);
}

// Рваный торец: по толщине три полосы со случайными выступами.
const A0 = [0, 0], B0 = [0, 0], A1 = [0, 0], B1 = [0, 0];
function rough(el, org, a, b, h, nx, ny, u0, u1) {
  const rows = COARSE ? 1 : el.t > 0.12 ? 3 : 2, s = el.id * 13 + 5;
  const off = (p, r, out) => {
    const k = r === 0 || r === rows ? 0 : 0.055 * (p[2] ?? 1);
    out[0] = p[0] + k * noise2(p[0] * 7 + r * 9.3, p[1] * 7, s); out[1] = p[1] + k * noise2(p[0] * 7, p[1] * 7 + r * 9.3, s + 1);
  };
  for (let r = 0; r < rows; r++) {
    off(a, r, A0); off(b, r, B0); off(a, r + 1, A1); off(b, r + 1, B1);
    const z0 = h - (2 * h * r) / rows, z1 = h - (2 * h * (r + 1)) / rows, v0 = h - z0, v1 = h - z1;
    tri(el, org, A0, z0, A1, z1, B1, z1, u0, v0, u0, v1, u1, v1, nx, ny);
    tri(el, org, A0, z0, B1, z1, B0, z0, u0, v0, u1, v1, u1, v0, nx, ny);
  }
}
function tri(el, org, p, pz, q, qz, r, rz, u0, v0, u1, v1, u2, v2, fx, fy) {
  const ax = q[0] - p[0], ay = q[1] - p[1], az = qz - pz, bx = r[0] - p[0], by = r[1] - p[1], bz = rz - pz;
  let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
  const l = Math.hypot(nx, ny, nz);
  if (l < 1e-9) return;
  nx /= l; ny /= l; nz /= l;
  // сглаживаем фасетку к средней нормали излома
  nx = nx * 0.75 + fx * 0.25; ny = ny * 0.75 + fy * 0.25; nz *= 0.75;
  const k = 1 / Math.hypot(nx, ny, nz);
  nx *= k; ny *= k; nz *= k;
  put(el, org, p[0], p[1], pz, nx, ny, nz, u0, v0, el.core, 9, 0, 0xffffff);
  put(el, org, q[0], q[1], qz, nx, ny, nz, u1, v1, el.core, 9, 0, 0xffffff);
  put(el, org, r[0], r[1], rz, nx, ny, nz, u2, v2, el.core, 9, 0, 0xffffff);
}

/** Торчащие прутья арматуры на открытом изломе. */
function rebar(el, org, x0, y0, x1, y1, nx, ny, keep) {
  const S = 0.2;
  const go = (horizontal) => {
    // горизонтальные прутья идут вдоль x и торчат, если излом смотрит вдоль x
    const face = horizontal ? nx : ny;
    if (Math.abs(face) < 0.35) return;
    const c0 = horizontal ? y0 : x0, c1 = horizontal ? y1 : x1, d = c1 - c0;
    if (Math.abs(d) < 1e-4) return;
    const k0 = Math.ceil(Math.min(c0, c1) / S - 0.5), k1 = Math.floor(Math.max(c0, c1) / S - 0.5);
    for (let k = k0; k <= k1; k++) {
      const id = k * 2 + (horizontal ? 1 : 0), t = ((k + 0.5) * S - c0) / d;
      const px = x0 + (x1 - x0) * t, py = y0 + (y1 - y0) * t;
      const hx = Math.round(px * 3), hy = Math.round(py * 3);
      if (hash(id, el.id, hx) > keep) continue;
      const len = 0.08 + 0.5 * hash(id, hy, el.id + 3) ** 2, z = el.t * (hash(id, 5, hx) > 0.5 ? 0.26 : -0.26);
      const sgn = Math.sign(face), dx = horizontal ? sgn : 0, dy = horizontal ? 0 : sgn;
      const bz = (hash(id, hx, hy) - 0.5) * 1.5, side = (hash(id, hy, hx + 9) - 0.5) * 0.9;
      rod(el, org, px - dx * 0.04, py - dy * 0.04, z, dx, dy, len + 0.04, side, bz);
    }
  };
  go(true); go(false);
}
let HANG = false; // деталь стоит в доме: провода свисают вниз. У летящего куска они торчат как попало
/** Что замуровано в детали: провода и трубы. Линии постоянные, поэтому торчат там, где излом их пересёк, — так же, как арматура. */
function lines(el) {
  if (el.util) return el.util; const out = el.util = [], R = (k) => hash(el.id, k, 77), wall = el.kind === 'wall', w = el.w, h = el.h; if ((!wall && el.kind !== 'slab') || el.t < 0.07 || w < 0.8 || h < 0.8) return out;
  const wire = (flat, c, k) => out.push({ flat, c, k, pipe: false, z: (R(k + 1) - 0.5) * el.t * 0.6 });
  if (wall) { if (R(1) < 0.6) wire(true, h - 0.28 - 0.1 * R(2), 10); if (R(3) < 0.35) wire(true, 0.32, 20); for (let i = 0; i < w / 1.3; i++) if (R(30 + i) < 0.42) wire(false, (i + 0.2 + 0.6 * R(50 + i)) * 1.3, 70 + i * 2); }
  else for (const flat of [true, false]) for (let i = 0; i < (flat ? h : w) / 1.7; i++) if (R((flat ? 100 : 140) + i) < 0.4) wire(flat, (i + 0.2 + 0.6 * R(180 + i)) * 1.7, (flat ? 220 : 260) + i * 2);
  if (R(5) < (wall ? 0.16 : 0.22)) { const flat = R(6) < 0.4, c = (0.15 + 0.7 * R(7)) * (flat ? h : w); for (let i = R(8) < 0.45 ? 2 : 1; i > 0; i--) out.push({ flat, c: c + i * 0.11, k: 300 + i * 9, pipe: true, z: (R(300 + i) - 0.5) * el.t * 0.3 }); }
  return out;
}
/** Излом пересёк провод или трубу: провод повисает, иногда с куском бетона на конце, труба торчит погнутая. */
function utility(el, org, x0, y0, x1, y1, nx, ny) {
  for (const q of lines(el)) {
    const face = q.flat ? nx : ny; if (Math.abs(face) < 0.3) continue; const a = q.flat ? y0 : x0, b = q.flat ? y1 : x1; if ((q.c - a) * (q.c - b) > 0 || Math.abs(b - a) < 1e-4) continue;
    const t = (q.c - a) / (b - a), x = lerp(x0, x1, t), y = lerp(y0, y1, t), id = Math.round((q.flat ? x : y) * 9), R = (k) => hash(id, q.k + k, el.id), s = Math.sign(face), dx = q.flat ? s : 0, dy = q.flat ? 0 : s;
    if (R(1) > (q.pipe ? 0.7 : 0.8) || (COARSE && !q.pipe)) continue; const g = HANG ? [-el.u[1], -el.v[1], -el.n[1]] : [R(2) - 0.5, R(3) - 0.5, R(4) - 0.5];
    if (q.pipe) { const len = 0.25 + 0.85 * R(5), r = 0.016 + 0.012 * R(6), turn = 0.5 + 1.7 * R(7), sx = R(8) - 0.5, sz = R(9) - 0.5, old = R(10), P = [[x - dx * 0.05, y - dy * 0.05, q.z]]; let d = [dx, dy, 0];
      for (let i = 0; i < 5; i++) { const p = P[i], k = i ? (turn * (i === 1 + Math.floor(R(11) * 3) ? 1.5 : 0.25)) / 2 : 0; d = [d[0] + (g[0] * 0.6 + sx * (dy ? 1 : 0)) * k, d[1] + (g[1] * 0.6 + sx * (dx ? 1 : 0)) * k, d[2] + (g[2] * 0.6 + sz) * k]; const l = Math.hypot(...d); d = d.map((v) => v / l); P.push(p.map((v, j) => v + (d[j] * len) / 5)); }
      tube(el, org, P, r, 5, old < 0.5 ? 0x7a5a42 : old < 0.8 ? 0x8d9088 : 0xb9bfae); continue; }
    for (let n = 1 + (R(12) < 0.35 ? 1 + Math.floor(R(13) * 2) : 0), w = 0; w < n; w++) {
      const Q = (k) => hash(id + w * 5, q.k + k, el.id + 3), len = 0.18 + 1.25 * Q(1) ** 1.6, out = 0.05 + 0.13 * Q(2), up = -(dx * g[0] + dy * g[1]), lean = up > 0.5 ? (Q(3) < 0.5 ? -1 : 1) * (el.t / 2 + 0.03 + 0.05 * Q(4)) : 0, P = [[x - dx * 0.03, y - dy * 0.03, q.z]], sway = (Q(5) - 0.5) * 0.35, curl = (Q(6) - 0.5) * 0.3, N = 6; // над обломанным верхом стены провод перегибается через край
      for (let i = 1; i <= N; i++) { const f = i / N, o = out * Math.min(1, f * 3) * (1 - 0.25 * f), h = len * Math.max(0, f - 0.12), bend = Math.sin(f * 5 + Q(7) * 6) * 0.03, side = sway * f * f * len + bend; P.push([x + dx * o + g[0] * h + (dy ? side : 0), y + dy * o + g[1] * h + (dx ? 0 : 0), q.z + lean * Math.min(1, f * 2.6) + g[2] * h + curl * f * f * len]); }
      const col = [0x1d1d1f, 0xc9c6bd, 0x2c3e66, 0x6d2f22][Math.floor(Q(8) * 4)]; tube(el, org, P, 0.0045 + 0.0035 * Q(9), 3, col);
      if (Q(10) < 0.42) crumb(el, org, P[N], 0.022 + 0.05 * Q(11) ** 1.5, id + w); if (Q(12) < 0.16) crumb(el, org, P[3], 0.018 + 0.02 * Q(13), id + w + 9);
    }
  }
}
/** Труба или провод по точкам. */
function tube(el, org, P, r, sides, tint) {
  let A = null, bx = 0, by = 0, bz = 0; const n = P.length;
  for (let i = 0; i < n; i++) {
    const a = P[Math.max(0, i - 1)], b = P[Math.min(n - 1, i + 1)]; let x = b[0] - a[0], y = b[1] - a[1], z = b[2] - a[2], l = Math.hypot(x, y, z) || 1; x /= l; y /= l; z /= l;
    if (!i) { if (Math.abs(z) < 0.8) { bx = y; by = -x; bz = 0; } else { bx = 0; by = z; bz = -y; } } const k = bx * x + by * y + bz * z; bx -= k * x; by -= k * y; bz -= k * z; l = Math.hypot(bx, by, bz) || 1; bx /= l; by /= l; bz /= l;
    const cx = y * bz - z * by, cy = z * bx - x * bz, cz = x * by - y * bx, B = []; for (let s = 0; s <= sides; s++) { const t = (s / sides) * 6.2832, c = Math.cos(t), q = Math.sin(t); B.push([bx * c + cx * q, by * c + cy * q, bz * c + cz * q]); }
    if (A) for (let s = 0; s < sides; s++) { const p = P[i - 1], q = P[i], v = (o, m, u, w) => put(el, org, o[0] + m[0] * r, o[1] + m[1] * r, o[2] + m[2] * r, m[0], m[1], m[2], u, w, L.METAL, 9, 0, tint); v(p, A[s], 0, 0); v(q, B[s + 1], 0.03, 0.1); v(p, A[s + 1], 0.03, 0); v(p, A[s], 0, 0); v(q, B[s], 0, 0.1); v(q, B[s + 1], 0.03, 0.1); }
    A = B;
  }
}
/** Обломок, застрявший на проводе. */
function crumb(el, org, p, r, id) {
  const V = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].map((v, i) => v.map((q, j) => p[j] + q * r * (0.6 + 0.8 * hash(id, i, 5)) + (hash(id, i * 3 + j, 9) - 0.5) * r * 0.5)), k = Math.round(150 + 80 * hash(id, 3, 3)), tint = el.bond && hash(id, 4, 4) < 0.6 ? 0xb5543a : (k << 16) | (k << 8) | (k - 8);
  for (const a of [0, 1]) for (const b of [2, 3]) for (const c of [4, 5]) { const q = (a + b + c) % 2 ? [a, b, c] : [a, c, b], A = V[q[0]], B = V[q[1]], C = V[q[2]], ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], vx = C[0] - A[0], vy = C[1] - A[1], vz = C[2] - A[2]; let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1, f = nx * (A[0] - p[0]) + ny * (A[1] - p[1]) + nz * (A[2] - p[2]) < 0; if (f) { nx = -nx; ny = -ny; nz = -nz; }
    for (const P of f ? [A, C, B] : [A, B, C]) put(el, org, P[0], P[1], P[2], nx / l, ny / l, nz / l, P[0] + P[2], P[1], L.CONCRETE, 9, 0, tint); }
}

const ring = [[1, 0], [-0.5, 0.866], [-0.5, -0.866]];
function rod(el, org, x, y, z, dx, dy, len, side, bz) {
  const r = 0.0065, px = -dy, py = dx; // базис сечения: (p, n)
  let X = x, Y = y, Z = z;
  for (let s = 0; s < 3; s++) {
    const t = (s + 1) / 3, b = t * t * len;
    const NX = x + dx * len * t + px * side * b * 0.6, NY = y + dy * len * t + py * side * b * 0.6, NZ = z + bz * b * 0.6;
    for (let k = 0; k < 3; k++) {
      const a = ring[k], c = ring[(k + 1) % 3];
      const ax = px * a[0] * r, ay = py * a[0] * r, az = a[1] * r, cx = px * c[0] * r, cy = py * c[0] * r, cz = c[1] * r;
      const n1 = [px * a[0], py * a[0], a[1]], n2 = [px * c[0], py * c[0], c[1]];
      const v = (qx, qy, qz, n, u, w) => put(el, org, qx, qy, qz, n[0], n[1], n[2], u, w, L.METAL, 9, 0, 0x6b4a38);
      v(X + ax, Y + ay, Z + az, n1, 0, 0); v(X + cx, Y + cy, Z + cz, n2, 0.02, 0); v(NX + cx, NY + cy, NZ + cz, n2, 0.02, 0.1);
      v(X + ax, Y + ay, Z + az, n1, 0, 0); v(NX + cx, NY + cy, NZ + cz, n2, 0.02, 0.1); v(NX + ax, NY + ay, NZ + az, n1, 0, 0.1);
    }
    X = NX; Y = NY; Z = NZ;
  }
}

const ZERO = [0, 0, 0], FACES = [[0, 1, 2], [1, 2, 0], [2, 0, 1]];
/**
 * Деталь мебели: [cx,cy,cz, sx,sy,sz, layer, tint, fit, shape, tag, tilt].
 * fit=1 — натянуть текстуру на грань целиком. shape: больше нуля — фаска такого размера, -1/-2/-3 — цилиндр вдоль x/y/z, 'grid' — частая сетка, чтобы лист мог гнуться,
 * 'x+', 'y-', 'z+'… — накладка: прижата к чему-то спиной, лицо чуть меньше основания; 'xx', 'yy', 'zz' — лист без торцов; 'box' — все шесть граней.
 * tag — к чему относится деталь (p — филёнка, g — стекло), tilt=[ось, угол] — повернуть вокруг своей середины.
 */
export function buildBox(q, org) {
  const at = W.n, k = q[9]; if (k > 0) bevel(q, org, k); else if (k < 0) round(q, org, -k - 1); else if (k && k !== 'grid') plaque(q, org, 'xyz'.indexOf(k[0]), k[1]); else slabBox(q, org, k === 'grid' && BEND);
  if (q[11]) turn(at, q[0] - org[0], q[1] - org[1], q[2] - org[2], q[11][0], q[11][1]);
}
/** Повернуть вершины, записанные начиная с at, вокруг точки. */
function turn(at, cx, cy, cz, axis, a) {
  const c = Math.cos(a), s = Math.sin(a), u = (axis + 1) % 3, v = (axis + 2) % 3, C = [cx, cy, cz];
  for (let i = at; i < W.n; i++) { const o = i * 3, n = i * 4, x = W.p[o + u] - C[u], y = W.p[o + v] - C[v], nx = W.nr[n + u], ny = W.nr[n + v]; W.p[o + u] = C[u] + x * c - y * s; W.p[o + v] = C[v] + x * s + y * c; W.nr[n + u] = nx * c - ny * s; W.nr[n + v] = nx * s + ny * c; }
}
let BEND = false; // сетка нужна только мятым листам
/** Накладка: лицо и четыре скоса — дешевле коробки и мягче на вид. Или лист из двух граней. */
function plaque(q, org, n, side) {
  const c = [q[0] - org[0], q[1] - org[1], q[2] - org[2]], s = [q[3] / 2, q[4] / 2, q[5] / 2], layer = q[6], tint = q[7], fit = q[8], u = (n + 1) % 3, v = (n + 2) % 3, U = v === 1 ? u : v, Y = v === 1 ? v : u, two = side !== '+' && side !== '-', thin = s[n] < 0.04 && s[u] > 0.12 && s[v] > 0.12 ? 1 : 9;
  const o = fit ? 0 : hash(Math.round(c[0] * 50), Math.round(c[1] * 50), Math.round(c[2] * 50)) * 3, r = two ? 0 : Math.min(s[n] * 1.6, s[u] * 0.4, s[v] * 0.4);
  for (const g of two ? [1, -1] : side === '+' ? [1] : [-1]) {
    const flip = (U === u ? 1 : -1) * g, P = (a, b, top) => { const p = [0, 0, 0]; p[n] = c[n] + g * s[n] * (top ? 1 : -1); p[U] = c[U] + a * (s[U] - (top ? r : 0)); p[Y] = c[Y] + b * (s[Y] - (top ? r : 0)); return p; };
    const w = (a, b, top, na, nb) => { const p = P(a, b, top), N = [0, 0, 0]; N[n] = g * (na || nb ? 0.6 : 1); N[U] = na * 0.8; N[Y] = nb * 0.8; W.v(p[0], p[1], p[2], N[0], N[1], N[2], fit ? (a + 1) / 2 : p[U] - c[U] + o, fit ? (b + 1) / 2 : p[Y] - c[Y] + o, layer, thin, 0, tint); };
    const quad = (A, B, C, D) => { for (const k of flip > 0 ? [A, B, C, A, C, D] : [A, C, B, A, D, C]) w(...k); };
    quad([-1, -1, 1, 0, 0], [1, -1, 1, 0, 0], [1, 1, 1, 0, 0], [-1, 1, 1, 0, 0]); if (two) continue;
    quad([-1, -1, 0, 0, -1], [1, -1, 0, 0, -1], [1, -1, 1, 0, -1], [-1, -1, 1, 0, -1]); quad([1, -1, 0, 1, 0], [1, 1, 0, 1, 0], [1, 1, 1, 1, 0], [1, -1, 1, 1, 0]);
    quad([1, 1, 0, 0, 1], [-1, 1, 0, 0, 1], [-1, 1, 1, 0, 1], [1, 1, 1, 0, 1]); quad([-1, 1, 0, -1, 0], [-1, -1, 0, -1, 0], [-1, -1, 1, -1, 0], [-1, 1, 1, -1, 0]);
  }
}
function slabBox(q, org, grid) {
  const c = [q[0] - org[0], q[1] - org[1], q[2] - org[2]], s = [q[3] / 2, q[4] / 2, q[5] / 2], layer = q[6], tint = q[7], fit = q[8];
  for (const [n, u, v] of FACES) {
    const thin = s[n] < 0.04 && s[u] > 0.12 && s[v] > 0.12 ? 1 : 9; // лист: осколок пробивает его насквозь
    for (const sg of [1, -1]) {
      const nn = [0, 0, 0]; nn[n] = sg;
      // вертикальная ось текстуры — y, если грань не горизонтальна
      const U = v === 1 ? u : v, Y = v === 1 ? v : u, flip = (U === u ? 1 : -1) * sg;
      const pt = (a, b) => { const p = [0, 0, 0]; p[n] = c[n] + sg * s[n]; p[U] = c[U] + a * s[U]; p[Y] = c[Y] + b * s[Y]; return p; };
      const su = fit ? 1 : s[U] * 2, sv = fit ? 1 : s[Y] * 2, o = fit ? 0 : hash(Math.round(c[0] * 50), Math.round(c[1] * 50), Math.round(c[2] * 50)) * 3;
      const w = (a, b) => { const p = pt(a * 2 - 1, b * 2 - 1); W.v(p[0], p[1], p[2], nn[0], nn[1], nn[2], a * su + o, b * sv + o, layer, thin, 0, tint); };
      const nu = grid && thin === 1 ? Math.ceil(su / 0.1) : 1, nv = grid && thin === 1 ? Math.ceil(sv / 0.1) : 1;
      for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = i / nu, b = j / nv, a1 = (i + 1) / nu, b1 = (j + 1) / nv; if (flip > 0) { w(a, b); w(a1, b); w(a1, b1); w(a, b); w(a1, b1); w(a, b1); } else { w(a, b); w(a1, b1); w(a1, b); w(a, b); w(a, b1); w(a1, b1); } }
    }
  }
}
/** Коробка со снятыми фасками. Нормали фаски переходят от грани к грани, поэтому край кажется круглым. */
function bevel(q, org, r) {
  const c = [q[0] - org[0], q[1] - org[1], q[2] - org[2]], s = [q[3] / 2, q[4] / 2, q[5] / 2], layer = q[6], tint = q[7]; r = Math.min(r, s[0] * 0.98, s[1] * 0.98, s[2] * 0.98);
  const o = hash(Math.round(c[0] * 50), Math.round(c[1] * 50), Math.round(c[2] * 50)) * 3;
  const vt = (g, n, m) => { // угол g=[±1,±1,±1], лежащий на грани n; m — грань, по которой считаем текстуру
    const p = [0, 1, 2].map((i) => c[i] + g[i] * (i === n ? s[i] : s[i] - r)), U = m === 0 ? 2 : 0, Y = m === 1 ? 2 : 1; W.v(p[0], p[1], p[2], n === 0 ? g[0] : 0, n === 1 ? g[1] : 0, n === 2 ? g[2] : 0, p[U] - c[U] + o, p[Y] - c[Y] + o, layer, 9, 0, tint); };
  const poly = (L, out, m) => { // выпуклый многоугольник; обход — наружу
    const P = L.map(([g, n]) => [0, 1, 2].map((i) => g[i] * (i === n ? s[i] : s[i] - r))), a = P[0], b = P[1], d = P[2], x = (b[1] - a[1]) * (d[2] - a[2]) - (b[2] - a[2]) * (d[1] - a[1]), y = (b[2] - a[2]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[2] - a[2]), z = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]);
    const K = x * out[0] + y * out[1] + z * out[2] > 0 ? L : [...L].reverse(); for (let i = 1; i < K.length - 1; i++) for (const j of [0, i, i + 1]) vt(K[j][0], K[j][1], m); };
  const g3 = (n, a, u, b, v, d) => { const g = [0, 0, 0]; g[n] = a; g[u] = b; g[v] = d; return g; };
  for (const [n, u, v] of FACES) for (const a of [1, -1]) { const out = [0, 0, 0]; out[n] = a; poly([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([b, d]) => [g3(n, a, u, b, v, d), n]), out, n); }
  for (const [n, u, v] of FACES) for (const a of [1, -1]) for (const b of [1, -1]) { const out = [0, 0, 0]; out[n] = a; out[u] = b; poly([[g3(n, a, u, b, v, -1), n], [g3(n, a, u, b, v, 1), n], [g3(n, a, u, b, v, 1), u], [g3(n, a, u, b, v, -1), u]], out, n); }
  for (const x of [1, -1]) for (const y of [1, -1]) for (const z of [1, -1]) poly([[[x, y, z], 0], [[x, y, z], 1], [[x, y, z], 2]], [x, y, z], 1);
}
/** Цилиндр, вписанный в коробку. */
function round(q, org, ax) {
  const c = [q[0] - org[0], q[1] - org[1], q[2] - org[2]], s = [q[3] / 2, q[4] / 2, q[5] / 2], layer = q[6], tint = q[7], u = (ax + 1) % 3, v = (ax + 2) % 3, R = Math.max(s[u], s[v]), n = R > 0.12 ? 14 : R > 0.03 ? 10 : 6;
  const P = (a, e) => { const p = [0, 0, 0]; p[ax] = c[ax] + e * s[ax]; p[u] = c[u] + Math.cos(a) * s[u]; p[v] = c[v] + Math.sin(a) * s[v]; return p; }, N = (a) => { const p = [0, 0, 0]; p[u] = Math.cos(a); p[v] = Math.sin(a); return p; };
  const w = (p, m, a, b) => W.v(p[0], p[1], p[2], m[0], m[1], m[2], a, b, layer, 9, 0, tint), E = [0, 0, 0]; E[ax] = 1; const F = E.map((x) => -x);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 6.28319, b = ((i + 1) / n) * 6.28319, A = P(a, -1), B = P(b, -1), C = P(b, 1), D = P(a, 1), na = N(a), nb = N(b), ua = a * R, ub = b * R, h = s[ax] * 2;
    w(A, na, ua, 0); w(B, nb, ub, 0); w(C, nb, ub, h); w(A, na, ua, 0); w(C, nb, ub, h); w(D, na, ua, h);
    if (i > 0 && i < n - 1) { const o = P(0, 1), l = P(0, -1), t = (p) => [p[u] - c[u], p[v] - c[v]]; w(o, E, ...t(o)); w(D, E, ...t(D)); w(C, E, ...t(C)); w(l, F, ...t(l)); w(B, F, ...t(B)); w(A, F, ...t(A)); }
  }
}

/** Вещь целиком: детали, затем вмятины (dents: [x, y, глубина, радиус] вдоль z) и пробоины от пуль (marks: [x, y, r, зерно, толщина, железо]). */
export function propMesh(p) {
  BEND = !!p.dents?.length; for (const q of p.boxes) buildBox(q, ZERO); BEND = false;
  if (p.marks) for (const m of p.marks) punch(...m);
  if (p.dents?.length) for (let i = 0; i < W.n; i++) {
    const o = i * 3, n = i * 4, x = W.p[o], y = W.p[o + 1]; let z = 0, gx = 0, gy = 0;
    for (const [a, b, d, r] of p.dents) { const dx = (x - a) / r, dy = (y - b) / r, l = dx * dx + dy * dy; if (l >= 1) continue; const k = 1 - l; z += d * k * k; gx -= (4 * d * k * dx) / r; gy -= (4 * d * k * dy) / r; }
    if (!z) continue; W.p[o + 2] += z; const nz = W.nr[n + 2] / 127; if (Math.abs(nz) > 0.4) { const X = W.nr[n] / 127 - gx * nz, Y = W.nr[n + 1] / 127 - gy * nz, l = Math.hypot(X, Y, nz); W.nr[n] = (X / l) * 127; W.nr[n + 1] = (Y / l) * 127; W.nr[n + 2] = (nz / l) * 127; }
  }
  return W.take();
}
/** Пробоина в листе: чёрное рваное пятно и отогнутый край с обеих сторон. */
function punch(x, y, r, id, t, iron) {
  const n = 8, R = Array.from({ length: n }, (_, i) => r * (0.55 + 0.75 * hash(id, i, 3))), a = (i) => (i / n) * 6.28319 + hash(id, 1, 1) * 6, lay = iron ? L.METAL : L.WOOD, rim = iron ? 0xd8d6d0 : 0xe8c48c;
  for (const s of [1, -1]) for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, p = (q, k, z) => [x + Math.cos(a(q)) * R[q] * k, y + Math.sin(a(q)) * R[q] * k, s * (t / 2 + z)], A = p(i, 1, 0.006), B = p(j, 1, 0.006), C = p(j, 1.5 + 0.5 * hash(id, j, 7), 0.0016), D = p(i, 1.5 + 0.5 * hash(id, i, 7), 0.0016), O = [x, y, s * (t / 2 + 0.0035)];
    const tri = (P, tint, l) => { for (const v of s > 0 ? P : [P[0], P[2], P[1]]) W.v(v[0], v[1], v[2], 0, 0, s, v[0], v[1], l, 9, 0, tint); }; tri([O, A, B], 0x050404, L.METAL); tri([A, D, C], rim, lay); tri([A, C, B], rim, lay);
  }
}

/** Меш стоящего элемента вместе с закреплённым на нём декором. */
export function elementMesh(el, coarse = false) {
  const cells = [...el.cells].filter((c) => !c.cluster), O = [0, 0, 0];
  COARSE = coarse; HANG = true; buildCells(cells, (c) => !c.cluster, O); COARSE = HANG = false;
  for (const d of el.decor) if (!d.gone && !d.host) for (const q of d.boxes) buildBox(q, O);
  return W.take();
}

export function clusterMesh(k, coarse = false) {
  COARSE = coarse; const d = clusterModel(k); COARSE = false; return d;
}
/** Обломок кладки издали: те же очертания и цвет, но без отдельных кирпичей. */
function lumpLite(el, cells, same, org) {
  const n = el.bond.n, dz = el.t / n, H = el.t / 2;
  for (const c of cells) {
    const P = c.poly, ne = P.length / 2, l0 = Math.round((H - c.z1) / dz), l1 = Math.round((H - c.z0) / dz), id = Math.round(c.cx * 40), r = rowAt(el, c.cy), mid = el.bond.lays[Math.min(n - 1, (l0 + l1) >> 1)];
    for (const [z, sg, skin, layer, tint, l] of [[c.z1, 1, l0 === 0, el.front, el.tint, l0], [c.z0, -1, l1 === n, el.back, el.tint2 ?? 0xffffff, l1 - 1]])
      for (let i = 1; i < ne - 1; i++) for (const j of sg > 0 ? [0, i, i + 1] : [0, i + 1, i]) put(el, org, P[j * 2], P[j * 2 + 1], z, 0, 0, sg, sg * P[j * 2] + el.uo, P[j * 2 + 1] + el.vo, skin ? layer : el.bond.lays[clamp(l, 0, n - 1)], 9, 0, skin ? tint : hue(el, l, r, id));
    for (const [a, b, i] of exposedSpans(c, same)) { const [x0, y0, x1, y1] = edgeOf(c, i), l = Math.hypot(x1 - x0, y1 - y0); if (l < 1e-4) continue; SIDE[0][0] = lerp(x0, x1, a); SIDE[0][1] = lerp(y0, y1, a); SIDE[1][0] = lerp(x0, x1, b); SIDE[1][1] = lerp(y0, y1, b); quad(el, org, SIDE[0], SIDE[1], c.z1, c.z0, (y1 - y0) / l, (x0 - x1) / l, a * l, b * l, mid, hue(el, 1, r + i, id)); }
  }
}
function clusterModel(k) {
  const mine = (c) => c.cluster === k, rest = [], lumps = new Map();
  for (const c of k.cells) if (c.el.bond) { const L = lumps.get(c.el); if (L) L.push(c); else lumps.set(c.el, [c]); } else rest.push(c);
  buildCells(rest, mine, k.origin); for (const [el, L] of lumps) (COARSE ? lumpLite : lump)(el, L, mine, k.origin);
  for (const d of k.decor) for (const q of d.boxes) buildBox(q, k.origin);
  return W.take();
}

export const boxesMesh = (boxes) => propMesh({ boxes });
