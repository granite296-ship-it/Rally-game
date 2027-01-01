// Модели того, что прилетает: бомбы, ракеты, боевые элементы и штурмовик. Нос в -Z, размеры в метрах.

import * as THREE from 'three';
import { box, cyl, group, lathe, merge, std } from './player/tools.js';

const M = {};
const mat = () => Object.assign(M, M.body ? {} : {
  body: std(0x4c5348, 0.5, 0.25), steel: std(0x8b9091, 0.38, 0.55), kit: std(0x9ea39d, 0.45, 0.2), red: std(0x8d2a18, 0.6), yellow: std(0xa8862a, 0.6), dark: std(0x1a1c1b, 0.6), pale: std(0xb9bab2, 0.5, 0.1),
  glass: std(0x0c1016, 0.08, 0.2), hot: std(0x1a0d06, 0.5, 0, { emissive: 0xff7a28, emissiveIntensity: 9 }), sky: std(0x76838a, 0.55, 0.15), camo: std(0x59624d, 0.6, 0.1),
});
const ring = (z, r, w) => lathe([[z, r], [z, r + 0.0035], [z + w, r + 0.0035], [z + w, r]]);
/** Перо: трапеция от корпуса наружу. root и tip — хорды, sweep — насколько конец отстаёт. */
const fin = (z, r, span, root, tip, sweep, th = 0.012) => { const g = new THREE.ExtrudeGeometry(new THREE.Shape([[0, 0], [span, sweep], [span, sweep + tip], [0, root]].map(([x, y]) => new THREE.Vector2(x, y))), { depth: th, bevelEnabled: false }); return g.rotateX(Math.PI / 2).translate(r, th / 2, z); };
const cross = (n, turn, ...a) => Array.from({ length: n }, (_, i) => fin(...a).rotateZ(turn + (i * 2 * Math.PI) / n));
const done = (g) => { g.traverse((o) => { if (o.isMesh) o.castShadow = true; }); return g; };

