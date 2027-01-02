// Что происходит после удара: скрип недобитых стен,
// пепел и бумага с неба, пелена пыли над двором, контузия.

import * as THREE from 'three';
import { clamp, lerp } from './core/math.js';
import { L } from './world/layers.js';
import { FOG_COLOR, MOOD } from './render/mood.js';
import { dimSky } from './render/sky.js';

const R1 = Math.random, rr = (a, b) => a + (b - a) * R1();
const WHITE = new THREE.Color(1, 1, 1), VEIL = new THREE.Color(0.50, 0.455, 0.385);

export class Aftermath {
  constructor(game) { this.g = game; this.jobs = []; this.haze = 0; this.ash = 0; this.daze = 0; this.creakT = 2; this.hot = 0; this.sun0 = game.sun.intensity; }
  clear() { this.called = false; this.jobs.length = 0; this.haze = this.ash = this.daze = this.hot = 0; }

  /** Выполнить fn через sec секунд игрового времени. */
  later(sec, fn) { this.jobs.push({ t: sec, fn }); }


  /** Чем ближе и мощнее взрыв, тем сильнее контузия: звон, двоение, картинка плывёт. */
  stun(k) { if (this.g.settings.v.daze) this.daze = Math.min(1, Math.max(this.daze, k)); }

  /** Взрыв силой k: долгое эхо разрушений. */
  blast(p, k) {
    const { g } = this; this.hot = Math.max(this.hot, 8 + 12 * k); this.sigh(p, k); const c = this.g.camera.position;
    if (k > 2.2) { // тяжёлая бомба: дом ещё долго доламывается сам, в квартале гаснет свет, где-то едут пожарные
      g.env.havoc(Math.min(1.5, k / 4), p); const P = [p.x, p.y, p.z]; for (let i = 0; i < 9; i++) this.later(rr(4, 11) + i * rr(3, 9), () => { const w = g.D.weaken(P, 11); if (w) { g.fx.dust(...w, 0, -0.6, 0, 0.6); } });
      if (!this.called) { this.called = true; this.later(rr(8, 14), () => { g.audio.siren(); this.later(rr(70, 120), () => (this.called = false)); }); } // воет раз в пару минут
    }
    if (k > 1.5) { this.haze = Math.min(1, this.haze + 0.12 * k * clamp(1.35 - c.distanceTo(p) / 95, 0.2, 1)); /* вдали воздух остаётся чистым: виден сам столб */ this.ash = Math.max(this.ash, 16); this.stun(clamp(1.15 - c.distanceTo(p) / (11 * k), 0, 1)); }
  }

  /** Дом вздрагивает: из швов и окон вышибает пыль, и видно, как по фасаду идёт волна. */
  sigh(p, k) {
    const { g } = this, r = 9 + 7 * k; let left = Math.round((6 + 6 * k) * g.fx.mult);
    const near = g.city.near([p.x, p.y, p.z], r); if (!near.length) return;
    for (let n = 0; n < 160 && left > 0; n++) {
      const b = near[Math.floor(R1() * near.length)][0], el = b.elements[Math.floor(R1() * b.elements.length)]; if (el.kind !== 'wall' || !el.cells.size) continue;
      const at = [lerp(el.lo[0], el.hi[0], R1()), el.lo[1] + 0.05, lerp(el.lo[2], el.hi[2], R1())]; if (Math.abs(Math.abs(at[2]) - b.size.depth) > 0.6) continue;
      const w = b.toWorld(at), d = Math.hypot(w[0] - p.x, w[1] - p.y, w[2] - p.z); if (d > r || d < 2) continue;
      const q = b.toWorld([at[0], at[1], at[2] + Math.sign(at[2])]), n0 = q.map((v, i) => v - w[i]), v = 2.6 * (1 - d / r) + 0.5; left--;
      this.later(d / 170, () => { const s = rr(0.30, 0.42); for (let i = 0; i < 2; i++) g.fx.add(w[0] + n0[0] * 0.2, w[1] + rr(0, 0.3), w[2] + n0[2] * 0.2, n0[0] * v + rr(-0.4, 0.4), rr(-0.6, 0.3), n0[2] * v + rr(-0.4, 0.4), { life: rr(2, 4.5), s0: 0.22, s1: rr(0.9, 1.9), c: [s, s * 0.95, s * 0.86], a: 0.24, drag: 2.2, lift: -0.06 }); g.rubble.flakes({ pos: [w[0] + n0[0] * 0.15, w[1], w[2] + n0[2] * 0.15], vel: [n0[0], -0.3, n0[2]], spread: 0.25, count: 4, layer: L.WHITEWASH, tint: 0xd0cabb, size: 0.05, fan: 0.6 }); });
    }
  }

