// Крупный бой на горе: битые плиты с арматурой, глыбы бетона, куски кладки, доски и двери.
// У каждого квадрата земли свой постоянный набор мест. Насыпь поднялась выше — на месте появляется кусок и дальше едет вверх вместе с ней,
// срыли — пропадает. Поэтому любая гора сверху состоит из обломков дома, а не из гладкой земли. Рисуются пачками, без физики.

import * as THREE from 'three';
import { Herd } from './herd.js';
import { dusty } from './gust.js';
import { makeRng, clamp } from '../core/math.js';
import { L, LAYERS } from '../world/layers.js';

const TOP = -1; // грань, у которой слой свой у каждого куска: обои, краска подъезда, побелка
const Q = new THREE.Quaternion(), Y = new THREE.Quaternion(), E = new THREE.Euler(), M = new THREE.Matrix4(), P = new THREE.Vector3(), S = new THREE.Vector3(), N = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);

/** Сборщик граней: позиция, нормаль, слой текстуры, оттенок. */
class Kit {
  constructor() { this.p = []; this.n = []; this.l = []; this.c = []; }
  tri(a, b, c, layer, k = 1) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n) || 1, t = typeof k === 'number' ? [k, k, k] : k;
    for (const q of [a, b, c]) { this.p.push(...q); this.n.push(n[0] / l, n[1] / l, n[2] / l); this.l.push(layer); this.c.push(...t); }
  }
  quad(a, b, c, d, layer, k) { this.tri(a, b, c, layer, k); this.tri(a, c, d, layer, k); }
  box(x0, y0, z0, x1, y1, z1, layer, k, turn = (q) => q) {
    const v = (i) => turn([i & 1 ? x1 : x0, i & 2 ? y1 : y0, i & 4 ? z1 : z0]);
    for (const [a, b, c, d] of [[0, 4, 6, 2], [1, 3, 7, 5], [0, 1, 5, 4], [2, 6, 7, 3], [0, 2, 3, 1], [4, 5, 7, 6]]) this.quad(v(a), v(b), v(c), v(d), layer, k);
  }
  /** Гнутый прут из нескольких отрезков, в сечении треугольник. */
  rod(path, r, k = [0.34, 0.2, 0.13]) {
    const ring = path.map((p, i) => { const a = path[Math.max(0, i - 1)], b = path[Math.min(path.length - 1, i + 1)], d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize(), u = new THREE.Vector3(d.z, 0.3, -d.x).cross(d).normalize(), v = d.clone().cross(u); return [0, 2.09, 4.19].map((t) => [p[0] + (u.x * Math.cos(t) + v.x * Math.sin(t)) * r[0], p[1] + (u.y * Math.cos(t) + v.y * Math.sin(t)) * r[1], p[2] + (u.z * Math.cos(t) + v.z * Math.sin(t)) * r[0]]); });
    for (let i = 0; i + 1 < ring.length; i++) for (let j = 0; j < 3; j++) this.quad(ring[i][j], ring[i][(j + 1) % 3], ring[i + 1][(j + 1) % 3], ring[i + 1][j], L.METAL, k);
  }
  done() {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3)); g.setAttribute('aL', new THREE.Float32BufferAttribute(this.l, 1)); g.computeBoundingSphere(); return g;
  }
}

