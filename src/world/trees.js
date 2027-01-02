// Модели деревьев. Каждое выращено по своей породе: ствол кольцами, сучья с номерами, на ветках — карточки с настоящими листьями.
// Дерево рисуется одной пачкой вместе со своими обломками: у каждой копии записано, с какой высоты и до какой от неё остался ствол
// и каких сучьев уже нет. Лишнее прячет сама видеокарта, поэтому пень, верхушка и целое дерево — это одна и та же модель.

import * as THREE from 'three';
import { GUST, WAVE } from '../render/gust.js';
import { MOOD, SNOW, SUN_DIR } from '../render/mood.js';
import { pocked } from '../render/pocks.js';
import { clamp, lerp, makeRng } from '../core/math.js';

/**
 * H — высота, r — радиус у земли, from — откуда начинаются сучья (доля высоты), limbs — их число (до 22),
 * tilt — угол сучьев от вертикали внизу и наверху, len — длина самого длинного, form — как длина меняется с высотой,
 * lift — загибаются вверх, droop — свисают; cell — клетка атласа листвы, size — размер ветки-карточки, bare — сколько листвы уже облетело осенью.
 */
export const KINDS = [
  { id: 'birch', H: 13, r: 0.145, pw: 0.85, bark: 0, cell: 0, limbs: 19, from: 0.24, tilt: [58, 26], len: 3, form: 'dome', lift: 0.35, droop: 0.75, hang: 0.75, subs: 5, size: 1.05, bare: 0.25, seed: 3 },
  { id: 'birch', H: 11, r: 0.125, pw: 0.85, bark: 0, cell: 0, limbs: 16, from: 0.2, tilt: [52, 24], len: 2.7, form: 'dome', lift: 0.3, droop: 0.8, hang: 0.8, subs: 5, size: 1, bare: 0.35, seed: 8 },
  { id: 'maple', H: 11.5, r: 0.215, pw: 0.75, bark: 1, cell: 1, limbs: 17, from: 0.22, tilt: [66, 22], len: 4, form: 'round', lift: 0.5, droop: 0.1, hang: 0.1, subs: 6, size: 1.25, bare: 0.12, seed: 5 },
  { id: 'linden', H: 13, r: 0.24, pw: 0.75, bark: 1, cell: 2, limbs: 19, from: 0.19, tilt: [70, 20], len: 4.1, form: 'egg', lift: 0.45, droop: 0.25, hang: 0.25, subs: 6, size: 1.25, bare: 0.2, seed: 12 },
  { id: 'poplar', H: 18, r: 0.27, pw: 0.8, bark: 1, cell: 3, limbs: 22, from: 0.1, tilt: [21, 12], len: 4.4, form: 'spire', lift: 0.12, droop: 0, hang: -0.6, subs: 5, size: 1.15, bare: 0.2, seed: 7 },
  { id: 'spruce', H: 13.5, r: 0.19, pw: 0.95, bark: 2, cell: 5, limbs: 21, from: 0.07, tilt: [101, 58], len: 2.9, form: 'cone', lift: 0.12, droop: 0.1, hang: 0, whorl: 5, subs: 0, size: 1.05, bare: 0, seed: 31, tone: 0.72 },
  { id: 'pine', H: 16.5, r: 0.2, pw: 0.7, bark: 2, cell: 6, limbs: 16, from: 0.56, tilt: [84, 36], len: 2.9, form: 'round', lift: 0.45, droop: 0, hang: -0.15, subs: 5, size: 1, bare: 0, seed: 21, tone: 1.15 },
  { id: 'acacia', H: 12, r: 0.2, pw: 0.7, bark: 1, cell: 4, limbs: 14, from: 0.3, tilt: [60, 24], len: 4.1, form: 'egg', lift: 0.3, droop: 0.4, hang: 0.45, subs: 6, size: 1.35, bare: 0.3, seed: 17, tone: 0.85 },
];
const FORM = {
  dome: (t) => 0.55 + 0.45 * Math.sin(Math.PI * (0.18 + 0.62 * t)) - 0.45 * t * t,
  round: (t) => Math.sin(Math.PI * (0.27 + 0.6 * t)) ** 0.8,
  egg: (t) => Math.sin(Math.PI * (0.3 + 0.6 * t)) ** 0.7,
  spire: (t) => 0.72 + 0.28 * Math.sin(Math.PI * t) - 0.5 * t ** 3,
  cone: (t) => 1 - 0.9 * t,
};
export const RS = 0.5; // через сколько метров на стволе кольцо: ломается он только по кольцам
const UP = new THREE.Vector3(0, 1, 0), X = new THREE.Vector3(1, 0, 0), a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3(), c = new THREE.Vector3();

