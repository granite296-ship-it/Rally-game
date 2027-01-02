// Набор для моделей техники: тела с фасками, точёные детали, трубы, обводы по сечениям. Работает в Node, в игру попадает готовый файл.
// Оси: x — вперёд, y — вверх, z — вправо. Метры.

export const V = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], mul: (a, k) => [a[0] * k, a[1] * k, a[2] * k],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: (a) => Math.hypot(...a), norm: (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, mix: (a, b, t) => a.map((v, i) => v + (b[i] - v) * t),
};
const { add, sub, mul, dot, cross, norm, len } = V;
const I4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; // по строкам
const mm = (a, b) => { const o = new Array(16).fill(0); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) o[i * 4 + j] += a[i * 4 + k] * b[k * 4 + j]; return o; };
const rot = (ax, t) => { const c = Math.cos(t), s = Math.sin(t); return ax === 0 ? [1, 0, 0, 0, 0, c, -s, 0, 0, s, c, 0, 0, 0, 0, 1] : ax === 1 ? [c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0, 0, 0, 0, 1] : [c, -s, 0, 0, s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; };

/** Краски: цвет (sRGB), камуфляж 0..1, шероховатость, металл, вид (0 краска, 1 резина, 2 стекло, 3 ткань, 4 свет, 5 голый металл). */
export const PAINT = {
  hull: [0x5a6048, 1, 0.72, 0.05, 0], dark: [0x23251f, 0, 0.8, 0.1, 0], black: [0x0c0c0c, 0, 0.9, 0, 0], rubber: [0x191816, 0, 0.92, 0, 1], steel: [0x6d6a64, 0, 0.45, 0.85, 5], iron: [0x3a3430, 0, 0.7, 0.6, 5], glass: [0x0b1318, 0, 0.06, 0.1, 2],
  lens: [0x30180c, 0, 0.05, 0.3, 2], cloth: [0x50533f, 0.75, 0.95, 0, 3], canvas: [0x6a6349, 0.2, 0.96, 0, 3], white: [0xd8d6cc, 0, 0.6, 0, 0], red: [0x8e1d14, 0, 0.45, 0, 0], amber: [0xb8661a, 0, 0.35, 0, 0], wood: [0x6b4c2e, 0, 0.85, 0, 0], lamp: [0xdadfe0, 0, 0.1, 0.3, 2], burnt: [0x2b221c, 0, 0.8, 0.4, 5], grey: [0x777a78, 0, 0.6, 0.2, 0], seam: [0x15160f, 0, 0.95, 0, 0],
};

export class Kit {
  constructor(lod = 0) { this.lod = lod; this.m = I4; this.flip = false; this.p = PAINT.hull; this.T = []; } // T: [pos9, nor9, краска]
  paint(name, fn) { const w = this.p; this.p = typeof name === 'string' ? PAINT[name] : name; if (!this.p) throw new Error(`нет краски ${name}`); if (fn) { fn(); this.p = w; } return this; }
  with(M, fn) { const w = this.m, f = this.flip; this.m = mm(w, M); if (M.flip) this.flip = !f; fn(); this.m = w; this.flip = f; }
  /** Сместить и повернуть (радианы): сперва рыскание y, потом тангаж z, потом крен x. */
  at(x, y, z, fn, { yaw = 0, pitch = 0, roll = 0, k = 1 } = {}) { let M = [k, 0, 0, x, 0, k, 0, y, 0, 0, k, z, 0, 0, 0, 1]; if (yaw) M = mm(M, rot(1, yaw)); if (pitch) M = mm(M, rot(2, pitch)); if (roll) M = mm(M, rot(0, roll)); this.with(M, fn); }
  /** То же справа и слева. */
  both(fn) { fn(1); const M = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1]; M.flip = true; this.with(M, () => fn(-1)); }
  fine(fn) { if (this.lod < 1) fn(); } // мелочь: только вблизи
  mid(fn) { if (this.lod < 2) fn(); }
  seg(n) { return Math.max(5, Math.round(n * [1, 0.5, 0.3][this.lod])); }

  tri(a, b, c, na, nb, nc) {
    const M = this.m, P = (v) => [M[0] * v[0] + M[1] * v[1] + M[2] * v[2] + M[3], M[4] * v[0] + M[5] * v[1] + M[6] * v[2] + M[7], M[8] * v[0] + M[9] * v[1] + M[10] * v[2] + M[11]], N = (v) => norm([M[0] * v[0] + M[1] * v[1] + M[2] * v[2], M[4] * v[0] + M[5] * v[1] + M[6] * v[2], M[8] * v[0] + M[9] * v[1] + M[10] * v[2]]);
    if (!na) { const g = cross(sub(b, a), sub(c, a)); if (len(g) < 1e-12) return; na = nb = nc = norm(g); } const t = this.flip ? [P(a), P(c), P(b), N(na), N(nc), N(nb)] : [P(a), P(b), P(c), N(na), N(nb), N(nc)];
    if (!t.flat().every(Number.isFinite)) { this.bad = (this.bad || 0) + 1; if (this.bad < 3) console.log('не число', new Error().stack.split('\n').slice(2, 6).join(' | ')); return; } if (len(cross(sub(t[1], t[0]), sub(t[2], t[0]))) < 1e-10) return; this.T.push([t[0], t[1], t[2], t[3], t[4], t[5], this.p]);
  }
  quad(a, b, c, d, n) { const [p, q, r, s] = n || []; this.tri(a, b, c, p, q, r); this.tri(a, c, d, p, r, s); }

  /** Многогранник с фаской c: грани плоские, по фаске нормаль плавно перетекает — край блестит, как у настоящего металла. */
  solid(P, F, c = 0.01) {
    if (this.lod > 1) c = 0; { let vol = 0; for (const f of F) for (let i = 1; i < f.length - 1; i++) vol += dot(sub(P[f[0]], P[0]), cross(sub(P[f[i]], P[0]), sub(P[f[i + 1]], P[0]))); if (vol < 0) F = F.map((f) => [...f].reverse()); } // грани сами смотрят наружу
    const N = F.map((f) => { let n = [0, 0, 0]; for (let i = 1; i < f.length - 1; i++) n = add(n, cross(sub(P[f[i]], P[f[0]]), sub(P[f[i + 1]], P[f[0]]))); return norm(n); }), corner = new Map(), edge = new Map();
    F.forEach((f, k) => {
      const n = f.length, q = f.map((v, i) => { if (!c) return P[v]; const a = P[f[(i + n - 1) % n]], b = P[f[(i + 1) % n]], p = P[v], u = sub(a, p), w = sub(b, p), lu = len(u), lw = len(w), U = mul(u, 1 / lu), W = mul(w, 1 / lw), co = dot(U, W), s = Math.sqrt(Math.max(1e-4, 1 - co * co)), d = Math.min(c / s, lu * 0.3, lw * 0.3), side = dot(cross(W, U), N[k]) < 0 ? -1 : 1; return add(p, mul(add(U, W), d * side)); });
      f.forEach((v, i) => { const w = f[(i + 1) % n]; edge.set(`${v}|${w}`, [q[i], q[(i + 1) % n], k]); let m = corner.get(v); if (!m) corner.set(v, m = []); m.push([q[i], k, f[(i + n - 1) % n], w]); });
      this.fan(q, N[k]);
    });
    if (!c) return;
    for (const [key, [a, b, k]] of edge) { const [v, w] = key.split('|'), e = edge.get(`${w}|${v}`); if (!e || +v > +w) continue; const [b2, a2, j] = e; if (dot(N[k], N[j]) > 0.9999) { continue; } this.quad(b, a, a2, b2, [N[k], N[k], N[j], N[j]]); }
    for (const [, L] of corner) { // вокруг вершины: по порядку граней
      if (L.length < 3) continue; const o = [L[0]], S = L.slice(1); while (S.length) { const l = o.at(-1), i = S.findIndex((e) => e[3] === l[2]); if (i < 0) break; o.push(S.splice(i, 1)[0]); } if (o.length < 3) continue;
      for (let i = 1; i < o.length - 1; i++) this.tri(o[0][0], o[i + 1][0], o[i][0], N[o[0][1]], N[o[i + 1][1]], N[o[i][1]]);
    }
  }
  /** Плоский многоугольник, можно вогнутый. */
  fan(q, n) {
    const L = q.map((_, i) => i), ins = (p, a, b, c) => dot(cross(sub(b, a), sub(p, a)), n) >= -1e-12 && dot(cross(sub(c, b), sub(p, b)), n) >= -1e-12 && dot(cross(sub(a, c), sub(p, c)), n) >= -1e-12; let g = 0;
    while (L.length > 3 && g++ < 400) { let ok = false; for (let i = 0; i < L.length; i++) { const a = L[(i + L.length - 1) % L.length], b = L[i], c = L[(i + 1) % L.length]; if (dot(cross(sub(q[b], q[a]), sub(q[c], q[b])), n) <= 1e-12) continue; if (L.some((v) => v !== a && v !== b && v !== c && ins(q[v], q[a], q[b], q[c]))) continue; this.tri(q[a], q[b], q[c], n, n, n); L.splice(i, 1); ok = true; break; } if (!ok) break; }
    for (let i = 1; i < L.length - 1; i++) this.tri(q[L[0]], q[L[i]], q[L[i + 1]], n, n, n);
  }
  /** Коробка: середина, размеры, фаска. */
  box(x, y, z, a, b, d, c = Math.min(0.012, Math.min(a, b, d) * 0.22)) {
    const [h, v, w] = [a / 2, b / 2, d / 2], P = [[-h, -v, -w], [h, -v, -w], [h, v, -w], [-h, v, -w], [-h, -v, w], [h, -v, w], [h, v, w], [-h, v, w]].map((p) => add(p, [x, y, z])); this.solid(P, [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [3, 7, 6, 2], [1, 2, 6, 5], [0, 4, 7, 3]], c);
  }
  /** Ярусы: [{ y, p: [[x, z], ...] }], точек поровну; снизу вверх. cap — закрывать ли низ. */
  stack(R, c = 0.012, low = true) {
    const n = R[0].p.length, area = R[0].p.reduce((s, [x, z], i) => { const [a, b] = R[0].p[(i + 1) % n]; return s + x * b - a * z; }, 0), P = R.flatMap((r) => r.p.map(([x, z, y]) => [x, y ?? r.y, z])), F = [], ring = (k) => R[0].p.map((_, i) => k * n + i); // area > 0: сверху по часовой
    for (let k = 0; k < R.length - 1; k++) for (let i = 0; i < n; i++) { const j = (i + 1) % n, f = [k * n + i, (k + 1) * n + i, (k + 1) * n + j, k * n + j]; F.push(area > 0 ? f : f.reverse()); }
    if (low) F.push(area > 0 ? ring(0) : ring(0).reverse()); F.push(area > 0 ? ring(R.length - 1).reverse() : ring(R.length - 1)); this.solid(P, F, c);
  }
  /** Боковой силуэт [[x, y], ...], вытянутый по z от a до b. */
  side(p, a, b, c = 0.01) { const n = p.length, ar = p.reduce((s, [x, y], i) => { const [u, v] = p[(i + 1) % n]; return s + x * v - u * y; }, 0), q = ar > 0 ? p : [...p].reverse(), P = [...q.map(([x, y]) => [x, y, a]), ...q.map(([x, y]) => [x, y, b])], F = [q.map((_, i) => n - 1 - i), q.map((_, i) => n + i)]; for (let i = 0; i < n; i++) { const j = (i + 1) % n; F.push([i, j, n + j, n + i]); } this.solid(P, F, c); }
  /** Силуэт сверху [[x, z], ...] от высоты a до b. */
  slab(p, a, b, c = 0.01) { this.stack([{ y: a, p }, { y: b, p }], c); }
  /** Лист толщиной t по точкам в пространстве (в одной плоскости). */
  plate(p, t = 0.02, c = 0.004) { const n = norm(cross(sub(p[1], p[0]), sub(p[2], p[0]))), m = p.length, P = [...p, ...p.map((v) => sub(v, mul(n, t)))], F = [p.map((_, i) => i), p.map((_, i) => 2 * m - 1 - i)]; for (let i = 0; i < m; i++) { const j = (i + 1) % m; F.push([j, i, m + i, m + j]); } this.solid(P, F, c); }

  /** Тело вращения: профиль [[t, r], ...] вдоль оси от a в сторону d. Острые переломы профиля остаются острыми. */
  lathe(prof, a = [0, 0, 0], d = [1, 0, 0], seg = 24, { arc = 6.2831853, from = 0 } = {}) {
    seg = this.seg(seg); d = norm(d); const u = norm(cross(Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], d)), v = cross(d, u), n = prof.length, sn = []; for (let i = 0; i < n - 1; i++) { const [t0, r0] = prof[i], [t1, r1] = prof[i + 1], l = Math.hypot(t1 - t0, r1 - r0) || 1; sn.push([-(r1 - r0) / l, (t1 - t0) / l]); }
    const nor = (i, e) => { const s = sn[i], o = sn[e ? i + 1 : i - 1]; if (!o || s[0] * o[0] + s[1] * o[1] < 0.78) return s; const k = Math.hypot(s[0] + o[0], s[1] + o[1]); return [(s[0] + o[0]) / k, (s[1] + o[1]) / k]; };
    const at = (t, r, q) => add(a, add(mul(d, t), add(mul(u, r * Math.cos(q)), mul(v, r * Math.sin(q))))), dir = ([t, r], q) => add(mul(d, t), add(mul(u, r * Math.cos(q)), mul(v, r * Math.sin(q))));
    for (let i = 0; i < n - 1; i++) { const A = nor(i, 0), B = nor(i, 1), [t0, r0] = prof[i], [t1, r1] = prof[i + 1]; for (let k = 0; k < seg; k++) { const q = from + (arc * k) / seg, w = from + (arc * (k + 1)) / seg; this.quad(at(t0, r0, q), at(t0, r0, w), at(t1, r1, w), at(t1, r1, q), [dir(A, q), dir(A, w), dir(B, w), dir(B, q)]); } }
  }
  /** Цилиндр между точками с закрытыми торцами и фаской. */
  cyl(a, b, r, r1 = r, seg = 16, c = Math.min(0.008, r * 0.25, len(sub(b, a)) * 0.3)) { const l = len(sub(b, a)); if (this.lod > 1) c = 0; this.lathe(c ? [[0, 0], [0, r - c], [c, r], [l - c, r1], [l, r1 - c], [l, 0]] : [[0, 0], [0, r], [l, r1], [l, 0]], a, sub(b, a), seg); }
  /** Труба по точкам; round — скруглить повороты. */
  tube(p, r, seg = 6, { shut = false, round = 0, ends = true } = {}) {
    if (round) p = this.bend(p, round); seg = this.lod > 1 ? 3 : this.lod ? Math.min(seg, 5) : seg; const n = p.length, tan = p.map((q, i) => norm(sub(p[shut ? (i + 1) % n : Math.min(n - 1, i + 1)], p[shut ? (i + n - 1) % n : Math.max(0, i - 1)]))); let u = norm(cross(Math.abs(tan[0][1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], tan[0])); const R = [];
    for (let i = 0; i < n; i++) { u = norm(sub(u, mul(tan[i], dot(u, tan[i])))); const v = cross(tan[i], u); R.push(Array.from({ length: seg }, (_, k) => { const q = (k / seg) * 6.2831853, o = add(mul(u, Math.cos(q)), mul(v, Math.sin(q))); return [add(p[i], mul(o, r)), o]; })); }
    for (let i = 0; i < n - (shut ? 0 : 1); i++) { const A = R[i], B = R[(i + 1) % n]; for (let k = 0; k < seg; k++) { const j = (k + 1) % seg; this.quad(A[k][0], A[j][0], B[j][0], B[k][0], [A[k][1], A[j][1], B[j][1], B[k][1]]); } }
    if (!shut && ends) { this.fan(R[0].map((q) => q[0]).reverse(), mul(tan[0], -1)); this.fan(R[n - 1].map((q) => q[0]), tan[n - 1]); }
  }
  bend(p, r) { const o = [p[0]]; for (let i = 1; i < p.length - 1; i++) { const a = sub(p[i - 1], p[i]), b = sub(p[i + 1], p[i]), d = Math.min(r, len(a) * 0.48, len(b) * 0.48), A = add(p[i], mul(norm(a), d)), B = add(p[i], mul(norm(b), d)), n = this.lod ? 2 : 4; for (let k = 0; k <= n; k++) { const t = k / n; o.push(V.mix(V.mix(A, p[i], t), V.mix(p[i], B, t), t)); } } o.push(p.at(-1)); return o; }
  /** Обвод по сечениям: S(t, q) → точка, t 0..1 вдоль, q 0..1 вокруг (замкнут). Нормали гладкие. hole(t, q) — не рисовать. */
  loft(S, nt, nq, { shut = true, hole = null, out = 1, t0 = 0, t1 = 1, q0 = 0, q1 = 1, ease = null, lo = 0, hi = 1 } = {}) {
    const k = [1, 0.5, 0.3][this.lod]; nt = Math.max(4, Math.round(nt * k)); nq = Math.max(6, Math.round(nq * k)); const e = 1e-3, N = (t, q) => { const a = sub(S(Math.min(hi, t + e), q), S(Math.max(lo, t - e), q)), b = sub(S(t, q + e), S(t, q - e)), n = cross(a, b); return len(n) < 1e-14 ? null : mul(norm(n), out); }, G = [];
    for (let i = 0; i <= nt; i++) { const t = t0 + (t1 - t0) * (ease ? ease(i / nt) : i / nt), L = []; for (let j = 0; j <= nq; j++) { const q = q0 + ((q1 - q0) * j) / nq; L.push([S(t, q), N(t, q) || N(Math.min(hi - 0.01, Math.max(lo + 0.01, t)), q) || [t < 0.5 ? 1 : -1, 0, 0]]); } G.push(L); }
    for (let i = 0; i < nt; i++) for (let j = 0; j < nq; j++) { if (hole?.(t0 + ((t1 - t0) * (i + 0.5)) / nt, q0 + ((q1 - q0) * (j + 0.5)) / nq)) continue; const a = G[i][j], b = G[i + 1][j], c = G[i + 1][j + 1], d = G[i][j + 1]; if (out > 0) this.quad(a[0], b[0], c[0], d[0], [a[1], b[1], c[1], d[1]]); else this.quad(a[0], d[0], c[0], b[0], [a[1], d[1], c[1], b[1]]); }
    void shut;
  }
  /** Брус между точками: ширина w поперёк, высота h вдоль up. */
  beam(a, b, w, h, up = [0, 1, 0], c = 0.004) { const d = norm(sub(b, a)), s = norm(cross(d, up)), u = cross(s, d), P = []; for (const q of [a, b]) for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) P.push(add(q, add(mul(s, (i * w) / 2), mul(u, (j * h) / 2)))); this.solid(P, [[0, 1, 2, 3].reverse(), [4, 5, 6, 7], [0, 4, 5, 1], [1, 5, 6, 2], [2, 6, 7, 3], [3, 7, 4, 0]].map((f) => [...f].reverse()), c); }
  /** Крыло, киль, лопасть: сечения [{ p: передняя кромка, c: хорда, t: толщина, n: куда верх }], хорда идёт по dir. */
  wing(S, dir = [-1, 0, 0], caps = true) {
    const F = [[0, 0], [0.02, 0.30], [0.08, 0.68], [0.20, 0.97], [0.36, 1], [0.60, 0.74], [0.82, 0.36], [1, 0.03]], prof = [...F, ...F.slice(1).reverse().map(([x, y]) => [x, -y])], n = prof.length, R = S.map((s) => prof.map(([x, y]) => add(s.p, add(mul(s.d || dir, x * s.c), mul(s.n, y * s.t * s.c * 0.5))))), cen = (r) => mul(r.reduce(add, [0, 0, 0]), 1 / n);
    const A = cen(R[0]), B = cen(R[1]), probe = cross(sub(R[0][1], R[0][0]), sub(R[1][0], R[0][0])), sign = dot(probe, sub(R[0][0], A)) > 0 ? 1 : -1; void B;
    const N = R.map((r, i) => r.map((p, k) => { const a = sub(r[(k + 1) % n], r[(k + n - 1) % n]), b = sub(R[Math.min(R.length - 1, i + 1)][k], R[Math.max(0, i - 1)][k]); return mul(norm(cross(a, b)), sign); }));
    for (let i = 0; i < R.length - 1; i++) for (let k = 0; k < n; k++) { const j = (k + 1) % n, q = [R[i][k], R[i][j], R[i + 1][j], R[i + 1][k]], m = [N[i][k], N[i][j], N[i + 1][j], N[i + 1][k]]; if (sign > 0) this.quad(...q, m); else this.quad(...q.reverse(), m.reverse()); }
    if (caps) for (const [r, s] of [[R[0], -1], [R.at(-1), 1]]) { const a = norm(cross(sub(r[3], r[0]), sub(r[n - 3], r[0]))), w = mul(a, dot(a, mul(sub(cen(R.at(-1)), A), s)) > 0 ? 1 : -1), q = dot(cross(sub(r[3], r[0]), sub(r[n - 3], r[0])), w) > 0 ? r : [...r].reverse(); this.fan(q, w); }
  }
  /** Полоска по поверхности обвода: швы панелей. S(x, q), путь [[x, q], ...], ширина w. */
  seam(S, path, w = 0.007, lift = 0.0015, side = 1) { this.fine(() => this.paint('seam', () => { const e = 1e-3, P = path.map(([x, q]) => { const p = S(x, q), n = mul(norm(cross(sub(S(x + e, q), S(x - e, q)), sub(S(x, q + e), S(x, q - e)))), side); return [add(p, mul(n, lift)), n]; }); for (let i = 0; i < P.length - 1; i++) { const d = sub(P[i + 1][0], P[i][0]), a = mul(norm(cross(P[i][1], d)), w / 2), b = mul(norm(cross(P[i + 1][1], d)), w / 2); this.quad(add(P[i][0], a), sub(P[i][0], a), sub(P[i + 1][0], b), add(P[i + 1][0], b), [P[i][1], P[i][1], P[i + 1][1], P[i + 1][1]]); } })); }
  /** Лючок: рамка шва от x0 до x1 и от q0 до q1. */
  door(S, x0, x1, q0, q1, w) { const L = (a, b, f, n = 8) => Array.from({ length: n + 1 }, (_, i) => f(a + ((b - a) * i) / n)); this.seam(S, L(x0, x1, (x) => [x, q0]), w); this.seam(S, L(x0, x1, (x) => [x, q1]), w); this.seam(S, L(q0, q1, (q) => [x0, q]), w); this.seam(S, L(q0, q1, (q) => [x1, q]), w); }
  /** Точка на обводе с отступом наружу. */
  on(S, x, q, lift = 0) { const e = 1e-3, n = norm(cross(sub(S(x + e, q), S(x - e, q)), sub(S(x, q + e), S(x, q - e)))); return { p: add(S(x, q), mul(n, lift)), n }; }
  /** Болты по точкам: n — куда смотрит головка. */
  bolts(list, n, r = 0.012, h = 0.008) { this.fine(() => { for (const p of list) this.lathe([[-0.002, r], [h * 0.7, r], [h, r * 0.8], [h, 0]], p, n, 6); }); }
  /** Точки на отрезке. */
  row(a, b, n) { return Array.from({ length: n }, (_, i) => V.mix(a, b, n === 1 ? 0.5 : i / (n - 1))); }
  /** Цифры трафаретом: в плоскости u (вправо) и v (вверх) от точки p. */
  text(s, p, u, v, h, t = 0.004) {
    const n = norm(cross(u, v)), w = h * 0.56, e = h * 0.13, G = { 0: [[0, 0, 0, 1], [1, 0, 1, 1], [0, 0, 1, 0], [0, 1, 1, 1]], 1: [[0.6, 0, 0.6, 1], [0.3, 0.8, 0.6, 1]], 2: [[0, 1, 1, 1], [1, 1, 1, 0.5], [0, 0.5, 1, 0.5], [0, 0.5, 0, 0], [0, 0, 1, 0]], 3: [[0, 1, 1, 1], [1, 0, 1, 1], [0.2, 0.5, 1, 0.5], [0, 0, 1, 0]], 4: [[0, 1, 0, 0.45], [0, 0.45, 1, 0.45], [0.8, 0, 0.8, 1]], 5: [[0, 1, 1, 1], [0, 1, 0, 0.55], [0, 0.55, 1, 0.55], [1, 0.55, 1, 0], [0, 0, 1, 0]], 6: [[0, 1, 1, 1], [0, 0, 0, 1], [0, 0.5, 1, 0.5], [1, 0.5, 1, 0], [0, 0, 1, 0]], 7: [[0, 1, 1, 1], [1, 1, 0.4, 0]], 8: [[0, 0, 0, 1], [1, 0, 1, 1], [0, 0, 1, 0], [0, 1, 1, 1], [0, 0.5, 1, 0.5]], 9: [[0, 1, 1, 1], [1, 0, 1, 1], [0, 0.5, 1, 0.5], [0, 0.5, 0, 1], [0, 0, 1, 0]] };
    [...s].forEach((c, i) => { for (const [x0, y0, x1, y1] of G[c] || []) { const A = add(add(p, mul(u, i * h * 0.82 + x0 * w)), mul(v, y0 * h)), B = add(add(p, mul(u, i * h * 0.82 + x1 * w)), mul(v, y1 * h)), d = norm(sub(B, A)), o = mul(cross(n, d), e / 2), A1 = sub(A, mul(d, e / 2)), B1 = add(B, mul(d, e / 2)), up = mul(n, t); this.quad(add(sub(A1, o), up), add(sub(B1, o), up), add(add(B1, o), up), add(add(A1, o), up)); } });
  }
}

