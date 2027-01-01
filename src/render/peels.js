// Отставшие полосы обоев, лохмотья рубероида и оборванные провода по краям пробоин.
// Каждая полоса — инстанс, который вершинный шейдер сворачивает в завиток и покачивает на сквозняке.

import * as THREE from 'three';
import { LAYERS, L } from '../world/layers.js';
import { GUST, WAVE } from './gust.js';

const CAP = 420, rr = (a, b) => a + (b - a) * Math.random();

function strip() {
  const pos = [], uv = [], N = 12, edge = Array.from({ length: N + 1 }, (_, i) => { const t = i / N, k = t ** 3 * 0.28; return [-0.5 + Math.random() * (0.05 + k), 0.5 - Math.random() * (0.05 + k)]; });
  for (let i = 0; i < N; i++) { const a = i / N, b = (i + 1) / N, [l0, r0] = edge[i], [l1, r1] = edge[i + 1]; for (const [x, y] of [[l0, a], [r0, a], [l1, b], [r0, a], [r1, b], [l1, b]]) { pos.push(x, y, 0); uv.push(x, y); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 2 ? 1 : 0)), 3));
  return g;
}

const CLOTH = `float cl=step(abs(aPeel.z-${L.FABRIC}.),.5), ca=(.42+.26*sin(uT*.8+aPeel.y)+.22*sin(uT*2.1+aPeel.y*2.)+min(1.1,length(gust(instanceMatrix[3].xz))*.5))*aPeel.w; `; // штора: угол, на который её отдувает
const BEND = `float pw=.002+aPeel.x*smoothstep(.0,1.,aPeel.w)*(1.+.10*sin(uT*1.7+aPeel.y)+.05*sin(uT*4.3+aPeel.y*3.)), pa=pw*position.y; `;

