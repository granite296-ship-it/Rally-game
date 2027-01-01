// Оболочка спящего дома: только то, что видно с улицы. Одна на все дома одного чертежа, поэтому двенадцать девятиэтажек
// стоят в кадре как обычные модели, без тысяч панелей, мебели и физики внутри.

import * as THREE from 'three';
import { elementMesh } from '../destruction/geometry.js';
import { toBufferGeometry } from './batch.js';
import { makeBuildingMaterial, softSun } from './BuildingView.js';
import { share } from './herd.js';
import { LAMP } from './mood.js';

const SHADE = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
const FAR = 65, FINE = 0.05; // с какого расстояния хватает упрощённой оболочки; мельче скольких м² грани в ней нет

/** Вырезать оболочку из целого дома. Порциями, вернёт { near, far, panes }. */
export function* carve(b) {
  const { len, depth: D, roof, TE } = b.size, top = roof - 0.6, parts = []; let n = 0, near = 0, far = 0;
  for (const el of b.elements) {
    if (++n % 20 === 0) yield;
    if (el.lo[0] > 0.02 && el.hi[0] < len - 0.02 && el.lo[2] > -D + 0.02 && el.hi[2] < D - 0.02 && el.hi[1] < top && !el.decor.some((d) => d.boxes.some((q) => Math.abs(q[2]) > D))) continue;
    const d = elementMesh(el), P = d.position, N = d.normal, keep = []; let big = 0;
    for (let i = 0; i < d.count; i += 3) {
      const a = i * 3, x = (P[a] + P[a + 3] + P[a + 6]) / 3, y = (P[a + 1] + P[a + 4] + P[a + 7]) / 3, z = (P[a + 2] + P[a + 5] + P[a + 8]) / 3, nx = N[i * 4], ny = N[i * 4 + 1], nz = N[i * 4 + 2], az = Math.abs(z);
      if (y < 0.01) continue;
      const wall = az > D + TE * 0.15, end = x < -TE * 0.15 || x > len + TE * 0.15, lid = y > top; if (!wall && !end && !lid) continue;
      if (wall && az < D + TE * 1.02 && nz * Math.sign(z) < -60 && !lid) continue; if (end && !wall && nx * Math.sign(x) < -60) continue; // изнанка стены
      if (lid && ny < -60) continue;
      const ux = P[a + 3] - P[a], uy = P[a + 4] - P[a + 1], uz = P[a + 5] - P[a + 2], vx = P[a + 6] - P[a], vy = P[a + 7] - P[a + 1], vz = P[a + 8] - P[a + 2], A = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2, L = A > FINE; if (L) big++;
      keep.push(L ? i : -i - 1);
    }
    if (keep.length) { parts.push([d, keep]); near += keep.length; far += big; }
  }
  const make = (tris, all) => {
    const o = { count: tris * 3, position: new Float32Array(tris * 9), normal: new Int8Array(tris * 12), uv: new Float32Array(tris * 6), aSurf: new Uint8Array(tris * 12), aEdge: new Uint16Array(tris * 6) }; let k = 0;
    for (const [d, keep] of parts) for (let q of keep) { if (q < 0) { if (!all) continue; q = -q - 1; } for (const [f, s] of [['position', 3], ['normal', 4], ['uv', 2], ['aSurf', 4], ['aEdge', 2]]) o[f].set(d[f].subarray(q * s, (q + 3) * s), k * s); k += 3; }
    const g = toBufferGeometry(o); g.computeBoundingSphere(); return g;
  };
  yield; const A = make(near, true); yield; const B = make(far, false); return { near: A, far: B };
}

