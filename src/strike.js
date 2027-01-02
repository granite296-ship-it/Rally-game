// Удары издалека: отметка цели, подлёт бомбы, ракеты или штурмовика, пробитие перекрытий и всё, что летит после взрыва.
// Что именно прилетает, описывает поле drop в arsenal.js.

import * as THREE from 'three';
import { clamp, lerp, smoothstep } from './core/math.js';
import { MODELS } from './munitions.js';
import { BLAST, girth, plume } from './blast.js';
import { L } from './world/layers.js';

const R1 = Math.random, rr = (a, b) => a + (b - a) * R1();
// под какими углами к горизонту пробовать заход, радианы
const TILT = { glide: [0.62, 0.82, 1.0, 1.25, 0.45], steep: [0.9, 1.1, 1.3, 1.45, 0.7, 0.5], ballistic: [1.38, 1.5, 1.2, 1.0, 0.8], flat: [0.14, 0.24, 0.4, 0.6, 0.8, 1.0], plane: [0.2, 0.28, 0.38, 0.5], cruise: [0.5, 0.66, 0.85, 1.1, 0.35], rods: [1.5], arty: [0] };
const PLANE = 190, UP = new THREE.Vector3(0, 1, 0);

export class Strike {
  constructor(game) {
    this.g = game; this.list = []; this.comets = []; this.ray = new game.physics.R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
    this.shells = []; this.queue = []; this.fire = []; this.jets = []; this.pools = {}; this.m = new THREE.Matrix4(); this.v = new THREE.Vector3(); this.w = new THREE.Vector3(); this.spot = this.dot();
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
    if (this.list.length + this.fire.length >= 24) return false; const w = this.g.rpg.weapon, d = w.drop; this.g.city.expect(a.p.x, a.p.z, Math.max(12, (BLAST[d?.blast]?.bomb?.raze || 0) + 10));
    if (d.way === 'arty') return this.battery(w, d, a); if (d.way === 'rods') { this.fire.push({ w, d, p: a.p, t: d.eta, said: 9, n: 0 }); this.g.audio.lock(); return true; }
    if (d.line) { // серия: бомбы ложатся цепочкой по курсу самолёта
      const dir = this.approach(a, d.way), h = new THREE.Vector3(dir.x, 0, dir.z).normalize(), { n, gap, lag, keep, side, wide = 0, tall = 2 } = d.line, ax = side ? new THREE.Vector3(-h.z, 0, h.x) : h, off = new THREE.Vector3(-h.z, 0, h.x); this.g.audio.lock(); if (!d.low) { this.g.audio.jet(a.p, d.eta + 1); this.flyby(a.p, h, d.eta - 1.2); } // keep — держать высоту отметки, side — поперёк курса, wide — разброс в стороны
      for (let i = 0; i < n; i++) this.list.push({ w, d, target: a.p.clone().addScaledVector(ax, (i - (n - 1) / 2) * gap).addScaledVector(off, side ? 0 : rr(-0.5, 0.5) * wide).setY(Math.max(0.1, keep ? a.p.y + (i ? rr(-tall, tall) : 0) : Math.min(a.p.y, 1))), dir: dir.clone(), t: d.eta + i * lag, mesh: null, said: i ? 0 : 9, lag: d.fuse === 'in' ? 1 : this.g.settings.v.fuse, shot: 0, quiet: i % 2 === 1, line: true });
      return true;
    }
    this.list.push({ w, d, target: a.p, dir: this.approach(a, d.way), t: d.eta, mesh: null, said: 9, lag: { set: this.g.settings.v.fuse, in: 1, deep: 2 }[d.fuse] || 0, shot: 0 });
    this.g.audio.lock(); if (d.way !== 'ballistic' && d.way !== 'cruise') this.g.audio.jet(a.p, d.eta); return true;
  }

