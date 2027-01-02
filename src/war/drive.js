// Как техника ездит и летает. Танк — тяжёлое тело на пружинах: каждый каток щупает землю под собой.
// Вертолёт держится сам: стики просят скорость, машина кренится туда, куда разгоняется.

import * as THREE from 'three';
import { clamp, lerp } from '../core/math.js';
import { Model } from './model.js';
import { MOOD } from '../render/mood.js';
import { gust } from '../render/gust.js';
import { Harm } from './harm.js';
import { L } from '../world/layers.js';

const R1 = Math.random, rr = (a, b) => a + (b - a) * R1(), V = THREE.Vector3, UP = new V(0, 1, 0);
// Группы столкновений. Машины, упавшие стволы и кирпичную мелочь броня не замечает: танк едет по ним катками, а не упирается лбом.
// Низ корпуса не замечает ещё и землю с осыпью — там его держат одни катки.
const ARMOR = 0x0200ffff, HULL = 0x0400ffff;

class Unit {
  constructor(war, id, K, [x, y, z], yaw) {
    const { g } = war, { world } = g, R = g.physics.R, I = K.info; Object.assign(this, { war, g, id, K, I, hp: 1, dead: false, crew: false, t: 0, pos: new V(x, y, z), vel: new V(), q: new THREE.Quaternion(), fwd: new V(1, 0, 0), up: new V(0, 1, 0), right: new V(0, 0, 1), yaw, tmp: new V(), tmp2: new V(), inv: new THREE.Quaternion() });
    this.m = new Model(g.scene, K); const M = I.mass, [L, W, H] = [I.L, I.W, I.H]; this.iner = [M / 12 * (W * W + H * H), M / 12 * (L * L + W * W), M / 12 * (L * L + H * H)];
    const D = R.RigidBodyDesc.dynamic().setTranslation(x, y, z).setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }).setAdditionalMassProperties(M, { x: 0, y: I.heli ? 1.9 : 0.95, z: 0 }, { x: this.iner[0], y: this.iner[1], z: this.iner[2] }, { x: 0, y: 0, z: 0, w: 1 }).setCanSleep(true).setCcdEnabled(!I.heli);
    this.rb = world.createRigidBody(D); this.cols = []; this.ray = new R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 }); this.R = R; this.harm = new Harm(this);
  }
  box([x, y, z, a, b, c], f = 0.35) { const { R, war } = this, q = this.g.world.createCollider(R.ColliderDesc.roundCuboid(a - 0.06, b - 0.06, c - 0.06, 0.06).setTranslation(x, y, z).setDensity(0).setFriction(f).setCollisionGroups(this.I.heli ? 0x0800ffff : y < 1.25 ? HULL : ARMOR), this.rb); q.low = y < 1.25; this.cols.push(q); war.byHandle.set(q.handle, this); return q; }
  read() { const t = this.rb.translation(), r = this.rb.rotation(), v = this.rb.linvel(); this.pos.set(t.x, t.y, t.z); this.q.set(r.x, r.y, r.z, r.w); this.vel.set(v.x, v.y, v.z); this.fwd.set(1, 0, 0).applyQuaternion(this.q); this.up.set(0, 1, 0).applyQuaternion(this.q); this.right.set(0, 0, 1).applyQuaternion(this.q); this.inv.copy(this.q).invert(); this.yaw = Math.atan2(-this.fwd.z, this.fwd.x); }
  /** Точка корпуса в мире и обратно. */
  at(p, o = new V()) { return o.set(p[0], p[1], p[2]).applyQuaternion(this.q).add(this.pos); }
  local(p, o = new V()) { return o.copy(p).sub(this.pos).applyQuaternion(this.inv); }
  cast(o, d, len) { const r = this.ray; r.origin.x = o.x; r.origin.y = o.y; r.origin.z = o.z; r.dir.x = d.x; r.dir.y = d.y; r.dir.z = d.z; return this.g.world.castRayAndGetNormal(r, len, true, undefined, undefined, undefined, this.rb, (c) => c !== this.g.player.collider); }
  /** Дом впереди по ходу просыпается заранее, чтобы к удару был настоящим. */
  scout(h) {
    if ((this.eyeT = (this.eyeT || 0) - h) > 0) return; this.eyeT = 0.15; const v = this.vel, s = v.length(); if (s < 1.5) return; const d = this.sd ??= new V(), o = this.so ??= new V(); d.copy(v).divideScalar(s); for (const k of [-1, 0, 1]) { o.copy(this.pos).addScaledVector(this.right, k * 1.5); o.y += this.I.heli ? 1.8 : 1.2; const r = this.cast(o, d, 8 + s * 3); if (r) this.g.city.poke(r.collider.handle, 900); }
  }
  show() { const { root } = this.m; root.position.copy(this.pos); root.quaternion.copy(this.q); const d = this.pos.distanceTo(this.g.camera.position) * Math.min(1, this.g.camera.fov / 60); this.m.setLod(d > 42 ? 1 : 0); this.near = d; }
  remove() { const { war, g } = this; for (const c of this.cols) war.byHandle.delete(c.handle); g.world.removeRigidBody(this.rb); this.cab?.dispose(); if (this.lost) { g.scene.remove(this.lost.o); g.world.removeRigidBody(this.lost.rb); } this.m.dispose(); this.mute(); }
  mute() { for (const s of Object.values(this.snd || {})) s?.stop(); this.snd = null; }
}

// ---------------------------------------------------------------- танк
const SINK = 0.11; // насколько просела подвеска под весом машины, м
export class Tank extends Unit {
  constructor(...a) {
    super(...a); const { I } = this, { slope = 0.6 } = I; for (const b of I.box) this.box(b);
    this.legs = []; for (const s of [0, 1]) { const z = (s ? -1 : 1) * I.track.z; I.wheels.forEach(([x], i) => this.legs.push({ x, z, s, i, low: 0, w: 1 })); for (const e of [I.idler, I.sprocket]) this.legs.push({ x: e[0], z, s, i: -1, low: e[1] - e[2] - 0.05, w: 1.2 }); }
    this.gas = this.turn = this.v = this.spin = 0; this.tv = [0, 0]; this.aimYaw = this.aimPitch = 0; this.rate = 0.78; this.lim = this.id === 'm1' ? [-0.17, 0.35] : [-0.10, 0.25]; this.grip = 0; this.ramT = 0; this.press = 0; this.trail = 0; this.cars = new Map(); this.goalY = 0; this.goalP = 0; void slope;
  }
  /** Сколько держится на гусеницах, пружины и тяга. Один шаг физики. */
  step(h) {
    if (this.dead && this.rb.isSleeping()) return; const { I, rb, legs } = this, want = Math.abs(this.gas) > 0.03 || Math.abs(this.turn) > 0.03; if (rb.isSleeping()) { if (!want) return; rb.wakeUp(); }
    this.beat = (this.beat || 0) + 1; const H = this.harm, run = H.ok('engine') ? (H.hp('engine') < 0.5 ? 0.55 : 1) : 0, okR = H.ok('trackR'), okL = H.ok('trackL'), legsOk = (okR + okL) / 2; if (!run) this.gas = this.turn = 0;
    this.read(); const M = I.mass, n = I.wheels.length * 2, k = M * 9.81 / (n * SINK), c = 2 * 0.5 * Math.sqrt(k * M / n), w = rb.angvel(), W = this.wv ??= new V(), O = this.o ??= new V(), D = this.d ??= new V(), com = this.com ??= new V(), N = this.n ??= new V(); W.set(w.x, w.y, w.z); D.copy(this.up).negate(); com.copy(this.up).multiplyScalar(0.95).add(this.pos); N.set(0, 0, 0); let on = 0;
    const over = this.up.y < 0.4; if (over !== this.over) { this.over = over; for (const c of this.cols) if (c.low) c.setCollisionGroups(over ? ARMOR : HULL); } // перевернулся — лежит бортом на земле
    const T = 1.55; for (const q of legs) {
      O.set(q.x, T, q.z).applyQuaternion(this.q).add(this.pos); let r = this.cast(O, D, T + SINK + 0.05); if (r && T - r.timeOfImpact > 0.72) { const c = this.g.env.cars.byHandle.get(r.collider.handle); if (c?.K) this.squash(c, h); r = null; } /* это уже стена, а не ступенька; легковушка — подминаем */ let y = r ? T - r.timeOfImpact : -SINK; if (r) this.under(r.collider, q, O, D, r.timeOfImpact, h);
      q.y = y = Math.min(y, 0.75); const press = y - q.low + (q.i < 0 ? 0 : SINK); if (!r || press <= 0) continue;
      O.addScaledVector(D, T - q.low); const rx = O.x - com.x, ry = O.y - com.y, rz = O.z - com.z, vx = this.vel.x + W.y * rz - W.z * ry, vy = this.vel.y + W.z * rx - W.x * rz, vz = this.vel.z + W.x * ry - W.y * rx, up = vx * this.up.x + vy * this.up.y + vz * this.up.z;
      const F = clamp(k * press * q.w - c * up, 0, k * SINK * 4.2), nx = lerp(this.up.x, r.normal.x, 0.35), ny = lerp(this.up.y, r.normal.y, 0.35), nz = lerp(this.up.z, r.normal.z, 0.35); rb.applyImpulseAtPoint({ x: nx * F * h, y: ny * F * h, z: nz * F * h }, { x: O.x, y: O.y, z: O.z }, true);
      const b = r.collider.parent(); if (b?.isDynamic() && b !== rb) b.applyImpulseAtPoint({ x: 0, y: -Math.min(F, b.mass() * 60) * h * 0.5, z: 0 }, { x: O.x, y: O.y, z: O.z }, true);
      N.x += r.normal.x; N.y += r.normal.y; N.z += r.normal.z; on++;
    }
    this.grip = on / n; const g = Math.min(1, on / (n * 0.5)); if (!on) { this.tv[0] += (this.gas * I.speed - this.tv[0]) * h; this.tv[1] += (this.gas * I.speed - this.tv[1]) * h; return; } N.normalize();
    // тяга вдоль склона, юз поперёк, доворот разностью гусениц
    const f = this.tf ??= new V(), s = this.ts ??= new V(); f.copy(this.fwd).addScaledVector(N, -this.fwd.dot(N)).normalize(); s.crossVectors(f, N); const v = this.vel.dot(f), side = this.vel.dot(s), top = I.speed * run * (legsOk === 1 ? 1 : legsOk * 0.22) * (this.gas < 0 ? 0.42 : 1) * (1 - 0.3 * Math.abs(this.turn)), goal = this.dead ? 0 : this.gas * top, dv = goal - v, go = Math.sign(goal) === Math.sign(dv) && goal !== 0, a = clamp(dv * 3.5, go && dv < 0 || !go ? -6.5 : -1, 1e3), acc = go ? Math.sign(dv) * Math.min(Math.abs(dv) * 3.5, 30 / Math.max(6, Math.abs(v)) + 0.6) : clamp(a, -6.5, 6.5);
    const F = clamp(acc + 9.81 * f.y * 0.9, -7.5, 7.5) * M * g * h, S = clamp(-side * 7, -7.5, 7.5) * M * g * h; rb.applyImpulse({ x: f.x * F + s.x * S, y: f.y * F + s.y * S, z: f.z * F + s.z * S }, true); rb.applyTorqueImpulse({ x: this.right.x * acc * M * 0.10 * h, y: this.right.y * acc * M * 0.10 * h, z: this.right.z * acc * M * 0.10 * h }, true); // клюёт носом на тормозах
    const wy = W.dot(this.up), wg = this.dead ? 0 : legsOk === 1 ? -this.turn * I.turn * (1 - 0.35 * Math.min(1, Math.abs(v) / I.speed)) : (okL - okR) * -this.gas * 0.45 - this.turn * I.turn * legsOk * 0.5, t = clamp((wg - wy) * 6, -4, 4) * this.iner[1] * g * h; rb.applyTorqueImpulse({ x: this.up.x * t, y: this.up.y * t, z: this.up.z * t }, true);
    this.v = v; this.spin = wy; this.tv[0] = v + wy * I.track.z; this.tv[1] = v - wy * I.track.z; this.scout(h); if (!this.dead) { this.ram(h, v); if (want && (this.sole = (this.sole || 0) - h) < 0) { this.sole = 0.1; this.grind(); } }
    if (!want && Math.abs(v) < 0.05 && Math.abs(wy) < 0.02 && this.vel.length() < 0.06) { this.rest = (this.rest || 0) + h; if (this.rest > 1.5) rb.sleep(); } else this.rest = 0;
  }

