// РПГ-7: модель гранатомёта и выстрела ПГ-7В, перезарядка, полёт гранаты.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, lerp, smoothstep } from '../core/math.js';

const canvasTex = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t; };
// профиль вращения [[z, r], ...] вдоль оси Z
const lathe = (pts, seg = 28) => { const g = new THREE.LatheGeometry(pts.map(([z, r]) => new THREE.Vector2(r, z)), seg); return g.rotateX(Math.PI / 2); };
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
    band: new THREE.MeshStandardMaterial({ color: 0x0d0e0d, roughness: 0.6 }),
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

// ноль — дульный срез, граната выступает вперёд (-Z)
function rocketHead(M) {
  const body = lathe([[0.02, 0.019], [-0.075, 0.019], [-0.085, 0.022], [-0.135, 0.0415], [-0.15, 0.0425], [-0.20, 0.0425], [-0.215, 0.0405], [-0.27, 0.031], [-0.335, 0.0185], [-0.35, 0.0165]]);
  const band = merge([lathe([[-0.148, 0.0426], [-0.148, 0.0432], [-0.156, 0.0432], [-0.156, 0.0426]]), lathe([[-0.196, 0.0426], [-0.196, 0.0432], [-0.202, 0.0432], [-0.202, 0.0426]])]);
  const fuze = lathe([[-0.348, 0.0166], [-0.352, 0.0145], [-0.372, 0.0125], [-0.376, 0.0095], [-0.392, 0.0088], [-0.397, 0.005], [-0.398, 0]]);
  return group([[body, M.green], [band, M.band], [fuze, M.alu]]);
}
function rocketFlying(M) {
  const g = rocketHead(M);
  const tail = lathe([[0.0, 0.0195], [0.30, 0.0195], [0.31, 0.012], [0.52, 0.008], [0.55, 0.016], [0.57, 0.016], [0.57, 0]]);
  const fins = merge([0, 1, 2, 3].map((i) => box(0, 0.075, 0.42, 0.0025, 0.12, 0.05, -0.5).rotateZ((i * Math.PI) / 2)));
  g.add(new THREE.Mesh(tail, M.dark), new THREE.Mesh(fins, M.alu));
  return g;
}

const V0 = 115, VMAX = 295, RELOAD = 2.1;

export class RPG7 {
  constructor({ scene, camera, physics, player, fx, audio, onHit }) {
    Object.assign(this, { scene, camera, physics, player, fx, audio, onHit });
    const M = this.M = materials();
    this.view = new THREE.Group(); this.gun = launcher(M); this.head = rocketHead(M);
    this.head.position.z = -0.43; this.view.add(this.gun, this.head);
    // модель уменьшена и придвинута к камере — так она не протыкает стены
    this.K = 0.42; this.view.scale.setScalar(this.K);
    camera.add(this.view);
    this.loaded = true; this.t = 0; this.kick = 0; this.aim = 0; this.swayX = this.swayY = 0; this.lx = this.ly = null; this.bob = 0;
    this.rockets = []; this.proto = rocketFlying(M);
    this.motor = new THREE.PointLight(0xffa050, 0, 14, 1.8); scene.add(this.motor);
    this.ray = new physics.R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
    this.v = new THREE.Vector3(); this.tmp = new THREE.Vector3();
  }

  get status() { return this.loaded ? 1 : clamp(1 - this.t / RELOAD, 0, 1); }

  fire() {
    if (!this.loaded) return false;
    this.loaded = false; this.t = RELOAD; this.kick = 1; this.clicked = false;
    const cam = this.camera, dir = cam.getWorldDirection(new THREE.Vector3());
    const aim = this.aim > 0.6, eye = cam.getWorldPosition(new THREE.Vector3());
    const right = this.tmp.set(1, 0, 0).applyQuaternion(cam.quaternion);
    // ствол правее глаза, но траектория сводится к перекрестию на 60 м
    const from = eye.clone().addScaledVector(right, aim ? 0.05 : 0.12).addScaledVector(dir, 0.45); from.y -= 0.05;
    const spread = (aim ? 0.0012 : 0.004) + Math.min(0.012, this.player.speed * 0.0016);
    const to = eye.clone().addScaledVector(dir, 60); to.y += 0.45; // поправка на снижение
    to.x += (Math.random() - 0.5) * spread * 120; to.y += (Math.random() - 0.5) * spread * 120; to.z += (Math.random() - 0.5) * spread * 120;
    const d = to.sub(from).normalize();
    const mesh = this.proto.clone(); mesh.position.copy(from); mesh.lookAt(this.v.copy(from).sub(d)); this.scene.add(mesh);
    this.rockets.push({ mesh, p: from.clone(), v: d.clone().multiplyScalar(V0), age: 0, trail: 0 });
    this.fx.backblast(eye.clone().addScaledVector(right, 0.14).addScaledVector(dir, -0.6), dir);
    this.audio.launch();
    this.player.shake(0.5); this.player.recoil(0.028, (Math.random() - 0.5) * 0.02);
    return true;
  }