/** Скелет дерева: изгиб ствола, сучья с номерами, веточки и места для листвы. */
function skeleton(K) {
  const R = makeRng(K.seed * 977), { H, r } = K, bend = { ax: R.range(0.1, 0.24), az: R.range(0.1, 0.24), w: R.range(0.4, 0.62), p: R() * 6, q: R() * 6 };
  const mid = (h) => [bend.ax * (Math.sin(bend.w * h + bend.p) - Math.sin(bend.p)), bend.az * (Math.sin(bend.w * h + bend.q) - Math.sin(bend.q))];
  const rad = (h) => r * Math.max(0, 1 - Math.max(0, h) / H) ** K.pw + 0.008, flare = (h) => rad(h) * (1 + 0.55 * Math.exp(-Math.max(0, h) * 3.2));
  const S = { K, bend, mid, rad, flare, limbs: [] };
  for (let i = 0; i < K.limbs; i++) {
    const t = i / (K.limbs - 1), at = clamp(H * lerp(K.from, K.whorl ? 0.965 : 0.9, t ** 0.92) + R.range(-0.12, 0.12), 0.4, H - 0.4), n = K.whorl || 1, L = { id: i, at, arms: [] };
    for (let j = 0; j < n; j++) {
      const az = (K.whorl ? i * 0.62 + (j / n) * 6.283 : i * 2.3999) + R.range(-0.25, 0.25), tilt = (lerp(...K.tilt, t ** 0.8) + R.range(-7, 7)) * Math.PI / 180, len = Math.max(0.45, K.len * FORM[K.form](t) * R.range(0.85, 1.14)), [mx, mz] = mid(at);
      L.arms.push(arm(K, R, new THREE.Vector3(mx, at, mz), new THREE.Vector3(Math.sin(tilt) * Math.cos(az), Math.cos(tilt), Math.sin(tilt) * Math.sin(az)), len, Math.min(rad(at) * 0.62, 0.012 + len * 0.018)));
    }
    S.limbs.push(L);
  }
  // верхушка: листва сидит прямо на стволе
  S.top = []; const n = K.whorl ? 4 : 9; for (let i = 0; i < n; i++) { const h = H * lerp(K.whorl ? 0.93 : 0.86, 0.995, i / (n - 1)), [mx, mz] = mid(h), az = i * 2.4, tl = lerp(0.9, 0.15, i / (n - 1)); S.top.push({ p: new THREE.Vector3(mx, h, mz), d: new THREE.Vector3(Math.sin(tl) * Math.cos(az), Math.cos(tl), Math.sin(tl) * Math.sin(az)), s: K.size * R.range(0.75, 1), at: h, rnd: R() }); }
  return S;
}

