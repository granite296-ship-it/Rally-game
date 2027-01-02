// Всё, что в руках: РПГ-7 с выстрелами к нему и прочее оружие (модели в arms.js), магазины, перезарядка, залп, полёт гранат и ракет.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, lerp, smoothstep } from '../core/math.js';
import { ARSENAL as ROUNDS } from '../arsenal.js';
import { HOLD } from './arms.js';
import { lathe as turn } from './tools.js';
import { MODELS } from '../munitions.js';

const canvasTex = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t; };
// профиль вращения [[z, r], ...] вдоль оси Z
const lathe = (pts, seg = 32) => turn(pts, seg);
const box = (x, y, z, sx, sy, sz, rx = 0) => new THREE.BoxGeometry(sx, sy, sz).rotateX(rx).translate(x, y, z);
const cyl = (x, y, z, r, len, axis = 'z', r2 = r) => { const g = new THREE.CylinderGeometry(r, r2, len, 18); if (axis === 'z') g.rotateX(Math.PI / 2); if (axis === 'x') g.rotateZ(Math.PI / 2); return g.translate(x, y, z); };
const merge = (a) => mergeGeometries(a.map((g) => (g.index ? g.toNonIndexed() : g)).map((g) => { for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k); return g; }));

function materials() {
  const scratch = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#3c3f3e'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) { g.strokeStyle = `rgba(${Math.random() < 0.5 ? '120,120,116' : '12,13,13'},${Math.random() * 0.22})`; g.lineWidth = Math.random() * 1.3; const x = Math.random() * w, y = Math.random() * h; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (Math.random() - 0.5) * 34, y + (Math.random() - 0.5) * 10); g.stroke(); }
  });
  const wood = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#7c4a26'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 260; i++) { const y = Math.random() * h; g.strokeStyle = `rgba(${Math.random() < 0.6 ? '52,26,10' : '170,110,62'},${0.08 + Math.random() * 0.25})`; g.lineWidth = 0.5 + Math.random() * 2; g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(w * 0.3, y + 6 * Math.random(), w * 0.6, y - 6 * Math.random(), w, y); g.stroke(); }
  });
  return {
    steel: new THREE.MeshStandardMaterial({ map: scratch, roughness: 0.42, metalness: 0.78 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x17191a, roughness: 0.55, metalness: 0.5 }),
    wood: new THREE.MeshStandardMaterial({ map: wood, roughness: 0.52 }),
    bake: new THREE.MeshStandardMaterial({ color: 0x2b1610, roughness: 0.45 }),
    green: new THREE.MeshStandardMaterial({ color: 0x39452a, roughness: 0.58, metalness: 0.15 }),
    alu: new THREE.MeshStandardMaterial({ color: 0x8c8f8e, roughness: 0.35, metalness: 0.9 }),
    band: new THREE.MeshStandardMaterial({ color: 0x0d0e0d, roughness: 0.6 }), yellow: new THREE.MeshStandardMaterial({ color: 0xa88420, roughness: 0.6 }), red: new THREE.MeshStandardMaterial({ color: 0x8e2a18, roughness: 0.6 }), olive: new THREE.MeshStandardMaterial({ color: 0x4d5233, roughness: 0.55 }),
    lens: new THREE.MeshStandardMaterial({ color: 0x1a1030, roughness: 0.05, metalness: 0.6 }),
  };
}

const group = (parts) => { const g = new THREE.Group(); for (const [geo, mat] of parts) { const m = new THREE.Mesh(geo, mat); m.receiveShadow = true; g.add(m); } return g; };

