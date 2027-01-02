// FPV-дрон: камера пересаживается на него, игрок остаётся стоять. Взгляд поворачивает, стик газует и сносит вбок, касание или «Огонь» — взрыв.

import * as THREE from 'three';
import { clamp, lerp } from './core/math.js';

const LIFE = 45, $ = (id) => document.getElementById(id), EULER = new THREE.Euler(0, 0, 0, 'YXZ');

export class Drone {
  constructor(game) { this.g = game; this.on = false; this.p = new THREE.Vector3(); this.v = new THREE.Vector3(); this.d = new THREE.Vector3(); this.w = new THREE.Vector3(); this.osd = $('osd'); this.lost = 0; }

  start() {
    const { g } = this, P = g.player; if (this.on || this.lost > 0) return false;
    const c = g.camera, d = c.getWorldDirection(this.d); c.getWorldPosition(this.p).addScaledVector(d, 0.9); this.p.y += 0.5; if (g.strike.cast(c.position, this.w.set(0, 1, 0), 2.2)) this.p.y -= 0.5;
    this.on = true; this.t = LIFE; this.v.set(d.x * 4, 3.5, d.z * 4); this.back = [P.yaw, P.pitch]; this.yaw = P.yaw; this.roll = this.tilt = 0; this.hold = 0.35; P.still = true; g.rpg.aimLock = true; this.osd.hidden = false; document.body.classList.add('fpv');
    g.hud.hint(g.touch ? 'Стик: газ и вбок. Взгляд поворачивает. Огонь: взрыв' : 'W газ, S тормоз, мышь поворачивает, ЛКМ взрыв', 4); g.audio.buzz(true); return true;
  }

  /** Конец полёта. bang — взорваться там, где сейчас. */
  stop(bang = true, n = null, hit = false) {
    if (!this.on) return; const { g } = this, P = g.player; this.on = false; P.still = false; g.rpg.aimLock = false; [P.yaw, P.pitch] = this.back; this.lost = bang ? 0.55 : 0; this.osd.hidden = !bang; this.osd.classList.toggle('dead', bang); if (!bang) document.body.classList.remove('fpv'); g.audio.buzz(false);
    if (bang) g.cause('fpv'), g.detonate(this.p.clone(), this.d.clone(), n || { x: 0, y: 1, z: 0 }, 'fpv', { hit });
  }

  update(dt, sim) {
    const { g } = this, P = g.player, c = g.camera;
    if (this.lost > 0 && (this.lost -= dt) <= 0) { this.osd.hidden = true; this.osd.classList.remove('dead'); document.body.classList.remove('fpv'); }
    if (!this.on) { if (this.lost > 0) { c.position.copy(this.p); c.updateMatrixWorld(); } return; }
    this.t -= sim; this.hold -= sim; const [f, s, up] = P.sticks(), run = P.run || P.keys.has('ShiftLeft'), gas = f > 0 ? 13 + 15 * f + (run ? 9 : 0) : f < 0 ? -5 : 8; // без газа медленно плывёт вперёд
    const sn = Math.sin(P.yaw), cs = Math.cos(P.yaw), cp = Math.cos(P.pitch), d = this.d.set(-sn * cp, Math.sin(P.pitch), -cs * cp), k = 1 - Math.exp(-sim * 2.6);
    this.v.x = lerp(this.v.x, d.x * gas + cs * s * 9, k); this.v.y = lerp(this.v.y, d.y * gas + up * 7, k); this.v.z = lerp(this.v.z, d.z * gas - sn * s * 9, k);
    const l = this.v.length(), step = l * sim, h = step > 0 && g.strike.cast(this.p, this.w.copy(this.v).divideScalar(l || 1), step + 0.16);
    if (h) { this.p.addScaledVector(this.w, Math.max(0, h.timeOfImpact - 0.05)); this.d.copy(this.w); this.stop(true, { x: h.normal.x, y: h.normal.y, z: h.normal.z }, !!g.D.byCollider.get(h.collider.handle)); return; }
    const was = this.w.copy(this.p); this.p.addScaledVector(this.v, sim); if (sim > 0) g.throughGlass(was, this.p); if (this.t <= 0 || this.p.distanceTo(P.pos) > 320) { this.stop(); return; }
    const spin = sim > 0 ? clamp((P.yaw - this.yaw) / sim, -3, 3) : 0; this.yaw = P.yaw; this.roll = lerp(this.roll, clamp(spin * 0.16 - s * 0.28, -0.6, 0.6), 1 - Math.exp(-dt * 5)); this.tilt = lerp(this.tilt, clamp(-gas * 0.004, -0.12, 0.05), k);
    const q = Math.min(1, l / 30) * 0.006; EULER.set(P.pitch + this.tilt + (Math.random() - 0.5) * q, P.yaw + (Math.random() - 0.5) * q, this.roll); c.position.copy(this.p); c.quaternion.setFromEuler(EULER); c.updateMatrixWorld();
    g.audio.buzzAt(0.9 + l * 0.012);
    const text = `${Math.round(l * 3.6)} км/ч\nвысота ${Math.max(0, Math.round(this.p.y))} м\nбатарея ${Math.ceil(this.t / LIFE * 100)} %\nдо оператора ${Math.round(this.p.distanceTo(P.pos))} м`; if (text !== this.text) { this.text = text; this.osd.firstElementChild.textContent = text; }
  }
}