/** Один сук: изогнутая ось, веточки по бокам, листва. */
function arm(K, R, p, dir, len, r) {
  const A = { len, r, dir: dir.clone(), base: p.clone(), pts: [], subs: [], cards: [] }, v = dir.clone(), q = p.clone(), n = 5; A.pts.push(q.clone());
  const bend = (v, t) => { v.y += (K.lift * (1 - t) - K.droop * t * t) * 0.3; v.x += R.range(-0.11, 0.11); v.z += R.range(-0.11, 0.11); v.normalize(); };
  const card = (p, v, s) => { const e = v.clone(); e.x += R.range(-0.45, 0.45); e.z += R.range(-0.45, 0.45); e.y += R.range(-0.3, 0.35) - K.hang * 1.3; A.cards.push({ p: p.clone(), d: e.normalize(), s: s * K.size * R.range(0.8, 1.15), rnd: R() }); };
  for (let i = 0; i < n; i++) { bend(v, i / n); q.addScaledVector(v, len / n); A.pts.push(q.clone()); }
  const on = (t, o, e) => { const f = clamp(t, 0, 0.999) * n, i = Math.floor(f); o.lerpVectors(A.pts[i], A.pts[i + 1], f - i); e.subVectors(A.pts[i + 1], A.pts[i]).normalize(); };
  const o = new THREE.Vector3(), e = new THREE.Vector3(), side = new THREE.Vector3();
  if (K.whorl) { // еловая лапа: пушится вдоль всей длины, лежит плоско
    const m = Math.max(2, Math.round(len * 1.7)); for (let i = 0; i < m; i++) { on((i + 0.2) / m, o, e); A.cards.push({ p: o.clone(), d: e.clone(), s: K.size * Math.min(1.25, 0.5 + len * 0.3) * R.range(0.9, 1.1), rnd: R(), flat: true }); }
    return A;
  }
  for (let i = 0; i < K.subs; i++) {
    const t = lerp(0.3, 0.95, (i + 0.5) / K.subs); on(t, o, e); side.crossVectors(e, UP).normalize().multiplyScalar(i % 2 ? 1 : -1); const w = e.clone().multiplyScalar(0.75).addScaledVector(side, R.range(0.5, 0.95)); w.y += R.range(-0.1, 0.45) - K.hang * 0.3; w.normalize();
    const l = len * lerp(0.46, 0.2, t) * R.range(0.8, 1.25), s = { pts: [o.clone()], r: r * (1 - t * 0.75) * 0.55 }, z = o.clone(); for (let j = 0; j < 3; j++) { z.addScaledVector(w, l / 3); w.y -= K.hang * 0.22; w.x += R.range(-0.15, 0.15); w.z += R.range(-0.15, 0.15); w.normalize(); s.pts.push(z.clone()); }
    A.subs.push(s); card(s.pts[3], w, 1); card(s.pts[2], w, 0.95); card(s.pts[1], w, 0.85);
  }
  on(0.999, o, e); card(o, e, 1); card(o, e, 0.95); for (const t of [0.8, 0.6, 0.42]) { on(t, o, e); card(o, e, 0.9); }
  return A;
}

// ------------------------------------------------------------------ сборка сеток
class Wood {
  constructor() { Object.assign(this, { P: [], N: [], U: [], C: [], L: [], G: [], I: [] }); }
  /** Труба по точкам. tag(i, p) → [номер, высота крепления, шаг или расстояние, слой коры, gx, gy, gz]. */
  tube(pts, rr, sides, tone, tag, turns = 1, per = 1, cap = false) {
    let v = 0, base = this.P.length / 3; a.set(0, 0, 0);
    pts.forEach((p, i) => {
      d.subVectors(pts[Math.min(i + 1, pts.length - 1)], pts[Math.max(0, i - 1)]).normalize(); if (!i) { a.crossVectors(Math.abs(d.y) > 0.9 ? X : UP, d).normalize(); } else a.addScaledVector(d, -a.dot(d)).normalize(); b.crossVectors(d, a); if (i) v += p.distanceTo(pts[i - 1]) / per;
      const g = tag(i, p), k = Array.isArray(tone) ? tone : [tone, tone, tone];
      for (let j = 0; j <= sides; j++) { const t = (j / sides) * 6.28319, cs = Math.cos(t), sn = Math.sin(t), nx = a.x * cs + b.x * sn, ny = a.y * cs + b.y * sn, nz = a.z * cs + b.z * sn; this.P.push(p.x + nx * rr[i], p.y + ny * rr[i], p.z + nz * rr[i]); this.N.push(nx, ny, nz); this.U.push((j / sides) * turns, v); this.C.push(...k); this.L.push(g[0], g[1], g[2], g[3]); this.G.push(g[4], g[5], g[6]); }
      if (i) for (let j = 0; j < sides; j++) { const s = base + (i - 1) * (sides + 1) + j, t = s + sides + 1; this.I.push(s, s + 1, t, s + 1, t + 1, t); }
    });
  }
  geo() { const g = new THREE.BufferGeometry(); for (const [k, A, n] of [['position', this.P, 3], ['normal', this.N, 3], ['uv', this.U, 2], ['color', this.C, 3], ['aLimb', this.L, 4], ['aRing', this.G, 3]]) g.setAttribute(k, new THREE.Float32BufferAttribute(A, n)); g.setIndex(this.I); return g; }
}
class Leaf {
  constructor(heart) { Object.assign(this, { P: [], N: [], U: [], C: [], L: [], I: [], heart, R: makeRng(99) }); }
  /** Ветка с листьями: прямоугольник от основания к кончику; bent — с прогибом посередине. */
  card(q, cell, id, at, k = 1, bent = false) {
    const { R } = this, s = q.s * k, w = s * (q.flat ? 0.56 : 0.5), rows = bent ? 3 : 2, base = this.P.length / 3; if (q.flat) a.crossVectors(q.d, UP).normalize(); else a.set(R() - 0.5, R() - 0.5, R() - 0.5).cross(q.d).normalize();
    b.crossVectors(a, q.d); const sag = bent ? -0.16 * s : 0, tone = 0.84 + 0.26 * R();
    for (let i = 0; i < rows; i++) { const t = i / (rows - 1), y = sag * t * t; for (const u of [-1, 1]) {
      c.copy(q.p).addScaledVector(q.d, s * (t - 0.06)).addScaledVector(a, u * w); c.y += y - (q.flat ? Math.abs(u) * 0.06 * s : 0); this.P.push(c.x, c.y, c.z);
      d.subVectors(c, this.heart); d.y = d.y * 0.7 + 0.5; d.normalize(); if (q.flat) d.lerp(UP, 0.45).normalize(); this.N.push(d.x, d.y, d.z); this.U.push((u + 1) / 2, 1 - t); const deep = clamp(0.62 + 0.5 * Math.hypot(c.x - this.heart.x, c.z - this.heart.z) / this.wide, 0.62, 1.05) * tone; this.C.push(deep, deep, deep); this.L.push(id, at, q.rnd, cell); } }
    for (let i = 0; i < rows - 1; i++) { const o = base + i * 2; this.I.push(o, o + 1, o + 3, o, o + 3, o + 2); }
  }
  geo() { const g = new THREE.BufferGeometry(); for (const [k, A, n] of [['position', this.P, 3], ['normal', this.N, 3], ['uv', this.U, 2], ['color', this.C, 3], ['aLimb', this.L, 4]]) g.setAttribute(k, new THREE.Float32BufferAttribute(A, n)); g.setIndex(this.I); return g; }
}