// ствол смотрит в -Z
function launcher(M) {
  const tube = lathe([[-0.43, 0.0205], [-0.43, 0.0275], [-0.41, 0.0275], [-0.40, 0.0238], [0.02, 0.0238], [0.02, 0.026], [0.05, 0.026], [0.05, 0.0238], [0.30, 0.0238], [0.33, 0.030], [0.38, 0.030], [0.41, 0.024], [0.44, 0.0255], [0.525, 0.049], [0.535, 0.0505], [0.535, 0.045], [0.45, 0.018]]);
  const guard = lathe([[-0.10, 0.0245], [-0.095, 0.033], [-0.05, 0.0385], [0.10, 0.0385], [0.20, 0.037], [0.235, 0.032], [0.24, 0.0245]]);
  const straps = merge([lathe([[-0.102, 0.030], [-0.102, 0.0365], [-0.086, 0.0365], [-0.086, 0.030]]), lathe([[0.06, 0.0385], [0.06, 0.0405], [0.075, 0.0405], [0.075, 0.0385]]), lathe([[0.222, 0.030], [0.222, 0.0365], [0.238, 0.0365], [0.238, 0.030]])]);
  const trig = new THREE.TorusGeometry(0.021, 0.0028, 6, 20, Math.PI).rotateY(Math.PI / 2).rotateX(Math.PI).translate(0, -0.052, -0.175);
  const grip = new THREE.CylinderGeometry(0.0155, 0.019, 0.1, 12).scale(0.82, 1, 1.25).rotateX(-0.28).translate(0, -0.099, -0.128);
  const grip2 = new THREE.CylinderGeometry(0.015, 0.0175, 0.1, 12).scale(0.85, 1, 1.15).translate(0, -0.088, -0.02);
  const metal = merge([
    box(0, -0.040, -0.15, 0.024, 0.034, 0.115), box(0, -0.0355, -0.02, 0.022, 0.022, 0.04), trig, box(0, -0.064, -0.172, 0.005, 0.022, 0.006, 0.3),
    box(0, -0.036, -0.222, 0.016, 0.026, 0.022), box(0, -0.052, -0.222, 0.008, 0.012, 0.01),
    box(0, 0.046, -0.375, 0.005, 0.05, 0.012), box(0, 0.0285, -0.375, 0.016, 0.012, 0.022), cyl(0, 0.072, -0.375, 0.006, 0.006),
    box(0, 0.030, -0.165, 0.018, 0.014, 0.03), box(0, 0.052, -0.158, 0.022, 0.034, 0.004),
    box(-0.030, 0.008, -0.15, 0.016, 0.018, 0.07), // планка прицела
  ]);
  const sight = merge([
    box(-0.050, 0.028, -0.14, 0.026, 0.040, 0.085), cyl(-0.052, 0.062, -0.165, 0.0175, 0.072), cyl(-0.052, 0.062, -0.205, 0.0195, 0.014), cyl(-0.052, 0.062, -0.095, 0.014, 0.075),
    cyl(-0.052, 0.062, -0.052, 0.0185, 0.022, 'z', 0.0150), cyl(-0.052, 0.088, -0.15, 0.008, 0.014, 'y'), cyl(-0.075, 0.055, -0.15, 0.008, 0.014, 'x'),
  ]);
  const lens = merge([cyl(-0.052, 0.062, -0.2125, 0.0155, 0.001), cyl(-0.052, 0.062, -0.0405, 0.0125, 0.001)]);
  return group([[tube, M.steel], [guard, M.wood], [straps, M.dark], [grip, M.bake], [grip2, M.wood], [metal, M.dark], [sight, M.dark], [lens, M.lens]]);
}

