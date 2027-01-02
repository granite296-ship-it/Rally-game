// Деревья двора и то, что с ними делает война. Ствол ломается там, куда попали, верхушка падает честным телом и при ударе о землю
// теряет сучья; взрыв рядом срывает ветки, а бомба выворачивает дерево с корнем. Отломанные ветки летят своей лёгкой физикой
// (без столкновений между собой), ложатся на то, что под ними, и складываются в кучи.

import * as THREE from 'three';
import { Herd } from '../render/herd.js';
import { KINDS, RS, grow } from './trees.js';
import { surge } from '../blast.js';
import { clamp, lerp } from '../core/math.js';
import { L } from './layers.js';

const R1 = Math.random, rr = (a, b) => a + (b - a) * R1(), X = new THREE.Vector3(1, 0, 0), UP = new THREE.Vector3(0, 1, 0);
const V = new THREE.Vector3(), W = new THREE.Vector3(), N = new THREE.Vector3(), Q = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), M = new THREE.Matrix4(), SC = new THREE.Vector3(), E1 = new THREE.Vector3(), E2 = new THREE.Vector3(), E3 = new THREE.Vector3();
const CELL = 0.9, FALLING = 46; // клетка карты куч и сколько стволов падает честно одновременно
/** Сколько отломанных веток остаётся лежать при каждом положении ползунка «Мусор на земле». */
export const BOUGHS = [90, 180, 380, 700, 1100, Infinity];

export class Copse {
  constructor({ scene, world, RAPIER, mats, height, far }) {
    Object.assign(this, { scene, world, R: RAPIER, mats, height, far }); this.trees = []; this.byHandle = new Map(); this.logs = []; this.fly = []; this.lie = []; this.pile = new Map(); this.sets = []; this.keep = 700; this.turn = 0;
    this.hooks = { shatter() {}, crack() {}, leaves() {}, hit() {} }; this.ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  }

  /** Посадить породу k: spots — [x, z, масштаб]. */
  plant(k, spots, R) {
    const n = spots.length; if (!n) return; const G = grow(k), { wood, woodD, leaf, leafD } = this.mats, parts = ([w, l]) => [[w, wood, woodD], [l, leaf, leafD]], lv = [{ to: 23, parts: parts(G.lods[0]) }, { to: 58, parts: parts(G.lods[1]) }, { to: 190, parts: parts(G.lods[2]), cast: false }];
    if (this.far) lv.push({ to: 430, parts: parts(G.lods[3]), cast: false });
    const herd = new Herd(this.scene, n, lv, { r: G.wide + 1.5, extra: 'aCut', wide: 4, room: Math.ceil(n * 1.6) + 20 }), set = { k, G, herd, boughs: G.boughs.map((b) => { const h = new Herd(this.scene, 0, [{ to: 22, parts: parts(b.near) }, { to: 95, parts: parts(b.far) }], { r: b.len, extra: 'aCut', wide: 4, room: 1400 }); return { h, len: b.len, free: [] }; }) }; this.sets.push(set);
    spots.forEach(([x, z, big = 1], i) => {
      const s = big * R.range(0.84, 1.16), q0 = new THREE.Quaternion().setFromAxisAngle(UP, R() * 6.28); q0.premultiply(Q.setFromUnitVectors(UP, V.set(R.range(-0.035, 0.035), 1, R.range(-0.035, 0.035)).normalize()));
      const t = { set, G, K: G.K, i, x, z, s, q0, bare0: clamp(G.K.bare + R.range(-0.2, 0.25), 0, 0.85), root: null }; t.m4 = new THREE.Matrix4().compose(V.set(x, 0, z), q0, SC.set(s, s, s)); this.trees.push(t); this.stand(t);
    });
  }

  /** Поставить дерево на место целым. */
  stand(t) { const p = t.root = { t, i: t.i, lo: -9, hi: 99, mask: 0, bare: t.bare0, rb: null, col: null }; t.set.herd.set(t.i, t.m4); this.show(p); this.fix(p); }
  /** Записать для видеокарты, что от куска осталось. */
  show(p) { const A = p.t.set.herd.extra, o = p.i * 4; A[o] = p.lo; A[o + 1] = p.hi; A[o + 2] = p.mask; A[o + 3] = p.bare + (p.rb ? 2 : 0); p.t.set.herd.touch(); }
  top(p) { return Math.min(p.hi, p.t.K.H); }
  low(p) { return Math.max(p.lo, 0); }

