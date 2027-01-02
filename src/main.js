import '@fontsource/pt-sans-narrow/cyrillic-400.css';
import '@fontsource/pt-sans-narrow/cyrillic-700.css';
import '@fontsource/pt-sans-narrow/latin-400.css';
import '@fontsource/pt-sans-narrow/latin-700.css';
import './style.css';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-simd-compat';
import { bakeTextures, developPhotos } from './render/textures.js';
import { createSky, bakeSky, fitSun } from './render/sky.js';
import { Glow } from './render/light.js';
import { Rays } from './render/rays.js';
import { Torch } from './player/torch.js';
import { MOOD, VIEW, setMood, SUN_COLOR, LAMP } from './render/mood.js';
import { RELIEF } from './render/relief.js';
import { BURNS, HITS } from './render/pocks.js';
import { Hail } from './hail.js';
import { JOLT } from './depot.js';
import { BLAST, TNT, plume, scaled, scorch, surge } from './blast.js';
import { Shards } from './render/glass.js';
import { Herd } from './render/herd.js';
import { FELL, MAP, SPAWN, SPAWN_YAW, loaded, loading } from './world/plan.js';
import { City } from './world/city.js';
import { LightVolume } from './render/LightVolume.js';
import { Particles, bakePuffs } from './render/particles.js';
import { Rubble } from './render/rubble.js';
import { Post } from './render/post.js';
import { Falls } from './render/falls.js';
import { Scree } from './render/scree.js';
import { Heap } from './world/heap.js';
import { Environment } from './world/environment.js';
import { DestructionWorld } from './destruction/DestructionWorld.js';
import { Player } from './player/Player.js';
import { INDEX, slots } from './arsenal.js';
import { Inventory } from './ui/inventory.js';
import { Chart } from './ui/map.js';
import { RPG7 } from './player/rpg7.js';
import { Fire } from './fire.js';
import { Volumes } from './render/volumes.js';
import { L } from './world/layers.js';
import { Audio } from './audio.js';
import { Hud } from './hud.js';
import { Mirror } from './render/mirror.js';
import { EYE, REACH, flush } from './render/batch.js';
import { Menu } from './ui/menu.js';
import { Touch } from './ui/touch.js';
import { BOUGHS } from './world/copse.js';
import { Settings, SPANS, eachOf, SHADOW, SMOKE, DEBRIS, LITTER, DUST, LINGER, TALLS, VIEWS, GRASS, TEX, REFLECT, isTouch, alive } from './settings.js';
import { LIMITS } from './destruction/DestructionWorld.js';
import { SolveHost } from './destruction/SolveHost.js';
import { clamp, lerp } from './core/math.js';
import { Governor } from './governor.js';
import { warmup, warmRuin } from './warmup.js';
import { Peels } from './render/peels.js';
import { Strands } from './render/strands.js';
import { Wells } from './world/water.js';
import { Strike } from './strike.js';
import { Charges } from './charges.js';
import { Guns } from './player/guns.js';
import { Drone } from './drone.js';
import { War } from './war/war.js';
import { Home } from './home.js';
import { Toolgun, catalog } from './toolgun.js';
import { SpawnMenu } from './ui/spawnmenu.js';
import { Aftermath } from './aftermath.js';

const AIM_FOV = 14; // поле зрения ПГО-7 — 13°; у оружия со своим прицелом — gun.zoom

const R1 = Math.random, rr = (a, b) => a + (b - a) * R1();
const OUTER = new Set([L.MOSAIC, L.SILICATE, L.REDBRICK]);
/** С какой стороны наружная стена утеплена: 1 — с лица, −1 — с изнанки, 0 — это не утеплённая стена. В подъезде и в магазинах утеплителя нет. */
const padded = (el) => { if (el.kind !== 'wall' || el.t < 0.2 || el.building.small) return 0; const a = OUTER.has(el.front), b = OUTER.has(el.back); return a === b || (a ? el.back : el.front) === L.PODEZD ? 0 : a ? -1 : 1; };
const PAPER = new Set([L.WALLPAPER_A, L.WALLPAPER_B]);

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const tick = () => new Promise((r) => setTimeout(r, 0));
const say = async (t) => { $('status').textContent = t; await tick(); };

class Game {
  async init() {
    await say('Запускаю физику');
    await RAPIER.init();
    await tick(); warmup(RAPIER); try { warmRuin(RAPIER); } catch (e) { console.warn(e); }
    const canvas = $('view');
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    const set = this.settings = new Settings(r.getContext(), params.get('q')), S = set.v;
    const eased = alive.dead && set.lighten(); alive.set(false);
    this.menu = new Menu({ settings: set, onPlay: () => this.start(), onRebuild: () => this.rebuild(), resText: () => this.resText() });
    r.toneMapping = THREE.NoToneMapping;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.shadowMap.autoUpdate = false;
    r.info.autoReset = false;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(70, 1, 0.045, 1200); this.camera.layers.enable(1);
    this.scene.add(this.camera);

    await say('Мешаю бетон и клею обои');
    this.tex = bakeTextures(r, TEX[S.tex]); this.photos = this.develop(S.tex);
    await say('Разгоняю облака');
    setMood(S.season, S.time); this.moodKey = `${S.season}${S.time}`;
    this.sun = createSky(this.scene).sun; await bakeSky(r, this.scene, !S.tex);

    this.R = RAPIER; this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.world.mapNewSoftBodies = () => {}; // мягких тел у нас нет, а обход всех коллайдеров ради них стоит денег каждый шаг
    await say('Кладу асфальт, сажаю берёзы');
    this.mirror = new Mirror();
    this.env = new Environment({ scene: this.scene, tex: this.tex, RAPIER, world: this.world, mirror: this.mirror });
    this.fx = new Particles(r, SMOKE.at(-1).limit, SMOKE[S.smoke].puff);
    this.fx.probe = (x, y, z) => this.skyAt(x, y, z); this.vol = this.fx.vol = new Volumes(this.fx); this.vol.sky = (x, y, z) => this.skyAt(x, y, z); this.vol.ground = (x, y, z) => { const h = this.env.height(x, z), d = this.fire.down(x, y + 2.5, z, 30); return d ? Math.max(h, d.y) : h; }; // на чём стоит столб: дом мог осесть
    this.rubble = new Rubble(this.scene, this.world, RAPIER, this.tex); this.rubble.cam = this.camera.position;
    this.rubble.floor = (x, z) => this.env.height(x, z); this.shards = new Shards({ scene: this.scene, world: this.world, R: RAPIER, floor: this.rubble.floor, sky: (x, y, z) => this.rubble.sky(x, y, z), time: this.env.time }); this.peels = new Peels({ scene: this.scene, world: this.world, R: RAPIER, tex: this.tex, rubble: this.rubble, time: this.env.time }); this.storm = 0; for (const o of [this.peels, this.rubble]) { o.soot = (x, y, z) => { let m = 0; if (this.city) for (const [, v] of this.city.at(x, z)) m = Math.max(m, v.volume.sootAt(x, y, z)); return m; }; o.sky = (x, y, z) => this.skyAt(x, y, z); } this.hold = 0; this.chores = [];
    this.flash = new THREE.PointLight(0xffa25a, 0, 70, 1.7); this.flashK = 16; this.scene.add(this.flash);
    this.fire = new Fire({ scene: this.scene, fx: this.fx, vol: this.vol, world: this.world, R: RAPIER }); this.fire.rubble = this.rubble; this.fire.onPeel = (p) => this.peel(p, 1.3, 1); this.fire.litter = (x, z) => this.env.litter(x, z); this.fire.onAsh = (n) => { this.env.mark(n.x, n.z, n.ex * 1.6, 0, 0.55); this.env.mow(n.x, n.z, n.ex * 0.55); }; this.leaks = []; this.edges = []; this.power = 1;
    this.audio = new Audio();
    this.hud = new Hud(); this.rays = new Rays(this.fx); this.torch = new Torch(this); this.sun.shadow.autoUpdate = false; this.torch.on = MOOD.time === 2 || MOOD.time === 6;
    await this.build();

    this.physics = { world: this.world, R: RAPIER, D: this.D };
    this.player = new Player({ physics: this.physics, camera: this.camera, spawn: SPAWN, yaw: SPAWN_YAW });
    this.player.onStep = (k) => { const q = this.camera.position, [a, c] = this.env.surface(q.x, q.z), out = !this.env.inHouse(q.x, q.z); this.audio.step(k, !out ? 'step' : MOOD.season === 2 ? 'snow' : a > 90 || c > 90 ? 'step' : 'soft'); }; this.rubble.skip = this.shards.skip = this.player.body;
    this.yardHooks(); this.strands = new Strands(this.scene); this.wells = new Wells({ scene: this.scene, time: this.env.time, fx: this.fx, audio: this.audio, land: this.env.land, quench: (...a) => this.fire.quench(...a) });
    this.rpg = new RPG7({ scene: this.scene, camera: this.camera, physics: this.physics, player: this.player, fx: this.fx, audio: this.audio, onHit: (h) => this.boom(h) });
    this.rpg.onPass = (a, b) => this.throughGlass(a, b); this.player.floor = this.rubble.floor; this.D.skip = this.player.body; this.hail = new Hail(this); this.D.pebbles = this.rubble.owned;
    this.strike = new Strike(this); this.charges = new Charges(this); this.guns = new Guns(this); this.drone = new Drone(this); this.war = new War(this); this.toolgun = new Toolgun(this); this.home = new Home(this); this.after = new Aftermath(this);
    this.rpg.onTool = (id) => ({ laser: () => this.strike.call(), charge: () => this.charges.throw(this.rpg.weapon), toss: () => this.guns.toss(this.rpg.hold), fpv: () => this.drone.start() })[id]();
    this.rpg.onGun = (w) => this.guns.fire(w);
    LightVolume.renderer = r;
    this.post = new Post(r, this.scene, this.camera, this.fx);
    this.mirror.hide.push(this.rpg.view);
    this.timeScale = 1; this.slow = false; this.time = 0; this.acc = 0; this.playing = false; this.expo = 1; this.shockT = 9;
    this.cost = { phys: 0, brk: 0, frame: 16, cpu: 0 }; this.gov = new Governor(); this.intro = true; this.tick = 0; this.idle = 0;
    addEventListener('resize', () => (this.stale = true));
    this.input();
    this.apply(new Set(Object.keys(S))); this.resize();
    set.onChange((ch) => this.apply(ch));
    this.guard(r);
    await say('Компилирую шейдеры');
    this.player.update(0.001); this.rpg.update(0.001, 0.001);
    const dry = this.dry(); this.scene.add(dry); r.setRenderTarget(this.post.composer.renderTarget1); r.compile(this.scene, this.camera); this.vol.warm(r, this.camera); r.setRenderTarget(null); this.scene.remove(dry); // и то, чего ещё нет в кадре: иначе первая искра подвесит игру
    this.frame(1 / 60, true);
    this.settle();
    await say(eased ? 'В прошлый раз телефону не хватило памяти, поэтому графика снижена на ступень. Вернуть её можно в настройках.' : '');
    this.prev = performance.now();
    r.setAnimationLoop((t) => this.loop(t));
  }

  async build() {
    if (!this.D) { this.views = new Map(); this.D = new DestructionWorld(RAPIER, this.world, this.hooks()); this.D.host = new SolveHost(); this.city = new City(this); this.pile(); }
    await this.city.build(say);
    if (!this.glow) { await say('Считаю, куда доходит свет'); this.glow = new Glow(this); this.glow.setLevel(this.settings.v.gi); } this.glow.lamps(this.env.street.lights()); this.glow.refresh(true);
    this.fire.bind({ D: this.D, views: this.views, cars: this.env.cars }); this.leaks.length = this.edges.length = 0;
    this.shadowDirty = true;
  }

  /** Первый шаг строит дерево столкновений для обоих домов: пусть это случится до игры. */
  settle() { this.world.timestep = 1e-4; this.world.step(); this.world.step(); }

  /** Потушить всё на карте: пламя гаснет, дым отрывается и расходится, обугленное остаётся как есть. */
  douse() { const n = this.fire.douse(); this.vol.hush(); this.hud.hint(n ? 'Пожар потушен' : 'Ничего не горит'); }
  /** Перенести игрока: на крышу, если нажали на дом, иначе на землю. */
  warp(x, z) {
    const [hx, hz] = MAP.half, P = this.player; x = clamp(x, -hx, hx); z = clamp(z, -hz, hz); const T = this.env.copse.byHandle, h = this.world.castRay(new RAPIER.Ray({ x, y: 140, z }, { x: 0, y: -1, z: 0 }), 150, true, undefined, undefined, P.collider, undefined, (c) => !T.has(c.handle) && !this.env.cars.byHandle.has(c.handle)), g = this.env.height(x, z);
    if (this.war.me) this.war.warp(x, h ? Math.max(g, 140 - h.timeOfImpact) : g, z); else P.put(x, h ? Math.max(g, 140 - h.timeOfImpact) : g, z, this.world, RAPIER); this.city.update?.(1, false); this.hud.hint('Ты на месте');
  }
  slotIds() { return slots(this.settings.v.slots); }
  async rebuild() {
    if (this.busy) return;
    this.busy = true;
    await say('Отстраиваю дома');
    this.toolgun.clear(); this.D.reset();
    this.rubble.clear(); this.shards.clear(); this.fire.clear(); this.fx.clear(); this.vol.clear(); this.rpg.clear(); this.peels.clear(); this.wells.clear(); this.strike.clear(); this.charges.clear(); this.guns.clear(); this.hail.clear(); HITS.clear(); BURNS.clear(); this.drone.stop(false); this.war.reset(); this.rpg.mags = {}; this.after.clear(); this.falls.clear(); this.scree.clear(); this.hold = this.chores.length = 0;
    this.env.reset();
    await this.build(); this.settle();
    say('');
    if (!this.war.me) { const P = this.player; P.put(P.pos.x, P.pos.y, P.pos.z, this.world, RAPIER); } this.chart?.stale(); // остаёшься там, где нажал
    this.busy = false;
    this.hud.hint('Дома отстроены');
  }