// ноль — дульный срез, граната выступает вперёд (-Z). [z, радиус] профиля, пояски, взрыватель
const ring = (z, r, w = 0.008) => lathe([[z, r + 0.0001], [z, r + 0.0007], [z - w, r + 0.0007], [z - w, r + 0.0001]]);
const HEADS = {
  // осколочно-фугасный: тонкий цилиндр калибра 40 мм
  frag: (M) => group([
    [lathe([[0.02, 0.019], [-0.05, 0.019], [-0.055, 0.0205], [-0.245, 0.0205], [-0.275, 0.0175], [-0.300, 0.0125]]), M.green],
    [merge([ring(-0.075, 0.0205), ring(-0.225, 0.0205, 0.012)]), M.band], [merge([ring(-0.10, 0.0206, 0.03)]), M.yellow],
    [lathe([[-0.298, 0.0128], [-0.305, 0.0118], [-0.328, 0.0105], [-0.333, 0.0075], [-0.345, 0.0068], [-0.349, 0]]), M.alu]]),
  // кумулятивный: калибр 93 мм, длинный обтекатель и пьезовзрыватель на носу
  heat: (M) => group([
    [lathe([[0.02, 0.019], [-0.075, 0.019], [-0.085, 0.022], [-0.140, 0.0450], [-0.155, 0.0465], [-0.205, 0.0465], [-0.222, 0.0440], [-0.290, 0.0315], [-0.365, 0.0185], [-0.385, 0.0160]]), M.green],
    [merge([ring(-0.152, 0.0465), ring(-0.198, 0.0465, 0.006)]), M.band],
    [lathe([[-0.383, 0.0162], [-0.388, 0.0140], [-0.410, 0.0122], [-0.415, 0.0092], [-0.434, 0.0085], [-0.439, 0.005], [-0.440, 0]]), M.alu]]),
  // тандемный: впереди тонкий лидирующий заряд, за ним основной калибра 105 мм
  tandem: (M) => group([
    [lathe([[0.02, 0.019], [-0.060, 0.019], [-0.075, 0.026], [-0.135, 0.0510], [-0.150, 0.0525], [-0.240, 0.0525], [-0.262, 0.0480], [-0.345, 0.0290], [-0.365, 0.0270], [-0.372, 0.0320], [-0.470, 0.0320], [-0.486, 0.0290], [-0.545, 0.0170]]), M.green],
    [merge([ring(-0.160, 0.0525, 0.010), ring(-0.380, 0.0320, 0.006), ring(-0.462, 0.0320, 0.006)]), M.band], [merge([ring(-0.205, 0.0526, 0.016)]), M.yellow],
    [lathe([[-0.543, 0.0172], [-0.550, 0.0140], [-0.575, 0.0120], [-0.580, 0.0085], [-0.600, 0]]), M.alu]]),
  // термобарический: толстый цилиндр калибра 105 мм
  tbg: (M) => group([
    [lathe([[0.02, 0.019], [-0.060, 0.019], [-0.070, 0.024], [-0.100, 0.0500], [-0.112, 0.0525], [-0.330, 0.0525], [-0.345, 0.0500], [-0.385, 0.0360], [-0.405, 0.0235], [-0.412, 0.0180]]), M.olive],
    [merge([ring(-0.125, 0.0525, 0.010), ring(-0.318, 0.0525, 0.010)]), M.band], [merge([ring(-0.20, 0.0526, 0.022)]), M.red],
    [lathe([[-0.410, 0.0182], [-0.416, 0.0155], [-0.440, 0.0140], [-0.446, 0.0100], [-0.466, 0.0092], [-0.471, 0]]), M.alu]]),
};
// кумулятивные разных лет: длинный конус, калибр r, нос l
const cone = (r, l, tint = 'green') => (M) => group([
  [lathe([[0.02, 0.019], [-0.07, 0.019], [-0.08, 0.021], [-0.125, r - 0.001], [-0.14, r], [-0.185, r], [-0.20, r - 0.002], [-0.20 - l * 0.55, r * 0.55], [-0.20 - l, 0.0165]]), M[tint]], [merge([ring(-0.145, r), ring(-0.178, r, 0.005)]), M.band],
  [lathe([[-0.198 - l, 0.0167], [-0.204 - l, 0.0140], [-0.226 - l, 0.0120], [-0.232 - l, 0.0088], [-0.252 - l, 0.005], [-0.253 - l, 0]]), M.alu]]);