  /** Твёрдый ствол стоящего дерева или пня. */
  fix(p) {
    if (p.col) { this.byHandle.delete(p.col.handle); this.world.removeCollider(p.col, true); p.col = null; } const { t } = p, h = Math.min(this.top(p), 7) * t.s / 2; if (h < 0.12) return;
    p.col = this.world.createCollider(this.R.ColliderDesc.cylinder(h, clamp(t.G.rad(1) * t.s, 0.09, 0.4)).setTranslation(t.x, h, t.z)); this.byHandle.set(p.col.handle, p);
  }

  // ------------------------------------------------------------ перелом
  /** Точка дерева (в его мерках) в мире. */
  at(p, v) { const { t } = p; v.multiplyScalar(t.s); if (!p.rb) return v.applyQuaternion(t.q0).add(E3.set(t.x, 0, t.z)); const q = p.rb.rotation(), o = p.rb.translation(); return v.applyQuaternion(Q2.set(q.x, q.y, q.z, q.w)).add(E3.set(o.x, o.y, o.z)); }
  core(p, h, v) { const [x, z] = p.t.G.mid(h); return this.at(p, v.set(x, h, z)); }

  /**
   * Переломить кусок p на высоте y (в мерках дерева). dir — куда валить, force — с какой силой: 1 — просто подрубило, 3 и больше — отбрасывает.
   * Возвращает верхнюю часть.
   */
  snap(p, y, dir, force = 1) {
    const { t } = p, lo = this.low(p), hi = this.top(p), cut = Math.round(clamp(y, lo + 0.45, hi - 0.9) / RS) * RS + 0.03; if (hi - lo < 1.9 || cut <= lo + 0.2 || cut >= hi - 0.5) return null;
    const i = t.set.herd.add(); if (i < 0) return null; const at = this.core(p, cut, new THREE.Vector3()), q = { t, i, lo: cut, hi: p.hi, mask: p.mask, bare: p.bare, rb: null, col: null }, from = p.rb;
    p.hi = cut; const O = from ? from.translation() : { x: t.x, y: 0, z: t.z }, r = from ? from.rotation() : t.q0; this.body(q, O, r);
    if (from) { const v = from.linvel(), w = from.angvel(); q.rb.setLinvel(v, true); q.rb.setAngvel({ x: w.x + rr(-1, 1), y: w.y, z: w.z + rr(-1, 1) }, true); this.shape(p); } else this.fix(p);
    if (dir) this.fling(q, at, dir, force); this.show(p); this.show(q); this.pose(q); this.splinter(at, dir, t, cut); return q;
  }
  /** Вывернуть с корнем: целиком, вместе с комом земли. */
  /** Убрать без следа: тулган. */
  vanish(p) { if (p.rb) { for (const c of p.cols || []) this.byHandle.delete(c.handle); this.world.removeRigidBody(p.rb); p.rb = null; p.cols = []; } if (p.col) { this.byHandle.delete(p.col.handle); this.world.removeCollider(p.col, true); p.col = null; } p.lo = 50; p.hi = 0.02; this.show(p); return true; }
  uproot(p, dir, force) {
    const { t } = p; if (p.rb || p.lo > 0) return null; if (p.col) { this.byHandle.delete(p.col.handle); this.world.removeCollider(p.col, true); p.col = null; }
    this.body(p, { x: t.x, y: 0.25, z: t.z }, t.q0); this.fling(p, V.set(t.x, 0.2, t.z).clone(), dir, force); this.show(p); return p;
  }
  /** Толкнуть так, чтобы кусок валился вокруг места излома. */
  fling(q, at, dir, force) {
    const c = q.rb.worldCom(), h = Math.max(0.6, c.y - at.y), w = clamp(0.5 + 0.42 * force, 0.5, 2.6) * Math.min(1, 2.6 / h + 0.35), l = Math.hypot(dir.x, dir.z) || 1, dx = dir.x / l, dz = dir.z / l, push = Math.max(0, force - 1) * 1.15;
    q.rb.setAngvel({ x: dz * w + rr(-0.15, 0.15), y: rr(-0.4, 0.4), z: -dx * w + rr(-0.15, 0.15) }, true); q.rb.setLinvel({ x: dx * (w * h * 0.8 + push), y: push * 0.55, z: dz * (w * h * 0.8 + push) }, true);
  }