  /** С какой стороны заходить: чтобы другой дом не стоял на пути и игрок видел, как она летит. */
  approach({ p, n, d }, way) {
    const yaw = Math.atan2(d.x, d.z), plane = way === 'plane', wall = !plane && Math.abs(n.y) < 0.5, far = plane ? 300 : 130, dir = new THREE.Vector3(), from = new THREE.Vector3(); let best = null, most = 1e9;
    const fan = way === 'flat' ? [0.3, -0.3, 0, 0.6, -0.6] : [0.5, -0.5, 0.15, -0.15, 0.9, -0.9], look = (base, da, el) => {
dir.set(Math.sin(base + da) * Math.cos(el), -Math.sin(el), Math.cos(base + da) * Math.cos(el)); from.copy(p).addScaledVector(dir, -far); const h = this.cast(from, dir, far + 0.5), miss = h ? Math.max(0, far - h.timeOfImpact) : 0; if (miss < most) { most = miss; best = dir.clone(); } return miss < 1.2; // летим от начала пути к цели: где упрёмся, там и взорвётся
    };
    // луч мог лечь на бок балкона, тогда от него заходить нельзя: бомба пойдёт вдоль фасада. Поэтому пробуем и сторону игрока, и весь круг
    for (const base of wall ? [Math.atan2(-n.x, -n.z), yaw] : [yaw]) for (const el of TILT[way]) for (const da of fan) if (look(base, da, el)) return dir;
    if (!plane) for (const el of TILT[way]) for (let i = 1; i < 8; i++) if (look(yaw, i * 0.785, el)) return dir;
    return best;
  }

  /** Залп артиллерии: сколько, чем, с какой кучностью и темпом — из настроек. */
  battery(w, d, a) {
    const { v } = this.g.settings, A = d.arty, n = A.n || Math.min(v.artN, A.max), gap = A.gap || Math.max(A.min, v.artT), R = A.r || v.artR * (A.wide || 1), yaw = Math.atan2(a.d.x, a.d.z) + 0.5, type = A.only || ['he', 'bits', 'burn', 'smoke'][v.artS], W = []; let el = A.el;
    for (const e of [A.el, A.el + 0.25, 1.35]) { el = e; const q = this.v.set(-Math.sin(yaw) * Math.cos(e), Math.sin(e), -Math.cos(yaw) * Math.cos(e)); if (!this.cast(this.w.copy(a.p).addScaledVector(a.n, 0.4), q, 140)) break; } // другой дом не должен стоять на пути
    for (let i = 0; i < n; i++) { const t = R1() * 6.283, q = Math.sqrt(R1()) * R, j = rr(-0.03, 0.03), e = el + rr(-0.02, 0.02); W.push({ t: i * gap * rr(0.85, 1.15), to: a.p.clone().add(this.v.set(Math.cos(t) * q, 0, Math.sin(t) * q)), dir: new THREE.Vector3(Math.sin(yaw + j) * Math.cos(e), -Math.sin(e), Math.cos(yaw + j) * Math.cos(e)) }); }
    this.fire.push({ w, d, p: a.p, t: d.eta, said: 9, shots: W, A, type, by: w.id, n: 0, all: n, out: 0, gap }); this.g.audio.lock(); this.g.hud.hint(`${w.name}: ${n} ${n % 10 === 1 && n % 100 !== 11 ? 'снаряд' : n % 10 > 1 && n % 10 < 5 && (n % 100 < 10 || n % 100 > 20) ? 'снаряда' : 'снарядов'}. Отойди метров на ${Math.round(w.far + (A.n ? 0 : v.artR))}`, 2.6); return true;
  }

