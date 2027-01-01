// Удар КАБ: отметка цели, подлёт, пробитие перекрытий и всё, что летит, горит и сыплется после взрыва.

import * as THREE from 'three';
import { clamp, lerp, smoothstep } from './core/math.js';
import { bomb } from './player/tools.js';
import { L } from './world/layers.js';

const R1 = Math.random, rr = (a, b) => a + (b - a) * R1();
export const SIZES = { 250: 0.8, 500: 1, 1500: 1.4 };
const V = 215, ETA = 4.6; // скорость на подлёте, м/с; время от отметки до удара

export class Strike {
  constructor(game) {
    this.g = game; this.list = []; this.comets = []; this.ray = new game.physics.R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
    this.proto = bomb(); this.v = new THREE.Vector3(); this.spot = this.dot();
  }

  /** Красная точка лазера на цели. */
  dot() {
    const c = document.createElement('canvas'); c.width = c.height = 64; const q = c.getContext('2d'), gr = q.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, '#fff'); gr.addColorStop(0.12, '#ff5a40'); gr.addColorStop(0.3, 'rgba(255,30,10,.35)'); gr.addColorStop(1, 'rgba(255,0,0,0)'); q.fillStyle = gr; q.fillRect(0, 0, 64, 64);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), color: new THREE.Color(5, 1.2, 1), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); s.visible = false; this.g.scene.add(s); return s;
  }

  cast(o, d, len) {
    const r = this.ray; Object.assign(r.origin, { x: o.x, y: o.y, z: o.z }); Object.assign(r.dir, { x: d.x, y: d.y, z: d.z });
    return this.g.world.castRayAndGetNormal(r, len, true, undefined, undefined, undefined, this.g.player.body);
  }

  /** Куда смотрит целеуказатель. */
  aim() {
    const cam = this.g.camera, o = cam.getWorldPosition(new THREE.Vector3()), d = cam.getWorldDirection(new THREE.Vector3()), h = this.cast(o, d, 400);
    return h ? { p: o.addScaledVector(d, h.timeOfImpact), n: new THREE.Vector3(h.normal.x, h.normal.y, h.normal.z), t: h.timeOfImpact, d } : null;
  }

  /** Отметить цель. Бомба уже в воздухе, подлёт несколько секунд. */
  call() {
    const a = this.aim(); if (!a) { this.g.hud.hint('Наведи на дом или на землю', 2); return false; }
    if (this.list.length >= 3) return false;
    this.list.push({ target: a.p, dir: this.approach(a), t: ETA, mesh: null, said: 9, size: this.g.settings.v.kabSize, lag: this.g.settings.v.fuse });
    this.g.audio.lock(); this.g.audio.jet(a.p, ETA); return true;
  }

  /** С какой стороны заходить: чтобы другой дом не стоял на пути и игрок видел, как она летит. */
  approach({ p, n, d }) {
    const yaw = Math.atan2(d.x, d.z), wall = Math.abs(n.y) < 0.5, base = wall ? Math.atan2(-n.x, -n.z) : yaw, dir = new THREE.Vector3(); let best = null;
    for (const el of [0.82, 1.0, 1.2, 1.4]) for (const da of [0.5, -0.5, 0.15, -0.15, 0.9, -0.9]) {
      dir.set(Math.sin(base + da) * Math.cos(el), -Math.sin(el), Math.cos(base + da) * Math.cos(el));
      const from = p.clone().addScaledVector(n, 0.3).addScaledVector(dir, -0.4); if (!this.cast(from, dir.clone().negate(), 130)) return dir; best ??= dir.clone();
    }
    return best;
  }

  get eta() { return this.list.length ? Math.min(...this.list.map((b) => b.t)) : 0; }

  update(dt, active) {
    const { g } = this;
    const a = active ? this.aim() : null; this.spot.visible = !!a; if (a) { this.spot.position.copy(a.p).addScaledVector(a.n, 0.03); this.spot.scale.setScalar(0.10 + a.t * 0.006); this.range = a.t; }
    if (dt <= 0) return;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const b = this.list[i], was = b.t; b.t -= dt;
      const s = Math.ceil(b.t); if (s < b.said && s > 0) { b.said = s; g.hud.hint(s >= 4 ? 'Цель отмечена. Отойди метров на сорок' : `КАБ: ${s}`, 1.3); }
      if (was > 1.5 && b.t <= 1.5) g.audio.howl(b.target, 1.5);
      if (b.t > 2.2) continue;
      if (!b.mesh) { b.mesh = this.proto.clone(); g.scene.add(b.mesh); b.p = b.target.clone().addScaledVector(b.dir, -V * b.t); b.mesh.lookAt(this.v.copy(b.mesh.position).sub(b.dir)); }
      const step = Math.min(V * dt, 30), h = this.cast(b.p, b.dir, step + 0.3);
      if (!h) { g.throughGlass(b.p, this.v.copy(b.p).addScaledVector(b.dir, step)); b.p.addScaledVector(b.dir, step); b.mesh.position.copy(b.p); b.mesh.rotateZ(Math.sin(b.t * 5) * 0.01); if (b.t < -1.5) { this.list.splice(i, 1); g.scene.remove(b.mesh); } continue; }
      b.p.addScaledVector(b.dir, h.timeOfImpact); this.list.splice(i, 1); g.scene.remove(b.mesh); this.hit(b, h);
    }
    // дымящие обломки тянут за собой хвосты
    for (let i = this.comets.length - 1; i >= 0; i--) {
      const c = this.comets[i]; c.t += dt; c.v.y -= 9.81 * dt; c.p.addScaledVector(c.v, dt); c.next -= dt;
      if (c.p.y < 0.1 || c.t > 5) { if (c.p.y < 0.2) { g.fx.dust(c.p.x, 0.2, c.p.z, 0, 1.5, 0, 0.5); g.audio.impact([c.p.x, 0, c.p.z], 5000, 'concrete'); } this.comets.splice(i, 1); continue; }
      if (c.next <= 0) { c.next = 0.035 + c.t * 0.02; const k = rr(0.10, 0.20) * (1 + c.t * 0.5), h = c.hot * Math.exp(-c.t * 1.4); g.fx.add(c.p.x, c.p.y, c.p.z, c.v.x * 0.08, c.v.y * 0.08, c.v.z * 0.08, { life: rr(1.8, 3.6), s0: 0.16 + c.s, s1: 0.8 + c.s * 4, c: [k, k * 0.95, k * 0.88], a: 0.55 * Math.max(0.25, 1 - c.t / 4), t: h, cool: 9, drag: 2, lift: 0.1 }); }
    }
  }

  /** Касание. С замедлением бомба прошивает несколько перекрытий и рвётся внутри. */
  hit(b, h) {
    const { g } = this, D = g.D, cell = D.byCollider.get(h.collider.handle), d = [b.dir.x, b.dir.y, b.dir.z], n = { x: h.normal.x, y: h.normal.y, z: h.normal.z }, k = SIZES[b.size] || 1;
    if (!b.lag || !cell?.el) { this.blow(b.p, b.dir, n, k, !!cell?.el); return; }
    const path = D.pierce([b.p.x, b.p.y, b.p.z], d, { R: 0.55, reach: 9, layers: 4 }), goal = 5.2 * k; let q = b.p.clone().addScaledVector(b.dir, goal); const last = path.at(-1);
    if (last && !last.obj && last.d < goal + 0.6) q = new THREE.Vector3(...last.p).addScaledVector(b.dir, -0.6);
    if (q.y < 0.7) { const back = (0.7 - q.y) / Math.max(0.2, -b.dir.y); q.addScaledVector(b.dir, -back); }
    g.audio.impact([b.p.x, b.p.y, b.p.z], 90000, 'concrete'); g.player.shake(0.35); g.fx.dust(b.p.x, b.p.y, b.p.z, -d[0] * 6, 4, -d[2] * 6, 2, undefined, true);
    g.after.later(0.11, () => this.blow(q, b.dir, n, k, true));
  }

  blow(p, dir, n, k, inside) {
    const { g } = this, { fx, rubble: Q, env } = g, low = p.y < 2.6;
    fx.bomb(p.x, p.y, p.z, k, !inside);
    g.detonate(p, dir, n, 'kab', { hit: inside, size: k });
    // воронка: в землю уходит до трёх метров, грунт вылетает столбом
    const cr = (inside ? 2.1 : 3.3) * k, c = low && env.crater(p.x, p.z, cr);
    if (c) {
      if (R1() < 0.65) g.wells.add(p.x, p.z, cr); // под двором проходит водопровод
      const [a, s] = env.surface(p.x, p.z), hard = a > 90 || s > 90;
      for (let i = 0; i < 150; i++) { const t = R1() * 6.28, r = R1() * cr * 0.7, o = rr(2, 13) * k, e = 0.05 + R1() ** 3 * 0.34, q = rr(0.6, 1.1); Q.emit('concrete', p.x + Math.cos(t) * r, 0.5, p.z + Math.sin(t) * r, Math.cos(t) * o, rr(7, 24) * k, Math.sin(t) * o, e, e * 0.8, e, [0.115 * q, 0.085 * q, 0.058 * q]); }
      if (hard) for (let i = 0; i < 46; i++) { const t = R1() * 6.28, o = rr(3, 11) * k; Q.emit('piece', p.x + Math.cos(t) * cr * 0.7, 0.4, p.z + Math.sin(t) * cr * 0.7, Math.cos(t) * o, rr(4, 15) * k, Math.sin(t) * o, rr(0.15, 0.75), rr(0.05, 0.11), rr(0.15, 0.6), [0.5, 0.5, 0.5], L.ASPHALT, null, 9); }
    }
    for (const [ch, r, q] of [[0, 6.5, 0.8], [1, 19, 0.5]]) env.mark(p.x, p.z, r * k, ch, q);
    if (this.comets.length < 60) for (let i = Math.round(20 * k); i > 0; i--) {
      const t = R1() * 6.28, s = rr(9, 27) * k ** 0.5, up = rr(0.5, 1.25), v = new THREE.Vector3(Math.cos(t) * Math.cos(up) * s, Math.sin(up) * s, Math.sin(t) * Math.cos(up) * s), e = rr(0.05, 0.2);
      this.comets.push({ p: p.clone(), v, t: 0, next: 0, hot: R1() < 0.5 ? 0.95 : 0.3, s: e }); Q.spawn('concrete', p.x, p.y, p.z, v.x, v.y, v.z, e * 2);
    }
    const o = [p.x, p.y + 1, p.z], up = [0, 9, 0]; // всё лёгкое взлетает и потом долго опускается
    Q.papers(o, 60, [0, 10, 0]); Q.wool(o, 90, up, { spread: 3, fan: 9, size: 0.2 }); Q.rods(o, 26, [0, 8, 0], 2.5); Q.feathers(o, 50, [0, 8, 0]);
    Q.curls(o, 24, up, L.WALLPAPER_A, 0xe8dcc0, 0.3, 3, 8);
    Q.unsettle(p.x, p.y, p.z, 15 * k, 9 * k);
    g.hold = 0.55; // доля секунды, когда время словно вязнет: видно, как раскрывается взрыв
  }

  clear() { for (const b of this.list) if (b.mesh) this.g.scene.remove(b.mesh); this.list.length = this.comets.length = 0; this.spot.visible = false; }
}