  body(p, O, r) {
    const D = this.R.RigidBodyDesc; p.rb = this.world.createRigidBody(D.dynamic().setTranslation(O.x, O.y, O.z).setRotation({ x: r.x, y: r.y, z: r.z, w: r.w }).setAngularDamping(0.35).setLinearDamping(0.06)); p.age = 0; p.still = false; p.v = null; this.shape(p); this.logs.push(p);
    const up = this.logs.filter((q) => !q.rb.isSleeping()); if (up.length > FALLING) { const o = up[0]; if (o !== p) o.rb.sleep(); }
  }
  /** Тела ствола и остатка кроны. Крона мягкая: чем больше сучьев потеряно, тем ниже дерево ложится. */
  shape(p) {
    const { t, rb } = p, { G, K, s } = t, C = this.R.ColliderDesc, lo = Math.max(p.lo, -0.35), hi = Math.min(this.top(p), K.H * 0.94), L0 = Math.max(0.3, hi - lo); for (const c of p.cols || []) { this.byHandle.delete(c.handle); this.world.removeCollider(c, true); } p.cols = [];
    const add = (d) => { const c = this.world.createCollider(d.setCollisionGroups(0xfffff9ff), rb); /* танк переезжает ствол катками */ p.cols.push(c); this.byHandle.set(c.handle, p); return c; }, n = L0 > 5 ? 2 : 1;
    for (let i = 0; i < n; i++) { const a = lo + L0 * i / n, b = lo + L0 * (i + 1) / n, h = (a + b) / 2, [x, z] = G.mid(h), r = Math.max(0.05, G.rad(h)) * s; add(C.capsule(Math.max(0.05, (b - a) * s / 2 - r), r).setTranslation(x * s, h * s, z * s).setMass(clamp(600 * 3.14 * r * r * (b - a) * s, 12, 900)).setFriction(0.9).setRestitution(0.05)); }
    if (p.lo < 0) add(C.cylinder(0.24 * s, 0.5 * s).setTranslation(0, -0.2 * s, 0).setMass(160).setFriction(1));
    const live = G.limbs.filter((l) => l.at > p.lo && l.at < p.hi && !((p.mask >> l.id) & 1)); p.full = p.full || live.length; if (live.length > 2) { const a = live[0].at, b = Math.min(hi, live.at(-1).at + 0.5), w = G.wide * s * lerp(0.12, 0.34, p.soft ? 0.25 : live.length / Math.max(1, p.full)), h = (a + b) / 2, [x, z] = G.mid(h); if (b - a > 0.8) add(C.cuboid(w, (b - a) * s * 0.42, w).setTranslation(x * s, h * s, z * s).setMass(24).setFriction(1)); }
  }
  pose(p) { const o = p.rb.translation(), r = p.rb.rotation(), { s } = p.t; M.compose(V.set(o.x, o.y, o.z), Q.set(r.x, r.y, r.z, r.w), SC.set(s, s, s)); p.t.set.herd.set(p.i, M); }

  splinter(at, dir, t, h) {
    const P = [at.x, at.y, at.z], r = t.G.rad(h) * t.s; this.hooks.crack(P, clamp(r * 6, 0.5, 1.2));
    this.hooks.shatter({ boxes: [[0, 0, 0, r * 1.6, 0.9, r * 1.6, L.WOOD, 0xcfae7c], [0, 0.3, 0, r, 0.7, r, L.WOOD, 0x8a7a62]], at: (q, out) => { out[0] = P[0] + q[0]; out[1] = P[1] + q[1]; out[2] = P[2] + q[2]; return out; }, q: null, from: dir ? [P[0] - dir.x, P[1] - 0.2, P[2] - dir.z] : P, power: 0.8, cut: 0.2 });
  }

