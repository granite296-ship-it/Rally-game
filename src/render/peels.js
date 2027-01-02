// Отставшие полосы обоев, лохмотья рубероида и оборванные провода по краям пробоин.
// Каждая полоса — инстанс, который вершинный шейдер сворачивает в завиток и покачивает на сквозняке.

import * as THREE from 'three';
import { LAYERS, L } from '../world/layers.js';
import { GUST, WAVE } from './gust.js';
import { RAG, WOOL, shade } from './rag.js';

const CAP = 700, R1 = Math.random, rr = (a, b) => a + (b - a) * Math.random(), R4 = (a, b) => a + (b - a) * Math.random() ** 1.8;

function strip() {
  const pos = [], uv = [], N = 12, W = 3; // сетка; рваный контур вырезает шейдер, у каждой полосы свой
  for (let i = 0; i < N; i++) for (let j = 0; j < W; j++) { const a = i / N, b = (i + 1) / N, l = j / W - 0.5, r = (j + 1) / W - 0.5; for (const [x, y] of [[l, a], [r, a], [l, b], [r, a], [r, b], [l, b]]) { pos.push(x, y, 0); uv.push(x, y); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 2 ? 1 : 0)), 3));
  return g;
}

const CLOTH = `float cl=step(abs(aPeel.z-${L.FABRIC}.),.5), ca=(.42+.26*sin(uT*.8+aPeel.y)+.22*sin(uT*2.1+aPeel.y*2.)+min(1.1,length(gust(instanceMatrix[3].xz))*.5))*aPeel.w; `; // штора: угол, на который её отдувает
const BEND = `float pw=.002+aPeel.x*smoothstep(.0,1.,aPeel.w)*(1.+.10*sin(uT*1.7+aPeel.y)+.05*sin(uT*4.3+aPeel.y*3.)), pk=fract(aPeel.y*3.7)-.5, pa=pw*position.y*(1.+pk*1.3*position.x), pf=(sin(position.x*9.+aPeel.y*5.)*.5+sin(position.y*13.+aPeel.y*3.)*.5)*step(.05,aPeel.x); `; // pk — полоса закручена наискось, pf — мятая

