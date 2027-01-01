// Мелкий щебень, осколки стекла, щепа: инстансы с простой баллистикой и отскоком по рейкасту.

import * as THREE from 'three';
import { makeRng } from '../core/math.js';

const KINDS = ['concrete', 'brick', 'glass', 'wood', 'metal'];
const TINT = { concrete: [0.46, 0.445, 0.41], brick: [0.56, 0.52, 0.46], wood: [0.36, 0.25, 0.16], metal: [0.25, 0.25, 0.25], glass: [0.55, 0.66, 0.66] };

export class Rubble {
  constructor(scene, world, RAPIER, tex, capacity) {
    this.world = world; this.R = RAPIER; this.ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
    this.pools = {};
    const rng = makeRng(5);
    const rock = (k) => {
      const g = new THREE.IcosahedronGeometry(1, 0), p = g.attributes.position, m = new Map();
      for (let i = 0; i < p.count; i++) { const key = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => v.toFixed(3)).join(); let s = m.get(key); if (!s) m.set(key, s = 0.55 + rng() * 0.7); p.setXYZ(i, p.getX(i) * s, p.getY(i) * s * k, p.getZ(i) * s); }
      g.computeVertexNormals(); return g;
    };
    const shard = () => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, -0.7, 1, 0, -0.4, 0.1, 0, 1.1, -1, 0.05, -0.7, 0.1, 0.05, 1.1, 1, 0.05, -0.4], 3)); g.computeVertexNormals(); return g; };
    const stone = new THREE.MeshStandardMaterial({ roughness: 0.95 });
    stone.onBeforeCompile = (sh) => { // та же фактура скола, что и у больших кусков
      sh.uniforms.uAlbedo = { value: tex.albedo };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vO; varying vec3 vN2;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvO=position+instanceMatrix[3].xyz*.0; vN2=normal;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vO; varying vec3 vN2; uniform highp sampler2DArray uAlbedo;')
        .replace('#include <color_fragment>', '#include <color_fragment>\nvec2 q=abs(vN2.y)>.6?vO.xz:abs(vN2.x)>.6?vO.zy:vO.xy; vec3 tt=texture(uAlbedo,vec3(q*.16,1.)).rgb; diffuseColor.rgb*=tt*tt*2.3;');
    };
    const defs = { concrete: [rock(0.75), stone, 1], brick: [rock(0.7), stone, 0.5], glass: [shard(), new THREE.MeshStandardMaterial({ roughness: 0.05, envMapIntensity: 2, transparent: true, opacity: 0.55, side: THREE.DoubleSide }), 0.7], wood: [new THREE.BoxGeometry(2.4, 0.25, 0.5), new THREE.MeshStandardMaterial({ roughness: 0.8 }), 0.25], metal: [new THREE.BoxGeometry(2, 0.12, 0.7), new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.6 }), 0.15] };
    for (const k of KINDS) {
      const [g, m, f] = defs[k], cap = Math.max(32, Math.round(capacity * f)), share = f, im = new THREE.InstancedMesh(g, m, cap);
      im.frustumCulled = false; im.castShadow = k !== 'glass'; im.receiveShadow = true; im.count = 0;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.setColorAt(0, new THREE.Color(1, 1, 1));
      scene.add(im);
      this.pools[k] = { im, cap, max: cap, share, head: 0, items: [] };
    }
    this.m = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.dq = new THREE.Quaternion(); this.v = new THREE.Vector3(); this.s = new THREE.Vector3(); this.c = new THREE.Color();
    this.live = [];
  }

  /** Сколько мелочи держать одновременно. */
  setLimit(n) {
    for (const k of KINDS) {
      const P = this.pools[k]; P.cap = Math.min(P.max, Math.max(32, Math.round(n * P.share)));
      for (let i = P.cap; i < P.items.length; i++) if (P.items[i]) P.items[i].rest = true;
      if (P.items.length > P.cap) { const cut = new Set(P.items.splice(P.cap)); this.live = this.live.filter((it) => !cut.has(it)); P.im.count = P.cap; }
      P.head %= P.cap;
    }
  }

  spawn(kind, x, y, z, vx, vy, vz, size) {
    const P = this.pools[kind] || this.pools.concrete, i = P.head;
    P.head = (P.head + 1) % P.cap;
    let it = P.items[i];
    if (!it) { it = P.items[i] = { P, i, p: [0, 0, 0], v: [0, 0, 0], q: new THREE.Quaternion(), w: new THREE.Vector3(), s: 1, rest: true }; P.im.count = Math.max(P.im.count, i + 1); }
    it.p[0] = x; it.p[1] = y; it.p[2] = z; it.v[0] = vx; it.v[1] = vy; it.v[2] = vz;
    it.q.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
    it.w.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(24);
    it.s = size; it.age = 0;
    if (it.rest) { it.rest = false; this.live.push(it); }
    const t = TINT[kind] || TINT.concrete, k = 0.75 + Math.random() * 0.5;
    P.im.setColorAt(i, this.c.setRGB(t[0] * k, t[1] * k, t[2] * k)); P.im.instanceColor.needsUpdate = true;
  }

  burst({ pos, vel = [0, 0, 0], spread = 0.3, count = 6, kind = 'concrete', size = 0.06 }) {
    for (let i = 0; i < count; i++) {
      const a = (Math.random() - 0.5) * 2, b = (Math.random() - 0.5) * 2, c = (Math.random() - 0.5) * 2, k = 0.5 + Math.random();
      this.spawn(kind, pos[0] + a * spread, pos[1] + b * spread, pos[2] + c * spread, vel[0] * k + a * 2.4, vel[1] * k + b * 2.4, vel[2] * k + c * 2.4, size * (0.35 + Math.random() ** 2 * 1.1));
    }
  }

  update(dt) {
    const touched = new Set(), ray = this.ray;
    for (let n = this.live.length - 1; n >= 0; n--) {
      const it = this.live[n], { p, v } = it;
      it.age += dt;
      v[1] -= 9.81 * dt;
      const sp = Math.hypot(v[0], v[1], v[2]), step = sp * dt, r = it.s * 0.45;
      let stop = false;
      if (step > 1e-5) {
        ray.origin.x = p[0]; ray.origin.y = p[1]; ray.origin.z = p[2]; ray.dir.x = v[0] / sp; ray.dir.y = v[1] / sp; ray.dir.z = v[2] / sp;
        const hit = this.world.castRayAndGetNormal(ray, step + r, true);
        if (hit) {
          const t = hit.timeOfImpact ?? hit.toi ?? 0, nn = hit.normal;
          if (t <= 1e-4) { // родились внутри коллайдера — просто пролетаем
            if (it.age > 0.6) stop = true; else for (let k = 0; k < 3; k++) p[k] += v[k] * dt;
          } else {
            const go = Math.max(0, t - r), d = (v[0] * nn.x + v[1] * nn.y + v[2] * nn.z);
            p[0] += (v[0] / sp) * go; p[1] += (v[1] / sp) * go; p[2] += (v[2] / sp) * go;
            const e = 1.28, f = 0.62;
            v[0] = (v[0] - d * nn.x * e) * f; v[1] = (v[1] - d * nn.y * e) * (Math.abs(nn.y) > 0.5 ? 1 : f); v[2] = (v[2] - d * nn.z * e) * f;
            it.w.multiplyScalar(0.55);
            if (nn.y > 0.5 && Math.hypot(...v) < 0.7) { stop = true; if (it.P === this.pools.glass || it.P === this.pools.wood) it.q.setFromAxisAngle(this.v.set(0, 1, 0), Math.random() * 6.28); }
          }
        } else { p[0] += v[0] * dt; p[1] += v[1] * dt; p[2] += v[2] * dt; }
      }
      if (p[1] < 0.01) { p[1] = 0.01; stop = true; }
      if (it.age > 9) stop = true;
      const wl = it.w.length();
      if (wl > 0.01) it.q.premultiply(this.dq.setFromAxisAngle(this.v.copy(it.w).divideScalar(wl), wl * dt));
      const sm = it.P === this.pools.concrete || it.P === this.pools.brick ? 0.5 : 0.5;
      it.P.im.setMatrixAt(it.i, this.m.compose(this.v.set(p[0], p[1], p[2]), it.q, this.s.setScalar(it.s * sm)));
      touched.add(it.P.im);
      if (stop) { it.rest = true; this.live[n] = this.live[this.live.length - 1]; this.live.pop(); }
    }
    for (const im of touched) im.instanceMatrix.needsUpdate = true;
    return touched.size > 0;
  }

  /** Осевшая крошка теряет опору — пусть падает дальше. */
  unsettle(x, y, z, r) {
    for (const k of KINDS) for (const it of this.pools[k].items) {
      if (!it || !it.rest || it.p[1] < 0.1) continue;
      if ((it.p[0] - x) ** 2 + (it.p[2] - z) ** 2 < r * r && Math.abs(it.p[1] - y) < r) { it.rest = false; it.age = 0; it.v[0] = it.v[1] = it.v[2] = 0; this.live.push(it); }
    }
  }

  clear() { this.live.length = 0; for (const k of KINDS) { const P = this.pools[k]; P.items.length = 0; P.head = 0; P.im.count = 0; } }
}
