// Что ещё бывает в руках, кроме гранатомёта: лазерный целеуказатель для КАБ и подрывной заряд. И сама бомба.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const flat = (g) => { g = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k); return g; };
const merge = (a) => mergeGeometries(a.map(flat));
const box = (x, y, z, sx, sy, sz, rx = 0) => new THREE.BoxGeometry(sx, sy, sz).rotateX(rx).translate(x, y, z);
const cyl = (x, y, z, r, len, axis = 'z', r2 = r, seg = 20) => { const g = new THREE.CylinderGeometry(r, r2, len, seg); if (axis === 'z') g.rotateX(Math.PI / 2); if (axis === 'x') g.rotateZ(Math.PI / 2); return g.translate(x, y, z); };
const lathe = (pts, seg = 26) => new THREE.LatheGeometry(pts.map(([z, r]) => new THREE.Vector2(r, z)), seg).rotateX(Math.PI / 2);
const std = (color, roughness, metalness = 0, o = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...o });
const group = (parts) => { const g = new THREE.Group(); for (const [geo, mat] of parts) { const m = new THREE.Mesh(geo, mat); m.receiveShadow = true; g.add(m); } return g; };

/** Целеуказатель: короб с двумя окнами, окуляр, ручки. Смотрит в -Z. */
export function designator(M) {
  const shell = std(0x4a4f3a, 0.62), rubber = std(0x131412, 0.85), led = std(0x220503, 0.4, 0, { emissive: 0xff2a10, emissiveIntensity: 5 });
  const body = merge([box(0, 0, -0.02, 0.170, 0.085, 0.20), box(0, 0.050, -0.02, 0.12, 0.018, 0.15), box(0.062, -0.01, -0.125, 0.04, 0.05, 0.02)]);
  const dark = merge([cyl(-0.040, 0.004, -0.140, 0.034, 0.05), cyl(0.045, 0.012, -0.135, 0.020, 0.035), cyl(0, 0.006, 0.100, 0.022, 0.05, 'z', 0.030), box(0.100, -0.02, 0.01, 0.022, 0.11, 0.035, -0.2), box(-0.100, -0.02, 0.01, 0.022, 0.11, 0.035, -0.2), box(0, 0.062, -0.05, 0.05, 0.008, 0.02), ...[-0.03, 0, 0.03].map((x) => cyl(x, 0.062, 0.03, 0.006, 0.006, 'y'))]);
  const lens = merge([cyl(-0.040, 0.004, -0.1655, 0.029, 0.001), cyl(0.045, 0.012, -0.153, 0.016, 0.001)]);
  return group([[body, shell], [dark, rubber], [lens, M.lens], [merge([cyl(0.066, 0.046, 0.06, 0.0035, 0.004, 'y')]), led]]);
}

/** Заряд: брикет в обёртке, перетянутый лентой, с приёмником и огоньком. */
export function charge() {
  const wrap = std(0x77704e, 0.8), tape = std(0x16171a, 0.5), led = std(0x2a0403, 0.4, 0, { emissive: 0xff2010, emissiveIntensity: 6 });
  const g = group([[merge([box(0, 0, 0, 0.19, 0.055, 0.115)]), wrap], [merge([box(-0.055, 0, 0, 0.022, 0.058, 0.118), box(0.055, 0, 0, 0.022, 0.058, 0.118), box(0, 0.036, 0, 0.06, 0.020, 0.075), cyl(0.022, 0.075, -0.025, 0.0018, 0.07, 'y')]), tape], [merge([cyl(-0.016, 0.048, 0.02, 0.005, 0.006, 'y')]), led]]);
  g.userData.led = led; return g;
}

/** Бомба с крыльями, нос в -Z, длина около двух с половиной метров. */
export function bomb() {
  const body = std(0x4c5348, 0.5, 0.25), kit = std(0x9ea39d, 0.45, 0.2), band = std(0x8d2a18, 0.6), dark = std(0x1a1c1b, 0.6);
  const fin = (a) => box(0, 0.24, 1.02, 0.012, 0.28, 0.30, -0.25).rotateZ(a + Math.PI / 4);
  const wing = (s) => { const sh = new THREE.Shape([[0, 0], [1.15, 0.34], [1.15, 0.50], [0, 0.26]].map(([x, y]) => new THREE.Vector2(x * s, y))), g = new THREE.ExtrudeGeometry(sh, { depth: 0.022, bevelEnabled: false }); return g.rotateX(Math.PI / 2).translate(0.08 * s, 0.245, -0.28); };
  const g = group([
    [lathe([[-1.25, 0], [-1.22, 0.05], [-1.10, 0.115], [-0.90, 0.170], [-0.68, 0.198], [-0.5, 0.2], [0.55, 0.2], [0.85, 0.165], [1.10, 0.10], [1.14, 0.0]]), body],
    [merge([box(0, 0.215, -0.05, 0.16, 0.07, 1.15), wing(1), wing(-1), cyl(0, 0, 1.06, 0.205, 0.14, 'z', 0.205)]), kit], [lathe([[-0.62, 0.2], [-0.62, 0.2035], [-0.56, 0.2035], [-0.56, 0.2]]), band], [merge([0, 1, 2, 3].map((i) => fin(i * Math.PI / 2))), dark],
  ]);
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; } }); return g;
}
