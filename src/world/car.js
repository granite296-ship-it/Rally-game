// «Копейка»: кузов вытянут по сечениям, стыки дверей, грязь, ржавчина и колёсные арки — в шейдере краски.
// Оси: x — вперёд, z — вбок, y — вверх от земли.

import * as THREE from 'three';
import { pocked } from '../render/pocks.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { lerp, hash, clamp } from '../core/math.js';

const XF = 1.215, XR = -1.21, RW = 0.3; // оси колёс, радиус шины

/** Кусочно-линейная кривая по опорным точкам [x, y], сглаженная в узлах. */
const curve = (pts) => (x) => {
  let i = 0; while (i < pts.length - 2 && x > pts[i + 1][0]) i++;
  const [a, b] = [pts[i], pts[i + 1]], t = Math.min(1, Math.max(0, (x - a[0]) / (b[0] - a[0])));
  return lerp(a[1], b[1], t);
};

/** Оболочка по сечениям: half(x) → половина контура [[z, y], …] от днища к оси крыши. */
function loft(xs, half) {
  const pos = [], idx = [], rings = xs.map((x) => { const h = half(x); return [...h, ...h.slice(0, -1).reverse().map(([z, y]) => [-z, y])]; }), n = rings[0].length;
  rings.forEach((r, i) => r.forEach(([z, y]) => pos.push(xs[i], y, z)));
  for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < n - 1; j++) { const a = i * n + j, b = a + n; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return { g, rings };
}
/** Плоская заглушка торца. */
function cap(x, ring, dir) {
  const pos = [], idx = [], cy = ring.reduce((s, p) => s + p[1], 0) / ring.length;
  pos.push(x, cy, 0); for (const [z, y] of ring) pos.push(x, y, z);
  for (let j = 1; j < ring.length; j++) idx.push(...(dir > 0 ? [0, j + 1, j] : [0, j, j + 1]));
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
const strip = (g) => { const q = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(q.attributes)) if (k !== 'position' && k !== 'normal') q.deleteAttribute(k); return q; };
const merge = (a) => mergeGeometries(a.map(strip));
const box = (w, h, d, x, y, z, r = 0) => (r ? new RoundedBoxGeometry(w, h, d, 2, r) : new THREE.BoxGeometry(w, h, d)).translate(x, y, z);
const sides = (f) => [1, -1].flatMap(f);

/** Плоская накладка на боковину остекления: низ [xa, xb], верх [xc, xd]. */
const Y0 = 0.905, Y1 = 1.385, Z0 = 0.712, Z1 = 0.598;
function sidePlate(s, xa, xb, xc, xd, y0 = Y0, y1 = Y1, out = 0.008, th = 0.03) {
  const z = (y) => s * (lerp(Z0, Z1, (y - Y0) / (Y1 - Y0)) + out), g = new THREE.BoxGeometry(1, 1, 1), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const t = p.getY(i) > 0, r = p.getX(i) > 0, o = p.getZ(i) * s > 0; const y = t ? y1 : y0; p.setXYZ(i, t ? (r ? xd : xc) : (r ? xb : xa), y, z(y) - (o ? 0 : s * th)); }
  g.computeVertexNormals(); return g;
}

