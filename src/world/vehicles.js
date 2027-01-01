// Машины: мнутся, теряют двери, капот и колёса, горят, и бак взрывается.

import { dusty } from '../render/gust.js';
import * as THREE from 'three';
import { clamp, lerp, rigidAt, quatRotate } from '../core/math.js';
import { softSun } from '../render/BuildingView.js';
import { CARS } from './plan.js';
import { carGeometry, carPaint, dent, crush, warp, PANELS, WHEELS } from './car.js';

const ZERO = new THREE.Matrix4().makeScale(0, 0, 0), M4 = new THREE.Matrix4(), W4 = new THREE.Matrix4();
const DY = 0.55; // модель стоит на земле, центр тела — на этой высоте
const SOFT = ['paint', 'chrome', 'black', 'lamp', 'red', 'amber', 'plate'];
const R1 = Math.random, rr = (a, b) => a + (b - a) * R1();

export class Vehicles {
  constructor({ scene, world, RAPIER, tex }) {
    Object.assign(this, { scene, world, R: RAPIER, tex });
    this.list = []; this.parts = []; this.byHandle = new Map();
    this.hooks = { glass() {}, sparks() {}, tank() {}, clang() {}, smoke() {}, beep() {} };
    const std = (c, r, m = 0, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m, ...o });
    this.G = carGeometry();
    this.M = {
      chrome: std(0xb4b7b8, 0.22, 1), black: std(0x141416, 0.88), red: std(0x7d0f0c, 0.18), amber: std(0xb35a12, 0.2), amberOn: std(0xff8a1e, 0.2, 0, { emissive: 0xff7a10, emissiveIntensity: 9 }), plate: std(0xd8d8d0, 0.5),
      lamp: new THREE.MeshPhysicalMaterial({ color: 0xcfd2cf, roughness: 0.08, metalness: 0.35, clearcoat: 1, clearcoatRoughness: 0.03 }),
      glass: new THREE.MeshPhysicalMaterial({ onBeforeCompile: (sh) => { sh.fragmentShader = softSun(sh.fragmentShader); }, color: 0x07090a, roughness: 0.04, ior: 2.0, envMapIntensity: 1.1 }),
      cabin: std(0xffffff, 0.85, 0, { vertexColors: true }), wheel: std(0xffffff, 0.6, 0.25, { vertexColors: true }), char: std(0x15120f, 0.97), charV: std(0x4a423c, 0.95, 0, { vertexColors: true }),
    };
    for (const k of ['chrome', 'black', 'lamp', 'glass', 'cabin', 'wheel']) dusty(this.M[k]); // пыль после бомбы садится и на машины
    this.ghostMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }); // только ради тени
    for (const c of CARS) this.list.push({ spec: c });
    // нетронутые машины стоят одной пачкой; отдельной моделью машина становится, когда её задело
    const white = dusty(carPaint(0xffffff, this.tex, 0.7, { gone: { value: 0 }, burn: { value: 0 } })), n = CARS.length; this.fleet = {};
    const pack = (k, geo, mat, count) => { const im = this.fleet[k] = new THREE.InstancedMesh(geo, mat, count); im.receiveShadow = true; im.castShadow = k === 'paint' || k === 'glass' || k === 'wheel'; im.frustumCulled = false; scene.add(im); };
    for (const k of Object.keys(this.G.body)) pack(k, this.G.body[k], k === 'paint' ? white : this.M[k], n); pack('wheel', this.G.wheel, this.M.wheel, n * 4);
    CARS.forEach((c, i) => this.fleet.paint.setColorAt(i, new THREE.Color(c[3])));
    this.reset();
  }

  /** Вернуть машины на места целыми. */
  reset() {
    for (const p of this.parts) this.drop(p); this.parts.length = 0;
    for (const c of this.list) { if (c.rb) this.scrap(c); this.build(c); }
    this.sync(true);
  }
  drop(p) { this.scene.remove(p.grp); this.byHandle.delete(p.col.handle); this.world.removeRigidBody(p.rb); p.mat?.dispose(); }
  scrap(c) {
    this.scene.remove(c.grp); for (const h of c.handles) this.byHandle.delete(h); this.world.removeRigidBody(c.rb); c.paint.dispose();
    if (c.own) for (const k of SOFT) c.mesh[k].geometry.dispose();
  }

  build(c) {
    const { R, world, M, G } = this, [x, z, a, color] = c.spec;
    const grp = new THREE.Group(), state = { gone: { value: 0 }, burn: { value: 0 } }, paint = dusty(carPaint(color, this.tex, x * 0.37 + z, state));
    c.mesh = {};
    for (const k of Object.keys(G.body)) { const q = c.mesh[k] = new THREE.Mesh(G.body[k], k === 'paint' ? paint : M[k]); q.castShadow = q.receiveShadow = true; q.position.y = -DY; grp.add(q); }
    const cab = c.mesh.cabin = new THREE.Mesh(G.cabin, M.cabin); cab.position.y = -DY; cab.receiveShadow = true; cab.visible = false; grp.add(cab);
    c.wheels = WHEELS.map(([wx, wy, wz]) => { const w = new THREE.Mesh(G.wheel, M.wheel); w.position.set(wx, wy - DY, wz); if (wz < 0) w.rotation.y = Math.PI; w.castShadow = w.receiveShadow = true; grp.add(w); return w; });
    const rb = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(x, 0.56, z).setRotation({ x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) }).setAngularDamping(0.5).setSleeping(true));
    const cols = [
      world.createCollider(R.ColliderDesc.roundCuboid(1.9, 0.26, 0.68, 0.08).setTranslation(0, 0.05, 0).setMass(820).setFriction(0.6), rb),
      world.createCollider(R.ColliderDesc.cuboid(0.75, 0.22, 0.58).setTranslation(-0.25, 0.6, 0).setMass(60), rb)];
    c.wcol = WHEELS.map(([wx, , wz]) => world.createCollider(R.ColliderDesc.cuboid(0.26, 0.15, 0.085).setTranslation(wx, -0.40, wz).setMass(45).setFriction(0.9), rb));
    c.handles = [...cols, ...c.wcol].map((q) => (this.byHandle.set(q.handle, c), q.handle));
    this.scene.add(grp); grp.scale.set(...(c.spec[4] || [1, 1, 1])); c.parked = false;
    Object.assign(c, { grp, rb, paint, state, color, glass: true, alarm: 0, lit: false, own: false, ash: false, fire: null, tank: rr(6, 17), hp: 1, flat: 0, cool: 0 });
  }

  /** Поставить в пачку (on) или вынуть из неё. */
  park(c, on) {
    if (!on && !c.parked) return; c.parked = on; c.grp.visible = !on; const i = this.list.indexOf(c); if (on) c.grp.updateMatrix();
    const B = M4.copy(c.grp.matrix).multiply(W4.makeTranslation(0, -DY, 0)); for (const k in this.fleet) { const im = this.fleet[k]; if (k !== 'wheel') im.setMatrixAt(i, on ? B : ZERO); else for (let j = 0; j < 4; j++) { c.wheels[j].updateMatrix(); im.setMatrixAt(i * 4 + j, on ? W4.copy(c.grp.matrix).multiply(c.wheels[j].matrix) : ZERO); } im.instanceMatrix.needsUpdate = true; }
  }

  /** У мятой машины своя копия геометрии. */
  soften(c) { this.park(c, false); if (c.own) return; c.own = true; for (const k of SOFT) c.mesh[k].geometry = c.mesh[k].geometry.clone(); }

  local(c, p) { const t = c.rb.translation(), q = c.rb.rotation(), o = quatRotate({ x: -q.x, y: -q.y, z: -q.z, w: q.w }, p[0] - t.x, p[1] - t.y, p[2] - t.z, [0, 0, 0]); o[1] += DY; return o; }
  at(c) { const f = rigidAt(c.rb.translation(), c.rb.rotation()); return (p, out = [0, 0, 0]) => f([p[0], p[1] - DY, p[2]], out); }

  breakGlass(c, vel = [0, 1, 0]) {
    if (!c.glass) return; this.park(c, false); c.glass = false; c.mesh.glass.visible = false; c.mesh.cabin.visible = true;
    const at = this.at(c); for (const p of [[0.6, 1.15, 0], [-1.15, 1.15, 0], [0.2, 1.1, 0.66], [0.2, 1.1, -0.66], [-0.6, 1.1, 0.66], [-0.6, 1.1, -0.66]]) this.hooks.glass(at(p), vel, 26);
  }

  dent(c, p, dir, r, depth) {
    this.soften(c); const n = Math.hypot(...dir) || 1, d = dir.map((v) => v / n);
    for (const k of SOFT) dent(c.mesh[k].geometry, p, d, r, depth);
  }

  /** Оторвать панель i (двери 1–4, капот 5, багажник 6). */
  tear(c, i, from, v = 6) {
    const bit = 1 << i; if (c.state.gone.value & bit) return;
    this.park(c, false); c.state.gone.value |= bit; c.mesh.cabin.visible = true;
    const P = PANELS[i], at = this.at(c), w = at(P.c), q = c.rb.rotation(), o = quatRotate(q, ...P.out, [0, 0, 0]), lv = c.rb.linvel();
    const mat = carPaint(c.color, this.tex, c.spec[0] * 0.37 + c.spec[1], { gone: { value: 0 }, burn: { value: c.state.burn.value } }, i);
    const grp = new THREE.Group(), m = new THREE.Mesh(c.own ? c.mesh.paint.geometry.clone() : this.G.body.paint, mat); m.position.set(-P.c[0], -P.c[1], -P.c[2]); m.receiveShadow = true;
    const sh = new THREE.Mesh(new THREE.BoxGeometry(...P.s), this.ghostMat); sh.castShadow = true; grp.add(m, sh);
    const k = v * rr(0.6, 1.3), rb = this.world.createRigidBody(this.R.RigidBodyDesc.dynamic().setTranslation(w[0] + o[0] * 0.1, w[1] + o[1] * 0.1, w[2] + o[2] * 0.1).setRotation(q).setLinvel(lv.x + o[0] * k + rr(-1, 1), lv.y + o[1] * k + rr(0, 2), lv.z + o[2] * k + rr(-1, 1)).setAngvel({ x: rr(-7, 7), y: rr(-7, 7), z: rr(-7, 7) }).setAngularDamping(0.6).setLinearDamping(0.1));
    const col = this.world.createCollider(this.R.ColliderDesc.cuboid(P.s[0] / 2, P.s[1] / 2, P.s[2] / 2).setMass(17).setFriction(0.6), rb);
    this.parts.push({ grp, rb, col, mat }); this.scene.add(grp);
  }

  loseWheel(c, i, v = 4) {
    const w = c.wheels[i]; if (!w.visible) return; this.park(c, false); w.visible = false;
    const [x, y, z] = WHEELS[i], p = this.at(c)([x, y, z]), q = c.rb.rotation(), o = quatRotate(q, rr(-0.5, 0.5), 0.5, Math.sign(z), [0, 0, 0]), lv = c.rb.linvel(), { R, world } = this;
    this.byHandle.delete(c.wcol[i].handle); world.removeCollider(c.wcol[i], true); c.handles = c.handles.filter((h) => h !== c.wcol[i].handle);
    const grp = new THREE.Group(), m = new THREE.Mesh(this.G.wheel, c.ash ? this.M.charV : this.M.wheel); m.castShadow = m.receiveShadow = true; if (z < 0) m.rotation.y = Math.PI; grp.add(m);
    const rb = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(p[0] + o[0] * 0.15, Math.max(0.31, p[1]), p[2] + o[2] * 0.15).setRotation(q).setLinvel(lv.x + o[0] * v, lv.y + o[1] * v, lv.z + o[2] * v).setAngvel({ x: rr(-4, 4), y: rr(-4, 4), z: rr(-14, 14) }).setAngularDamping(0.4));
    const col = world.createCollider(R.ColliderDesc.cylinder(0.08, 0.3).setRotation({ x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 }).setMass(14).setRestitution(0.35).setFriction(0.8), rb);
    this.parts.push({ grp, rb, col }); this.scene.add(grp);
  }

  /** Ударная волна. k — масштаб боеприпаса. Возвращает true, если машину накрыло плотно. */
  blast(p, k = 1, skip = null) {
    for (const c of this.list) {
      if (c === skip) continue;
      const q = this.local(c, [p.x, p.y, p.z]), n = [clamp(q[0], -2, 2), clamp(q[1], 0.3, 1.3), clamp(q[2], -0.78, 0.78)], dir = [n[0] - q[0], n[1] - q[1], n[2] - q[2]];
      const d = Math.hypot(...dir), e = d / k; if (e > 9) continue;
      if (d < 0.05) { dir[0] = -n[0] * 0.2; dir[1] = -0.6; dir[2] = -n[2]; }
      this.impulse(c, p, k);
      if (e < 7 && R1() > (e / 7) ** 1.5) this.breakGlass(c, [0, 1.5, 0]);
      if (e > 3.6) continue;
      const s = 1 - e / 3.6, i0 = c.hp; c.hp -= s * s * 1.5;
      this.dent(c, n, dir, 0.95 + 1.0 * s, 0.14 + 0.46 * s); if (s > 0.3) for (const g of SOFT) warp(c.mesh[g].geometry, 0.02 + 0.09 * (s - 0.3), c.spec[0] + c.hp);
      if (s > 0.55) this.dent(c, [n[0] * 0.6, n[1] + 0.2, n[2] * 0.6], dir, 1.5, 0.18 * s);
      for (let i = 1; i <= 6; i++) { const P = PANELS[i].c, near = Math.hypot(P[0] - n[0], P[1] - n[1], P[2] - n[2]); if (R1() < s * 1.35 - near * 0.22 + (1 - c.hp) * 0.2) this.tear(c, i, p, 3 + 6 * s); }
      WHEELS.forEach((w, i) => { if (R1() < s * 1.2 - Math.hypot(w[0] - n[0], w[2] - n[2]) * 0.45) this.loseWheel(c, i, 3 + 4 * s); });
      this.hooks.sparks(this.at(c)(n), Math.round(20 * s));
      if (s > 0.8 && i0 <= 0.2 && !c.ash) c.tank = Math.min(c.tank, 0.3);
    }
  }

  impulse(c, p, k) {
    const t = c.rb.translation(), dx = t.x - p.x, dy = t.y - p.y, dz = t.z - p.z, d = Math.max(0.8, Math.hypot(dx, dy, dz)), r = 9 * Math.sqrt(k); if (d > r) return;
    const j = 1060 * 8 * Math.min(2, k) * (1 - d / r) ** 1.5;
    c.rb.applyImpulseAtPoint({ x: (dx / d) * j * 0.6, y: j * 0.6, z: (dz / d) * j * 0.6 }, { x: lerp(t.x, p.x, 0.25), y: t.y - 0.2, z: lerp(t.z, p.z, 0.25) }, true);
  }

  /** Обломок упал на машину. */
  struck(handle, J, p) {
    const c = this.byHandle.get(handle); if (!c || J < 500 || c.cool > 0) return !!c; c.cool = 0.15;
    const q = this.local(c, p), s = clamp(Math.sqrt(J / 22000), 0.12, 1);
    this.hooks.clang(p, J);
    if (J > 1500) this.breakGlass(c, [0, 1, 0]);
    this.dent(c, [clamp(q[0], -2, 2), clamp(q[1], 0.5, 1.4), clamp(q[2], -0.8, 0.8)], [0, -1, 0], 0.6 + 0.9 * s, 0.10 + 0.38 * s); if (s > 0.45) for (const g of SOFT) warp(c.mesh[g].geometry, 0.07 * s, p[0]);
    if (q[1] > 0.9 && J > 5000 && c.flat < 0.75) { const k = Math.min(0.78 - c.flat, 0.5 * s); c.flat += k; for (const g of SOFT) crush(c.mesh[g].geometry, k); }
    if (J > 9000 && R1() < 0.5) this.tear(c, 1 + Math.floor(R1() * 6), null, 2);
    c.hp -= s * 0.35;
    return true;
  }

  /** Горит: краска облезает, стёкла лопаются, потом рвёт бак. */
  scorch(c, dt, n) {
    this.park(c, false);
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
    this.park(c, false);
    c.ash = true; c.state.burn.value = 1; c.paint.clearcoat = 0.001; // ровно 0 выбросил бы лак из шейдера
    for (const k of ['chrome', 'lamp', 'red', 'amber', 'plate']) c.mesh[k].material = this.M.char;
    c.mesh.cabin.material = this.M.charV; for (const w of c.wheels) w.material = this.M.charV;
  }
  burnout(c) { if (!c.ash) this.ashes(c); }

  update(dt) {
    for (const c of this.list) {
      c.cool -= dt;
      if ((c.poise = (c.poise || 0) + dt) > 0.4) { // на носу или на багажнике машина не стоит — валится набок
        c.poise = 0; const q = c.rb.rotation(), up = 2 * (q.x * q.y + q.z * q.w), v = c.rb.linvel(), w = c.rb.angvel();
        if (Math.abs(up) > 0.55 && Math.hypot(v.x, v.y, v.z) < 0.6 && Math.hypot(w.x, w.y, w.z) < 0.5) { const a = c.tip ??= rr(0, 6.28), k = 900 + 250 * (c.tips = (c.tips || 0) + 1); c.rb.applyTorqueImpulse({ x: Math.cos(a) * k, y: 0, z: Math.sin(a) * k }, true); if (c.tips % 5 === 0) c.tip += 1.9; } else if (Math.abs(up) < 0.4) { c.tips = 0; c.tip = undefined; }
      }
      if (!(c.alarm > 0)) continue;
      c.alarm -= dt; if (c.ash || c.hp < -0.6) c.alarm = 0;
      const on = c.alarm > 0 && c.alarm % 0.8 < 0.4; if (on === c.lit) continue; c.lit = on; this.park(c, false); c.mesh.amber.material = c.ash ? this.M.char : on ? this.M.amberOn : this.M.amber;
      if (on) { const t = c.rb.translation(); this.hooks.beep([t.x, t.y, t.z], c.voice); }
    }
  }
  /** Сигнализация: срабатывает не у всех и орёт, пока не надоест. */
  alarms(p, r) {
    this.list.forEach((c, i) => { const t = c.rb.translation(), d = Math.hypot(t.x - p.x, t.z - p.z); if (c.ash || c.alarm > 0 || d > r || R1() > 0.75) return; c.alarm = rr(9, 20); c.voice = i; c.lit = false; });
  }
  hush() { for (const c of this.list) c.alarm = 0.001; }

  sync(force) {
    let moved = false;
    for (const c of [...this.list, ...this.parts]) {
      if (c.rb.isSleeping() && !force && c.set) continue; c.set = true;
      const t = c.rb.translation(), q = c.rb.rotation(); c.grp.position.set(t.x, t.y, t.z); c.grp.quaternion.set(q.x, q.y, q.z, q.w); moved = true; if (c.parked || (c.wheels && force && c !== this.list[0])) this.park(c, true);
    }
    return moved;
  }
}