const LODS = [{ sides: 10, limb: 5, sub: 3, ring: RS, keep: 1, fat: 1, bent: true }, { sides: 6, limb: 3, sub: 0, ring: RS, keep: 0.5, fat: 1.34 }, { sides: 4, limb: 0, sub: 0, ring: RS * 3, keep: 0.19, fat: 2.1 }, { sides: 3, limb: 0, sub: 0, ring: RS * 8, keep: 0.07, fat: 3.3 }];

function build(S, lod) {
  const { K } = S, Q = LODS[lod], W = new Wood(), F = new Leaf(new THREE.Vector3(...[S.mid(K.H * 0.6)[0], K.H * (K.from + 1) * 0.47, S.mid(K.H * 0.6)[1]])), tone = K.tone || 1, R = makeRng(K.seed * 13 + lod); F.wide = K.len * 0.9;
  // ствол
  const hs = []; for (let h = -0.5; h < K.H; h += Q.ring) hs.push(h); hs.push(K.H);
  const turns = Math.max(1, Math.round(6.28 * K.r / 0.75)); W.tube(hs.map((h) => new THREE.Vector3(S.mid(h)[0], h, S.mid(h)[1])), hs.map(S.flare), Q.sides, tone, (i, p) => [-1, hs[i], Q.ring, K.bark, p.x, p.z, S.flare(hs[i])], turns, 1.1);
  if (K.bark === 0) for (let i = 0; i < W.C.length / 3; i++) { const h = W.P[i * 3 + 1]; if (h < 1.1) { const k = lerp(0.42, 1, clamp(h / 1.1, 0, 1)); W.C[i * 3] *= k; W.C[i * 3 + 1] *= k; W.C[i * 3 + 2] *= k; } } // комель у берёзы тёмный
  if (lod < 2) { // корни и ком земли: видны, только когда дерево вывернуло
    for (let i = 0; i < 7; i++) { const t = i * 0.898 + R.range(-0.2, 0.2), l = R.range(0.7, 1.25), pts = [0, 1, 2, 3].map((j) => new THREE.Vector3(Math.cos(t + j * 0.1) * (0.08 + l * j / 3), -0.16 - 0.5 * (j / 3) ** 1.3 - R() * 0.1, Math.sin(t + j * 0.1) * (0.08 + l * j / 3))); W.tube(pts, [0.085, 0.055, 0.03, 0.008], 4, 0.55, () => [-1, -0.4, 0.01, 1, 0, 0, 0]); }
    W.tube([[0.1, 0.02], [0.5, -0.04], [0.62, -0.2], [0.4, -0.46], [0.05, -0.55]].map(([, y]) => new THREE.Vector3(0, y, 0)), [0.1, 0.5, 0.62, 0.4, 0.05], 9, [0.30, 0.22, 0.15], () => [-1, -0.4, 0.01, 1, 0, 0, 0], 3, 0.5);
    // щепа на изломах: два венца игл, место им находит видеокарта
    const n = lod ? 5 : 11, { bend: B } = S; for (const id of [-2, -3]) for (let i = 0; i < n; i++) { const t = (i / n) * 6.283 + R.range(-0.25, 0.25), q = i % 3 ? R.range(0.55, 0.9) : R.range(0, 0.45), h = R.range(0.14, 0.62), o = W.P.length / 3, x = Math.cos(t) * q, z = Math.sin(t) * q, e = 0.24; for (const [u, v, y] of [[x - z * e - 0.08, z + x * e, 0], [x + z * e + 0.08, z - x * e, 0], [x * 0.5, z * 0.5 + e * 0.7, 0], [x * 0.96, z * 0.96, h]]) { W.P.push(u, y, v); W.N.push(B.p, B.q, K.H); W.U.push(K.r, K.pw); const k = R.range(0.75, 1.15); W.C.push(k, k, k); W.L.push(id, 0, 0, 3); W.G.push(B.ax, B.az, B.w); } W.I.push(o, o + 1, o + 3, o + 1, o + 2, o + 3, o + 2, o, o + 3); }
  }
  let run = 0; const take = (force) => { run += Q.keep; if (force && run < 1) run = 1; if (run >= 1) { run -= 1; return true; } return false; };
  for (const L of S.limbs) { let first = Q.keep > 0.1; for (const A of L.arms) { limb(W, F, K, Q, A, L.id, L.at, tone, (i) => { const r = take(first && i === 0); if (r) first = false; return r; }); } }
  for (const q of S.top) if (take(false)) F.card(q, K.cell, -1, q.at, Q.fat, Q.bent);
  return [W.geo(), F.geo()];
}
function limb(W, F, K, Q, A, id, at, tone, take) {
  const layer = K.bark === 0 ? (A.r > 0.05 ? 0 : 1) : K.bark, dark = K.bark === 0 && layer ? 0.5 : 0.85, stub = A.base.clone().lerp(A.pts[1], Math.min(1, 0.4 / (A.len / 5)));
  if (Q.limb && !(K.whorl && Q.limb < 4 && id)) { const pts = Q.limb > 4 && !K.whorl ? A.pts : [A.pts[0], A.pts[2], A.pts[5]], n = pts.length - 1, f = pts.length > 3 ? 1 : 2; W.tube(pts, pts.map((_, i) => A.r * (1 - 0.82 * i / n)), K.whorl ? 3 : Q.limb, tone * dark, (i) => [id, at, i * f * A.len / 5, layer, stub.x, stub.y, stub.z], 1, 1.1); }
  if (Q.sub) for (const s of A.subs) W.tube([s.pts[0], s.pts[1], s.pts[3]], [s.r, s.r * 0.7, s.r * 0.2], Q.sub, tone * (K.bark === 0 ? 0.42 : 0.75), () => [id, at, 9, 1, stub.x, stub.y, stub.z], 1, 1.1);
  A.cards.forEach((q, i) => { if (take(i)) F.card(q, K.cell, id, at, Q.fat, Q.bent); });
}