  /** Залпы в пути: слышно выстрелы вдали, потом свист, потом прилёт. */
  volley(dt) {
    const { g } = this;
    for (let i = this.fire.length - 1; i >= 0; i--) {
      const b = this.fire[i]; b.t -= dt;
      if (b.d.rods) {
        const D = b.d.rods, s = Math.ceil(b.t); if (s < b.said && s > 0) { b.said = s; g.hud.hint(s >= 5 ? `Цель отмечена. Отойди метров на ${b.w.far}` : `${b.w.name}: ${s}`, 1.3); }
        while (b.n < D.groups && b.t < -b.n * D.gap) { const a = b.n++ * 2.4, r = D.r * Math.sqrt(b.n / D.groups) * 0.8, at = this.v.copy(b.p).add(this.w.set(Math.cos(a) * r, 0, Math.sin(a) * r)).clone(); for (let k = 0; k < D.n; k++) { const q = at.clone().add(this.w.set(rr(-4, 4), 0, rr(-4, 4))), dir = new THREE.Vector3(rr(-0.06, 0.02), -1, rr(-0.03, 0.05)).normalize(); this.shells.push({ by: b.w.id, kind: 'rod', p: q.addScaledVector(dir, -520 - k * 70), v: dir.multiplyScalar(1500), t: 0 }); } g.audio.tear(at); }
        if (b.n >= D.groups) this.fire.splice(i, 1); continue;
      }
      const A = b.A; while (b.out < b.all && b.t < b.d.eta - 0.2 - b.out * b.gap) { b.out++; g.audio.battery(b.p, A.jet); }
      const fly = Math.min(1.7, 480 / A.v); let left = 0;
      for (const s of b.shots) { if (s.gone) continue; left++; if (b.t + s.t > fly) continue; s.gone = true; this.shells.push({ kind: A.jet ? 'grad' : 'shell', p: s.to.clone().addScaledVector(s.dir, -A.v * fly), v: s.dir.clone().multiplyScalar(A.v), t: 0, cal: A.cal, kg: A.kg, type: b.type, jet: A.jet, to: s.to, by: b.by }); g.audio.incoming(s.to, fly, A.cal); }
      if (!left) this.fire.splice(i, 1);
    }
    for (let i = this.jets.length - 1; i >= 0; i--) { const j = this.jets[i]; j.t -= dt; const s = -j.t * PLANE; if (s < -900) continue; if (!j.m) { j.m = this.model('jet').clone(); j.m.scale.setScalar(1.5); g.scene.add(j.m); } j.m.position.copy(j.p).addScaledVector(j.h, s); j.m.position.y = 150 + Math.max(0, s) * 0.12; j.m.lookAt(this.v.copy(j.m.position).sub(j.h)); if (s > 800) { g.scene.remove(j.m); this.jets.splice(i, 1); } }
  }
  flyby(p, h, t) { this.jets.push({ p: p.clone(), h: h.clone(), t }); }

  /** Снаряд прилетел. cal — его сила, type — чем начинён. */
  land(q) {
    const { g } = this, { p, dir, n, cal: k, type } = q, { fx, audio } = g;
    if (type === 'smoke') { audio.impact([p.x, p.y, p.z], 40000, 'metal'); for (let i = 0; i < 16; i++) { const a = R1() * 6.283, s = rr(1, 6), w = rr(0.66, 0.8); fx.add(p.x, p.y + 0.4, p.z, Math.cos(a) * s, rr(0.6, 3), Math.sin(a) * s, { wait: i * 0.25, life: rr(16, 30), s0: 0.6, s1: rr(4, 7.5), c: [w, w, w * 1.01], a: 0.5, drag: 1.1, lift: 0.05, swirl: 0.8 }); } return; }
    if (type === 'tos') { fx.cloud(p.x, p.y + 1, p.z, 2.2 * k); g.after.later(0.18, () => { fx.fireball(p.x, p.y + 1, p.z, 2.5 * k); g.detonate(p, dir, n, 'odab', { hit: q.inside, size: k }); g.env.mark(p.x, p.z, 11 * k, 0, 0.85); }); return; }
    if (k < 0.45) { const s = k / 0.34; g.detonate(p, dir, n, 'shell', { hit: q.inside, size: s, kg: q.kg }); if (this.comets.length < 24) for (let i = 0; i < 3; i++) this.comet(p, 1, rr(8, 20)); return; }
    this.blow(p, dir, n, k, q.inside, 'kab', true, q.kg);
  }