  /** Что взлетело, то и упадёт: через секунду-другую вокруг — на крышах, на дороге, во дворе — лежат обломки. */
  litter(p, k) {
    for (let i = Math.round(70 * k); i > 0; i--) {
      const t = R1() * 6.283, d = (2 + 20 * R1() ** 1.4) * k ** 0.6, x = p.x + Math.cos(t) * d, z = p.z + Math.sin(t) * d, y = p.y + 15; if (this.D.buildings.some((b) => b.gap([x, y, z]) < 0.3)) continue;
      this.D.after(0.7 + R1() * 1.8, () => this.heap.drop([x, y, z], [0, 0, 0], rr(0.02, 0.10) * (R1() < 0.15 ? 3 : 1), R1() < 0.5 ? 1 : 0, 0.5));
    }
  }

  /** Завал: насыпь из того, что раскрошилось. Поверхность усыпана обломками плит, кирпичом и прутьями. */
  pile() {
    const H = this.heap = new Heap(this.env.land, { world: this.world, R: RAPIER, D: this.D }), { STEP, CELLS, TX, X0, Z0 } = this.env.land.grid, T = STEP * CELLS, top = (x, z) => this.env.height(x, z);
    const fine = clamp(this.settings.v.debris ?? 1, 0, 3); this.scree = new Scree({ scene: this.scene, tex: this.tex, heap: H, top, most: [2600, 4200, 6000, 8000][fine], thick: [56, 84, 100, 120][fine] });
    H.least = 2.2; // одна граната горы не насыплет
    H.onPour = ({ x, z, vol, brick, r }) => { this.rubble.dress(x, z, r, vol, brick, top); if (!this.mowAt || this.time > this.mowAt) { this.mowAt = this.time + 0.25; if (!this.env.inHouse(x, z)) this.env.mow(x, z, 1.6); } };
    this.falls = new Falls({ views: this.views, top, onLand: ({ p, v, prop, big, obj }) => { // долетело до кучи: кусок лежит там, где упал, а пыль и крошка — не от каждого
      this.bits(p, obj, prop);
      if (prop || R1() < 0.35 || this.time < (this.landAt || 0)) return; this.landAt = this.time + 0.022; const c = MOOD.season === 2 ? [0.5, 0.49, 0.47] : [0.42, 0.40, 0.37];
      this.fx.dust(p[0], p[1] + 0.3, p[2], rr(-1, 1), 1.2, rr(-1, 1), clamp(big * 0.9, 0.6, 2.4), c, true); this.rubble.burst({ pos: [p[0], p[1] + 0.3, p[2]], vel: [0, v * 0.16, 0], spread: big * 0.6, count: 9, kind: R1() < 0.7 ? 'concrete' : 'brick', size: 0.13, fan: 2 + v * 0.16 });
      if (this.time > (this.thudAt || 0)) { this.thudAt = this.time + rr(0.05, 0.16); this.audio.impact(p, 5000 + 2600 * v * big, 'concrete'); const d = this.camera.position.distanceTo(this.v3.set(...p)); this.player?.shake(clamp(0.16 * (1 - d / 70), 0, 0.16), 0.4); }
    } });
    H.onRisen = ({ list, brick, hi }) => { // поверхность горы: битые плиты, кирпич, прутья
      const n = Math.min(list.length, 90 + Math.round(clamp(list.length * STEP * STEP / 2.2, 20, 640) * (0.5 + 0.5 * clamp(hi / 3, 0, 1)))); for (let i = 0; i < n; i += 4) this.chores.push(() => { for (let k = 0; k < 4; k++) { const o = list[(R1() * list.length) | 0][0], x = X0 + (o % this.heap.W) * STEP, z = Z0 + Math.floor(o / this.heap.W) * STEP; this.rubble.dress(x, z, 1.4, 0.4, brick, top); } });
    };
    H.onShelf = ({ x, y, z, vol, brick, r }) => this.rubble.dress(x, z, Math.min(r, 0.9), vol, brick, () => y); H.onCollapse = (el, s) => this.D.giveWay(el, [s.x, s.y, s.z]);
    H.onSlide = (x, y, z, brick) => { if (this.time < (this.slideAt || 0)) return; this.slideAt = this.time + 0.035; this.rubble.burst({ pos: [x, y, z], vel: [0, -0.5, 0], spread: 0.9, count: 5, kind: brick > 0.5 ? 'brick' : 'concrete', size: 0.09, fan: 0.8 }); }; // ручей боя через край пролома
    H.onGrow = (k) => { // квадрат подрос: мелочь выносим наверх, засыпанное забываем, игрока поднимаем
      const x = X0 + ((k % TX) + 0.5) * T, z = Z0 + (Math.floor(k / TX) + 0.5) * T, P = this.player; this.D.ride(x, z, T / 2, (a, b) => this.env.land.lifted(k, a, b), top); this.rubble.float(x, z, T / 2, top); this.D.swallow(x, z, T / 2, top); this.scree.tile(k); this.shadowDirty = true;
      if (P && Math.abs(P.pos.x - x) < T && Math.abs(P.pos.z - z) < T) { const y = top(P.pos.x, P.pos.z); if (P.pos.y < y && P.pos.y > y - 2.2) P.pos.y = y; }
    };
  }

  /** Во что превратилась упавшая панель: ни одна не пропадает, пока её не засыплет. */
  bits(p, el, prop) {
    const S = this.scree; if (prop) { if (R1() < 0.5) S.land(p[0], p[2], { g: 'wood', s: 1, side: L.WOOD, tint: [0.9, 0.9, 0.9] }); return; } if (el.soft && !el.reinf && el.t < 0.05) return;
    const area = el.w * el.h, n = clamp(Math.round(area / 5), 1, 3), s = clamp(Math.sqrt(area / n) * 0.62, 0.5, 2.3), x = p[0], z = p[2];
    if (!el.reinf && el.kind === 'wall') { S.land(x, z, { g: 'wall', s, side: L.SILICATE, tint: [1, 1, 1], n }); return; }
    const r = R1(), side = el.kind === 'slab' ? (r < 0.45 ? L.PARQUET : r < 0.75 ? L.WHITEWASH : L.CONCRETE) : el.outer ? (r < 0.6 ? L.CONCRETE : L.MOSAIC) : r < 0.35 ? L.WALLPAPER_A : r < 0.7 ? L.WALLPAPER_B : L.WHITEWASH;
    S.land(x, z, { g: 'panel', s, h: clamp(el.t, 0.1, 0.26), side, tint: side === L.WHITEWASH ? [0.74, 0.72, 0.66] : [0.95, 0.95, 0.95], n });
  }

  /** Связь разрушений с картинкой и звуком. */
  hooks() {
    const V = (b) => this.views.get(b);
    const dustC = { concrete: [0.50, 0.48, 0.44], brick: [0.56, 0.51, 0.44] };
    return {
      elementChanged: (el) => V(el.building).element(el),
      slump: (p, r, h) => { // подъезд сложился: светлая бетонная пыль вырастает выше крыши и долго стоит
        BURNS.dust(p[0], 5, p[2], clamp(r * 1.3 + h * 0.35, 12, 34));
        const T = this.vol, c = MOOD.season === 2 ? [0.5, 0.49, 0.47] : [0.37, 0.35, 0.32], n = clamp(Math.round(r / 3.5), 2, 6); for (let i = 0; i < n; i++) { const a = R1() * 6.28, q = (i / n) * r; T.ball(p[0] + Math.cos(a) * q, p[1] + h * (0.1 + 0.16 * i), p[2] + Math.sin(a) * q, { wait: 0.5 + i * 0.4, R: clamp(r * 0.75, 4, 15) * rr(0.8, 1.15), life: rr(16, 26) * clamp(0.6 + T.linger / 50, 0.7, 2.4), rise: rr(1.6, 4), hot: 0, grow: 0.9, lag: 0.3, c, fine: 2.8, dens: 0.9, roll: 1.2, squash: 0.8, floor: -0.2, top: h * 1.6 }); }
        for (let i = 0; i < 26; i++) { const a = R1() * 6.28, s = rr(8, 26); this.fx.add(p[0] + Math.cos(a) * 3, rr(0.3, 2), p[2] + Math.sin(a) * 3, Math.cos(a) * s, rr(0.2, 2), Math.sin(a) * s, { wait: rr(1, 2.6), life: rr(8, 18), s0: 1.2, s1: rr(4, 8), c: [c[0] * 0.85, c[1] * 0.85, c[2] * 0.85], a: rr(0.22, 0.4), drag: 1.3, lift: 0.03, swirl: 1.2, jet: 0.6 }); }
      },
      // обвал целиком: стены летят своими моделями, гора под домом растёт сразу по всему следу
      fall: (o) => this.falls?.add(o), mound: (o) => this.heap?.mound(o),
      stirred: (k) => { const v = V(k.building); if (v?.bodyIds.has(k)) v.loose.add(k); },
      soot: (b, q, r, k) => { const v = V(b); if (v) { this.chores.push(() => v.volume.burn(q, r, k, 0)); this.chores.push(() => v.volume.burn(q, r * 0.8, 0.35 + 0.45 * k, 1)); } },
      clusterMesh: (k) => V(k.building).cluster(k),
      clusterRemoved: (k) => V(k.building).remove(k),
      propAdded: (p) => V(p.building).prop(p),
      propRemoved: (p) => V(p.building).remove(p),
      propRoused: (p) => V(p.building).loose.add(p),
      propSwung: (p) => V(p.building)?.swing(p), propStill: (p) => V(p.building)?.calm(p), door: (kind, pos, iron, k) => this.audio.door(kind, pos, iron, k),
      knock: (pos, kind, J) => this.audio.impact(pos, J, kind),
      fluff: (p, P, E) => { const t = p.body.translation(), pos = [t.x, t.y + 0.5, t.z]; this.rubble.flakes({ pos, vel: [0, 2.4, 0], spread: 0.5, count: Math.round(14 + 26 * E), layer: L.FABRIC, tint: 0xe9cf84, size: 0.07, fan: 2.4, thick: 0.6 }); if (!p.char) this.rubble.feathers(pos, 22, [0, 2.2, 0]); },
      spill: ({ pos, vel, vol, brick, r }) => this.heap?.drop(pos, vel, vol * 1.25, brick, r), // раскрошенное ссыпается в завал
      shards: (o) => this.rubble.burst(o), bricks: (o) => this.rubble.bricks(o),
      vacated: (p, r) => { this.rubble.disturb(p[0], p[1], p[2], r); this.shards.disturb(p[0], p[1], p[2], r); },
      // когда рушится всё сразу, на каждый предмет тратим меньше кусков: общее число на экране то же
      shatter: (o) => this.rubble.shatter({ max: clamp(Math.round(70 / (1 + this.storm++ / 14)), 9, 70), ...o }),
      seam: (p, el) => { if (padded(el)) this.rubble.wool(p, 2 + Math.floor(R1() * 4), [0, 0.5, 0], { spread: 0.25 }); },
      dust: ({ pos, amount, vel, kind, burst }) => { this.fx.dust(...pos, ...vel, amount, dustC[kind], burst); if (pos[1] < 3) this.smudge(pos, 2.2 + amount * 1.6, 0.14 * amount); },
      impact: ({ pos, J, dv, vol, kind }) => {
        this.audio.impact(pos, J, kind);
        if (vol > 0.05) { const a = clamp(Math.sqrt(J / 9000), 0.1, 2.6); this.fx.dust(...pos, 0, 0.4, 0, a, dustC[kind], J > 12000); if (pos[1] < 2.5) this.smudge(pos, 1.2 + a * 2, 0.1 * Math.min(1, a)); }
        if (vol > 0.12) this.rubble.burst({ pos, vel: [0, dv * 0.25, 0], spread: 0.35, count: clamp(Math.round(J / 4000), 2, 16), kind, size: 0.07 });
        const d = this.camera.position.distanceTo(this.v3.set(...pos));
        if (J > 15000 && vol > 0.1 && this.time > (this.dentT || 0) && pos[1] < this.env.height(pos[0], pos[2]) + 0.5) { this.dentT = this.time + 0.14; this.env.dent(pos[0], pos[2], J); this.D.unseat(pos[0], pos[2], 1.2, 1.5); }
        if (J > 9000) this.player?.shake(clamp((J / 90000) * (1 - d / 40), 0, 0.2), 0.45);
      },
      // плита разбилась о землю: облако, крошка, оголённая арматура
      wreck: ({ pos, v, E, area, reinf, el }) => {
        const kind = reinf ? 'concrete' : 'brick', n = clamp(area, 0.5, 14); this.fx.dust(...pos, 0, 0.6, 0, clamp(0.5 + n * 0.16 * (0.5 + E), 0.5, 3), dustC[kind], true);
        this.rubble.burst({ pos, vel: [0, v * 0.14, 0], spread: 0.4 + Math.sqrt(n) * 0.35, count: Math.round(14 + n * 8 * (0.4 + E)), kind, size: 0.1, fan: 1.5 + v * 0.28 });
        if (reinf) this.rubble.rods(pos, Math.round(1 + n * 0.5 * (0.3 + E)), [0, v * 0.1, 0], 0.5 + Math.sqrt(n) * 0.3);
        const layer = el.front; if (layer !== undefined) this.rubble.flakes({ pos, vel: [0, v * 0.12, 0], spread: 0.6 + Math.sqrt(n) * 0.3, count: Math.round(4 + n), layer, tint: el.tint ?? 0xffffff, size: 0.07, fan: 2 + v * 0.15 });
        if (pos[1] < 3) this.smudge(pos, 2 + Math.sqrt(n), 0.25);
      },
      crack: ({ pos, area }) => {
        this.audio.crack(pos, area); if (R1() < 0.5) this.fx.dust(...pos, 0, -0.3, 0, clamp(area * 0.6, 0.12, 0.7));
        this.rubble.flakes({ pos, vel: [0, -0.5, 0], spread: 0.3, count: clamp(Math.round(area * 9), 2, 8), layer: L.WHITEWASH, tint: 0xd8d2c4, size: 0.05, fan: 0.8 });
      },
      detach: (k) => { if (!k.cells.size) return; const p = k.toWorld(k.origin); if (k.vol > 0.4) this.glow?.touch(p[0], p[2], 6); this.fx.dust(...p, 0, -0.5, 0, clamp(k.vol * 0.35, 0.3, 2.2), dustC[k.cells.values().next().value.el.reinf ? 'concrete' : 'brick']); },
      // стекло сыплется в обе стороны: наружу кучей под окно, внутрь — по комнате
      glass: (g, b, w, left, P) => {
        const d = this.camera.position.distanceTo(this.v3.set(...w)); g.jag = left; V(b).breakGlass(g, left); if (d < 90) this.audio.glass(w); if (left === 0.04) return;
        let v = [0, 0.2, 0]; if (P) { const x = w[0] - P[0], y = w[1] - P[1], z = w[2] - P[2], l = Math.max(1, Math.hypot(x, y, z)), q = clamp(28 / l, 0.6, 8.5); v = [(x / l) * q, (y / l) * q * 0.4 + 0.3, (z / l) * q]; }
        this.shards.burst(w, g.w, g.h, v, clamp(1.5 - d / 70, 0.5, 1) / (1 + this.storm++ / 260)); if (d > 26) return; // вблизи ещё и отдельные куски: они отскакивают и звенят
        const n = clamp(Math.round((g.w * g.h * 16) / (1 + this.storm / 12)), 2, 22), sp = Math.max(g.w, g.h) * 0.42;
        this.rubble.burst({ pos: w, vel: v, spread: sp, count: n, kind: 'glass', size: 0.06, fan: 1.3 });
      },
      glassGone: (g, b) => V(b).dropTeeth(g),
      hole: (o) => this.hole(o),
      propBroken: (p, pos, o) => { this.spill(p.name, pos, o); if (p.boom) { const P = new THREE.Vector3(pos[0], pos[1] + 0.1, pos[2]), k = p.boom; this.D.after(rr(0.04, 0.3), () => { this.fx.fireball(P.x, P.y, P.z, 0.6 * k); this.detonate(P, new THREE.Vector3(0, -1, 0), { x: 0, y: 1, z: 0 }, 'tank', { size: k }); }); } }, // бочка, баллон, тротил
      decorBroken: (d, w, b) => { this.spill(d.name || d.kind, w, {}); this.home?.broke(d, b); },
      struck: (h, J, p) => this.env.struck(h, J, p),
    };
  }