/** Обломок плиты в коробке 1×1×1: один-два ровных заводских края, остальные — рваный излом. rods — торчит арматура. */
function panel(seed, rods, n = 11) {
  const R = makeRng(seed), K = new Kit(), rim = [], low_ = n < 9, flat = R() < 0.6 ? 1 : 2;
  for (let i = 0; i < n; i++) {
    const t = (i / n) * 6.283 + (R() - 0.5) * 0.3; let x = Math.cos(t) * (0.36 + 0.3 * R()), z = Math.sin(t) * (0.36 + 0.3 * R()); const raw = !((x > 0.3) || (flat > 1 && z > 0.3)); if (x > 0.3) x = 0.46; if (flat > 1 && z > 0.3) z = 0.44;
    rim.push({ x, z, raw, dx: raw ? (R() - 0.4) * 0.13 : 0, dz: raw ? (R() - 0.4) * 0.13 : 0, mx: raw ? (R() - 0.5) * 0.12 : 0, mz: raw ? (R() - 0.5) * 0.12 : 0, y: raw ? (R() - 0.5) * 0.5 : 0 });
  }
  const top = (q) => [q.x, 0.5, q.z], mid = (q) => [q.x * (1 + q.mx), q.y, q.z * (1 + q.mz)], low = (q) => [q.x + q.dx * Math.sign(q.x), -0.5, q.z + q.dz * Math.sign(q.z)];
  for (let i = 0; i < n; i++) {
    const a = rim[i], b = rim[(i + 1) % n], raw = a.raw || b.raw, side = raw ? L.CORE : L.CONCRETE, k = raw ? 0.95 : 1;
    K.tri([0, 0.5, 0], top(b), top(a), TOP); if (low_) { K.quad(top(a), top(b), low(b), low(a), side, k); if (i && i < n - 1) K.tri(low(rim[0]), low(a), low(b), L.CONCRETE, 0.95); continue; } K.tri([0, -0.5, 0], low(a), low(b), L.CONCRETE, 0.95); K.quad(top(a), top(b), mid(b), mid(a), side, k); K.quad(mid(a), mid(b), low(b), low(a), side, k * 0.9);
  }
  if (rods) for (let i = 0; i < n; i++) { const a = rim[i], b = rim[(i + 1) % n]; if (!a.raw || !b.raw || R() < 0.35) continue; const x = (a.x + b.x) / 2, z = (a.z + b.z) / 2, l = 0.16 + 0.34 * R(), w = (R() - 0.5) * 0.3, d = Math.hypot(x, z), ux = x / d, uz = z / d, up = (R() - 0.6) * 3.2; K.rod([[x * 0.85, 0, z * 0.85], [x + ux * l * 0.5, up * 0.25, z + uz * l * 0.5], [x + ux * l * 0.9 - uz * w, up, z + uz * l * 0.9 + ux * w]], [0.008, 0.05]); }
  return K.done();
}

/** Глыба: многогранник, сколотый плоскостями. */
function lump(seed, detail = 1) {
  const R = makeRng(seed), g = new THREE.IcosahedronGeometry(0.62, detail), p = g.attributes.position, cuts = Array.from({ length: 6 }, () => [new THREE.Vector3(R() - 0.5, R() - 0.5, R() - 0.5).normalize(), 0.3 + 0.16 * R()]), K = new Kit(), v = new THREE.Vector3(), at = [];
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); for (const [n, d] of cuts) { const o = v.dot(n) - d; if (o > 0) v.addScaledVector(n, -o); } at.push([v.x, v.y, v.z]); }
  for (let i = 0; i < at.length; i += 3) K.tri(at[i], at[i + 1], at[i + 2], L.CORE, 0.86 + 0.24 * R()); return K.done();
}

/** Кусок кладки в метрах: ряды кирпича с рваными, ступенчатыми краями, с одной стороны — штукатурка. */
function masonry(seed, len, rows, rough) {
  const R = makeRng(seed), K = new Kit(), h = 0.077, t = 0.125, H = rows * h; let a = -len / 2, b = len / 2;
  for (let i = 0; i < rows; i++) {
    const y = i * h - H / 2; a = clamp(a + (R() - 0.5) * 0.26, -len * 0.55, -len * 0.2); b = clamp(b + (R() - 0.5) * 0.26, len * 0.2, len * 0.55); K.box(a, y, -t, b, y + h * 0.96, t, rough, 0.9 + 0.2 * R());
    if (R() < 0.75) { const s = (b - a) * (0.3 + 0.6 * R()), o = a + R() * (b - a - s); K.box(o, y, t, o + s, y + h, t + 0.018, L.WHITEWASH, 0.92); }
  }
  return K.done();
}

/** Он же издали: два бруска. */
function block(len, rows, rough) { const K = new Kit(), h = rows * 0.077; K.box(-len * 0.45, -h / 2, -0.125, len * 0.36, h * 0.1, 0.125, rough); K.box(-len * 0.3, h * 0.1, -0.125, len * 0.48, h / 2, 0.125, rough); return K.done(); }

/** Доски, дверь, щит от шкафа — одной кучкой. */
function planks(seed) {
  const R = makeRng(seed), K = new Kit(), tone = [[0.95, 0.9, 0.8], [0.62, 0.42, 0.26], [0.8, 0.66, 0.46], [0.5, 0.33, 0.2]];
  for (let i = 0; i < 5; i++) {
    const wide = i === 0, l = wide ? 1.7 : 0.7 + 1.1 * R(), w = wide ? 0.74 : 0.06 + 0.16 * R() ** 2, h = wide ? 0.036 : 0.02 + 0.02 * R(), m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler((R() - 0.5) * 0.7, R() * 6.28, (R() - 0.5) * 0.9, 'YXZ')).setPosition((R() - 0.5) * 0.7, 0.05 + 0.07 * i, (R() - 0.5) * 0.7), v = new THREE.Vector3();
    K.box(-l / 2, -h / 2, -w / 2, l / 2, h / 2, w / 2, L.WOOD, tone[(R() * 4) | 0], (q) => v.set(...q).applyMatrix4(m).toArray());
  }
  return K.done();
}

