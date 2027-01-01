import '@fontsource/pt-sans-narrow/cyrillic-400.css';
import '@fontsource/pt-sans-narrow/cyrillic-700.css';
import '@fontsource/pt-sans-narrow/latin-400.css';
import '@fontsource/pt-sans-narrow/latin-700.css';
import './style.css';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { bakeTextures } from './render/textures.js';
import { createSky, bakeSky, fitSun } from './render/sky.js';
import { BuildingView } from './render/BuildingView.js';
import { Particles, bakePuffs } from './render/particles.js';
import { Rubble } from './render/rubble.js';
import { Post } from './render/post.js';
import { Environment } from './world/environment.js';
import { buildKhrushchevka } from './world/khrushchevka.js';
import { DestructionWorld } from './destruction/DestructionWorld.js';
import { Player } from './player/Player.js';
import { RPG7, ROUNDS } from './player/rpg7.js';
import { Fire } from './fire.js';
import { L } from './world/layers.js';
import { Audio } from './audio.js';
import { Hud } from './hud.js';
import { Mirror } from './render/mirror.js';
import { Menu } from './ui/menu.js';
import { Touch } from './ui/touch.js';
import { Settings, SHADOW, SMOKE, DEBRIS, DUST, GRASS, TEX, REFLECT, isTouch, alive } from './settings.js';
import { LIMITS } from './destruction/DestructionWorld.js';
import { clamp, lerp } from './core/math.js';

const SITES = [
  { type: 'panel', pos: [-15.4, 0, -18], yaw: 0, seed: 3, name: 'панельная' },
  { type: 'brick', pos: [27, 0, -13.4], yaw: -Math.PI / 2, seed: 11, name: 'кирпичная' },
];
const SPAWN = [-13.5, 0, 14.5], SPAWN_YAW = -0.60;
const AIM_FOV = 14; // поле зрения ПГО-7 — 13°

// Что делает снаряд. R — дыра в бетоне, scar — сколько отделки отбито, rays — осколки, yard — волна по двору,
// fire/fireR — шанс и радиус поджога; остальное см. DestructionWorld.explode
const BLAST = {
  frag: { R: 1.6, jet: 0.25, glass: 12, decor: 1.05, props: 2.3, push: 1, rays: 90, scar: 3.5, soot: 2.3, fire: 0.35, fireR: 3.4, yard: 1, fx: 1 },
  heat: { R: 0.72, jet: 0.1, glass: 6, decor: 0.62, props: 1.2, push: 0.5, rays: 34, scar: 1.9, soot: 1.4, fire: 0.3, fireR: 2, yard: 0.65, fx: 0.62 },
  tbg: { R: 2.2, jet: 0, glass: 24, decor: 1.75, props: 4.2, push: 2.4, bias: 0.25, panels: 4.4, rays: 26, scar: 4.8, soot: 4.4, fire: 1, fireR: 7, yard: 1.7, fx: 1 },
  tank: { R: 0.8, jet: 0, glass: 9, decor: 0.9, props: 1.6, push: 0.9, rays: 20, scar: 2.4, soot: 2.2, fire: 0.9, fireR: 3.4, yard: 0.8, fx: 0.75 },
};
const R1 = Math.random, rr = (a, b) => a + (b - a) * R1();

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const tick = () => new Promise((r) => setTimeout(r, 0));
const say = async (t) => { $('status').textContent = t; await tick(); };

class Game {
  async init() {
    await say('Запускаю физику');
    await RAPIER.init();
    const canvas = $('view');
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    const set = this.settings = new Settings(r.getContext(), params.get('q')), S = set.v;
    const eased = alive.dead && set.lighten(); alive.set(false);
    this.menu = new Menu({ settings: set, onPlay: () => this.start(), onRebuild: () => this.rebuild(), resText: () => this.resText() });
    r.toneMapping = THREE.NoToneMapping;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.shadowMap.autoUpdate = false;
    r.info.autoReset = false;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(70, 1, 0.045, 1200);
    this.scene.add(this.camera);

    await say('Мешаю бетон и клею обои');
    this.tex = bakeTextures(r, TEX[S.tex]);
    await say('Разгоняю облака');
    this.sun = createSky(r, this.scene, S.tex ? 1024 : 512).sun;

    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    await say('Кладу асфальт, сажаю берёзы');
    this.mirror = new Mirror();
    this.env = new Environment({ scene: this.scene, tex: this.tex, RAPIER, world: this.world, mirror: this.mirror });
    this.fx = new Particles(r, SMOKE.at(-1).limit, SMOKE[S.smoke].puff);
    this.fx.probe = (x, y, z) => this.skyAt(x, y, z);
    this.rubble = new Rubble(this.scene, this.world, RAPIER, this.tex, DEBRIS.at(-1).rubble);
    this.flash = new THREE.PointLight(0xffa25a, 0, 45, 1.7); this.scene.add(this.flash);
    this.fire = new Fire({ scene: this.scene, fx: this.fx, world: this.world, R: RAPIER }); this.leaks = []; this.edges = []; this.power = 1;
    this.audio = new Audio();
    this.hud = new Hud();
    await this.build();

    this.physics = { world: this.world, R: RAPIER, D: this.D };
    this.player = new Player({ physics: this.physics, camera: this.camera, spawn: SPAWN, yaw: SPAWN_YAW });
    this.player.onStep = (k) => this.audio.step(k); this.rubble.skip = this.player.body;
    this.yardHooks();
    this.rpg = new RPG7({ scene: this.scene, camera: this.camera, physics: this.physics, player: this.player, fx: this.fx, audio: this.audio, onHit: (h) => this.boom(h) });
    this.rpg.onPass = (a, b) => this.throughGlass(a, b);
    this.post = new Post(r, this.scene, this.camera, this.fx);
    this.mirror.hide.push(this.rpg.view);
    this.timeScale = 1; this.slow = false; this.time = 0; this.acc = 0; this.playing = false; this.expo = 1; this.shockT = 9;
    this.cost = { phys: 0, brk: 0, frame: 16 }; this.scale = 1; this.slowFrames = 0; this.intro = true;
    addEventListener('resize', () => this.resize());
    this.input();
    this.apply(new Set(Object.keys(S)));
    set.onChange((ch) => this.apply(ch));
    this.guard(r);
    await say('Компилирую шейдеры');
    this.player.update(0.001); this.rpg.update(0.001, 0.001);
    this.frame(1 / 60, true);
    await say(eased ? 'В прошлый раз телефону не хватило памяти, поэтому графика снижена на ступень. Вернуть её можно в настройках.' : '');
    this.prev = performance.now();
    r.setAnimationLoop((t) => this.loop(t));
  }