// цилиндр калибра r и длины l: дымовые, зажигательные, термобарические
const pipe = (r, l, skin, band) => (M) => group([
  [lathe([[0.02, 0.019], [-0.055, 0.019], [-0.065, 0.023], [-0.095, r - 0.002], [-0.105, r], [-0.105 - l, r], [-0.125 - l, r * 0.9], [-0.165 - l, r * 0.45], [-0.172 - l, 0.0165]]), M[skin]], [merge([ring(-0.115, r, 0.008), ring(-0.097 - l, r, 0.008)]), M.band], [merge([ring(-0.13 - l * 0.35, r, 0.024)]), M[band]],
  [lathe([[-0.170 - l, 0.0168], [-0.178 - l, 0.014], [-0.205 - l, 0.012], [-0.212 - l, 0.008], [-0.226 - l, 0]]), M.alu]]);
// миномётная мина на пороховом заряде: капля с поясками, скотч и проволока
const mine = (r, l) => (M) => group([
  [lathe([[0.02, 0.019], [-0.05, 0.019], [-0.07, r * 0.42], [-0.07 - l * 0.35, r * 0.86], [-0.07 - l * 0.52, r], [-0.07 - l * 0.66, r], [-0.07 - l * 0.85, r * 0.74], [-0.07 - l, r * 0.36]]), M.olive], [merge([0, 1, 2].map((i) => ring(-0.075 - l * (0.54 + i * 0.04), r, 0.005))), M.band],
  [lathe([[-0.068 - l, r * 0.37], [-0.075 - l, r * 0.30], [-0.11 - l, r * 0.22], [-0.118 - l, 0]]), M.alu], [merge([ring(-0.02, 0.0192, 0.05), ring(-0.072, r * 0.46, 0.018)]), M.yellow]]);
Object.assign(HEADS, { pg7v: cone(0.0425, 0.17), pg7vm: cone(0.035, 0.15), pg7vs: cone(0.036, 0.19, 'olive'), type69: pipe(0.0295, 0.15, 'green', 'yellow'), gtb: pipe(0.0465, 0.20, 'olive', 'red'), pgsmoke: pipe(0.034, 0.14, 'alu', 'band'), pgburn: pipe(0.040, 0.15, 'green', 'red'), mine82: mine(0.041, 0.24), mine120: mine(0.060, 0.36), diy: pipe(0.055, 0.24, 'dark', 'yellow') });
function rocketFlying(M, kind) {
  const g = HEADS[kind](M);
  const tail = lathe([[0.0, 0.0195], [0.30, 0.0195], [0.31, 0.012], [0.52, 0.008], [0.55, 0.016], [0.57, 0.016], [0.57, 0]]);
  const fins = merge([0, 1, 2, 3].map((i) => box(0, 0.075, 0.42, 0.0025, 0.12, 0.05, -0.5).rotateZ((i * Math.PI) / 2)));
  g.add(new THREE.Mesh(tail, M.dark), new THREE.Mesh(fins, M.alu));
  return g;
}

const EYE0 = [0.052, -0.062, -0.06];

/** Часть боеприпасов хранится голой сеткой. */
const solid = (m) => (m.isBufferGeometry ? new THREE.Mesh(m, new THREE.MeshStandardMaterial({ color: 0x565c50, roughness: 0.5, metalness: 0.3 })) : m);

export class RPG7 {
  constructor({ scene, camera, physics, player, fx, audio, onHit }) {
    Object.assign(this, { scene, camera, physics, player, fx, audio, onHit });
    const M = this.M = materials();
    this.view = new THREE.Group(); this.gun = launcher(M); this.head = new THREE.Group();
    this.held = {}; this.heads = []; // модели собираются, когда их впервые берут в руки
    this.head.position.z = -0.43; this.view.add(this.gun, this.head); this.onTool = this.onGun = () => false; this.mags = {}; this.blink = 0;
    this.star = this.blaze(); this.view.add(this.star);
    // модель уменьшена и придвинута к камере — так она не протыкает стены
    this.K = 0.42; this.view.scale.setScalar(this.K);
    camera.add(this.view);
    this.cfg = { power: 1, speed: 1, reload: 2.1, spread: 1, drop: true, salvo: 1, recoil: 1 }; this.salvo = 0; this.salvoT = 0; this.T = 2.1;
    this.loaded = true; this.t = 0; this.kick = 0; this.aim = 0; this.swayX = this.swayY = 0; this.lx = this.ly = null; this.bob = 0;
    this.rockets = []; this.protos = {}; this.select(0, true);
    this.motor = new THREE.PointLight(0xffa050, 0, 14, 1.8); scene.add(this.motor);
    this.ray = new physics.R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
    this.v = new THREE.Vector3(); this.tmp = new THREE.Vector3();
  }