  update(dt) {
    const { g } = this, { camera: cam, rubble: Q, fx, D } = g, c = cam.position;
    for (let i = this.jobs.length - 1; i >= 0; i--) { const j = this.jobs[i]; if ((j.t -= dt) <= 0) { this.jobs.splice(i, 1); j.fn(); } }
    // стены, которые стоят на честном слове, молча сыплют крошкой; целые дома не трогаем
    if ((this.hot -= dt) > 0 && (this.creakT -= dt) <= 0) {
      this.creakT = rr(0.7, 2.8); const weak = D.buildings.filter((q) => q.scarred && q.peak > 0.55 && q.gap([c.x, c.y, c.z]) < 90), b = weak[Math.floor(R1() * weak.length)]; if (!b) return this.rest(dt); const el = b.elements[Math.floor(R1() * b.elements.length)], cell = el.cells.values().next().value;
      if (cell && !cell.cluster && b.peak > 0.5) { const w = b.toWorld(el.pos); Q.burst({ pos: w, vel: [0, -0.5, 0], spread: 0.5, count: 4, kind: 'concrete', size: 0.05, fan: 0.4 }); fx.dust(...w, 0, -0.5, 0, 0.25); }
    }
    this.rest(dt);
  }

  /** Пепел, пелена, контузия. */
  rest(dt) {
    const { g } = this, { camera: cam, rubble: Q, fx } = g, c = cam.position;
    // пепел, клочья бумаги и ваты ещё долго сыплются сверху
    if (this.ash > 0 && dt > 0) {
      this.ash -= dt; const n = dt * 15 * Math.min(1, this.ash / 6);
      for (let i = Math.floor(n + R1()); i > 0; i--) {
        const a = R1() * 6.28, r = 2 + R1() * 15, x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r, y = Math.max(c.y, 0) + rr(5, 12), d = rr(0.02, 0.12); if (g.skyAt(x, y, z) < 0.5) continue;
        if (R1() < 0.72) Q.emit('paper', x, y, z, rr(-0.6, 1), -0.6, rr(-0.6, 0.6), rr(0.015, 0.07), 1, rr(0.02, 0.08), [d, d, d], L.WHITEWASH, null, 6); else Q.wool([x, y, z], 1, [0, -0.5, 0], { spread: 0.1, fan: 0.5, size: 0.07 });
      }
    }
    // пелена: воздух мутнеет, солнце тускнеет, потом всё медленно оседает
    this.haze = Math.max(0, this.haze - dt * (0.012 + this.haze * 0.03)); this.seen = lerp(this.seen || 0, this.haze, 1 - Math.exp(-dt * 0.32));
    const h = this.seen, f = g.scene.fog, U = fx.uniforms; f.density = MOOD.mist + 0.0125 * h; dimSky(1 - 0.3 * Math.min(1, h)); f.color.copy(VEIL).multiplyScalar(MOOD.light).lerp(FOG_COLOR, 1 - Math.min(0.85, h * 0.9)); U.uFog.value.copy(f.color); U.uFogD.value = f.density; g.sun.intensity = this.sun0 * (1 - 0.38 * Math.min(1, h)); U.uSunC.value.copy(g.sun.color).lerp(WHITE, 0.3).multiplyScalar(0.5 * MOOD.k * (1 - 0.3 * Math.min(1, h)));
    // контузия
    this.daze = Math.max(0, this.daze - dt * (0.05 + 0.1 * this.daze)); const q = this.daze, t = performance.now() * 0.001, D2 = g.post.grade.uniforms.uDaze.value;
    D2.set(Math.sin(t * 0.9) * 0.5 + 0.9, Math.cos(t * 1.3) * 0.5).multiplyScalar(q * q * 0.020);
    if (q > 0.02) { const s = q * Math.min(1.5, g.player.shakeK); cam.rotation.z += Math.sin(t * 1.1) * 0.055 * s; cam.rotation.x += Math.sin(t * 0.8 + 1) * 0.018 * s; cam.updateMatrixWorld(); g.hurt = Math.max(g.hurt || 0, q * 0.5); }
  }
}