  async build() {
    this.views = new Map();
    const hooks = this.hooks();
    this.D = new DestructionWorld(RAPIER, this.world, hooks);
    for (const s of SITES) {
      await say(`Возвожу дом: ${s.name} пятиэтажка`);
      const b = buildKhrushchevka(s);
      const v = new BuildingView(b, this.tex, this.scene);
      this.views.set(b, v);
      this.D.addBuilding(b);
    }
    if (this.physics) this.physics.D = this.D;
    this.fire.bind({ D: this.D, views: this.views, cars: this.env.cars }); this.leaks.length = this.edges.length = 0;
    this.shadowDirty = true;
  }

  async rebuild() {
    if (this.busy) return;
    this.busy = true;
    await say('Отстраиваю дома');
    for (const k of [...this.D.clusters]) this.D.removeCluster(k);
    for (const p of [...this.D.props]) this.D.removeProp(p, false);
    for (const b of this.D.buildings) this.world.removeRigidBody(b.body);
    for (const v of this.views.values()) v.dispose(this.scene);
    this.rubble.clear(); this.fire.clear(); this.fx.clear(); this.rpg.clear();
    this.env.reset();
    await this.build();
    say('');
    this.player.reset();
    this.busy = false;
    this.hud.hint('Дома отстроены');
  }

  /** Связь разрушений с картинкой и звуком. */
  hooks() {
    const V = (b) => this.views.get(b);
    const dustC = { concrete: [0.50, 0.48, 0.44], brick: [0.56, 0.51, 0.44] };
    return {
      elementChanged: (el) => V(el.building).element(el),
      clusterMesh: (k) => V(k.building).cluster(k),
      clusterRemoved: (k) => V(k.building).remove(k),
      propAdded: (p) => V(p.building).prop(p),
      propRemoved: (p) => V(p.building).remove(p),
      shards: (o) => this.rubble.burst(o),
      vacated: (p, r) => this.rubble.disturb(p[0], p[1], p[2], r),
      shatter: (o) => this.rubble.shatter(o),
      dust: ({ pos, amount, vel, kind, burst }) => { this.fx.dust(...pos, ...vel, amount, dustC[kind], burst); if (pos[1] < 3) this.soil(pos, 2.2 + amount * 1.6, 0.14 * amount); },
      impact: ({ pos, J, dv, vol, kind }) => {
        this.audio.impact(pos, J, kind);
        if (vol > 0.05) { const a = clamp(Math.sqrt(J / 9000), 0.1, 2.6); this.fx.dust(...pos, 0, 0.4, 0, a, dustC[kind], J > 12000); if (pos[1] < 2.5) this.soil(pos, 1.2 + a * 2, 0.1 * Math.min(1, a)); }
        if (vol > 0.12) this.rubble.burst({ pos, vel: [0, dv * 0.25, 0], spread: 0.35, count: clamp(Math.round(J / 4000), 2, 16), kind, size: 0.07 });
        const d = this.camera.position.distanceTo(this.v3.set(...pos));
        if (J > 9000) this.player?.shake(clamp((J / 90000) * (1 - d / 40), 0, 0.28));
      },
      crack: ({ pos, area }) => {
        this.audio.crack(pos, area); if (R1() < 0.5) this.fx.dust(...pos, 0, -0.3, 0, clamp(area * 0.6, 0.12, 0.7));
        this.rubble.flakes({ pos, vel: [0, -0.5, 0], spread: 0.3, count: clamp(Math.round(area * 9), 2, 8), layer: L.WHITEWASH, tint: 0xd8d2c4, size: 0.05, fan: 0.8 });
      },
      detach: (k) => { const p = k.toWorld(k.origin); this.fx.dust(...p, 0, -0.5, 0, clamp(k.vol * 0.35, 0.3, 2.2), dustC[k.cells.values().next().value.el.reinf ? 'concrete' : 'brick']); },
      // стекло сыплется в обе стороны: наружу кучей под окно, внутрь — по комнате
      glass: (g, b, w, jag, P) => {
        V(b).breakGlass(g, jag); this.audio.glass(w);
        const d = this.camera.position.distanceTo(this.v3.set(...w)), A = g.w * g.h, n = clamp(Math.round(A * (d < 30 ? 64 : 26)), 6, 96);
        let v = [0, 0.2, 0]; if (P) { const x = w[0] - P[0], y = w[1] - P[1], z = w[2] - P[2], l = Math.max(1, Math.hypot(x, y, z)), q = clamp(16 / l, 0.5, 6); v = [(x / l) * q, (y / l) * q * 0.4 + 0.3, (z / l) * q]; }
        const back = v.map((c, i) => (i === 1 ? 0.3 : -c * 0.5));
        const sp = Math.max(g.w, g.h) * 0.42;
        this.rubble.burst({ pos: w, vel: v, spread: sp, count: Math.round(n * 0.62), kind: 'glass', size: 0.075, fan: 1.3 });
        this.rubble.burst({ pos: w, vel: back, spread: sp, count: Math.round(n * 0.38), kind: 'glass', size: 0.075, fan: 1.1 });
      },
      glassGone: (g, b) => V(b).dropTeeth(g),
      hole: (o) => this.hole(o),
      propBroken: (p, pos, o) => this.spill(p.name, pos, o),
      decorBroken: (d, w) => this.spill(d.name || d.kind, w, {}),
      struck: (h, J, p) => this.env.struck(h, J, p),
    };
  }

  /** Бетонная крошка на земле вокруг удара. */
  soil(p, r, k) { this.env.mark(p[0], p[2], r, 1, k * (0.35 + this.fx.dustK)); }