export function carGeometry() {
  const yb = curve([[-2.02, 0.855], [-1.93, 0.885], [-1.1, 0.925], [0.85, 0.928], [1.35, 0.905], [1.86, 0.85], [2.02, 0.815]]);
  const yl = curve([[-2.02, 0.36], [-1.7, 0.27], [-0.9, 0.215], [0.9, 0.215], [1.6, 0.27], [2.02, 0.35]]);
  const wd = curve([[-2.02, 0.742], [-1.92, 0.772], [-1, 0.803], [0.9, 0.803], [1.88, 0.772], [2.02, 0.742]]);
  const xs = [-2.02, -2.0, -1.93, -1.75, -1.5, -1.25, -1.1, -0.8, -0.4, 0, 0.4, 0.85, 1.05, 1.35, 1.6, 1.86, 1.97, 2.0, 2.02];
  for (let i = xs.length - 1; i > 0; i--) { const d = xs[i] - xs[i - 1], n = Math.ceil(d / 0.14); for (let k = n - 1; k > 0; k--) xs.splice(i, 0, xs[i - 1] + (d * k) / n); } // частые сечения, чтобы кузов мялся
  const end = (x) => { const d = Math.max(0, Math.abs(x) - 1.93) / 0.09; return d * d; }; // скругление у торцов
  const hull = loft(xs, (x) => {
    const w = wd(x), b = yb(x) - end(x) * 0.03, l = yl(x) + end(x) * 0.02;
    return [[0, l], [w * 0.86, l], [w * 0.965, l + 0.04], [w * 0.995, l + 0.13], [w, b - 0.215], [w * 1.004, b - 0.19], [w * 0.985, b - 0.165], [w * 0.972, b - 0.06], [w * 0.955, b - 0.022], [w * 0.92, b - 0.004], [w * 0.86, b + 0.003], [w * 0.45, b + 0.016], [0, b + 0.02]];
  });
  const roofY = curve([[-1.02, 1.372], [-0.9, 1.412], [-0.4, 1.437], [0.05, 1.432], [0.28, 1.405], [0.38, 1.368]]), rw = curve([[-1.02, 0.57], [-0.85, 0.605], [0.2, 0.605], [0.38, 0.575]]);
  const roof = loft([-1.02, -0.98, -0.9, -0.7, -0.4, -0.1, 0.1, 0.28, 0.34, 0.38], (x) => { const w = rw(x), y = roofY(x); return [[w, 1.362], [w * 1.004, Math.max(1.364, y - 0.05)], [w * 0.975, Math.max(1.366, y - 0.024)], [w * 0.9, Math.max(1.368, y - 0.009)], [w * 0.55, y], [0, y + 0.006]]; });
  const pillars = sides((s) => [
    sidePlate(s, 0.745, 0.875, 0.285, 0.345), sidePlate(s, -0.30, -0.235, -0.30, -0.245), sidePlate(s, -1.335, -1.06, -1.0, -0.855),
    sidePlate(s, -1.32, 0.86, -1.30, 0.83, 0.885, 0.934), sidePlate(s, -1.02, 0.36, -1.0, 0.33, 1.335, 1.388),
  ]);
  const paint = merge([hull.g, cap(2.02, hull.rings.at(-1), 1), cap(-2.02, hull.rings[0], -1), roof.g, ...pillars]);

  // остекление — усечённая пирамида под стойками
  const glass = new THREE.BoxGeometry(1, 1, 1), p = glass.attributes.position;
  for (let i = 0; i < p.count; i++) { const t = p.getY(i) > 0, r = p.getX(i) > 0; p.setXYZ(i, t ? (r ? 0.335 : -0.985) : (r ? 0.87 : -1.33), t ? 1.378 : 0.9, Math.sign(p.getZ(i)) * (t ? Z1 : Z0)); }
  glass.computeVertexNormals();

  const chrome = merge([
    ...[1, -1].flatMap((d) => [box(0.085, 0.115, 1.62, d * 2.085, 0.465, 0, 0.03), ...sides((s) => box(0.10, 0.19, 0.05, d * 2.095, 0.475, s * 0.42, 0.018))]),
    ...Array.from({ length: 17 }, (_, i) => box(0.02, 0.15, 0.009, 2.032, 0.69, -0.4 + i * 0.05)), box(0.03, 0.014, 0.88, 2.03, 0.773, 0), box(0.03, 0.014, 0.88, 2.03, 0.607, 0),
    ...sides((s) => [
      new THREE.TorusGeometry(0.1, 0.012, 8, 24).rotateY(Math.PI / 2).translate(2.032, 0.69, s * 0.585),
      box(3.5, 0.016, 0.012, 0, 0.6, s * 0.806), box(0.115, 0.02, 0.022, -0.155, 0.79, s * 0.806, 0.008), box(0.115, 0.02, 0.022, -0.95, 0.79, s * 0.806, 0.008),
      box(2.1, 0.01, 0.012, -0.23, 0.934, s * 0.72),
    ]),
  ]);
  const black = merge([
    box(3.9, 0.05, 1.2, 0, 0.27, 0), ...sides((s) => [box(1.06, 0.5, 0.03, 1.42, 0.52, s * 0.54), box(0.95, 0.5, 0.03, -1.45, 0.52, s * 0.54)]), box(0.03, 0.55, 1.1, 0.88, 0.55, 0), box(0.012, 0.175, 0.9, 2.024, 0.69, 0),
    box(0.05, 0.085, 0.15, 0.66, 1.0, 0.86, 0.015), box(0.09, 0.02, 0.1, 0.66, 0.965, 0.79),
    ...[0.18, -0.34].map((z) => box(0.012, 0.012, 0.46, 0.80, 0.985, z).rotateX(0)), // дворники
  ]);
  const lamp = merge(sides((s) => new THREE.SphereGeometry(0.096, 18, 6, 0, 6.3, 0, 1.1).scale(1, 0.35, 1).rotateZ(-Math.PI / 2).translate(2.018, 0.69, s * 0.585)));
  const red = merge(sides((s) => [box(0.03, 0.115, 0.1, -2.03, 0.645, s * 0.655, 0.01), box(0.03, 0.05, 0.1, -2.03, 0.575, s * 0.655, 0.01)]));
  const amber = merge(sides((s) => [box(0.03, 0.055, 0.1, -2.03, 0.733, s * 0.655, 0.01), box(0.03, 0.045, 0.13, 2.028, 0.555, s * 0.6, 0.01), box(0.03, 0.02, 0.014, 1.62, 0.72, s * 0.797)]));
  const plate = merge([box(0.012, 0.112, 0.52, 2.135, 0.455, 0), box(0.012, 0.112, 0.52, -2.035, 0.66, 0)]);
  const body = { paint, glass, chrome, black, lamp, red, amber, plate };
  paint.setAttribute('rest', paint.attributes.position.clone()); // стыки и ржавчина держатся за исходную форму
  return { body, cabin: cabin(), wheel: wheel() };
}