/** Клубок прутьев и рваная сетка. */
function wires(seed) {
  const R = makeRng(seed), K = new Kit(); for (let i = 0; i < 9; i++) { const t = R() * 6.283, c = Math.cos(t), s = Math.sin(t), o = (R() - 0.5) * 0.9, l = 0.5 + 0.9 * R(), h = R() * 0.9, w = (R() - 0.5) * 0.6; K.rod([[-c * l * 0.6 - s * o, -0.12, -s * l * 0.6 + c * o], [-s * o, 0.1 + h * 0.3, c * o], [c * l * 0.5 - s * (o + w * 0.5), h * 0.75, s * l * 0.5 + c * (o + w * 0.5)], [c * l * 0.8 - s * (o + w), h * 0.9 * R(), s * l * 0.8 + c * (o + w)]], [0.008, 0.008]); } return K.done();
}

function paint(tex) {
  const m = new THREE.MeshStandardMaterial({ roughness: 1, vertexColors: true });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uAlbedo = { value: tex.albedo }; sh.uniforms.uNormal = { value: tex.normal }; sh.uniforms.uScale = { value: tex.scale };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aL, aTop; varying vec3 vO, vON; varying vec2 vLow; flat varying float vLay;').replace('#include <begin_vertex>', `#include <begin_vertex>
      vec3 zs=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz)); vO=position*zs+fract(instanceMatrix[3].xzx*.37); vON=normal; vLay=aL<0.?aTop:aL; vLow=vec2((mat3(instanceMatrix)*position).y/max(zs.x,.3), normalize(mat3(instanceMatrix)*(normal/(zs*zs))).y);`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vO, vON; varying vec2 vLow; flat varying float vLay; uniform highp sampler2DArray uAlbedo, uNormal; uniform vec2 uScale[${LAYERS.length}]; vec4 gT; vec3 gB;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 an=abs(vON); vec2 cu=an.y>an.x&&an.y>an.z?vO.xz:an.x>an.z?vO.zy:vO.xy; vec3 lp=vec3(cu*uScale[int(vLay+.5)],vLay); gT=texture(uAlbedo,lp); gB=texture(uNormal,lp).xyz; diffuseColor.rgb*=gT.rgb*gT.rgb*1.15;
        float grit=texture(uAlbedo,vec3(cu*.9+.3,${L.CORE}.)).g, dirt=smoothstep(.40,.74,texture(uAlbedo,vec3(cu*.37,${L.CONCRETE}.)).g+(grit-.55)*.6); // всё, что лежало под домом, в серой пыли
        diffuseColor.rgb=mix(diffuseColor.rgb, vec3(.30,.285,.255)*mix(.7,1.15,grit), clamp(smoothstep(-.1,.9,vLow.y)*.55+.18,0.,1.)*mix(.45,1.,dirt)); diffuseColor.rgb*=mix(.34,1.,smoothstep(-.34,.10,vLow.x));`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(gT.a,1.,.6);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n{ vec3 dx=dFdx(vViewPosition), dy=dFdy(vViewPosition); vec2 b=(gB.xy-.5)*1.1; vec3 T=normalize(dx+1e-6), B=normalize(cross(normal,T)); normal=normalize(normal+T*b.x+B*b.y); }');
  };
  m.customProgramCacheKey = () => 'scree'; return dusty(m);
}

// что бывает в горе: [вид, доля в панельном доме, доля в кирпичном, меньше, больше] — размеры в метрах, у кладки и досок размер свой
const SORTS = [['panel', 0.50, 0.24, 0.6, 2.9], ['lump', 0.28, 0.20, 0.28, 1.0], ['wall', 0.03, 0.38, 0.85, 1.2], ['wood', 0.12, 0.12, 0.8, 1.15], ['wire', 0.07, 0.06, 0.8, 1.5]];
const SIDE = [L.CONCRETE, L.CONCRETE, L.WHITEWASH, L.WHITEWASH, L.PODEZD, L.WALLPAPER_A, L.WALLPAPER_B, L.CORE];