  /** Бетонная крошка на земле вокруг удара. */
  /** Следы в снегу: левая, правая — через каждый шаг. */
  tread() {
    const P = this.player, q = P.pos, S = this.env.snow, w = this.trod ??= q.clone(), dx = q.x - w.x, dz = q.z - w.z, d = Math.hypot(dx, dz); if (!S.on || P.fly || this.war.me || d > 4) { w.copy(q); return; } if (d < (P.speed > 4.5 ? 1.02 : 0.68)) return; w.copy(q);
    if (this.env.inHouse(q.x, q.z) || q.y - this.env.height(q.x, q.z) > 0.35) return; const s = (this.foot = -(this.foot || 1)) * 0.12, a = dx / d, b = dz / d, x = q.x - b * s, z = q.z + a * s; for (const k of [-0.07, 0.07]) S.press(x + a * k, z + b * k, 0.13, 0.045, 0.022);
  }
  smudge(p, r, k) { this.env.mark(p[0], p[2], r, 1, k * (0.35 + this.fx.dustK)); }

  /** Машины и утварь во дворе сообщают, что с ними случилось. */
  yardHooks() {
    const { rubble, fx, audio } = this, { cars, street } = this.env;
    Object.assign(cars.hooks, {
      glass: (pos, vel, count) => { rubble.burst({ pos, vel, spread: 0.35, count: count >> 1, kind: 'glass', size: 0.03, fan: 2.2 }); for (let i = 0; i < 2; i++) this.shards.throw(pos, vel.map((v) => v * rr(0.3, 1) + rr(-1.2, 1.2)), { pane: 0.6, size: 0.32 }); audio.glass(pos); }, // автомобильное стекло рассыпается в крошку
      sparks: (pos, n) => fx.sparks(...pos, n, { speed: 6 }),
      clang: (pos, J) => { audio.clang(pos, clamp(J / 9000, 0.2, 1)); fx.sparks(...pos, 8, { speed: 4 }); },
      
      tank: (c, pos) => {
        const p = new THREE.Vector3(pos[0], pos[1] + 0.3, pos[2]);
        fx.fireball(p.x, p.y, p.z, 0.72); cars.rupture(c); this.detonate(p, new THREE.Vector3(0, -1, 0), { x: 0, y: 1, z: 0 }, 'tank', { skip: c });
        for (let i = 0; i < 4; i++) this.fire.spot(p.x + rr(-2.4, 2.4), 0.6, p.z + rr(-2.4, 2.4), rr(0.3, 0.7), rr(10, 22), 0.6, true);
      },
    });
    street.onDark = () => { this.glow?.lamps(street.lights()); this.glow?.march(1); }; this.env.onPower = () => { this.glow?.glint(); if (this.env.volt === 0 || this.env.volt === 1) this.glow?.march(1); };
    street.onSmash = (o, t) => {
      if (o.kind === 'tp') { this.env.cut(); fx.sparks(t.x, 1.6, t.z, 90, { speed: 9 }); for (let i = 0; i < 5; i++) this.after.later(rr(0.2, 2.5), () => fx.sparks(t.x + rr(-1, 1), rr(0.3, 1.4), t.z + rr(-1, 1), 30, { speed: 6 })); this.fire.spot(t.x, 0.6, t.z, 0.6, 22, 0.5); }
      if (o.kind === 'tank') this.after.later(rr(0.05, 0.5), () => { // цистерна с горючим: огненный шар и лужа огня
        const p = new THREE.Vector3(t.x, 1.4, t.z); fx.fireball(p.x, p.y, p.z, 2.1); this.detonate(p, new THREE.Vector3(0, -1, 0), { x: 0, y: 1, z: 0 }, 'tbg', { size: 1.1 });
        for (let i = 0; i < 11; i++) this.fire.spot(p.x + rr(-6, 6), 0.6, p.z + rr(-6, 6), rr(0.5, 1), rr(16, 34), 0.7, true);
      });
    };
    this.env.copse.hooks.leaves = (o, p, n, top) => { const d = Math.hypot(o.x - p.x, o.z - p.z) || 1, vx = (o.x - p.x) / d, vz = (o.z - p.z) / d; for (let i = rubble.ration(n); i > 0; i--) { const s = rr(2, 9), k = R1(), a = R1() * 6.28, r = R1() * 2.6; rubble.emit('paper', o.x + Math.cos(a) * r, rr(0.35, 0.95) * top, o.z + Math.sin(a) * r, vx * s, rr(0, 3), vz * s, rr(0.03, 0.055), 1, rr(0.04, 0.07), MOOD.season === 1 || o.K.cell > 4 ? [0.04 + 0.05 * k, 0.09 + 0.08 * k, 0.015] : MOOD.season === 2 ? [0.10, 0.08, 0.06] : [0.30 + 0.35 * k, 0.12 + 0.2 * k, 0.012], L.WHITEWASH, null, 9); } };
    Object.assign(this.env.copse.hooks, { shatter: (o) => rubble.shatter(o), crack: (pos, k) => audio.crack(pos, k), hit: (h, J, p) => { if (!cars.struck(h, J, p)) street.struck(h, J, p); } });
    Object.assign(street.hooks, {
      shatter: (o) => rubble.shatter(o), sparks: (pos, n) => fx.sparks(...pos, n, { speed: 5 }), crack: (pos, k) => audio.crack(pos, k),
      trash: (pos) => { rubble.papers(pos, 16, [0, 3, 0]); rubble.flakes({ pos, vel: [0, 4, 0], spread: 0.5, count: 26, layer: L.SHEET, tint: 0x9a8a6a, size: 0.1, fan: 4, thick: 0.1 }); },
    });
  }

  /** Что высыпается и вытекает из разбитого. */
  spill(name, pos, o) {
    const { rubble: Q, fx } = this, [x, y, z] = pos, bits = (layer, tint, count, size, extra) => Q.flakes({ pos, vel: [0, 1.2, 0], spread: 0.35, count, layer, tint, size, fan: 2.6, ...extra });
    if (name === 'shelf') { if (!o.burnt) Q.papers(pos, 16, [0, 1.5, 0]); } else if (name === 'sofa' || name === 'bed') bits(L.FABRIC, o.burnt ? 0x2a2623 : 0xece4d0, 34, 0.085, { thick: 0.5, fan: 3 }), o.burnt || (name === 'bed' && Q.feathers(pos, 34, [0, 2.5, 0]));
    else if (name === 'tv') { Q.burst({ pos, spread: 0.2, count: 22, kind: 'glass', size: 0.04 }); fx.sparks(x, y, z, 26, { speed: 5 }); } else if (name === 'table' || name === 'cupboard' || name === 'cabinet') bits(L.WHITEWASH, 0xf4f1ea, 18, 0.05, { thick: 0.1 });
    else if (name === 'lamp') { Q.burst({ pos, spread: 0.15, count: 16, kind: 'glass', size: 0.03 }); fx.sparks(x, y, z, 30, { speed: 4 }); this.wire(pos); } else if (name === 'ac' || name === 'fridge' || name === 'socket') { fx.sparks(x, y, z, 20, { speed: 5 }); if (name === 'socket') this.wire(pos); }
  }
  /** Перебитая проводка ещё несколько секунд искрит. */
  wire(w) { if (this.leaks.length < 30) this.leaks.push({ w, t: rr(2.5, 7), next: rr(0.1, 0.6) }); }

