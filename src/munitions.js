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
/** Плоская деталь по боковому силуэту [[z, y], ...], x — где стоит. */
const side3 = (pts, w, x) => new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y))), { depth: w, bevelEnabled: false }).translate(0, 0, -w / 2).rotateY(-Math.PI / 2).translate(x, 0, 0);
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
  /** Граната 40 мм, капсула «Шмеля», ракеты ПТРК. */
  vog() { mat(); return group([[lathe([[-0.075, 0], [-0.070, 0.010], [-0.050, 0.0195], [0.035, 0.0200], [0.040, 0.016], [0.040, 0]], 14), M.yellow], [merge([ring(-0.045, 0.0195, 0.008), ring(0.02, 0.02, 0.006)]), M.dark]]); },
  shmel() { mat(); return group([[lathe([[-0.34, 0], [-0.335, 0.020], [-0.29, 0.042], [-0.27, 0.046], [0.30, 0.046], [0.33, 0.030], [0.33, 0]], 16), M.camo], [merge([ring(-0.24, 0.046, 0.03)]), M.red], [merge(cross(6, 0, 0.20, 0.04, 0.09, 0.10, 0.07, 0.05, 0.004)), M.dark], [merge([cyl(0, 0, 0.332, 0.026, 0.004)]), M.hot]]); },
  metis() { mat(); return group([[lathe([[-0.45, 0], [-0.44, 0.014], [-0.34, 0.020], [-0.33, 0.046], [-0.05, 0.065], [0.34, 0.065], [0.38, 0.045], [0.38, 0]], 16), M.camo], [merge(cross(3, 0.5, 0.18, 0.06, 0.12, 0.15, 0.10, 0.06, 0.005)), M.pale], [merge([ring(-0.02, 0.065, 0.02)]), M.yellow], [merge([cyl(0, 0, 0.383, 0.035, 0.004)]), M.hot]]); },
  jav() { mat(); return group([[lathe([[-0.52, 0], [-0.50, 0.030], [-0.46, 0.050], [-0.43, 0.0635], [0.50, 0.0635], [0.54, 0.045], [0.54, 0]], 16), M.camo], [merge([...cross(8, 0, -0.08, 0.06, 0.10, 0.12, 0.05, 0.05, 0.004), ...cross(4, X, 0.40, 0.06, 0.12, 0.12, 0.08, 0.05, 0.004)]), M.dark], [merge([new THREE.SphereGeometry(0.048, 12, 8).translate(0, 0, -0.475)]), M.glass], [merge([cyl(0, 0, 0.543, 0.034, 0.004)]), M.hot]]); },
  /** Крылатая ракета: шесть метров, два прямых крыла, воздухозаборник снизу. */
  kalibr() {
    mat(); return done(group([
      [lathe([[-3.1, 0], [-3.06, 0.07], [-2.9, 0.17], [-2.6, 0.25], [-2.3, 0.265], [2.5, 0.265], [2.95, 0.19], [3.05, 0.16], [3.05, 0]]), M.pale], [merge([fin(-0.35, 0.2, 1.35, 0.42, 0.30, 0.16, 0.05), fin(-0.35, 0.2, 1.35, 0.42, 0.30, 0.16, 0.05).rotateZ(Math.PI), ...cross(4, X, 2.35, 0.22, 0.42, 0.40, 0.26, 0.16, 0.03)]), M.kit], [merge([box(0, -0.30, 0.9, 0.24, 0.16, 0.9)]), M.sky], [merge([ring(-2.2, 0.265, 0.04), ring(1.5, 0.265, 0.04)]), M.red], [merge([cyl(0, 0, 3.055, 0.13, 0.01)]), M.hot],
    ]));
  },
  /** Дрон-камикадзе: треугольное крыло, шайбы на концах, винт сзади. */
  geran() {
    mat(); const wing = new THREE.ExtrudeGeometry(new THREE.Shape([[0, -1.55], [0.16, -1.35], [1.25, 0.75], [1.25, 1.05], [0.25, 1.05], [-0.25, 1.05], [-1.25, 1.05], [-1.25, 0.75], [-0.16, -1.35]].map(([x, y]) => new THREE.Vector2(x, y))), { depth: 0.09, bevelEnabled: false }).rotateX(Math.PI / 2).translate(0, 0.045, 0);
    return done(group([
      [merge([wing, lathe([[-1.75, 0], [-1.72, 0.06], [-1.5, 0.15], [-1.0, 0.19], [0.9, 0.17], [1.2, 0.10], [1.2, 0]]), ...[1, -1].map((q) => side3([[0.35, 0.02], [0.95, 0.34], [1.15, 0.34], [1.15, -0.28], [0.95, -0.28]], 0.03, q * 1.25))]), M.pale], [merge([cyl(0, 0, 1.24, 0.06, 0.10), box(0, 0, 1.28, 0.62, 0.045, 0.02)]), M.dark],
    ]));
  },
  /** Квадрокоптер с гранатой под брюхом. */
  fpv() { mat(); return group([[merge([box(0, 0, 0, 0.06, 0.03, 0.18), box(0, 0, 0, 0.30, 0.008, 0.02).rotateY(0.8), box(0, 0, 0, 0.30, 0.008, 0.02).rotateY(-0.8)]), M.dark], [merge([cyl(0, -0.05, -0.02, 0.042, 0.26)]), M.camo]]); },
  /** Артиллерия: снаряд, реактивный снаряд, зажигательный элемент и раскалённый блок с хвостом плазмы. */
  shell() { mat(); return merge([lathe([[-0.42, 0], [-0.38, 0.035], [-0.20, 0.080], [0.0, 0.095], [0.30, 0.095], [0.36, 0.08], [0.36, 0]], 12)]); },
  grad() { mat(); return merge([lathe([[-1.35, 0], [-1.28, 0.05], [-0.95, 0.085], [1.3, 0.085], [1.35, 0.06], [1.35, 0]], 10), ...cross(4, 0, 1.05, 0.08, 0.16, 0.28, 0.22, 0.10, 0.012)]); },
  star() { return new THREE.IcosahedronGeometry(0.10, 0); },
  rod() { return new THREE.CylinderGeometry(0.34, 0.03, 46, 8, 1, true).rotateX(Math.PI / 2).translate(0, 0, 23); },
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
/** Ракета по размерам: len и r корпуса, nose — длина обтекателя, w и f — крылья и хвост [z, размах, корень, конец, стреловидность], в n плоскостях. Раскраска — имена материалов. */
const craft = ({ len, r, nose = len * 0.2, skin = 'pale', w = null, f = null, tip = null, belt = null, under = null, blunt = 0, hot = false, slim = 0.8 }) => () => {
  mat(); const a = -len / 2, b = len / 2, prof = [[a, blunt ? 0 : 0]]; for (let i = 1; i <= 6; i++) { const t = i / 6; prof.push([a + nose * t ** 1.25, Math.max(blunt * r, r * Math.sqrt(1 - (1 - t) ** 2))]); }
  const g = [[lathe([...prof, [b - r, r], [b, r * slim], [b, 0]]), M[skin]]], dark = []; const wings = (q) => cross(q.n || 4, q.turn ?? X, q.z, r * 0.9, q.span, q.root, q.tip, q.sweep, q.th || 0.03);
  if (w) g.push([merge(wings(w)), M[w.skin || skin]]); if (f) dark.push(...wings(f)); if (under) dark.push(box(0, -r - 0.06, under[0], under[1], 0.16, under[2])); if (tip) g.push([lathe([[a - 0.004, 0], [a + 0.02, r * 0.35], [a + tip, r * 0.8], [a + tip, r * 0.6]]), M.dark]); if (dark.length) g.push([merge(dark), M.dark]);
  if (belt) g.push([merge(belt.map((z) => ring(z, r, 0.05))), M.red]); if (hot) g.push([merge([cyl(0, 0, b + 0.01, r * 0.6, 0.02)]), M.hot]); return done(group(g));
};
Object.assign(MODELS, {
  dumb: craft({ len: 2.5, r: 0.2, nose: 0.55, skin: 'body', belt: [-0.6], f: { z: 0.72, span: 0.16, root: 0.4, tip: 0.34, sweep: 0.08, n: 4 }, slim: 0.45 }),
  sdb: craft({ len: 1.8, r: 0.095, nose: 0.35, skin: 'pale', w: { z: -0.2, span: 0.85, root: 0.16, tip: 0.1, sweep: 0.3, n: 2, turn: 0 }, f: { z: 0.72, span: 0.14, root: 0.12, tip: 0.1, sweep: 0.05 } }),
  jdam: craft({ len: 3, r: 0.2, nose: 0.9, skin: 'body', belt: [-0.55], w: { z: -0.55, span: 0.09, root: 0.95, tip: 0.8, sweep: 0.08, skin: 'pale' }, f: { z: 1.1, span: 0.22, root: 0.3, tip: 0.22, sweep: 0.08 }, slim: 0.55 }),
  moab: craft({ len: 9, r: 0.52, nose: 1.9, skin: 'body', belt: [-2.2], w: { z: -0.8, span: 1.2, root: 1.9, tip: 1.4, sweep: 0.5, n: 2, turn: 0 }, f: { z: 3.9, span: 0.65, root: 0.5, tip: 0.45, sweep: 0.06, turn: 0 }, slim: 0.6 }),
  mop: craft({ len: 6.2, r: 0.4, nose: 1.9, skin: 'steel', belt: [-1.1], w: { z: 0.2, span: 0.42, root: 0.8, tip: 0.6, sweep: 0.2 }, f: { z: 2.6, span: 0.5, root: 0.35, tip: 0.35, sweep: 0 }, slim: 0.7 }),
  zircon: craft({ len: 8, r: 0.32, nose: 3, skin: 'dark', w: { z: 1, span: 0.3, root: 1.4, tip: 0.5, sweep: 0.7 }, f: { z: 3, span: 0.5, root: 0.8, tip: 0.35, sweep: 0.35 }, under: [0.2, 0.5, 2.6], hot: true }),
  kinzhal: craft({ len: 7.4, r: 0.46, nose: 3.6, skin: 'pale', belt: [0.6], f: { z: 2.9, span: 0.5, root: 0.8, tip: 0.4, sweep: 0.35 }, hot: true }),
  tochka: craft({ len: 6.4, r: 0.32, nose: 2.2, skin: 'camo', w: { z: 0.9, span: 0.55, root: 0.9, tip: 0.5, sweep: 0.3 }, f: { z: 2.7, span: 0.35, root: 0.4, tip: 0.3, sweep: 0.05 }, hot: true }),
  atacms: craft({ len: 4, r: 0.3, nose: 1.4, skin: 'body', f: { z: 1.4, span: 0.4, root: 0.45, tip: 0.25, sweep: 0.15 }, hot: true }),
  x59: craft({ len: 5.7, r: 0.19, nose: 0.5, skin: 'pale', tip: 0.1, w: { z: 0.5, span: 1.0, root: 0.9, tip: 0.35, sweep: 0.75, turn: 0, n: 2 }, f: { z: -2.2, span: 0.32, root: 0.4, tip: 0.2, sweep: 0.15 }, under: [0.9, 0.24, 1.5] }),
  x69: craft({ len: 4.2, r: 0.24, nose: 0.8, skin: 'sky', w: { z: -0.5, span: 1.1, root: 0.45, tip: 0.3, sweep: 0.5, turn: 0, n: 2 }, f: { z: 1.6, span: 0.4, root: 0.4, tip: 0.25, sweep: 0.18 } }),
  x101: craft({ len: 7.4, r: 0.36, nose: 1.3, skin: 'sky', w: { z: -0.4, span: 1.9, root: 0.6, tip: 0.35, sweep: 0.5, turn: 0, n: 2 }, f: { z: 3, span: 0.55, root: 0.5, tip: 0.3, sweep: 0.2, n: 3, turn: Math.PI / 2 }, under: [2.3, 0.3, 1.2] }),
  tomahawk: craft({ len: 5.6, r: 0.26, nose: 0.6, skin: 'pale', belt: [-1.6], w: { z: -0.1, span: 1.2, root: 0.42, tip: 0.32, sweep: 0.05, turn: 0, n: 2, skin: 'body' }, f: { z: 2.2, span: 0.42, root: 0.4, tip: 0.3, sweep: 0.1 }, under: [1.4, 0.3, 0.6] }),
  storm: craft({ len: 5.1, r: 0.3, nose: 0.9, skin: 'camo', w: { z: -0.9, span: 1.3, root: 0.6, tip: 0.35, sweep: 0.6, turn: 0, n: 2 }, f: { z: 2, span: 0.5, root: 0.5, tip: 0.4, sweep: 0.15 } }),
  x22: craft({ len: 11.4, r: 0.46, nose: 2.6, skin: 'pale', belt: [-3.2], w: { z: -0.8, span: 1.1, root: 3.4, tip: 0.6, sweep: 2.6, turn: 0, n: 2 }, f: { z: 4.3, span: 0.9, root: 1.1, tip: 0.6, sweep: 0.5, turn: 0 }, hot: true }),
  oniks: craft({ len: 8, r: 0.36, nose: 0.5, blunt: 0.55, skin: 'pale', tip: 0.3, w: { z: 0.4, span: 0.5, root: 1.3, tip: 0.5, sweep: 0.8 }, f: { z: 3, span: 0.4, root: 0.7, tip: 0.35, sweep: 0.3 }, hot: true }),
  flamingo: craft({ len: 11, r: 0.5, nose: 1.6, skin: 'sky', w: { z: -0.4, span: 2.6, root: 0.9, tip: 0.6, sweep: 0.3, turn: 0, n: 2 }, f: { z: 4.6, span: 0.8, root: 0.7, tip: 0.5, sweep: 0.25, turn: Math.PI / 2, n: 3 }, under: [-9, 0.01, 0.01], hot: true }),
  lancet: craft({ len: 1.7, r: 0.05, nose: 0.12, skin: 'pale', w: { z: -0.45, span: 0.42, root: 0.13, tip: 0.11, sweep: 0.18, th: 0.012 }, f: { z: 0.35, span: 0.36, root: 0.13, tip: 0.11, sweep: 0.16, th: 0.012 } }),
  hellfire: craft({ len: 1.63, r: 0.09, nose: 0.16, skin: 'body', tip: 0.04, belt: [-0.3], w: { z: -0.25, span: 0.08, root: 0.14, tip: 0.05, sweep: 0.08, th: 0.01 }, f: { z: 0.45, span: 0.13, root: 0.3, tip: 0.2, sweep: 0.1, th: 0.01 }, hot: true }),
  paveway: craft({ len: 3.3, r: 0.18, nose: 0.55, skin: 'body', belt: [-0.7], tip: 0.3, w: { z: -1.15, span: 0.16, root: 0.3, tip: 0.1, sweep: 0.2, skin: 'pale' }, f: { z: 1.0, span: 0.55, root: 0.55, tip: 0.4, sweep: 0.25 }, slim: 0.9 }),
  hammer: craft({ len: 3.1, r: 0.16, nose: 0.7, skin: 'pale', tip: 0.12, w: { z: -1.1, span: 0.2, root: 0.25, tip: 0.12, sweep: 0.15 }, f: { z: 0.5, span: 0.42, root: 0.7, tip: 0.35, sweep: 0.3 }, hot: true }),
  tallboy: craft({ len: 6.4, r: 0.48, nose: 3.0, skin: 'body', belt: [-0.9], f: { z: 2.2, span: 0.42, root: 0.7, tip: 0.55, sweep: 0.12 }, slim: 0.3 }),
  daisy() { mat(); return done(group([[lathe([[-1.85, 0.4], [-1.75, 0.62], [-1.5, 0.68], [1.5, 0.68], [1.75, 0.6], [1.85, 0]], 20), M.body], [merge([cyl(0, 0, -2.4, 0.045, 1.2), cyl(0, 0, -1.86, 0.4, 0.04), ring(-1.1, 0.68, 0.05), ring(1.05, 0.68, 0.05)]), M.dark]])); },
  father: craft({ len: 7.2, r: 0.72, nose: 1.2, blunt: 0.35, skin: 'camo', belt: [-1.8, 1.4], f: { z: 2.5, span: 0.5, root: 1.0, tip: 0.8, sweep: 0.1 }, slim: 0.75 }),
  x25: craft({ len: 4.2, r: 0.14, nose: 0.55, skin: 'pale', tip: 0.1, belt: [-0.9], w: { z: 0.5, span: 0.32, root: 1.1, tip: 0.3, sweep: 0.8 }, f: { z: -1.5, span: 0.22, root: 0.3, tip: 0.12, sweep: 0.15 }, hot: true }),
  x31() { const g = craft({ len: 4.7, r: 0.18, nose: 1.1, skin: 'pale', tip: 0.15, belt: [-0.8], w: { z: 0.5, span: 0.42, root: 0.7, tip: 0.3, sweep: 0.4 }, f: { z: 1.85, span: 0.35, root: 0.4, tip: 0.25, sweep: 0.15 }, hot: true })(); const pod = merge([0, 1, 2, 3].map((i) => lathe([[-0.3, 0.05], [0.0, 0.085], [2.2, 0.085], [2.3, 0.05]], 10).translate(0, 0.245, 0).rotateZ(X + i * Math.PI / 2))); g.add(new THREE.Mesh(pod, M.steel)); return done(g); },
  x35: craft({ len: 3.9, r: 0.21, nose: 0.55, skin: 'pale', belt: [-1.0], w: { z: -0.1, span: 0.45, root: 0.55, tip: 0.3, sweep: 0.25 }, f: { z: 1.5, span: 0.3, root: 0.35, tip: 0.2, sweep: 0.12 }, under: [0.5, 0.2, 0.9], hot: true }),
  maverick: craft({ len: 2.5, r: 0.155, nose: 0.14, blunt: 0.6, skin: 'body', tip: 0.06, belt: [-0.7], w: { z: -0.1, span: 0.21, root: 1.1, tip: 0.35, sweep: 0.72 }, f: { z: 1.0, span: 0.2, root: 0.22, tip: 0.18, sweep: 0.03 }, hot: true }),
  harm: craft({ len: 4.15, r: 0.127, nose: 0.9, skin: 'pale', tip: 0.35, belt: [-0.9], w: { z: -0.25, span: 0.38, root: 0.5, tip: 0.1, sweep: 0.35 }, f: { z: 1.7, span: 0.22, root: 0.32, tip: 0.24, sweep: 0.06 }, hot: true }),
  taurus() { mat(); const body = side3([[-2.5, -0.05], [-2.1, 0.22], [-1.6, 0.32], [2.2, 0.32], [2.5, 0.2], [2.5, -0.2], [2.2, -0.3], [-1.9, -0.3]], 0.62, 0); return done(group([[body, M.sky], [merge([...cross(2, 0, -0.5, 0.28, 0.85, 0.55, 0.35, 0.3, 0.04), ...cross(4, X, 1.9, 0.3, 0.42, 0.45, 0.3, 0.18, 0.03)]), M.pale], [merge([box(0, -0.36, 1.1, 0.34, 0.16, 1.0), box(0, 0.1, -2.36, 0.24, 0.12, 0.2)]), M.dark]])); },
  /** Дальний дрон: фюзеляж, прямое крыло, две балки с хвостом и винт сзади. */
  lyutyi() { mat(); return done(group([[lathe([[-2.0, 0], [-1.85, 0.16], [-1.3, 0.27], [0.5, 0.27], [1.0, 0.2], [1.05, 0]], 14), M.pale], [merge([box(0, 0.16, -0.1, 6.6, 0.06, 0.62), box(0, 0.5, 2.5, 1.9, 0.04, 0.42), box(0.9, 0.34, 2.5, 0.04, 0.4, 0.42), box(-0.9, 0.34, 2.5, 0.04, 0.4, 0.42)]), M.pale], [merge([cyl(0.9, 0.14, 1.2, 0.045, 2.8), cyl(-0.9, 0.14, 1.2, 0.045, 2.8), cyl(0, 0.05, 1.16, 0.55, 0.02), cyl(0, 0, 1.0, 0.12, 0.3)]), M.dark]])); },
  s25() { mat(); return done(group([[lathe([[-1.9, 0], [-1.8, 0.06], [-1.45, 0.15], [-1.0, 0.17], [-0.5, 0.17], [-0.38, 0.133], [1.7, 0.133], [1.7, 0]]), M.body], [merge([ring(-0.9, 0.17, 0.05), ring(-0.62, 0.17, 0.02)]), M.red], [merge(cross(4, X, 1.3, 0.13, 0.22, 0.36, 0.26, 0.1, 0.012)), M.dark], [merge([cyl(0, 0, 1.71, 0.09, 0.02)]), M.hot]])); },
  s13() { mat(); return merge([lathe([[-1.3, 0], [-1.15, 0.05], [-0.7, 0.1], [1.2, 0.1], [1.2, 0]], 10), ...cross(4, 0, 0.9, 0.08, 0.18, 0.32, 0.26, 0.12, 0.01)]); },
});
export const paint = () => mat();