export class Peels {
  constructor({ scene, world, R, tex, rubble, time }) {
    this.world = world; this.rubble = rubble; this.list = []; this.at = 0;
    const g = strip(), mat = new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide });
    const hook = (sh) => {
      sh.uniforms.uT = time; sh.uniforms.uAlbedo = { value: tex.albedo }; sh.uniforms.uScale = { value: tex.scale };
      sh.uniforms.uWave = WAVE; sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\nattribute vec4 aPeel; uniform float uT; ${GUST} varying vec2 vP; flat varying float vLay;`)
        .replace('#include <beginnormal_vertex>', `${BEND}${CLOTH} vec3 objectNormal=mix(vec3(0.,-sin(pa),cos(pa)),vec3(-.6*cos(position.x*19.+aPeel.y),-sin(ca),cos(ca)+.4*cos(position.y*7.-uT*5.5+aPeel.y)),cl);`)
        .replace('#include <begin_vertex>', `vec3 transformed=vec3(position.x, sin(pa)/pw, (1.-cos(pa))/pw+.004); if(cl>.5){ float y=position.y; transformed=vec3(position.x*(1.-.18*y),y*cos(ca),y*sin(ca)+sin(y*7.-uT*5.5+aPeel.y)*.06*y+sin(position.x*19.+aPeel.y)*.022); } vP=vec2(position.x*length(instanceMatrix[0].xyz),position.y*length(instanceMatrix[1].xyz))+aPeel.y; vLay=aPeel.z;`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vP; flat varying float vLay; uniform highp sampler2DArray uAlbedo; uniform vec2 uScale[${LAYERS.length}];`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec3 gT=texture(uAlbedo,vec3(vP*uScale[int(vLay+.5)],vLay)).rgb; float glue=texture(uAlbedo,vec3(vP*.9,1.)).g; diffuseColor.rgb=gl_FrontFacing||vLay>${L.METAL}.-.5||abs(vLay-${L.FABRIC}.)<.5?diffuseColor.rgb*gT*gT:vec3(.52,.47,.37)*(.45+.9*glue);`);
    };
    mat.onBeforeCompile = hook;
    const im = this.im = new THREE.InstancedMesh(g, mat, CAP); im.count = 0; im.frustumCulled = false; im.castShadow = false; im.receiveShadow = true;
    this.p = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4); g.setAttribute('aPeel', this.p); im.setColorAt(0, new THREE.Color(1, 1, 1)); scene.add(im);
    this.ray = new R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }); this.m = new THREE.Matrix4(); this.X = new THREE.Vector3(); this.Y = new THREE.Vector3(); this.Z = new THREE.Vector3(); this.c = new THREE.Color();
  }

  /** root — где ещё держится, along — куда свисает, n — наружу от стены, w и len — размеры, curl — на сколько радиан свернулась. */
  add({ root, along, n, w, len, curl, layer, col, hold = null }) {
    if (this.list.length >= CAP) this.drop(0, true);
    const q = { root, along, n, w, len, curl, layer, col, hold, open: 0, i: this.list.length }; this.list.push(q); this.write(q);
  }
  write(q) {
    const { X, Y, Z } = this, i = q.i; Y.set(...q.along); Z.set(...q.n); X.crossVectors(Y, Z).normalize(); Y.crossVectors(Z, X).normalize();
    this.im.setMatrixAt(i, this.m.makeBasis(X.multiplyScalar(q.w), Y.multiplyScalar(q.len), Z.normalize().multiplyScalar(q.len)).setPosition(...q.root)); this.im.instanceMatrix.needsUpdate = true;
    this.im.setColorAt(i, this.c.setRGB(...q.col)); this.im.instanceColor.needsUpdate = true;
    q.seed ??= Math.random() * 6.28; this.p.setXYZW(i, q.curl, q.seed, q.layer, q.open); this.p.needsUpdate = true; this.im.count = this.list.length;
  }

  /** Бахрома по краю дыры: сверху свисает, с боков заворачивается в комнату. */
  fringe({ pos, n, r, layer, tint, side, t, count }) {
    const N = n.map((v) => v * side), h = Math.hypot(N[0], N[2]), ux = h > 0.3 ? [-N[2] / h, 0, N[0] / h] : [1, 0, 0], uy = [N[1] * ux[2] - N[2] * ux[1], N[2] * ux[0] - N[0] * ux[2], N[0] * ux[1] - N[1] * ux[0]], up = uy[1] < 0 ? -1 : 1, c = [((tint >> 16) / 255) ** 2, (((tint >> 8) & 255) / 255) ** 2, ((tint & 255) / 255) ** 2];
    for (let i = 0; i < count; i++) {
      const a = i < count * 0.55 ? rr(0.35, 2.8) : rr(0, 6.28), ca = Math.cos(a), sa = Math.sin(a) * up, rad = r * rr(1.0, 1.22), root = pos.map((v, k) => v + (ux[k] * ca + uy[k] * sa) * rad + N[k] * (t / 2 + 0.004));
      const along = ux.map((v, k) => -(v * ca + uy[k] * sa) * 0.55 + (k === 1 ? -1 : 0) * (h > 0.3 ? 0.8 : 0)), len = rr(0.22, 0.75) * Math.min(1.5, 0.5 + r * 0.5), k = rr(0.75, 1);
      this.add({ root, along, n: N, w: rr(0.10, 0.42), len, curl: rr(1.1, 4.6), layer, col: c.map((v) => v * k) });
    }
  }

  /** Полоса отстала от самого потолка и свесилась. */
  sheet({ root, n, len, w = 0.53, layer, tint }) { const k = rr(0.85, 1); this.add({ root, along: [0, -1, 0], n, w, len, curl: rr(1.2, 2.6), layer, col: [((tint >> 16) / 255) ** 2 * k, (((tint >> 8) & 255) / 255) ** 2 * k, ((tint & 255) / 255) ** 2 * k] }); }

  /** Штора, которую волной вынесло в разбитое окно. */
  curtain(root, n, w, len, tint) { const c = [((tint >> 16) / 255) ** 2, (((tint >> 8) & 255) / 255) ** 2, ((tint & 255) / 255) ** 2]; this.add({ root, along: [0, -1, 0], n, w, len, curl: 1, layer: L.FABRIC, col: c, hold: [0, 1, 0] }); }

  /** Оборванный провод. */
  cable(root, n, len) { this.add({ root, along: [rr(-0.3, 0.3), -1, rr(-0.3, 0.3)], n, w: rr(0.008, 0.016), len, curl: rr(0.5, 1.7), layer: L.METAL, col: Math.random() < 0.5 ? [0.02, 0.02, 0.02] : [0.55, 0.53, 0.48] }); }

  update(dt) {
    const N = this.list; if (!N.length || dt <= 0) return;
    for (const q of N) if (q.open < 1) { q.open = Math.min(1, q.open + dt * 1.6); this.p.setW(q.i, q.open); this.p.needsUpdate = true; }
    for (let k = Math.min(8, N.length); k > 0; k--) { // стены под корнем полосы больше нет — полоса падает
      this.at = (this.at + 1) % N.length; const q = N[this.at], r = this.ray, a = q.hold, o = a ? 0 : 0.08; Object.assign(r.origin, { x: q.root[0] + q.n[0] * o, y: q.root[1] + q.n[1] * o, z: q.root[2] + q.n[2] * o }); Object.assign(r.dir, a ? { x: a[0], y: a[1], z: a[2] } : { x: -q.n[0], y: -q.n[1], z: -q.n[2] });
      const h = this.world.castRay(r, a ? 0.45 : 0.3, true), b = h?.collider.parent(); if (!h || (b && b.isDynamic())) { this.drop(this.at); if (!N.length) return; }
    }
  }

  drop(i, quiet) {
    const N = this.list, q = N[i], last = N.pop(); if (!quiet && q.layer !== L.METAL) this.rubble.emit('curl', q.root[0] + q.n[0] * 0.1, q.root[1] - q.len * 0.4, q.root[2] + q.n[2] * 0.1, q.n[0], 0, q.n[2], q.w, q.len, q.len, q.col, q.layer + 100, null, 6);
    if (last !== q) { last.i = i; N[i] = last; this.write(last); } this.im.count = N.length;
  }
  clear() { this.cloths = 0; this.list.length = 0; this.im.count = 0; }
}