  /** Кассетный или зажигательный снаряд раскрывается над целью. */
  open(s, dir) {
    const { g } = this, o = s.p, burn = s.type === 'burn', n = Math.round((burn ? 11 : 8) * (0.5 + s.cal) * clamp(g.fx.mult, 0.7, 1)), r = burn ? 7 : 6; g.fx.explosion(o.x, o.y, o.z, 0, 0, 0, 0.5, 0.2); g.audio.explosion([o.x, o.y, o.z], 0.5);
    for (let i = 0; i < n && this.shells.length < 200; i++) { const a = i * 2.4 + rr(-0.5, 0.5), q = Math.sqrt((i + 0.5) / n) * r; this.shells.push(burn ? { by: s.by, kind: 'star', p: o.clone(), v: new THREE.Vector3(Math.cos(a) * q * 0.55 + dir.x * 2, rr(-9, -5), Math.sin(a) * q * 0.55 + dir.z * 2), t: 0, next: 0 } : { by: s.by, kind: 'bit', p: o.clone(), v: dir.clone().multiplyScalar(120 * rr(0.7, 1.1)).add(this.v.set(Math.cos(a) * q * 2.4, 0, Math.sin(a) * q * 2.4)), t: 0 }); }
  }

  /** Дымящий кусок по дуге. n — от какой стены он отлетает. */
  comet(p, k, s, n = null) { if (this.comets.length >= 60) return; const t = n && Math.hypot(n.x, n.z) > 0.4 ? Math.atan2(n.z, n.x) + rr(-1.1, 1.1) : R1() * 6.28, up = rr(n ? 0.15 : 0.5, 1.25); this.comets.push({ p: p.clone(), v: new THREE.Vector3(Math.cos(t) * Math.cos(up) * s, Math.sin(up) * s, Math.sin(t) * Math.cos(up) * s), t: 0, next: 0, hot: R1() < 0.5 ? 0.95 : 0.3, s: rr(0.05, 0.14) * k }); }

  get eta() { return this.list.length ? Math.max(0, Math.min(...this.list.map((b) => b.t))) : 0; }

  update(dt, active) {
    const { g } = this;
    const a = active ? this.aim() : null; this.spot.visible = !!a; if (a) { this.spot.position.copy(a.p).addScaledVector(a.n, 0.03); this.spot.scale.setScalar(0.10 + a.t * 0.006); this.range = a.t; }
    if (dt <= 0) return; this.volley(dt);
    for (let i = this.list.length - 1; i >= 0; i--) {
      const b = this.list[i], { d, w } = b, was = b.t; b.t -= dt;
      const s = Math.ceil(b.t); if (s < b.said && s > 0) { b.said = s; g.hud.hint(s >= 4 ? `Цель отмечена. Отойди метров на ${w.far}` : `${w.name}: ${s}`, 1.3); }
      if (d.way === 'plane') { if (this.pass(b)) this.list.splice(i, 1); continue; }
      const lead = d.way === 'ballistic' ? 0.5 : d.low ? 3.4 : 1.5; if (was > lead && b.t <= lead && !b.quiet && !d.buzz) g.audio.howl(b.target, lead); // ракета быстрее звука: слышно её только в последний миг
      if (b.t > (d.way === 'ballistic' ? 1.4 : d.low ? (d.buzz ? 8.8 : 7) : 2.2)) continue;
      if (!b.mesh) { b.mesh = this.model(d.model).clone(); b.mesh.scale.setScalar(d.scale); g.scene.add(b.mesh); b.p = b.target.clone().addScaledVector(b.dir, -d.v * b.t); b.fall = b.dir.clone(); b.flat = new THREE.Vector3(b.dir.x, 0, b.dir.z).normalize(); b.mesh.lookAt(this.v.copy(b.mesh.position).sub(b.dir)); }
      if (d.buzz) (b.hum ??= g.audio.engine(d.buzz))?.at(b.p, dt);
      if (d.cluster && b.t * d.v < d.cluster.high) { this.list.splice(i, 1); g.scene.remove(b.mesh); this.scatter(b); continue; }
      if (d.low) { // крылатая: идёт ровно над крышами, у цели ныряет
        const s = d.v * b.t, k = clamp((s - d.low + 12) / 24, 0, 1); b.dir = b.fall.clone().lerp(b.flat, k).normalize(); if (s > d.low) b.p.copy(b.target).addScaledVector(b.fall, -d.low).addScaledVector(b.flat, d.low - s); else if (!b.dived) { b.dived = true; b.p.copy(b.target).addScaledVector(b.fall, -s); } else if (b.t > 0.05) b.dir.copy(b.target).sub(b.p).normalize();
        b.mesh.lookAt(this.v.copy(b.mesh.position).sub(b.dir)); if (d.buzz) b.mesh.rotateZ(Math.sin(b.t * 2.3) * 0.08);
      }
      const step = Math.min(d.v * dt, 45), h = this.cast(b.p, b.dir, step + 0.3);
      if (d.motor || d.way === 'ballistic') for (let q = 0; q < step; q += 3) { const o = this.v.copy(b.p).addScaledVector(b.dir, q); if (d.motor) g.fx.trail(o.x, o.y, o.z, b.dir.x * 9, b.dir.y * 9, b.dir.z * 9, true); else g.fx.add(o.x, o.y, o.z, b.dir.x * 14, b.dir.y * 14, b.dir.z * 14, { life: rr(0.5, 1.1), s0: 0.5, s1: 1.6, c: [0.5, 0.49, 0.47], a: 0.22, drag: 2, lift: 0 }); }
      if (!h) { g.throughGlass(b.p, this.v.copy(b.p).addScaledVector(b.dir, step)); b.p.addScaledVector(b.dir, step); b.mesh.position.copy(b.p); b.mesh.rotateZ(Math.sin(b.t * 5) * 0.01); if (b.t < -1.5) { this.list.splice(i, 1); g.scene.remove(b.mesh); b.hum?.stop(); } continue; }
      b.p.addScaledVector(b.dir, h.timeOfImpact); this.list.splice(i, 1); g.scene.remove(b.mesh); b.hum?.stop(); this.hit(b, h);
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
      const f = b.shot++ / (S.n - 1) - 0.5, a = R1() * 6.28, r = Math.sqrt(R1()) * S.r, side = new THREE.Vector3(-h.z, 0, h.x), to = b.target.clone().addScaledVector(side, (S.line || 0) * f + Math.cos(a) * r), from = p.clone().addScaledVector(side, S.kind !== 'gsh' ? (b.shot % 2 ? 3.7 : -3.7) : 0); to.y += Math.sin(a) * r * 0.7; from.y -= 1;
      this.shells.push({ by: b.w.id, kind: S.kind, p: from, v: to.sub(from).normalize().multiplyScalar(S.v), t: 0 }); if (S.kind !== 'gsh') g.audio.launch(from, 0.5); else if (b.shot % 3 === 1) g.audio.gun(from);
    }
    return false;
  }

