import '@fontsource/pt-sans-narrow/cyrillic-400.css';
import '@fontsource/pt-sans-narrow/cyrillic-700.css';
import '@fontsource/pt-sans-narrow/latin-400.css';
import '@fontsource/pt-sans-narrow/latin-700.css';
import './style.css';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { bakeTextures } from './render/textures.js';
import { createSky, fitSun } from './render/sky.js';
import { BuildingView } from './render/BuildingView.js';
import { Particles } from './render/particles.js';
import { Rubble } from './render/rubble.js';
import { Post } from './render/post.js';
import { Environment } from './world/environment.js';
import { buildKhrushchevka } from './world/khrushchevka.js';
import { DestructionWorld } from './destruction/DestructionWorld.js';
import { Player } from './player/Player.js';
import { RPG7 } from './player/rpg7.js';
import { Audio } from './audio.js';
import { Hud } from './hud.js';
import { Mirror } from './render/mirror.js';
import { Menu } from './ui/menu.js';
import { Touch } from './ui/touch.js';
import { Settings, SHADOW, SMOKE, DEBRIS, GRASS, TEX, REFLECT, isTouch } from './settings.js';
import { LIMITS } from './destruction/DestructionWorld.js';
import { clamp, lerp } from './core/math.js';

const SITES = [
  { type: 'panel', pos: [-15.4, 0, -18], yaw: 0, seed: 3, name: 'панельная' },
  { type: 'brick', pos: [27, 0, -13.4], yaw: -Math.PI / 2, seed: 11, name: 'кирпичная' },
];
const SPAWN = [-13.5, 0, 14.5], SPAWN_YAW = -0.60;
const AIM_FOV = 14; // поле зрения ПГО-7 — 13°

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
    this.audio = new Audio();
    this.hud = new Hud();
    await this.build();

    this.physics = { world: this.world, R: RAPIER, D: this.D };
    this.player = new Player({ physics: this.physics, camera: this.camera, spawn: SPAWN, yaw: SPAWN_YAW });
    this.player.onStep = (k) => this.audio.step(k);
    this.rpg = new RPG7({ scene: this.scene, camera: this.camera, physics: this.physics, player: this.player, fx: this.fx, audio: this.audio, onHit: (h) => this.boom(h) });
    this.post = new Post(r, this.scene, this.camera, this.fx);
    this.mirror.hide.push(this.rpg.view);
    this.timeScale = 1; this.slow = false; this.time = 0; this.acc = 0; this.playing = false; this.expo = 1; this.shockT = 9;
    this.cost = { phys: 0, brk: 0, frame: 16 }; this.scale = 1; this.slowFrames = 0; this.intro = true;
    addEventListener('resize', () => this.resize());
    this.input();
    this.apply(new Set(Object.keys(S)));
    set.onChange((ch) => this.apply(ch));
    await say('Компилирую шейдеры');
    this.player.update(0.001); this.rpg.update(0.001, 0.001);
    this.frame(1 / 60, true);
    await say('');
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
    this.rubble.clear();
    this.env.marks.fill(0); this.env.markDirty = true; this.env.resetCars();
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
      dust: ({ pos, amount, vel, kind, burst }) => { this.fx.dust(...pos, ...vel, amount, dustC[kind], burst); if (pos[1] < 3) this.env.mark(pos[0], pos[2], 2.5 + amount * 2, 1, 0.35 * amount); },
      impact: ({ pos, J, dv, vol, kind }) => {
        this.audio.impact(pos, J, kind);
        if (vol > 0.05) { const a = clamp(Math.sqrt(J / 9000), 0.1, 2.6); this.fx.dust(...pos, 0, 0.4, 0, a, dustC[kind], J > 12000); if (pos[1] < 2.5) this.env.mark(pos[0], pos[2], 1.2 + a * 2, 1, 0.25 * Math.min(1, a)); }
        if (vol > 0.12) this.rubble.burst({ pos, vel: [0, dv * 0.25, 0], spread: 0.35, count: clamp(Math.round(J / 5000), 2, 12), kind, size: 0.07 });
        const d = this.camera.position.distanceTo(this.v3.set(...pos));
        if (J > 9000) this.player?.shake(clamp((J / 90000) * (1 - d / 40), 0, 0.28));
      },
      crack: ({ pos, area }) => { this.audio.crack(pos, area); if (Math.random() < 0.5) this.fx.dust(...pos, 0, -0.3, 0, clamp(area * 0.6, 0.12, 0.7)); },
      detach: (k) => { const p = k.toWorld(k.origin); this.fx.dust(...p, 0, -0.5, 0, clamp(k.vol * 0.35, 0.3, 2.2), dustC[k.cells.values().next().value.el.reinf ? 'concrete' : 'brick']); },
      glass: (g, b, w) => { V(b).breakGlass(g); this.audio.glass(w); this.rubble.burst({ pos: w, vel: [0, 0.3, 0], spread: Math.max(g.w, g.h) * 0.45, count: clamp(Math.round(g.w * g.h * 14), 4, 14), kind: 'glass', size: 0.085 }); },
    };
  }

  boom({ p, dir, n, collider }) {
    const P = [p.x, p.y, p.z], D = this.D;
    this.fx.explosion(p.x + n.x * 0.15, p.y + n.y * 0.15, p.z + n.z * 0.15, dir.x * 0.6 - n.x * 0.5, dir.y * 0.6 - n.y * 0.5, dir.z * 0.6 - n.z * 0.5);
    D.explode(P, [dir.x, dir.y, dir.z]);
    for (const [b, v] of this.views) { const q = b.toRest(P); v.volume.burn(q, 2.3); }
    this.env.explode(p);
    this.rubble.unsettle(p.x, p.y, p.z, 4);
    this.audio.explosion(P);
    this.shock = { p: new THREE.Vector3(p.x, p.y, p.z) }; this.shockT = 0;
    this.flash.position.set(p.x + n.x * 0.6, p.y + n.y * 0.6 + 0.3, p.z + n.z * 0.6); this.flash.intensity = 900;
    const hit = collider && D.byCollider.get(collider.handle);
    if (p.y < 1.6) this.env.mark(p.x, p.z, 3.1, 0, 0.9);
    if (!hit && p.y < 0.4) { // попали в землю
      const [a, c] = this.env.surface(p.x, p.z), hard = a > 90 || c > 90;
      this.fx.dust(p.x, 0.4, p.z, 0, 5, 0, 2.2, hard ? [0.32, 0.31, 0.30] : [0.24, 0.19, 0.14], true);
      for (let i = 0; i < 46; i++) { const t = Math.random() * 6.28, s = 1 + Math.random() * 5; this.rubble.spawn('concrete', p.x, 0.15, p.z, Math.cos(t) * s, 4 + Math.random() * 9, Math.sin(t) * s, 0.03 + Math.random() * 0.1); }
    }
    const d = this.camera.position.distanceTo(p);
    this.player.shake(clamp(1.05 - d / 48, 0.12, 1)); this.touch?.buzz(Math.round(clamp(160 - d * 3, 20, 160)));
    if (d < 7) { const k = (1 - d / 7) * 7, v = this.v3.subVectors(this.camera.position, p).normalize(); this.player.push(v.x * k, 2.5 + k * 0.3, v.z * k); this.hurt = Math.max(this.hurt || 0, 1 - d / 7); }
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
        slow: () => (this.slow = !this.slow), fly: () => { P.fly = !P.fly; P.vy = 0; }, rebuild: () => this.rebuild(), pause: () => this.pause(),
      });
    }
    this.start = () => {
      if (this.playing || $('play').disabled) return;
      this.audio.start(); this.playing = true; this.menu.hide(); this.hud.show(true);
      if (this.intro) { this.intro = false; P.update(0.001); }
      if (this.touch) { this.touch.show(true); if (this.settings.v.full) this.fullscreen(); } else lock();
      navigator.wakeLock?.request('screen').then((w) => { this.wake = w; }).catch(() => {});
      if (!this.greeted) { this.greeted = true; this.hud.hint('Бей по первому этажу у угла: там слабее всего', 6); }
    };
    this.pause = () => {
      if (!this.playing) return;
      this.playing = false; P.keys.clear(); this.fireHeld = this.aimHeld = false; this.edge.x = this.edge.y = 0;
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
    document.addEventListener('mouseleave', () => (this.edge.x = this.edge.y = 0));
    addEventListener('mousedown', (e) => { if (!this.playing) return; if (!document.pointerLockElement) lock(); if (e.button === 0) this.fireHeld = true; if (e.button === 2) this.aimHeld = true; });
    addEventListener('mouseup', (e) => { if (e.button === 0) this.fireHeld = false; if (e.button === 2) this.aimHeld = false; });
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
    if (has('debris')) { const d = DEBRIS[v.debris]; LIMITS.bodies = d.bodies; LIMITS.awake = d.awake; this.rubble.setLimit(d.rubble); }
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
    this.frame(dt);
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
    const n = clamp(Math.ceil(this.acc / (1 / 48)), 1, 2), h = Math.min(this.acc / n, 1 / 45);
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
      if (this.fireHeld && rpg.fire()) { this.touch?.buzz(45); if (!this.touch) this.fireHeld = false; }
      if (this.edge.x || this.edge.y) P.turn(this.edge.x * dt * 2.2, this.edge.y * dt * 1.2);
      P.update(dt);
      this.simulate(sim);
    }
    if (this.intro && !this.demo) this.fly(now);
    rpg.aim = lerp(rpg.aim, this.aimHeld && this.playing ? 1 : 0, 1 - Math.exp(-dt * 13));
    const fov = lerp(this.baseFov(), AIM_FOV, rpg.aim ** 1.5);
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
    rpg.update(Math.max(dt, 1e-4), sim);
    if (this.intro && !this.demo) rpg.view.visible = false;
    this.env.update(sim || (this.playing ? 0 : dt)); // в меню трава и рябь живут
    this.fx.update(sim, cam);
    const busy = this.rubble.update(sim);
    let moved = this.env.syncCars() || busy;
    for (const v of this.views.values()) { if (v.sync()) moved = true; v.volume.update(dt); }
    this.flash.intensity *= Math.exp(-sim * 16); if (this.flash.intensity < 0.5) this.flash.intensity = 0;
    this.hurt = (this.hurt || 0) * Math.exp(-dt * 0.9);
    const U = this.post.grade.uniforms; U.uHurt.value = this.hurt;
    // глаз привыкает: в тёмной комнате картинка светлеет, на улице возвращается
    const c = cam.position, want = clamp(Math.max(0.035, this.skyAt(c.x, c.y, c.z)) ** -0.55, 1, 3.2);
    this.expo = first ? want : lerp(this.expo, want, 1 - Math.exp(-dt * (want > this.expo ? 1.3 : 2.6)));
    U.uExp.value = this.expo * this.settings.v.bright / 100;
    this.shockwave(sim);
    this.audio.update(cam, this.playing ? clamp(this.D.stats.awake / 170, 0, 1) * this.timeScale : 0);
    // тени перерисовываем, только когда что-то двигалось
    const sh = SHADOW[this.settings.v.shadow];
    const f = this.v3.copy(cam.position).addScaledVector(cam.getWorldDirection(this.dir), sh.half * 0.45);
    if (fitSun(this.sun, f, sh.half, sh.res) || moved || this.D.busy || this.shadowDirty || first) { this.renderer.shadowMap.needsUpdate = true; this.shadowDirty = this.D.busy; }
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
    u.set(q.x * 0.5 + 0.5, q.y * 0.5 + 0.5, (1.5 + this.shockT * 75) / half, 0.03 * k * k * clamp(14 / d, 0.15, 1));
  }

  dir = new THREE.Vector3();

  perfText() {
    const c = this.cost, i = this.renderer.info.render, s = this.D.stats;
    return `${(1000 / c.frame).toFixed(0)} к/с   ${Math.round(innerWidth * this.ratio)}×${Math.round(innerHeight * this.ratio)}\nфизика ${c.phys.toFixed(1)} мс, разрушение ${c.brk.toFixed(1)} мс\nобломков ${this.D.clusters.size}, движутся ${s.awake}\nчастиц ${this.fx.n}, вызовов ${i.calls}, треуг. ${(i.triangles / 1000).toFixed(0)}k`;
  }
}

const game = new Game();
window.game = game;
game.init().then(() => { const b = $('play'); b.disabled = false; b.textContent = 'Играть'; document.documentElement.dataset.ready = '1'; })
  .catch((e) => { console.error(e); $('play').textContent = 'Не запустилось'; $('status').textContent = `Ошибка: ${e.message}. Нужен браузер с WebGL2.`; });