export class Peels {
  constructor({ scene, world, R, tex, rubble, time }) {
    this.world = world; this.rubble = rubble; this.list = []; this.at = 0;
    const g = strip(), mat = new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide });
    const hook = (sh) => {
      sh.uniforms.uT = time; sh.uniforms.uAlbedo = { value: tex.albedo }; sh.uniforms.uScale = { value: tex.scale };
      sh.uniforms.uWave = WAVE; sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\nattribute vec4 aPeel; attribute vec2 aSoot; uniform float uT; ${GUST} varying vec2 vP, vQ; flat varying float vLay, vSky; flat varying vec4 vS;`)
        .replace('#include <beginnormal_vertex>', `${BEND}${CLOTH} vec3 objectNormal=mix(vec3(.35*cos(position.x*9.+aPeel.y*5.)*position.y,-sin(pa)+.3*cos(position.y*13.+aPeel.y*3.)*position.y,cos(pa)),vec3(-.6*cos(position.x*19.+aPeel.y),-sin(ca),cos(ca)+.4*cos(position.y*7.-uT*5.5+aPeel.y)),cl);`)
        .replace('#include <begin_vertex>', `vec3 transformed=vec3(position.x, sin(pa)/pw, (1.-cos(pa))/pw+.004+pf*.05*position.y); if(cl>.5){ float y=position.y; transformed=vec3(position.x*(1.-.18*y),y*cos(ca),y*sin(ca)+sin(y*7.-uT*5.5+aPeel.y)*.06*y+sin(position.x*19.+aPeel.y)*.022); } vP=vec2(position.x*length(instanceMatrix[0].xyz),position.y*length(instanceMatrix[1].xyz))+aPeel.y; vLay=aPeel.z; vQ=position.xy; vS=vec4(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),aPeel.y,aSoot.x); vSky=aSoot.y;`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vP, vQ; flat varying float vLay, vSky; flat varying vec4 vS; uniform highp sampler2DArray uAlbedo; ${RAG} uniform vec2 uScale[${LAYERS.length}];`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          bool wl=vLay>29.5; vec3 gT=wl?sqrt(woolly(vP,vS.z)):texture(uAlbedo,vec3(vP*uScale[min(int(vLay+.5),21)],vLay)).rgb; diffuseColor.rgb*=gT*gT;
          if(abs(vLay-${L.METAL}.)>.5){ bool cloth=abs(vLay-${L.FABRIC}.)<.5; vec2 m=vQ*vS.xy; float sd=vS.z*13.7;
            if(!cloth){ float y=m.y, side=sign(vQ.x), wd=.5-.22*fract(vS.z*5.1)*vQ.y; // полоса сужается, бока и низ рваные
              float ds=(wd-abs(vQ.x))*vS.x-(rn(vec2(y*6.+sd,side*3.))*.085+rn(vec2(y*27.+sd,side*5.))*.028)*smoothstep(0.,.10,y), dt=(1.-vQ.y)*vS.y-(rn(vec2(m.x*8.+sd,7.))*.55+rn(vec2(m.x*34.+sd,2.))*.16)*min(.42,vS.y*.6), d=min(ds,dt);
              if(wl){ d=min(d,m.y-.05*rn(vec2(m.x*19.+sd,3.))-.02*rn(vec2(m.x*70.+sd,9.))); d-=(rn(vec2(m.x*70.+sd,m.y*9.))*.5+rn(m*55.+sd)*.5)*.055; } if(d<0.) discard; if(wl) diffuseColor.rgb*=.62+.38*smoothstep(0.,.05,d); else if(abs(vLay-${L.ROOF}.)<.5) { diffuseColor.rgb*=(gl_FrontFacing?1.2:1.15)*(.9+.2*rn(m*9.+sd)); float du=rn(m*2.3+sd)*.5+rn(m*8.+sd)*.3+rn(m*31.+sd)*.2; diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.20,.19,.172)*(.85+.3*rn(m*47.+sd)),.34+.44*smoothstep(.25,.75,du)); } /* тот же рубероид, что на крыше, но весь в бетонной пыли */ else if(!gl_FrontFacing) diffuseColor.rgb=backing(m,vS.z); else diffuseColor.rgb=mix(vec3(.50,.47,.40),diffuseColor.rgb,smoothstep(.002,.011,d+.004*rn(m*60.))); } // по надрыву видна бумага
            if(vS.w>.01){ float q=eaten(m,vS.z,vS.w,vQ.y*.16-.05); if(q>0.) discard; diffuseColor.rgb=wl?molten(diffuseColor.rgb,q,vS.w):charred(diffuseColor.rgb,q,vS.w); } }`);
      sh.fragmentShader = shade(sh.fragmentShader, 'vSky');
    };
    mat.onBeforeCompile = hook;
    const im = this.im = new THREE.InstancedMesh(g, mat, CAP); im.count = 0; im.frustumCulled = false; im.castShadow = false; im.receiveShadow = true;
    this.p = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4); g.setAttribute('aPeel', this.p); this.b = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 2), 2); g.setAttribute('aSoot', this.b); im.setColorAt(0, new THREE.Color(1, 1, 1)); scene.add(im);
    this.soot = () => 0; this.sky = () => 1; // подставляет игра: копоть и свет неба в точке
    this.ray = new R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }); this.m = new THREE.Matrix4(); this.X = new THREE.Vector3(); this.Y = new THREE.Vector3(); this.Z = new THREE.Vector3(); this.c = new THREE.Color();
  }

  /** root — где ещё держится, along — куда свисает, n — наружу от стены, w и len — размеры, curl — на сколько радиан свернулась. */
  add({ root, along, n, w, len, curl, layer, col, hold = null, flat = false }) {
    if (this.list.length >= CAP) this.drop(0, true);
    const q = { root, along, n, w, len, curl, layer, col, hold, open: 0, i: this.list.length, burn: 0, sky: 1, cap: layer === L.ROOF || flat ? rr(0, 0.16) : rr(0.5, 1.12), flat }; this.weather(q, rr(0.5, 1)); this.list.push(q); this.write(q);
  }
  write(q) {
    const { X, Y, Z } = this, i = q.i; Y.set(...q.along); Z.set(...q.n); X.crossVectors(Y, Z).normalize(); Y.crossVectors(Z, X).normalize();
    this.im.setMatrixAt(i, this.m.makeBasis(X.multiplyScalar(q.w), Y.multiplyScalar(q.len), Z.normalize().multiplyScalar(q.len)).setPosition(...q.root)); this.im.instanceMatrix.needsUpdate = true;
    this.im.setColorAt(i, this.c.setRGB(...q.col)); this.im.instanceColor.needsUpdate = true;
    q.seed ??= Math.random() * 6.28; this.p.setXYZW(i, q.curl, q.seed, q.layer, q.open); this.p.needsUpdate = true; this.b.setXY(i, q.burn, q.sky); this.b.needsUpdate = true; this.im.count = this.list.length;
  }

  /** Полоса висит там же, где горело: обугливается вместе со стеной. Некоторые сгорают дотла. */
  weather(q, k = 1) {
    if (q.layer === L.METAL) { q.sky = this.sky(q.root[0] + q.n[0] * 0.3, q.root[1], q.root[2] + q.n[2] * 0.3); return false; }
    const x = q.root[0] + q.n[0] * 0.12, y = q.root[1] + q.along[1] * q.len * 0.4, z = q.root[2] + q.n[2] * 0.12, lift = q.n[1] > 0.7 ? 1.1 : 0, s = Math.min(q.cap, this.soot(x, y, z) * 1.15 * k), v = this.sky(x + q.n[0] * 0.3, y + lift, z + q.n[2] * 0.3), was = q.burn + q.sky * 9;
    q.burn = Math.max(q.burn, s); if (Math.abs(v - q.sky) > 0.06) q.sky = v; return was !== q.burn + q.sky * 9;
  }

  /** Где у края пролома ещё есть за что держаться: идём от дыры наружу, пока за полосой шириной w не окажется стена целиком. */
  grip(pos, u, v, a, r, N, t, w) {
    const ca = Math.cos(a), sa = Math.sin(a), y = this.ray, back = (q, d) => { const at = (k) => pos[k] + (u[k] * ca + v[k] * sa) * q + u[k] * d + N[k] * (t / 2 + 0.12); y.origin.x = at(0); y.origin.y = at(1); y.origin.z = at(2); y.dir.x = -N[0]; y.dir.y = -N[1]; y.dir.z = -N[2]; const h = this.world.castRay(y, 0.16, true); return h && h.timeOfImpact > 0.05 && !h.collider.parent()?.isDynamic(); };
    for (let q = r * 0.55; q < r * 1.5 + 0.35; q += 0.09) if (back(q, 0) && back(q, -w * 0.42) && back(q, w * 0.42)) return q + 0.02;
    return 0;
  }

  /** Бахрома по краю дыры: сверху свисает, с боков заворачивается в комнату. */
  fringe({ pos, n, r, layer, tint, side, t, count, edge = 0 }) {
    const N = n.map((v) => v * side), h = Math.hypot(N[0], N[2]), ux = h > 0.3 ? [-N[2] / h, 0, N[0] / h] : [1, 0, 0], uy = [N[1] * ux[2] - N[2] * ux[1], N[2] * ux[0] - N[0] * ux[2], N[0] * ux[1] - N[1] * ux[0]], up = uy[1] < 0 ? -1 : 1, c = [((tint >> 16) / 255) ** 2, (((tint >> 8) & 255) / 255) ** 2, ((tint & 255) / 255) ** 2];
    const felt = layer === L.ROOF; // рубероид держится там, где крыша цела, длинный язык тянется к дыре и задирается вверх, назад; обои рвутся коротко
    for (let i = 0; i < count; i++) {
      const a = i < count * 0.6 && !felt ? rr(0.35, 2.8) : rr(0, 6.28), ca = Math.cos(a), sa = Math.sin(a) * up, wd = felt ? rr(0.4, 1.15) : rr(0.10, 0.34), len = (felt ? rr(0.6, 1.9) : rr(0.16, 0.5)) * Math.min(felt ? 1.6 : 1.3, 0.5 + r * 0.5), hold = this.grip(pos, ux, [0, 1, 2].map((k) => uy[k] * up), a, r, N, t, wd), rad = hold && felt ? this.grip(pos, ux, [0, 1, 2].map((k) => uy[k] * up), a, Math.max(edge * rr(0.7, 1.1), hold + len * rr(0.5, 0.95)) / 0.55, N, t, wd) : hold, root = pos.map((v, k) => v + (ux[k] * ca + uy[k] * sa) * rad + N[k] * (t / 2 + 0.004));
      const skew = rr(-0.16, 0.16), along = ux.map((v, k) => -(v * ca + uy[k] * sa) * 0.55 + (felt ? ux[k] * sa - uy[k] * ca : 0) * skew + (k === 1 ? -1 : 0) * (h > 0.3 ? 0.8 : 0)), k = rr(0.75, 1);
      if (rad && felt) this.add({ root: root.map((v, j) => v + N[j] * 0.003), along, n: N, w: wd * 1.12, len: len * 1.05, curl: 0.001, layer: L.CONCRETE, col: [0.8, 0.79, 0.77], flat: true }); // откуда полосу содрало — голый бетон
      if (rad) this.add({ root: felt ? root.map((v, j) => v + N[j] * 0.012) : root, along, n: N, w: wd, len, curl: felt ? R4(0.9, 3.9) : R4(0.4, 3.4), layer, col: c.map((v) => v * k) });
    }
  }

  /** Утеплитель на голой стене под обоями: оборванные жёлтые маты свисают с краёв пролома, по два-три слоя. */
  batts({ pos, n, r, side, t, count }) {
    const N = n.map((v) => v * side), h = Math.hypot(N[0], N[2]); if (h < 0.3) return; const ux = [-N[2] / h, 0, N[0] / h];
    for (let i = 0; i < count; i++) {
      const top = i < count * 0.7, a = top ? rr(0.35, 2.8) : rr(-0.5, 3.6), w = rr(0.16, 0.42), rad = this.grip(pos, ux, [0, 1, 0], a, r, N, t, w), c = Math.cos(a) * rad, s = Math.sin(a) * rad, len = rr(0.22, 0.75) * Math.min(1.35, 0.45 + r * 0.55), lean = rr(-0.25, 0.25) - Math.cos(a) * 0.15; if (!rad) continue;
      for (let j = top && R1() < 0.6 ? 2 : 1; j > 0; j--) { const k = rr(0.85, 1.1) * (j > 1 ? 0.8 : 1); this.add({ root: [pos[0] + ux[0] * c + N[0] * (t / 2 + 0.006 * j), pos[1] + s, pos[2] + ux[2] * c + N[2] * (t / 2 + 0.006 * j)], along: [ux[0] * lean, -1, ux[2] * lean], n: N, w: w * (j > 1 ? 1.15 : 1), len: len * (j > 1 ? rr(0.6, 0.9) : 1), curl: R4(0.15, 1.3), layer: WOOL, col: [k, k, k] }); }
    }
  }

  /** Полоса отстала от самого потолка и свесилась. */
  sheet({ root, n, len, w = 0.53, layer, tint }) { const k = rr(0.85, 1); this.add({ root, along: [0, -1, 0], n, w, len, curl: rr(0.5, 2.3), layer, col: [((tint >> 16) / 255) ** 2 * k, (((tint >> 8) & 255) / 255) ** 2 * k, ((tint & 255) / 255) ** 2 * k] }); }

  /** Оборванный провод. */
  cable(root, n, len) { this.add({ root, along: [rr(-0.3, 0.3), -1, rr(-0.3, 0.3)], n, w: rr(0.008, 0.016), len, curl: rr(0.5, 1.7), layer: L.METAL, col: Math.random() < 0.5 ? [0.02, 0.02, 0.02] : [0.55, 0.53, 0.48] }); }

  update(dt) {
    const N = this.list; if (!N.length || dt <= 0) return;
    for (const q of N) if (q.open < 1) { q.open = Math.min(1, q.open + dt * (q.layer === L.ROOF ? 0.5 : 6)); this.p.setW(q.i, q.open); this.p.needsUpdate = true; }
    for (let k = Math.min(8, N.length); k > 0; k--) { // стены под корнем полосы больше нет — полоса падает
      this.at = (this.at + 1) % N.length; const q = N[this.at], r = this.ray, a = q.hold, o = a ? 0 : 0.08; Object.assign(r.origin, { x: q.root[0] + q.n[0] * o, y: q.root[1] + q.n[1] * o, z: q.root[2] + q.n[2] * o }); Object.assign(r.dir, a ? { x: a[0], y: a[1], z: a[2] } : { x: -q.n[0], y: -q.n[1], z: -q.n[2] });
      const h = this.world.castRay(r, a ? 0.45 : 0.3, true), b = h?.collider.parent(); if (!h || (b && b.isDynamic())) { this.drop(this.at); if (!N.length) return; continue; }
      if (this.weather(q)) { if (q.layer === WOOL && q.burn > 0.3 && q.burn < 1 && Math.random() < 0.6) this.rubble.emit('flake', q.root[0] + q.n[0] * 0.08 + rr(-0.5, 0.5) * q.w * Math.abs(q.n[2]), q.root[1] - q.len * (1 - q.burn * 0.7), q.root[2] + q.n[2] * 0.08 + rr(-0.5, 0.5) * q.w * Math.abs(q.n[0]), 0, -0.2, 0, rr(0.012, 0.03), 0.01, rr(0.012, 0.03), [0.10, 0.06, 0.02], L.WHITEWASH, null, 3); /* плавится и капает */ if (q.burn > 1.02) { this.drop(this.at, true); if (!N.length) return; } else { this.b.setXY(q.i, q.burn, q.sky); this.b.needsUpdate = true; } }
    }
  }

  drop(i, quiet) {
    const N = this.list, q = N[i], last = N.pop(); if (!quiet && !q.flat && q.layer !== L.METAL) this.rubble.emit('curl', q.root[0] + q.n[0] * 0.1, q.root[1] - q.len * 0.4, q.root[2] + q.n[2] * 0.1, q.n[0], 0, q.n[2], q.w, q.len, q.len, q.col, q.layer, null, 6, q.burn);
    if (last !== q) { last.i = i; N[i] = last; this.write(last); } this.im.count = N.length;
  }
  clear() { this.list.length = 0; this.im.count = 0; }
}