  /** Кассета раскрылась: боевые элементы расходятся и накрывают площадь. */
  scatter(b) {
    const { g } = this, { n, r, v } = b.d.cluster, T = b.t * b.d.v / v, o = b.p, N = Math.round(n * clamp(g.fx.mult, 0.7, 1)); g.fx.explosion(o.x, o.y, o.z, 0, -0.3, 0, 0.7, 0.3); g.audio.explosion([o.x, o.y, o.z], 0.6);
    const X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3().crossVectors(X, b.dir).normalize(); X.crossVectors(b.dir, Z);
    for (let i = 0; i < N; i++) { const a = i * 2.4 + rr(-0.5, 0.5), q = Math.sqrt((i + 0.5) / N) * r / T; this.shells.push({ by: b.w.id, next: 0, kind: b.d.cluster.kind || 'bit', p: o.clone(), v: b.dir.clone().multiplyScalar(v * rr(0.62, 1.1)).addScaledVector(X, Math.cos(a) * q).addScaledVector(Z, Math.sin(a) * q), t: 0 }); }
  }

  /** Мелкие снаряды в воздухе. Рвутся по одному за кадр, чтобы залп не подвесил телефон. */
  fly(dt) {
    const { g, shells: N, queue: Q } = this, count = {}; this.pause = (this.pause || 0) - dt;
    for (let i = N.length - 1; i >= 0; i--) {
      const s = N[i], l = s.v.length(), dir = this.w.copy(s.v).divideScalar(l), step = l * dt, h = this.cast(s.p, dir, step + 0.1); s.t += dt; if (s.kind === 'bit') s.v.y -= 9.81 * dt; if (s.kind === 'star') { s.v.x *= 1 - dt * 0.6; s.v.z *= 1 - dt * 0.6; if ((s.next -= dt) <= 0) { s.next = 0.05; g.fx.add(s.p.x, s.p.y, s.p.z, rr(-0.5, 0.5), rr(0, 1), rr(-0.5, 0.5), { life: rr(0.9, 1.9), s0: 0.16, s1: rr(0.4, 0.8), c: [0.72, 0.71, 0.70], a: 0.3, t: 1.25, cool: 6, drag: 2, lift: 0.5 }); g.fx.sparks(s.p.x, s.p.y, s.p.z, 2, { speed: 2.4, size: 0.02, life: 0.7, temp: 1.2 }); } }
      if (s.type === 'bits' || s.type === 'burn') { if (s.p.y - s.to.y < (s.type === 'burn' ? 26 : 34) || h) { this.open(s, dir.clone()); N[i] = N[N.length - 1]; N.pop(); continue; } }
      if (h) { s.p.addScaledVector(dir, Math.max(0, h.timeOfImpact - 0.03)); Q.push({ by: s.by, kind: s.kind, cal: s.cal, type: s.type, p: s.p, dir: dir.clone(), n: { x: h.normal.x, y: h.normal.y, z: h.normal.z }, car: g.env.cars.byHandle.get(h.collider.handle), inside: !!g.D.byCollider.get(h.collider.handle) }); }
      if (h || s.t > (s.kind === 'star' ? 9 : 4) || s.p.y < -4) { N[i] = N[N.length - 1]; N.pop(); continue; }
      if (s.kind === 'grad') g.fx.add(s.p.x, s.p.y, s.p.z, dir.x * 6, dir.y * 6, dir.z * 6, { life: rr(0.5, 1.1), s0: 0.14, s1: 0.6, c: [0.5, 0.49, 0.47], a: 0.2, drag: 2 }); if (s.kind === 'rod') for (let q = 0; q < step; q += 7) g.fx.add(s.p.x + dir.x * q, s.p.y + dir.y * q, s.p.z + dir.z * q, rr(-1, 1), rr(-1, 1), rr(-1, 1), { life: rr(0.5, 1.5), s0: 0.5, s1: rr(1.1, 2.2), c: [0.5, 0.44, 0.40], a: 0.34, t: 1.3, cool: 6, drag: 2, lift: 0.3 }); if (s.kind === 's8' || s.kind === 's13') { g.fx.trail(s.p.x, s.p.y, s.p.z, dir.x * 8, dir.y * 8, dir.z * 8, s.t < 0.7); } s.p.addScaledVector(dir, step);
    }
    for (const s of N) { const I = this.pool(s.kind), i = count[s.kind] = (count[s.kind] ?? -1) + 1; if (i < 64) I.setMatrixAt(i, this.m.lookAt(this.w.set(0, 0, 0), this.v.copy(s.v), UP).setPosition(s.p)); } // lookAt: нос по -Z
    for (const k in this.pools) { const I = this.pools[k]; I.count = Math.min(64, (count[k] ?? -1) + 1); I.instanceMatrix.needsUpdate = true; }
    // залп разносим по кадрам: следующий взрыв ждёт, пока разберётся предыдущий
    for (let left = Q.length > 14 || Q[0]?.kind === 'gsh' ? 2 : 1; left > 0 && Q.length; left--) {
      const q = Q[0], heavy = q.kind === 'shell' || q.kind === 'grad' || q.kind === 'rod'; if (heavy && (g.D.queue.length > 36 || g.D.dirtyEls.size > 20) && this.pause > -0.9) break; Q.shift(); if (q.by) g.cause(q.by); if (heavy) { this.pause = 0; left = 0; }
      if (q.kind === 'star') { if (R1() < 0.8) g.fire.spot(q.p.x, q.p.y + 0.3, q.p.z, rr(0.25, 0.45), rr(9, 20), 0.7, true); g.fire.blast([q.p.x, q.p.y, q.p.z], 2, 0.5); g.fx.sparks(q.p.x, q.p.y, q.p.z, 14, { dir: [0, 0.6, 0], speed: 6, temp: 1.2, life: 0.9 }); }
      else if (q.kind === 'rod') { const P = [q.p.x, q.p.y, q.p.z], path = q.inside ? g.D.pierce(P, [q.dir.x, q.dir.y, q.dir.z], { R: 0.8, reach: 40, layers: 14 }) : [], far = path.at(-1); g.fx.fireball(q.p.x, q.p.y + 0.5, q.p.z, 0.8); this.blow(q.p, q.dir, q.n, 0.42, q.inside, 'kab', true); if (far && far.d > 6) g.after.later(0.12, () => this.blow(new THREE.Vector3(...far.p), q.dir, q.n, 0.5, true, 'deep', true)); }
      else if (q.cal) this.land(q); else g.detonate(q.p, q.dir, q.n, q.kind, { hit: q.inside });
      if (q.car && R1() < 0.4) { q.car.tank = Math.min(q.car.tank, rr(3, 10)); g.fire.car(q.car, 0.4); }
    }
  }
  pool(kind) {
    if (this.pools[kind]) return this.pools[kind]; const glow = { gsh: [9, 4.2, 1.3], star: [14, 9, 5], rod: [22, 12, 7] }[kind], geo = MODELS[kind === 'gsh' ? 'tracer' : kind](), mat = glow ? new THREE.MeshBasicMaterial({ color: new THREE.Color(...glow) }) : new THREE.MeshStandardMaterial({ color: 0x565c50, roughness: 0.5, metalness: 0.3 });
    const I = this.pools[kind] = new THREE.InstancedMesh(geo, mat, 64); I.frustumCulled = false; I.count = 0; this.g.scene.add(I); return I;
  }