  // ------------------------------------------------------------ сучья
  /** Снять сук: в дереве остаётся сломанный сучок, а ветка летит отдельно. v — скорость. */
  lose(p, j, v, k = 1) {
    if ((p.mask >> j) & 1) return; p.mask |= 1 << j; const { t } = p, l = t.G.limbs[j], n = l.arms.length, m = n > 2 ? 3 : n;
    for (let i = 0; i < m; i++) { const A = l.arms[Math.floor(R1() * n)], o = this.at(p, V.copy(A.base).lerp(A.mid, 0.16)).clone(), q = p.rb ? p.rb.rotation() : t.q0, d = W.copy(A.dir).applyQuaternion(Q2.set(q.x, q.y, q.z, q.w)).clone(); this.bough(t, A.len * t.s, o, d, [v.x + rr(-1.2, 1.2) * k, v.y + rr(-0.4, 1.4) * k, v.z + rr(-1.2, 1.2) * k], p.bare); }
  }
  bough(t, len, o, d, v, bare) {
    if (this.fly.length > 420) return; const kinds = t.set.boughs, b = Math.abs(kinds[0].len - len) < Math.abs(kinds[1].len - len) ? kinds[0] : kinds[1];
    if (this.fly.length + this.lie.length >= this.keep && this.lie.length) this.drop(this.lie.shift()); const i = b.free.length ? b.free.pop() : b.h.add(); if (i < 0) return;
    const f = { b, i, t, s: clamp(len / b.len, 0.4, 1.5), flat: 1, o: o.clone(), v: new THREE.Vector3(...v), q: new THREE.Quaternion().setFromUnitVectors(X, d.normalize()), w: new THREE.Vector3(rr(-3, 3), rr(-2, 2), rr(-3, 3)), bare, n: 0, down: 0, r: 0.05 + len * 0.03 }; f.q.multiply(Q.setFromAxisAngle(X, R1() * 6.28)); this.fly.push(f); b.h.extra.set([-9, 99, 0, 2 + bare], i * 4); this.place(f);
  }
  drop(f) { f.b.h.hide(f.i); f.b.free.push(f.i); }
  place(f) { M.compose(f.o, f.q, SC.set(f.s, f.s * f.flat, f.s)); f.b.h.set(f.i, M); }

  cast(x, y, z, dx, dy, dz, far) { const r = this.ray; r.origin.x = x; r.origin.y = y; r.origin.z = z; r.dir.x = dx; r.dir.y = dy; r.dir.z = dz; return this.world.castRayAndGetNormal(r, far, true, this.R.QueryFilterFlags.EXCLUDE_DYNAMIC); }