  /** Под гусеницей машина: она сплющивается, пока танк по ней едет. */
  under(col, q, O, D, t, h) { const c = this.g.env.cars.byHandle.get(col.handle); if (c?.K) { this.squash(c, h); return; } const k = this.g.D.byCollider.get(col.handle)?.cluster; if (k && (k.vol < 0.5 || Math.abs(this.v) > 2)) this.crush(k, O, h * 2.5); }
  /** Обломок под гусеницей или у лобовой брони: мелкий в крошку, крупный раскалывается. */
  crush(k, q, t) {
    const { D } = this.g; if (k.chip) { const i = k.ghost && k.vol > 0.05 ? D.ghosts.indexOf(k) : -1; if (i >= 0) { D.ghosts.splice(i, 1); D.crumble(k); } return i >= 0; } if (!D.clusters.has(k) || (k.cool || 0) > D.time || (k.squeeze = (k.squeeze || 0) + t) < 0.12 + k.vol * 0.25) return false; k.squeeze = 0; const p = k.body.translation(); this.g.audio.impact([p.x, p.y, p.z], 9000, k.kit ? 'brick' : 'concrete');
    if (k.vol < 0.45) D.grind(k); else { k.cool = D.time + 0.4; D.wreck(k, [[lerp(q.x, p.x, 0.4), lerp(q.y, p.y, 0.4), lerp(q.z, p.z, 0.4)]], 7); } D.poke(4); return true;
  }
  squash(c, h) {
    const C = this.g.env.cars, K = c.K, P = [this.pos.x, this.pos.y, this.pos.z]; let s = this.cars.get(c); if (s?.beat === this.beat) return; // катков много, а машина одна
    if (!s) { C.soften(c); C.breakGlass(c, [0, 1.5, 0]); this.cars.set(c, (s = { low: c.squat ?? 1, t: 0, next: 0 })); for (let i = 1; i <= 6; i++) if (R1() < 0.35) C.tear(c, i, P, 3); C.hooks.clang([c.rb.translation().x, 0.8, c.rb.translation().z], 9000); this.g.player.shake(0.12, 0.4); }
    s.beat = this.beat; s.t = 0; s.low = c.squat = Math.max(0.30, s.low - h * 2.6); if (s.low > 0.31) this.slow(0.996); c.rb.setLinearDamping(3); c.rb.setAngularDamping(3); const G = K.dims, tall = Math.max(0.12, (G.belt - G.sill) * s.low / 2); const [a, b] = c.cols2 ??= [0, 1].map((i) => c.rb.collider(i));
    c.mesh.cabin.scale.y = clamp(s.low * 1.15 - 0.08, 0.2, 1); const lie = clamp((0.8 - s.low) * 2.4, 0, 1.25); c.wheels.forEach((w, i) => { const e = K.wheels[i], k = Math.sign(e[2]); s.bend ??= [0, 1, 2, 3].map(() => rr(0.75, 1.1)); const q = lie * s.bend[i]; w.rotation.x = q; w.position.y = lerp(e[1], 0.16, Math.min(1, q)) - 0.55; w.position.z = e[2] + k * 0.16 * q; }); // сиденья и колёса приплюснуло вместе с кузовом
    try { const E = a.halfExtents(); a.setHalfExtents({ x: E.x, y: Math.max(0.05, tall - 0.08), z: E.z }); a.setTranslationWrtParent({ x: 0, y: G.sill - 0.55 + tall, z: 0 }); const ch = Math.max(0.03, (G.top - G.belt) / 2 * Math.max(0, s.low * 1.4 - 0.4)); b.setHalfExtents({ x: G.cab[1], y: ch, z: G.cab[2] }); b.setTranslationWrtParent({ x: G.cab[0], y: G.sill - 0.55 + tall * 2 + ch, z: 0 }); } catch { /* тело уже убрали */ }
  }
  /** Отпечаток гусениц на кузове: что попало под них, не выше земли под катком. */
  press_(c, s) {
    const g = c.mesh?.paint?.geometry; if (!g || !c.own) return; const p = g.attributes.position, { I } = this, t = c.rb.translation(), r = c.rb.rotation(), Q = new THREE.Quaternion(r.x, r.y, r.z, r.w), B = Q.clone().invert(), a = this.tmp, w = I.track.w / 2 + 0.06, x0 = I.sprocket[0] - 0.4, x1 = I.idler[0] + 0.25, belt = c.K.dims.belt; let any = false;
    for (let i = 0; i < p.count; i++) {
      a.fromBufferAttribute(p, i); const was = a.y; if (was < 0.2) continue; const ax = a.x, ay = a.y, az = a.z; a.y -= 0.55; a.applyQuaternion(Q); a.x += t.x; a.y += t.y; a.z += t.z; const wy = a.y; this.local(a, a); if (a.x < x0 || a.x > x1) continue; const e = Math.abs(a.z), lane = Math.abs(e - I.track.z) < w, belly = e < I.track.z - w; if (!lane && !belly && e > I.W / 2 + 0.1) continue;
      const q = Math.sin(ax * 31 + az * 17) * 0.5 + Math.sin(az * 43 - ax * 23) * 0.5, front = clamp((x1 - a.x) / 0.9, 0, 1), cap = (lane ? 0.20 + 0.22 * s.low + 0.05 * q : I.clear + 0.10 * q) + (1 - front) * 0.5, y = a.y; if (y <= cap && !(lane === false && e > I.track.z)) continue; const down = Math.max(0, y - cap) * 0.8 || Math.max(0, was - belt) * 0.25; if (down < 0.004) continue;
      p.setXYZ(i, ax + q * 0.03, Math.max(0.16 + 0.03 * q, ay - down), az + q * 0.03); any = true; void wy; void B;
    }
    if (any) { p.needsUpdate = true; facets(g); }
  }