  /** Готовность: у оружия с магазином — сколько осталось, при перезарядке — сколько прошло. */
  get status() { const w = this.weapon; return w.gun && (this.loaded || this.cyc) ? this.left / w.gun.mag : this.loaded ? 1 : clamp(1 - this.t / this.T, 0, 1); }
  get left() { const w = this.weapon; return this.mags[w.id] ?? w.gun?.mag ?? 0; }
  get refilling() { return !this.loaded && !this.cyc; }

  /** Вспышка на дульном срезе: два скрещённых лоскута и звезда спереди. */
  blaze() {
    const t = canvasTex(128, 128, (g) => { const gr = g.createRadialGradient(64, 64, 2, 64, 64, 62); gr.addColorStop(0, '#fff'); gr.addColorStop(0.18, '#ffd58a'); gr.addColorStop(0.5, 'rgba(255,120,30,.35)'); gr.addColorStop(1, 'rgba(255,80,10,0)'); g.fillStyle = gr; for (let i = 0; i < 7; i++) { const a = (i / 7) * 6.283; g.beginPath(); g.moveTo(64 + Math.cos(a + 0.35) * 12, 64 + Math.sin(a + 0.35) * 12); g.lineTo(64 + Math.cos(a) * (36 + (i % 3) * 13), 64 + Math.sin(a) * (36 + (i % 3) * 13)); g.lineTo(64 + Math.cos(a - 0.35) * 12, 64 + Math.sin(a - 0.35) * 12); g.fill(); } g.beginPath(); g.arc(64, 64, 20, 0, 7); g.fill(); });
    const q = merge([new THREE.PlaneGeometry(0.24, 0.24), new THREE.PlaneGeometry(0.34, 0.12).rotateY(Math.PI / 2).translate(0, 0, -0.10), new THREE.PlaneGeometry(0.34, 0.12).rotateY(Math.PI / 2).rotateZ(Math.PI / 2).translate(0, 0, -0.10)]);
    const m = new THREE.Mesh(q, new THREE.MeshBasicMaterial({ map: t, color: new THREE.Color(5, 3.2, 1.6), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide })); m.visible = false; return m;
  }
  /** Дульный срез в мире. */
  muzzle(out = new THREE.Vector3()) { const m = this.item(this.round).userData.muzzle; return m ? this.view.localToWorld(out.set(...m)) : this.camera.getWorldPosition(out); }

  /** Сменить выстрел: прежний вынимаем, новый вставляем. */
  select(i, now = false) {
    if (i === this.round) return false;
    const key = (w) => w && (w.hold || w.hand), was = key(ROUNDS[this.round]), quick = ROUNDS[i].hand || was; this.cyc = false; this.round = i; if (now) { this.show(); return true; }
    this.salvo = 0; this.T = Math.min(this.cfg.reload, was && was === key(ROUNDS[i]) ? 0.2 : quick ? 0.6 : 1.1); this.t = this.T; this.loaded = this.T <= 0; this.clicked = false; this.swap = true; if (this.loaded) this.show();
    return true;
  }
  get weapon() { return ROUNDS[this.round]; }
  /** Модель того, что в руках: у одинаковых стволов она общая. */
  item(i) { if (this.heads[i]) return this.heads[i]; const r = ROUNDS[i], h = r.hand ? this.held[r.hold || r.hand] ??= HOLD[r.hold || r.hand].make(this.M) : HEADS[r.id](this.M); h.visible = false; (r.hand ? this.view : this.head).add(h); return this.heads[i] = h; }
  get tool() { return this.weapon.hand || null; }
  get hold() { return this.weapon.hold || this.weapon.hand; }
  show() { this.shown = this.round; this.swap = false; for (const h of this.heads) if (h) h.visible = false; this.item(this.round).visible = true; this.gun.visible = !this.tool; }