  /** Полёт веток. */
  soar(dt) {
    let k = 0; const F = this.fly; for (const f of F) {
      f.n++; if (f.down) { // улеглась: доворачивается, пружинит и расправляется по земле
        f.down += dt; const t = Math.min(1, f.down / 0.42), e = 1 - (1 - t) ** 3; f.q.slerpQuaternions(f.q0, f.q1, e); f.o.set(f.x, lerp(f.y0, f.y1, Math.min(1, t * 2.2)) + Math.sin(t * 9) * 0.05 * (1 - t), f.z); f.flat = lerp(1, 0.62, e); this.place(f); if (t >= 1) { f.down = 0; this.lie.push(f); continue; } F[k++] = f; continue; }
      f.v.y -= 9.8 * dt; const drag = Math.exp(-dt * (0.35 + 0.75 * (1 - f.bare))); f.v.x *= drag; f.v.z *= drag; if (f.v.y < 0) f.v.y *= drag; f.w.multiplyScalar(Math.exp(-dt * 0.7));
      const l = f.v.length(); if (f.n % 2 === 0 || f.n < 2) { const go = l * dt * 2 + f.r, h = l > 0.1 && this.cast(f.o.x, f.o.y, f.o.z, f.v.x / l, f.v.y / l, f.v.z / l, go); if (h && h.timeOfImpact > 0) { const n = h.normal; if (n.y > 0.5) { this.land(f, f.o.y + (f.v.y / l) * h.timeOfImpact, n); F[k++] = f; continue; } const u = f.v.x * n.x + f.v.y * n.y + f.v.z * n.z; if (u < 0) { f.v.x -= 1.25 * u * n.x; f.v.y -= 1.25 * u * n.y; f.v.z -= 1.25 * u * n.z; f.v.multiplyScalar(0.55); } } }
      f.o.addScaledVector(f.v, dt); const w = f.w.length(); if (w > 0.01) f.q.premultiply(Q.setFromAxisAngle(W.copy(f.w).divideScalar(w), w * dt)); const g = this.height(f.o.x, f.o.z); if (f.o.y < g + 0.06) { this.land(f, g, UP); F[k++] = f; continue; }
      if (f.o.y < -30) { this.drop(f); continue; } this.place(f); F[k++] = f;
    }
    F.length = k;
  }
  /** Ветка легла: вдоль склона, поверх тех, что уже лежат. */
  land(f, y, n) {
    const a = X.clone().applyQuaternion(f.q); a.addScaledVector(n, -a.dot(n)); if (a.lengthSq() < 0.05) a.set(R1() - 0.5, 0, R1() - 0.5).addScaledVector(n, -n.y * 0); a.normalize(); const mx = f.o.x + a.x * f.s * f.b.len * 0.4, mz = f.o.z + a.z * f.s * f.b.len * 0.4, key = Math.floor(mx / CELL) * 8192 + Math.floor(mz / CELL), was = this.pile.get(key) || 0; this.pile.set(key, Math.min(1.25, was + 0.13 * f.s));
    N.set(n.x + rr(-0.16, 0.16), n.y, n.z + rr(-0.16, 0.16)).normalize(); a.addScaledVector(N, rr(-0.02, 0.10) + was * 0.12); a.normalize(); E3.crossVectors(a, N).normalize(); N.crossVectors(E3, a); M.makeBasis(a, N, E3); f.q0 = f.q.clone(); f.q1 = new THREE.Quaternion().setFromRotationMatrix(M);
    f.x = f.o.x; f.z = f.o.z; f.y0 = f.o.y; f.y1 = y + 0.05 + was; f.base = y; f.down = 1e-4; f.v.set(0, 0, 0);
  }
  /** Из-под ветки ушла опора — она падает дальше. Проверяем по несколько за кадр. */
  patrol(n) {
    const A = this.lie; for (let i = 0; i < n && A.length; i++) { this.turn = (this.turn + 1) % A.length; const f = A[this.turn], g = this.height(f.x, f.z), h = f.base > g + 0.3 ? this.cast(f.x, f.base + 0.5, f.z, 0, -1, 0, 1.1) : null; if (f.base > g + 0.3 ? !h : f.base < g - 0.25) { A.splice(this.turn, 1); this.launch(f, 0, -0.5, 0); } }
  }
  launch(f, x, y, z) { const key = Math.floor(f.x / CELL) * 8192 + Math.floor(f.z / CELL); this.pile.delete(key); f.flat = 0.85; f.n = 0; f.down = 0; f.v.set(x, y, z); f.w.set(rr(-3, 3), rr(-2, 2), rr(-3, 3)); f.o.y = Math.max(f.o.y, this.height(f.o.x, f.o.z) + 0.15); this.fly.push(f); }