  /** Таран: что перед бронёй, то ломается. Дом — кусками, дерево — под корень. */
  ram(h, v) {
    const { I, g, D = g.D } = this, dir = Math.abs(v) > 0.4 ? Math.sign(v) : Math.sign(this.gas); if (!dir || (Math.abs(this.gas) < 0.05 && Math.abs(v) < 0.5)) { this.press = 0; return; } if ((this.ramT -= h) > 0) return;
    const nose = I.box[0][3] + I.box[0][0] * dir - 0.5, len = 0.62 + Math.abs(v) * 0.10, O = this.o, d = this.d.copy(this.fwd).multiplyScalar(dir), power = Math.abs(v); let wall = null, fixed = false, chew = 3;
    // всё, что попало в коробку перед носом
    this.at([(nose + len / 2) * dir, 1.05, 0], O); const near = [], S = this.shape ??= new this.R.Cuboid(1, 0.72, I.W / 2 - 0.12); S.halfExtents.x = len / 2; const grab = (c) => { near.push(c); return near.length < 60; }; g.world.intersectionsWithShape(O, this.q, S, grab, undefined, undefined, undefined, this.rb);
    { const t = I.box[1], U = this.brow ??= new this.R.Cuboid(1, 0.5, t[5]); U.halfExtents.x = len / 2; g.world.intersectionsWithShape(this.at([t[0] + (t[3] + len / 2) * dir, 1.95, 0], this.tmp2), this.q, U, grab, undefined, undefined, undefined, this.rb); } // и перед башней
    for (const c0 of near) {
      const H = c0.handle, c = D.byCollider.get(H), q = this.at([nose * dir, 1.05, clamp(this.local(c0.translation(), this.tmp).z, -1.5, 1.5)], this.tmp2), from = [q.x - d.x, q.y - 0.3, q.z - d.z]; if (c0 === g.player.collider) continue;
      if (c?.isProp) { D.removeProp(c, true, { from, power: 0.9 }); continue; } if (c?.el) { if (c.cluster) { if (chew > 0 && this.crush(c.cluster, q, 0.05)) chew--; continue; } const t = c0.projectPoint(q, true)?.point; if (!t) continue; const m = Math.hypot(t.x - q.x, (t.y - q.y) * 0.6, t.z - q.z); if (!wall || m < wall.m) wall = { P: [t.x, t.y, t.z], el: c.el, m }; continue; }
      const it = g.env.street.byHandle.get(H); if (it) { if (it.kind === 'pole') { if (power > 0.6) g.env.street.topple(it, { x: from[0], y: 0, z: from[2] }, 0.7); } else if (power > 0.6 || (it.push = (it.push || 0) + 0.06) > 0.4) g.env.street.smash(it, from, 0.35 + power * 0.06); this.slow(0.985); continue; }
      const tree = g.env.copse.byHandle.get(H); if (tree?.rb) { const m = tree.rb.mass(), w = tree.rb.linvel(), want = power + 0.6; if (w.x * d.x + w.z * d.z < want) tree.rb.applyImpulse({ x: d.x * m * 0.5, y: m * 0.06, z: d.z * m * 0.5 }, true); continue; } if (tree) { if (!tree.rb && (power > 1.2 || (tree.push = (tree.push || 0) + 0.05) > 0.5)) { const C = g.env.copse; if (R1() < 0.45) C.uproot(tree, { x: d.x, z: d.z }, 1 + power * 0.06); else if (C.snap(tree, 0.45, { x: d.x, z: d.z }, 1 + power * 0.06) && tree.col) { C.byHandle.delete(tree.col.handle); g.world.removeCollider(tree.col, true); tree.col = null; } /* пень броню не держит */ g.player.shake(0.1, 0.3); this.slow(0.9); } continue; }
      const car = g.env.cars.byHandle.get(H); if (car) { if (car.K && power > 0.5) this.squash(car, 0.05); continue; } if (this.war.byHandle.has(H)) continue; if (g.city.poke(H, 1000)) { fixed = true; continue; } const b = c0.parent(); if (!b || b.isFixed()) fixed = true;
    }
    this.ramT = 0.05; if (!wall) { if (!fixed) this.press = Math.max(0, this.press - 0.1); return; }
    this.press += 0.05 * (0.4 + Math.abs(this.gas)) + power * 0.05; if (power < 1.3 && this.press < 0.55) return;
    const el = wall.el, hard = el.reinf ? 1.25 : 1, R = clamp(1.05 + power * 0.055, 1.05, 1.9) / hard ** 0.5; this.press = 0; this.ramT = 0.16; D.explode(wall.P, [d.x, d.y, d.z], { R, jet: 0.3, glass: 1.6, decor: 0.5, push: 0.35 + power * 0.03, bias: 1.7, props: 1.5 }); if (R1() < 0.6) D.explode([wall.P[0], wall.P[1] + 0.9, wall.P[2]], [d.x, d.y, d.z], { R: R * 0.8, jet: 0.3, glass: 1, decor: 0.3, push: 0.3, bias: 1.7, props: 1 });
    const du = this.m.state.dust; du.value = Math.min(1, du.value + 0.07); if (R1() < 0.25) { const a = this.local({ x: wall.P[0], y: wall.P[1], z: wall.P[2] }, this.tmp).clone(), S = this.harm.skin('hull', new V(a.x + dir, clamp(a.y, 0.6, 1.5), clamp(a.z, -1.6, 1.6)), new V(-dir, 0, 0), 3); if (S) { this.harm.mark('hull', S.p, S.n, rr(0.12, 0.3), 0); if (R1() < 0.4) this.harm.tear('hull', S.p, 0.3, this.vel, { n: 1, big: 1.1 }); } }
    this.slow(clamp(1 - el.t * 1.1 * hard, 0.55, 0.9)); g.audio.impact(wall.P, 60000, el.reinf ? 'concrete' : 'brick'); g.player.shake(clamp(0.1 + power * 0.03, 0, 0.45), 0.5); g.touch?.buzz(40); for (let i = 0; i < 4; i++) g.fx.dust(wall.P[0] + rr(-1, 1), wall.P[1] + rr(-0.6, 1.4), wall.P[2] + rr(-1, 1), -d.x * rr(0, 2), rr(0.4, 1.6), -d.z * rr(0, 2), 1.5, [0.52, 0.49, 0.45], true);
    if (power > 9) this.war.hurt(this, 0.02);
  }
  /** Всё, что набилось под днище, перемалывается: иначе танк сядет брюхом на кучу. */
  grind() {
    const { I, g, D = g.D } = this, S = this.flat ??= new this.R.Cuboid(I.L / 2 * 0.42, 0.40, I.W / 2 - 0.05), b = I.box[0], L = []; S.halfExtents.x = b[3] - 0.1; g.world.intersectionsWithShape(this.at([b[0], 0.42, 0], this.o), this.q, S, (c) => { const k = D.byCollider.get(c.handle), car = !k && g.env.cars.byHandle.get(c.handle); if (k) L.push(k); else if (car?.K) this.squash(car, 0.1); return L.length < 60; }, undefined, undefined, undefined, this.rb); let n = 4;
    for (const c of L) { if (n <= 0) break; if (c.isProp) { D.removeProp(c, true, { from: [this.pos.x, this.pos.y + 0.5, this.pos.z], power: 0.7 }); n--; } else if (c.cluster) { const p = c.cluster.body.translation(); if (this.crush(c.cluster, p, 0.1)) n--; } else if (c.el && (this.stuck = (this.stuck || 0) + 0.1) > 0.5) { this.stuck = 0; const q = c.collider.projectPoint(this.at([b[0], 0.5, 0], this.tmp), true)?.point; if (q) D.explode([q.x, q.y, q.z], [this.fwd.x * Math.sign(this.gas), -0.2, this.fwd.z * Math.sign(this.gas)], { R: 0.95, jet: 0.2, glass: 0.8, decor: 0.3, push: 0.25, bias: 1.6, props: 1 }); n -= 2; } }
  }
  slow(k) { const v = this.rb.linvel(); this.rb.setLinvel({ x: v.x * k, y: v.y, z: v.z * k }, true); }

  /** Башня и пушка поворачиваются к точке. */
  aim(p, dt, drop = 0) {
    const { I } = this, a = this.local(p, this.tmp); a.y += drop; const x = a.x - I.turret[0], z = a.z - I.turret[2]; this.goalY = Math.atan2(-z, x); const back = I.gun[0] - I.turret[0], flat = Math.max(1, Math.hypot(x, z) - back); this.goalP = clamp(Math.atan2(a.y - I.gun[1], flat), ...this.lim); this.swing(dt);
  }
  swing(dt) { const d = Math.atan2(Math.sin(this.goalY - this.aimYaw), Math.cos(this.goalY - this.aimYaw)), m = this.rate * (this.harm.ok('ring') ? 1 : 0.07) * dt, was = this.aimYaw; this.aimYaw += clamp(d * Math.min(1, dt * 9), -m, m); this.aimPitch += clamp((this.goalP - this.aimPitch) * Math.min(1, dt * 9), -0.5 * dt, 0.5 * dt); this.swung = Math.abs(this.aimYaw - was) / Math.max(dt, 1e-4); }