  /** Машины и утварь во дворе сообщают, что с ними случилось. */
  yardHooks() {
    const { rubble, fx, audio } = this, { cars, street } = this.env;
    Object.assign(cars.hooks, {
      glass: (pos, vel, count) => { rubble.burst({ pos, vel, spread: 0.35, count, kind: 'glass', size: 0.035, fan: 2.2 }); audio.glass(pos); },
      sparks: (pos, n) => fx.sparks(...pos, n, { speed: 6 }),
      clang: (pos, J) => { audio.clang(pos, clamp(J / 9000, 0.2, 1)); fx.sparks(...pos, 8, { speed: 4 }); },
      tank: (c, pos) => {
        const p = new THREE.Vector3(pos[0], pos[1] + 0.3, pos[2]);
        fx.fireball(p.x, p.y, p.z, 0.72); cars.rupture(c); this.detonate(p, new THREE.Vector3(0, -1, 0), { x: 0, y: 1, z: 0 }, 'tank', { skip: c });
        for (let i = 0; i < 4; i++) this.fire.spot(p.x + rr(-2.4, 2.4), 0.6, p.z + rr(-2.4, 2.4), rr(0.3, 0.7), rr(10, 22), 0.6);
      },
    });
    Object.assign(street.hooks, {
      shatter: (o) => rubble.shatter(o), sparks: (pos, n) => fx.sparks(...pos, n, { speed: 5 }), crack: (pos, k) => audio.crack(pos, k),
      trash: (pos) => { rubble.papers(pos, 16, [0, 3, 0]); rubble.flakes({ pos, vel: [0, 4, 0], spread: 0.5, count: 26, layer: L.SHEET, tint: 0x9a8a6a, size: 0.1, fan: 4, thick: 0.1 }); },
    });
  }

  /** Что высыпается и вытекает из разбитого. */
  spill(name, pos, o) {
    const { rubble: Q, fx } = this, [x, y, z] = pos, bits = (layer, tint, count, size, extra) => Q.flakes({ pos, vel: [0, 1.2, 0], spread: 0.35, count, layer, tint, size, fan: 2.6, ...extra });
    if (name === 'shelf') { if (!o.burnt) Q.papers(pos, 16, [0, 1.5, 0]); } else if (name === 'sofa' || name === 'bed') bits(L.FABRIC, o.burnt ? 0x2a2623 : 0xece4d0, 34, 0.085, { thick: 0.5, fan: 3 });
    else if (name === 'tv') { Q.burst({ pos, spread: 0.2, count: 22, kind: 'glass', size: 0.04 }); fx.sparks(x, y, z, 26, { speed: 5 }); } else if (name === 'table' || name === 'cupboard' || name === 'cabinet') bits(L.WHITEWASH, 0xf4f1ea, 18, 0.05, { thick: 0.1 });
    else if (name === 'lamp') { Q.burst({ pos, spread: 0.15, count: 16, kind: 'glass', size: 0.03 }); fx.sparks(x, y, z, 30, { speed: 4 }); this.wire(pos); } else if (name === 'ac' || name === 'fridge' || name === 'socket') { fx.sparks(x, y, z, 20, { speed: 5 }); if (name === 'socket') this.wire(pos); }
    else if (name === 'radiator') this.leak(pos);
    else if (name === 'stove' && this.fire.level && R1() < 0.75) this.fire.spot(x, y - 0.25, z, 0.16, rr(22, 40), 0.7, 1);
  }
  /** Перебитая проводка ещё несколько секунд искрит. */
  wire(w) { if (this.leaks.length < 30) this.leaks.push({ wire: true, w, t: rr(2.5, 7), next: rr(0.1, 0.6) }); }
  leak(w) { const a = R1() * 6.28; if (this.leaks.length < 30) this.leaks.push({ w, d: [Math.cos(a), Math.sin(a)], t: 9, next: 0 }); }

  /** Пробоина: отделка летит с обеих сторон, края ещё какое-то время осыпаются. */
  hole({ el, pos, r, n, dir }) {
    const { rubble: Q } = this, out = Math.sign(n[0] * dir[0] + n[1] * dir[1] + n[2] * dir[2]) || 1, big = clamp(Math.round(r * r * 24), 6, 64);
    for (const side of [1, -1]) {
      const exit = side === out, layer = side > 0 ? el.front : el.back, tint = (side > 0 ? el.tint : el.tint2) ?? 0xffffff, sp = exit ? 5 : 3.4, at = pos.map((v, i) => v + n[i] * side * (el.t / 2 + 0.06));
      const soft = layer === L.WALLPAPER_A || layer === L.WALLPAPER_B, tile = layer === L.MOSAIC || layer === L.SILICATE || layer === L.REDBRICK;
      Q.flakes({ pos: at, vel: n.map((v) => v * side * sp), spread: r * 0.8, count: big, layer, tint, size: tile ? 0.05 : 0.075, fan: 2.2, thick: soft ? 0.05 : tile ? 0.3 : 0.16 });
      Q.flakes({ pos: at, vel: n.map((v) => v * side * sp * 0.7), spread: r, count: big, layer: L.WHITEWASH, tint: 0xd9d4c8, size: 0.06, fan: 1.8, thick: 0.25 }); // голая штукатурка из-под обоев
    }
    if (this.edges.length < 40) this.edges.push({ pos, n, r: r * 1.08, t: rr(2, 4.5), el });
    if (el.kind === 'wall' && el.t < 0.5 && el.lo[1] > 0.3 && R1() < 0.28) this.wire([pos[0] + rr(-0.3, 0.3), pos[1] + r * 0.8, pos[2] + rr(-0.3, 0.3)]);
  }