  // ------------------------------------------------------------ удары
  /** Взрыв в точке p силой k (как у всего двора). when(t, дело) — отложить до прихода волны. */
  blast(p, k, when = (t, f) => f()) {
    const S = 1.8 * k ** 1.3, B = S * 2.1 + 1.5, F = Math.max(B, 5 + 6 * k); // до S метров ломает стволы, до B сучья, до F срывает листву
    for (const t of this.trees) { const d = Math.hypot(t.x - p.x, t.z - p.z); if (d < F) when(surge(d), () => this.caught(t.root, p, k, S, B, F)); }
    for (const q of this.logs) { const o = q.rb.translation(), d = Math.hypot(o.x - p.x, o.z - p.z); if (d < B + 3) when(surge(d), () => this.shove(q, p, k, S, B)); }
    when(0, () => { const A = this.lie; let m = 0; for (const f of A) { const dx = f.o.x - p.x, dz = f.o.z - p.z, d = Math.hypot(dx, dz) || 0.1, e = B * 0.75; if (d < e && Math.abs(f.o.y - p.y) < e) { const u = (1 - d / e) * (4 + 2.4 * k) * rr(0.6, 1.2); this.launch(f, dx / d * u, u * 0.7 + 1, dz / d * u); } else A[m++] = f; } A.length = m; });
  }
  caught(r, p, k, S, B, F) {
    const { t } = r; if (r.rb) return; const dx = t.x - p.x, dz = t.z - p.z, l = Math.hypot(dx, dz) || 0.1, top = this.top(r) * t.s, y = clamp(p.y, 0, top), d = Math.hypot(l, p.y - y), dir = { x: dx / l, y: 0, z: dz / l }; if (d > F) return; const push = clamp((B - d) / B, 0, 1) * (3 + 2.2 * k);
    // листья сдувает первыми
    const gone = clamp(1.2 - d / F, 0.1, 0.95) * rr(0.7, 1); if (r.bare < 0.97) { const was = r.bare; r.bare = Math.min(0.97, was + (1 - was) * gone); if (this.top(r) > t.K.H * 0.5) this.hooks.leaves(t, p, Math.round((r.bare - was) * 60), this.top(r) * t.s); }
    // сучья со стороны взрыва ломает чаще
    if (d < B) for (const q of t.G.limbs) { if (q.at < r.lo || q.at > r.hi || (r.mask >> q.id) & 1) continue; const A = q.arms[0], c = V.copy(A.mid).multiplyScalar(t.s).applyQuaternion(t.q0), e = Math.hypot(c.x + dx, c.y - p.y, c.z + dz), side = -(A.dir.x * dir.x + A.dir.z * dir.z); if (R1() < clamp(1.05 * (1 - e / B) + 0.25 * side, 0, d < S ? 0.5 : 0.85)) // у сломанных стволов часть кроны остаётся: из неё и куча
        { const u = clamp(1 - e / B, 0.1, 1) * (3 + 2.2 * k); this.lose(r, q.id, { x: dir.x * u, y: u * 0.45, z: dir.z * u }); } }
    if (d < S * 0.5 && k > 2.4 && p.y < 3 && r.lo < 0) { this.shred(r, p, dir, d / S, k); return; } // в самой воронке от дерева остаются щепки и ветки
    if (d < S * 0.66 && k > 2.4 && p.y < 3 && r.lo < 0 && R1() < 0.6) { const H = this.top(r); if (R1() < 0.55) { const q = this.snap(r, H * rr(0.35, 0.6), dir, 1 + push * 0.22); if (q && R1() < 0.5) this.snap(q, lerp(q.lo, this.top(q), rr(0.4, 0.6)), dir, 1 + push * 0.25); } this.uproot(r, dir, 1 + push * 0.18); return; } // у самой воронки — с корнем
    if (d < S) { const h = p.y > 2.5 ? y / t.s + rr(-0.3, 0.3) : d < S * 0.6 ? rr(0.5, 2.2) : rr(1.2, this.top(r) * 0.55), q = this.snap(r, h, dir, 1 + push * 0.16); if (q && d < S * 0.6 && R1() < 0.45) this.snap(q, lerp(q.lo, this.top(q), rr(0.35, 0.65)), dir, 1 + push * 0.2); }
    else if (d < S * 1.5 && R1() < 0.5 * (1.5 - d / S) * 2 && this.top(r) > t.K.H * 0.8) this.snap(r, this.top(r) * rr(0.5, 0.78), dir, 1 + push * 0.1); // подальше ломает только верхушки
    this.show(r);
  }
  /** Рвануло под деревом: комель — в щепу, верхушку ломает пополам и швыряет прочь, сучья летят во все стороны. near — 0 в центре, 0,5 на краю. */
  shred(r, p, dir, near, k) {
    const { t } = r, { G, s } = t, H = this.top(r), V0 = 5.5 + 2.1 * k, out = (m, up) => { const a = Math.atan2(dir.z, dir.x) + rr(-1, 1) * (0.5 + 1.2 * (0.5 - near)), u = V0 * m * rr(0.6, 1.25); return { x: Math.cos(a) * u, y: up * V0 * rr(0.5, 1.1), z: Math.sin(a) * u }; };
    const cut = H > 3 ? H * rr(0.34, 0.5) : 0, q = cut ? this.snap(r, cut, dir, 1.5) : null, parts = []; if (q) { parts.push(q); if (this.top(q) - q.lo > 2.6) { const w = this.snap(q, lerp(q.lo, this.top(q), rr(0.38, 0.55)), dir, 1.5); if (w) parts.push(w); } }
    for (const l of G.limbs) { const w = [r, ...parts].find((c) => l.at > c.lo && l.at < c.hi && !((c.mask >> l.id) & 1)); if (w && (w === r || R1() < 0.72)) this.lose(w, l.id, out(0.9, 0.55), 2.5); }
    for (const w of parts) { const v = out(1, 0.5), m = Math.min(1, 1.25 - 0.3 * clamp(w.rb.mass() / 500, 0, 1.5)); w.rb.setLinvel({ x: v.x * m, y: v.y * m, z: v.z * m }, true); w.rb.setAngvel({ x: rr(-3.5, 3.5), y: rr(-2, 2), z: rr(-3.5, 3.5) }, true); this.show(w); }
    const lo = 0, hi = this.top(r), boxes = []; for (let y = lo; y < hi; y += 0.8 / s) { const c = this.core(r, Math.min(hi, y + 0.4 / s), new THREE.Vector3()), w = Math.max(0.05, G.rad(y)) * s * 1.7; boxes.push([c.x, c.y, c.z, w, 0.8, w, L.WOOD, y > 1 ? 0xcfae7c : 0xb8946a], [c.x + w * 0.4, c.y, c.z, w * 0.3, 0.9, w, L.WOOD, 0x6f6252]); }
    for (let i = 0; i < boxes.length; i += 6) this.hooks.shatter({ boxes: boxes.slice(i, i + 6), at: (a, o) => { o[0] = a[0]; o[1] = a[1]; o[2] = a[2]; return o; }, q: null, from: [p.x, p.y - 0.8, p.z], power: 2.2, cut: 0.16 });
    for (let i = Math.round(rr(9, 15)); i > 0; i--) { const v = out(1.1, 0.6), a = rr(0, 6.28); this.bough(t, rr(0.7, 1.9) * s, this.core(r, rr(0.3, hi), new THREE.Vector3()), W.set(Math.cos(a), rr(-0.3, 0.6), Math.sin(a)).clone(), [v.x, v.y, v.z], Math.max(r.bare, 0.55)); }
    this.hooks.crack([t.x, 1, t.z], 1.2); r.lo = 50; r.hi = 0.02; if (r.col) { this.byHandle.delete(r.col.handle); this.world.removeCollider(r.col, true); r.col = null; } this.show(r);
  }
  shove(q, p, k, S, B) {
    if (!q.rb) return; const c = q.rb.worldCom(), dx = c.x - p.x, dy = c.y - p.y, dz = c.z - p.z, d = Math.hypot(dx, dy, dz) || 0.1; if (d > B + 2) { q.rb.wakeUp(); return; } const m = q.rb.mass(), u = Math.min(9, clamp(1 - d / (B + 2), 0, 1) * 900 * k / m + 1.2), l = Math.hypot(dx, dz) || 0.1;
    q.age = 0; q.rb.applyImpulse({ x: dx / l * u * m, y: u * 0.55 * m, z: dz / l * u * m }, true); q.rb.setAngvel({ x: rr(-1.5, 1.5), y: rr(-1.5, 1.5), z: rr(-1.5, 1.5) }, true); for (const l of q.t.G.limbs) if (l.at > q.lo && l.at < q.hi && R1() < 0.5 * clamp(1.2 - d / B, 0, 1)) this.lose(q, l.id, { x: dx / d * u, y: u * 0.5, z: dz / d * u });
    if (d < S * 0.8 && R1() < 0.7) this.snap(q, lerp(this.low(q), this.top(q), rr(0.3, 0.7)), { x: dx / l, z: dz / l }, 1.5); this.show(q);
  }
  /** Высота точки на куске дерева, в его мерках. */
  along(p, P) { const { t } = p; V.set(P[0], P[1], P[2]); if (!p.rb) V.sub(E3.set(t.x, 0, t.z)).applyQuaternion(Q.copy(t.q0).invert()); else { const o = p.rb.translation(), r = p.rb.rotation(); V.sub(E3.set(o.x, o.y, o.z)).applyQuaternion(Q.set(r.x, r.y, r.z, r.w).invert()); } return V.y / t.s; }