  update(dt) {
    const { m, I } = this; this.read(); this.show(); this.harm.update(dt); const { mesh } = m; if (this.kick > 0.001) this.kick *= Math.exp(-dt * 7); else this.kick = 0;
    if (mesh.turret && !this.lost) { mesh.turret.rotation.y = this.aimYaw; mesh.gun.rotation.z = this.aimPitch; const gx = I.gun[0] - I.turret[0], k = (this.kick || 0) * 0.34; mesh.gun.position.x = gx - Math.cos(this.aimPitch) * k; mesh.gun.position.y = I.gun[1] - I.turret[1] - Math.sin(this.aimPitch) * k; if (mesh.rws) { mesh.rws.rotation.y = lerp(mesh.rws.rotation.y, clamp(Math.atan2(Math.sin(this.goalY - this.aimYaw), Math.cos(this.goalY - this.aimYaw)), -3, 3), Math.min(1, dt * 6)); mesh.rws.rotation.z = lerp(mesh.rws.rotation.z, this.goalP, Math.min(1, dt * 6)); } }
    const awake = !this.rb.isSleeping(); if (awake || !this.set) {
      this.set = true; for (const q of this.legs) if (q.i >= 0) m.sag[q.s][q.i] = lerp(m.sag[q.s][q.i], clamp(q.y ?? 0, -SINK, 0.30), 1 - Math.exp(-dt * 22)); for (const s of [0, 1]) m.roll[s] += this.tv[s] * dt; if (this.near < 130) m.gear();
      for (const [c, s] of this.cars) { s.t += dt; if ((s.next -= dt) <= 0 && s.t < 0.3) { s.next = 0.09; this.press_(c, s); if (R1() < 0.3) this.g.env.cars.hooks.clang([c.rb.translation().x, 0.6, c.rb.translation().z], 5000); } if (s.t > 1.5) { this.cars.delete(c); if (c.rb) { c.rb.setLinearDamping(0); c.rb.setAngularDamping(0.5); } } }
      this.marks(dt);
    }
    return awake;
  }
  /** Следы на земле, примятая трава, пыль из-под гусениц. */
  marks(dt) {
    const { g, I } = this, v = Math.max(Math.abs(this.tv[0]), Math.abs(this.tv[1])); if (v < 0.3 || this.grip < 0.3) return; this.trail += v * dt; if (this.trail < 0.55) return; this.trail = 0;
    for (const z of [I.track.z, -I.track.z]) { const p = this.at([I.sprocket[0] + 0.6, 0.1, z], this.tmp), [a, c] = g.env.surface(p.x, p.z), hard = a > 90 || c > 90; if (p.y < 1.2) { g.env.mark(p.x, p.z, 0.55, 1, hard ? 0.10 : 0.34); if (!hard) { const f = this.at([I.idler[0] - 0.4, 0.1, z], this.tmp2); for (const q of [-0.18, 0.18]) for (const c of [p, f]) g.env.snow.press(c.x + this.fwd.z * q, c.z - this.fwd.x * q, 0.36, 0.03, 0.05); g.env.mow(f.x, f.z, 0.3); g.env.mow(p.x, p.z, 0.3); } }
      if (v > 2.5 && R1() < 0.8 * g.fx.mult) { const k = clamp(v / 14, 0.15, 1), snow = MOOD.season === 2; g.fx.add(p.x + rr(-0.3, 0.3), p.y + 0.15, p.z + rr(-0.3, 0.3), -this.fwd.x * v * 0.18 + rr(-0.6, 0.6), rr(0.5, 1.6), -this.fwd.z * v * 0.18 + rr(-0.6, 0.6), { life: rr(0.9, 2), s0: 0.3, s1: rr(1, 2.3) * (0.6 + k), c: snow ? [0.8, 0.82, 0.85] : hard ? [0.44, 0.42, 0.39] : [0.34, 0.28, 0.21], a: 0.26 * k, drag: 1.6, lift: 0.12, swirl: 0.5 }); } }
  }
  /** Место на машине с учётом башни и пушки. */
  tip(p, o = new V()) { const { mesh } = this.m, { I } = this; mesh.gun.updateWorldMatrix(true, false); return mesh.gun.localToWorld(o.set(p[0] - I.gun[0], p[1] - I.gun[1], p[2] - I.gun[2])); }
  bore(o = new V()) { const { mesh } = this.m; mesh.gun.updateWorldMatrix(true, false); return o.set(1, 0, 0).transformDirection(mesh.gun.matrixWorld); }
}

/** Пересчитать нормали мятого кузова: у него каждый треугольник сам по себе. */
function facets(g) { const p = g.attributes.position, n = g.attributes.normal, a = new V(), b = new V(), c = new V(); for (let i = 0; i < p.count; i += 3) { a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1).sub(a); c.fromBufferAttribute(p, i + 2).sub(a); b.cross(c); if (b.lengthSq() < 1e-12) continue; b.normalize(); for (let k = 0; k < 3; k++) n.setXYZ(i + k, lerp(n.getX(i + k), b.x, 0.5), lerp(n.getY(i + k), b.y, 0.5), lerp(n.getZ(i + k), b.z, 0.5)); } n.needsUpdate = true; }

// ---------------------------------------------------------------- вертолёт
const TOP = 115; // выше не поднимается, м
export class Heli extends Unit {
  constructor(...a) {
    super(...a); const { I } = this; for (const b of I.box) this.box(b); const main = I.gear?.main || [1.52, 0.335, 1.02], nose = I.gear?.nose || [-8.45, 0.2, 0]; this.box([main[0], 0.5, 0, 0.35, 0.5, main[2] + 0.1], 0.9); this.box([nose[0], 0.45, 0, 0.3, 0.45, 0.25], 0.9);
    this.rev = 0; this.ang = 0; this.ctl = [0, 0, 0]; this.pitch = this.bank = 0; this.hot = 0; this.gy = this.gp = 0; this.acc = new V(); this.head = this.yaw; this.discs = I.rotors.map((r) => this.disc(r)); this.clip = 0;
  }
  /** Размытый круг винта. */
  disc({ part, r }) {
    const m = new THREE.Mesh(new THREE.CircleGeometry(r, 64).rotateX(-Math.PI / 2), BLUR()); m.position.copy(this.m.mesh[part].position); m.visible = false; m.renderOrder = 4; this.m.body.add(m); return m;
  }
  get aloft() { return this.rev > 0.55 && !this.dead && this.harm.ok('rotor'); }
  high() { const r = this.cast(this.tmp.copy(this.pos).addScaledVector(UP, 0.4), this.tmp2.set(0, -1, 0), 130); return r ? r.timeOfImpact - 0.4 : 130; }