/** Покрасить набор деталей вершинным цветом и слить в один меш. */
const tinted = (parts) => {
  const g = mergeGeometries(parts.map(([q, hex]) => { const e = strip(q), n = e.attributes.position.count, c = new THREE.Color(hex), a = new Float32Array(n * 3); for (let i = 0; i < n; i++) c.toArray(a, i * 3); e.setAttribute('color', new THREE.BufferAttribute(a, 3)); return e; }));
  return g;
};
const lathe = (pts, n) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), n);

/** Салон, мотор и запаска: видны, когда вылетят стёкла, двери и капот. */
function cabin() {
  const seat = 0x4b3324, dark = 0x1c1b1a, iron = 0x4a4a48, tube = (r, t, x, y, z, rx = 0, ry = 0) => new THREE.TorusGeometry(r, t, 6, 20).rotateX(rx).rotateY(ry).translate(x, y, z);
  return tinted([
    [box(1.9, 0.03, 1.36, -0.2, 0.335, 0), 0x2b2724],
    ...sides((s) => [[box(0.48, 0.16, 0.50, 0.0, 0.60, s * 0.34, 0.05), seat], [box(0.13, 0.58, 0.48, -0.27, 0.90, s * 0.34, 0.05), seat], [box(0.42, 0.2, 0.44, 0, 0.44, s * 0.34), iron]]),
    [box(0.48, 0.18, 1.22, -0.80, 0.58, 0, 0.05), seat], [box(0.13, 0.52, 1.20, -1.06, 0.84, 0, 0.05), seat],
    [box(0.24, 0.20, 1.34, 0.76, 0.84, 0, 0.04), dark], [box(0.05, 0.13, 0.42, 0.635, 0.87, 0.34), 0x0c0c0d],
    [tube(0.185, 0.013, 0.50, 0.93, 0.34, 0, Math.PI / 2 - 0.35), dark], [box(0.3, 0.02, 0.02, 0.60, 0.88, 0.34), dark],
    [new THREE.CylinderGeometry(0.01, 0.012, 0.34, 6).rotateZ(0.25).translate(0.34, 0.5, 0), dark],
    // мотор
    [box(0.62, 0.30, 0.34, 1.34, 0.55, 0), iron], [box(0.58, 0.10, 0.24, 1.34, 0.74, 0, 0.02), 0x8d8a80], [new THREE.CylinderGeometry(0.15, 0.15, 0.075, 18).translate(1.28, 0.82, -0.06), 0x26282a],
    [box(0.24, 0.19, 0.17, 1.10, 0.68, -0.40), 0x17181a], [box(0.05, 0.42, 0.62, 1.86, 0.58, 0), 0x202224], [tube(0.17, 0.008, 1.79, 0.60, 0, 0, Math.PI / 2), 0x9a9c9b], [box(0.5, 0.02, 0.025, 1.6, 0.76, 0.16), 0x101010],
    [new THREE.CylinderGeometry(0.06, 0.06, 0.2, 10).translate(1.06, 0.72, 0.42), 0xc9c7bd],
    // багажник
    [box(0.70, 0.03, 1.02, -1.64, 0.48, 0), 0x2a2622], [tube(0.22, 0.075, -1.66, 0.56, 0.18, Math.PI / 2), 0x121213], [box(0.34, 0.20, 0.22, -1.62, 0.60, -0.30), 0x8a2a1c],
  ]);
}

