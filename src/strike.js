// Удары с воздуха: отметка цели, подлёт бомбы, ракеты или штурмовика, пробитие перекрытий и всё, что летит после взрыва.
// Что именно прилетает, описывает поле drop в arsenal.js.

import * as THREE from 'three';
import { clamp, lerp, smoothstep } from './core/math.js';
import { MODELS } from './munitions.js';
import { L } from './world/layers.js';

const R1 = Math.random, rr = (a, b) => a + (b - a) * R1();
// под какими углами к горизонту пробовать заход, радианы
const TILT = { glide: [0.62, 0.82, 1.0, 1.25], steep: [0.9, 1.1, 1.3, 1.45], ballistic: [1.38, 1.5], flat: [0.14, 0.24, 0.4, 0.6], plane: [0.2, 0.28, 0.38, 0.5] };
const PLANE = 190, UP = new THREE.Vector3(0, 1, 0);

export class Strike {
  constructor(game) {
    this.g = game; this.list = []; this.comets = []; this.ray = new game.physics.R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
    this.shells = []; this.queue = []; this.pools = {}; this.m = new THREE.Matrix4(); this.v = new THREE.Vector3(); this.w = new THREE.Vector3(); this.spot = this.dot();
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

  /** Отметить цель: то, что выбрано в инвентаре, уже в пути. */
  call() {
    const a = this.aim(); if (!a) { this.g.hud.hint('Наведи на дом или на землю', 2); return false; }
    if (this.list.length >= 3) return false; const w = this.g.rpg.weapon, d = w.drop;
    this.list.push({ w, d, target: a.p, dir: this.approach(a, d.way), t: d.eta, mesh: null, said: 9, lag: { set: this.g.settings.v.fuse, in: 1, deep: 2 }[d.fuse] || 0, shot: 0 });
    this.g.audio.lock(); if (d.way !== 'ballistic') this.g.audio.jet(a.p, d.eta); return true;
  }

  /** С какой стороны заходить: чтобы другой дом не стоял на пути и игрок видел, как она летит. */
  approach({ p, n, d }, way) {
    const yaw = Math.atan2(d.x, d.z), wall = way !== 'plane' && Math.abs(n.y) < 0.5, base = wall ? Math.atan2(-n.x, -n.z) : yaw, dir = new THREE.Vector3(); let best = null;
    for (const el of TILT[way]) for (const da of way === 'flat' ? [0.3, -0.3, 0, 0.6, -0.6] : [0.5, -0.5, 0.15, -0.15, 0.9, -0.9]) {
      dir.set(Math.sin(base + da) * Math.cos(el), -Math.sin(el), Math.cos(base + da) * Math.cos(el));
      const from = p.clone().addScaledVector(n, 0.3).addScaledVector(dir, -0.4); if (!this.cast(from, dir.clone().negate(), way === 'plane' ? 300 : 130)) return dir; best ??= dir.clone();
    }
    return best;
  }

  get eta() { return this.list.length ? Math.max(0, Math.min(...this.list.map((b) => b.t))) : 0; }

  update(dt, active) {
    const { g } = this;
    const a = active ? this.aim() : null; this.spot.visible = !!a; if (a) { this.spot.position.copy(a.p).addScaledVector(a.n, 0.03); this.spot.scale.setScalar(0.10 + a.t * 0.006); this.range = a.t; }
    if (dt <= 0) return;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const b = this.list[i], { d, w } = b, was = b.t; b.t -= dt;
      const s = Math.ceil(b.t); if (s < b.said && s > 0) { b.said = s; g.hud.hint(s >= 4 ? `Цель отмечена. Отойди метров на ${w.far}` : `${w.name}: ${s}`, 1.3); }
      if (d.way === 'plane') { if (this.pass(b)) this.list.splice(i, 1); continue; }
      const lead = d.way === 'ballistic' ? 0.5 : 1.5; if (was > lead && b.t <= lead) g.audio.howl(b.target, lead); // ракета быстрее звука: слышно её только в последний миг
      if (b.t > (d.way === 'ballistic' ? 1.4 : 2.2)) continue;
      if (!b.mesh) { b.mesh = this.model(d.model).clone(); b.mesh.scale.setScalar(d.scale); g.scene.add(b.mesh); b.p = b.target.clone().addScaledVector(b.dir, -d.v * b.t); b.mesh.lookAt(this.v.copy(b.mesh.position).sub(b.dir)); }
      if (d.cluster && b.t * d.v < d.cluster.high) { this.list.splice(i, 1); g.scene.remove(b.mesh); this.scatter(b); continue; }
      const step = Math.min(d.v * dt, 45), h = this.cast(b.p, b.dir, step + 0.3);
      if (d.motor || d.way === 'ballistic') for (let q = 0; q < step; q += 3) { const o = this.v.copy(b.p).addScaledVector(b.dir, q); if (d.motor) g.fx.trail(o.x, o.y, o.z, b.dir.x * 9, b.dir.y * 9, b.dir.z * 9, true); else g.fx.add(o.x, o.y, o.z, b.dir.x * 14, b.dir.y * 14, b.dir.z * 14, { life: rr(0.5, 1.1), s0: 0.5, s1: 1.6, c: [0.5, 0.49, 0.47], a: 0.22, drag: 2, lift: 0 }); }
      if (!h) { g.throughGlass(b.p, this.v.copy(b.p).addScaledVector(b.dir, step)); b.p.addScaledVector(b.dir, step); b.mesh.position.copy(b.p); b.mesh.rotateZ(Math.sin(b.t * 5) * 0.01); if (b.t < -1.5) { this.list.splice(i, 1); g.scene.remove(b.mesh); } continue; }
      b.p.addScaledVector(b.dir, h.timeOfImpact); this.list.splice(i, 1); g.scene.remove(b.mesh); this.hit(b, h);
    }
    this.fly(dt);
    // дымящие обломки тянут за собой хвосты
    for (let i = this.comets.length - 1; i >= 0; i--) {
      const c = this.comets[i]; c.t += dt; c.v.y -= 9.81 * dt; c.p.addScaledVector(c.v, dt); c.next -= dt;
      if (c.p.y < 0.1 || c.t > 5) { if (c.p.y < 0.2) { g.fx.dust(c.p.x, 0.2, c.p.z, 0, 1.5, 0, 0.5); g.audio.impact([c.p.x, 0, c.p.z], 5000, 'concrete'); } this.comets.splice(i, 1); continue; }
      if (c.next <= 0) { c.next = 0.035 + c.t * 0.02; const k = rr(0.10, 0.20) * (1 + c.t * 0.5), h = c.hot * Math.exp(-c.t * 1.4); g.fx.add(c.p.x, c.p.y, c.p.z, c.v.x * 0.08, c.v.y * 0.08, c.v.z * 0.08, { life: rr(1.8, 3.6), s0: 0.16 + c.s, s1: 0.8 + c.s * 4, c: [k, k * 0.95, k * 0.88], a: 0.55 * Math.max(0.25, 1 - c.t / 4), t: h, cool: 9, drag: 2, lift: 0.1 }); }
    }
  }