  step(h) {
    const { I, rb, harm: H } = this; this.read(); if (this.sent) { const g = rb.gravityScale() * 9.81 * h, x = this.vel.x - this.sent.x, y = this.vel.y - this.sent.y + g, z = this.vel.z - this.sent.z, dv = Math.hypot(x, y, z); if (dv > 1.7) this.crash(dv, this.v0 ??= new V(), x, y, z); this.sent = null; } this.cool = (this.cool || 0) - h; this.scout(h); this.ram(h);
    if (this.dead) { this.drag(h); if (!this.down) this.fall(h); else this.keep(); return; }
    const land = !this.crew && this.rev > 0; if (!this.crew && this.rev <= 0) return; rb.wakeUp(); this.alt = this.high();
    const g0 = this.g; if (!H.ok('rotor')) { this.rev = Math.max(0, this.rev - h * 0.7); rb.setGravityScale(1, true); this.alt = this.high(); this.drag(h); this.keep(); return; } // лопастей нет: машина просто тяжёлая и падает
    const two = H.ok('engL') + H.ok('engR'), v = this.vel, hv = Math.hypot(v.x, v.z), slow = hv + Math.abs(v.y); this.sat = this.crew || this.alt > 4 ? 0 : slow < 0.35 ? (this.sat || 0) + h : this.sat > 1.2 && slow < 3 ? this.sat : 0; const set = this.sat > 1.2, live = (this.crew || this.alt > 0.35 && !set) && two > 0; let [f, s, up] = this.ctl; // set — без лётчика уже стоит, пусть и на чьей-то машине: моторы глушим
    // без моторов винт крутит встречный поток: пока снижаешься, обороты держатся, а взял шаг — тормозишь ими же у самой земли
    this.rev = clamp(this.rev + (live ? h / 2.4 : two ? -h / 5 : h * (clamp(-v.y / 9, 0, 1) * (0.05 + hv * 0.002) - 0.05 - Math.max(0, up) * 0.16)), 0, 1);
    if (!this.aloft) { rb.setGravityScale(1, true); this.pull = 0; return; }
    const B = this.boost ? 1.55 : 1, land0 = land && this.alt > 6; if (land) { f = s = 0; up = land0 ? -0.75 : -0.24; }
    if ((this.alt < 0.3 || set) && up <= 0 && Math.abs(f) + Math.abs(s) < 0.1) { rb.setGravityScale(1, true); this.pull = lerp(this.pull || 0, 0.42, h * 3); const w = rb.angvel(); rb.setAngvel({ x: w.x * 0.9, y: w.y * 0.9, z: w.z * 0.9 }, true); return; }
    // куда просят лететь → каким должно быть ускорение → как для этого наклониться
    const cs = Math.cos(this.yaw), sn = -Math.sin(this.yaw), low = clamp(this.alt / 4, 0.3, 1), F = f * (f > 0 ? 31 : 13) * B * low, S = s * 14 * B * low, [hx, hz] = this.war.edge, px = this.pos.x, pz = this.pos.z; let gx = cs * F - sn * S, gz = sn * F + cs * S, gy = up * (up > 0 ? 9 : this.boost ? 12 : 6.6) * (up < 0 ? clamp(this.alt / 5, 0.2, 1) : 1); if (this.pos.y > TOP && gy > 0) gy = 0; if (Math.abs(px) > hx) gx = -Math.sign(px) * 12; if (Math.abs(pz) > hz) gz = -Math.sign(pz) * 12;
    const soft = 0.35 + 0.65 * H.hp('ctrl'), sway = H.hp('ctrl') < 0.5 || (this.id === 'ka52' && H.tailOff) ? 1 : 0; if (sway) { gx += Math.sin(this.t * 1.3) * 3.2; gz += Math.cos(this.t * 1.7) * 3.2; }
    const stop = Math.abs(f) + Math.abs(s) < 0.06 ? 1 : 0, wantA = stop ? 6 : 5.6 * Math.min(B, 1.25); let ax = (gx - v.x) * 0.95, az = (gz - v.z) * 0.95; { const l = Math.hypot(ax, az), m = wantA * soft; if (l > m) { ax *= m / l; az *= m / l; } }
    // тяга: у земли помогает подушка, на ходу — набегающий поток, в своей струе винт проваливается
    const cushion = 0.16 * clamp(1 - this.alt / 9, 0, 1), ride = 0.20 * clamp((hv - 6) / 14, 0, 1) - 0.10 * clamp((hv - 42) / 20, 0, 1), sink = -v.y > 7.4 && hv < 8 && this.alt > 5 && two; this.ring = lerp(this.ring || 0, sink ? 1 : 0, h * (sink ? 1.1 : 2.2)); if (this.ring > 0.3 && this === this.war.me && !this.warned) { this.warned = true; g0.hud.hint('Вихревое кольцо: лети вперёд или сбавь снижение', 3); } if (this.ring < 0.05) this.warned = false;
    const most = 9.81 * this.rev ** 2 * ((two === 2 ? 1.36 : two ? 0.90 : 0.62 + clamp(-v.y / 10, 0, 0.5)) + cushion + ride) * (0.55 + 0.45 * H.hp('rotor')) * (1 - 0.42 * this.ring), uy = Math.max(0.35, this.up.y), ayw = clamp((gy - v.y) * 1.7, -5.5, 5.5), T = clamp((9.81 + ayw) / uy, 1.2, most); this.pull = lerp(this.pull || 0, T / 9.81, h * 6);
    rb.setGravityScale(0, true); const fv = v.x * cs + v.z * sn, sv = -v.x * sn + v.z * cs, df = -fv * (0.018 + Math.abs(fv) * 0.0014), ds = -sv * (0.06 + Math.abs(sv) * 0.006), R = this.ring * 5; // лоб обтекаемый, бортом машина парусит
    rb.setLinvel({ x: v.x + (this.up.x * T + df * cs - ds * sn + rr(-R, R)) * h, y: v.y + (this.up.y * T - 9.81 - v.y * 0.02 + rr(-R, R)) * h, z: v.z + (this.up.z * T + df * sn + ds * cs + rr(-R, R)) * h }, true); this.acc.set(this.up.x * T, this.up.y * T - 9.81, this.up.z * T);
    // наклон: нос и борт тянет к нужному углу моментом, масса не даёт дёрнуться
    const turn = Math.atan2(Math.sin(this.head - this.yaw), Math.cos(this.head - this.yaw)), spun = this.id === 'ah64' && !H.ok('tail'), wy = spun ? (this.whirl = lerp(this.whirl || 0, 3.4, h * 0.9)) : land ? 0 : clamp(turn * 2.4, -I.turn, I.turn) * soft, lead = wy * fv * 0.5, hold = 0.018 * clamp(fv / 30, -1, 1);
    const fa = ax * cs + az * sn - df, sa = -ax * sn + az * cs - ds - lead, P = clamp(-Math.atan2(fa, 9.81 + ayw * 0.5) - hold, -0.5, 0.42), K = clamp(Math.atan2(sa, 9.81 + ayw * 0.5), -0.62, 0.62);
    const gust_ = 0.006 + 0.010 * clamp(hv / 30, 0, 1) + 0.05 * this.ring, E = this.eu ??= new THREE.Euler(0, 0, 0, 'YZX'), G = this.gq ??= new THREE.Quaternion(); E.set(K + Math.sin(this.t * 0.83) * gust_ + Math.sin(this.t * 2.1) * gust_ * 0.5, this.yaw, P + Math.sin(this.t * 0.71 + 1) * gust_); G.setFromEuler(E).multiply(this.inv); if (G.w < 0) G.set(-G.x, -G.y, -G.z, -G.w);
    const w = rb.angvel(), kp = 13 * soft, kd = 5.6, am = 3.6, q = (e, r) => clamp(2 * e * kp - r * kd, -am, am); this.pitch = P; this.bank = K;
    rb.setAngvel({ x: w.x + q(G.x, w.x) * h, y: spun ? wy : w.y + clamp((wy - w.y) * 4.5 + (this.id === 'ah64' ? (this.pull - (this.pull0 ??= 1)) * 6 : 0), -3, 3) * h, z: w.z + q(G.z, w.z) * h }, true); this.pull0 = lerp(this.pull0 ?? 1, this.pull, h * 3); if (spun) this.head = this.yaw;
    if (this.ring > 0.2 && this === this.war.me) g0.player.shake(0.12 * this.ring, 0.3); this.sweep(h); this.keep();
  }
  /** Винт задевает дом или дерево. */
  sweep(h) {
    const { I, g, harm } = this; if ((this.clip -= h) > 0) return; const r = I.rotors[0], c = this.at(this.K.parts[r.part].at, this.tmp).clone(), d = this.tmp2;
    for (let i = 0; i < 3; i++) {
      const a = this.ang * 1.7 + i * 2.094 + R1(); d.set(Math.cos(a), 0, Math.sin(a)).applyQuaternion(this.q); const q = this.cast(c, d, r.r); if (!q) continue; const H = q.collider.handle, P = [c.x + d.x * q.timeOfImpact, c.y + d.y * q.timeOfImpact, c.z + d.z * q.timeOfImpact], tree = g.env.copse.byHandle.get(H), D = g.D; if (this.war.byHandle.get(H)) continue;
      if (tree) { g.env.copse.shot(H, 60, P, d); g.env.copse.struck(H, 2000, P); this.war.hurt(this, 0.004, true); this.clip = 0.14; g.player.shake(0.08, 0.3); return; }
      const cell = D.byCollider.get(H); if (cell?.cluster && cell.cluster.vol < 0.02) continue; if (cell?.el) D.explode(P, [d.x, 0, d.z], { R: 0.62, jet: 0.05, glass: 2, decor: 0.3, push: 0.3, bias: 0.8, props: 0.6 }); g.fx.sparks(...P, 40, { dir: [-d.x, 0.3, -d.z], speed: 14, size: 0.018, life: 0.8 }); g.audio.clang(P, 1); g.player.shake(0.3, 0.6); this.war.hurt(this, 0.008, true); this.clip = 0.17; { const a = this.local({ x: P[0], y: P[1], z: P[2] }, new V()), e = a.sub(new V(...this.K.parts[r.part].at)), b = I.rotors.length > 1 && R1() < 0.5 ? I.rotors[1].part : r.part; if (harm.hp('rotor') < 0.45 && R1() < 0.3) harm.trim(b, Math.max(1.6, q.timeOfImpact * rr(0.8, 0.98)), Math.atan2(e.z, e.x) - this.m.mesh[b].rotation.y * -1); harm.damage('rotor', rr(0.012, 0.03)); } // лопасти крошат стену и сами стачиваются: хватает секунд на шесть
      const v = this.rb.linvel(), k = Math.hypot(v.x, v.z) > 6 ? 0.985 : 0.95; this.rb.setLinvel({ x: v.x * k, y: v.y, z: v.z * k }, true); this.keep(); return; // винт цепляет, но машину не отбрасывает: можно протолкнуться в стену
    }
  }
  /** Подбит: кружит, дымит и падает. */
  fall(h) {
    const { rb, harm: H } = this; rb.setGravityScale(this.rev > 0.1 && H.ok('rotor') ? 0.55 : 1, true); this.rev = Math.max(0, this.rev - h * 0.12); const w = H.ok('tail') ? 1.6 : 4.2; if (this.rev > 0.05) rb.setAngvel({ x: Math.sin(this.t * 1.9) * 0.6, y: w * Math.min(1, this.rev + 0.3), z: Math.cos(this.t * 1.3) * 0.5 - 0.2 }, true);
    this.alt = this.high(); this.keep(); if (this.vel.length() < 0.5 && this.t > this.deadAt + 1.5 || this.t > this.deadAt + 25) this.fell();
  }
  /** Лёг: дальше горит, а бак рвётся сразу или через несколько секунд. */
  fell(now = false) { if (this.down) return; this.down = true; this.rb.setGravityScale(1, true); this.rev = Math.min(this.rev, 0.2); if (this.soft && !now) { this.war.husk(this); return; } this.war.wreck(this, now ? 0 : rr(2.5, 6)); }
  /** Запомнить скорость, с которой уходим в шаг физики: по разнице видно удар. */
  keep() { const v = this.rb.linvel(); (this.sent = this.v1 ??= new V()).set(v.x, v.y, v.z); }