  update(dt, sim) {
    const { camera: cam, view } = this;
    // перезарядка
    if (!this.loaded) {
      this.t -= sim;
      if (this.t < RELOAD * 0.34 && !this.clicked) { this.clicked = true; this.audio.reload(); }
      if (this.t <= 0) this.loaded = true;
    }
    const r = this.loaded ? 0 : 1 - this.t / RELOAD; // 0..1
    const down = this.loaded ? 0 : smoothstep(0.1, 0.32, r) * (1 - smoothstep(0.78, 1, r));
    const put = this.loaded ? 1 : smoothstep(0.42, 0.7, r);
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
    const hip = [0.215, -0.175, -0.24], ads = [0.052, -0.062, -0.06];
    const x = lerp(hip[0], ads[0], this.aim), y = lerp(hip[1], ads[1], this.aim), z = lerp(hip[2], ads[2], this.aim);
    view.position.set((x + this.swayX + Math.cos(b) * 0.007 * a) * this.K, (y - this.swayY + Math.abs(Math.sin(b)) * 0.009 * a + breathe - down * 0.16) * this.K, (z + this.kick * 0.06) * this.K);
    view.rotation.set(-this.swayY * 0.8 - down * 0.42 + this.kick * 0.035 + e.landDip * 0.25, this.swayX * 1.1 + 0.018 * (1 - this.aim) + down * 0.22, this.swayX * 0.9 + 0.05 * (1 - this.aim) - down * 0.1);
    view.visible = this.aim < 0.93;
    this.fly(sim);
  }

  fly(dt) {
    let lit = false;
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const R = this.rockets[i];
      R.age += dt;
      const sp = R.v.length(), boost = R.age > 0.09 && R.age < 0.55;
      if (boost && sp < VMAX) R.v.multiplyScalar(Math.min(VMAX, sp + 560 * dt) / sp);
      R.v.y -= 9.81 * dt;
      const d = R.v.length(), step = d * dt, ray = this.ray;
      Object.assign(ray.origin, { x: R.p.x, y: R.p.y, z: R.p.z }); Object.assign(ray.dir, { x: R.v.x / d, y: R.v.y / d, z: R.v.z / d });
      const hit = step > 0 && this.physics.world.castRayAndGetNormal(ray, step + 0.05, true, undefined, undefined, undefined, this.player.body);
      const go = hit ? Math.max(0, hit.timeOfImpact - 0.02) : step;
      // шлейф
      R.trail += go;
      while (R.trail > 0.55) { R.trail -= 0.55; const q = R.trail / d; this.fx.trail(R.p.x + R.v.x * (go / d - q), R.p.y + R.v.y * (go / d - q), R.p.z + R.v.z * (go / d - q), R.v.x * 0.03, R.v.y * 0.03, R.v.z * 0.03, boost); }
      R.p.addScaledVector(R.v, go / d);
      R.mesh.position.copy(R.p); R.mesh.lookAt(this.v.copy(R.p).sub(R.v)); R.mesh.rotateZ(R.age * 9);
      if (boost) { this.motor.position.copy(R.p).addScaledVector(R.v, -0.6 / d); this.motor.intensity = 60; lit = true; }
      if (hit || R.age > 4.5 || R.p.y < -5) {
        this.scene.remove(R.mesh); this.rockets.splice(i, 1);
        this.onHit({ p: R.p.clone(), dir: R.v.clone().normalize(), n: hit ? hit.normal : { x: 0, y: 1, z: 0 }, collider: hit ? hit.collider : null });
      }
    }
    if (!lit) this.motor.intensity = 0;
  }
}