const X = Math.PI / 4;
export const MODELS = {
  /** ФАБ с УМПК: сверху планер с раскрытым крылом, сзади его хвост. */
  fab() {
    mat(); const wing = (s) => { const sh = new THREE.Shape([[0, 0], [1.15, 0.34], [1.15, 0.50], [0, 0.26]].map(([x, y]) => new THREE.Vector2(x * s, y))); return new THREE.ExtrudeGeometry(sh, { depth: 0.022, bevelEnabled: false }).rotateX(Math.PI / 2).translate(0.08 * s, 0.245, -0.28); };
    return done(group([
      [lathe([[-1.25, 0], [-1.22, 0.05], [-1.10, 0.115], [-0.90, 0.170], [-0.68, 0.198], [-0.5, 0.2], [0.55, 0.2], [0.85, 0.165], [1.10, 0.10], [1.14, 0.0]]), M.body],
      [merge([box(0, 0.215, -0.05, 0.16, 0.07, 1.15), wing(1), wing(-1), cyl(0, 0, 1.06, 0.205, 0.14), box(0, 0.262, -0.5, 0.05, 0.03, 0.10)]), M.kit], [ring(-0.62, 0.2, 0.06), M.red], [merge(cross(4, X, 0.86, 0.1, 0.28, 0.30, 0.18, 0.10)), M.dark],
    ]));
  },
  /** КАБ: на носу качается головка с кольцом, сзади большие перья. */
  kab() {
    mat(); return done(group([
      [lathe([[-1.22, 0], [-1.215, 0.075], [-1.06, 0.085], [-1.05, 0.045], [-0.98, 0.045], [-0.97, 0.12], [-0.72, 0.19], [-0.62, 0.2], [0.9, 0.2], [1.12, 0.15], [1.12, 0]]), M.body], [lathe([[-1.19, 0.10], [-1.19, 0.115], [-1.10, 0.115], [-1.10, 0.10]]), M.dark],
      [merge([cyl(0, 0, -1.221, 0.06, 0.004)]), M.glass], [merge([...cross(4, X, -0.80, 0.16, 0.16, 0.16, 0.10, 0.05), ...cross(4, X, 0.45, 0.19, 0.30, 0.62, 0.40, 0.22)]), M.pale], [merge([ring(-0.5, 0.2, 0.05), ring(-0.38, 0.2, 0.02)]), M.red],
    ]));
  },
  /** Бетонобойная: узкая, с толстым литым носом. */
  betab() {
    mat(); return done(group([
      [lathe([[-1.35, 0], [-1.30, 0.03], [-1.05, 0.10], [-0.80, 0.145], [-0.72, 0.15]]), M.steel], [lathe([[-0.72, 0.15], [0.75, 0.165], [1.05, 0.12], [1.05, 0]]), M.body], [merge([ring(-0.66, 0.152, 0.05), ring(-0.2, 0.157, 0.02)]), M.red], [merge(cross(4, X, 0.72, 0.12, 0.24, 0.34, 0.24, 0.12)), M.dark],
    ]));
  },
  /** ОДАБ: бочка с жидкостью и длинный взрыватель на носу. */
  odab() {
    mat(); return done(group([
      [lathe([[-1.0, 0], [-0.99, 0.10], [-0.92, 0.20], [-0.80, 0.25], [0.70, 0.25], [0.95, 0.19], [1.05, 0.12], [1.05, 0]]), M.pale], [merge([cyl(0, 0, -1.18, 0.022, 0.38), cyl(0, 0, -1.36, 0.035, 0.03)]), M.dark],
      [merge([ring(-0.70, 0.25, 0.07), ring(0.5, 0.25, 0.03)]), M.red], [merge(cross(4, X, 0.72, 0.15, 0.24, 0.34, 0.22, 0.10)), M.dark],
    ]));
  },
  rbk() {
    mat(); return done(group([
      [lathe([[-1.15, 0], [-1.12, 0.07], [-0.95, 0.17], [-0.72, 0.225], [0.62, 0.225], [0.95, 0.15], [1.10, 0.11], [1.10, 0]]), M.body], [merge([ring(-0.66, 0.225, 0.06), ring(0.0, 0.225, 0.02), ring(0.45, 0.225, 0.02)]), M.yellow], [merge(cross(4, X, 0.72, 0.12, 0.26, 0.34, 0.22, 0.10)), M.dark],
    ]));
  },
  x29() {
    mat(); return done(group([
      [lathe([[-1.95, 0], [-1.93, 0.06], [-1.75, 0.14], [-1.45, 0.19], [1.75, 0.19], [1.9, 0.16], [1.9, 0]]), M.pale], [merge([...cross(4, X, -1.45, 0.17, 0.22, 0.24, 0.12, 0.10), ...cross(4, X, 0.55, 0.18, 0.36, 1.15, 0.45, 0.70)]), M.kit], [merge([ring(-1.3, 0.19, 0.06), ring(-0.4, 0.19, 0.03)]), M.red], [merge([cyl(0, 0, 1.905, 0.12, 0.02)]), M.hot],
    ]));
  },
  /** «Искандер»: семь метров, конус без перехода в цилиндр, четыре руля. */
  iskander() {
    mat(); return done(group([
      [lathe([[-3.65, 0], [-3.60, 0.045], [-3.2, 0.15], [-2.4, 0.29], [-1.4, 0.40], [-0.3, 0.46], [3.3, 0.46], [3.55, 0.42]]), M.camo], [lathe([[3.55, 0.42], [3.6, 0.30], [3.6, 0]]), M.dark], [merge([ring(-1.35, 0.402, 0.03), ring(0.9, 0.46, 0.03), ring(2.9, 0.46, 0.05)]), M.dark], [merge(cross(4, X, 2.95, 0.42, 0.42, 0.55, 0.28, 0.24, 0.03)), M.dark],
    ]));
  },
  /** Ракета С-8, вдвое толще настоящей, иначе в полёте её не разглядеть. */
  s8() { mat(); return merge([lathe([[-0.8, 0], [-0.72, 0.05], [-0.5, 0.075], [0.7, 0.075], [0.7, 0]], 10), ...cross(6, 0, 0.5, 0.06, 0.13, 0.28, 0.24, 0.10, 0.008)]); },
  /** Боевой элемент кассеты: шарик с оперением. */
  bit() { mat(); return merge([lathe([[-0.14, 0], [-0.11, 0.07], [0.0, 0.10], [0.10, 0.07], [0.12, 0.02], [0.26, 0.02], [0.26, 0]], 10), ...cross(4, 0, 0.14, 0.01, 0.09, 0.12, 0.10, 0.02, 0.008)]); },
  tracer() { return new THREE.CylinderGeometry(0.035, 0.02, 2.6, 5).rotateX(Math.PI / 2); },

  /** Су-25: прямое крыло, горб, подвески с блоками, два сопла. */
  jet() {
    mat(); const wing = (s) => fin(-1.2, 0.5, 6.7, 2.9, 1.3, 1.05, 0.16).scale(s, 1, 1), tail = (s) => fin(5.9, 0.3, 2.1, 1.3, 0.7, 0.5, 0.10).scale(s, 1, 1).translate(0, 0.55, 0);
    const flip = (g) => { const a = g.attributes.position; for (let i = 0; i < a.count; i += 3) for (let k = 0; k < 3; k++) { const q = a.getComponent(i + 1, k); a.setComponent(i + 1, k, a.getComponent(i + 2, k)); a.setComponent(i + 2, k, q); } g.computeVertexNormals(); return g; }; // зеркальная половина вывернута
    const left = (f) => { const g = f(-1); return flip(g.index ? g.toNonIndexed() : g); }, pods = [-4.9, -3.7, -2.5, 2.5, 3.7, 4.9];
    return done(group([
      [merge([lathe([[-7.4, 0], [-7.3, 0.16], [-6.4, 0.42], [-5.0, 0.62], [-3.4, 0.72], [3.5, 0.66], [6.5, 0.36], [7.6, 0.12], [7.6, 0]], 18), box(0, 0.55, -0.6, 0.72, 0.62, 5.6), cyl(0.82, 0.0, 0.4, 0.44, 5.6, 'z', 0.50), cyl(-0.82, 0.0, 0.4, 0.44, 5.6, 'z', 0.50), fin(4.6, 0.5, 2.6, 2.4, 1.1, 1.5, 0.12).rotateZ(Math.PI / 2), wing(1), tail(1), left(wing), left(tail)]), M.camo],
      [merge([cyl(0.82, 0, -2.42, 0.36, 0.05), cyl(-0.82, 0, -2.42, 0.36, 0.05), ...pods.map((x) => cyl(x, -0.42, 0.1, 0.24, 2.3)), ...pods.map((x) => box(x, -0.16, 0.2, 0.08, 0.3, 1.1))]), M.dark],
      [merge([new THREE.SphereGeometry(0.5, 14, 10).scale(0.72, 0.85, 1.9).translate(0, 0.52, -4.3)]), M.glass], [merge([cyl(0.82, 0, 3.22, 0.34, 0.04), cyl(-0.82, 0, 3.22, 0.34, 0.04)]), M.hot],
    ]));
  },
};
export const paint = () => mat();