/** Колесо вокруг начала координат, ось — z, лицом к +z. */
function wheel() {
  return tinted([
    [lathe([[0.16, -0.07], [0.19, -0.082], [0.265, -0.085], [0.292, -0.07], [0.3, -0.045], [0.3, 0.045], [0.292, 0.07], [0.265, 0.085], [0.19, 0.082], [0.16, 0.07]], 28).rotateX(Math.PI / 2), 0x141416],
    [lathe([[0, 0.045], [0.085, 0.045], [0.1, 0.02], [0.135, 0.02], [0.15, 0.05], [0.175, 0.055], [0.19, 0.085], [0.196, 0.08]], 24).rotateX(Math.PI / 2), 0x8f9294],
    [lathe([[0, -0.03], [0.12, -0.03], [0.17, -0.06], [0.19, -0.082]], 20).rotateX(Math.PI / 2), 0x3a3532],
    [new THREE.SphereGeometry(0.075, 14, 7, 0, 6.3, 0, 1.2).scale(1, 0.55, 1).rotateX(Math.PI / 2).translate(0, 0, 0.062), 0xb4b7b8],
  ]);
}

/** Съёмные панели: середина и размеры в координатах модели. Номер совпадает с part() в шейдере. */
export const PANELS = [null,
  { c: [0.26, 0.6, 0.76], s: [1.06, 0.62, 0.07], out: [0, 0.3, 1] }, { c: [0.26, 0.6, -0.76], s: [1.06, 0.62, 0.07], out: [0, 0.3, -1] },
  { c: [-0.65, 0.6, 0.76], s: [0.76, 0.62, 0.07], out: [0, 0.3, 1] }, { c: [-0.65, 0.6, -0.76], s: [0.76, 0.62, 0.07], out: [0, 0.3, -1] },
  { c: [1.43, 0.92, 0], s: [1.02, 0.05, 1.30], out: [-0.3, 1, 0] }, { c: [-1.65, 0.91, 0], s: [0.6, 0.05, 1.2], out: [0.3, 1, 0] }];