  /** На дерево упал обломок: J — импульс. */
  struck(handle, J, p) {
    const q = this.byHandle.get(handle); if (!q) return false; if (J < 900) return true; const h = this.along(q, p), { t } = q; let n = 0;
    for (const l of t.G.limbs) if (Math.abs(l.at - h) < 1.6 && l.at > q.lo && l.at < q.hi && n < 3 && R1() < 0.5) { this.lose(q, l.id, { x: rr(-1, 1), y: 0, z: rr(-1, 1) }, 0.5); n++; }
    if (J > 5200 && !q.rb) { const a = R1() * 6.28; this.snap(q, h, { x: Math.cos(a), z: Math.sin(a) }, 1); } this.show(q); return true;
  }
  /** Пули: несколько тяжёлых или много мелких перебивают ствол в этом месте. Возвращает true, если сломалось. */
  shot(handle, dmg, P, d) {
    const q = this.byHandle.get(handle); if (!q) return false; const h = this.along(q, P), r = q.t.G.rad(h) * q.t.s; q.wear = (Math.abs((q.wearAt ?? h) - h) < 0.8 ? q.wear || 0 : 0) + dmg; q.wearAt = h;
    if (q.wear > 900 * r * r + 5) { q.wear = 0; return !!this.snap(q, h, { x: d.x, z: d.z }, 0.9); } return false;
  }

