// Игрок от первого лица: капсула на KinematicCharacterController, камера, тряска.

import * as THREE from 'three';
import { clamp, lerp, noise2 } from '../core/math.js';

const EYE = 1.44, CROUCH = 0.95, R = 0.26, HALF = 0.48, MID = HALF + R + 0.02, STEP = 0.42; // рост капсулы 1,48 м: в подъезде и в проёмах остаётся запас

export class Player {
  constructor({ physics, camera, spawn, yaw }) {
    this.physics = physics; this.camera = camera; this.spawn = spawn; this.spawnYaw = yaw;
    const { R: RP, world } = physics;
    this.body = world.createRigidBody(RP.RigidBodyDesc.kinematicPositionBased());
    this.collider = world.createCollider(RP.ColliderDesc.capsule(HALF, R).setFriction(0.3), this.body);
    const c = this.ctl = world.createCharacterController(0.02);
    c.setUp({ x: 0, y: 1, z: 0 }); c.enableAutostep(STEP, 0.12, true); this.up = new RP.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }); this.step = STEP; c.enableSnapToGround(0.35);
    c.setMaxSlopeClimbAngle(0.96); c.setMinSlopeSlideAngle(1.1); c.setApplyImpulsesToDynamicBodies(true); c.setCharacterMass(75);
    this.keys = new Set(); this.move = { x: 0, y: 0 };
    this.vel = new THREE.Vector3(); this.vy = 0; this.pos = new THREE.Vector3();
    this.pitch = 0; this.trauma = 0; this.bobPhase = 0; this.bobAmp = 0; this.landDip = 0; this.eye = EYE; this.air = 0; this.fly = false; this.t = 0;
    this.kickP = 0; this.kickY = 0; this.run = false; this.shakeK = 1; this.invert = false; this.onStep = () => {}; this.floor = () => 0; // высота земли: двор изрыт воронками
    this.reset();
  }

  reset() { this.pos.set(...this.spawn); this.yaw = this.spawnYaw; this.pitch = 0.06; this.vel.set(0, 0, 0); this.vy = 0; this.sync(); }
  sync() { const t = { x: this.pos.x, y: this.pos.y + MID, z: this.pos.z }; this.body.setTranslation(t, true); this.body.setNextKinematicTranslation(t); }
  /** Поставить в точку: после карты или перестройки. Если там стена — рядом, где человек помещается. */
  put(x, y, z, W, R_) {
    const q = { x: 0, y: 0, z: 0, w: 1 }, s = new R_.Capsule(HALF, R * 0.9), ok = (a, b, c) => !W.intersectionWithShape({ x: a, y: b + MID + 0.04, z: c }, q, s, undefined, undefined, this.collider); let hit = null;
    for (let r = 0; r < 7 && !hit; r += r ? 0.6 : 0.4) for (let i = 0, n = r ? 10 : 1; i < n && !hit; i++) { const a = x + Math.cos((i / n) * 6.283) * r, b = z + Math.sin((i / n) * 6.283) * r, g = this.floor(a, b); for (const h of [Math.max(y, g), Math.max(y, g) + 0.35, Math.max(y, g) + 0.9]) if (ok(a, h, b)) { hit = [a, h, b]; break; } }
    hit ??= [x, Math.max(y, this.floor(x, z)) + 3, z]; this.pos.set(...hit); this.vel.set(0, 0, 0); this.vy = 0; this.air = 0; this.sync();
  }
  get speed() { return Math.hypot(this.vel.x, this.vel.z); }
  /** cap не даёт мелким ударам сложиться в непрерывную тряску. */
  shake(a, cap = 1) { if (this.trauma < cap) this.trauma = Math.min(cap, this.trauma + a); }
  recoil(p, y) { this.kickP += p; this.kickY += y; }
  push(x, y, z) { const k = Math.min(1, this.shakeK); if (!k) return; x *= k; y *= k; z *= k; this.vel.x += x; this.vel.z += z; this.vy = Math.max(this.vy, y); }

  look(dx, dy, sens) {
    this.turn(-dx * sens, -dy * sens * (this.invert ? -1 : 1));
  }
  turn(yaw, pitch) { this.yaw += yaw; this.pitch = clamp(this.pitch + pitch, -1.5, 1.5); }

  /** Куда просит идти игрок: вперёд, вбок, вверх. */
  sticks() {
    const K = this.keys, on = (...k) => (k.some((q) => K.has(q)) ? 1 : 0);
    return [clamp(on('KeyW', 'ArrowUp') - on('KeyS', 'ArrowDown') + this.move.y, -1, 1), clamp(on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft') + this.move.x, -1, 1), on('Space') - on('ControlLeft', 'KeyC')];
  }

  update(dt) {
    this.t += dt;
    if (this.ride) { // сидит в машине: едет вместе с ней, камеру ведёт war.js
      const u = this.ride; this.pos.copy(u.pos); this.vel.copy(u.vel); this.vy = 0; this.air = 0; this.sync(); this.trauma = Math.max(0, this.trauma - dt * 0.9); this.kickP = this.kickY = 0; return;
    }
    const K = this.keys, [f, s] = this.still ? [0, 0] : this.sticks(), run = this.run || K.has('ShiftLeft') || K.has('ShiftRight'), crouch = !this.still && (K.has('ControlLeft') || K.has('KeyC'));
    const sn = Math.sin(this.yaw), cs = Math.cos(this.yaw), l = Math.max(1, Math.hypot(f, s));
    if (this.fly) {
      const sp = run ? 22 : 8, cp = Math.cos(this.pitch), up = this.still ? 0 : (K.has('Space') ? 1 : 0) - (crouch ? 1 : 0);
      const tx = ((-sn * cp * f + cs * s) / l) * sp, tz = ((-cs * cp * f - sn * s) / l) * sp, ty = ((Math.sin(this.pitch) * f) / l + up) * sp, k = 1 - Math.exp(-dt * 7);
      this.vel.x = lerp(this.vel.x, tx, k); this.vel.z = lerp(this.vel.z, tz, k); this.vy = lerp(this.vy, ty, k);
      this.pos.x += this.vel.x * dt; this.pos.z += this.vel.z * dt; this.pos.y = Math.max(this.floor(this.pos.x, this.pos.z), this.pos.y + this.vy * dt);
      this.sync(); this.bobAmp = lerp(this.bobAmp, 0, k);
    } else {
      const sp = crouch ? 1.9 : run ? 6.2 : 3.4, ground = this.air < 0.12, k = 1 - Math.exp(-dt * (ground ? 11 : 1.6));
      this.vel.x = lerp(this.vel.x, ((-sn * f + cs * s) / l) * sp, k); this.vel.z = lerp(this.vel.z, ((-cs * f - sn * s) / l) * sp, k);
      this.vy -= 9.81 * dt * 1.25;
      if (K.has('Space') && !this.still && ground && this.vy < 0.5) { this.vy = 4.4; this.air = 1; }
      // шаг физики бывает не в каждом кадре — держим капсулу там, где игрок на самом деле
      const at = this.body.translation(), W = this.physics.world;
      if (Math.abs(at.x - this.pos.x) + Math.abs(at.y - this.pos.y - MID) + Math.abs(at.z - this.pos.z) > 1e-4) { this.body.setTranslation({ x: this.pos.x, y: this.pos.y + MID, z: this.pos.z }, true); W.propagateModifiedBodyPositionsToColliders(); }
      const by = this.physics.D.byCollider, bits = this.physics.D.pebbles; // отдельные кирпичи под ногами не держат, капсула их расталкивает
      // под лестничным маршем низко: шагаем настолько, насколько хватает места над головой, иначе на ступеньку не подняться
      if (ground && l && (f || s)) { const o = this.up.origin; o.x = this.pos.x; o.y = this.pos.y + MID; o.z = this.pos.z; const h = W.castRay(this.up, HALF + R + STEP + 0.24, true, undefined, undefined, this.collider), q = h ? clamp(h.timeOfImpact - HALF - R - 0.22, 0.2, STEP) : STEP; if (Math.abs(q - this.step) > 0.02) this.ctl.enableAutostep(this.step = q, 0.12, true); }
      this.ctl.computeColliderMovement(this.collider, { x: this.vel.x * dt, y: this.vy * dt, z: this.vel.z * dt }, undefined, undefined, (c) => { const o = by.get(c.handle); return !(c === this.collider || bits?.has(c.handle) || (o && ((o.cluster && o.cluster.vol < 0.018) || (o.isProp && (o.flat || o.door?.soft))))); });
      const m = this.ctl.computedMovement(), g = this.ctl.computedGrounded();
      this.pos.x += m.x; this.pos.y += m.y; this.pos.z += m.z;
      if (g) { if (this.air > 0.25) { this.landDip = Math.min(0.5, -this.vy * 0.045); this.onStep(1); } this.air = 0; if (this.vy < 0) this.vy = -0.5; } else this.air += dt;
      // упёрлись головой
      if (this.vy > 0 && m.y < this.vy * dt * 0.3) this.vy = 0;
      if (this.pos.y < 0) this.pos.y = Math.max(this.pos.y, this.floor(this.pos.x, this.pos.z) - 0.05);
      this.body.setNextKinematicTranslation({ x: this.pos.x, y: this.pos.y + MID, z: this.pos.z });
      const v = Math.hypot(m.x, m.z) / Math.max(dt, 1e-4), was = this.bobPhase;
      this.bobAmp = lerp(this.bobAmp, g ? clamp(v / 3.4, 0, 1.6) : 0, 1 - Math.exp(-dt * 8));
      this.bobPhase += v * dt * 1.85;
      if (Math.floor(was / Math.PI) !== Math.floor(this.bobPhase / Math.PI) && g && v > 0.8) this.onStep(crouch ? 0.25 : run ? 0.8 : 0.5);
    }
    this.landDip *= Math.exp(-dt * 8);
    this.eye = lerp(this.eye, crouch && !this.fly ? CROUCH : EYE, 1 - Math.exp(-dt * 12));
    this.kickP *= Math.exp(-dt * 6); this.kickY *= Math.exp(-dt * 6);
    this.trauma = Math.max(0, this.trauma - dt * 0.75);
    const q = this.trauma * this.trauma * this.shakeK, T = this.t * 21, c = this.camera;
    c.position.set(this.pos.x, this.pos.y + this.eye + Math.abs(Math.sin(this.bobPhase)) * 0.035 * this.bobAmp - this.landDip * 0.35, this.pos.z);
    c.position.x += noise2(T, 1) * q * 0.1; c.position.y += noise2(T, 5) * q * 0.1;
    c.rotation.set(this.pitch + this.kickP + noise2(T, 9) * q * 0.07, this.yaw + this.kickY + noise2(T, 13) * q * 0.07, Math.cos(this.bobPhase) * 0.0035 * this.bobAmp + noise2(T, 17) * q * 0.06, 'YXZ');
    c.updateMatrixWorld();
  }
}