export const WHEELS = [[XF, RW, 0.69], [XF, RW, -0.69], [XR, RW, 0.69], [XR, RW, -0.69]];

/** Вмятина: вершины в радиусе r уходят вдоль dir, грани получают ломаные нормали. */
export function dent(g, c, dir, r, depth) {
  const p = g.attributes.position, n = g.attributes.normal, hit = new Uint8Array(p.count); let any = false;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), d = Math.hypot(x - c[0], y - c[1], z - c[2]) / r; if (d >= 1) continue;
    const q = (k) => hash(Math.round(x * 90) + k, Math.round(y * 90), Math.round(z * 90)) - 0.5; // одинаково для слипшихся вершин
    const k = (1 - d * d) ** 2 * depth, j = k * 0.55;
    p.setXYZ(i, x + dir[0] * k + q(1) * j, Math.max(0.2, y + dir[1] * k + q(2) * j), z + dir[2] * k + q(3) * j); hit[i] = 1; any = true;
  }
  if (any) refacet(p, n, hit);
}

/** Перекосить весь кузов складками: k — сила, seed — рисунок. */
export function warp(g, k, seed) {
  const p = g.attributes.position, n = g.attributes.normal, hit = new Uint8Array(p.count).fill(1), S = Math.sin;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), w = k * clamp((y - 0.25) * 1.6, 0.15, 1); p.setXYZ(i, x + w * 0.5 * S(y * 5.1 + z * 3.3 + seed), Math.max(0.2, y + w * 0.8 * S(x * 3.7 + z * 2.9 + seed * 1.7) + w * 0.35 * S(x * 11 + seed)), z + w * 0.7 * S(x * 4.3 + y * 6.1 + seed * 2.3)); }
  refacet(p, n, hit);
}