  /** Капли, искры и осыпание краёв. */
  trickle(dt) {
    const { rubble: Q, fx, edges: E, leaks: K } = this;
    for (let i = E.length - 1; i >= 0; i--) {
      const e = E[i]; if ((e.t -= dt) <= 0) { E.splice(i, 1); continue; }
      if (R1() > dt * 9 * Math.min(1, e.t / 2)) continue;
      const a = R1() * 6.28, [nx, ny, nz] = e.n, l = Math.hypot(nx, nz), ux = l > 0.3 ? [-nz / l, 0, nx / l] : [1, 0, 0], uy = [ny * ux[2] - nz * ux[1], nz * ux[0] - nx * ux[2], nx * ux[1] - ny * ux[0]];
      const c = Math.cos(a) * e.r, q = Math.sin(a) * e.r, p = e.pos.map((v, k) => v + ux[k] * c + uy[k] * q + e.n[k] * rr(-0.5, 0.5) * e.el.t);
      if (R1() < 0.5) Q.burst({ pos: p, vel: [0, -0.4, 0], spread: 0.05, count: 2, kind: e.el.reinf ? 'concrete' : 'brick', size: 0.045, fan: 0.4 }); else Q.flakes({ pos: p, vel: [0, -0.3, 0], spread: 0.06, count: 3, layer: L.WHITEWASH, tint: 0xd9d4c8, size: 0.04, fan: 0.5 });
      if (R1() < 0.12) fx.dust(...p, 0, -0.4, 0, 0.14);
    }
    for (let i = K.length - 1; i >= 0; i--) {
      const q = K[i]; q.t -= dt; q.next -= dt; if (q.t <= 0) { K.splice(i, 1); continue; }
      if (q.next > 0) continue;
      if (q.wire) { q.next = rr(0.08, 1.1); fx.sparks(...q.w, Math.round(rr(4, 16)), { speed: rr(1.5, 4), dir: [0, -0.3, 0], size: 0.009, life: 0.7 }); this.audio.zap(q.w); } else { q.next = 0.025; fx.water(...q.w, q.d, Math.min(1, q.t / 4)); }
    }
  }

  // ---------------------------------------------------------------- попадание
  boom(h) {
    const { p, dir, n, round } = h, D = this.D, k = this.power ** 0.42, V3 = THREE.Vector3;
    const car = h.collider && this.env.cars.byHandle.get(h.collider.handle), cell = h.collider && D.byCollider.get(h.collider.handle);
    if (round === 'heat') {
      // струя пробивает всё по прямой, поджигая то, что за преградой
      const P = [p.x, p.y, p.z], d = [dir.x, dir.y, dir.z], path = D.pierce(P, d, { R: 0.4 * Math.min(1.5, k), reach: 14 * k, layers: Math.round(4 + 3 * this.power) });
      let far = p.clone();
      path.forEach((q, i) => {
        far = new V3(...q.p);
        D.after(q.d / 900, () => {
          this.fx.sparks(...q.p, 46, { dir: d.map((v) => v * 1.1), speed: 16, spread: 0.55, temp: 1.1, size: 0.018, life: 0.8 }); this.fx.sparks(...q.p, 18, { dir: q.n, speed: 7, spread: 0.9 });
          for (const [b, v] of this.views) { const r = b.toRest(q.p); v.volume.burn(r, 0.85, 0.9); v.volume.burn(r, 1.25, 0.9, 1); }
          const c = this.env.cars.byHandle.get(q.handle); if (c) { this.env.cars.dent(c, this.env.cars.local(c, q.p), d, 0.6, 0.25); this.env.cars.breakGlass(c); c.tank = Math.min(c.tank, rr(0.6, 3.5)); this.fire.car(c, 0.8); }
          else if (q.obj?.isProp && q.obj.alive) this.fire.prop(q.obj, 0.5); else if (i && R1() < 0.6) this.fire.spot(q.p[0] + d[0] * 0.6, q.p[1], q.p[2] + d[2] * 0.6, rr(0.25, 0.5), rr(8, 18), 0.4);
        });
      });
      const len = far.distanceTo(p); for (let s = 0; s < len; s += 0.35) this.fx.add(p.x + dir.x * s, p.y + dir.y * s, p.z + dir.z * s, dir.x * 6, dir.y * 6, dir.z * 6, { life: 0.22, s0: 0.10, s1: 0.28, c: [0.1, 0.09, 0.08], a: 0.9, t: 1.25, cool: 5, drag: 3 });
      if (path[1]) this.fire.blast(path[1].p.map((v, i) => v + d[i] * 0.8), 2.4 * k, 0.75);
      this.detonate(p, dir, n, 'heat');
      return;
    }
    if (round === 'tbg') {
      // пролом стены, облако внутри, через долю секунды — объёмная вспышка
      let q = p.clone().addScaledVector(new V3(n.x, n.y, n.z), 0.5), wall = cell?.el && cell.el.t < 0.55 && !cell.cluster;
      if (wall) {
        D.pierce([p.x, p.y, p.z], [dir.x, dir.y, dir.z], { R: 0.62, reach: 1, layers: 1 });
        const a = p.clone().addScaledVector(dir, cell.el.t / Math.max(0.35, Math.abs(dir.x * n.x + dir.y * n.y + dir.z * n.z)) + 0.08), ray = this.rpg.ray; Object.assign(ray.origin, { x: a.x, y: a.y, z: a.z }); Object.assign(ray.dir, { x: dir.x, y: dir.y, z: dir.z });
        const t = this.world.castRay(ray, 1.7, true); q = a.addScaledVector(dir, t ? Math.max(0, t.timeOfImpact - 0.35) : 1.35);
      }
      this.fx.cloud(q.x, q.y, q.z, k); this.fx.sparks(p.x, p.y, p.z, 30, { dir: [n.x, n.y, n.z], speed: 6 }); this.audio.impact([p.x, p.y, p.z], 60000, 'concrete'); this.player.shake(0.15);
      D.after(0.26, () => { this.fx.fireball(q.x, q.y, q.z, 1.05 * k); this.detonate(q, dir, n, 'tbg'); if (car) { car.tank = Math.min(car.tank, rr(0.1, 1.2)); this.fire.car(car, 1); } });
      return;
    }
    this.detonate(p, dir, n, 'frag', { hit: !!h.collider && !!cell });
    if (car && R1() < 0.75) { car.tank = Math.min(car.tank, rr(3, 10)); this.fire.car(car, 0.4); }
  }