  /** Удар корпусом: скорость dv пропала за один шаг. Ломаются оба — и дом, и машина. */
  crash(dv, tmp, jx, jy, jz) {
    if (this.cool > 0) return; const { g, harm: H, rb } = this, { world, D } = g, was = this.sent.clone(); let best = null, hit = null;
    for (const q of this.cols) world.contactPairsWith(q, (o) => { if (o.parent() === rb) return; world.contactPair(q, o, (m) => { for (let i = 0; i < m.numSolverContacts(); i++) { const p = m.solverContactPoint(i), j = Math.abs(m.contactImpulse(i) || 0) + 1e-6; if (p && (!best || j > best.j)) { best = { j, p: new V(p.x, p.y, p.z), q }; hit = o; } } }); });
    const n = new V(jx, jy, jz).normalize(), floor = n.y > 0.6, p = best?.p || this.pos.clone().addScaledVector(n, -1.5).setY(this.pos.y + 1.2); // n — куда толкнуло машину
    if (n.y > 0.75 && this.up.y > 0.8 && dv < 4.6 && !this.dead) { if (dv > 2.6) { g.audio.clang([p.x, p.y, p.z], 0.5); g.player.shake(0.15, 0.4); } return; } // обычная посадка: стойки спружинили
    if (dv < 3.6 && !this.dead) { if (best) { const P = [best.p.x, best.p.y, best.p.z]; g.fx.sparks(...P, 12, { dir: [n.x, n.y + 0.2, n.z], speed: 5, temp: 1, life: 0.5 }); g.audio.clang(P, 0.35); g.player.shake(0.08, 0.3); this.cool = 0.2; } return; } // задел краем: искры и царапина
    this.cool = 0.1; const H0 = hit?.handle, cell = hit && D.byCollider.get(H0), P = [p.x, p.y, p.z], dir = [-n.x, -n.y, -n.z], a = this.local(p, new V()), ld = n.clone().negate().applyQuaternion(this.inv), e = clamp(dv / 16, 0.1, 2.2);
    // дом
    const smash = (P, el) => { D.explode(P, dir, { R: clamp(0.7 + dv * 0.09, 0.7, 2.9), jet: 0.3, glass: 1.5 + e * 3, decor: 0.6, push: 0.4 + e * 0.6, bias: 2, props: 1 + e * 1.5 }); if (dv > 9) D.after(0.05, () => D.explode([P[0] + dir[0] * 1.3, P[1] + dir[1] * 1.3, P[2] + dir[2] * 1.3], dir, { R: clamp(dv * 0.09, 0.8, 2.4), jet: 0.3, glass: 3, decor: 1, push: 0.9, bias: 2, props: 2 })); void el; };
    if (hit && !cell && dv > 3 && g.city.poke(H0, 1000)) for (const t of [0.1, 0.35, 0.8]) D.after(t, () => { if (smash.done) return; const r = this.cast(new V(P[0] - dir[0] * 1.2, P[1] - dir[1] * 1.2, P[2] - dir[2] * 1.2), new V(...dir), 4), c = r && D.byCollider.get(r.collider.handle); if (c?.el) { smash.done = true; smash([P[0] + dir[0] * (r.timeOfImpact - 1.2), P[1] + dir[1] * (r.timeOfImpact - 1.2), P[2] + dir[2] * (r.timeOfImpact - 1.2)]); } }); const tree = hit && g.env.copse.byHandle.get(H0); if (tree && !tree.rb) g.env.copse.snap(tree, clamp(p.y, 0.5, 9), { x: dir[0], z: dir[2] }, 1 + e); const it = hit && g.env.street.byHandle.get(H0); if (it) g.env.street.smash(it, [p.x + n.x, p.y, p.z + n.z], e);
    if (cell?.isProp) D.removeProp(cell, true, { from: [p.x + n.x, p.y, p.z + n.z], power: 1 }); else if (cell?.el) { smash(P, cell.el); for (let i = 0; i < 4 + e * 6; i++) g.fx.dust(P[0] + rr(-1, 1), P[1] + rr(-1, 1), P[2] + rr(-1, 1), n.x * rr(0, 5), rr(0, 2), n.z * rr(0, 5), 1.6, [0.52, 0.49, 0.45], true); const du = this.m.state.dust; du.value = Math.min(1, du.value + 0.18 * e); const keep = floor ? 0.3 : clamp(0.94 - cell.el.t * 0.25, 0.7, 0.9); if (dv > 5) rb.setLinvel({ x: was.x * keep, y: was.y * keep, z: was.z * keep }, true); this.keep(); } else if (hit && dv > 5 && !floor && g.city.hulls?.has(H0)) this.thrust = { v: was.multiplyScalar(0.8), t: 1 };
    g.audio.clang(P, 1); g.audio.impact(P, 30000 * e, cell?.el ? (cell.el.reinf ? 'concrete' : 'brick') : 'metal'); g.fx.sparks(...P, Math.round(20 + 40 * e), { dir: [n.x, n.y + 0.3, n.z], speed: 6 + 6 * e, temp: 1.1, life: 0.8 }); g.player.shake(clamp(0.2 + e * 0.5, 0, 0.9), 0.8); g.touch?.buzz(60);
    // машина
    const S = H.skin('hull', a.clone().addScaledVector(ld, -2.5), ld.clone(), 5) || { p: a, n: ld.clone().negate() }, r = clamp(0.7 + dv * 0.075, 0.8, 2.6); H.mark('hull', S.p, S.n, r * 0.55, 0); H.smash(S.p, ld, dv, floor); const gl = this.m.mesh.glass; if (gl?.visible && a.x > 0.8 && dv > 5) { gl.visible = false; g.rubble.burst({ pos: P, vel: [n.x * 3, 2, n.z * 3], spread: 0.8, count: 60, kind: 'glass', size: 0.05, fan: 4 }); }
    const ease = floor ? 0.8 : 0.3; for (const [k, q] of Object.entries(H.mods)) { const t = q.p.distanceTo(a); if (t < r + q.r && k !== 'rotor') H.damage(k, ease * e * rr(0.3, 0.9) * (1 - 0.5 * t / (r + q.r))); } if (dv > 11 && Math.abs(a.z) > 1.3 && a.x > -2.6 && a.x < 1.3) H.snapWing(a.z); if (a.x < -4.2 && dv > 9 || floor && dv > 14 && R1() < 0.6) H.snapTail(); if (dv > 9 && (a.y > 2.6 || this.up.y < 0.4)) H.damage('rotor', 1);
    if (this.dead) { if (dv > 6 || this.alt < 1.5) this.fell(dv > 15 && floor); } else if (floor && dv > 15) { this.war.hurt(this, e ** 1.5 * 0.6); if (this.dead) this.fell(true); } else this.war.hurt(this, floor ? e ** 1.5 * 0.4 : clamp((dv - 5) / 90, 0, 0.12), true); void tmp; // о землю с высоты — взрыв, о стену — вмятины
  }
  /** Пока корпус рвёт стену, её остатки его не держат: дыра подгоняется под машину, и только потом стены снова твёрдые. */
  pass(h) {
    if ((this.thru -= h) > 0) return; const { g, rb, D = g.D } = this, v = rb.linvel(); this.thru = 0.06; let cut = 2, busy = false; const o = this.tmp, S = this.gap ??= new this.R.Cuboid(1, 1, 1);
    for (const b of this.I.box) { const L = []; S.halfExtents = { x: b[3] - 0.12, y: b[4] - 0.12, z: b[5] - 0.12 }; this.at([b[0], b[1], b[2]], o); g.world.intersectionsWithShape(o, this.q, S, (c) => { const k = D.byCollider.get(c.handle); if (k && !k.isProp) L.push([k, c]); return L.length < 40; }, undefined, undefined, undefined, rb);
      for (const [k, c] of L) { if (k.cluster) { if (k.cluster.vol > 0.03) Tank.prototype.crush.call(this, k.cluster, o, 9); continue; } if (!k.el) continue; busy = true; if (cut <= 0) continue; const q = c.projectPoint(o, true)?.point; if (!q) continue; cut--; D.explode([q.x, q.y, q.z], [this.fwd.x, this.fwd.y, this.fwd.z], { R: 0.95, jet: 0.1, glass: 1, decor: 0.5, push: 0.25, bias: 1.5, props: 1 }); } }
    this.tries = busy ? (this.tries || 0) + 1 : 0; rb.setLinvel({ x: v.x * 0.97, y: v.y * 0.97, z: v.z * 0.97 }, true); this.keep(); if (busy && this.tries < 40) return; this.thru = this.tries = 0; this.solid(true);
  }
  /** Подбитую машину рвёт потоком, а по земле и перекрытиям она скребёт с искрами и теряет обшивку. */
  drag(h) {
    if ((this.peel = (this.peel || 0) - h) > 0) return; this.peel = 0.13; const { g, harm: H } = this, s = this.vel.length(); if (s < 3) return; if (this.alt > 2.5) { if (s > 9 && R1() < 0.3) H.rip(new V(rr(-4, 3.5), rr(1.2, 2.9), rr(-1, 1)), 1, 0.45, this.vel.clone().multiplyScalar(-0.3)); return; }
    let P = null; for (const q of this.cols) { g.world.contactPairsWith(q, (o) => { if (P || o.parent() === this.rb) return; g.world.contactPair(q, o, (m) => { if (m.numSolverContacts()) { const p = m.solverContactPoint(0); if (p) P = [p.x, p.y, p.z]; } }); }); if (P) break; } if (!P) return;
    g.fx.sparks(...P, Math.round(10 + s * 3), { dir: [this.vel.x / s, 0.5, this.vel.z / s], speed: 4 + s * 0.6, temp: 1.15, life: 0.7 }); g.audio.clang(P, clamp(s / 14, 0.2, 0.8)); g.fx.dust(P[0], P[1] + 0.2, P[2], this.vel.x * 0.3, 0.8, this.vel.z * 0.3, 1); H.litter(P, this.vel, Math.round(s * 0.8)); if (R1() < 0.35) H.rip(this.local({ x: P[0], y: P[1], z: P[2] }, new V()), 1, 0.5, this.vel.clone().multiplyScalar(-0.2)); g.player.shake(clamp(s * 0.012, 0, 0.3), 0.25);
  }
  solid(on) { if (this.open === !on) return; this.open = !on; for (const c of this.cols) c.setCollisionGroups(on ? 0x0800ffff : 0x0800fffe); }