/** Обвод фюзеляжа: кривые по x — верх, низ, линия наибольшей ширины, полуширина, угловатость сверху и снизу (1 эллипс, 0.4 почти коробка). q 0 — правый борт, 0.25 верх, 0.5 левый, 0.75 низ. */
export function body({ top, bot, mid, half, et = [[0, 1]], eb = [[0, 1]] }) {
  const [T, B, M, H, ET, EB] = [top, bot, mid, half, et, eb].map((p) => (p.length > 1 ? spline(p) : () => p[0][1]));
  return (x, q) => { const a = q * 6.283185307, s = Math.sin(a), c = Math.cos(a), up = s >= 0, e = up ? ET(x) : EB(x), m = M(x), f = (v) => Math.sign(v) * Math.abs(v) ** e; return [x, m + f(s) * (up ? T(x) - m : m - B(x)), f(c) * H(x)]; };
}

/** Кривая через точки без перелётов. */
export function spline(pts) {
  const P = [...pts].sort((a, b) => a[0] - b[0]), n = P.length, d = [], m = []; for (let i = 0; i < n - 1; i++) d.push((P[i + 1][1] - P[i][1]) / (P[i + 1][0] - P[i][0]));
  for (let i = 0; i < n; i++) m.push(i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i]));
  return (x) => { if (x <= P[0][0]) return P[0][1]; if (x >= P[n - 1][0]) return P[n - 1][1]; let i = 0; while (x > P[i + 1][0]) i++; const h = P[i + 1][0] - P[i][0], t = (x - P[i][0]) / h, a = t * t, b = a * t; return (2 * b - 3 * a + 1) * P[i][1] + (b - 2 * a + t) * h * m[i] + (3 * a - 2 * b) * P[i + 1][1] + (b - a) * h * m[i + 1]; };
}