  /** Взрыв с полным набором последствий. */
  detonate(p, dir, n, id, { skip = null, hit = true } = {}) {
    const B = BLAST[id], k = (id === 'tank' ? 1 : this.power) ** 0.42, P = [p.x, p.y, p.z], D = this.D, Q = this.rubble;
    if (id !== 'tbg' && id !== 'tank') this.fx.explosion(p.x + n.x * 0.15, p.y + n.y * 0.15, p.z + n.z * 0.15, dir.x * 0.6 - n.x * 0.5, dir.y * 0.6 - n.y * 0.5, dir.z * 0.6 - n.z * 0.5, B.fx * k, 0.8);
    D.explode(P, [dir.x, dir.y, dir.z], { R: B.R * k, jet: B.jet, glass: B.glass * k, decor: B.decor * k, push: B.push * k * k, bias: B.bias ?? 1.3, props: B.props * k, panels: (B.panels || 0) * k });
    for (const [b, v] of this.views) { const q = b.toRest(P); v.volume.burn(q, B.soot * k, 0.95); v.volume.burn(q, B.scar * k, 0.72, 1); }
    this.shrapnel(p, n, Math.round(B.rays * Math.min(2, k)), 9 * k);
    this.env.blast(p, B.yard * k, skip);
    Q.unsettle(p.x, p.y, p.z, 4.5 * k, 5 * k);
    this.audio.explosion(P, B.yard * k);
    this.fire.blast(P, B.fireR * k, B.fire);
    this.shock = { p: new THREE.Vector3(p.x, p.y, p.z), k: B.yard * k }; this.shockT = 0;
    this.flash.position.set(p.x + n.x * 0.6, p.y + n.y * 0.6 + 0.3, p.z + n.z * 0.6); this.flash.intensity = 900 * B.yard * k;
    if (p.y < 1.8) this.env.mark(p.x, p.z, 3.1 * k * (id === 'heat' ? 0.6 : 1), 0, 0.9);
    if (!hit && p.y < 0.4) { // попали в землю
      const [a, c] = this.env.surface(p.x, p.z), hard = a > 90 || c > 90;
      this.fx.dust(p.x, 0.4, p.z, 0, 5, 0, 2.6, hard ? [0.32, 0.31, 0.30] : [0.24, 0.19, 0.14], true);
      for (let i = 0; i < 70; i++) { const t = R1() * 6.28, s = 1 + R1() * 5; Q.spawn('concrete', p.x, 0.15, p.z, Math.cos(t) * s, 4 + R1() * 9, Math.sin(t) * s, 0.03 + R1() * 0.1); }
    }
    const d = this.camera.position.distanceTo(p), r = 7 * B.yard * k;
    this.player.shake(clamp((1.05 - d / 48) * Math.sqrt(B.yard * k), 0.1, 1)); this.touch?.buzz(Math.round(clamp(160 * B.yard - d * 3, 20, 220)));
    if (d < r) { const q = (1 - d / r) * 7, v = this.v3.subVectors(this.camera.position, p).normalize(); this.player.push(v.x * q, 2.5 + q * 0.3, v.z * q); this.hurt = Math.max(this.hurt || 0, 1 - d / r); }
  }

  /** Осколки секут стены: каждая точка — выбоина, крошка отделки, иногда искра. */
  shrapnel(p, n, count, range) {
    const ray = this.rpg.ray, { D, rubble: Q, fx } = this, o = { x: p.x + n.x * 0.12, y: p.y + n.y * 0.12, z: p.z + n.z * 0.12 };
    for (let i = 0; i < count; i++) {
      let x = rr(-1, 1), y = rr(-1, 1), z = rr(-1, 1); const l = Math.hypot(x, y, z) || 1; x /= l; y /= l; z /= l;
      if (x * n.x + y * n.y + z * n.z < 0 && R1() < 0.6) { x = -x; y = -y; z = -z; }
      Object.assign(ray.origin, o); Object.assign(ray.dir, { x, y, z });
      const h = this.world.castRayAndGetNormal(ray, range, true, undefined, undefined, undefined, this.player.body); if (!h || h.timeOfImpact < 0.05) continue;
      const t = h.timeOfImpact, w = [o.x + x * t, o.y + y * t, o.z + z * t], N = [h.normal.x, h.normal.y, h.normal.z], c = D.byCollider.get(h.collider.handle);
      if (c?.el) {
        const el = c.el, b = el.building, q = c.cluster ? c.cluster.toRest(w) : b.toRest(w), front = el.toLocal(q)[2] > 0;
        this.views.get(b).volume.burn(q, rr(0.28, 0.5), 1, 1);
        Q.flakes({ pos: w, vel: N.map((v) => v * 2.5), spread: 0.05, count: 3, layer: front ? el.front : el.back, tint: (front ? el.tint : el.tint2) ?? 0xffffff, size: 0.045, fan: 1.6 });
        if (R1() < 0.45) Q.flakes({ pos: w, vel: N.map((v) => v * 1.3), spread: 0.16, count: 5, layer: L.WHITEWASH, tint: 0xd9d4c8, size: 0.085, fan: 1, thick: 0.22 }); // отвалился пласт штукатурки
      } else if (c?.isProp && !c.metal) Q.flakes({ pos: w, vel: N.map((v) => v * 2), spread: 0.04, count: 2, layer: L.WOOD, tint: 0xc9a274, size: 0.04, fan: 1.5 });
      if (R1() < 0.35) fx.sparks(...w, 4, { dir: N.map((v) => v * 0.6), speed: 5, size: 0.011, life: 0.5 });
    }
  }

  /** Граната или человек проходят сквозь закрытое окно — стекло не выдерживает. */
  throughGlass(a, b, pad = 0) {
    for (const B of this.D.buildings) {
      const p = B.toRest([a.x, a.y, a.z]), q = B.toRest([b.x, b.y, b.z]);
      if (Math.min(Math.abs(p[2]), Math.abs(q[2])) > B.size.depth + 2 || Math.max(p[0], q[0]) < -1 || Math.min(p[0], q[0]) > B.size.len + 1) continue;
      for (const el of B.elements) for (const g of el.glass) {
        if (g.broken || g.decor.host) continue; const k = g.axis === 'z' ? 2 : 0, o = 2 - k, u = p[k] - g.c[k], v = q[k] - g.c[k]; if (u * v > 0 && Math.min(Math.abs(u), Math.abs(v)) > pad) continue;
        const t = u === v ? 0 : clamp(u / (u - v), 0, 1); if (Math.abs(lerp(p[o], q[o], t) - g.c[o]) < g.w / 2 && Math.abs(lerp(p[1], q[1], t) - g.c[1]) < g.h / 2) this.D.breakGlass(B, g, null, [a.x, a.y, a.z]);
      }
    }
  }

