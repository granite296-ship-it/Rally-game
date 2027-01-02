// Машины: мнутся, теряют двери, капот и колёса, горят, и бак взрывается. Кузова — в car.js.

import { dusty } from '../render/gust.js';
import { surge } from '../blast.js';
import * as THREE from 'three';
import { clamp, lerp, rigidAt, quatRotate } from '../core/math.js';
import { CARS, RIDES, ROADS } from './plan.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Herd } from '../render/herd.js';
import { carModel, carPaint, dent, crush, warp, COMMON, MODELS } from './car.js';

const M4 = new THREE.Matrix4(), W4 = new THREE.Matrix4(), V3 = new THREE.Vector3(), Q4 = new THREE.Quaternion(), S3 = new THREE.Vector3(1, 1, 1);
const DY = 0.55; // модель стоит на земле, центр тела — на этой высоте
const ROOM = 24; // сколько машин одной модели можно добавить поверх расставленных
const R1 = Math.random, rr = (a, b) => a + (b - a) * R1();

export class Vehicles {
  constructor({ scene, world, RAPIER, tex }) {
    Object.assign(this, { scene, world, R: RAPIER, tex });
    this.list = []; this.parts = []; this.byHandle = new Map();
    this.hooks = { glass() {}, sparks() {}, tank() {}, clang() {}, smoke() {} };
    const std = (c, r, m = 0, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m, ...o });
    this.M = { cabin: std(0xffffff, 0.85, 0, { vertexColors: true }), wheel: std(0xffffff, 0.45, 0.35, { vertexColors: true }), charV: std(0x4a423c, 0.95, 0, { vertexColors: true }) };
    for (const k of ['cabin', 'wheel']) dusty(this.M[k]); // пыль после бомбы садится и на машины
    this.ghostMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }); // только ради тени
    for (const c of CARS) this.list.push({ spec: c }); RIDES.forEach(([r, dir, s, v, color], i) => this.list.push({ spec: [0, 0, 0, color, COMMON[(i * 3) % COMMON.length]], ride: { line: ROADS[r].line, off: ROADS[r].w * 0.24, dir, s0: s, v0: v } }));
    // нетронутые машины одной модели стоят пачкой; отдельной моделью машина становится, когда её задело
    this.K = {}; for (const id of MODELS) {
      const K = this.K[id] = carModel(id), mine = this.list.filter((c) => c.spec[4] === id), white = dusty(carPaint(K, 0xffffff, tex, 0.7, { gone: { value: 0 }, burn: { value: 0 }, bust: { value: 0 } })), four = mergeGeometries(K.wheels.map(([x, y, z]) => K.wheel.clone().applyMatrix4(W4.makeRotationY(z < 0 ? Math.PI : 0).setPosition(x, y, z))));
      K.herd = new Herd(scene, mine.length, [{ to: 26, parts: [[K.paint, white, null, true], [four, this.M.wheel]] }, { to: 260, parts: [[K.far, white, null, true]] }], { r: 2.8, tint: true, room: ROOM }); K.free = [];
      mine.forEach((c, i) => { c.slot = i; c.K = K; new THREE.Color(c.spec[3]).toArray(K.herd.tint, i * 3); });
    }
    this.reset();
  }

  /** Вернуть машины на места целыми. */
  reset() {
    for (const p of this.parts) this.drop(p); this.parts.length = 0;
    for (const c of [...this.list]) if (c.extra) this.remove(c); this.list = [...(this.home ??= this.list)]; for (const c of this.list) { if (c.rb) this.scrap(c); this.build(c); }
    this.wake(this.list[0]); this.sync(true); // одна машина стоит своей моделью: её материалы компилируются при загрузке, а не в бою
  }
  drop(p) { this.scene.remove(p.grp); this.byHandle.delete(p.col.handle); this.world.removeRigidBody(p.rb); p.mat?.dispose(); }
  scrap(c) {
    for (const h of c.handles) this.byHandle.delete(h); this.world.removeRigidBody(c.rb); if (!c.grp) return;
    this.scene.remove(c.grp); c.paint.dispose(); if (c.own) c.mesh.paint.geometry.dispose(); c.grp = null;
  }

  /** Что рисуется поодиночке, только когда машину разбили, — собрать эти шейдеры до игры. */
  lone() { const { M } = this, K = this.K[MODELS[0]]; return [[K.wheel, M.wheel], [K.wheel, M.charV], [K.cabin, M.cabin]]; }

  /** Поставить новую машину. null — мест больше нет. */
  spawn(id, [x, y, z], yaw, color) {
    const K = this.K[id], slot = K.free.pop() ?? K.herd.add(); if (slot < 0) return null; const c = { spec: [x, z, yaw, color, id, y], K, slot, extra: true };
    new THREE.Color(color).toArray(K.herd.tint, slot * 3); this.list.push(c); this.build(c); c.rb.wakeUp(); this.place(c); return c;
  }
  remove(c) { const i = this.list.indexOf(c); if (i < 0) return; this.scrap(c); c.K.herd.hide(c.slot); if (c.extra) c.K.free.push(c.slot); c.rb = null; this.list.splice(i, 1); }

  build(c) {
    const { R, world } = this, [x, z, a, color, , up = 0] = c.spec, { K } = c, G = K.dims, w = c.ride, k = K.mass / 1060, q = w && this.onRoad(w, (w.s = w.s0)), D = w ? R.RigidBodyDesc.kinematicPositionBased() : R.RigidBodyDesc.dynamic().setSleeping(true), yaw = w ? q[2] : a; if (w) w.v = w.v0;
    const rb = world.createRigidBody(D.setTranslation(w ? q[0] : x, 0.56 + up, w ? q[1] : z).setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }).setAngularDamping(0.5));
    const cols = [
      world.createCollider(R.ColliderDesc.roundCuboid(K.L / 2 - 0.14, (G.belt - G.sill) / 2 - 0.1, K.W / 2 - 0.12, 0.08).setTranslation(0, (G.belt + G.sill) / 2 - DY, 0).setMass(820 * k).setFriction(0.6), rb),
      world.createCollider(R.ColliderDesc.cuboid(G.cab[1], (G.top - G.belt) / 2, G.cab[2]).setTranslation(G.cab[0], (G.top + G.belt) / 2 - DY, 0).setMass(60 * k), rb)];
    c.wcol = K.wheels.map(([wx, , wz]) => world.createCollider(R.ColliderDesc.cuboid(0.26, 0.15, 0.085).setTranslation(wx, -0.40, wz).setMass(45 * k).setFriction(0.9), rb));
    c.cols2 = cols; c.squat = 1; c.handles = [...cols, ...c.wcol].map((q) => (q.setCollisionGroups(0xfffff9ff), this.byHandle.set(q.handle, c), q.handle));
    Object.assign(c, { grp: null, rb, state: { gone: { value: 0 }, burn: { value: 0 }, bust: { value: 0 } }, color, parked: true, going: !!w, glass: true, own: false, ash: false, fire: null, tank: rr(6, 17), hp: 1, flat: 0, cool: 0, set: false });
  }

  /** Своя модель: нужна, когда машину уже помяло. */
  model(c) {
    const { M } = this, { K } = c, [x, z, , color] = c.spec, grp = new THREE.Group(), paint = dusty(carPaint(K, color, this.tex, x * 0.37 + z, c.state)); c.mesh = {};
    const q = c.mesh.paint = new THREE.Mesh(K.paint, paint); q.castShadow = q.receiveShadow = true; q.position.y = -DY; grp.add(q);
    const cab = c.mesh.cabin = new THREE.Mesh(K.cabin, M.cabin); cab.position.y = -DY; cab.receiveShadow = true; cab.visible = false; grp.add(cab);
    c.wheels = K.wheels.map(([wx, wy, wz]) => { const w = new THREE.Mesh(K.wheel, M.wheel); w.position.set(wx, wy - DY, wz); if (wz < 0) w.rotation.y = Math.PI; w.castShadow = w.receiveShadow = true; grp.add(w); return w; });
    this.scene.add(grp); Object.assign(c, { grp, paint }); this.place(c);
  }
  place(c) { const t = c.rb.translation(), q = c.rb.rotation(); if (c.grp) { c.grp.position.set(t.x, t.y, t.z); c.grp.quaternion.set(q.x, q.y, q.z, q.w); } else c.K.herd.set(c.slot, M4.compose(V3.set(t.x, t.y, t.z), Q4.set(q.x, q.y, q.z, q.w), S3).multiply(W4.makeTranslation(0, -DY, 0))); }

  /** Вынуть из пачки: дальше машина живёт сама. */
  wake(c) { this.halt(c); if (!c.parked) return; c.parked = false; c.K.herd.hide(c.slot); this.model(c); }

  // ---------------------------------------------------------------- движение по улицам
  onRoad(w, s) { const L = w.line, n = L.length - 1, i = Math.min(n - 1, Math.floor(s)), f = s - i, [a, b] = [L[i], L[i + 1]], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1, o = w.off * w.dir; return [a[0] + dx * f - (dz / l) * o, a[1] + dz * f + (dx / l) * o, Math.atan2(-dz * w.dir, dx * w.dir)]; }
  drive(c, dt) {
    const w = c.ride, n = w.line.length - 1; if ((w.look = (w.look || 0) - dt) <= 0) { // впереди яма, обломок или человек — тормозим
      w.look = 0.2; const t = c.rb.translation(), q = this.onRoad(w, w.s), fx = Math.cos(q[2]), fz = -Math.sin(q[2]), r = this.ray ??= new this.R.Ray({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }); let stop = false;
      for (const o of [-0.7, 0.7]) { Object.assign(r.origin, { x: t.x + fx * 2.3 - fz * o, y: 0.7, z: t.z + fz * 2.3 + fx * o }); Object.assign(r.dir, { x: fx, y: 0, z: fz }); if (this.world.castRay(r, 2.5 + w.v * 1.1, true, undefined, undefined, undefined, c.rb)) stop = true; }
      for (let k = 2; k < 11; k += 2) if (Math.abs(this.height(t.x + fx * k, t.z + fz * k)) > 0.12) stop = true;
      w.want = stop ? 0 : w.v0;
    }
    w.v += Math.max(-9 * dt, Math.min(2.2 * dt, w.want - w.v)); w.s += w.v * dt * w.dir; if (w.s < 0) w.s += n; else if (w.s > n) w.s -= n; if (w.v < 0.01) return;
    const q = this.onRoad(w, w.s); c.rb.setNextKinematicTranslation({ x: q[0], y: 0.56, z: q[1] }); c.rb.setNextKinematicRotation({ x: 0, y: Math.sin(q[2] / 2), z: 0, w: Math.cos(q[2] / 2) });
  }
  height() { return 0; }
  /** Едущую задело: дальше она катится по инерции. */
  halt(c) { if (!c.going) return; c.going = false; const q = this.onRoad(c.ride, c.ride.s), v = c.ride.v; c.rb.setBodyType(this.R.RigidBodyType.Dynamic, true); c.rb.setLinvel({ x: Math.cos(q[2]) * v, y: 0, z: -Math.sin(q[2]) * v }, true); }

  /** У мятой машины своя копия геометрии. */
  soften(c) { this.wake(c); if (c.own) return; c.own = true; c.mesh.paint.geometry = c.mesh.paint.geometry.clone(); }

  local(c, p) { const t = c.rb.translation(), q = c.rb.rotation(), o = quatRotate({ x: -q.x, y: -q.y, z: -q.z, w: q.w }, p[0] - t.x, p[1] - t.y, p[2] - t.z, [0, 0, 0]); o[1] += DY; return o; }
  at(c) { const f = rigidAt(c.rb.translation(), c.rb.rotation()); return (p, out = [0, 0, 0]) => f([p[0], p[1] - DY, p[2]], out); }

  breakGlass(c, vel = [0, 1, 0]) {
    if (!c.glass) return; this.wake(c); c.glass = false; c.state.bust.value = 1; c.mesh.cabin.visible = true;
    const at = this.at(c), { D, dims: g } = c.K, y = (g.belt + g.top) / 2, w = c.K.W / 2 - 0.16, f = D.doors[0] - 0.5, r = D.doors[1] - 0.45; for (const p of [[(D.cowl + D.roof) / 2, y, 0], [(D.back + D.deck) / 2, y, 0], [f, y, w], [f, y, -w], [r, y, w], [r, y, -w]]) this.hooks.glass(at(p), vel, 26);
  }

  dent(c, p, dir, r, depth) {
    this.soften(c); const n = Math.hypot(...dir) || 1, d = dir.map((v) => v / n);
    dent(c.mesh.paint.geometry, p, d, r, depth);
  }

  /** Оторвать панель i (двери 1–4, капот 5, багажник 6). */
  tear(c, i, from, v = 6) {
    const bit = 1 << i; if (c.state.gone.value & bit) return;
    this.wake(c); c.state.gone.value |= bit; c.mesh.cabin.visible = true;
    const P = c.K.panels[i], at = this.at(c), w = at(P.c), q = c.rb.rotation(), o = quatRotate(q, ...P.out, [0, 0, 0]), lv = c.rb.linvel();
    const mat = dusty(carPaint(c.K, c.color, this.tex, c.spec[0] * 0.37 + c.spec[1], { gone: { value: 0 }, burn: { value: c.state.burn.value }, bust: { value: 1 } }, i)); // тот же шейдер, что у кузова: новый пришлось бы собирать в бою
    const grp = new THREE.Group(), m = new THREE.Mesh(c.own ? c.mesh.paint.geometry.clone() : c.K.paint, mat); m.position.set(-P.c[0], -P.c[1], -P.c[2]); m.receiveShadow = true;
    const sh = new THREE.Mesh(new THREE.BoxGeometry(...P.s), this.ghostMat); sh.castShadow = true; grp.add(m, sh);
    const k = v * rr(0.6, 1.3), rb = this.world.createRigidBody(this.R.RigidBodyDesc.dynamic().setTranslation(w[0] + o[0] * 0.1, w[1] + o[1] * 0.1, w[2] + o[2] * 0.1).setRotation(q).setLinvel(lv.x + o[0] * k + rr(-1, 1), lv.y + o[1] * k + rr(0, 2), lv.z + o[2] * k + rr(-1, 1)).setAngvel({ x: rr(-7, 7), y: rr(-7, 7), z: rr(-7, 7) }).setAngularDamping(0.6).setLinearDamping(0.1));
    const col = this.world.createCollider(this.R.ColliderDesc.cuboid(P.s[0] / 2, P.s[1] / 2, P.s[2] / 2).setMass(17).setFriction(0.6), rb);
    this.parts.push({ grp, rb, col, mat, of: c }); this.scene.add(grp);
  }
  /** Оторванное от этой машины убрать. */
  sweep(c) { this.parts = this.parts.filter((p) => p.of !== c || (this.drop(p), false)); }

  loseWheel(c, i, v = 4) {
    const w = c.wheels[i]; if (!w.visible) return; this.wake(c); w.visible = false;
    const [x, y, z] = c.K.wheels[i], R0 = c.K.R, p = this.at(c)([x, y, z]), q = c.rb.rotation(), o = quatRotate(q, rr(-0.5, 0.5), 0.5, Math.sign(z), [0, 0, 0]), lv = c.rb.linvel(), { R, world } = this;
    this.byHandle.delete(c.wcol[i].handle); world.removeCollider(c.wcol[i], true); c.handles = c.handles.filter((h) => h !== c.wcol[i].handle);
    const grp = new THREE.Group(), m = new THREE.Mesh(c.K.wheel, c.ash ? this.M.charV : this.M.wheel); m.castShadow = m.receiveShadow = true; if (z < 0) m.rotation.y = Math.PI; grp.add(m);
    const rb = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(p[0] + o[0] * 0.15, Math.max(R0 + 0.01, p[1]), p[2] + o[2] * 0.15).setRotation(q).setLinvel(lv.x + o[0] * v, lv.y + o[1] * v, lv.z + o[2] * v).setAngvel({ x: rr(-4, 4), y: rr(-4, 4), z: rr(-14, 14) }).setAngularDamping(0.4));
    const col = world.createCollider(R.ColliderDesc.cylinder(0.1, R0).setRotation({ x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 }).setMass(20).setRestitution(0.35).setFriction(0.8), rb);
    this.parts.push({ grp, rb, col }); this.scene.add(grp);
  }

  /** Ударная волна. k — масштаб боеприпаса. Возвращает true, если машину накрыло плотно. */
  /** when(t, дело) — отложить до прихода волны. */
  blast(p, k = 1, skip = null, when = (t, f) => f()) {
    for (const c of this.list) { if (c === skip) continue; const t = c.rb.translation(), l = Math.hypot(t.x - p.x, t.y - p.y, t.z - p.z); if (l < 9 * k + 4) when(surge(Math.max(0, l - 1.5)), () => this.caught(c, p, k)); }
  }

  /** Волна дошла до машины. */
  caught(c, p, k) {
    const q = this.local(c, [p.x, p.y, p.z]), { L, W, H } = c.K, n = [clamp(q[0], -L / 2, L / 2), clamp(q[1], 0.3, H - 0.15), clamp(q[2], 0.04 - W / 2, W / 2 - 0.04)], dir = [n[0] - q[0], n[1] - q[1], n[2] - q[2]];
    const d = Math.hypot(...dir), e = d / k; if (e > 9) return;
    if (d < 0.05) { dir[0] = -n[0] * 0.2; dir[1] = -0.6; dir[2] = -n[2]; }
    this.impulse(c, p, k);
    if (e < 7 && R1() > (e / 7) ** 1.5) this.breakGlass(c, [0, 1.5, 0]);
    if (e > 3.6) return;
    const s = 1 - e / 3.6, i0 = c.hp; c.hp -= s * s * 1.5;
    this.dent(c, n, dir, 0.95 + 1.0 * s, 0.14 + 0.46 * s); if (s > 0.3) warp(c.mesh.paint.geometry, 0.02 + 0.09 * (s - 0.3), c.spec[0] + c.hp);
    if (s > 0.55) this.dent(c, [n[0] * 0.6, n[1] + 0.2, n[2] * 0.6], dir, 1.5, 0.18 * s);
    for (let i = 1; i <= 6; i++) { const P = c.K.panels[i].c, near = Math.hypot(P[0] - n[0], P[1] - n[1], P[2] - n[2]); if (R1() < s * 1.35 - near * 0.22 + (1 - c.hp) * 0.2) this.tear(c, i, p, 3 + 6 * s); }
    c.K.wheels.forEach((w, i) => { if (R1() < s * 1.2 - Math.hypot(w[0] - n[0], w[2] - n[2]) * 0.45) this.loseWheel(c, i, 3 + 4 * s); });
    this.hooks.sparks(this.at(c)(n), Math.round(20 * s));
    if (s > 0.8 && i0 <= 0.2 && !c.ash) c.tank = Math.min(c.tank, 0.3);
  }

  impulse(c, p, k) {
    const t = c.rb.translation(), dx = t.x - p.x, dy = t.y - p.y, dz = t.z - p.z, d = Math.max(0.8, Math.hypot(dx, dy, dz)), r = 9 * Math.sqrt(k); if (d > r) return;
    this.halt(c); const j = (530 + c.K.mass / 2) * 8 * Math.min(2, k) * (1 - d / r) ** 1.5;
    c.rb.applyImpulseAtPoint({ x: (dx / d) * j * 0.6, y: j * 0.6, z: (dz / d) * j * 0.6 }, { x: lerp(t.x, p.x, 0.25), y: t.y - 0.2, z: lerp(t.z, p.z, 0.25) }, true);
  }

  /** Обломок упал на машину. */
  struck(handle, J, p) {
    const c = this.byHandle.get(handle); if (!c || J < 500 || c.cool > 0) return !!c; c.cool = 0.15;
    const q = this.local(c, p), s = clamp(Math.sqrt(J / 22000), 0.12, 1), { L, W, H, dims } = c.K;
    this.hooks.clang(p, J);
    if (J > 1500) this.breakGlass(c, [0, 1, 0]);
    this.dent(c, [clamp(q[0], -L / 2, L / 2), clamp(q[1], 0.5, H), clamp(q[2], -W / 2, W / 2)], [0, -1, 0], 0.6 + 0.9 * s, 0.10 + 0.38 * s); if (s > 0.45) warp(c.mesh.paint.geometry, 0.07 * s, p[0]);
    if (q[1] > dims.belt - 0.05 && J > 5000 && c.flat < 0.75) { const k = Math.min(0.78 - c.flat, 0.5 * s); c.flat += k; crush(c.mesh.paint.geometry, k, dims.belt); }
    if (J > 9000 && R1() < 0.5) this.tear(c, 1 + Math.floor(R1() * 6), null, 2);
    c.hp -= s * 0.35;
    return true;
  }

  /** Горит: краска облезает, стёкла лопаются, потом рвёт бак. */
  scorch(c, dt, n) {
    this.wake(c);
    c.state.burn.value = Math.min(1, c.state.burn.value + dt * 0.055 * n.heat); c.tank -= dt * n.heat;
    if (n.t > 3 && R1() < 0.1) this.breakGlass(c);
    if (c.tank <= 0 && !c.ash) { const t = c.rb.translation(); this.ashes(c); this.hooks.tank(c, [t.x, t.y, t.z]); }
  }
  /** Бак взорвался. */
  rupture(c) {
    this.breakGlass(c, [0, 3, 0]); this.dent(c, [-1.5, 0.9, 0], [0.1, 1, 0], 1.1, 0.3); this.dent(c, [0, 0.9, 0.8], [0, 0, 1], 1.2, 0.22); this.dent(c, [0, 0.9, -0.8], [0, 0, -1], 1.2, 0.22);
    for (let i = 1; i <= 6; i++) if (R1() < (i > 4 ? 0.95 : 0.65)) this.tear(c, i, null, 8);
    for (let i = 0; i < 4; i++) if (R1() < 0.4) this.loseWheel(c, i, 6);
    const m = c.rb.mass(); c.rb.applyImpulse({ x: m * rr(-1, 1), y: m * 4.6, z: m * rr(-1, 1) }, true); c.rb.applyTorqueImpulse({ x: m * rr(-0.9, 0.9), y: 0, z: m * rr(-1.4, 1.4) }, true);
  }
  ashes(c) {
    this.wake(c);
    c.ash = true; c.state.burn.value = 1; c.paint.clearcoat = 0.001; // ровно 0 выбросил бы лак из шейдера
    c.mesh.cabin.material = this.M.charV; for (const w of c.wheels) w.material = this.M.charV;
  }
  burnout(c) { if (!c.ash) this.ashes(c); }

  update(dt) {
    for (const c of this.list) {
      c.cool -= dt; if (c.going) { if (dt > 0) this.drive(c, dt); continue; }
      if ((c.poise = (c.poise || 0) + dt) > 0.4) { // на носу или на багажнике машина не стоит — валится набок
        c.poise = 0; const q = c.rb.rotation(), up = 2 * (q.x * q.y + q.z * q.w), v = c.rb.linvel(), w = c.rb.angvel();
        if (Math.abs(up) > 0.55 && Math.hypot(v.x, v.y, v.z) < 0.6 && Math.hypot(w.x, w.y, w.z) < 0.5) { const a = c.tip ??= rr(0, 6.28), k = 900 + 250 * (c.tips = (c.tips || 0) + 1); c.rb.applyTorqueImpulse({ x: Math.cos(a) * k * c.K.mass / 1060, y: 0, z: Math.sin(a) * k * c.K.mass / 1060 }, true); if (c.tips % 5 === 0) c.tip += 1.9; } else if (Math.abs(up) < 0.4) { c.tips = 0; c.tip = undefined; }
      }
    }
  }

  sync(force) {
    let moved = false;
    for (const c of [...this.list, ...this.parts]) {
      if (c.rb.isSleeping() && !force && c.set) continue; c.set = true; if (!moved && !force) { const t = c.rb.translation(), e = this.eye; moved = !e || Math.abs(t.x - e.x) + Math.abs(t.z - e.z) < 75; } // дальняя машина тень вокруг игрока не меняет
      if (c.spec) this.place(c); else { const t = c.rb.translation(), q = c.rb.rotation(); c.grp.position.set(t.x, t.y, t.z); c.grp.quaternion.set(q.x, q.y, q.z, q.w); }
    }
    return moved;
  }
}