  fire() {
    if (!this.loaded || this.salvo > 0) return false;
    if (this.tool === 'gun') {
      const w = this.weapon, G = w.gun; if (!this.onGun(w)) return false;
      this.mags[w.id] = this.left - 1; this.kick = Math.min(1, 0.22 + G.kick * 16); this.blink = G.shot ? 0 : 0.045;
      this.T = 60 / G.rpm; this.t = this.T + clamp(this.t, -0.02, 0); this.loaded = false; this.cyc = this.clicked = true; return true;
    }
    if (this.tool) { if (!this.onTool(this.tool)) return false; this.T = this.t = HOLD[this.hold].cool; this.loaded = false; this.clicked = true; this.kick = this.tool === 'laser' ? 0.15 : 0.8; return true; }
    this.salvo = this.cfg.salvo; this.salvoT = 0; this.salvoN = 0;
    this.shoot();
    return true;
  }

  /** Одна граната. В залпе следующие уходят веером с промежутком в десятую секунды. */
  shoot() {
    const C = this.cfg, kind = ROUNDS[this.round], n = this.salvoN++;
    this.salvo--; this.salvoT = 0.1;
    if (this.salvo <= 0) { this.T = Math.max(0.12, C.reload); this.t = this.T; this.loaded = false; this.clicked = C.reload < 0.5; }
    this.kick = 1;
    const cam = this.camera, dir = cam.getWorldDirection(new THREE.Vector3());
    const aim = this.aim > 0.6, eye = cam.getWorldPosition(new THREE.Vector3());
    const right = this.tmp.set(1, 0, 0).applyQuaternion(cam.quaternion);
    // ствол правее глаза, но траектория сводится к перекрестию на 60 м
    const from = eye.clone().addScaledVector(right, aim ? 0.05 : 0.12).addScaledVector(dir, 0.45); from.y -= 0.05;
    const spread = ((aim ? 0.0012 : 0.004) + Math.min(0.012, this.player.speed * 0.0016)) * C.spread;
    const fan = C.salvo > 1 ? [0, -1, 1, -2, 2][n % 5] * 0.030 : 0, to = eye.clone().addScaledVector(dir, 60).addScaledVector(right, fan * 60);
    if (C.drop) to.y += 0.45 * (115 / (kind.v0 * C.speed)) ** 2; // поправка на снижение
    to.x += (Math.random() - 0.5) * spread * 120; to.y += (Math.random() - 0.5) * spread * 120; to.z += (Math.random() - 0.5) * spread * 120;
    const d = to.sub(from).normalize();
    this.send(kind.id, from, d, { v0: kind.v0 * C.speed, vmax: kind.vmax * C.speed, drop: C.drop ? 9.81 : 0 });
    this.fx.backblast(eye.clone().addScaledVector(right, 0.14).addScaledVector(dir, -0.6), dir);
    this.audio.launch();
    this.player.shake(0.5 * C.recoil); this.player.recoil(0.028 * C.recoil, (Math.random() - 0.5) * 0.02 * C.recoil);
  }

  /** Выпустить гранату или ракету. o: v0, vmax, drop, guide — наведение, goal — точка захвата, puff — тянет ли дым. */
  send(id, from, d, o) {
    const kind = o.model || id, proto = this.protos[kind] ??= kind in HEADS ? rocketFlying(this.M, kind) : solid(MODELS[kind]());
    const mesh = proto.clone(); mesh.position.copy(from); mesh.lookAt(this.v.copy(from).sub(d)); this.scene.add(mesh);
    const R = { mesh, p: from.clone(), v: d.clone().multiplyScalar(o.v0), vmax: o.v0, drop: 0, age: 0, trail: 0, round: id, puff: true, spin: 9, ...o }; this.rockets.push(R);
    if (this.rockets.length > 24) { const q = this.rockets.shift(); this.scene.remove(q.mesh); } return R;
  }