/** Отломанный сук отдельно: основание в нуле, смотрит вдоль оси X, на изломе светлая щепа. */
function bough(S, j, far) {
  const { K } = S, A0 = S.limbs[j].arms[0], R = makeRng(K.seed * 71 + j), flat = { ...K, lift: K.lift * 0.3, droop: K.droop * 0.3, hang: K.hang * 0.2 }, A = arm(flat, R, new THREE.Vector3(), new THREE.Vector3(1, 0.02, 0), A0.len, Math.max(0.02, A0.r)), W = new Wood(), F = new Leaf(new THREE.Vector3(A.len * 0.5, -0.5, 0)); F.wide = A.len * 0.35;
  const Q = far ? { limb: 3, sub: 0, fat: 1.35, bent: false } : { limb: 6, sub: 3, fat: 1, bent: true }; let run = 0; for (const q of A.cards) if (!q.flat) { q.d.y *= 0.45; q.d.normalize(); }
  limb(W, F, K, Q, A, 0, 0, K.tone || 1, () => (run += far ? 0.45 : 1) >= 1 && ((run -= 1), true)); for (const g of [W, F]) g.P.forEach((v, i) => { if (i % 3 === 1) g.P[i] = v * 0.72 + 0.02; });
  const r = A.r; if (!far) for (let i = 0; i < 4; i++) { const t = i * 1.57 + R(); W.tube([new THREE.Vector3(0.05, 0, 0), new THREE.Vector3(-R.range(0.12, 0.34), Math.cos(t) * r * 0.8, Math.sin(t) * r * 0.8)], [r * 0.72, 0.004], 3, 1, () => [0, 0, 0, 3, 0, 0, 0]); }
  return { parts: [W.geo(), F.geo()], len: A.len };
}