  /** Влетает в дом: корпус проламывает перед собой стены и перекрытия и на каждой теряет ход, пока не застрянет внутри. */
  ram(h) {
    const { g, rb, D = g.D } = this; if (this.thru > 0) this.pass(h); if (this.thrust) { const T = this.thrust; if ((T.t -= h) < 0) this.thrust = null; else if (this.vel.length() < T.v.length() * 0.5) { const o = this.at([2, 1.6, 0], this.tmp).clone(), q = this.cast(o, this.tmp2.copy(T.v).normalize(), 6); if (!q || !g.city.hulls.has(q.collider.handle)) { rb.setLinvel(T.v, true); this.vel.copy(T.v); this.keep(); this.thrust = null; } } } // дом проснулся: продолжаем с той же скоростью
    if ((this.ramT = (this.ramT || 0) - h) > 0) return; const v = this.vel, d = this.rd ??= new V(), l = this.rl ??= new V(), [cf, cs, cu] = this.ctl, push = this.aloft && this.crew && Math.hypot(cf, cs, cu) > 0.35, slow = v.length() < 4.2; let s = v.length(); if (slow) { if (!push) { this.press = 0; return; } const a = Math.cos(this.yaw), b = -Math.sin(this.yaw); d.set(a * cf - b * cs, cu * 0.6, b * cf + a * cs).normalize(); s = 4.2; } else d.copy(v).divideScalar(s); if (d.y < -0.6 && s < 10) return; // упёрся и давит: стена поддаётся не сразу
     l.copy(d).applyQuaternion(this.inv);
    const len = 0.7 + s * 0.055, out = Math.max(0, l.x) * 4.5 + Math.max(0, -l.x) * 8.6 + Math.abs(l.z) * 1.7 + Math.max(0, l.y) * 1.6 + Math.max(0, -l.y) * 1.5, O = this.at([0, 1.6, 0], this.ro ??= new V()).addScaledVector(d, out + len / 2 - 0.4), S = this.beak ??= new this.R.Cuboid(1, 1.35, 1.3), Q = this.rq ??= new THREE.Quaternion(); S.halfExtents = { x: len / 2, y: 1.35, z: 1.3 + Math.abs(l.z) * 2.4 }; Q.setFromUnitVectors(this.ex ??= new V(1, 0, 0), d);
    const near = []; g.world.intersectionsWithShape(O, Q, S, (c) => { near.push(c); return near.length < 60; }, undefined, undefined, undefined, rb); let wall = null, chew = 4; const from = [O.x - d.x * 2, O.y - 0.4, O.z - d.z * 2];
    for (const c0 of near) {
      if (c0 === g.player.collider) continue; const H = c0.handle, c = D.byCollider.get(H); if (c?.isProp) { D.removeProp(c, true, { from, power: 1 }); continue; }
      if (c?.cluster) { const k = c.cluster, m = k.body.mass(); if (chew-- > 0 && m > 260) Tank.prototype.crush.call(this, k, O, 9); else if (!k.chip) k.body.applyImpulse({ x: d.x * m * s * 0.5, y: m * 0.8, z: d.z * m * s * 0.5 }, true); continue; }
      if (c?.el) { const t = c0.projectPoint(O, true)?.point; if (!t) continue; const m = Math.hypot(t.x - O.x, t.y - O.y, t.z - O.z); if (!wall || m < wall.m) wall = { P: [t.x, t.y, t.z], el: c.el, m }; continue; }
      const it = g.env.street.byHandle.get(H); if (it) { if (it.kind === 'pole') g.env.street.topple(it, { x: from[0], y: 0, z: from[2] }, 0.7); else g.env.street.smash(it, from, 0.4 + s * 0.04); continue; }
      const tree = g.env.copse.byHandle.get(H); if (tree && !tree.rb) { g.env.copse.snap(tree, clamp(O.y - this.g.env.height(O.x, O.z), 0.5, 9), { x: d.x, z: d.z }, 1 + s * 0.06); const w = rb.linvel(); rb.setLinvel({ x: w.x * 0.86, y: w.y, z: w.z * 0.86 }, true); this.keep(); g.player.shake(0.15, 0.4); continue; } g.city.poke(H, 1000);
    }
    this.ramT = 0.045; if (!wall) { this.press = Math.max(0, (this.press || 0) - 0.03); return; } if (slow && (this.press = (this.press || 0) + 0.045) < 0.3) return; this.press = 0; const { P, el } = wall, hard = el.reinf ? 1.3 : 1, R = clamp(1.15 + s * 0.035, 1.3, 2.1) / hard ** 0.5, o = { R, jet: 0.3, glass: 2.5, decor: 0.7, push: 0.4 + s * 0.02, bias: 1.8, props: 1.6 }; this.ramT = 0.07;
    D.explode(P, [d.x, d.y, d.z], o); D.explode([P[0], P[1] + (this.flip = !this.flip) * 2 - 1, P[2]], [d.x, d.y, d.z], { ...o, R: R * 0.85 });
    const keep = clamp(0.9 - el.t * 0.22 * hard - 0.3 / s, 0.6, 0.9) * (d.y < -0.5 ? 0.6 : 1), e = s / 16; this.thru = Math.max(this.thru || 0, 0.25); this.solid(false); if (!slow) rb.setLinvel({ x: v.x * keep, y: v.y * keep, z: v.z * keep }, true); if (!slow) v.multiplyScalar(keep); this.keep(); this.war.hurt(this, 0.004 + 0.012 * e, true); // дом держит сильнее, чем толще стена
    g.audio.impact(P, 60000, el.reinf ? 'concrete' : 'brick'); if (R1() < 0.5) g.audio.clang(P, 0.9); g.player.shake(clamp(0.25 + e * 0.3, 0, 0.8), 0.7); g.touch?.buzz(50); for (let i = 0; i < 5; i++) g.fx.dust(P[0] + rr(-1, 1), P[1] + rr(-1, 1.4), P[2] + rr(-1, 1), -d.x * rr(0, 4), rr(0, 2), -d.z * rr(0, 4), 1.6, [0.52, 0.49, 0.45], true); g.fx.sparks(...P, 24, { dir: [-d.x, 0.3, -d.z], speed: 9, temp: 1.1, life: 0.7 });
    const H = this.harm, du = this.m.state.dust; du.value = Math.min(1, du.value + 0.09); const a = this.local({ x: P[0], y: P[1], z: P[2] }, new V()), T = H.skin('hull', a.clone().addScaledVector(l, -2.5), l.clone(), 5); if (T) { H.mark('hull', T.p, T.n, rr(0.25, 0.6), 0); H.smash(T.p, l, slow ? 2 : clamp(s * 0.28, 2, 9), false); }
    const gl = this.m.mesh.glass; if (gl?.visible && l.x > 0.5 && s > 13) { gl.visible = false; g.rubble.burst({ pos: P, vel: [-d.x * 3, 2, -d.z * 3], spread: 0.8, count: 60, kind: 'glass', size: 0.05, fan: 4 }); } if (s > 9 && R1() < 0.10) H.snapWing(R1() < 0.5 ? 1 : -1);
  }
  /** Пушка следит за точкой в своих пределах. */
  aim(p, dt) { const { I } = this, a = this.local(p, this.tmp), x = a.x - I.gun[0], y = a.y - I.gun[1], z = a.z - I.gun[2], [Y, lo, hi] = this.id === 'ka52' ? [0.16, -0.65, 0.05] : [1.5, -1.05, 0.19]; const gy = clamp(Math.atan2(-z, x), -Y, Y), gp = clamp(Math.atan2(y, Math.hypot(x, z)), lo, hi), k = Math.min(1, dt * 8); this.gy += (gy - this.gy) * k; this.gp += (gp - this.gp) * k; }
  tip(p, o = new V()) { const m = this.m.mesh.gun, { I } = this; m.updateWorldMatrix(true, false); return m.localToWorld(o.set(p[0] - I.gun[0], p[1] - I.gun[1], p[2] - I.gun[2])); }
  bore(o = new V()) { const m = this.m.mesh.gun; m.updateWorldMatrix(true, false); return o.set(1, 0, 0).transformDirection(m.matrixWorld); }

