// Сборка меша из ячеек: лицевые грани, торцы, рваные изломы, арматура, декор.

import { exposedSpans, edgeOf } from './Structure.js';
import { noise2, hash, smoothstep, lerp } from '../core/math.js';
import { L } from '../world/layers.js';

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
const KIND = { none: 0, seam: 2, rim: 3 }; // (0..1] — трещина

// Поле искажений: делает линии излома рваными, но одинаковыми у соседних ячеек.
function warp(el, x, y, out) {
  const m = el._maskOff ? 0 : smoothstep(0.0, 0.14, el.distToOutline(x, y));
  const s = el.id * 7;
  out[0] = x + m * (noise2(x * 5.1, y * 5.1, s) * 0.045 + noise2(x * 17, y * 17, s + 1) * 0.016);
  out[1] = y + m * (noise2(x * 5.1 + 40, y * 5.1, s + 2) * 0.045 + noise2(x * 17 + 40, y * 17, s + 3) * 0.016);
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
    const fresh = !el.pristine;
    const spans = exposedSpans(c, same);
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
      for (const s of op) { ts.push(s[0], s[1]); if (!ext) { const k = Math.ceil(((s[1] - s[0]) * len) / 0.13); for (let q = 1; q < k; q++) ts.push(lerp(s[0], s[1], q / k)); } }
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
        const uo = el.uo, vo = el.vo;
        put(el, origin, cx, cy, h, 0, 0, 1, cx + uo, cy + vo, el.front, dist, kind, tint);
        put(el, origin, a[0], a[1], h, 0, 0, 1, a[0] + uo, a[1] + vo, el.front, 0, kind, tint);
        put(el, origin, b[0], b[1], h, 0, 0, 1, b[0] + uo, b[1] + vo, el.front, 0, kind, tint);
        const kb = kind === KIND.seam ? KIND.none : kind;
        put(el, origin, cx, cy, -h, 0, 0, -1, -cx + uo, cy + vo, el.back, dist, kb, tint2);
        put(el, origin, b[0], b[1], -h, 0, 0, -1, -b[0] + uo, b[1] + vo, el.back, 0, kb, tint2);
        put(el, origin, a[0], a[1], -h, 0, 0, -1, -a[0] + uo, a[1] + vo, el.back, 0, kb, tint2);
        if (isOpen) {
          if (ext) {
            const u0 = t0 * len, u1 = t1 * len, st = kind === KIND.seam ? 0x3a3835 : el.side === L.METAL ? 0xa8acae : 0xffffff; // торцы в шве промазаны мастикой
            quad(el, origin, a, b, h, -h, nx, ny, u0, u1, el.side, st);
          } else rough(el, origin, a, b, h, nx, ny, t0 * len + x0, t1 * len + x0);
        }
        a[0] = b[0]; a[1] = b[1]; a[2] = b[2];
        t0 = t1;
      }
      if (!ext && el.reinf) for (const s of op) rebar(el, origin, lerp(x0, x1, s[0]), lerp(y0, y1, s[0]), lerp(x0, x1, s[1]), lerp(y0, y1, s[1]), nx, ny, c.vol < 0.05 ? 0.35 : 0.8);
    }
  }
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
  const rows = el.t > 0.12 ? 3 : 2, s = el.id * 13 + 5;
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

const FACES = [[0, 1, 2], [1, 2, 0], [2, 0, 1]];
/** Коробка: [cx,cy,cz, sx,sy,sz, layer, tint, fit]. fit=1 — натянуть текстуру на грань целиком. */
export function buildBox(q, org) {
  const c = [q[0] - org[0], q[1] - org[1], q[2] - org[2]], s = [q[3] / 2, q[4] / 2, q[5] / 2], layer = q[6], tint = q[7], fit = q[8];
  for (const [n, u, v] of FACES) for (const sg of [1, -1]) {
    const nn = [0, 0, 0]; nn[n] = sg;
    // вертикальная ось текстуры — y, если грань не горизонтальна
    const U = v === 1 ? u : v, Y = v === 1 ? v : u, flip = (U === u ? 1 : -1) * sg;
    const pt = (a, b) => { const p = [0, 0, 0]; p[n] = c[n] + sg * s[n]; p[U] = c[U] + a * s[U]; p[Y] = c[Y] + b * s[Y]; return p; };
    const A = pt(-1, -1), B = pt(1, -1), C = pt(1, 1), D = pt(-1, 1);
    const su = fit ? 1 : s[U] * 2, sv = fit ? 1 : s[Y] * 2, o = fit ? 0 : hash(Math.round(c[0] * 50), Math.round(c[1] * 50), Math.round(c[2] * 50)) * 3;
    const w = (p, a, b) => W.v(p[0], p[1], p[2], nn[0], nn[1], nn[2], a * su + o, b * sv + o, layer, 9, 0, tint);
    if (flip > 0) { w(A, 0, 0); w(B, 1, 0); w(C, 1, 1); w(A, 0, 0); w(C, 1, 1); w(D, 0, 1); } else { w(A, 0, 0); w(C, 1, 1); w(B, 1, 0); w(A, 0, 0); w(D, 0, 1); w(C, 1, 1); }
  }
}

/** Меш стоящего элемента вместе с закреплённым на нём декором. */
export function elementMesh(el) {
  const cells = [...el.cells].filter((c) => !c.cluster), O = [0, 0, 0];
  buildCells(cells, (c) => !c.cluster, O);
  for (const d of el.decor) if (!d.gone && !d.host) for (const q of d.boxes) buildBox(q, O);
  return W.take();
}

export function clusterMesh(k) {
  buildCells(k.cells, (c) => c.cluster === k, k.origin);
  for (const d of k.decor) for (const q of d.boxes) buildBox(q, k.origin);
  return W.take();
}

export function boxesMesh(boxes) {
  for (const q of boxes) buildBox(q, [0, 0, 0]);
  return W.take();
}