export class Scree {
  /** heap — насыпь, top(x, z) — её верх, most — сколько кусков может лежать на карте, thick — сколько мест в квадрате 8×8 м. */
  constructor({ scene, tex, heap, top, most = 6000, thick = 84 }) {
    Object.assign(this, { heap, top, thick }); this.cells = new Map(); this.G = heap.land.grid;
    const mat = this.mat = paint(tex), one = (g) => [[g, mat, null, true]], pack = (near, far, part, reach) => { const h = new Herd(scene, 0, far ? [{ to: 24, parts: one(near) }, { to: 46, parts: one(far) }, { to: reach, parts: one(far), cast: false }] : [{ to: reach, parts: one(near), cast: false }], { r: 1.3, tint: true, extra: 'aTop', room: Math.ceil(most * part) }); h.spare = []; return h; };
    this.sorts = {
      panel: [3, 8, 21, 34].map((s) => pack(panel(s, true), panel(s, false, 7), 0.16, 320)), lump: [5, 13].map((s) => pack(lump(s), lump(s, 0), 0.13, 150)),
      wall: [[2, 1.5, 9, L.REDBRICK, 260], [7, 1.05, 6, L.SILICATE, 200], [11, 0.72, 4, L.REDBRICK, 130]].map(([s, l, n, t, far]) => pack(masonry(s, l, n, t), block(l, n, t), 0.13, far)),
      wood: [pack(planks(4), planks(4), 0.13, 130)], wire: [pack(wires(6), null, 0.08, 46)] };
    this.herds = Object.values(this.sorts).flat();
  }

  /** Верх квадрата k изменился: поставить недостающие куски, поднять или убрать те, что есть. */
  tile(k) {
    const { X0, Z0, TX, STEP, CELLS, W } = this.G, T = STEP * CELLS, x0 = X0 + (k % TX) * T, z0 = Z0 + Math.floor(k / TX) * T, { heap, top } = this, hard = heap.land.hard; let c = this.cells.get(k);
    for (let j = 0; j < this.thick; j++) {
      const was = c?.[j], R = makeRng(k * 7919 + j * 131 + (was?.salt || 0) * 7), x = x0 + R() * T, z = z0 + R() * T, o = Math.round((z - Z0) / STEP) * W + Math.round((x - X0) / STEP), h = heap.amount(o), big = R(), need = 0.34 + 0.55 * big ** 3;
      if (h < need * (was?.herd ? 0.6 : 1)) { if (was?.herd) this.drop(was); continue; }
      const q = was || { salt: 0, herd: null }; if (!was) { c ??= new Array(this.thick); this.cells.set(k, c); c[j] = q; }
      if (!q.herd) {
        const brick = heap.brick(o); let t = R(), sort = SORTS[0]; for (const s of SORTS) { const w = s[1] + (s[2] - s[1]) * brick; if (t < w) { sort = s; break; } t -= w; }
        const L0 = this.sorts[sort[0]], herd = L0[(R() * L0.length) | 0], slot = herd.spare.pop() ?? herd.add(); if (slot < 0) continue; const tight = hard[o] && h < 1.5 && !heap.razed(o), g = sort[0], s = g === 'panel' || g === 'lump' ? sort[3] + (Math.min(sort[4], tight ? 0.9 : 0.8 + h * 0.9) - sort[3]) * big ** 1.5 : sort[3] + (sort[4] - sort[3]) * R();
        Object.assign(q, { herd, slot, x, z, yaw: R() * 6.283, a: (R() - 0.5) * (g === 'panel' ? 1.5 : g === 'wall' ? 2.6 : 0.7), b: (R() - 0.5) * 0.9, sink: g === 'panel' ? 0.05 + 0.14 * R() : g === 'lump' ? 0.12 : 0 }); q.s = g === 'panel' ? [s * (0.8 + 0.6 * R()), 0.15 + 0.09 * R(), s] : g === 'lump' ? [s * (0.8 + 0.5 * R()), s * (0.55 + 0.4 * R()), s] : [s, s, s]; q.g = g;
        const u = 0.78 + 0.4 * R(), side = SIDE[(R() * SIDE.length) | 0]; herd.extra[slot] = side; herd.tint.set(g !== 'panel' ? [u, u, u] : side === L.PODEZD ? [0.62 * u, 0.86 * u, 0.74 * u] : side === L.WHITEWASH ? [0.74 * u, 0.72 * u, 0.66 * u] : [u, u * (0.97 + 0.04 * R()), u * (0.92 + 0.08 * R())], slot * 3);
      }
      this.seat(q);
    }
    const F = c?.free; if (!F) return; let n = 0; // упавшие панели: гора выросла над ними — они внутри неё, и рисовать их незачем
    for (const q of F) { if (!q.herd) continue; const y = top(q.x, q.z); if (y > q.y + 0.25 + q.s[2] * 0.3) { this.drop(q); continue; } if (y < q.y - 0.12) this.seat(q); F[n++] = q; } F.length = n;
  }