/** Порода целиком: четыре модели по дальности, описание сучьев для поломки и два вида отломанных веток. */
export function grow(k) {
  const K = KINDS[k], S = skeleton(K), n = S.limbs.length, limbs = S.limbs.map(({ id, at, arms }) => ({ id, at, arms: arms.map((A) => ({ base: A.base, dir: A.pts[3].clone().sub(A.base).normalize(), mid: A.pts[3], len: A.len })) }));
  const vs = [Math.round(n * 0.25), Math.round(n * 0.7)].map((j) => { const q = bough(S, j, false); return { near: q.parts, far: bough(S, j, true).parts, len: q.len }; });
  return { K, lods: LODS.map((_, i) => build(S, i)), limbs, boughs: vs, mid: S.mid, rad: S.rad, wide: K.len * 0.8 };
}

/** Куст: пучок веток из одной точки. */
export function bush(cards, fat = 1, seed = 1, cell = 2) {
  const R = makeRng(seed + 500), F = new Leaf(new THREE.Vector3(0, 0.15, 0)); F.wide = 0.6;
  for (let i = 0; i < cards; i++) { const t = R() * 6.283, q = R.range(0.15, 1.15), h = Math.sqrt(R()) * 0.3; F.card({ p: new THREE.Vector3(Math.cos(t) * h, 0.02 + R() * 0.25 * (1 - h), Math.sin(t) * h), d: new THREE.Vector3(Math.sin(q) * Math.cos(t), Math.cos(q), Math.sin(q) * Math.sin(t)), s: R.range(0.55, 0.9) * (1.1 - q * 0.25), rnd: R() }, R() < 0.25 ? 7 : cell, -1, 0, fat, fat === 1); }
  return F.geo();
}

// ------------------------------------------------------------------ материалы
const WIND = `vec3 ip=instanceMatrix[3].xyz; float h=max(0.,position.y), bw=h*h*.0016; vec2 g=gust(ip.xz)*bw*1.5+vec2(sin(uT*1.1+ip.x),cos(uT*.9+ip.z))*bw*.11;`;
const PUSH = `vec3 gx=vec3(g.x,-.35*length(g),g.y); transformed.x+=dot(gx,instanceMatrix[0].xyz)/max(.01,dot(instanceMatrix[0].xyz,instanceMatrix[0].xyz)); transformed.z+=dot(gx,instanceMatrix[2].xyz)/max(.01,dot(instanceMatrix[2].xyz,instanceMatrix[2].xyz)); transformed.y+=gx.y;`;
// что осталось от дерева: aCut = низ, верх, снятые сучья (по биту на каждый), облетевшая листва (+2 — лежит)
const WOODV = `
#ifdef USE_INSTANCING
{ int id=int(floor(aLimb.x+.5)); if (aCut.w<1.5) { ${WIND} g+=vec2(sin(uT*3.1+position.x*2.+h),cos(uT*2.7+position.z*2.))*min(1.,length(position.xz)*.25)*.02; ${PUSH} }
  if (id>=0) { if (aLimb.y<aCut.x||aLimb.y>aCut.y) transformed=vec3(0.); else if (((int(aCut.z+.5)>>id)&1)==1) { if (aLimb.z>.01) { transformed=aRing; vRaw=1.; } } }
  else if (id==-1) { float h=aLimb.y, up=h-aCut.y, dn=aCut.x-h, o=max(up,dn); if (o>0.) { float sg=up>dn?1.:-1., cu=up>dn?aCut.y:aCut.x; vRaw=1.;
      if (o<aLimb.z) { float q=fract(sin(floor(uv.x*37.)*91.7+cu*7.3)*437.5); transformed=vec3(aRing.x,cu+sg*(.03+q*.30),aRing.y)+vec3(position.x-aRing.x,0.,position.z-aRing.y)*(.35+.5*fract(q*7.7)); }
      else transformed=vec3(aRing.x,cu-sg*.06,aRing.y); } }
  else { float sg=id==-2?1.:-1., cu=id==-2?aCut.y:aCut.x; if (cu<.3||cu>normal.z-.3) transformed=vec3(0.); else { float rc=uv.x*pow(max(0.,1.-cu/normal.z),uv.y); vec2 m=aRing.xy*(sin(aRing.z*cu+normal.xy)-sin(normal.xy)); transformed=vec3(m.x+position.x*rc,cu+sg*(position.y-.05),m.y+position.z*rc); } }
}
#endif`;
const LEAFV = `
#ifdef USE_INSTANCING
{ int id=int(floor(aLimb.x+.5)); float cell=aLimb.w, bare=aCut.w>1.5?aCut.w-2.:aCut.w; bool gone=aLimb.y<aCut.x||aLimb.y>aCut.y||(id>=0&&((int(aCut.z+.5)>>id)&1)==1);
  if (cell<4.5&&(uSea>1.5||aLimb.z<bare)) { cell=7.; if (fract(aLimb.z*7.31)<.35) gone=true; } else if (cell>4.5&&aLimb.z<bare) gone=true;
  vMapUv=(vec2(mod(cell,4.),floor(cell*.25+.01))+mix(vec2(.012),vec2(.988),uv))*vec2(.25,.5); vTwig=step(6.5,cell);
  if (aCut.w<1.5) { ${WIND} g+=vec2(sin(uT*2.3+aLimb.z*40.),cos(uT*1.9+aLimb.z*60.))*.045*(1.-uv.y); ${PUSH} }
  if (gone) transformed=vec3(0.);
}
#endif`;