  /** Струя от винта: бьёт в землю, расходится кольцом, на краю заворачивается вверх. Чем ниже, тем гуще; на земле почти ничего не видно. */
  stir(dt) {
    const { g } = this, { fx, env } = g, sx = this.pos.x - this.up.x * this.alt * 0.5, sz = this.pos.z - this.up.z * this.alt * 0.5, near = 1 - this.alt / 22, k = near ** 1.5 * this.rev ** 2 * clamp(this.pull || 0.3, 0.25, 1.3), gy = this.pos.y - this.alt; if (k < 0.01) return;
    if ((this.wash = (this.wash || 0) - dt) < 0) { this.wash = 0.15; gust({ x: sx, y: gy, z: sz }, 2.3 * k); if (this.alt < 14) g.env.snow.blow(sx, sz, 7.5, 0.02 * k * (1 - this.alt / 14)); } const snow = MOOD.season === 2, near0 = this.near < 130; if (!near0) return;
    const wet = MOOD.rain || 0, put = (x, z, a, v, o) => { const y = env.height(x, z); if (Math.abs(gy - y) > 1.6) return; const [A, C] = env.surface(x, z), hard = A > 90 || C > 90, c = snow ? [0.84, 0.86, 0.90] : hard ? [0.50, 0.475, 0.43] : [0.43, 0.36, 0.27], q = rr(0.9, 1.1); fx.add(x, y + o.up, z, Math.cos(a) * v, o.vy, Math.sin(a) * v, { life: o.life, s0: o.s0, s1: o.s1, c: c.map((t) => t * q), a: o.a * (hard && !snow ? 0.62 : 1) * (1 - wet * 0.8), drag: o.drag, lift: o.lift, swirl: o.swirl }); };
    this.puff = (this.puff || 0) + dt * 60 * fx.mult * k; const wall = clamp(4 + this.alt * 0.35, 4, 10);
    while (this.puff > 0) { this.puff -= 0.42; const a = R1() * 6.283, t = R1();
      if (t < 0.5) { const r = rr(3.5, 7.5); put(sx + Math.cos(a) * r, sz + Math.sin(a) * r, a, rr(9, 17) * (0.5 + k * 0.6), { up: 0.15, vy: rr(0, 0.8), life: rr(0.7, 1.6), s0: 0.5, s1: rr(2, 3.6), a: 0.20 + 0.16 * k, drag: 1.5, lift: 0.15, swirl: 1.1 }); } // стелется по земле
      else if (t < 0.9) { const r = wall + rr(4, 9); put(sx + Math.cos(a) * r, sz + Math.sin(a) * r, a, rr(3, 8) * (0.5 + k * 0.6), { up: rr(0.3, 1.2), vy: rr(1.5, 4.2) * (0.5 + k), life: rr(2.2, 5), s0: 1.3, s1: rr(4.5, 8.5), a: 0.19 + 0.17 * k, drag: 1.15, lift: 0.5, swirl: 1.6 }); } // вал на краю
      else if (this.alt < 5) { const r = rr(0, 5); put(sx + Math.cos(a) * r, sz + Math.sin(a) * r, a, rr(2, 6), { up: rr(0.5, 2.5), vy: rr(0.5, 2), life: rr(1, 2.4), s0: 1, s1: rr(3, 6), a: 0.14 * k, drag: 1, lift: 0.3, swirl: 2 }); } } // заворачивает обратно под винт
    // сор, листва, камешки
    if (this.alt < 12 && R1() < dt * 34 * k * fx.mult) { const a = R1() * 6.283, r = rr(3, 9), x = sx + Math.cos(a) * r, z = sz + Math.sin(a) * r, y = env.height(x, z), v = rr(7, 15) * (0.5 + k * 0.5); if (Math.abs(gy - y) < 1.6) { const leaf = R1() < (MOOD.season === 0 ? 0.9 : 0.35), t = R1(), green = MOOD.season === 1; if (snow) fx.add(x, y + 0.1, z, Math.cos(a) * v, rr(2, 5), Math.sin(a) * v, { life: rr(0.5, 1.2), s0: 0.05, s1: 0.03, c: [0.9, 0.92, 0.95], a: 0.9, drag: 0.6, lift: -4 }); else if (leaf) g.rubble.emit('paper', x, y + 0.1, z, Math.cos(a) * v, rr(2, 6), Math.sin(a) * v, rr(0.03, 0.055), 1, rr(0.04, 0.07), green ? [0.04 + 0.05 * t, 0.09 + 0.08 * t, 0.015] : [0.30 + 0.35 * t, 0.12 + 0.2 * t, 0.012], L.WHITEWASH, null, 9); else fx.add(x, y + 0.05, z, Math.cos(a) * v, rr(1, 3), Math.sin(a) * v, { life: 0.8, s0: 0.03, s1: 0.03, c: [0.2, 0.17, 0.13], a: 0.9, drag: 0.5, lift: -6 }); } }
    if (this === this.war.me && this.alt < 4) g.player.shake(0.05 * k, 0.2);
  }

  update(dt) {
    const { m, I, g } = this, { mesh } = m; this.read(); this.show(); this.harm.update(dt); if (this.up.y < 0.5 && this.rev > 0.2 && this.harm.ok('rotor') && this.alt < 2.5) this.harm.damage('rotor', 2); // лёг на бок — винты в землю
    const w = this.rev ** 1.5 * 32; this.ang += w * dt; I.rotors.forEach((r, i) => { const q = mesh[r.part], d = this.discs[i]; if (q.visible) q.rotation.y = this.ang * r.dir; d.visible = q.visible && this.rev > 0.35 && (this.harm.cutoff || 0) < 2; d.material.uniforms.uA.value = clamp((this.rev - 0.35) * 1.6, 0, 1); d.material.uniforms.uT.value = this.ang; }); if (mesh.tail) mesh.tail.rotation.z = this.ang * 4.3;
    mesh.gun.rotation.y = this.gy; mesh.gun.rotation.z = this.gp; if (mesh.eye) { const a = this.look; if (a) { const q = this.tmp.copy(a).applyQuaternion(this.inv); mesh.eye.rotation.y = lerp(mesh.eye.rotation.y, clamp(Math.atan2(-q.z, q.x), -2, 2), Math.min(1, dt * 10)); mesh.eye.rotation.z = lerp(mesh.eye.rotation.z, clamp(Math.asin(clamp(q.y, -1, 1)), -1.3, 0.4), Math.min(1, dt * 10)); } }
    if (mesh.gear) { const up = this.alt > 5 && !this.dead ? 1 : 0; this.fold = lerp(this.fold || 0, up, 1 - Math.exp(-dt * 1.5)); mesh.gear.position.y = this.fold * 0.75; mesh.gear.visible = this.fold < 0.93; }
    if (this.rev > 0.5 && this.alt < 22 && !this.dead) this.stir(dt);
    return this.rev > 0 || !this.rb.isSleeping();
  }
}
let blur = null; const BLUR = () => { blur ??= { vertexShader: 'varying vec2 vU; void main(){ vU = uv*2.-1.; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: 'varying vec2 vU; uniform float uA,uT; void main(){ float r=length(vU), a=atan(vU.y,vU.x); float s=.55+.45*sin(a*3.+uT*.37)*sin(a*5.-uT*.23); float e=smoothstep(.10,.2,r)*smoothstep(1.,.97,r)*(.55+.45*r); gl_FragColor=vec4(vec3(.035,.04,.04), uA*e*s*.24); }' }; return new THREE.ShaderMaterial({ ...blur, uniforms: { uA: { value: 0 }, uT: { value: 0 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide }); };