  seat(q) {
    const { top } = this, e = 0.55, y = q.y = top(q.x, q.z); N.set(top(q.x - e, q.z) - top(q.x + e, q.z), 2 * e, top(q.x, q.z - e) - top(q.x, q.z + e)).normalize(); Y.setFromUnitVectors(UP, N); Q.setFromEuler(E.set(q.a, q.yaw, q.b, 'YXZ')).premultiply(Y);
    const lift = q.g === 'panel' ? Math.abs(Math.sin(q.a)) * q.s[2] * 0.2 - q.sink * q.s[2] * 0.3 : q.g === 'lump' ? q.s[1] * 0.1 : q.g === 'wall' ? 0.1 : 0.02; q.herd.set(q.slot, M.compose(P.set(q.x, y + lift, q.z), Q, S.set(...q.s)));
  }

  /** Сюда упала панель или перекрытие: раскололась на n кусков, они лежат здесь, пока их не завалит. g — вид, s — поперечник, h — толщина, side — что на лицевой стороне, tint — цвет. */
  land(x, z, { g, s, h = 0.18, side, tint, n = 1 }) {
    const R = Math.random, { X0, Z0, TX, TZ, STEP, CELLS } = this.G, T = STEP * CELLS, L0 = this.sorts[g];
    for (let i = 0; i < n; i++) {
      const px = x + (R() - 0.5) * s * 1.6 * (n > 1), pz = z + (R() - 0.5) * s * 1.6 * (n > 1), tx = Math.floor((px - X0) / T), tz = Math.floor((pz - Z0) / T); if (tx < 0 || tz < 0 || tx >= TX || tz >= TZ) continue;
      const herd = L0[(R() * L0.length) | 0], slot = herd.spare.pop() ?? herd.add(); if (slot < 0) return; const u = 0.82 + 0.34 * R(), k = s * (0.7 + 0.5 * R()), q = { herd, slot, x: px, z: pz, g, yaw: R() * 6.283, a: (R() - 0.5) * 1.3, b: (R() - 0.5) * 0.8, sink: 0.1 * R(), s: g === 'panel' ? [k * (0.9 + 0.5 * R()), h, k] : g === 'lump' ? [k, k * 0.7, k] : [1, 1, 1] };
      herd.extra[slot] = side; herd.tint.set(tint.map((v) => v * u), slot * 3); const id = tz * TX + tx; let c = this.cells.get(id); if (!c) this.cells.set(id, c = new Array(this.thick)); (c.free ??= []).push(q); this.seat(q);
    }
  }
  drop(q) { q.herd.hide(q.slot); q.herd.spare.push(q.slot); q.herd = null; }

  /** Рвануло рядом: куски в радиусе r разлетелись, на их место насыпь потом вынесет другие. each(x, y, z, размер) — чем стал кусок. */
  blast(x, y, z, r, each) {
    const { X0, Z0, TX, TZ, STEP, CELLS } = this.G, T = STEP * CELLS, at = (v, o, n) => clamp(Math.floor((v - o) / T), 0, n - 1);
    for (let j = at(z - r, Z0, TZ); j <= at(z + r, Z0, TZ); j++) for (let i = at(x - r, X0, TX); i <= at(x + r, X0, TX); i++) { const c = this.cells.get(j * TX + i); if (c) for (const q of c.free ? [...c, ...c.free] : c) if (q?.herd && (q.x - x) ** 2 + (q.z - z) ** 2 < r * r) { const h = this.top(q.x, q.z); if (Math.abs(h - y) > r) continue; each?.(q.x, h + 0.2, q.z, Math.max(q.s[0], q.s[2])); this.drop(q); q.salt++; } }
  }
  clear() { for (const c of this.cells.values()) for (const q of c.free ? [...c, ...c.free] : c) if (q?.herd) this.drop(q); this.cells.clear(); }
}