const load = (f, srgb, done) => { const im = new Image(); im.onload = () => done(im); im.src = `./tex/${f}.webp`; };
const SEA = { value: 0 }, SUN = { value: SUN_DIR };

/** Материалы на все деревья сразу: кора, листва и их тени. time — общие часы ветра. */
export function makeMaterials(time) {
  const N = 512, arr = (fill) => { const px = new Uint8Array(4 * 4); px.forEach((_, i) => { px[i] = fill[i % 4]; }); const t = new THREE.DataArrayTexture(px, 1, 1, 4); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true; return t; };
  const bark = { value: arr([150, 138, 124, 255]) }, barkN = { value: arr([128, 128, 255, 255]) };
  for (const [f, u] of [['trunk', bark], ['trunk_n', barkN]]) load(f, false, (im) => { const cv = document.createElement('canvas'); cv.width = N; cv.height = N * 4; const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0); const t = new THREE.DataArrayTexture(new Uint8Array(g.getImageData(0, 0, N, N * 4).data.buffer), N, N, 4); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; u.value.dispose(); u.value = t; });
  const shared = { uT: time, uWave: WAVE, uSnow: SNOW, uSea: SEA, uBark: bark, uBarkN: barkN, uSunD: SUN };
  const wood = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.93, side: THREE.DoubleSide });
  const head = `#include <common>\nattribute vec4 aCut, aLimb; attribute vec3 aRing; varying float vRaw, vLay, vTop; varying vec2 vBu; uniform float uT; ${GUST}`;
  wood.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, shared);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', head).replace('#include <beginnormal_vertex>', 'vec3 objectNormal=aLimb.x<-1.5?normalize(vec3(position.x,.25,position.z)):normal;')
      .replace('#include <begin_vertex>', `vec3 transformed=position; vRaw=0.; vLay=aLimb.w; vBu=uv;${WOODV}\nvTop=normal.y;\n#ifdef USE_INSTANCING\nvTop=normalize((instanceMatrix*vec4(normal,0.)).xyz).y;\n#endif`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vRaw, vLay, vTop; varying vec2 vBu; uniform highp sampler2DArray uBark, uBarkN; uniform float uSnow; vec3 gBn;')
      .replace('#include <map_fragment>', `float ly=floor(vLay+.5); vec3 bk=texture(uBark,vec3(vBu,ly)).rgb; gBn=texture(uBarkN,vec3(vBu,ly)).xyz; float raw=ly>2.5?1.:smoothstep(.30,.52,vRaw+(bk.g-.45)*.35); vec3 fw=texture(uBark,vec3(vBu*vec2(1.,.5),3.)).rgb; diffuseColor.rgb*=mix(bk*bk*.9,fw*fw*.95,raw);`)
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb=mix(diffuseColor.rgb,vec3(.80,.84,.90),uSnow*smoothstep(.25,.7,vTop)*(1.-raw*.8));')
      .replace('#include <normal_fragment_maps>', '{ vec3 q0=dFdx(-vViewPosition), q1=dFdy(-vViewPosition); vec2 s0=dFdx(vBu), s1=dFdy(vBu); vec3 a=cross(q1,normal), b=cross(normal,q0); vec3 T=a*s0.x+b*s1.x, B=a*s0.y+b*s1.y; float dt=max(dot(T,T),dot(B,B)); float sc=dt==0.?0.:inversesqrt(dt); vec2 nn=(gBn.xy*2.-1.)*1.3; normal=normalize(T*sc*nn.x-B*sc*nn.y+normal); }');
  };
  wood.customProgramCacheKey = () => 'trunk'; pocked(wood, 0, false);
  const woodD = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide }); woodD.onBeforeCompile = (sh) => { Object.assign(sh.uniforms, shared); sh.vertexShader = sh.vertexShader.replace('#include <common>', head).replace('#include <begin_vertex>', `vec3 transformed=position; vRaw=0.; vLay=0.; vTop=0.; vBu=uv;${WOODV}`); }; woodD.customProgramCacheKey = () => 'trunkd';

  const px = new THREE.DataTexture(new Uint8Array([90, 100, 50, 0]), 1, 1); px.needsUpdate = true; const maps = {};
  const leaf = new THREE.MeshStandardMaterial({ map: px, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.72, vertexColors: true, envMapIntensity: 1.1 }), leafD = new THREE.MeshDepthMaterial({ map: px, alphaTest: 0.4, side: THREE.DoubleSide });
  const lead = (sun) => `#include <common>\nattribute vec4 aCut, aLimb; varying float vTwig${sun ? ', vSn' : ''}; uniform float uT, uSea; ${sun ? 'uniform vec3 uSunD;' : ''} ${GUST}`, solid = 'diffuseColor.a*=1.+.28*clamp(log2(max(1.,length(fwidth(vMapUv*vec2(2048.,1024.))))),0.,5.);'; // вдали мелкая листва не редеет
  leaf.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, shared); sh.vertexShader = sh.vertexShader.replace('#include <common>', lead(true)).replace('#include <begin_vertex>', `vec3 transformed=position; vTwig=0.; vSn=aLimb.z;${LEAFV}`).replace('#include <defaultnormal_vertex>', '#include <defaultnormal_vertex>\ntransformedNormal=normalize(transformedNormal)+(viewMatrix*vec4(uSunD,0.)).xyz*.42;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vTwig, vSn; uniform float uSnow, uSea;').replace('#include <color_fragment>', `#include <color_fragment>\n${solid}
      diffuseColor.rgb*=uSea==1.?vec3(1.18,1.2,1.08):vec3(1.); if (uSea<.5) diffuseColor.rgb=mix(vec3(dot(diffuseColor.rgb,vec3(.3,.59,.11))),diffuseColor.rgb,.86); if (uSea>1.5) diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.50,.52,.53),vTwig*.45*uSnow);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.80,.84,.90),(1.-vTwig)*uSnow*step(.3,vSn)*smoothstep(.34,.62,fract(sin(dot(floor(vMapUv*170.),vec2(12.9,78.2)))*43758.5)*.45+vSn*.45));`)
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal=normalize(vNormal); nonPerturbedNormal=normal;')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.indirectSpecular*=.2; reflectedLight.directSpecular*=.35; reflectedLight.directDiffuse*=1.+(1.-vTwig)*.24*(uSea==1.?vec3(1.,1.1,.35):vec3(1.,.85,.4));'); // лист просвечивает
  };
  leaf.customProgramCacheKey = () => 'foliage';
  leafD.onBeforeCompile = (sh) => { Object.assign(sh.uniforms, shared); sh.vertexShader = sh.vertexShader.replace('#include <common>', lead(false)).replace('#include <begin_vertex>', `vec3 transformed=position; vTwig=0.;${LEAFV}`); }; leafD.customProgramCacheKey = () => 'foliaged';
  /** Сменить листву по сезону: осень жёлтая, лето зелёное, зимой голые ветки. */
  const season = (s) => { SEA.value = s; const f = s === 1 ? 'leaf0' : 'leaf1', put = (t) => { if ((SEA.value === 1 ? 'leaf0' : 'leaf1') === f) { leaf.map = leafD.map = t; } }; if (maps[f]) return put(maps[f]); load(f, true, (im) => { const t = maps[f] = new THREE.Texture(im); t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = 4; t.needsUpdate = true; put(t); }); };
  season(MOOD.season); return { wood, woodD, leaf, leafD, season };
}