  /** Управляемая ракета доворачивает: «look» — за взглядом, «top» — поднялась и падает на цель сверху. */
  steer(R, dt) {
    const sp = R.v.length(), to = this.tmp; let turn = 2.6;
    if (R.guide === 'look') { const c = this.camera, d = c.getWorldDirection(to), o = c.getWorldPosition(this.v), far = Math.max(12, R.p.distanceTo(o) + 14); to.multiplyScalar(far).add(o).sub(R.p); if (R.age < 0.12) return; } else {
      to.copy(R.goal).sub(R.p); const flat = Math.hypot(to.x, to.z), high = R.goal.y + Math.min(70, 16 + R.far * 0.55); if (R.age < 0.35) return;
      if (!R.dive && (flat < R.far * 0.45 || R.age > 4)) R.dive = true; if (!R.dive) { to.y = Math.max(0, high - R.p.y) * 1.6; to.x *= 0.55; to.z *= 0.55; } turn = R.dive ? 6 : 3.4;
    }
    to.normalize(); const k = Math.min(1, turn * dt); R.v.normalize().lerp(to, k).normalize().multiplyScalar(sp);
  }

  update(dt, sim) {
    const { camera: cam, view } = this;
    if (this.salvo > 0 && (this.salvoT -= sim) <= 0 && sim > 0) this.shoot();
    // перезарядка
    if (!this.loaded) {
      this.t -= sim;
      if (this.t < this.T * 0.34 && !this.clicked) { this.clicked = true; this.audio.reload(); }
      if (this.t <= 0) {
        const w = this.weapon; this.loaded = true;
        if (w.gun) { if (!this.cyc && !this.swap) this.mags[w.id] = w.gun.mag; if (this.left <= 0) { this.T = this.t = w.gun.reload * this.cfg.reload / 2; if (this.T > 0) { this.loaded = this.clicked = false; this.cyc = false; } else this.mags[w.id] = w.gun.mag; } else this.cyc = false; }
      }
    }
    const r = this.loaded ? 0 : 1 - this.t / this.T; // 0..1
    if (this.shown !== this.round && (!this.swap || this.loaded || r > 0.36)) this.show();
    const held = this.shown === this.round && !this.swap && this.tool, down = this.loaded || held === 'laser' || this.cyc ? 0 : held && held !== 'gun' ? (1 - r) * 0.8 : smoothstep(0.1, 0.32, r) * (1 - smoothstep(0.78, 1, r));
    const put = this.loaded ? 1 : this.swap ? 1 - smoothstep(0.1, 0.34, r) : smoothstep(0.42, 0.7, r);
    this.head.visible = put > 0; this.head.position.z = -0.43 - (1 - put) * 0.34; this.head.rotation.z = (1 - put) * 1.6;
    // раскачка от мыши и ходьбы
    const e = this.player;
    if (this.lx === null) { this.lx = e.yaw; this.ly = e.pitch; }
    const k = 1 - Math.exp(-dt * 11);
    this.swayX = lerp(this.swayX, clamp((e.yaw - this.lx) / Math.max(dt, 0.004) * 0.006, -0.05, 0.05), k);
    this.swayY = lerp(this.swayY, clamp((e.pitch - this.ly) / Math.max(dt, 0.004) * 0.006, -0.05, 0.05), k);
    this.lx = e.yaw; this.ly = e.pitch;
    this.kick *= Math.exp(-dt * 7);
    const b = e.bobPhase, a = e.bobAmp * (1 - this.aim * 0.8), breathe = Math.sin(performance.now() * 0.0011) * 0.0022;
    const w = ROUNDS[this.shown], T = HOLD[w.hold || w.hand], ey = this.item(this.shown).userData.eye, hip = T?.hip || [0.215, -0.175, -0.24], ads = T ? T.ads || [0, -ey, -0.36] : EYE0, iron = w.gun && !w.gun.sight;
    const x = lerp(hip[0], ads[0], this.aim), y = lerp(hip[1], ads[1], this.aim), z = lerp(hip[2], ads[2], this.aim);
    view.position.set((x + this.swayX + Math.cos(b) * 0.007 * a) * this.K, (y - this.swayY + Math.abs(Math.sin(b)) * 0.009 * a + breathe - down * 0.16) * this.K, (z + this.kick * 0.06) * this.K);
    view.rotation.set(-this.swayY * 0.8 - down * 0.42 + this.kick * 0.035 + e.landDip * 0.25, this.swayX * 1.1 + 0.018 * (1 - this.aim) + down * 0.22, this.swayX * 0.9 + 0.05 * (1 - this.aim) - down * 0.1);
    view.visible = iron || this.aim < 0.93; if (iron) view.rotation.z *= 1 - this.aim;
    this.blink -= sim; const mz = this.item(this.shown).userData.muzzle; this.star.visible = this.blink > 0 && !!mz; if (this.star.visible) { this.star.position.set(...mz); this.star.rotation.z = Math.random() * 6.28; this.star.scale.setScalar(0.7 + Math.random() * 0.6); }
    this.fly(sim);
  }