  model(name) { return (this.models ??= {})[name] ??= MODELS[name](); }

  /** Заход штурмовика: выходит из-за спины, стреляет метров с четырёхсот и проносится над головой. */
  pass(b) {
    const { g } = this, S = b.d.salvo, D = 380, lead = D / S.v, h = b.h ??= new THREE.Vector3(b.dir.x, 0, b.dir.z).normalize(), alt = b.alt ??= D * Math.tan(Math.asin(-b.dir.y)), at = -PLANE * (b.t + D / PLANE - lead); // метров до цели по земле
    if (at > 700) { g.scene.remove(b.mesh); return true; } if (at < -900) return false;
    if (!b.mesh) { b.mesh = this.model('jet').clone(); g.scene.add(b.mesh); }
    const up = Math.max(0, at + 150), p = b.mesh.position.copy(b.target).addScaledVector(h, at); p.y = b.target.y + alt + up * up * 0.0006; b.mesh.lookAt(p.x - h.x, p.y - Math.min(0.6, up * 0.0012), p.z - h.z); b.mesh.rotateZ(Math.min(0.5, up * 0.001));
    while (b.shot < S.n && b.t <= lead - b.shot * S.gap) {
      const f = b.shot++ / (S.n - 1) - 0.5, a = R1() * 6.28, r = Math.sqrt(R1()) * S.r, side = new THREE.Vector3(-h.z, 0, h.x), to = b.target.clone().addScaledVector(side, (S.line || 0) * f + Math.cos(a) * r), from = p.clone().addScaledVector(side, S.kind === 's8' ? (b.shot % 2 ? 3.7 : -3.7) : 0); to.y += Math.sin(a) * r * 0.7; from.y -= 1;
      this.shells.push({ kind: S.kind, p: from, v: to.sub(from).normalize().multiplyScalar(S.v), t: 0 }); if (S.kind === 's8') g.audio.launch(from, 0.5); else if (b.shot % 3 === 1) g.audio.gun(from);
    }
    return false;
  }

