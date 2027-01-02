// Оболочка спящего дома: только то, что видно с улицы. Одна на все дома одного чертежа, поэтому десятки высоток
// стоят в кадре как обычные модели, без тысяч панелей, мебели и физики внутри.

import * as THREE from 'three';
import { elementMesh } from '../destruction/geometry.js';
import { REACH, CAST, toBufferGeometry } from './batch.js';
import { makeBuildingMaterial } from './BuildingView.js';
import { softSun } from './sun.js';
import { SHATTER } from './glass.js';
import { Herd, share } from './herd.js';
import { LAMP, SHARE } from './mood.js';
import { LIT } from './light.js';

const SHADE = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, shadowSide: THREE.FrontSide });
const FAR = 65, LOW = 190, DARK = 95, FINE = 0.05, BIG = 0.3; // с какого расстояния хватает упрощённой оболочки, с какого — самой простой, докуда нужна тень; мельче скольких м² граней в них нет

/** Вырезать оболочку из целого дома. Порциями, вернёт { near, far, low }. */
export function* carve(b) {
  const { len, depth: D, roof, TE } = b.size, top = roof - 0.6, parts = []; let n = 0, near = 0, far = 0, low = 0;
  for (const el of b.elements) {
    if (++n % 20 === 0) yield;
    if (b.outer) { if (!el.outer) continue; } else if (el.lo[0] > 0.02 && el.hi[0] < len - 0.02 && el.lo[2] > -D + 0.02 && el.hi[2] < D - 0.02 && el.hi[1] < top && !el.decor.some((d) => d.boxes.some((q) => Math.abs(q[2]) > D))) continue;
    const d = elementMesh(el), P = d.position, N = d.normal, keep = [], size = []; let big = 0;
    for (let i = 0; i < d.count; i += 3) {
      const a = i * 3, x = (P[a] + P[a + 3] + P[a + 6]) / 3, y = (P[a + 1] + P[a + 4] + P[a + 7]) / 3, z = (P[a + 2] + P[a + 5] + P[a + 8]) / 3, nx = N[i * 4], ny = N[i * 4 + 1], nz = N[i * 4 + 2], az = Math.abs(z);
      if (y < 0.01) continue;
      if (b.outer) { const out = nx * el.n[0] + ny * el.n[1] + nz * el.n[2]; if (el.outer === 'pitch' ? out < -60 : el.outer === 'roof' ? ny < 60 && y < roof : out < -60 && y < top) continue; } else {
      const wall = az > D + TE * 0.15, end = x < -TE * 0.15 || x > len + TE * 0.15, lid = y > top; if (!wall && !end && !lid) continue;
      if (wall && az < D + TE * 1.02 && nz * Math.sign(z) < -60 && !lid) continue; if (end && !wall && nx * Math.sign(x) < -60) continue; // изнанка стены
      if (lid && ny < -60) continue; }
      const ux = P[a + 3] - P[a], uy = P[a + 4] - P[a + 1], uz = P[a + 5] - P[a + 2], vx = P[a + 6] - P[a], vy = P[a + 7] - P[a + 1], vz = P[a + 8] - P[a + 2], A = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2, L = A > FINE; if (L) big++; if (A > BIG) low++; size.push(A);
      keep.push(L ? i : -i - 1);
    }
    if (keep.length) { parts.push([d, keep, size]); near += keep.length; far += big; }
  }
  const make = (tris, min) => {
    const o = { count: tris * 3, position: new Float32Array(tris * 9), normal: new Int8Array(tris * 12), uv: new Float32Array(tris * 6), aSurf: new Uint8Array(tris * 12), aEdge: new Uint16Array(tris * 6) }; let k = 0;
    for (const [d, keep, size] of parts) for (let j = 0; j < keep.length; j++) { let q = keep[j]; if (size[j] <= min) continue; if (q < 0) q = -q - 1; for (const [f, s] of [['position', 3], ['normal', 4], ['uv', 2], ['aSurf', 4], ['aEdge', 2]]) o[f].set(d[f].subarray(q * s, (q + 3) * s), k * s); k += 3; }
    const g = toBufferGeometry(o); g.computeBoundingSphere(); return g;
  };
  yield; const A = make(near, -1); yield; const B = make(far, FINE); yield; return { near: A, far: B, low: make(low, BIG) };
}