  /** Касание. С замедлением бомба прошивает несколько перекрытий и рвётся внутри. */
  hit(b, h) {
    const { g } = this, D = g.D; g.cause(b.w.id); const cell = D.byCollider.get(h.collider.handle), d = [b.dir.x, b.dir.y, b.dir.z], n = { x: h.normal.x, y: h.normal.y, z: h.normal.z }, { size: k, blast: id } = b.d;
    if (id === 'odab' || b.d.mist) { this.cloud(b, n, !!cell?.el); return; }
    if (!b.lag || !cell?.el) { this.blow(b.p, b.dir, n, k, !!cell?.el, id, !!b.line, b.d.kg); return; }
    const deep = b.lag === 2, path = D.pierce([b.p.x, b.p.y, b.p.z], d, { R: deep ? 0.7 : 0.55, reach: deep ? 26 : 9, layers: deep ? 12 : 4 }), goal = deep ? (b.p.y - 0.7) / Math.max(0.2, -d[1]) : 5.2 * k; let q = b.p.clone().addScaledVector(b.dir, goal); const last = path.at(-1);
    if (!deep && last && !last.obj && last.d < goal + 0.6) q = new THREE.Vector3(...last.p).addScaledVector(b.dir, -0.6);
    if (q.y < 0.7) { const back = (0.7 - q.y) / Math.max(0.2, -b.dir.y); q.addScaledVector(b.dir, -back); }
    g.audio.impact([b.p.x, b.p.y, b.p.z], 90000, 'concrete'); g.player.shake(0.35); g.fx.dust(b.p.x, b.p.y, b.p.z, -d[0] * 6, 4, -d[2] * 6, 2, undefined, true);
    g.after.later(0.11, () => this.blow(q, b.dir, n, k, true, id, !!b.line, b.d.kg));
  }