  /** Кассета раскрылась: боевые элементы расходятся и накрывают площадь. */
  scatter(b) {
    const { g } = this, { n, r, v } = b.d.cluster, T = b.t * b.d.v / v, o = b.p, N = Math.round(n * clamp(g.fx.mult, 0.7, 1)); g.fx.explosion(o.x, o.y, o.z, 0, -0.3, 0, 0.7, 0.3); g.audio.explosion([o.x, o.y, o.z], 0.6);
    const X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3().crossVectors(X, b.dir).normalize(); X.crossVectors(b.dir, Z);
    for (let i = 0; i < N; i++) { const a = i * 2.4 + rr(-0.5, 0.5), q = Math.sqrt((i + 0.5) / N) * r / T; this.shells.push({ kind: 'bit', p: o.clone(), v: b.dir.clone().multiplyScalar(v * rr(0.62, 1.1)).addScaledVector(X, Math.cos(a) * q).addScaledVector(Z, Math.sin(a) * q), t: 0 }); }
  }

  /** Мелкие снаряды в воздухе. Рвутся по одному за кадр, чтобы залп не подвесил телефон. */
  fly(dt) {
    const { g, shells: N, queue: Q } = this, count = {};
    for (let i = N.length - 1; i >= 0; i--) {
      const s = N[i], l = s.v.length(), dir = this.w.copy(s.v).divideScalar(l), step = l * dt, h = this.cast(s.p, dir, step + 0.1); s.t += dt; if (s.kind === 'bit') s.v.y -= 9.81 * dt;
      if (h) { s.p.addScaledVector(dir, Math.max(0, h.timeOfImpact - 0.03)); Q.push({ kind: s.kind, p: s.p, dir: dir.clone(), n: { x: h.normal.x, y: h.normal.y, z: h.normal.z }, car: g.env.cars.byHandle.get(h.collider.handle), inside: !!g.D.byCollider.get(h.collider.handle) }); }
      if (h || s.t > 4 || s.p.y < -4) { N[i] = N[N.length - 1]; N.pop(); continue; }
      if (s.kind === 's8') { g.fx.trail(s.p.x, s.p.y, s.p.z, dir.x * 8, dir.y * 8, dir.z * 8, s.t < 0.7); } s.p.addScaledVector(dir, step);
    }
    for (const s of N) { const I = this.pool(s.kind), i = count[s.kind] = (count[s.kind] ?? -1) + 1; if (i < 64) I.setMatrixAt(i, this.m.lookAt(this.w.set(0, 0, 0), this.v.copy(s.v), UP).setPosition(s.p)); } // lookAt: нос по -Z
    for (const k in this.pools) { const I = this.pools[k]; I.count = Math.min(64, (count[k] ?? -1) + 1); I.instanceMatrix.needsUpdate = true; }
    for (let left = Q.length > 14 || Q[0]?.kind === 'gsh' ? 2 : 1; left > 0 && Q.length; left--) { const q = Q.shift(); g.detonate(q.p, q.dir, q.n, q.kind, { hit: q.inside }); if (q.car && R1() < 0.4) { q.car.tank = Math.min(q.car.tank, rr(3, 10)); g.fire.car(q.car, 0.4); } }
  }
  pool(kind) {
    if (this.pools[kind]) return this.pools[kind]; const geo = MODELS[kind === 'gsh' ? 'tracer' : kind](), mat = kind === 'gsh' ? new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 4.2, 1.3) }) : new THREE.MeshStandardMaterial({ color: 0x565c50, roughness: 0.5, metalness: 0.3 });
    const I = this.pools[kind] = new THREE.InstancedMesh(geo, mat, 64); I.frustumCulled = false; I.count = 0; this.g.scene.add(I); return I;
  }

  /** Касание. С замедлением бомба прошивает несколько перекрытий и рвётся внутри. */
  hit(b, h) {
    const { g } = this, D = g.D, cell = D.byCollider.get(h.collider.handle), d = [b.dir.x, b.dir.y, b.dir.z], n = { x: h.normal.x, y: h.normal.y, z: h.normal.z }, { size: k, blast: id } = b.d;
    if (id === 'odab') { this.cloud(b, n, !!cell?.el); return; }
    if (!b.lag || !cell?.el) { this.blow(b.p, b.dir, n, k, !!cell?.el, id); return; }
    const deep = b.lag === 2, path = D.pierce([b.p.x, b.p.y, b.p.z], d, { R: deep ? 0.7 : 0.55, reach: deep ? 26 : 9, layers: deep ? 12 : 4 }), goal = deep ? (b.p.y - 0.7) / Math.max(0.2, -d[1]) : 5.2 * k; let q = b.p.clone().addScaledVector(b.dir, goal); const last = path.at(-1);
    if (!deep && last && !last.obj && last.d < goal + 0.6) q = new THREE.Vector3(...last.p).addScaledVector(b.dir, -0.6);
    if (q.y < 0.7) { const back = (0.7 - q.y) / Math.max(0.2, -b.dir.y); q.addScaledVector(b.dir, -back); }
    g.audio.impact([b.p.x, b.p.y, b.p.z], 90000, 'concrete'); g.player.shake(0.35); g.fx.dust(b.p.x, b.p.y, b.p.z, -d[0] * 6, 4, -d[2] * 6, 2, undefined, true);
    g.after.later(0.11, () => this.blow(q, b.dir, n, k, true, id));
  }

  /** Объёмный взрыв: бомба распыляет облако, через треть секунды оно вспыхивает целиком. */
  cloud(b, n, inside) {
    const { g } = this, q = b.p.clone().addScaledVector(b.dir, -1.6), k = b.d.size; g.fx.cloud(q.x, q.y, q.z, 3 * k); g.audio.impact([q.x, q.y, q.z], 60000, 'metal'); g.player.shake(0.2);
    g.after.later(0.34, () => { g.fx.fireball(q.x, q.y + 0.5, q.z, 2.6 * k); g.fx.bomb(q.x, q.y, q.z, 0.75 * k, !inside); g.detonate(q, b.dir, n, 'odab', { hit: inside, size: k }); if (q.y < 4) for (const [ch, r, a] of [[0, 12, 0.9], [1, 16, 0.35]]) g.env.mark(q.x, q.z, r * k, ch, a); g.hold = 0.5; });
  }

  blow(p, dir, n, k, inside, id = 'kab') {
    const { g } = this, { fx, rubble: Q, env } = g, low = p.y < 2.6;
    fx.bomb(p.x, p.y, p.z, k, !inside);
    g.detonate(p, dir, n, id, { hit: inside, size: k });
    // воронка: в землю уходит до трёх метров, грунт вылетает столбом
    const cr = (id === 'deep' ? 3.6 : inside ? 2.1 : 3.3) * k, c = low && env.crater(p.x, p.z, cr);
    if (c) {
      if (R1() < 0.4) g.wells.add(p.x, p.z, cr * 0.8); g.soil(p.x, p.z, cr);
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

  clear() { for (const b of this.list) if (b.mesh) this.g.scene.remove(b.mesh); this.list.length = this.comets.length = this.shells.length = this.queue.length = 0; for (const k in this.pools) this.pools[k].count = 0; this.spot.visible = false; }
}