  // ---------------------------------------------------------------- ввод
  input() {
    const P = this.player, cv = this.renderer.domElement;
    const lock = () => { const p = cv.requestPointerLock?.(); p?.catch?.(() => {}); };
    const sens = () => { const v = this.settings.v; return (this.camera.fov / 70) * lerp(v.sens, v.aimSens, this.rpg.aim) / 100; };
    this.edge = { x: 0, y: 0 };
    if (isTouch) {
      document.body.classList.add('touch');
      this.touch = new Touch({
        settings: this.settings, player: () => P, playing: () => this.playing, isAim: () => this.aimHeld,
        look: (dx, dy) => P.look(dx, dy, 0.0056 * sens()),
        fire: (on) => (this.fireHeld = on), aim: () => (this.aimHeld = !this.aimHeld),
        round: (i) => this.settings.set('round', i), slow: () => (this.slow = !this.slow), fly: () => { P.fly = !P.fly; P.vy = 0; }, rebuild: () => this.rebuild(), pause: () => this.pause(),
      });
    }
    this.start = () => {
      if (this.playing || $('play').disabled) return;
      if (this.lost) return;
      this.audio.start(); this.playing = true; this.menu.hide(); this.hud.show(true); alive.set(true); this.aliveT = 0;
      if (this.intro) { this.intro = false; P.update(0.001); }
      if (this.touch) { this.touch.show(true); if (this.settings.v.full) this.fullscreen(); } else lock();
      navigator.wakeLock?.request('screen').then((w) => { this.wake = w; }).catch(() => {});
      if (!this.greeted) { this.greeted = true; this.hud.hint('Бей по первому этажу у угла: там слабее всего', 6); }
    };
    this.pause = () => {
      if (!this.playing) return;
      this.playing = false; alive.set(false); P.keys.clear(); this.fireHeld = this.aimHeld = false; this.edge.x = this.edge.y = 0;
      this.hud.show(false); this.touch?.show(false); this.audio.sleep(); this.wake?.release?.().catch(() => {}); this.wake = null;
      if (document.pointerLockElement) document.exitPointerLock();
      this.menu.show(true);
    };
    document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement) this.pause(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.pause(); });
    document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && this.touch) this.pause(); });
    addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('blur', () => P.keys.clear());
    addEventListener('keydown', (e) => {
      if (e.code === 'F3') { e.preventDefault(); this.settings.set('perf', !this.settings.v.perf); return; }
      if (!this.playing) { if (e.code === 'Escape' && !e.repeat) this.menu.view('main'); return; }
      if (['Space', 'ArrowUp', 'ArrowDown', 'Tab'].includes(e.code)) e.preventDefault();
      P.keys.add(e.code);
      if (e.repeat) return;
      const num = ['Digit1', 'Digit2', 'Digit3'].indexOf(e.code); if (num >= 0) this.settings.set('round', num);
      if (e.code === 'KeyT') this.slow = !this.slow;
      if (e.code === 'KeyV') { P.fly = !P.fly; P.vy = 0; }
      if (e.code === 'KeyR') this.rebuild();
      if (e.code === 'Escape' && !document.pointerLockElement) this.pause();
    });
    addEventListener('keyup', (e) => P.keys.delete(e.code));
    if (isTouch) return;
    addEventListener('mousemove', (e) => {
      if (!this.playing) return;
      P.look(e.movementX, e.movementY, 0.0021 * sens());
      // захват курсора может быть запрещён (встроенный просмотр): тогда у края окна камера доворачивает сама
      const f = (v, n) => { const q = v / n; return q < 0.06 ? 1 - q / 0.06 : q > 0.94 ? -(q - 0.94) / 0.06 : 0; };
      this.edge.x = document.pointerLockElement ? 0 : f(e.clientX, innerWidth); this.edge.y = document.pointerLockElement ? 0 : f(e.clientY, innerHeight);
    });
    addEventListener('wheel', (e) => { if (this.playing && e.deltaY) this.settings.set('round', (this.settings.v.round + (e.deltaY > 0 ? 1 : 2)) % 3); }, { passive: true });
    document.addEventListener('mouseleave', () => (this.edge.x = this.edge.y = 0));
    addEventListener('mousedown', (e) => { if (!this.playing) return; if (!document.pointerLockElement) lock(); if (e.button === 0) this.fireHeld = true; if (e.button === 2) this.aimHeld = true; });
    addEventListener('mouseup', (e) => { if (e.button === 0) this.fireHeld = false; if (e.button === 2) this.aimHeld = false; });
  }

  /** Видеопамять могут отобрать в любой момент: не падаем, а восстанавливаем картинку, разрушения остаются. */
  guard(r) {
    const cv = r.domElement;
    cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; $('status').textContent = 'Телефон забрал видеопамять, восстанавливаю картинку'; this.pause(); });
    cv.addEventListener('webglcontextrestored', () => {
      this.settings.lighten(); const S = this.settings.v;
      bakeTextures(r, TEX[S.tex], this.tex); this.texSize = S.tex; bakeSky(r, this.scene, S.tex ? 1024 : 512); bakePuffs(r, SMOKE[S.smoke].puff, this.fx.puffs);
      this.sun.shadow.mapSize.set(0, 0); this.sun.userData.fit = false; this.shadowDirty = true; this.grassLvl = undefined; this.postKey = null; this.lost = false;
      this.apply(new Set(Object.keys(S))); $('status').textContent = 'Картинка восстановлена, качество чуть снижено';
    });
    addEventListener('pagehide', () => alive.set(false));
  }

  async fullscreen() {
    try { if (!document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: 'hide' }); await screen.orientation.lock('landscape'); } catch { /* встроенный просмотр не даёт — играем как есть */ }
  }

  // ---------------------------------------------------------------- настройки
  apply(ch) {
    const v = this.settings.v, has = (...k) => k.some((q) => ch.has(q)), r = this.renderer;
    if (has('tex') && this.texSize !== v.tex) { if (this.texSize !== undefined) bakeTextures(r, TEX[v.tex], this.tex); this.texSize = v.tex; }
    if (has('grass') && this.grassLvl !== v.grass) {
      const old = this.env.grassMesh; this.grassLvl = v.grass; this.env.setGrass(GRASS[v.grass]);
      this.mirror.hide = this.mirror.hide.filter((o) => o !== old); if (this.env.grassMesh) this.mirror.hide.push(this.env.grassMesh);
    }
    if (has('smoke')) this.fx.setLevel(SMOKE[v.smoke]);
    if (has('debris')) { const d = DEBRIS[v.debris]; LIMITS.bodies = d.bodies; LIMITS.awake = d.awake; this.rubble.setLimit(d.rubble, d.live); }
    this.fx.dustK = DUST[v.dust]; this.power = v.power / 100;
    if (has('flames')) { this.fire.level = v.flames; if (!v.flames) this.fire.clear(); }
    Object.assign(this.rpg.cfg, { power: v.power / 100, speed: v.rspeed / 100, reload: v.reload, spread: v.spread / 100, drop: v.drop, salvo: v.salvo, recoil: v.recoil / 100 });
    if (has('round')) { this.rpg.select(v.round, !this.playing); this.hud.round(v.round, ROUNDS[v.round]); }
    if (has('shadow')) { this.sun.userData.fit = false; this.shadowDirty = true; }
    if (has('ao', 'bloom', 'smaa')) { const key = `${v.ao}${v.bloom}${v.smaa}`; if (key !== this.postKey) { this.postKey = key; this.post.configure({ ao: [false, 'half', 'full'][v.ao], bloom: v.bloom, smaa: v.smaa }); } }
    if (has('res', 'mirror', 'ao', 'bloom', 'smaa', 'autoRes')) { this.scale = 1; this.slowFrames = 0; this.resize(); }
    this.post.grade.uniforms.uFilm.value = v.film ? 1 : 0;
    this.player.shakeK = v.shake / 100; this.player.invert = v.invert;
    this.hud.perf = v.perf;
    this.audio.setVolume(v.vol / 100, v.amb / 100);
    this.touch?.applySettings(v);
  }

  get ratio() { return Math.max(0.25, (devicePixelRatio || 1) * this.settings.v.res / 100 * this.scale); }
  resText() { const k = (devicePixelRatio || 1) * this.settings.v.res / 100; return `${Math.round(innerHeight * k)}p`; }

  resize() {
    const w = innerWidth, h = innerHeight, pr = this.ratio;
    this.renderer.setPixelRatio(pr); this.renderer.setSize(w, h, false);
    this.post.setSize(w, h, pr);
    this.mirror.setSize(w * pr, h * pr, REFLECT[this.settings.v.mirror]);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  /** Вертикальный угол обзора; на узком экране расширяем, чтобы не смотреть в щёлку. */
  baseFov() {
    const v = this.settings.v.fov, a = this.camera.aspect;
    return a >= 1.25 ? v : Math.min(92, 2 * Math.atan(Math.tan(v * Math.PI / 360) * 1.25 / a) * 180 / Math.PI);
  }

  /** Сколько неба видно из точки: 1 — улица, около 0 — глухая комната. */
  skyAt(x, y, z) { let m = 1; for (const v of this.views.values()) m = Math.min(m, v.volume.at(x, y, z)); return m; }

  v3 = new THREE.Vector3();

  loop(now) {
    const raw = (now - this.prev) / 1000, target = this.settings.v.autoRes;
    if (!this.playing && raw < 0.03) return; // в меню хватает 30 кадров
    this.prev = now;
    const dt = Math.min(raw, 0.05);
    this.cost.frame = lerp(this.cost.frame, raw * 1000, 0.05);
    if (this.lost) return;
    if (this.playing && (this.aliveT = (this.aliveT || 0) + raw) > 15) { this.aliveT = 0; alive.set(true); }
    try { this.frame(dt); } catch (e) { if ((this.fails = (this.fails || 0) + 1) < 8) console.error(e); } // один сбойный кадр не повод останавливать игру
    // держим частоту кадров, меняя внутреннее разрешение
    if (this.playing && target) {
      const ms = 1000 / target;
      this.slowFrames += this.cost.frame > ms * 1.25 ? 1 : this.cost.frame < ms * 1.04 ? -0.5 : 0;
      if (this.slowFrames > 50 && this.scale > 0.55) { this.scale = Math.max(0.55, this.scale - 0.1); this.slowFrames = 0; this.resize(); }
      if (this.slowFrames < -240 && this.scale < 1) { this.scale = Math.min(1, this.scale + 0.1); this.slowFrames = 0; this.resize(); }
      this.slowFrames = clamp(this.slowFrames, -241, 51);
    }
  }

  simulate(dt) {
    const t0 = performance.now();
    this.acc += dt;
    const min = this.timeScale < 0.9 ? 0.0005 : 1 / 90;
    if (this.acc < min) return;
    const n = this.cost.phys > 15 ? 1 : clamp(Math.ceil(this.acc / (1 / 48)), 1, 2), h = Math.min(this.acc / n, 1 / 45);
    this.acc = 0;
    this.world.timestep = h;
    for (let i = 0; i < n; i++) { this.world.step(); this.D.afterStep(h); }
    const t1 = performance.now();
    this.D.update(5);
    const t2 = performance.now();
    this.cost.phys = lerp(this.cost.phys, t1 - t0, 0.1); this.cost.brk = lerp(this.cost.brk, t2 - t1, 0.1);
  }

  frame(dt, first) {
    const now = performance.now() * 0.001;
    const { player: P, rpg, camera: cam } = this;
    this.timeScale = lerp(this.timeScale, this.slow ? 0.16 : 1, 1 - Math.exp(-dt * 7));
    const sim = this.playing || this.demo ? dt * this.timeScale : 0;
    this.time += sim;
    if (sim > 0 && !this.busy) {
      if (this.fireHeld && rpg.fire()) { this.touch?.buzz(45); if (!this.settings.v.auto) this.fireHeld = false; }
      if (this.edge.x || this.edge.y) P.turn(this.edge.x * dt * 2.2, this.edge.y * dt * 1.2);
      const was = this.was ??= new THREE.Vector3(), up = 1.2; P.update(dt); this.simulate(sim); this.trickle(sim);
      if (was.distanceToSquared(P.pos) > 1e-5) { if (was.distanceToSquared(P.pos) < 4) this.throughGlass({ x: was.x, y: was.y + up, z: was.z }, { x: P.pos.x, y: P.pos.y + up, z: P.pos.z }, 0.2); was.copy(P.pos); }
    }
    if (this.intro && !this.demo) this.fly(now);
    rpg.aim = lerp(rpg.aim, this.aimHeld && this.playing ? 1 : 0, 1 - Math.exp(-dt * 13));
    const fov = lerp(this.baseFov(), AIM_FOV, rpg.aim ** 1.5);
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
    rpg.update(Math.max(dt, 1e-4), sim);
    if (this.intro && !this.demo) rpg.view.visible = false;
    this.env.update(sim || (this.playing ? 0 : dt)); // в меню трава и рябь живут
    this.fire.update(sim, cam); this.fx.update(sim, cam);
    if (this.fire.hurt > 0 && !P.fly) { this.hurt = Math.max(this.hurt || 0, Math.min(0.6, this.fire.hurt)); }
    const busy = this.rubble.update(sim);
    let moved = this.env.sync() || busy;
    for (const v of this.views.values()) { if (v.sync()) moved = true; v.volume.update(dt); }
    this.flash.intensity *= Math.exp(-sim * 16); if (this.flash.intensity < 0.5) this.flash.intensity = 0;
    this.hurt = (this.hurt || 0) * Math.exp(-dt * 0.9);
    const U = this.post.grade.uniforms; U.uHurt.value = this.hurt;
    // глаз привыкает: в тёмной комнате картинка светлеет, на улице возвращается
    const c = cam.position, want = clamp(Math.max(0.035, this.skyAt(c.x, c.y, c.z)) ** -0.55, 1, 3.2);
    this.expo = first ? want : lerp(this.expo, want, 1 - Math.exp(-dt * (want > this.expo ? 1.3 : 2.6)));
    U.uExp.value = this.expo * this.settings.v.bright / 100;
    this.shockwave(sim);
    this.audio.update(cam, this.playing ? clamp(this.D.stats.awake / 170, 0, 1) * this.timeScale : 0, this.playing ? this.fire.power : 0);
    // тени перерисовываем, только когда что-то двигалось
    const sh = SHADOW[this.settings.v.shadow];
    const f = this.v3.copy(cam.position).addScaledVector(cam.getWorldDirection(this.dir), sh.half * 0.45);
    if (fitSun(this.sun, f, sh.half, sh.res, this.renderer) || moved || this.D.busy || this.shadowDirty || first) { this.renderer.shadowMap.needsUpdate = true; this.shadowDirty = this.D.busy; }
    this.renderer.info.reset();
    this.fx.setShadow(this.sun);
    this.mirror.render(this.renderer, this.scene, cam);
    this.post.render(dt, this.time + performance.now() * 0.001);
    this.hud.update({ ready: rpg.status, aim: rpg.aim, slow: this.slow, fly: P.fly, perf: this.hud.perf && this.perfText() });
    this.touch?.sync({ aim: !!this.aimHeld, slow: this.slow, fly: P.fly, crouch: P.keys.has('KeyC') });
  }

  /** Облёт двора за главным меню. */
  fly(t) {
    const a = t * 0.06, c = this.camera;
    c.position.set(-4.5 + Math.sin(a) * 2.6, 2.1 + Math.sin(a * 0.7) * 0.6, 11 + Math.cos(a * 0.8) * 1.2);
    c.lookAt(this.v3.set((c.aspect > 1 ? 5 : 2) + Math.sin(a * 0.9 + 1) * 3.5, c.aspect > 1 ? 5.6 : 2.5, -12)); c.updateMatrixWorld();
  }

  /** Кольцо преломления от взрыва расходится по экрану. */
  shockwave(dt) {
    const u = this.post.grade.uniforms.uShock.value;
    this.shockT += dt;
    if (!this.shock || this.shockT > 0.5) { u.w = 0; return; }
    const cam = this.camera, q = this.v3.copy(this.shock.p), d = q.distanceTo(cam.position);
    q.project(cam);
    if (q.z > 1) { u.w = 0; return; }
    const half = Math.tan(cam.fov * Math.PI / 360) * 2 * Math.max(1, d), k = 1 - this.shockT / 0.5;
    u.set(q.x * 0.5 + 0.5, q.y * 0.5 + 0.5, (1.5 + this.shockT * 75) / half, 0.03 * (this.shock.k || 1) * k * k * clamp(14 / d, 0.15, 1));
  }

  dir = new THREE.Vector3();

  perfText() {
    const c = this.cost, i = this.renderer.info.render, s = this.D.stats;
    return `${(1000 / c.frame).toFixed(0)} к/с   ${Math.round(innerWidth * this.ratio)}×${Math.round(innerHeight * this.ratio)}\nфизика ${c.phys.toFixed(1)} мс, разрушение ${c.brk.toFixed(1)} мс\nобломков ${this.D.clusters.size}, движутся ${s.awake}\nмелочи ${this.rubble.count}, очагов ${this.fire.nodes.length}, частиц ${this.fx.n}, вызовов ${i.calls}, треуг. ${(i.triangles / 1000).toFixed(0)}k`;
  }
}

const game = new Game();
window.game = game;
game.init().then(() => { const b = $('play'); b.disabled = false; b.textContent = 'Играть'; document.documentElement.dataset.ready = '1'; })
  .catch((e) => { console.error(e); $('play').textContent = 'Не запустилось'; $('status').textContent = `Ошибка: ${e.message}. Нужен браузер с WebGL2.`; });