  /** Объёмный взрыв: бомба распыляет облако, через треть секунды оно вспыхивает целиком. */
  cloud(b, n, inside) {
    const { g } = this, q = b.p.clone().addScaledVector(b.dir, -1.6), k = b.d.size; g.fx.cloud(q.x, q.y, q.z, 3 * k); g.audio.impact([q.x, q.y, q.z], 60000, 'metal'); g.player.shake(0.2);
    g.after.later(0.34, () => { g.fx.fireball(q.x, q.y + 0.5, q.z, 2.6 * k); g.fx.rise = plume(b.d.kg || 480); g.fx.bomb(q.x, q.y, q.z, 0.75 * girth(b.d.kg || 480), !inside); if (b.d.mist) { this.blow(q, b.dir, n, 1, inside, b.d.blast, false, b.d.kg); return; } g.detonate(q, b.dir, n, 'odab', { hit: inside, size: k, kg: b.d.kg }); if (q.y < 4) for (const [ch, r, a] of [[0, 12, 0.9], [1, 16, 0.35]]) g.env.mark(q.x, q.z, r * k, ch, a); g.hold = 0.5; });
  }

  /** Тяжёлый взрыв. many — один из многих в залпе: без замедления времени и с меньшим количеством мелочи. */
  blow(p, dir, n, k, inside, id = 'kab', many = false, kg = 200 * k ** 3) { // kg — сколько взрывчатки: от неё размер шара, гриба и высота дыма
    const { g } = this, { fx, rubble: Q, env } = g, low = p.y < 2.6;
    if (!BLAST[id].bomb) { g.detonate(p, dir, n, id, { hit: inside, size: k, kg }); return; } // боевая часть в несколько килограммов: без гриба и воронки на полдвора
    fx.rise = plume(kg); fx.bomb(p.x, p.y, p.z, girth(kg), !inside); const size = k; if (BLAST[id]?.own) k = clamp((kg / 200) ** (1 / 3), 0.6, 2.2);
    g.detonate(p, dir, n, id, { hit: inside, size: BLAST[id]?.own ? 1 : size, kg });
    // воронка: в землю уходит до трёх метров, грунт вылетает столбом
    const cr = (id === 'deep' ? 3.6 : inside ? 2.1 : 3.3) * k, c = low && env.crater(p.x, p.z, cr);
    if (c) {
      if (R1() < 0.4) g.wells.add(p.x, p.z, cr * 0.8); g.soil(p.x, p.z, cr);
    }
    for (const [ch, r, q] of [[0, 6.5, 0.8], [1, 19, 0.5]]) env.mark(p.x, p.z, r * k, ch, q);
    if (this.comets.length < 60) for (let i = Math.round((many ? 9 : 20) * k); i > 0; i--) {
      const t = R1() * 6.28, s = rr(9, 27) * k ** 0.5, up = rr(0.5, 1.25), v = new THREE.Vector3(Math.cos(t) * Math.cos(up) * s, Math.sin(up) * s, Math.sin(t) * Math.cos(up) * s), e = rr(0.05, 0.2);
      this.comets.push({ p: p.clone(), v, t: 0, next: 0, hot: R1() < 0.5 ? 0.95 : 0.3, s: e }); Q.spawn('concrete', p.x, p.y, p.z, v.x, v.y, v.z, e * 2);
    }
    const o = [p.x, p.y + 1, p.z], up = [0, 9, 0]; // всё лёгкое взлетает и потом долго опускается
    if (many) { Q.papers(o, 14, [0, 10, 0]); Q.wool(o, 22, up, { spread: 2, fan: 8, size: 0.2 }); Q.rods(o, 7, [0, 8, 0], 1.6); Q.unsettle(p.x, p.y, p.z, 12 * k, 8 * k); return; }
    const m = Math.min(1.3, k * k), N = (n) => Math.round(n * m);
    Q.papers(o, N(60), [0, 10, 0]); Q.wool(o, N(70), up, { spread: 3 * k, fan: 9 * k, size: 0.2 }); Q.rods(o, N(26), [0, 8, 0], 2.5 * k); Q.feathers(o, N(50), [0, 8, 0]);
    Q.curls(o, N(24), up, L.WALLPAPER_A, 0xe8dcc0, 0.3, 3, 8);
    Q.unsettle(p.x, p.y, p.z, 15 * k, 9 * k);
    if (!many && k > 0.6) g.hold = 0.18; // доля секунды, когда время словно вязнет: видно, как раскрывается взрыв
  }

  clear() { for (const b of this.list) { b.hum?.stop(); if (b.mesh) this.g.scene.remove(b.mesh); } for (const j of this.jets) if (j.m) this.g.scene.remove(j.m); this.fire.length = this.jets.length = this.list.length = this.comets.length = this.shells.length = this.queue.length = 0; for (const k in this.pools) this.pools[k].count = 0; this.spot.visible = false; }
}