/** Окна: снаружи видно отражение неба, занавеску и тёмную комнату; вечером в тех же окнах, что и у настоящего дома, горит свет. */
function windowMaterial(brick) {
  const mat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.03, metalness: 0, ior: 2.1, envMapIntensity: 1.1, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uLamp = LAMP; sh.uniforms.uBrick = { value: brick ? 1 : 0 };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aBroke; flat varying vec3 vC; flat varying float vB; varying vec2 vQ;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvC = instanceMatrix[3].xyz; vB = aBroke; vQ = position.xy + .5;');
    sh.fragmentShader = softSun(sh.fragmentShader).replace('#include <common>', `#include <common>
      uniform float uLamp, uBrick; flat varying vec3 vC; flat varying float vB; varying vec2 vQ;
      float h2(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }`)
      .replace('#include <color_fragment>', /* glsl */`
        float s = mod(vC.x, 15.4), rm = s < 3.2 ? 0. : s < 6.4 ? 1. : s < 9. ? 2. : s < 12.2 ? 3. : 4., fl = floor((vC.y - .95)/2.7), sd = step(0., vC.z), un = h2(vec2(rm + floor(vC.x/15.4)*5. + sd*40., fl));
        float on = step(.42, h2(vec2(rm + floor(vC.x/15.4)*5. + uBrick*50. + sd*17., fl*7. + 3.)));
        float side = min(vQ.x, 1. - vQ.x), veil = un < .75 ? 1. - smoothstep(.16 + .14*un, .2 + .14*un, side) : .35, fold = .8 + .2*sin(vQ.x*70. + un*9.);
        vec3 cloth = (un < .25 ? vec3(.62,.56,.45) : un < .5 ? vec3(.45,.5,.42) : vec3(.6,.58,.56))*fold, room = vec3(.055,.05,.045)*(.5 + vQ.y);
        float gone = vB*step(.13 + .2*h2(floor(vQ*9.) + un), min(side, min(vQ.y, 1. - vQ.y))*2.); // выбито: в раме остались зубья
        vec3 inn = mix(room, cloth*.34, veil*(1. - vB*.6)); diffuseColor.rgb = inn;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness, 1., gone);')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += (inn*1.5 + .12)*mix(vec3(1.,.66,.34), vec3(.95,.85,.66), h2(vec2(rm, fl)))*on*uLamp*.72;')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directSpecular *= 1. - gone; reflectedLight.indirectSpecular *= 1. - gone;');
  };
  return mat;
}

/** Всё общее для домов одного чертежа. Снимать с целого дома. */
export class Shell {
  constructor(tex, view, geo) {
    const b = view.b, V = view.volume, out = V.out.slice(), t = (data, n, f) => { const q = new THREE.Data3DTexture(data, ...n); q.format = f; q.type = THREE.UnsignedByteType; q.minFilter = q.magFilter = THREE.LinearFilter; q.unpackAlignment = 1; q.needsUpdate = true; return q; };
    const U = V.uniforms(); U.uVis = { value: t(out, V.n, THREE.RedFormat) }; U.uSoot = { value: t(new Uint8Array(2), [1, 1, 1], THREE.RGFormat) };
    this.mat = makeBuildingMaterial(tex, { uniforms: () => U }, new THREE.Matrix4(), b.brick); this.mat.defines = { ...this.mat.defines, SHELL: '' };
    this.geo = geo; this.glass = windowMaterial(b.brick);
    const { depth: D, len } = b.size; this.panes = b.elements.flatMap((el) => el.glass); const A = view.rest.slice();
    this.panes.forEach((g, i) => { if (Math.abs(g.c[2]) < D - 0.05 && g.c[0] > 0 && g.c[0] < len) A.fill(0, i * 16, i * 16 + 15); });
    this.at = new THREE.InstancedBufferAttribute(A, 16); this.pane = new THREE.PlaneGeometry(1, 1); this.c = this.panes.map((g) => g.c); this.wh = this.panes.map((g) => [g.w, g.h]);
  }

  /** Поставить оболочку на место. */
  spawn(scene, pos, yaw) {
    const M = new THREE.Matrix4().makeRotationY(yaw).setPosition(...pos), put = (m) => { m.matrixAutoUpdate = false; m.matrix.copy(M); m.matrixWorld.copy(M); m.matrixWorldAutoUpdate = false; scene.add(m); return m; };
    const near = put(new THREE.Mesh(this.geo.near, this.mat)), far = put(new THREE.Mesh(this.geo.far, this.mat)); near.receiveShadow = far.receiveShadow = true;
    // тень всегда от упрощённой модели: она рисуется только в карту теней, в кадре — ничего
    const sg = share(this.geo.far), dark = put(new THREE.Mesh(sg, SHADE)); dark.castShadow = true; dark.onBeforeRender = () => { sg.drawRange.count = 0; }; dark.onBeforeShadow = () => { sg.drawRange.count = Infinity; };
    const g = share(this.pane), br = new THREE.InstancedBufferAttribute(new Float32Array(this.panes.length), 1); g.setAttribute('aBroke', br); const win = new THREE.InstancedMesh(g, this.glass, 0); win.instanceMatrix = this.at; win.count = this.panes.length; put(win);
    return new Stand(near, far, win, br, dark);
  }
}

/** Оболочка на участке. */
class Stand {
  constructor(near, far, win, broke, dark) { Object.assign(this, { near, far, win, broke, dark, on: true }); this.look(0); }
  /** d — метров до камеры. */
  look(d) { const q = d > FAR; this.near.visible = this.on && !q; this.far.visible = this.on && q; this.win.visible = this.on; }
  show(on, d = 0) { this.on = on; this.look(d); }
  break(i) { this.broke.setX(i, 1); this.broke.needsUpdate = true; }
  heal() { this.broke.array.fill(0); this.broke.needsUpdate = true; }
}