/** Окна: снаружи видно отражение неба, занавеску и тёмную комнату; вечером в тех же окнах, что и у настоящего дома, горит свет. */
function windowMaterial(brick, many) {
  const mat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.03, metalness: 0, ior: 2.1, envMapIntensity: 1.1, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uLamp = LAMP; sh.uniforms.uLit = SHARE; sh.uniforms.uBrick = { value: brick ? 1 : 0 };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aBroke; attribute vec3 aC; flat varying vec3 vC; flat varying vec4 vB; varying vec2 vQ;')
      .replace('#include <project_vertex>', many ? '#include <project_vertex>\nvC = aC; vB = vec4(0.); vQ = uv;' : '#include <project_vertex>\nvC = instanceMatrix[3].xyz; vB = vec4(aBroke, fract(float(gl_InstanceID)*.61803 + .11), length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz)); vQ = position.xy + .5;'); mat.defines.USE_UV = '';
    sh.fragmentShader = softSun(sh.fragmentShader).replace('#include <common>', `#include <common>
      uniform float uLamp, uLit, uBrick; flat varying vec3 vC; flat varying vec4 vB; varying vec2 vQ;
      float h2(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
      float n2(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y); }
      ${many ? '' : SHATTER}`)
      .replace('#include <color_fragment>', /* glsl */`
        float s = mod(vC.x, 15.4), rm = vC.z > 0. ? (s < 6.2 ? 0. : s < 9.2 ? 2. : 3.) : (s < 3.4 ? 0. : s < 6.2 ? 1. : s < 9.2 ? 2. : s < 12. ? 3. : 4.), fl = floor((vC.y - .95)/2.7), sd = step(0., vC.z), un = h2(vec2(rm + floor(vC.x/15.4)*5. + sd*40., fl));
        float on = step(1. - uLit, h2(vec2(rm + floor(vC.x/15.4)*5. + uBrick*50. + sd*17., fl*7. + 3.)));
        float side = min(vQ.x, 1. - vQ.x), veil = un < .75 ? 1. - smoothstep(.16 + .14*un, .2 + .14*un, side) : .35, fold = .8 + .2*sin(vQ.x*70. + un*9.);
        vec3 cloth = (un < .25 ? vec3(.62,.56,.45) : un < .5 ? vec3(.45,.5,.42) : vec3(.6,.58,.56))*fold, room = vec3(.055,.05,.045)*(.5 + vQ.y);
        vec4 bk = vec4(0.); ${many ? '' : 'if (vB.x < 0.) bk.x = 1.; else if (vB.x > 0.) bk = shatter(vQ*vB.zw, vB.zw, vB.y, vB.x);'} float gone = bk.x; // выбито: в раме остались куски с трещинами
        vec3 inn = mix(room, cloth*.34, veil*(1. - gone*.6)); inn = mix(inn, vec3(.5,.58,.55), bk.y*.8); diffuseColor.rgb = inn;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness, 1., gone);')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += (inn*1.5 + .12)*mix(vec3(1.,.66,.34), vec3(.95,.85,.66), h2(vec2(rm, fl)))*on*uLamp*.40;')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directSpecular *= 1. - gone; reflectedLight.indirectSpecular *= 1. - gone;');
  };
  return mat;
}

/** Всё общее для домов одного чертежа. Снимать с целого дома. */
export class Shell {
  constructor(tex, view, geo) {
    const b = view.b, { brick } = b, V = view.volume, out = V.out.slice(), t = (data, n, f) => { const q = new THREE.Data3DTexture(data, ...n); q.format = f; q.type = THREE.UnsignedByteType; q.minFilter = q.magFilter = THREE.LinearFilter; q.unpackAlignment = 1; q.needsUpdate = true; return q; };
    const U = V.uniforms(); U.uVis = { value: t(out, V.n, THREE.RedFormat) }; U.uSoot = { value: t(new Uint8Array(2), [1, 1, 1], THREE.RGFormat) };
    this.mat = makeBuildingMaterial(tex, { uniforms: () => U }, new THREE.Matrix4(), b.brick); this.mat.defines = { ...this.mat.defines, SHELL: '' };
    this.geo = geo; this.glass = windowMaterial(b.brick);
    const { depth: D, len } = b.size; this.panes = b.elements.flatMap((el) => el.glass.map(({ c, w, h, axis }) => ({ c, w, h, axis }))); const A = view.rest.slice();
    this.panes.forEach((g, i) => { if (!b.outer && Math.abs(g.c[2]) < D - 0.05 && g.c[0] > 0 && g.c[0] < len) A.fill(0, i * 16, i * 16 + 15); });
    this.at = new THREE.InstancedBufferAttribute(A, 16); this.pane = new THREE.PlaneGeometry(1, 1); this.c = this.panes.map((g) => g.c); this.wh = this.panes.map((g) => [g.w, g.h]); this.make = () => { const m = makeBuildingMaterial(tex, { uniforms: () => U }, new THREE.Matrix4(), brick); m.defines = { ...m.defines, SHELL: '' }; return m; }; this.brick = b.brick;
  }

  /** Модель для тени: фасады вместе со стёклами. Пустые проёмы пропускали солнце сквозь весь дом, хотя в жизни его гасят перегородки, мебель и шторы. */
  solid() {
    if (this.cast) return this.cast; const F = this.geo.far, p = F.attributes.position, n = p.count, A = this.at.array, N = this.panes.length, P = [], I = F.index ? Array.from(F.index.array) : Array.from({ length: n }, (_, i) => i), m = new THREE.Matrix4(), v = new THREE.Vector3();
    for (let i = 0; i < N; i++) { if (!A[i * 16 + 15]) continue; m.fromArray(A, i * 16); const k = n + P.length / 3; for (const [x, y] of [[-0.53, -0.53], [0.53, -0.53], [0.53, 0.53], [-0.53, 0.53]]) { v.set(x, y, 0).applyMatrix4(m); P.push(v.x, v.y, v.z); } I.push(k, k + 1, k + 2, k, k + 2, k + 3, k, k + 2, k + 1, k, k + 3, k + 2); }
    const a = new Float32Array(n * 3 + P.length); for (let i = 0; i < n; i++) { a[i * 3] = p.getX(i); a[i * 3 + 1] = p.getY(i); a[i * 3 + 2] = p.getZ(i); } a.set(P, n * 3);
    const g = this.cast = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(a, 3)); g.setIndex(I); g.boundingSphere = F.boundingSphere; return g;
  }

  /** Дальние целые дома этого чертежа — одной отрисовкой, стёкла вместе с ними. */
  crowd(scene, stands) {
    const A = this.at.array, N = this.panes.length, P = [], U = [], C = [], O = [], I = [], v = new THREE.Vector3(), m = new THREE.Matrix4(), q = new THREE.Vector3();
    for (let i = 0; i < N; i++) { if (!A[i * 16 + 15]) continue; m.fromArray(A, i * 16); const k = P.length / 3; q.set(0, 0, 1).transformDirection(m); for (const [x, y] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]) { v.set(x, y, 0).applyMatrix4(m); P.push(v.x, v.y, v.z); O.push(q.x, q.y, q.z); U.push(x + 0.5, y + 0.5); C.push(A[i * 16 + 12], A[i * 16 + 13], A[i * 16 + 14]); } I.push(k, k + 1, k + 2, k, k + 2, k + 3); }
    const g = new THREE.BufferGeometry(); for (const [n, a, s] of [['position', P, 3], ['normal', O, 3], ['uv', U, 2], ['aC', C, 3]]) g.setAttribute(n, new THREE.Float32BufferAttribute(a, s)); g.setIndex(I);
    const mat = this.make(), glass = windowMaterial(this.brick, true), h = new Herd(scene, stands.length, [{ to: LOW, parts: [[this.geo.far, mat], [g, glass]], cast: false }, { to: 2000, parts: [[this.geo.low, mat], [share(g), glass]], cast: false }], { r: 34 });
    stands.forEach((s, i) => { s.crowd = h; s.i = i; s.mine = true; });
  }

  /** Поставить оболочку на место. */
  spawn(scene, pos, yaw) {
    const M = new THREE.Matrix4().makeRotationY(yaw).setPosition(...pos), put = (m) => { m.matrixAutoUpdate = false; m.matrix.copy(M); m.matrixWorld.copy(M); m.matrixWorldAutoUpdate = false; scene.add(m); return m; };
    const near = put(new THREE.Mesh(this.geo.near, this.mat)), far = put(new THREE.Mesh(this.geo.far, this.mat)); near.receiveShadow = far.receiveShadow = true;
    // тень всегда от упрощённой модели: она рисуется только в карту теней, в кадре — ничего
    const sg = share(this.solid()), dark = put(new THREE.Mesh(sg, SHADE)); dark.castShadow = true; dark.customDepthMaterial = CAST; dark.layers.enable(LIT); dark.onBeforeRender = () => { sg.drawRange.count = 0; }; dark.onBeforeShadow = () => { sg.drawRange.count = Infinity; };
    const g = share(this.pane), br = new THREE.InstancedBufferAttribute(new Float32Array(this.panes.length), 1); g.setAttribute('aBroke', br); const win = new THREE.InstancedMesh(g, this.glass, 0); win.instanceMatrix = this.at; win.count = this.panes.length; put(win);
    return new Stand(near, far, win, br, dark);
  }
}

/** Оболочка на участке. */
class Stand {
  constructor(near, far, win, broke, dark) { Object.assign(this, { near, far, win, broke, dark, on: true, own: true, hurt: false, mine: true }); this.look(0); }
  /** d — метров до камеры. */
  look(d) {
    const q = d > FAR * REACH.lod, mine = !(this.crowd && q && !this.hurt); if (this.crowd && (mine || !this.on) !== this.gone) { this.gone = mine || !this.on; if (this.gone) this.crowd.hide(this.i); else this.crowd.set(this.i, this.near.matrixWorld); }
    this.near.visible = this.on && !q; this.far.visible = this.on && q && mine; this.win.visible = this.on && mine; this.dark.visible = this.own && d < DARK * Math.min(2, REACH.lod);
  }
  /** Чья тень: оболочки или настоящего дома. */
  shade(own) { this.own = own; if (!own) this.dark.visible = false; }
  show(on, d = 0) { this.on = on; this.look(d); }
  break(i, left) { this.hurt = true; this.broke.setX(i, left || -1); this.broke.needsUpdate = true; }
  heal() { this.hurt = false; this.broke.array.fill(0); this.broke.needsUpdate = true; }
}