  /** Пробоина: отделка летит с обеих сторон, края ещё какое-то время осыпаются. */
  hole({ el, pos, r, n, dir, cluster, heavy, spit = 0 }) {
    const { rubble: Q } = this, out = Math.sign(n[0] * dir[0] + n[1] * dir[1] + n[2] * dir[2]) || 1, big = clamp(Math.round(r * r * 24), 6, 64);
    for (const side of [1, -1]) {
      const exit = side === out, layer = side > 0 ? el.front : el.back, tint = (side > 0 ? el.tint : el.tint2) ?? 0xffffff, sp = exit ? 5 : 3.4, at = pos.map((v, i) => v + n[i] * side * (el.t / 2 + 0.06));
      const soft = layer === L.WALLPAPER_A || layer === L.WALLPAPER_B, tile = layer === L.MOSAIC || layer === L.SILICATE || layer === L.REDBRICK;
      Q.flakes({ pos: at, vel: n.map((v) => v * side * sp), spread: r * 0.8, count: big, layer, tint, size: tile ? 0.05 : 0.075, fan: 2.2, thick: soft ? 0.05 : tile ? 0.3 : 0.16 });
      Q.flakes({ pos: at, vel: n.map((v) => v * side * sp * 0.7), spread: r, count: big, layer: L.WHITEWASH, tint: 0xd9d4c8, size: 0.06, fan: 1.8, thick: 0.25 }); // голая штукатурка из-под обоев
      if (soft || layer === L.ROOF) { // обои рвутся полосами: что-то улетает, что-то повисает на краю; на крыше так же рвётся рубероид
        Q.curls(at, clamp(Math.round(r * r * 7), 3, heavy ? 9 : 16), n.map((v) => v * side * 3), layer, tint, soft ? 0.27 : 0.42, r * 0.7);
        if (!cluster && !heavy) this.chores.push(() => this.peels.fringe({ pos, n, r, layer, tint, side, t: el.t, count: layer === L.ROOF ? clamp(Math.round(3 + r * 3), 4, 8) : clamp(Math.round(2 + r * 3), 2, 7) }));
      }
      if (layer === L.PARQUET) for (let i = clamp(Math.round(r * 9), 4, 16); i > 0; i--) { const q = rr(0.7, 1.1); Q.emit('piece', at[0] + rr(-r, r) * 0.7, at[1], at[2] + rr(-r, r) * 0.7, rr(-3, 3), rr(1, 5), rr(-3, 3), rr(0.15, 0.4), 0.016, 0.052, [0.62 * q, 0.44 * q, 0.27 * q], L.WOOD, null, 12); }
    }
    if (!heavy || R1() < 0.3) for (const side of [1, -1]) { const v = n.map((q) => q * side * (side === out ? 3.2 : 1.8)), p = pos.map((q, i) => q + n[i] * side * (el.t / 2 + 0.15)); this.chores.push(() => { this.fx.dust(...p, ...v, clamp(r * 1.3, 0.35, 1.7), [0.80, 0.78, 0.74], true); this.fx.dust(...p, v[0] * 0.3, 0.15, v[2] * 0.3, clamp(r, 0.3, 1.2), [0.74, 0.72, 0.68]); }); } // белая пыль от штукатурки и бетона
    if (spit) this.chores.push(() => this.spew(el, pos, r, n.map((v) => v * spit)));
    const away = [dir[0] * 3, 1.2, dir[2] * 3], many = heavy ? 0.6 : 1;
    const pad = padded(el); if (pad) { // наружная стена утеплена изнутри: бетон или кирпич, на нём стекловата, сверху штукатурка и обои
      Q.wool(pos, Math.round(clamp(r * r * 8, 3, 16) * many), away, { spread: r * 0.5 });
      if (!cluster) this.chores.push(() => this.peels.batts({ pos, n, r, side: pad, t: el.t, count: clamp(Math.round((2 + r * 3.5) * many), 2, 8) })); // когда пролом уже открылся
    }
    if (el.reinf && el.t > 0.1) Q.rods(pos, Math.round(clamp(r * 3.5, 1, 6) * many), away, r * 0.5);
    if (!cluster && !heavy && el.t < 0.35 && R1() < 0.6) { const u = Math.hypot(n[0], n[2]) > 0.3 ? [-n[2], 0, n[0]] : [1, 0, 0], q = rr(-0.6, 0.6) * r; this.peels.cable([pos[0] + u[0] * q, pos[1] + (n[1] ** 2 > 0.5 ? 0 : r * 0.95), pos[2] + u[2] * q], n.map((v) => v * (R1() < 0.5 ? 1 : -1)), rr(0.35, 1.3)); }
    if (this.edges.length < 40) this.edges.push({ pos, n, r: r * 1.08, t: rr(2, 4.5), el });
    if (el.kind === 'wall' && el.t < 0.5 && el.lo[1] > 0.3 && R1() < 0.28) this.wire([pos[0] + rr(-0.3, 0.3), pos[1] + r * 0.8, pos[2] + rr(-0.3, 0.3)]);
  }