  /** Убрать всё, что в воздухе. */
  clear() { for (const R of this.rockets) this.scene.remove(R.mesh); this.rockets.length = 0; this.salvo = 0; }

  fly(dt) {
    let lit = false;
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const R = this.rockets[i];
      R.age += dt;
      const sp = R.v.length(), boost = R.age > 0.09 && R.age < (R.guide ? 2.4 : 0.55) && R.vmax > R.v0;
      if (boost && sp < R.vmax) R.v.multiplyScalar(Math.min(R.vmax, sp + (R.guide ? 260 : 560) * dt) / sp);
      R.v.y -= R.drop * dt; if (R.guide && dt > 0) this.steer(R, dt);
      const d = R.v.length(), step = d * dt, ray = this.ray;
      Object.assign(ray.origin, { x: R.p.x, y: R.p.y, z: R.p.z }); Object.assign(ray.dir, { x: R.v.x / d, y: R.v.y / d, z: R.v.z / d });
      const hit = step > 0 && this.physics.world.castRayAndGetNormal(ray, step + 0.05, true, undefined, undefined, undefined, this.player.body);
      const go = hit ? Math.max(0, hit.timeOfImpact - 0.02) : step;
      // шлейф
      R.trail += go;
      if (!R.puff) R.trail = 0; while (R.trail > 0.55) { R.trail -= 0.55; const q = R.trail / d; this.fx.trail(R.p.x + R.v.x * (go / d - q), R.p.y + R.v.y * (go / d - q), R.p.z + R.v.z * (go / d - q), R.v.x * 0.03, R.v.y * 0.03, R.v.z * 0.03, boost); }
      if (go > 0) this.onPass?.(R.p, this.v.copy(R.p).addScaledVector(R.v, go / d));
      R.p.addScaledVector(R.v, go / d);
      R.mesh.position.copy(R.p); R.mesh.lookAt(this.v.copy(R.p).sub(R.v)); R.mesh.rotateZ(R.age * R.spin);
      if (boost) { this.motor.position.copy(R.p).addScaledVector(R.v, -0.6 / d); this.motor.intensity = 60; lit = true; }
      if (hit || R.age > (R.guide ? 9 : 4.5) || R.p.y < -5) {
        this.scene.remove(R.mesh); this.rockets.splice(i, 1);
        this.onHit({ p: R.p.clone(), dir: R.v.clone().normalize(), n: hit ? hit.normal : { x: 0, y: 1, z: 0 }, collider: hit ? hit.collider : null, round: R.round, by: R.by, air: !hit });
      }
    }
    if (this.blink > 0 && !lit) { this.muzzle(this.motor.position); this.motor.intensity = 22; } else if (!lit) this.motor.intensity = 0;
  }
}