/** Смять крышу: всё выше пояса оседает. */
export function crush(g, k) {
  const p = g.attributes.position, n = g.attributes.normal, hit = new Uint8Array(p.count);
  for (let i = 0; i < p.count; i++) { const y = p.getY(i); if (y < 0.95) continue; const x = p.getX(i), z = p.getZ(i), q = hash(Math.round(x * 30), Math.round(z * 30)) - 0.5; p.setY(i, 0.93 + (y - 0.93) * (1 - k) + q * 0.12 * k); hit[i] = 1; }
  refacet(p, n, hit);
}
function refacet(p, n, hit) {
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    if (!hit[i] && !hit[i + 1] && !hit[i + 2]) continue;
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1).sub(a); c.fromBufferAttribute(p, i + 2).sub(a); b.cross(c).normalize();
    for (let k = 0; k < 3; k++) n.setXYZ(i + k, lerp(n.getX(i + k), b.x, 0.75), lerp(n.getY(i + k), b.y, 0.75), lerp(n.getZ(i + k), b.z, 0.75));
  }
  p.needsUpdate = n.needsUpdate = true;
}
/** Автоэмаль: стыки панелей, пыль снизу, ржавчина у арок, гарь. state: { gone: {value}, burn: {value} }, only — рисовать одну панель. */
export function carPaint(color, tex, seed, state, only = 0) {
  const m = new THREE.MeshPhysicalMaterial({ color, roughness: 0.42, clearcoat: 0.75, clearcoatRoughness: 0.16, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uAlbedo = { value: tex.albedo }; sh.uniforms.uSeed = { value: seed }; sh.uniforms.uGone = state.gone; sh.uniforms.uBurn = state.burn; sh.uniforms.uOnly = { value: only };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 rest; varying vec3 vO;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvO=rest;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 vO; uniform highp sampler2DArray uAlbedo; uniform float uSeed, uBurn; uniform int uGone, uOnly; float gDirt;
        int part(vec3 p){ float az=abs(p.z); if(az>.6&&p.y>.285&&p.y<.92){ if(p.x>-.27&&p.x<.79) return p.z>0.?1:2; if(p.x>-1.03&&p.x<-.27) return p.z>0.?3:4; }
          if(p.y>.77&&p.y<1.&&az<.655&&p.x>.915&&p.x<1.94) return 5; if(p.y>.77&&p.y<1.&&az<.60&&p.x<-1.345&&p.x>-1.95) return 6; return 0; }
        float ln(float d, float w){ float f=fwidth(d)+1e-5; return (1.-smoothstep(w, w+f, abs(d)))*min(1., 2.*w/f); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float az=abs(vO.z), arch=min(length(vO.xy-vec2(${XF},.31)), length(vO.xy-vec2(${XR},.31)));
        int pt=part(vO); if(uOnly>0){ if(pt!=uOnly) discard; } else if(pt>0 && ((uGone>>pt)&1)==1) discard;
        if(vO.y>.90 && vO.y<1. && az<.60 && vO.x>-1.3 && vO.x<.84) discard; // под стёклами кузов открыт
        if(az>.5 && vO.y<.72 && arch<.352) discard;
        vec2 q=(az>.55?vO.xy:vO.xz)+uSeed; float n1=texture(uAlbedo,vec3(q*.9,0.)).g, n2=texture(uAlbedo,vec3(q*3.1,1.)).g;
        float side=step(.6,az)*step(.26,vO.y)*step(vO.y,.9), top=step(.78,vO.y)*step(az,.72), g=0.;
        g=max(g, side*(ln(vO.x-.79,.0035)+ln(vO.x+.27,.0035)+ln(vO.x+1.03,.0035)*step(.6,vO.y)));
        g=max(g, side*ln(vO.y-.285,.004)*step(-.8,vO.x)*step(vO.x,.79));
        g=max(g, top*step(.9,vO.x)*ln(az-.655,.004)); g=max(g, top*step(vO.x,-1.2)*ln(az-.60,.004));
        g=max(g, top*(ln(vO.x-.915,.004)+ln(vO.x-1.94,.004)+ln(vO.x+1.345,.004)+ln(vO.x+1.95,.004))*step(az,.655));
        gDirt=clamp(smoothstep(.78,.24,vO.y)*(.35+1.5*(n1-.38))+smoothstep(.43,.36,arch)*step(.6,az)*.5+.10*n2,0.,.92);
        float rust=smoothstep(.60,.68,n2+.20*smoothstep(.42,.24,vO.y)+.16*smoothstep(.42,.36,arch)*step(.6,az)-.05);
        diffuseColor.rgb*=mix(.86,1.06,n1*1.4);
        diffuseColor.rgb=mix(diffuseColor.rgb, vec3(.155,.055,.022)*mix(.5,1.5,n2), rust);
        diffuseColor.rgb=mix(diffuseColor.rgb, vec3(.20,.165,.125), gDirt*.78);
        diffuseColor.rgb*=1.-.92*clamp(g,0.,1.); gDirt=max(gDirt,rust);
        if(uBurn>0.){ float e=smoothstep(.0,.35,uBurn*1.35-n1*.55); vec3 ash=mix(vec3(.030,.027,.025),mix(vec3(.17,.085,.045),vec3(.25,.235,.22),smoothstep(.50,.66,n2)),smoothstep(.36,.62,n1)*smoothstep(.5,1.,uBurn)); diffuseColor.rgb=mix(diffuseColor.rgb,ash,e); gDirt=max(gDirt,e); }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,.95,gDirt);')
      .replace('#include <clearcoat_pars_fragment>', '#include <clearcoat_pars_fragment>')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat*=1.-gDirt*.9; material.clearcoatRoughness=mix(material.clearcoatRoughness,.6,gDirt*.5);');
  };
  return pocked(m, 1);
}