  /** Попали снаружи: стена выплёвывает своё нутро обратно на улицу. Крупное падает под стену, мелкое долетает метров до восьми. n смотрит на улицу. */
  spew(el, pos, r, n) {
    const Q = this.rubble, k = Math.min(1.6, r / 0.55), at = pos.map((v, i) => v + n[i] * (el.t / 2 + 0.1)), kind = el.reinf ? 'concrete' : 'brick', go = (v, up) => [n[0] * v, up, n[2] * v];
    if (el.bond) Q.bricks({ pos: at, vel: go(4.2, 1.2), vol: 0.1 * k, kit: { lays: el.bond.lays, tint: el.tint }, spread: r * 0.6, fan: 1.7 });
    for (const [v, up, count, size, fan] of [[1.6, 0.4, 26, 0.2, 1.2], [3.2, 1.2, 34, 0.13, 2], [6, 2.2, 34, 0.07, 3.2]]) Q.burst({ pos: at, vel: go(v, up), spread: r * 0.6, count: Math.round(count * k), kind, size, fan });
    if (el.reinf) for (let i = Q.ration(Math.round(22 * k)); i > 0; i--) { const s = rr(0.1, 0.24) * (R1() < 0.3 ? rr(1.4, 2.2) : 1), q = rr(0.7, 1.1), v = rr(0.8, 5); Q.emit('shard', at[0] + rr(-r, r) * 0.5, at[1] + rr(-r, r) * 0.5, at[2] + rr(-r, r) * 0.5, n[0] * v + rr(-1.5, 1.5), rr(0, 3), n[2] * v + rr(-1.5, 1.5), s, rr(0.05, 0.11), s * rr(0.6, 1), [q, q * 0.97, q * 0.91], R1() < 0.5 ? L.CONCRETE : L.CORE); }
    for (let i = 0; i < 3; i++) this.heap?.drop([at[0] + n[0] * rr(0.2, 0.9) + rr(-0.5, 0.5), at[1], at[2] + n[2] * rr(0.2, 0.9) + rr(-0.5, 0.5)], [0, 0, 0], 0.09 * k, el.reinf ? 0 : 1);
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
      q.next = rr(0.08, 1.1); fx.sparks(...q.w, Math.round(rr(4, 16)), { speed: rr(1.5, 4), dir: [0, -0.3, 0], size: 0.009, life: 0.7 });
    }
  }

  // ---------------------------------------------------------------- попадание
  /** Чем сейчас ударили: у каждого оружия свой срок дыма и огня (инвентарь → ползунки). */
  cause(id) { const q = this.each[id]; this.vol.span = q ? SPANS[q[0]] : null; this.fire.rule(q ? SPANS[q[1]] : null); }

  boom(h) {
    if (this.war.landed(h)) return; const { p, dir, n, round } = h, D = this.D, V3 = THREE.Vector3; this.cause(h.by || round);
    const car = h.collider && this.env.cars.byHandle.get(h.collider.handle), cell = h.collider && D.byCollider.get(h.collider.handle);
    const hull = h.collider && this.city.poke(h.collider.handle, 800), J = JOLT[round], light = J?.light || ['heat', 'rpg26', 'at4', 'rkg3'].includes(round);
    const jet = { heat: 1, tandem: 1.25, metis: 1.5, jav: 1.45, rpg26: 0.9, at4: 0.95, rpg29: 1.35, rpg28: 1.7, nlaw: 1.3, stugna: 1.55, rkg3: 0.8 }[round] ?? J?.jet, fog = { tbg: 1, shmel: 1.35, kornet: 1.56 }[round] ?? J?.fog, k = this.power ** 0.42 * (jet || fog || 1);
    if (jet) {
      // струя пробивает всё по прямой, поджигая то, что за преградой
      const P = [p.x, p.y, p.z], d = [dir.x, dir.y, dir.z], path = D.pierce(P, d, { R: 0.3 * Math.min(1.5, k), reach: 14 * k, layers: Math.round(4 + 3 * this.power) });
      let far = p.clone(); const lot = { n: (light ? 1 : 2) + (R1() < 0.25 ? 1 : 0) }, lit = (fn) => { if (lot.n-- > 0) fn(); };
      path.forEach((q, i) => {
        far = new V3(...q.p);
        D.after(q.d / 900, () => {
          this.fx.sparks(...q.p, 46, { dir: d.map((v) => v * 1.1), speed: 16, spread: 0.55, temp: 1.1, size: 0.018, life: 0.8 }); this.fx.sparks(...q.p, 18, { dir: q.n, speed: 7, spread: 0.9 });
          for (const [b, v] of this.city.near(q.p, 2)) { const r = b.toRest(q.p); v.volume.burn(r, 0.85, 0.9); v.volume.burn(r, 1.25, 0.9, 1); }
          const c = this.env.cars.byHandle.get(q.handle); if (c) { this.env.cars.dent(c, this.env.cars.local(c, q.p), d, 0.6, 0.25); this.env.cars.breakGlass(c); c.tank = Math.min(c.tank, rr(0.6, 3.5)); this.fire.car(c, 0.35); }
          else if (q.obj?.isProp && q.obj.alive) lit(() => this.fire.prop(q.obj, 0.14)); else if (i && R1() < 0.3) lit(() => this.fire.spot(q.p[0] + d[0] * 0.6, q.p[1], q.p[2] + d[2] * 0.6, rr(0.12, 0.25), rr(14, 30), 0.14));
        });
      });
      const len = far.distanceTo(p); for (let s = 0; s < len; s += 0.35) this.fx.add(p.x + dir.x * s, p.y + dir.y * s, p.z + dir.z * s, dir.x * 6, dir.y * 6, dir.z * 6, { life: 0.22, s0: 0.10, s1: 0.28, c: [0.1, 0.09, 0.08], a: 0.9, t: 1.25, cool: 5, drag: 3 });
      if (path[1]) this.fire.blast(path[1].p.map((v, i) => v + d[i] * 0.8), 2.4 * k, 0.4, lot);
      if (light) this.detonate(p, dir, n, 'heat'); else { this.detonate(p, dir, n, 'tandem', { hit: !!cell, size: jet * 0.86 }); if (path[1]) D.after(0.09, () => this.detonate(new V3(...path[1].p).addScaledVector(dir, -0.25), dir, { x: -dir.x, y: -dir.y, z: -dir.z }, 'bit', { size: jet, vent: 1.5 })); }
      return;
    }
    if (fog) {
      // пролом стены, облако внутри, через долю секунды — объёмная вспышка
      let q = p.clone().addScaledVector(new V3(n.x, n.y, n.z), 0.5), wall = cell?.el && cell.el.t < 0.55 && !cell.cluster;
      if (wall) {
        D.pierce([p.x, p.y, p.z], [dir.x, dir.y, dir.z], { R: 0.48, reach: 1, layers: 1 });
        const a = p.clone().addScaledVector(dir, cell.el.t / Math.max(0.35, Math.abs(dir.x * n.x + dir.y * n.y + dir.z * n.z)) + 0.08), ray = this.rpg.ray; Object.assign(ray.origin, { x: a.x, y: a.y, z: a.z }); Object.assign(ray.dir, { x: dir.x, y: dir.y, z: dir.z });
        const t = this.world.castRay(ray, 1.7, true); q = a.addScaledVector(dir, t ? Math.max(0, t.timeOfImpact - 0.35) : 1.35);
      }
      this.fx.cloud(q.x, q.y, q.z, k); this.fx.sparks(p.x, p.y, p.z, 30, { dir: [n.x, n.y, n.z], speed: 6 }); this.audio.impact([p.x, p.y, p.z], 60000, 'concrete'); this.player.shake(0.15);
      D.after(0.26, () => { this.fx.fireball(q.x, q.y, q.z, 1.05 * k); this.detonate(q, dir, n, 'tbg', { size: fog }); if (car) { car.tank = Math.min(car.tank, rr(0.1, 1.2)); this.fire.car(car, 1); } });
      return;
    }
    if (J?.act === 'screen') { this.audio.impact([p.x, p.y, p.z], 30000, 'metal'); this.guns.screen(p); return; }
    if (J?.act === 'spill') { this.fx.fireball(p.x + n.x * 0.5, p.y + n.y * 0.5 + 0.2, p.z + n.z * 0.5, 0.6); this.audio.explosion([p.x, p.y, p.z], 0.4); this.guns.spill(p.clone().addScaledVector(new V3(n.x, n.y, n.z), 0.1), [n.x, n.y, n.z]); for (let i = 0; i < 9; i++) { const a = R1() * 6.283, s = rr(2, 6); this.guns.gobs.push({ p: p.clone().add(new V3(n.x * 0.4, n.y * 0.4 + 0.2, n.z * 0.4)), v: new V3(Math.cos(a) * s + n.x * 4, rr(1, 5), Math.sin(a) * s + n.z * 4), t: 0 }); } return; }
    if (J?.act === 'hop' && n.y > 0.5) { this.fx.sparks(p.x, p.y, p.z, 16, { dir: [0, 1, 0], speed: 6 }); this.audio.impact([p.x, p.y, p.z], 9000, 'concrete'); const q = p.clone(); q.y += 2.1; D.after(0.22, () => this.detonate(q, new V3(0, -1, 0), { x: 0, y: 1, z: 0 }, J.blast, { hit: false, size: J.size })); return; } // подпрыгнула и рванула над землёй
    if (J?.blast) { this.detonate(p, dir, n, J.blast, { hit: !!h.collider && !!(cell || hull), size: J.size }); if (car && R1() < 0.8) { car.tank = Math.min(car.tank, rr(3, 9)); this.fire.car(car, 0.4); } return; }
    this.detonate(p, dir, n, { carl: 'he84', ags30: 'vog', m32: 'vog' }[round] || (BLAST[round] ? round : 'frag'), { hit: !!h.collider && !!(cell || hull) });
    if (car && R1() < 0.75) { car.tank = Math.min(car.tank, rr(3, 10)); this.fire.car(car, 0.4); }
  }

  /** Грунт из воронки: комья летят во все стороны и остаются лежать, дёрн и асфальт — пластами. r — радиус воронки. */
  soil(x, z, r) {
    const Q = this.rubble, [a, c] = this.env.surface(x, z), hard = a > 90 || c > 90, snow = MOOD.season === 2, n = Math.round(clamp(r * r * 64, 90, 720) * clamp(this.rubble.maxLive / 1600, 0.45, 1)), V = 5.2 + 2.6 * Math.sqrt(r);
    const jets = Array.from({ length: 11 }, () => [R1() * 6.28, rr(0.55, 1.25)]); // выброс идёт лучами
    for (let i = 0; i < n; i++) {
      const J = jets[i % 11], t = R1() < 0.6 ? J[0] + rr(-0.16, 0.16) : R1() * 6.28, up = R1() < 0.6 ? J[1] + rr(-0.12, 0.12) : rr(0.5, 1.35), v = V * rr(0.45, 1.25), q = r * Math.sqrt(R1()) * 0.75, e = (0.035 + R1() ** 3.2 * 0.2) * (0.75 + 0.12 * r), k = rr(0.6, 1.15), clay = R1() < 0.3;
      Q.emit('concrete', x + Math.cos(t) * q, 0.25 + R1() * 0.5, z + Math.sin(t) * q, Math.cos(t) * Math.cos(up) * v, Math.sin(up) * v, Math.sin(t) * Math.cos(up) * v, e * rr(0.8, 1.3), e * rr(0.6, 0.95), e, clay ? [0.24 * k, 0.15 * k, 0.085 * k] : [0.12 * k, 0.088 * k, 0.06 * k]);
    }
    for (let i = Math.round(clamp(r * 11, 8, 46)); i > 0; i--) { // пласты с травой или асфальтом сверху
      const t = R1() * 6.28, v = V * rr(0.35, 0.8), up = rr(0.6, 1.25), s = rr(0.14, 0.42) * (0.7 + r * 0.12), k = rr(0.7, 1.1), co = snow && !hard ? [0.8 * k, 0.84 * k, 0.9 * k] : hard ? [0.5 * k, 0.5 * k, 0.5 * k] : MOOD.season === 1 ? [0.42 * k, 0.62 * k, 0.28 * k] : [0.8 * k, 0.78 * k, 0.6 * k];
      Q.emit('piece', x + Math.cos(t) * r * 0.85, 0.35, z + Math.sin(t) * r * 0.85, Math.cos(t) * Math.cos(up) * v, Math.sin(up) * v, Math.sin(t) * Math.cos(up) * v, s, hard ? rr(0.05, 0.1) : rr(0.06, 0.12), s * rr(0.6, 1.1), co, hard ? L.ASPHALT : snow ? L.WHITEWASH : L.GRASS, null, 9);
    }
    const d = hard ? [0.20, 0.185, 0.165] : [0.155, 0.115, 0.078]; // крупные струи даёт сам взрыв, здесь — земля между ними
    for (const [t, up] of jets) for (let i = Math.round(2 * this.fx.mult + 1); i > 0; i--) { const v = V * rr(0.5, 1.5), k = rr(0.8, 1.25); this.fx.add(x + Math.cos(t) * r * 0.4, 0.3, z + Math.sin(t) * r * 0.4, Math.cos(t) * Math.cos(up) * v, Math.sin(up) * v, Math.sin(t) * Math.cos(up) * v, { life: rr(1.1, 2.4), s0: 0.16 * r, s1: rr(0.45, 0.85) * r, c: d.map((q) => q * k), a: rr(0.6, 0.9), drag: 1.1, lift: -7.5, swirl: 0.4 }); }
  }

  /** Взрыв с полным набором последствий. */
  detonate(p, dir, n, id, { skip = null, hit = true, size = 1, vent = 1, kg = (TNT[id] || 1) * size ** 3 } = {}) {
    if (!BLAST[id].bomb) this.fx.rise = plume(kg);
    const B = BLAST[id], k = size * (id === 'tank' ? 1 : this.power ** 0.42), P = [p.x, p.y, p.z], D = this.D, Q = this.rubble;
    const shards = Math.round((B.frags || 0) * size ** 3); // тяжёлых осколков столько, сколько корпуса; у гранат их хватает только на стену, в которую попали
    const earth = !B.bomb && n.y > 0.5 && p.y < 1 + this.env.height(p.x, p.z) && !this.env.inHouse(p.x, p.z), [sa, sc] = earth ? this.env.surface(p.x, p.z) : [0, 0], stony = sa > 90 || sc > 90;
    if (B.fx && id !== 'tbg' && id !== 'tank') { if (earth) this.fx.burst(p.x, p.y, p.z, 0.27 * B.fx * k, { hard: stony, snow: MOOD.season === 2 && !stony }); else this.fx.explosion(p.x + n.x * 0.15, p.y + n.y * 0.15, p.z + n.z * 0.15, dir.x * 0.6 - n.x * 0.5, dir.y * 0.6 - n.y * 0.5, dir.z * 0.6 - n.z * 0.5, B.fx * k, 0.8, [n.x, n.y, n.z]); }
    const o = scaled(B, k); o.born = D.time; // дома, которые проснутся от взрыва позже, догонят ту же волну
    const aim = [dir.x, dir.y, dir.z], burst = (only) => { if (B.bomb) D.bomb(P, aim, { ...o, frames: 2.9 * kg ** (1 / 3) }, only); else D.explode(P, aim, o, only); const force = Math.min(3, o.push ** 0.5); if (B.vent) D.vent(P, aim, B.vent * k * vent, force, only); if (B.wave) D.wave(P, aim, B.wave * k, force, only, B.bomb ? o.core : 0, B.fog); }, burn = (b, v) => { const q = b.toRest(P); for (const [r, a, ch] of [[B.soot * k, !B.bomb ? 0.95 : id === 'odab' ? 0.8 : 0.5, 0], [B.scar * k * (B.bomb ? 1.35 : 1), B.bomb ? 0.5 : 0.72, 1]]) for (let i = 0, m = Math.ceil(r / 2.2), hide = !ch && v.volume.within(q); i < m; i++) this.chores.push(() => v.volume.burn(q, r, a, ch, i, m, hide)); };
    const lick = scorch(kg); if (lick) BURNS.add(p.x, p.y, p.z, lick * (B.fog ? 1.15 : 1)); const sear = (b, v) => { if (lick && v) for (let i = 0; i < 5; i++) this.chores.push(() => v.volume.sear(b.toRest(P), lick * 0.8, B.fog ? 0.95 : 0.7, i, 5)); }; if (lick) for (const [b, v] of this.city.near(P, lick)) sear(b, v);
    for (const [b, v] of this.city.near(P, B.soot * k + 1)) { burn(b, v);
      if (B.bomb || Math.abs(n.y) > 0.5 || B.soot < 1 || id === 'tbg' && !hit) continue; // пробоина в фасаде: чёрная гарь вокруг и языки копоти вверх по стене
      const q = b.toRest(P), r = B.soot * k; this.chores.push(() => { v.volume.burn(q, r * 1.15, 1, 1); for (let i = 1; i < 5; i++) v.volume.burn([q[0] + rr(-0.3, 0.3) * r, q[1] + i * 0.55 * r, q[2]], r * (0.95 - i * 0.13), 0.95 - i * 0.16, 0); }); }
    this.chores.push(() => Q.scorch(...P, B.soot * k * 1.1, 0.25 + B.fire * 0.7));
    burst(null);
    const wall = this.city.blast(P, Math.max(o.R + 0.5, o.panels, o.raze > 11 ? o.raze + 12 : o.raze || 0, Math.min(B.bomb ? 20 : 12, o.decor * 5)), o.glass, (b) => { burst(b); if (o.raze) D.after(0.4, () => D.collapse.tear(b)); burn(b, this.views.get(b)); sear(b, this.views.get(b)); this.chores.push(() => this.peel(P, B.scar * k * 0.9)); if (shards) this.chores.push(() => this.riddle(P, shards, b)); }, 1.6);
    if (o.glass > 12) this.env.quarter.shake(o.glass, p, (t, f) => D.after(t, f));
    if (!B.bomb && B.fx >= 0.5 && B.rays >= 30 && this.strike.comets.length < 20) for (let i = 0, m = Math.round(3 * k); i < m; i++) this.strike.comet(this.v3.set(p.x + n.x * 0.3, Math.max(0.3, p.y + n.y * 0.3), p.z + n.z * 0.3), 0.55, rr(7, 17), n); // дымящие куски летят по дугам
    const rays = Math.round(B.rays * Math.min(2, k) * (earth ? 1.5 : 1)), at = p.clone(), N = { x: n.x, y: n.y, z: n.z }; if (earth) at.y += 0.5; for (let left = rays; left > 0; left -= 24) this.chores.push(() => this.shrapnel(at, N, Math.min(24, left), (earth || B.bomb ? 20 : 11) * k));
    const far = this.env.quarter.scar(p, (B.bomb ? 4.2 : B.R) * k) || (wall && Math.hypot(n.x, n.z) > 0.5 ? { p: P, n: [n.x, 0, n.z] } : null); // соседний дом стоит, но стену выщербило
    if (far) for (let i = Math.round(clamp(26 * B.R * k, 14, 90)); i > 0; i--) { const s = rr(0.03, 0.16), v = rr(2, 8), q = rr(0.35, 0.6); Q.emit('concrete', far.p[0] + far.n[0] * 0.2, far.p[1] + rr(-0.5, 0.5), far.p[2] + far.n[2] * 0.2, far.n[0] * v + rr(-2.5, 2.5), rr(-1, 4), far.n[2] * v + rr(-2.5, 2.5), s, s * rr(0.5, 1), s, [q, q * 0.96, q * 0.9]); }
    this.chores.push(() => this.shards.blow(P, clamp(1.6 * o.push ** 0.5, 1.2, 6)));
    if (B.bomb) this.litter(p, k); if (shards) { HITS.add(p.x, p.y, p.z, shards); this.chores.push(() => this.riddle(P, shards)); } if (this.hail.on) this.hail.burst(p, n, shards || B.rays * 6, kg);
    const stir = () => this.heap.stir(p.x, p.z, 9 * Math.max(1, k)); stir(); for (const t of [1.1, 3, 7]) D.after(t, stir); if (p.y < 4) { const r = 1.1 * B.yard ** 0.6 * k; this.scree.blast(p.x, p.y, p.z, r * 1.3, (x, y, z, s) => this.rubble.burst({ pos: [x, y, z], vel: [(x - p.x) * 2.2, 5 + 4 * R1(), (z - p.z) * 2.2], spread: s * 0.3, count: 5, kind: 'concrete', size: 0.1 + s * 0.07, fan: 3 })); this.heap.dig(p.x, p.z, r, 0.6 * B.yard ** 0.6 * k); } this.env.blast(p, B.yard * k, skip); this.chores.push(() => this.peel(P, B.scar * k * 0.9), () => this.felt(P, B.scar * k)); this.charges.shock(p, 1.3 * B.yard * k); this.after.blast(p, B.yard * k);
    Q.unsettle(p.x, p.y, p.z, 4.5 * k, 5 * k); this.war.blast(p, kg); if (!this.env.inHouse(p.x, p.z)) this.env.snow.blast(p.x, p.z, kg, Math.max(0, p.y - this.env.height(p.x, p.z)));
    this.audio.explosion(P, B.yard * k);
    this.fire.blast(P, B.fireR * k, B.fire, B.bomb ? undefined : { n: Math.ceil(B.fire * 6) }); if (B.bomb) this.fire.embers(P, (B.fog ? 11 : 6.5) * k, (2 + 12 * B.fire) * Math.min(1.6, k)); if (hit && !B.bomb && B.yard > 0.5 && B.fire > 0.1 && R1() < 0.35 + B.yard * 0.3) { const m = Math.abs(n.y) < 0.5 ? [-n.x, 0, -n.z] : aim; D.after(0.25, () => this.fire.lodge(P, m, B.yard * k, Math.ceil(B.fire * 4))); } if (B.yard * k > 0.5 && this.env.inHouse(p.x, p.z)) D.after(0.09, () => this.chores.push(() => this.fire.spurt(P, B.yard * k, B.fire))), D.after(0.7, () => this.chores.push(() => this.fire.seep(P, B.bomb ? 2.4 * k : k)));
    this.shock = { p: new THREE.Vector3(p.x, p.y, p.z), k: B.yard * k }; this.shockT = 0;
    this.flash.position.set(p.x + n.x * 0.6, p.y + n.y * 0.6 + 0.3, p.z + n.z * 0.6); this.flash.intensity = 900 * Math.min(8, B.yard * k); this.flashK = B.bomb ? 14 : 22;
    if (p.y < 1.8) this.env.mark(p.x, p.z, 3.1 * k * (id === 'heat' ? 0.6 : 1), 0, 0.9);
    if (B.pit && p.y < 1.3 + this.env.height(p.x, p.z) && !this.env.inHouse(p.x, p.z)) { const [a, c] = this.env.surface(p.x, p.z); this.env.crater(p.x, p.z, B.pit * k * (a > 90 || c > 90 ? 0.8 : 1) * clamp(1.25 - Math.max(0, p.y) * 0.6, 0.45, 1), 0.42); if (!B.bomb) this.soil(p.x, p.z, B.pit * k); }
    if (!hit && p.y < 0.4) { // попали в землю
      const [a, c] = this.env.surface(p.x, p.z), hard = a > 90 || c > 90;
      this.fx.dust(p.x, 0.4, p.z, 0, 5, 0, 2.6, hard ? [0.32, 0.31, 0.30] : [0.24, 0.19, 0.14], true);
    }
    const d = this.camera.position.distanceTo(p), r = 7 * B.yard * k;
    this.player.shake(clamp((1.05 - d / 48) * Math.sqrt(B.yard * k), 0.1, 1)); this.touch?.buzz(Math.round(clamp(160 * B.yard - d * 3, 20, 220)));
    if (d < r) { const q = (1 - d / r) * 7, v = this.v3.subVectors(this.camera.position, p).normalize(); this.player.push(v.x * q, 2.5 + q * 0.3, v.z * q); this.hurt = Math.max(this.hurt || 0, 1 - d / r); }
  }

  /** Волна срывает обои: целые полосы отстают от потолка и свешиваются. */
  /** Взрыв на крыше: рубероид сорвало с бетона, по краю голого пятна торчат длинные завитые языки. Одинаково и на домах, и на магазинах. */
  felt(P, r) {
    for (const [b] of this.city.near(P, r)) {
      const q = b.toRest(P); for (const el of b.elements) {
        if (el.front !== L.ROOF || Math.abs(el.n[1]) < 0.6) continue; const l = el.toLocal(q); if (Math.abs(l[2]) > 0.9 + el.t / 2 || l[0] < -0.2 || l[1] < -0.2 || l[0] > el.w + 0.2 || l[1] > el.h + 0.2) continue;
        const pos = b.toWorld(el.toRest(l[0], l[1], 0)), n = b.toWorld(el.toRest(l[0], l[1], 1)).map((v, i) => v - pos[i]); this.peels.fringe({ pos, n, r: clamp(r * 0.5, 0.45, 2.2), layer: L.ROOF, tint: el.tint ?? 0xffffff, side: 1, t: el.t, count: clamp(Math.round(4 + r * 2), 5, 10), edge: Math.min(3.4, r * 0.55) }); return;
      }
    }
  }

  peel(P, r, left = 14) {
    for (const [b, v] of this.city.near(P, r)) {
      const q = b.toRest(P);
      for (const el of b.elements) {
        if (left <= 0) return; if (el.kind !== 'wall' || Math.hypot(el.pos[0] - q[0], el.pos[1] - q[1], el.pos[2] - q[2]) > r + 1) continue;
        for (const side of [1, -1]) {
          const layer = side > 0 ? el.front : el.back; if (!PAPER.has(layer) || R1() < 0.45) continue;
          const at = el.lo.map((lo, i) => lerp(lo, el.hi[i], R1())); at[1] = el.hi[1] - 0.05; const l = el.toLocal(at), c = el.locate(l[0], l[1]); if (!c || c.cluster) continue;
          let len = 0; const free = (x, y) => { const c = el.locate(x, y); return c && !c.cluster; }, want = rr(0.5, 1.4); while (len < want && free(l[0], l[1] - len - 0.15) && free(l[0] - 0.27, l[1] - len - 0.15) && free(l[0] + 0.27, l[1] - len - 0.15)) len += 0.1; if (len < 0.35) continue; // полоса висит на стене, а не поперёк окна
          const rest = el.toRest(l[0], l[1], side * (el.t / 2 + 0.006)), w = b.toWorld(rest), t = b.toWorld(el.toRest(l[0], l[1], side * (el.t / 2 + 1))), n = w.map((x, i) => (t[i] - x) / (1 - 0.006));
          left--; const born = this.time; this.chores.push(() => { if (this.time - born > 0.6) return; this.peels.sheet({ root: w, n, len, layer, tint: (side > 0 ? el.tint : el.tint2) ?? 0xffffff }); for (let y = 0.2; y < len * 1.1; y += 0.3) v.volume.burn([rest[0], rest[1] - y, rest[2]], 0.42, 0.75, 1); }); // под полосой голая стена
        }
      }
    }
  }

  /** Крупные осколки пробивают наружные стены насквозь. N осколков разлетаются шаром, поэтому вдвое дальше их на стену приходится вчетверо меньше. */
  riddle(P, N, only = null) {
    const { D } = this; let left = [60, 44, 30, 18][this.gov.ease];
    for (const b of only ? [only] : D.buildings) {
      if (b.gap(P) > 45) continue; const p = b.toRest(P), { len, depth: Z } = b.size, inside = p[0] > 0 && p[0] < len && Math.abs(p[2]) < Z;
      for (const el of b.elements) {
        if (left <= 0) return; if (el.kind !== 'wall' || el.soft || el.cells.size > 46 || !(b.outer ? el.outer : el.lo[0] < 0.02 || el.hi[0] > len - 0.02 || el.lo[2] < 0.02 - Z || el.hi[2] > Z - 0.02)) continue;
        const d = [p[0] - el.pos[0], p[1] - el.pos[1], p[2] - el.pos[2]], l = Math.max(1.5, Math.hypot(...d)), dot = (d[0] * el.n[0] + d[1] * el.n[1] + d[2] * el.n[2]) / l, out = (el.pos[0] - len / 2) * el.n[0] + el.pos[2] * el.n[2] > 0 ? 1 : -1;
        if (!inside && dot * out < 0) continue; const many = (N * 0.015 * Math.abs(dot) * el.w * el.h * (inside && !b.small ? 0.4 : 1)) / (12.57 * l * l), n = Math.min(5, Math.floor(many + R1())); if (!n) continue;
        const big = clamp(N / 20000, 0.1, 1) * clamp(14 / l, 0.25, 1), q = []; for (let i = 0; i < n; i++) q.push({ x: rr(0.25, el.w - 0.25), y: rr(0.25, el.h - 0.25), r: rr(0.07, 0.15) + 0.6 * big * R1() ** 3 }); left -= n;
        D.enqueue([{ at: D.time + surge(l) + 0.1, run: () => D.perforate(b, el, P, q, { push: 0.8, craze: 0.35 }) }]);
      }
    }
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
      if (!c && w[1] < 0.3 && N[1] > 0.7) { const [sa, sc] = this.env.surface(w[0], w[2]), stony = sa > 90 || sc > 90; fx.kick(w[0], w[1], w[2], stony, rr(0.8, 1.6)); for (let j = 0; j < 2; j++) { const s = rr(0.012, 0.04), q = stony ? rr(0.18, 0.32) : rr(0.09, 0.16); Q.emit('concrete', w[0], w[1] + 0.05, w[2], x * 2 + rr(-1.5, 1.5), rr(1.5, 5), z * 2 + rr(-1.5, 1.5), s, s * 0.8, s, [q, q * (stony ? 0.96 : 0.76), q * (stony ? 0.9 : 0.55)]); } continue; }
      if (c?.el) {
        const el = c.el, b = el.building, q = c.cluster ? c.cluster.toRest(w) : b.toRest(w), front = el.toLocal(q)[2] > 0;
        this.views.get(b).volume.burn(q, rr(0.28, 0.5), 1, 1);
        Q.flakes({ pos: w, vel: N.map((v) => v * 2.5), spread: 0.05, count: 4, layer: front ? el.front : el.back, tint: (front ? el.tint : el.tint2) ?? 0xffffff, size: 0.045, fan: 1.6 });
        Q.burst({ pos: w, vel: N.map((v) => v * 4.5), spread: 0.04, count: 3, kind: el.reinf ? 'concrete' : 'brick', size: 0.035, fan: 2.4 }); // осколок выкрошил сам бетон
        if (R1() < 0.3) fx.add(w[0] + N[0] * 0.05, w[1], w[2] + N[2] * 0.05, N[0] * 2.4, N[1] * 2 + 0.3, N[2] * 2.4, { life: rr(0.7, 1.6), s0: 0.06, s1: rr(0.35, 0.8), c: [0.36, 0.34, 0.30], a: 0.5, drag: 3, lift: -0.4 });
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
      this.touch = new Touch({ torch: () => this.torch.toggle(),
        settings: this.settings, player: () => P, playing: () => this.playing, isAim: () => this.aimHeld,
        look: (dx, dy) => P.look(dx, dy, 0.0056 * sens()),
        fire: (on) => { this.fireHeld = on; if (on) this.fireTap = true; }, aim: () => (this.aimHeld = !this.aimHeld),
        cabin: () => this.war.cabin(), boom: () => this.charges.blow(), slot: (i) => this.settings.set('slot', i), bag: () => this.openBag(), spawn: () => this.openSpawn(), slow: () => (this.slow = !this.slow), fly: () => { if (P.ride) return; P.fly = !P.fly; P.vy = 0; }, ride: () => this.act(), rebuild: () => this.rebuild(), douse: () => this.douse(), pause: () => this.pause(),
      });
    }
    /** Действие: сесть или выйти, дверь, выключатель, подрыв зарядов. */
    this.act = (key) => { if (this.war.me) return this.war.toggle(); if (this.home.use()) return; if ((!key || !this.charges.count) && this.war.near()) this.war.toggle(); else if (key) this.charges.blow(); };
    // инвентарь: время стоит, пока выбираешь
    this.openBag = () => { if (!this.playing || this.bag) return; this.bag = true; this.fireHeld = this.fireTap = false; this.edge.x = this.edge.y = 0; P.keys.clear(); this.hud.show(false); this.chart?.tick(false); this.touch?.show(false); this.inventory.show(true); if (document.pointerLockElement) document.exitPointerLock(); };
    this.closeBag = (back = true) => { if (!this.bag) return; this.bag = false; this.inventory.show(false); if (this.shop) { this.shop = false; this.spawnMenu.show(false); } if (this.atlas) { this.atlas = false; this.chart.show(false); } if (!back) return; this.hud.show(true); if (this.touch) this.touch.show(true); else lock(); };
    this.openMap = () => { if (!this.playing || this.bag) return; this.bag = this.atlas = true; this.fireHeld = this.fireTap = false; this.edge.x = this.edge.y = 0; P.keys.clear(); this.hud.show(false); this.touch?.show(false); this.chart.show(true); if (document.pointerLockElement) document.exitPointerLock(); };
    this.openSpawn = () => { if (!this.playing || this.bag || this.war.me || this.drone.on) return; this.bag = this.shop = true; this.fireHeld = this.fireTap = false; this.edge.x = this.edge.y = 0; P.keys.clear(); this.hud.show(false); this.chart?.tick(false); this.touch?.show(false); this.spawnMenu.show(true); if (document.pointerLockElement) document.exitPointerLock(); };
    this.spawnMenu = new SpawnMenu({ list: () => catalog(this), now: () => this.toolgun.what, pick: (id) => this.toolgun.choose(id), onClose: () => this.closeBag() });
    this.chart = new Chart({ env: this.env, D: () => this.D, player: () => P, close: () => this.closeBag(), go: (x, z) => { this.warp(x, z); this.closeBag(); } });
    $('mini').addEventListener('pointerup', (e) => { e.preventDefault(); this.openMap(); });
    this.inventory = new Inventory({ settings: this.settings, onClose: () => this.closeBag(), row: (it) => this.menu.row(it) });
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
      this.closeBag(false); this.playing = false; alive.set(false); P.keys.clear(); this.fireHeld = this.fireTap = this.aimHeld = false; this.edge.x = this.edge.y = 0;
      this.hud.show(false); this.chart?.tick(false); this.touch?.show(false); this.audio.sleep(); this.wake?.release?.().catch(() => {}); this.wake = null;
      if (document.pointerLockElement) document.exitPointerLock();
      this.menu.show(true);
    };
    document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement && !this.bag) this.pause(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.pause(); });
    document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && this.touch) this.pause(); });
    addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('blur', () => P.keys.clear());
    addEventListener('keydown', (e) => {
      if (e.code === 'F3') { e.preventDefault(); this.settings.set('perf', !this.settings.v.perf); return; }
      if (!this.playing) { if (e.code === 'Escape' && !e.repeat) this.menu.view('main'); return; }
      if (e.code === 'KeyI' || e.code === 'Tab') { e.preventDefault(); if (!e.repeat) { if (this.bag) this.closeBag(); else this.openBag(); } return; }
      if (e.code === 'KeyQ') { e.preventDefault(); if (!e.repeat) { if (this.shop) this.closeBag(); else this.openSpawn(); } return; }
      if (e.code === 'KeyM') { if (!e.repeat) { if (this.atlas) this.closeBag(); else this.openMap(); } return; }
      if (this.bag) { if (e.code === 'Escape') this.closeBag(); return; }
      if (['Space', 'ArrowUp', 'ArrowDown', 'Tab'].includes(e.code)) e.preventDefault();
      P.keys.add(e.code);
      if (e.repeat) return;
      const num = /^Digit[1-9]$/.test(e.code) ? +e.code[5] - 1 : -1; if (num >= 0) { if (this.war.me) this.war.pick(num); else if (num < 4) this.settings.set('slot', num); }
      if (e.code === 'KeyE') this.act(true);
      if (e.code === 'KeyT') this.slow = !this.slow;
      if (e.code === 'KeyF') this.torch.toggle();
      if (e.code === 'KeyV' && P.ride) this.war.cabin(); else if (e.code === 'KeyV') { P.fly = !P.fly; P.vy = 0; }
      if (e.code === 'KeyR') this.rebuild();
      if (e.code === 'KeyX') this.douse();
      if (e.code === 'KeyG' && this.toolgun.on) this.toolgun.next();
      if (e.code === 'Escape' && !document.pointerLockElement) this.pause();
    });
    addEventListener('keyup', (e) => P.keys.delete(e.code));
    if (isTouch) return;
    addEventListener('mousemove', (e) => {
      if (!this.playing || this.bag) return;
      P.look(e.movementX, e.movementY, 0.0021 * sens());
      // захват курсора может быть запрещён (встроенный просмотр): тогда у края окна камера доворачивает сама
      const f = (v, n) => { const q = v / n; return q < 0.06 ? 1 - q / 0.06 : q > 0.94 ? -(q - 0.94) / 0.06 : 0; };
      this.edge.x = document.pointerLockElement ? 0 : f(e.clientX, innerWidth); this.edge.y = document.pointerLockElement ? 0 : f(e.clientY, innerHeight);
    });
    addEventListener('wheel', (e) => { if (this.toolgun.held) { this.toolgun.reach = clamp(this.toolgun.reach * (e.deltaY > 0 ? 0.88 : 1.14), 2, 30); return; } if (this.playing && !this.bag && e.deltaY && this.war.me) this.war.pick((this.war.me.arm + (e.deltaY > 0 ? 1 : this.war.me.arms.length - 1)) % this.war.me.arms.length); else if (this.playing && !this.bag && e.deltaY) this.settings.set('slot', (this.settings.v.slot + (e.deltaY > 0 ? 1 : 3)) % 4); }, { passive: true });
    document.addEventListener('mouseleave', () => (this.edge.x = this.edge.y = 0));
    addEventListener('mousedown', (e) => { if (!this.playing) return; if (!document.pointerLockElement) lock(); if (e.button === 0) this.fireHeld = this.fireTap = true; if (e.button === 2) this.aimHeld = true; });
    addEventListener('mouseup', (e) => { if (e.button === 0) this.fireHeld = false; if (e.button === 2) this.aimHeld = false; });
  }

  develop(q) { return developPhotos(this.renderer, this.tex, TEX[q]).then((n) => { this.tex.photos = n; this.shadowDirty = true; return n; }).catch((e) => { console.warn('фото', e); return 0; }); }

  /** Видеопамять могут отобрать в любой момент: не падаем, а восстанавливаем картинку, разрушения остаются. */
  guard(r) {
    const cv = r.domElement;
    cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; $('status').textContent = 'Телефон забрал видеопамять, восстанавливаю картинку'; this.pause(); });
    cv.addEventListener('webglcontextrestored', () => {
      this.settings.lighten(); const S = this.settings.v;
      bakeTextures(r, TEX[S.tex], this.tex); this.develop(S.tex); this.texSize = S.tex; bakeSky(r, this.scene, !S.tex); bakePuffs(r, SMOKE[S.smoke].puff, this.fx.puffs); this.glow.setLevel(S.gi, true); this.glow.refresh();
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
    const v = this.settings.v, has = (...k) => k.some((q) => ch.has(q)), r = this.renderer; let relit = false;
    if (has('tex') && this.texSize !== v.tex) { if (this.texSize !== undefined) { bakeTextures(r, TEX[v.tex], this.tex); this.develop(v.tex); } this.texSize = v.tex; }
    if (has('season', 'time', 'fall')) {
      const key = `${v.season}${v.time}`; if (key !== this.moodKey) { this.moodKey = key; setMood(v.season, v.time); bakeSky(r, this.scene, !v.tex); relit = true; this.torch.toggle(v.time === 2 || v.time === 6); this.sun.color.copy(SUN_COLOR); this.sun.userData.fit = false; this.shadowDirty = true; }
      this.after.sun0 = this.sun.intensity = MOOD.k; this.env.lit = v.lit; this.env.setMood(v.fall);
    }
    if (has('lit') && this.env.lit !== v.lit) { this.env.lit = v.lit; this.env.power(); this.glow.lamps(this.env.street.lights()); relit = true; }
    if (has('rays')) this.rays.setLevel(v.rays);
    if (has('gi') && this.glow.level !== v.gi) { this.glow.setLevel(v.gi); relit = true; }
    if (relit) { this.glow.refresh(!this.playing); for (const V of this.views.values()) V.volume.relight(); }
    this.hail.enable(v.hail); this.rubble.setSolid(v.bits); RELIEF.value = v.relief; this.env.snow.setLevel(v.snow);
    if (has('grass') && this.grassLvl !== v.grass) {
      this.grassLvl = v.grass; this.env.setGrass(GRASS[v.grass]);
    }
    if (has('view')) { const k = VIEWS[v.view] ?? 1, all = k === Infinity; REACH.far = all ? 40 : k; REACH.lod = clamp(k ** 0.6, 0.5, 2.5); VIEW.fog = all ? 0.06 : k ** -0.85; MOOD.mist = MOOD.mist0 * VIEW.fog; this.scene.fog.density = MOOD.mist; this.camera.far = k > 1.5 ? 3200 : 1200; this.camera.updateProjectionMatrix(); this.env.copse.touch?.(); }
    if (has('mini')) document.body.classList.toggle('mini', v.mini);
    if (has('smoke')) { this.fx.setLevel(SMOKE[v.smoke]); this.vol.setLevel(v.smoke); } if (has('vfx')) this.vol.setFlat(!v.vfx); this.vol.shady = !!v.shade;
    if (has('litter')) { this.rubble.setLimit(LITTER[v.litter].bits); this.shards.setLimit(LITTER[v.litter].glass); LIMITS.ghosts = LITTER[v.litter].lumps; this.env.copse.keep = BOUGHS[v.litter]; }
    this.fx.dustK = DUST[v.dust]; if (has('linger')) this.vol.setLinger(LINGER[v.linger]); this.vol.tall = TALLS[v.tall] ?? 1; this.each = eachOf(v.each); this.power = v.power / 100;
    if (has('flames')) { this.fire.level = v.flames; if (!v.flames) this.fire.clear(); } this.fire.creep = v.creep;
    Object.assign(this.rpg.cfg, { power: v.power / 100, speed: v.rspeed / 100, reload: v.reload, spread: v.spread / 100, drop: v.drop, salvo: v.salvo, recoil: v.recoil / 100 });
    if (has('slots', 'slot')) { const ids = slots(v.slots), i = clamp(v.slot, 0, 3); this.rpg.select(INDEX[ids[i]], !this.playing); this.hud.slots(ids, i); }
    this.inventory?.sync();
    if (has('shadow')) { this.sun.userData.fit = false; this.shadowDirty = true; }
    if (has('ao', 'bloom', 'smaa', 'smoke')) { const key = `${v.ao}${v.bloom}${v.smaa}${SMOKE[v.smoke].res}`; if (key !== this.postKey) { this.postKey = key; this.post.configure({ ao: [false, 'half', 'full'][v.ao], bloom: v.bloom, smaa: v.smaa, fx: SMOKE[v.smoke].res }); } }
    if (has('res', 'mirror', 'ao', 'bloom', 'smaa', 'autoRes', 'debris', 'smoke')) { this.gov.reset(); this.relief(); this.stale = true; }
    this.post.grade.uniforms.uFilm.value = v.film ? 1 : 0;
    this.player.shakeK = v.shake / 100; this.player.invert = v.invert;
    this.hud.perf = v.perf;
    this.audio.setVolume(v.vol / 100, v.amb / 100, v.siren, v.crackle);
    this.touch?.applySettings(v);
  }

  /** Скамейки, столбы и машины, пока стоят, рисуются пачкой, а сорванные — поодиночке, и это другой шейдер. Собираем его заранее: в бою каждый такой стоил телефону заметной остановки. */
  dry() {
    const G = new THREE.Group(), seen = new Set(), add = (g, m) => { for (const q of [].concat(m)) { if (!q || seen.has(q)) continue; seen.add(q); const o = new THREE.Mesh(g, q); o.castShadow = o.receiveShadow = true; o.frustumCulled = false; G.add(o); } };
    for (const o of this.env.street.items) for (const [g, m] of [...o.mesh, ...(o.extras || [])]) add(g, m); for (const [g, m] of this.env.cars.lone()) add(g, m); return G;
  }

  /** Сколько счёта позволено процессору при текущей нагрузке. */
  relief() {
    const e = this.gov.ease, d = DEBRIS[this.settings.v.debris], k = [1, 0.7, 0.5, 0.35][e];
    LIMITS.awake = Math.round(d.awake * k); LIMITS.bodies = Math.round(d.bodies * [1, 0.9, 0.8, 0.7][e]); this.rubble.maxLive = Math.round(d.live * k); LIMITS.props = Math.round(110 * k);
    this.vol.load = [1, 0.8, 0.62, 0.45][Math.max(e, Math.min(3, Math.ceil(this.gov.step / 2)))]; this.fx.mult = this.fx.base * [1, 0.85, 0.7, 0.5][e]; this.fx.fill = this.fx.fill0 * [1, 0.85, 0.7, 0.55][e] * (this.gov.step > 2 ? 0.75 : 1); this.budget = [3, 2.4, 1.9, 1.4][e]; this.lag = [0, 0, 1, 2][e]; Herd.haste = [1, 1.15, 1.4, 1.8][e];
  }

  /** Плотность картинки внутри и на самом экране: внутренняя плавает, экранная постоянна. */
  get ratio() { const full = (devicePixelRatio || 1) * this.settings.v.res / 100; return Math.max(0.25, Math.min(full, 1.3), full * this.gov.scale); } // мельче 1,3 точки на пиксель страницы картинка превращается в кашу
  resText() { const k = (devicePixelRatio || 1) * this.settings.v.res / 100; return `${Math.round(innerHeight * k)}p`; }

  /**
   * Вызывать только перед отрисовкой кадра. Смена размера стирает холст: если сделать это после отрисовки, на экран уйдёт
   * чёрный кадр. Поэтому холст меняется лишь вместе с окном, а разрешение под нагрузкой — внутри постобработки.
   */
  resize() {
    const w = innerWidth, h = innerHeight, pr = this.ratio, d = devicePixelRatio || 1, out = Math.max(d * this.settings.v.res / 100, Math.min(d, 2)), key = `${w} ${h} ${out}`;
    this.stale = false;
    if (key !== this.canvasKey) { this.canvasKey = key; this.renderer.setPixelRatio(out); this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
    this.post.setSize(w, h, pr);
    this.mirror.setSize(w * pr, h * pr, REFLECT[this.settings.v.mirror]);
  }

  /** Вертикальный угол обзора; на узком экране расширяем, чтобы не смотреть в щёлку. */
  baseFov() {
    const v = this.settings.v.fov, a = this.camera.aspect;
    return a >= 1.25 ? v : Math.min(92, 2 * Math.atan(Math.tan(v * Math.PI / 360) * 1.25 / a) * 180 / Math.PI);
  }

  /** Сколько неба видно из точки: 1 — улица, около 0 — глухая комната. */
  skyAt(x, y, z) { let m = 1; if (this.city) for (const [, v] of this.city.at(x, z)) m = Math.min(m, v.volume.at(x, y, z)); return m; }

  v3 = new THREE.Vector3();

  loop(now) {
    const raw = (now - this.prev) / 1000, target = this.settings.v.autoRes;
    if (!this.playing && raw < 0.03) return; // в меню хватает 30 кадров
    if (!this.playing && this.idle < 6 && !this.busy && (this.idleT = (this.idleT || 0) + raw) > 0.4) { this.idleT = 0; this.idle++; this.settle(); } // холостые шаги, чтобы физика докомпилировалась в меню
    if (this.playing && this.gov.skip((now - (this.beat || now)) / 1000, target)) { this.beat = now; return; }
    this.beat = this.prev = now;
    const dt = Math.min(raw, 0.08), t0 = performance.now();
    this.cost.frame = lerp(this.cost.frame, raw * 1000, 0.05);
    if (this.lost) return;
    if (this.playing && (this.aliveT = (this.aliveT || 0) + raw) > 15) { this.aliveT = 0; alive.set(true); }
    // разрешение и нагрузку подбираем до отрисовки, а не после: иначе кадр пропадёт
    if (this.playing && target && this.gov.update(raw * 1000, this.cost.last || 0, target)) { this.relief(); this.stale = true; }
    try { if (this.stale) this.resize(); this.frame(dt); } catch (e) { if ((this.fails = (this.fails || 0) + 1) < 8) console.error(e); } // один сбойный кадр не повод останавливать игру
    this.cost.last = performance.now() - t0; this.cost.cpu = lerp(this.cost.cpu, this.cost.last, 0.05);
  }

  simulate(dt) {
    const t0 = performance.now();
    this.acc += dt;
    const min = this.timeScale < 0.9 ? 0.0005 : 1 / 90;
    if (this.acc < min) return;
    // Падать всё должно с настоящей скоростью при любых кадрах: шаг длиннее или шагов больше, но время не теряем.
    const n = clamp(Math.ceil(this.acc * (this.cost.phys > 5 ? 30 : 48) - 0.05), 1, 3), h = Math.min(this.acc / n, 1 / 28);
    this.acc = 0;
    this.world.timestep = h;
    for (let i = 0; i < n; i++) { this.war.step(h); this.D.step(); this.D.afterStep(h); }
    const t1 = performance.now();
    this.D.update(clamp(this.budget + 5 - (t1 - t0), 1.2, this.budget)); // физика съела кадр — разрушение подождёт до следующего
    const t2 = performance.now();
    this.spent = t2 - t0; this.cost.phys = lerp(this.cost.phys, t1 - t0, 0.1); this.cost.brk = lerp(this.cost.brk, t2 - t1, 0.1);
  }

  frame(dt, first) {
    const now = performance.now() * 0.001;
    const { player: P, rpg, camera: cam } = this;
    this.timeScale = lerp(this.timeScale, this.slow ? 0.16 : this.hold > 0 ? 0.3 : 1, 1 - Math.exp(-dt * (this.hold > 0 ? 25 : 6))); this.hold -= dt;
    const sim = (this.playing && !this.bag) || this.demo ? dt * this.timeScale : 0;
    this.time += sim;
    this.toolgun.update(dt, sim); this.home.update(dt); if (this.D.doors.walk(P.pos, P.vel, dt) === 'lock') this.hud.hint('Заперто. Выстрели в замок, выбей с разбега или взорви', 2.2);
    if (sim > 0 && !this.busy) {
      if (this.drone.on) { if (this.fireTap && this.drone.hold < 0) this.drone.stop(); this.fireHeld = false; }
      else if (this.war.me) this.war.drive(dt, sim); else if (!this.toolgun.on && (this.fireHeld || this.fireTap) && rpg.fire()) { const G = rpg.weapon.gun; this.touch?.buzz(G && !G.shot ? 14 : 45); if (!this.settings.v.auto && !G?.auto || rpg.tool === 'fpv') this.fireHeld = false; }
      this.fireTap = false; // короткое нажатие могло начаться и кончиться между кадрами
      if (this.edge.x || this.edge.y) P.turn(this.edge.x * dt * 2.2, this.edge.y * dt * 1.2);
      const was = this.was ??= new THREE.Vector3(), up = 1.2; P.update(dt); this.tread(); this.simulate(sim); this.trickle(sim);
      if (was.distanceToSquared(P.pos) > 1e-5) { if (was.distanceToSquared(P.pos) < 4) this.throughGlass({ x: was.x, y: was.y + up, z: was.z }, { x: P.pos.x, y: P.pos.y + up, z: P.pos.z }, 0.2); was.copy(P.pos); }
    }
    for (const t = performance.now(); this.chores.length && performance.now() - t < (this.chores.length > 60 ? 3.5 : 2);) this.chores.shift()(); // мелкие последствия взрыва разносим по кадрам
    if (sim > 0) { this.after.update(sim); this.storm *= Math.exp(-sim * 3); if (this.env.land.update()) this.shadowDirty = true; this.heap.update(sim); if (this.falls.update(sim)) this.shadowDirty = true; }
    this.drone.update(dt, sim); const rolled = this.war.update(dt, sim); this.strike.update(sim, this.playing && rpg.tool === 'laser'); this.charges.update(sim); this.guns.update(sim); this.peels.update(sim); this.wells.update(sim); this.strands.update(this.D.hangs);
    if (this.intro && !this.demo) this.fly(now);
    rpg.aim = lerp(rpg.aim, this.aimHeld && this.playing && !this.war.me && rpg.tool !== 'fpv' && !rpg.weapon.gun?.tool && !(rpg.weapon.gun && rpg.refilling) ? 1 : 0, 1 - Math.exp(-dt * 13));
    const fov = this.war.me ? lerp(this.baseFov(), this.war.me.K.info.heli ? 22 : 13, this.war.zoom) : this.drone.on || this.drone.lost > 0 ? 96 : lerp(this.baseFov(), rpg.weapon.gun?.zoom || (rpg.tool === 'toss' ? 48 : AIM_FOV), rpg.aim ** 1.5);
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
    rpg.update(Math.max(dt, 1e-4), sim);
    if ((this.intro && !this.demo) || this.war.me || this.drone.on || this.drone.lost > 0) rpg.view.visible = false;
    this.env.update(sim || (this.playing ? 0 : dt)); // в меню трава и рябь живут
    this.fire.update(sim, cam); this.fx.update(sim, cam); if (this.vol.update(sim, cam, this.fx.wind)) this.fx.visible = true;
    if (this.fire.hurt > 0 && !P.fly) { this.hurt = Math.max(this.hurt || 0, Math.min(0.6, this.fire.hurt)); }
    if ((this.playing || this.demo) && !this.busy && !this.bag) this.city.update(dt, rpg.aim > 0.5 || this.fireHeld || !rpg.weapon.gun); this.city.breathe(sim || (this.playing ? 0 : dt));
    this.env.cars.eye = cam.position; this.hail.update(); const busy = this.rubble.update(sim, this.spent) || rolled; this.shards.update(sim, cam.position);
    let moved = this.env.sync(sim) || busy; if (!this.busy && this.tick % 7 === 0) for (const [, v] of this.city.live) if (v?.batch?.tidy(now * 1000)) break; // улёгшееся склеиваем, по одной странице за раз
    if (!this.busy) for (const [, v] of this.city.live) { if (v.sync()) moved = true; v.volume.update(dt); if (this.tick % 3 === 0) v.refine(); } // пока дома отстраиваются, старые модели уже разобраны
    this.flash.intensity *= Math.exp(-sim * this.flashK); if (this.flash.intensity < 0.5) this.flash.intensity = 0;
    this.hurt = (this.hurt || 0) * Math.exp(-dt * 0.9);
    const U = this.post.grade.uniforms; U.uHurt.value = this.hurt;
    // глаз привыкает: в тёмной комнате картинка светлеет, на улице возвращается
    const c = cam.position, sky = Math.max(0.035, this.skyAt(c.x, c.y, c.z)), want = clamp(sky ** -0.74 * (1 + 0.5 * (1 - sky)), 1, 7.5);
    this.expo = first ? want : lerp(this.expo, want, 1 - Math.exp(-dt * (want > this.expo ? 1.3 : 2.6)));
    this.vol.u.uGain.value = this.expo ** -0.6; // глаз в тёмной комнате привык к темноте, но пламя не должно слепить
    U.uExp.value = this.expo * MOOD.expo * this.settings.v.bright / 100;
    this.shockwave(sim);
    this.audio.update(cam, this.playing ? clamp(this.D.stats.awake / 170, 0, 1) * this.timeScale : 0, this.playing ? this.fire.power : 0);
    this.lampLights(cam);
    // тени перерисовываем, только когда что-то двигалось, и не чаще, чем нужно глазу
    const sh = SHADOW[this.settings.v.shadow];
    const f = this.v3.copy(cam.position).addScaledVector(cam.getWorldDirection(this.dir), sh.half * 0.45);
    this.tick++; if (moved || this.D.busy) this.shadowDirty = true;
    if (fitSun(this.sun, f, sh.half, sh.res, this.renderer) || first || (this.shadowDirty && this.tick % (sh.every + this.lag) === 0)) { this.renderer.shadowMap.needsUpdate = this.sun.shadow.needsUpdate = true; this.shadowDirty = false; }
    const dim = clamp((0.75 - this.skyAt(c.x, c.y, c.z)) * 2, 0, 1), beam = this.torch.update(dt, cam, dim), cones = beam ? [beam] : []; if (beam && this.tick % 2 === 0) this.renderer.shadowMap.needsUpdate = this.torch.light.shadow.needsUpdate = true;
    this.renderer.info.reset(); if (!this.busy) this.glow.update(dt, this.D.stats.awake < 24);
    this.env.follow(cam, sh.half); this.env.snow.update(dt, cam.position, this.fire.nodes);
    this.fx.setShadow(this.sun); this.rays.update(this.sun, dim, this.after.seen || 0, cones); EYE.copy(cam.position); EYE.zoom = Math.min(1, 1.73 / cam.projectionMatrix.elements[5]); flush(this.renderer);
    if (first || (this.tick + 1) % 2 === 0) this.mirror.render(this.renderer, this.scene, cam); // отражению хватает половины кадров
    this.post.render(dt, this.time + performance.now() * 0.001);
    this.hud.update({ tool: rpg.tool, range: this.strike.range, charges: this.charges.count, ready: rpg.status, load: rpg.refilling, left: rpg.weapon.gun && rpg.weapon.gun.mag > 1 ? rpg.left : 0, sight: rpg.weapon.gun ? rpg.weapon.gun.sight || 'iron' : rpg.tool, aim: this.drone.on || this.war.me ? 0 : rpg.aim, slow: this.slow, fly: P.fly, perf: this.hud.perf && this.perfText() });
    if (this.tick % 5 === 0 || first) this.chart?.tick(this.playing && !this.bag && !this.drone.on && !!this.settings.v.mini);
    this.touch?.sync({ aim: !!this.aimHeld, torch: this.torch.on, slow: this.slow, fly: P.fly, crouch: P.keys.has('KeyC'), charges: this.charges.count });
  }

  /** Ночью свободные от пожара лампы светят за ближайшие фонари: новых источников не заводим, они дороги. */
  lampLights(cam) {
    const W = this.env.weather; W.U.uCam.value.copy(cam.position); W.follow(cam.position.x, cam.position.z); const L = this.fire.lights, k = LAMP.value, c = cam.position; if (MOOD.lamp < 0.5) { if (this.lamped) { this.lamped = false; for (const l of L) l.distance = 8.5; } return; }
    this.lamped = true; const free = L.filter((l) => l.intensity < 0.4 || l.userData.lamp); for (const l of L) { l.userData.lamp = false; if (!free.includes(l)) l.distance = 8.5; }
    if ((this.lampT = (this.lampT ?? 0) - 1) < 0) { this.lampT = 20; this.lampP = this.env.street.lamps.filter((o, i) => this.env.street.burns(o, i) && Math.abs(o.x - c.x) < 45 && Math.abs(o.z - c.z) < 45).map((o) => this.env.street.headAt(o)).sort((a, b) => Math.hypot(a[0] - c.x, a[2] - c.z) - Math.hypot(b[0] - c.x, b[2] - c.z)).slice(0, 3); }
    const P = this.lampP; free.forEach((l, i) => { const p = P[i]; if (!p || !k) { l.intensity = 0; return; } l.userData.lamp = true; l.position.set(p[0], p[1] - 0.25, p[2]); l.intensity = 62 * k; l.distance = 24; l.color.setRGB(1, 0.74, 0.42); });
  }

  /** Облёт двора за главным меню. */
  fly(t) {
    const a = t * 0.06, c = this.camera, [[x, y, z], [X, Y, Z]] = MAP.VIEW;
    c.position.set(x + Math.sin(a) * 1.3, y + Math.sin(a * 0.7) * 0.5, z + Math.cos(a * 0.8) * 1.2);
    c.lookAt(this.v3.set(X + Math.sin(a * 0.9 + 1) * 5, c.aspect > 1 ? Y : Y - 2, Z)); c.updateMatrixWorld();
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
    u.set(q.x * 0.5 + 0.5, q.y * 0.5 + 0.5, (1.5 + this.shockT * 75) / half, Math.min(0.075, 0.03 * (this.shock.k || 1) * clamp(14 / d, 0.15, 1)) * k * k * Math.min(1, this.player.shakeK));
  }

  dir = new THREE.Vector3();

  perfText() {
    const c = this.cost, i = this.renderer.info.render, s = this.D.stats;
    return `${(1000 / c.frame).toFixed(0)} к/с   ${Math.round(innerWidth * this.ratio)}×${Math.round(innerHeight * this.ratio)}, процессор ${c.cpu.toFixed(1)} мс, облегчение ${this.gov.ease}\nфизика ${c.phys.toFixed(1)} мс, разрушение ${c.brk.toFixed(1)} мс\nобломков ${this.D.clusters.size}, движутся ${s.awake}\nмелочи ${this.rubble.count}, очагов ${this.fire.nodes.length}, частиц ${this.fx.n}, вызовов ${i.calls}, треуг. ${(i.triangles / 1000).toFixed(0)}k`;
  }
}

const game = new Game();
window.game = game;
loading(); game.init().then(() => { loaded(); if (/pick/.test(location.hash)) game.menu.view('modes'); if (FELL) $('status').textContent = 'Карта «Бровары» дважды не догрузилась, поэтому открыт «Город»'; const b = $('play'); b.disabled = false; b.textContent = 'Играть'; document.documentElement.dataset.ready = '1'; })
  .catch((e) => { console.error(e); $('play').textContent = 'Не запустилось'; $('status').textContent = `Ошибка: ${e.message}. Нужен браузер с WebGL2.`; });
