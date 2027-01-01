// Мелочь: щебень, стекло, штукатурка, доски и щепа. Инстансы с баллистикой и отскоком по рейкасту.
// Предметы (рамы, двери, мебель, лавки) рассыпаются на куски своих же досок и листов — shatter().

import * as THREE from 'three';
import { makeRng, clamp } from '../core/math.js';
import { L, LAYERS } from '../world/layers.js';

const rgb = (hex) => [((hex >> 16) / 255) ** 2, (((hex >> 8) & 255) / 255) ** 2, ((hex & 255) / 255) ** 2];
// доля от общего лимита, отбрасывает ли тень, сопротивление воздуха
const KINDS = {
  concrete: { share: 0.9, shadow: true, drag: 0 }, brick: { share: 0.7, shadow: true, drag: 0 }, glass: { share: 1.1, shadow: false, drag: 0.25 },
  piece: { share: 0.9, shadow: true, drag: 0.15 }, flake: { share: 1.2, shadow: false, drag: 0.5 }, paper: { share: 0.15, shadow: false, drag: 2.6 },
};
const ROCK = { concrete: [0.46, 0.445, 0.41], brick: [0.62, 0.53, 0.45] };
const R1 = Math.random;
const rr = (a, b) => a + (b - a) * R1();

export class Rubble {
  constructor(scene, world, RAPIER, tex, capacity) {
    this.world = world; this.R = RAPIER; this.ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
    this.pools = {}; this.turn = 0; this.maxLive = 1600;
    const rng = makeRng(5);
    const rock = (k) => {
      const g = new THREE.IcosahedronGeometry(1, 0), p = g.attributes.position, m = new Map();
      for (let i = 0; i < p.count; i++) { const key = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => v.toFixed(3)).join(); let s = m.get(key); if (!s) m.set(key, s = 0.55 + rng() * 0.7); p.setXYZ(i, p.getX(i) * s, p.getY(i) * s * k, p.getZ(i) * s); }
      g.computeVertexNormals(); return g;
    };
    // неправильный многоугольник с толщиной: штукатурка, стекло, кафель
    const plate = (n, jag, flat) => {
      const a = Array.from({ length: n }, (_, i) => { const t = (i + (rng() - 0.5) * jag) / n * 6.283, r = 0.5 * (1 - rng() * jag); return [Math.cos(t) * r, Math.sin(t) * r]; }), pos = [];
      for (let i = 0; i < n; i++) {
        const p = a[i], q = a[(i + 1) % n];
        pos.push(0, 0.5, 0, q[0], 0.5, q[1], p[0], 0.5, p[1]);
        if (!flat) pos.push(0, -0.5, 0, p[0], -0.5, p[1], q[0], -0.5, q[1], p[0], 0.5, p[1], q[0], 0.5, q[1], q[0], -0.5, q[1], p[0], 0.5, p[1], q[0], -0.5, q[1], p[0], -0.5, p[1]);
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); return g;
    };
    const stone = new THREE.MeshStandardMaterial({ roughness: 0.95 });
    stone.onBeforeCompile = (sh) => { // та же фактура скола, что и у больших кусков
      sh.uniforms.uAlbedo = { value: tex.albedo };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vO; varying vec3 vN2;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvO=position; vN2=normal;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vO; varying vec3 vN2; uniform highp sampler2DArray uAlbedo;')
        .replace('#include <color_fragment>', '#include <color_fragment>\nvec2 q=abs(vN2.y)>.6?vO.xz:abs(vN2.x)>.6?vO.zy:vO.xy; vec3 tt=texture(uAlbedo,vec3(q*.16,1.)).rgb; diffuseColor.rgb*=tt*tt*2.3;');
    };
    // доски, жесть, обои, кафель: слой общей текстуры в метрах, слой задан у каждого куска
    const skin = new THREE.MeshStandardMaterial({ roughness: 0.85, side: THREE.DoubleSide });
    skin.onBeforeCompile = (sh) => {
      sh.uniforms.uAlbedo = { value: tex.albedo }; sh.uniforms.uScale = { value: tex.scale };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aLayer; varying vec3 vO, vON; flat varying float vLay;').replace('#include <begin_vertex>', `#include <begin_vertex>
        vO=position*vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz))+float(gl_InstanceID%97)*.137; vON=normal; vLay=aLayer;`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vO, vON; flat varying float vLay; uniform highp sampler2DArray uAlbedo; uniform vec2 uScale[${LAYERS.length}]; vec4 gT;`)
        .replace('#include <color_fragment>', '#include <color_fragment>\nvec3 an=abs(vON); vec2 cu=an.y>an.x&&an.y>an.z?vO.zx:an.x>an.z?vO.zy:vO.yx; gT=texture(uAlbedo,vec3(cu*uScale[int(vLay+.5)],vLay)); diffuseColor.rgb*=gT.rgb*gT.rgb;')
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=gT.a;');
    };
    const glass = new THREE.MeshStandardMaterial({ roughness: 0.04, metalness: 0.1, envMapIntensity: 2.4, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false });
    const defs = { concrete: [rock(0.75), stone], brick: [rock(0.7), stone], glass: [plate(4, 0.75, true), glass], piece: [new THREE.BoxGeometry(1, 1, 1), skin], flake: [plate(6, 0.55), skin], paper: [new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), skin] };
    for (const k in KINDS) {
      const d = KINDS[k], cap = Math.max(32, Math.round(capacity * d.share)), [g, m] = defs[k], im = new THREE.InstancedMesh(g, m, cap);
      if (m === skin) { im.geometry.setAttribute('aLayer', this[`lay_${k}`] = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1)); }
      im.frustumCulled = false; im.castShadow = d.shadow; im.receiveShadow = true; im.count = 0; if (k === 'glass') im.renderOrder = 1;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.setColorAt(0, new THREE.Color(1, 1, 1));
      scene.add(im);
      this.pools[k] = { k, im, cap, max: cap, share: d.share, drag: d.drag, lay: im.geometry.attributes.aLayer, head: 0, items: [], flat: k === 'glass' || k === 'flake' || k === 'paper' };
    }
    this.m = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.dq = new THREE.Quaternion(); this.v = new THREE.Vector3(); this.s = new THREE.Vector3(); this.c = new THREE.Color(); this.e = new THREE.Euler();
    this.live = []; this.zones = []; this.scan = { k: 0, i: 0 }; this.skip = undefined; // skip — тело игрока: об него крошка не останавливается
  }

  /** Сколько мелочи держать одновременно. */
  setLimit(n, live) {
    this.maxLive = live;
    for (const k in KINDS) {
      const P = this.pools[k]; P.cap = Math.min(P.max, Math.max(32, Math.round(n * P.share)));
      if (P.items.length > P.cap) { const cut = new Set(P.items.splice(P.cap)); this.live = this.live.filter((it) => !cut.has(it)); P.im.count = P.cap; }
      P.head %= P.cap;
    }
  }

  /** Низкоуровневый выпуск: размеры sx,sy,sz, цвет [r,g,b] линейный, слой текстуры. */
  emit(kind, x, y, z, vx, vy, vz, sx, sy, sz, col, layer = 0, q = null, spin = 24) {
    const P = this.pools[kind], i = P.head;
    P.head = (P.head + 1) % P.cap;
    let it = P.items[i];
    if (!it) { it = P.items[i] = { P, i, p: [0, 0, 0], v: [0, 0, 0], q: new THREE.Quaternion(), w: new THREE.Vector3(), sx, sy, sz, rest: true }; P.im.count = Math.max(P.im.count, i + 1); }
    it.p[0] = x; it.p[1] = y; it.p[2] = z; it.v[0] = vx; it.v[1] = vy; it.v[2] = vz;
    if (q) it.q.set(q.x, q.y, q.z, q.w); else it.q.set(R1() - 0.5, R1() - 0.5, R1() - 0.5, R1() - 0.5).normalize();
    it.w.set(R1() - 0.5, R1() - 0.5, R1() - 0.5).multiplyScalar(spin);
    it.sx = sx; it.sy = sy; it.sz = sz; it.r = Math.min(sx, sy, sz) * 0.5 + 0.004; it.age = 0; it.lag = 0;
    if (it.rest) { it.rest = false; this.live.push(it); }
    P.im.setColorAt(i, this.c.setRGB(col[0], col[1], col[2])); P.im.instanceColor.needsUpdate = true;
    if (P.lay) { P.lay.array[i] = layer; P.lay.needsUpdate = true; }
    return it;
  }

  spawn(kind, x, y, z, vx, vy, vz, size) {
    if (kind === 'glass') { const k = 0.8 + R1() * 0.4; this.emit('glass', x, y, z, vx, vy, vz, size * rr(1, 3), 0.004, size * rr(0.8, 2), [0.5 * k, 0.62 * k, 0.60 * k]); return; }
    const t = ROCK[kind] || ROCK.concrete, k = 0.75 + R1() * 0.5;
    this.emit(ROCK[kind] ? kind : 'concrete', x, y, z, vx, vy, vz, size * 0.5 * rr(0.8, 1.3), size * 0.5, size * 0.5 * rr(0.8, 1.3), [t[0] * k, t[1] * k, t[2] * k]);
  }

  burst({ pos, vel = [0, 0, 0], spread = 0.3, count = 6, kind = 'concrete', size = 0.06, fan = 2.4 }) {
    for (let i = 0; i < count; i++) {
      const a = (R1() - 0.5) * 2, b = (R1() - 0.5) * 2, c = (R1() - 0.5) * 2, k = 0.5 + R1();
      this.spawn(kind, pos[0] + a * spread, pos[1] + b * spread, pos[2] + c * spread, vel[0] * k + a * fan, vel[1] * k + b * fan, vel[2] * k + c * fan, size * (0.35 + R1() ** 2 * 1.1));
    }
  }

  /** Плоские ошмётки отделки: штукатурка, обои, кафель. */
  flakes({ pos, vel = [0, 0, 0], spread = 0.4, count = 10, layer = L.WHITEWASH, tint = 0xffffff, size = 0.07, fan = 2, thick = 0.16 }) {
    const c = rgb(tint);
    for (let i = 0; i < count; i++) {
      const a = (R1() - 0.5) * 2, b = (R1() - 0.5) * 2, d = (R1() - 0.5) * 2, k = 0.4 + R1(), s = size * (0.3 + R1() ** 2 * 1.9), t = 0.75 + R1() * 0.4;
      this.emit('flake', pos[0] + a * spread, pos[1] + b * spread, pos[2] + d * spread, vel[0] * k + a * fan, vel[1] * k + b * fan, vel[2] * k + d * fan, s * rr(0.7, 1.5), clamp(s * thick, 0.003, 0.02), s * rr(0.7, 1.4), [c[0] * t, c[1] * t, c[2] * t], layer);
    }
  }

  papers(pos, count, vel = [0, 1, 0]) {
    for (let i = 0; i < count; i++) { const k = rr(0.55, 0.95); this.emit('paper', pos[0] + rr(-0.3, 0.3), pos[1] + rr(-0.3, 0.4), pos[2] + rr(-0.3, 0.3), vel[0] + rr(-3, 3), vel[1] + rr(1, 5), vel[2] + rr(-3, 3), rr(0.12, 0.22), 1, rr(0.16, 0.30), [k, k * 0.97, k * 0.88], L.WHITEWASH, null, 9); }
  }

  /**
   * Разбить предмет из коробок на куски. at([x,y,z]) переводит точку в мир, q — поворот предмета,
   * from — центр взрыва, power — сила разлёта, char — обугленность.
   */
  shatter({ boxes, at, q, from = null, power = 1, vel = [0, 0, 0], char = 0, cut = 0.42, max = 70 }) {
    const list = [], w = [0, 0, 0], off = [0, 0, 0];
    for (const b of boxes) {
      const s = [b[3], b[4], b[5]], c = [b[0], b[1], b[2]];
      if (Math.min(...s) > 0.15) { // ящик — шесть стенок
        for (let a = 0; a < 3; a++) for (const g of [-1, 1]) { const d = [...s], e = [...c]; d[a] = 0.018; e[a] += (g * (s[a] - 0.018)) / 2; list.push([e, d, b[6], b[7]]); }
      } else list.push([c, s, b[6], b[7]]);
    }
    const cells = [];
    for (const [c, s, lay, tint] of list) {
      const wood = lay === L.WOOD, n = s.map((d, i) => { const o = [...s].sort((x, y) => y - x); return d < 0.3 ? 1 : d === o[0] ? Math.max(1, Math.round(d / (cut * rr(0.7, 1.3)))) : wood && d > 0.3 ? Math.max(1, Math.round(d / rr(0.10, 0.2))) : Math.max(1, Math.round(d / (cut * 1.1))); });
      for (let i = 0; i < n[0]; i++) for (let j = 0; j < n[1]; j++) for (let k = 0; k < n[2]; k++) {
        const g = [i, j, k], e = c.map((v, a) => v + ((g[a] + 0.5) / n[a] - 0.5) * s[a]), d = s.map((v, a) => (v / n[a]) * (n[a] > 1 ? rr(0.55, 1.15) : 1));
        cells.push([e, d, lay, tint]);
      }
    }
    const keep = Math.min(1, max / cells.length), t0 = (1 - char) ** 2;
    for (const [e, d, lay, tint] of cells) {
      if (R1() > keep) continue;
      const p = at(e, w), c = rgb(tint), k = rr(0.8, 1.1) * (0.06 + 0.94 * t0);
      let vx = vel[0] + rr(-1, 1), vy = vel[1] + rr(-0.5, 1.5), vz = vel[2] + rr(-1, 1);
      if (from) { off[0] = p[0] - from[0]; off[1] = p[1] - from[1]; off[2] = p[2] - from[2]; const l = Math.max(0.4, Math.hypot(...off)), s = (power * rr(3, 11)) / (0.5 + l); vx += (off[0] / l) * s; vy += (off[1] / l) * s + s * 0.3; vz += (off[2] / l) * s; }
      const cloth = lay === L.FABRIC || lay === L.CARPET;
      this.emit('piece', p[0], p[1], p[2], vx, vy, vz, Math.max(0.004, d[0]), Math.max(0.004, cloth ? Math.min(d[1], 0.3) : d[1]), Math.max(0.004, d[2]), [c[0] * k, c[1] * k, c[2] * k], lay, q, 14);
      if (lay === L.WOOD && R1() < 0.8) for (let i = 0; i < 2; i++) this.emit('piece', p[0], p[1], p[2], vx * rr(0.6, 1.5) + rr(-2, 2), vy + rr(0, 2), vz * rr(0.6, 1.5) + rr(-2, 2), rr(0.05, 0.2), rr(0.004, 0.012), rr(0.006, 0.02), [0.62 * t0 + 0.02, 0.44 * t0 + 0.02, 0.27 * t0 + 0.02], L.WOOD); // светлая щепа
    }
  }

  update(dt) {
    const touched = new Set(), ray = this.ray, all = this.live;
    if (dt <= 0) return false;
    this.recheck(dt);
    // при завале считаем мелочь через кадр: глаз не заметит, а процессор — ещё как
    const stride = all.length > this.maxLive * 2 ? 3 : all.length > this.maxLive ? 2 : 1;
    this.turn = (this.turn + 1) % stride;
    for (let n = all.length - 1; n >= 0; n--) {
      const it = all[n], { p, v, P } = it;
      it.lag += dt;
      if (stride > 1 && it.i % stride !== this.turn) continue;
      const h = Math.min(it.lag, 0.07); it.lag = 0;
      it.age += h;
      v[1] -= 9.81 * h;
      if (P.drag) { const k = Math.exp(-P.drag * h); v[0] *= k; v[1] *= k; v[2] *= k; }
      if (P.k === 'paper') { v[0] += Math.sin(it.age * 5 + it.i) * 2.2 * h + 0.5 * h; v[2] += Math.cos(it.age * 4 + it.i * 2) * 2.2 * h; }
      const sp = Math.hypot(v[0], v[1], v[2]), step = sp * h, r = it.r;
      let stop = false;
      if (step > 1e-5) {
        ray.origin.x = p[0]; ray.origin.y = p[1]; ray.origin.z = p[2]; ray.dir.x = v[0] / sp; ray.dir.y = v[1] / sp; ray.dir.z = v[2] / sp;
        const hit = this.world.castRayAndGetNormal(ray, step + r, true, undefined, undefined, undefined, this.skip);
        if (hit) {
          const t = hit.timeOfImpact, nn = hit.normal;
          if (t <= 1e-4) { // родились внутри коллайдера — просто пролетаем
            if (it.age > 0.6) stop = true; else for (let k = 0; k < 3; k++) p[k] += v[k] * h;
          } else {
            const go = Math.max(0, t - r), d = (v[0] * nn.x + v[1] * nn.y + v[2] * nn.z);
            p[0] += (v[0] / sp) * go; p[1] += (v[1] / sp) * go; p[2] += (v[2] / sp) * go;
            const e = 1.28, f = 0.62;
            v[0] = (v[0] - d * nn.x * e) * f; v[1] = (v[1] - d * nn.y * e) * (Math.abs(nn.y) > 0.5 ? 1 : f); v[2] = (v[2] - d * nn.z * e) * f;
            it.w.multiplyScalar(0.55);
            if (nn.y > 0.5 && Math.hypot(v[0], v[1], v[2]) < 0.8) stop = true;
          }
        } else { p[0] += v[0] * h; p[1] += v[1] * h; p[2] += v[2] * h; }
      }
      if (p[1] < r) { p[1] = r; stop = true; }
      if (it.age > 11) stop = true;
      if (stop) this.lay(it);
      else { const wl = it.w.length(); if (wl > 0.01) it.q.premultiply(this.dq.setFromAxisAngle(this.v.copy(it.w).divideScalar(wl), wl * h)); }
      P.im.setMatrixAt(it.i, this.m.compose(this.v.set(p[0], p[1], p[2]), it.q, this.s.set(it.sx, it.sy, it.sz)));
      touched.add(P.im);
      if (stop) { it.rest = true; all[n] = all[all.length - 1]; all.pop(); }
    }
    for (const im of touched) im.instanceMatrix.needsUpdate = true;
    return touched.size > 0;
  }

  /** Здесь исчезла или сдвинулась опора: мелочь поблизости надо проверить. */
  disturb(x, y, z, r) {
    for (const q of this.zones) if (Math.hypot(q.x - x, q.y - y, q.z - z) + r < q.r + 0.4) { q.r = Math.max(q.r, r); q.n = 3; return; }
    if (this.zones.length < 40) this.zones.push({ x, y, z, r: r + 0.3, t: 0.06, n: 3 });
  }

  /** Лежит ли кусок на чём-нибудь. Если нет — падает дальше. */
  seat(it) {
    const { p, r } = it, ray = this.ray; if (p[1] < r + 0.03) return true;
    ray.origin.x = p[0]; ray.origin.y = p[1] + 0.02; ray.origin.z = p[2]; ray.dir.x = 0; ray.dir.y = -1; ray.dir.z = 0;
    if (this.world.castRay(ray, r + 0.11, true, undefined, undefined, undefined, this.skip)) return true;
    it.rest = false; it.age = 0; it.lag = 0; it.v[0] = it.v[2] = 0; it.v[1] = -0.2; it.w.set(rr(-3, 3), rr(-3, 3), rr(-3, 3)); this.live.push(it);
    return false;
  }

  /** Обход осевшей мелочи: сразу там, где пропала опора, и понемногу — везде. */
  recheck(dt) {
    const kinds = Object.keys(KINDS), hot = [];
    for (let i = this.zones.length - 1; i >= 0; i--) { const q = this.zones[i]; if ((q.t -= dt) > 0) continue; hot.push(q); q.t = 0.45; if (--q.n <= 0) this.zones.splice(i, 1); }
    let rays = 700;
    if (hot.length) for (const k of kinds) for (const it of this.pools[k].items) {
      if (!it || !it.rest || it.p[1] < 0.06) continue; if (rays <= 0) break;
      for (const q of hot) { const x = it.p[0] - q.x, y = it.p[1] - q.y, z = it.p[2] - q.z; if (x * x + y * y + z * z < q.r * q.r) { rays--; this.seat(it); break; } }
    }
    for (let n = 170; n > 0; n--) {
      const P = this.pools[kinds[this.scan.k]], it = P.items[this.scan.i++];
      if (this.scan.i >= P.items.length) { this.scan.i = 0; this.scan.k = (this.scan.k + 1) % kinds.length; }
      if (it?.rest) this.seat(it);
    }
  }

  /** Уложить кусок плашмя самой широкой стороной, чуть вразнобой — так кучи не стоят ребром. */
  lay(it) {
    const { P, sx, sy, sz } = it, t = P.flat || P.k === 'piece' ? 0.22 : 0; if (!t) return;
    const yaw = R1() * 6.283, a = (R1() - 0.5) * t * 2, b = (R1() - 0.5) * t * 2;
    if (P.k === 'piece' && (sx < sy || sz < sy)) { // доска стояла — кладём тонкой осью вверх
      if (sx <= sz) { it.q.setFromEuler(this.e.set(0, yaw, Math.PI / 2 + a, 'YXZ')); } else it.q.setFromEuler(this.e.set(Math.PI / 2 + a, yaw, 0, 'YXZ'));
    } else it.q.setFromEuler(this.e.set(a, yaw, b, 'YXZ'));
  }

  /** Взрыв рядом: осевшую мелочь подбрасывает. */
  unsettle(x, y, z, r, kick = 3) {
    for (const k in KINDS) for (const it of this.pools[k].items) {
      if (!it || !it.rest) continue;
      const dx = it.p[0] - x, dy = it.p[1] - y, dz = it.p[2] - z, d = Math.hypot(dx, dy, dz) + 0.3; if (d > r) continue;
      const s = kick * rr(0.4, 1.5) * (1 - d / r); if (s < 0.25) continue;
      it.rest = false; it.age = 0; it.lag = 0; it.v[0] = (dx / d) * s; it.v[1] = s * 0.8; it.v[2] = (dz / d) * s; it.p[1] += 0.02; it.w.set(rr(-9, 9), rr(-9, 9), rr(-9, 9)); this.live.push(it);
    }
  }

  get count() { let n = 0; for (const k in KINDS) n += this.pools[k].im.count; return n; }
  clear() { this.live.length = this.zones.length = 0; this.scan.k = this.scan.i = 0; for (const k in KINDS) { const P = this.pools[k]; P.items.length = 0; P.head = 0; P.im.count = 0; } }
}