  /** Каждый кадр: стволы падают, при ударе о землю теряют сучья. */
  sync(dt) {
    let moved = false; if (dt > 0) { if (this.fly.length) { this.soar(dt); moved = true; } this.patrol(6); }
    for (const p of this.logs) {
      if (p.rb.isSleeping()) { if (!p.still) { p.still = true; this.pose(p); moved = true; } continue; } p.still = false; p.age += dt; this.pose(p); moved = true; if (dt <= 0) continue;
      const v = p.rb.linvel(), w = p.rb.angvel(), c = p.rb.worldCom(), tip = this.core(p, Math.min(this.top(p), p.t.K.H * 0.8), W), rx = tip.x - c.x, ry = tip.y - c.y, rz = tip.z - c.z, u = [v.x + w.y * rz - w.z * ry, v.y + w.z * rx - w.x * rz, v.z + w.x * ry - w.y * rx];
      if (p.v) { const hit = Math.hypot(u[0] - p.v[0], u[1] - p.v[1], u[2] - p.v[2]); if (hit > 2.2 && p.age > 0.1) this.crash(p, hit, p.v); } p.v = u;
      if (p.age > 5 && Math.hypot(v.x, v.y, v.z) < 0.3 && Math.hypot(w.x, w.y, w.z) < 0.3) p.rb.sleep();
    }
    return moved;
  }
  /** Ствол с размаху лёг: нижние сучья подламываются, что под ним — получает удар. */
  crash(p, hit, v) {
    let n = 0; for (const l of p.t.G.limbs) { if (l.at < p.lo || l.at > p.hi || (p.mask >> l.id) & 1) continue; const m = this.at(p, V.copy(l.arms[0].mid)); if (m.y < this.height(m.x, m.z) + 0.55 && R1() < clamp(hit * 0.08, 0.12, 0.5)) { this.lose(p, l.id, { x: v[0] * 0.25, y: 0.8, z: v[2] * 0.25 }, 0.8); n++; } }
    if (!p.soft && hit > 3) { p.soft = true; this.shape(p); } if (n) this.show(p); if (hit > 3.5) { const J = Math.min(16000, p.rb.mass() * hit * 5), P = this.core(p, lerp(this.low(p), this.top(p), 0.6), new THREE.Vector3()); this.hooks.crack([P.x, P.y, P.z], 0.5); for (const c of p.cols) this.world.contactPairsWith(c, (o) => this.hooks.hit(o.handle, J, [P.x, P.y, P.z])); }
  }

  reset() {
    for (const p of this.logs) this.world.removeRigidBody(p.rb); this.logs.length = 0; for (const t of this.trees) if (t.root.col) this.world.removeCollider(t.root.col, true); this.byHandle.clear();
    for (const s of this.sets) { s.herd.n = s.herd.base; for (const b of s.boughs) { b.h.n = 0; b.free.length = 0; b.h.touch(); } } this.fly.length = this.lie.length = 0; this.pile.clear(); for (const t of this.trees) this.stand(t);
  }
  /** Облетевшие к этому сезону листья. */
  season(s) { for (const t of this.trees) { t.bare0 = s === 1 ? 0 : s === 2 ? 0.3 : clamp(t.K.bare + ((t.i * 37) % 100) / 220 - 0.2, 0, 0.85); if (t.root.hi > 90 && !t.root.mask && !t.root.rb) { t.root.bare = Math.max(t.root.bare > 0.9 ? 0.9 : 0, t.bare0); this.show(t.root); } } }
}
