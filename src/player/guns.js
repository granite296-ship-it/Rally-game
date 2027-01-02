// Стрельба из ручного оружия: пули, картечь, гранаты из рук, пуск ракет. Что у какого ствола — поле gun в arsenal.js.

import * as THREE from 'three';
import { clamp } from '../core/math.js';
import { L } from '../world/layers.js';
import { HOLD } from './arms.js';

const R1 = Math.random, rr = (a, b) => a + (b - a) * R1();
const UP = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1), ZERO = new THREE.Matrix4().makeScale(0, 0, 0), TRACERS = 40, THROWN = 24, HOLES = 240;

// v — с какой скоростью летит, t — замедление, hit — срабатывает от удара
const TOSS = { f1: { v: 17, t: 3.5 }, molotov: { v: 14, t: 9, hit: true }, rgd5: { v: 18, t: 3.5 }, rgo: { v: 17, t: 9, hit: true }, rkg3: { v: 13, t: 9, hit: true }, rdg2: { v: 15, t: 2 }, an14: { v: 13, t: 2 } };

export class Guns {
  constructor(game) {
    this.g = game; this.streaks = []; this.gobs = []; this.thrown = []; this.n = 0; this.v = new THREE.Vector3(); this.w = new THREE.Vector3(); this.m = new THREE.Matrix4();
    const I = this.im = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.016, 0.006, 1, 5).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 4.6, 1.5) }), TRACERS); I.frustumCulled = false; I.count = 0; game.scene.add(I);
    const H = this.holes = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({ map: this.pock(), transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), HOLES); H.frustumCulled = false; H.receiveShadow = true; H.count = 0; game.scene.add(H); this.marks = []; this.next = 0; this.sweep = 0; this.q = new THREE.Quaternion(); this.q2 = new THREE.Quaternion();
    this.ray = new game.physics.R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
  }

  /** Картинка пулевой выбоины: тёмное отверстие, вокруг отколотая штукатурка и трещинки. */
  pock() {
    const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'), blob = (r, k, color) => { g.fillStyle = color; g.beginPath(); for (let i = 0; i < 22; i++) { const a = (i / 22) * 6.283, q = r * (1 - k + R1() * k * 2); g.lineTo(64 + Math.cos(a) * q, 64 + Math.sin(a) * q); } g.fill(); };
    g.strokeStyle = 'rgba(40,38,34,.55)'; for (let i = 0; i < 7; i++) { let a = R1() * 6.283, x = 64, y = 64; g.lineWidth = 1.4; g.beginPath(); g.moveTo(x, y); for (let j = 0; j < 5; j++) { a += rr(-0.5, 0.5); x += Math.cos(a) * 11; y += Math.sin(a) * 11; g.lineTo(x, y); } g.stroke(); }
    blob(38, 0.22, 'rgba(96,92,84,.9)'); blob(33, 0.2, 'rgba(176,170,158,.95)'); blob(22, 0.25, 'rgba(120,115,106,1)'); blob(13, 0.2, 'rgba(26,24,22,1)'); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  }
  /** Оставить выбоину на ячейке c. Отвалится кусок — пропадёт и она. */
  pit(p, n, size, c) {
    const i = this.next; this.next = (i + 1) % HOLES; this.marks[i] = c; this.q.setFromUnitVectors(Z, this.v.set(...n)).multiply(this.q2.setFromAxisAngle(Z, R1() * 6.283));
    this.m.compose(this.w.copy(p).addScaledVector(this.v, 0.004), this.q, this.v.set(size, size, 1)); this.holes.setMatrixAt(i, this.m); this.holes.count = Math.max(this.holes.count, i + 1); this.holes.instanceMatrix.needsUpdate = true;
  }

  cast(o, d, len) {
    const r = this.ray; Object.assign(r.origin, { x: o.x, y: o.y, z: o.z }); Object.assign(r.dir, { x: d.x, y: d.y, z: d.z });
    return this.g.world.castRayAndGetNormal(r, len, true, undefined, undefined, undefined, this.g.player.body);
  }

  /** Нажали на спуск. */
  fire(w) {
    const { g } = this, G = w.gun, cam = g.camera, C = g.rpg.cfg, P = g.player, aim = g.rpg.aim > 0.6, dir = cam.getWorldDirection(new THREE.Vector3()), eye = cam.getWorldPosition(new THREE.Vector3()), from = g.rpg.muzzle(new THREE.Vector3());
    const X = new THREE.Vector3().crossVectors(dir, UP).normalize(), Y = new THREE.Vector3().crossVectors(X, dir), cone = (s) => { const a = R1() * 6.283, r = Math.sqrt(R1()) * s; return dir.clone().addScaledVector(X, Math.cos(a) * r).addScaledVector(Y, Math.sin(a) * r).normalize(); };
    const s = (G.spread * (aim ? 0.14 : 1) + Math.min(0.02, P.speed * 0.0022)) * C.spread;
    if (G.flame || G.foam) { this.spray(w, eye, from, cone(s)); P.recoil(G.kick * C.recoil * rr(0.5, 1), 0); return true; }
    if (G.shot) { if (!this.launch(w, eye, from, cone(s))) return false; } else {
      for (let i = G.pellets || 1; i > 0; i--) this.bullet(eye, from, G.pellets ? cone(G.fan + s) : cone(s), G, i === 1);
      const d = this.v.copy(dir).multiplyScalar(5); for (let i = G.dmg > 5 ? 9 : 2; i > 0; i--) g.fx.add(from.x, from.y, from.z, d.x * rr(0.2, 1.4) + rr(-0.5, 0.5), d.y * rr(0.2, 1.4) + rr(-0.3, 0.6), d.z * rr(0.2, 1.4) + rr(-0.5, 0.5), { life: rr(0.3, 0.9), s0: 0.03, s1: rr(0.14, 0.34) * (G.dmg > 5 ? 2.4 : 1), c: [0.6, 0.6, 0.6], a: 0.16, drag: 5, lift: 0.3 });
      const port = g.rpg.item(g.rpg.round).userData.port; // гильза
      if (port) { const p = g.rpg.view.localToWorld(this.w.set(...port)), q = rr(1.6, 2.8), big = G.dmg > 5 ? 2 : G.pellets && !G.brass ? 1.6 : 1; g.rubble.emit('piece', p.x + X.x * 0.16 + dir.x * 0.3, p.y - 0.02, p.z + X.z * 0.16 + dir.z * 0.3, X.x * q + P.vel.x, rr(1.2, 2.2), X.z * q + P.vel.z, 0.0055 * big, 0.0055 * big, 0.026 * big, G.pellets && !G.brass ? [0.45, 0.05, 0.04] : [0.62, 0.42, 0.14], L.METAL, null, 20); }
    }
    g.audio.shot(G.snd, G.rate || 1, G.loud || 1); P.recoil(G.kick * C.recoil * rr(0.8, 1.2), rr(-0.35, 0.35) * G.kick * C.recoil); P.shake(Math.min(0.5, G.kick * 5) * C.recoil, 0.32); g.env.birds.scare({ x: eye.x, y: eye.y, z: eye.z }, 26);
    return true;
  }

  // ---------------------------------------------------------------- пуля
  /** Летит по прямой, пока хватает силы: стекло насквозь, тонкое насквозь, в толстом остаётся. */
  bullet(eye, from, d, G, show) {
    const { g } = this, { D, rubble: Q, fx, audio } = g, o = eye.clone(); let left = G.pierce || 1, dmg = G.dmg, first = 240;
    for (let n = 0; n < 6 && left > 0; n++) {
      const h = this.cast(o, d, 260), len = h ? h.timeOfImpact : 260, p = o.clone().addScaledVector(d, len); g.throughGlass(o, p); if (n === 0) first = len; if (!h) break;
      const N = [h.normal.x, h.normal.y, h.normal.z], P = [p.x, p.y, p.z], c = D.byCollider.get(h.collider.handle), far = len > 45; let thick = 0.4; left--; if (!c) g.city.poke(h.collider.handle);
      if (c?.el) {
        const el = c.el, b = el.building, q = c.cluster ? c.cluster.toRest(P) : b.toRest(P), front = el.toLocal(q)[2] > 0, layer = front ? el.front : el.back, tint = (front ? el.tint : el.tint2) ?? 0xffffff; thick = el.t;
        g.views.get(b).volume.burn(q, rr(0.13, 0.2) * (dmg > 5 ? 2.2 : 1), 1, 1); c.wear = (c.wear || 0) + dmg;
        Q.flakes({ pos: P, vel: N.map((v) => v * 2.6), spread: 0.03, count: far ? 2 : 4, layer, tint, size: 0.03, fan: 1.6 }); Q.burst({ pos: P, vel: N.map((v) => v * 2), spread: 0.04, count: far ? 1 : 3, kind: el.reinf ? 'concrete' : 'brick', size: 0.022, fan: 1.6 });
        for (let i = 0; i < 2; i++) fx.add(...P, N[0] * rr(0.6, 2.4) + rr(-0.5, 0.5), N[1] * rr(0.6, 2.4) + rr(0, 0.6), N[2] * rr(0.6, 2.4) + rr(-0.5, 0.5), { life: rr(0.5, 1.3), s0: 0.04, s1: rr(0.22, 0.5), c: [0.62, 0.59, 0.54], a: 0.34, drag: 4, lift: -0.02 });
        if (!c.cluster) this.pit(p, N, rr(0.07, 0.12) * (dmg > 5 ? 2.6 : dmg > 2.5 ? 1.5 : 1), c);
        // каждая пуля понемногу крошит: очередь в одно место прогрызает дыру, крупный калибр берёт сразу
        const need = el.soft || el.t < 0.13 ? 9 : 24; if (c.wear >= need || dmg > 10) { c.wear = 0; D.explode(P, [d.x, d.y, d.z], { R: dmg > 10 ? 0.42 : 0.33, jet: 0.06, glass: 0.6, decor: 0.25, push: 0.12, bias: 2.2, props: 0.3 }); }
        if (!far) audio.impact(P, 900, 'concrete');
      } else if (c?.isProp) {
        thick = 0.05; if (c.metal) { fx.sparks(...P, 6, { dir: N.map((v) => v * 0.7), speed: 6, size: 0.010, life: 0.4 }); audio.clang(P, 0.3); } else Q.flakes({ pos: P, vel: N.map((v) => v * 2), spread: 0.03, count: 4, layer: L.WOOD, tint: 0xc9a274, size: 0.035, fan: 1.6 });
        if (c.door) { const k = D.doors.shot(c, P, [d.x, d.y, d.z], dmg); if (k === 'lock') g.hud.hint('Замок отстрелен', 1.5); if (c.door.iron && dmg < 2.5) left = 0; } else {
        const top = c.boom ? 1.5 : 5 + Math.min(14, c.m * 0.12), was = c.wear || 0, back = [p.x - d.x, p.y - d.y, p.z - d.z]; c.wear = was + dmg;
        if (c.wear > top || (c.boom && c.wear > 1.5)) { c.wear = top * 0.45; D.furniture.hurt(c, P, 0.8, { hole: true, vel: [d.x * 2, 0.6, d.z * 2] }); } else if (Math.floor((was * 2.5) / top) < Math.floor((c.wear * 2.5) / top)) D.furniture.hurt(c, P, 0.3, { hole: true, calm: true, vel: [d.x * 1.5, 0.4, d.z * 1.5] }); else if (!c.dormant) D.freeProp(c), D.shove(c.body, c.m, back, Math.min(2, dmg * 3 / c.m)); else D.wakeProps(c.building, c.building.toRest(P), 0.5); }
      } else {
        const car = g.env.cars.byHandle.get(h.collider.handle), bit = Q.owned.get(h.collider.handle);
        if (bit) { thick = 0.05; bit.rb.applyImpulseAtPoint({ x: d.x * dmg * 2, y: d.y * dmg * 2 + 0.3, z: d.z * dmg * 2 }, { x: p.x, y: p.y, z: p.z }, true); Q.burst({ pos: P, vel: N.map((v) => v * 2), spread: 0.02, count: 2, kind: 'brick', size: 0.015, fan: 1.4 }); } else if (car) {
          const K = g.env.cars, q = K.local(car, P); K.dent(car, q, [d.x, d.y, d.z], dmg > 5 ? 0.35 : 0.16, dmg > 5 ? 0.07 : 0.018); fx.sparks(...P, 7, { dir: N.map((v) => v * 0.8), speed: 7, size: 0.011, life: 0.45 }); audio.clang(P, 0.35);
          car.shot = (car.shot || 0) + dmg; if (q[1] > 0.95 && R1() < 0.35 + dmg * 0.1) K.breakGlass(car, [d.x * 2, 0.4, d.z * 2]); if (car.shot > 46) { car.shot = 0; car.tank = Math.min(car.tank, rr(4, 12)); g.fire.car(car, 0.35); }
        } else if (g.war.byHandle.has(h.collider.handle)) { const T = g.war.byHandle.get(h.collider.handle); fx.sparks(...P, 9, { dir: N.map((v) => v * 0.8), speed: 9, size: 0.012, life: 0.45 }); audio.clang(P, 0.4); T.harm.strike(new THREE.Vector3(...P), d.clone(), 'bullet', T.K.info.heli ? dmg * 0.6 : dmg > 10 ? 1 : 0.15); g.war.hurt(T, T.K.info.heli ? dmg * 0.003 : dmg > 10 ? 0.008 : 0); break; }
        else if (g.env.street.byHandle.has(h.collider.handle)) { const it = g.env.street.byHandle.get(h.collider.handle); it.shot = (it.shot || 0) + dmg; Q.flakes({ pos: P, vel: N.map((v) => v * 2), spread: 0.03, count: 4, layer: L.CONCRETE, tint: 0xa89878, size: 0.03, fan: 1.6 }); if (it.shot > 14 && it.kind !== 'pole') g.env.street.smash(it, [p.x - d.x, p.y, p.z - d.z], 0.5); else if (dmg > 10) fx.sparks(...P, 8, { speed: 6 }); }
        else if (g.env.copse.byHandle.has(h.collider.handle)) { thick = 0.2; for (const s of [1, -1]) Q.flakes({ pos: P, vel: N.map((v) => v * 2.4), spread: 0.04, count: s > 0 ? 5 : 2, layer: L.WOOD, tint: s > 0 ? 0xcfae7c : 0x6a5a48, size: dmg > 5 ? 0.06 : 0.035, fan: 2, thick: 0.25 }); if (!far) audio.impact(P, 500, 'wood'); g.env.copse.shot(h.collider.handle, dmg, P, d); } else {
          const [a, q] = g.env.surface(p.x, p.z), hard = a > 90 || q > 90; if (!far || R1() < 0.5) for (let i = 0; i < (dmg > 5 ? 7 : 3); i++) fx.add(p.x, p.y + 0.03, p.z, N[0] + rr(-0.6, 0.6), rr(0.8, 3.4) * (dmg > 5 ? 1.7 : 1), N[2] + rr(-0.6, 0.6), { life: rr(0.5, 1.2), s0: 0.05, s1: rr(0.2, 0.5), c: hard ? [0.42, 0.41, 0.40] : [0.30, 0.24, 0.17], a: 0.4, drag: 4, lift: -0.4 });
          Q.burst({ pos: [p.x, p.y + 0.02, p.z], vel: [N[0] * 1.5, 2.2, N[2] * 1.5], spread: 0.03, count: 2, kind: 'concrete', size: 0.018, fan: 1 }); if (hard && R1() < 0.3) fx.sparks(...P, 3, { dir: [0, 0.8, 0], speed: 6, size: 0.010, life: 0.4 }); break;
        }
      }
      o.copy(p).addScaledVector(d, Math.min(1.2, thick / Math.max(0.3, Math.abs(d.x * N[0] + d.y * N[1] + d.z * N[2])) + 0.05)); dmg *= 0.7; if (left > 0) Q.burst({ pos: [o.x, o.y, o.z], vel: [d.x * 4, 0.6, d.z * 4], spread: 0.05, count: 5, kind: 'concrete', size: 0.03, fan: 1.5 });
    }
    if (show && (++this.n % 3 === 0 || G.dmg > 2.5) && this.streaks.length < TRACERS) { const to = eye.clone().addScaledVector(d, Math.min(first, 240)), v = to.sub(from), l = v.length(); if (l > 3) this.streaks.push({ p: from.clone(), d: v.divideScalar(l), l, s: 0 }); }
  }

  // ---------------------------------------------------------------- гранатомёты и ПТРК
  launch(w, eye, from, d) {
    const { g } = this, G = w.gun, R = g.rpg, C = R.cfg, o = { v0: G.v0 * (G.guide ? 1 : C.speed), vmax: (G.vmax || G.v0) * (G.guide ? 1 : C.speed), drop: G.guide || !C.drop ? 0 : 9.81, guide: G.guide, puff: w.id !== 'rg6' && !G.lob, spin: w.id === 'rg6' || G.lob ? 20 : 4, by: w.id, model: G.model };
    if (G.guide === 'top') { const a = g.strike.aim(); if (!a) { g.hud.hint('Наведи на цель: дом, машину или землю', 2); return false; } o.goal = a.p.clone(); o.far = a.t; d = d.clone(); d.y += 0.38; d.normalize(); g.hud.hint(`Цель захвачена, ${Math.round(a.t)} м`, 1.6); }
    const to = eye.clone().addScaledVector(d, 60); if (o.drop) to.y += 0.5 * 9.81 * (60 / o.v0) ** 2 * 0.22; R.send(G.shot, from, to.sub(from).normalize(), o);
    if (w.id !== 'rg6' && !G.lob) g.fx.backblast(eye.clone().addScaledVector(d, -0.7), d); else for (let i = 0; i < 6; i++) g.fx.add(from.x, from.y, from.z, d.x * rr(1, 7) + rr(-1, 1), d.y * rr(1, 7) + rr(-0.5, 1), d.z * rr(1, 7) + rr(-1, 1), { life: rr(0.5, 1.2), s0: 0.05, s1: rr(0.3, 0.6), c: [0.6, 0.59, 0.57], a: 0.25, t: i < 2 ? 0.6 : 0, cool: 20, drag: 5, lift: 0.2 });
    return true;
  }

  // ---------------------------------------------------------------- огнемёт и огнетушитель
  /** Струя: огнемёт бросает сгустки горящей смеси, огнетушитель — порошок. */
  spray(w, eye, from, d) {
    const { g } = this, foam = !!w.gun.foam, v = foam ? 15 : 27; this.hose = (this.hose || 0) + 1; if (this.hose % (foam ? 9 : 7) === 1) g.audio.shot('ignite', foam ? 2.1 : 1.15, foam ? 0.16 : 0.34);
    if (!foam) { if (this.gobs.length < 90) this.gobs.push({ p: from.clone(), v: d.clone().multiplyScalar(v * rr(0.92, 1.06)).add(this.v.set(0, 1.6, 0)), t: 0 }); return; }
    for (let i = 0; i < 2; i++) { const c = rr(0.82, 0.95), q = rr(0.7, 1.1) * v; g.fx.add(from.x, from.y, from.z, d.x * q + rr(-1, 1), d.y * q + rr(-0.7, 1), d.z * q + rr(-1, 1), { life: rr(0.9, 2.2), s0: 0.07, s1: rr(0.7, 1.5), c: [c, c, c * 0.98], a: 0.42, drag: 2.4, lift: -0.25, swirl: 0.8 }); }
    const h = this.cast(eye, d, 9), far = h ? h.timeOfImpact : 9; for (let t = 1; t < far + 0.6; t += 1.1) g.fire.chill(eye.x + d.x * t, eye.y + d.y * t, eye.z + d.z * t, 0.55 + t * 0.14, 0.11);
    if (h && R1() < 0.4) { const P = eye.clone().addScaledVector(d, far - 0.1), n = h.normal; for (let i = 0; i < 2; i++) { const c = rr(0.8, 0.95); g.fx.add(P.x, P.y, P.z, n.x * 2 + rr(-2, 2), n.y * 2 + rr(-1, 1.4), n.z * 2 + rr(-2, 2), { life: rr(1.4, 3.4), s0: 0.25, s1: rr(0.9, 1.9), c: [c, c, c], a: 0.3, drag: 2.6, lift: -0.15, swirl: 0.8 }); } }
  }
  /** Сгустки горящей смеси в полёте: падают, липнут ко всему, что встретили, и горят там. */
  gob(dt) {
    const L = this.gobs, { g } = this; for (let i = L.length - 1; i >= 0; i--) {
      const q = L[i]; q.t += dt; q.v.y -= 9.81 * dt; q.v.multiplyScalar(1 - dt * 0.35); const l = q.v.length(), d = this.w.copy(q.v).divideScalar(l), h = this.cast(q.p, d, l * dt + 0.06), step = h ? h.timeOfImpact : l * dt, to = this.v.copy(q.p).addScaledVector(d, step); g.throughGlass(q.p, to); q.p.copy(to);
      const s = 0.10 + q.t * 0.5; g.fx.add(q.p.x, q.p.y, q.p.z, q.v.x * 0.35, q.v.y * 0.35 + 0.6, q.v.z * 0.35, { life: rr(0.3, 0.6), s0: s, s1: s * 2.2 + 0.2, c: [0.05, 0.04, 0.03], a: 0.85, t: 1.15, cool: 2.6, drag: 3, lift: 2 });
      if (!h && q.t < 3 && q.p.y > -4) continue; L[i] = L[L.length - 1]; L.pop(); if (!h) continue;
      const P = [q.p.x, q.p.y, q.p.z], n = h.normal; g.cause('lpo'); this.drip = (this.drip || 0) + 1; if (this.drip % 4 === 0) g.fire.spot(P[0] + n.x * 0.25, P[1] + 0.25, P[2] + n.z * 0.25, rr(0.25, 0.5), rr(12, 24), 0.8, true); if (this.drip % 5 === 0) g.fire.blast(P, 1.5, 0.35, { n: 1 });
      if (this.drip % 3 === 0) for (const [b, v] of g.city.near(P, 1)) v.volume.burn(b.toRest(P), rr(0.4, 0.8), 0.45); if (P[1] < 0.5 && this.drip % 6 === 0) g.env.mark(P[0], P[2], 0.8, 0, 0.5); const c = g.env.cars.byHandle.get(h.collider.handle); if (c && R1() < 0.2) { c.tank = Math.min(c.tank, rr(5, 14)); g.fire.car(c, 0.5); } const f = g.D.byCollider.get(h.collider.handle); if (f?.isProp) g.fire.prop(f, 0.5);
    }
  }

  // ---------------------------------------------------------------- гранаты из рук
  toss(id) {
    if (this.thrown.length >= THROWN) return false; const { g } = this, cam = g.camera, d = cam.getWorldDirection(new THREE.Vector3()), p = cam.getWorldPosition(new THREE.Vector3()).addScaledVector(d, 0.3); p.y -= 0.05;
    const mesh = (this.protos ??= {})[id] ??= HOLD[id].make(g.rpg.M), m = mesh.clone(); m.visible = true; m.position.copy(p); g.scene.add(m);
    this.thrown.push({ id, m, p, v: d.multiplyScalar(TOSS[id]?.v || 14).add(this.v.set(g.player.vel.x, 2.6, g.player.vel.z)), t: TOSS[id]?.t || 9, spin: rr(7, 12) }); g.audio.toss(); return true;
  }

  /** Бутылка разбилась: горючее растекается и горит, на стене — стекает вниз. */
  spill(p, n) {
    const { g } = this, P = [p.x, p.y, p.z]; g.audio.glass(P); g.audio.launch(p, 0.5); g.rubble.burst({ pos: P, vel: n.map((v) => v * 2), spread: 0.1, count: 20, kind: 'glass', size: 0.03, fan: 2.4 });
    for (let i = 0; i < Math.round(16 * g.fx.mult) + 4; i++) { const a = R1() * 6.283, s = rr(1, 5); g.fx.add(p.x, p.y + 0.1, p.z, Math.cos(a) * s + n[0] * 2, rr(0.5, 4), Math.sin(a) * s + n[2] * 2, { life: rr(0.5, 1.2), s0: 0.16, s1: rr(0.5, 1.1), c: [0.05, 0.04, 0.035], a: 0.9, t: 1, cool: 3.4, drag: 4, lift: 2.6 }); }
    const wall = Math.abs(n[1]) < 0.5; for (let i = 0; i < 7; i++) { const a = i * 2.4, r = 0.34 * Math.sqrt(i), x = p.x + n[0] * 0.3 + Math.cos(a) * r, z = p.z + n[2] * 0.3 + Math.sin(a) * r; g.after.later(i * 0.05, () => g.fire.spot(x, p.y + 0.3, z, rr(0.28, 0.5), rr(14, 26), 0.75, true)); } g.fire.blast(P, 2.6, wall ? 0.7 : 0.9);
    for (const [b, v] of g.city.near(P, 1)) v.volume.burn(b.toRest(P), 0.9, 0.7); if (p.y < 0.6 && !wall) g.env.mark(p.x, p.z, 1.3, 0, 0.7);
  }

  /** Дымовая граната: белая завеса секунд на двадцать, дольше — сколько стоит в настройке оружия. */
  screen(p) {
    const { g } = this, T = g.vol.span ?? 22; g.audio.shot('ignite', 1.7, 0.3); const n = Math.round(Math.min(90, T * 2.4) * clamp(g.fx.mult, 0.6, 1.2));
    for (let i = 0; i < n; i++) { const a = R1() * 6.283, s = rr(0.4, 2.4), w = rr(0.66, 0.8); g.fx.add(p.x, p.y + 0.15, p.z, Math.cos(a) * s, rr(0.4, 1.8), Math.sin(a) * s, { wait: (i / n) * T, life: rr(11, 20), s0: 0.3, s1: rr(3, 6), c: [w, w, w * 1.01], a: 0.5, drag: 0.8, lift: 0.05, swirl: 0.8 }); }
  }
  /** Термит: две с половиной тысячи градусов. Раз за разом проедает дыру в том, на чём лежит, и проваливается ниже. */
  melt(p) {
    const { g } = this, q = p.clone(), burn = (i) => {
      const P = [q.x, q.y, q.z]; g.fx.sparks(...P, 26, { dir: [0, 0.9, 0], speed: 8, spread: 0.7, temp: 1.4, size: 0.016, life: 0.8 }); g.fx.add(q.x, q.y + 0.1, q.z, rr(-0.2, 0.2), 1, rr(-0.2, 0.2), { life: rr(2, 4), s0: 0.25, s1: 1.3, c: [0.8, 0.8, 0.8], a: 0.35, t: 0.9, cool: 5, drag: 1, lift: 1.1 }); g.motorLight?.(q);
      if (i % 5 === 2) { g.D.explode([q.x, q.y + 0.05, q.z], [0, -1, 0], { R: 0.42, jet: 0.05, glass: 0.2, decor: 0.3, push: 0.05, bias: 2.4, props: 0.5 }); g.fire.blast(P, 1.1, 0.7, { n: 2 }); for (const [b, v] of g.city.near(P, 1)) v.volume.burn(b.toRest(P), 0.6, 0.9); } if (i === 0) g.fire.spot(q.x, q.y + 0.2, q.z, 0.25, 9, 0.9, true);
      const h = this.cast(this.w.copy(q).setY(q.y + 0.15), this.v.set(0, -1, 0), 14); if (h) q.y = Math.max(0.05, q.y + 0.15 - h.timeOfImpact + 0.03); if (i < 32) g.after.later(0.16, () => burn(i + 1)); }; burn(0);
  }

  update(dt) {
    if (dt > 0 && this.gobs.length) this.gob(dt);
    if (dt > 0) for (let i = this.thrown.length - 1; i >= 0; i--) {
      const q = this.thrown[i], { g } = this; q.t -= dt; q.v.y -= 9.81 * dt; const l = q.v.length(), h = l > 0.05 && this.cast(q.p, this.w.copy(q.v).divideScalar(l), l * dt + 0.05);
      if (q.id === 'molotov') g.fx.trail(q.p.x, q.p.y + 0.1, q.p.z, 0, 0.6, 0, true);
      if (h && h.timeOfImpact > 1e-4) {
        q.p.addScaledVector(this.w, Math.max(0, h.timeOfImpact - 0.045)); const n = h.normal, P = [q.p.x, q.p.y, q.p.z];
        if (TOSS[q.id]?.hit) q.t = 0, q.n = [n.x, n.y, n.z], q.far = h.collider; else { const k = q.v.dot(n); q.v.addScaledVector(n, -1.38 * k).multiplyScalar(0.72); if (l > 1.5) { g.audio.impact(P, 300 * l, 'metal'); q.spin *= 0.6; } if (l < 0.6) q.v.set(0, 0, 0); }
      } else { const to = this.v.copy(q.p).addScaledVector(q.v, dt); g.throughGlass(q.p, to); q.p.copy(to); }
      q.m.position.copy(q.p); q.m.rotateX(q.spin * dt * Math.min(1, l / 4)); q.m.rotateZ(q.spin * 0.4 * dt * Math.min(1, l / 4));
      if (q.t > 0 && q.p.y > -8) continue; this.thrown.splice(i, 1); g.scene.remove(q.m); if (q.p.y <= -8) continue;
      g.cause(q.id); if (q.id === 'molotov') this.spill(q.p, q.n || [0, 1, 0]); else if (q.id === 'rdg2') this.screen(q.p); else if (q.id === 'an14') this.melt(q.p); else if (q.id === 'rkg3') g.boom({ p: q.p.clone().setY(q.p.y + 0.05), dir: new THREE.Vector3(0, -1, 0), n: { x: 0, y: 1, z: 0 }, collider: q.far || null, round: 'rkg3' }); else if (q.id === 'rgd5' || q.id === 'rgo') g.detonate(q.p.clone().addScaledVector(this.v.set(...(q.n || [0, 1, 0])), 0.06), new THREE.Vector3(0, -1, 0), q.n ? { x: q.n[0], y: q.n[1], z: q.n[2] } : { x: 0, y: 1, z: 0 }, 'f1', { hit: false, size: q.id === 'rgd5' ? 1.12 : 1.05 }); else g.detonate(q.p.clone().setY(q.p.y + 0.06), new THREE.Vector3(0, -1, 0), { x: 0, y: 1, z: 0 }, 'f1', { hit: false });
    }
    if ((this.sweep -= dt) < 0 && this.holes.count) { this.sweep = 0.3; let cut = false; this.marks.forEach((c, i) => { if (c && (c.cluster || !c.el.cells.has(c))) { this.marks[i] = null; this.holes.setMatrixAt(i, ZERO); cut = true; } }); if (cut) this.holes.instanceMatrix.needsUpdate = true; }
    const S = this.streaks, I = this.im; for (let i = S.length - 1; i >= 0; i--) { const s = S[i]; s.s += 620 * Math.max(dt, 0.001); if (s.s > s.l) { S[i] = S[S.length - 1]; S.pop(); } }
    S.forEach((s, i) => { const len = clamp(s.s, 0.5, 7), at = Math.max(0, s.s - len / 2); this.m.lookAt(this.w.set(0, 0, 0), this.v.copy(s.d), UP).scale(this.w.set(1 + s.s * 0.02, 1 + s.s * 0.02, len)).setPosition(this.v.copy(s.p).addScaledVector(s.d, at)); I.setMatrixAt(i, this.m); });
    I.count = S.length; if (S.length) I.instanceMatrix.needsUpdate = true;
  }
  clear() { for (const q of this.thrown) this.g.scene.remove(q.m); this.thrown.length = this.streaks.length = this.gobs.length = 0; this.im.count = this.holes.count = this.marks.length = this.next = 0; }
}
