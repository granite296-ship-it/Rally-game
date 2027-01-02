// Плоский стиль огня, дыма и взрывов: как было до объёмных. Клубы и языки — картинки, повёрнутые к камере; видеочипу это в разы легче.
// Здесь только вид. Где горит, куда ползёт огонь, сколько дымит и что чернеет, решают те же правила, что и в объёмном стиле.

import * as THREE from 'three';
import { clamp } from '../core/math.js';
import { MOOD } from './mood.js';

/** Взрывы. Вызываются от имени Particles, поэтому this — сами частицы. */
export const FLAT = {
  explosion(x, y, z, dx, dy, dz, scale = 1, smoke = 1, n = null) {
    const r = () => Math.random() - 0.5, rr = (a, b) => a + (b - a) * Math.random(), S = scale, N = (q) => this.many(q), D = Math.min(1, this.dustK);
    this.lightWp.set(x, y, z, 60);
    for (let i = N(9); i > 0; i--) { const a = r(), b = r(), c = r(), l = Math.hypot(a, b, c) + 0.01, sp = rr(16, 46) * S; this.add(x, y, z, (a / l) * sp - dx * 5, (b / l) * sp, (c / l) * sp - dz * 5, { life: rr(0.07, 0.16), s0: 0.5 * S, s1: rr(0.9, 1.7) * S, c: [0.05, 0.045, 0.04], a: 0.9, t: 1.4, cool: 7, drag: 9 }); } // вспышка: пара кадров
    for (let i = N(26); i > 0; i--) { // огненный шар, через миг уже сажа
      const a = r(), b = r(), c = r(), l = Math.hypot(a, b, c) + 0.01, sp = rr(3, 15) * S;
      this.add(x + a * 0.5, y + b * 0.5, z + c * 0.5, (a / l) * sp - dx * 3, (b / l) * sp + 1, (c / l) * sp - dz * 3, { life: rr(0.6, 2.1), s0: 0.4 * S, s1: rr(1.2, 2.7) * S, c: [0.050, 0.045, 0.041], a: 0.95, t: 1.15, cool: rr(7, 16), drag: 5.4, lift: 1.3, hard: 1, swirl: 1.6 });
    }
    smoke *= 0.45 + 0.55 * D;
    for (let i = N(18 * smoke); i > 0; i--) { // чёрно-серый дым
      const a = r(), b = r(), c = r(), w = 0.065 * rr(0.7, 2);
      this.add(x + a * 1.2, y + b, z + c * 1.2, a * 7 - dx * 2.5, 1.2 + b * 4, c * 7 - dz * 2.5, { life: rr(2.6, 6.5), s0: 0.7 * S, s1: rr(2.2, 4.4) * S, c: [w * 1.05, w, w * 0.95], a: 0.6, t: 0.3, cool: 12, drag: 2.2, lift: 0.5, hard: i % 3 });
    }
    for (let i = N(8); i > 0; i--) { // острые струи: взрыв не бывает круглым
      const a = r() + (n ? n[0] * 0.6 : 0), b = r() + 0.15 + (n ? n[1] * 0.6 : 0), c = r() + (n ? n[2] * 0.6 : 0), l = Math.hypot(a, b, c) + 0.01, w = rr(0.10, 0.22);
      for (let j = 0; j < 5; j++) { const sp = (9 + j * 8) * S; this.add(x, y, z, (a / l) * sp - dx * 2, (b / l) * sp, (c / l) * sp - dz * 2, { life: rr(1, 2.4), s0: 0.14, s1: (1.1 - j * 0.16) * S, c: [w, w * 0.95, w * 0.9], a: 0.66, t: 0.7, cool: 9, drag: 4.6, lift: -0.6, hard: 1 }); }
    }
    if (n) for (let i = N(12 + 22 * D); i > 0; i--) { // размолотая стена вылетает навстречу
      const a = r() * 1.5, b = r() * 1.4, c = r() * 1.5, sp = rr(4, 25) * S, w = rr(0.30, 0.46);
      this.add(x + n[0] * 0.3 + a * 0.5, y + b * 0.5, z + n[2] * 0.3 + c * 0.5, (n[0] + a * 0.7) * sp, (n[1] + b * 0.7) * sp + 0.8, (n[2] + c * 0.7) * sp, { life: rr(2, 6), s0: 0.35 * S, s1: rr(1.7, 3.9) * S, c: [w, w * 0.94, w * 0.84], a: rr(0.4, 0.72), drag: 2.5, lift: rr(-0.7, 0), hard: i % 2, swirl: 1.2 });
    }
    for (let i = 0; i < N(60); i++) { // искры
      const a = r(), b = r() + 0.25, c = r(), l = Math.hypot(a, b, c) + 0.01, sp = rr(8, 42);
      this.add(x, y, z, (a / l) * sp - dx * 6, (b / l) * sp, (c / l) * sp - dz * 6, { life: rr(0.25, 1.2), s0: 0.022, s1: 0.008, c: [1, 1, 1], a: 1, t: 1, cool: 1.5, drag: 1.6, lift: -9.8, spark: 1 });
    }
    if (S > 0.7 && smoke > 0.3) this.vol.column(x + (n ? n[0] * 0.35 : 0), y, z + (n ? n[2] * 0.35 : 0), 0.5 * S, this.rise || 11 * S, 0.45, [0.062, 0.058, 0.054], 0.62, 0.3, !n || Math.abs(n[1]) >= 0.5);
  },

  burst(x, y, z, k, { hard = false, snow = false } = {}) {
    const r = () => Math.random() - 0.5, rr = (a, b) => a + (b - a) * Math.random(), N = (q) => this.many(q * (0.55 + 0.9 * k)), q = Math.sqrt(k), D = 0.55 + 0.45 * Math.min(1, this.dustK);
    const soil = snow ? [0.62, 0.64, 0.68] : hard ? [0.17, 0.16, 0.15] : [0.115, 0.083, 0.056]; this.lightWp.set(x, y + 0.5, z, 60 + 500 * k);
    for (let i = N(12); i > 0; i--) { const t = rr(0, 6.28), u = rr(0.1, 1.5), s = rr(20, 62) * q; this.add(x, y + 0.2, z, Math.cos(t) * Math.cos(u) * s, Math.sin(u) * s, Math.sin(t) * Math.cos(u) * s, { life: rr(0.07, 0.18), s0: 1.5 * q, s1: rr(2.4, 4.4) * q, c: [0.05, 0.045, 0.04], a: 0.92, t: 1.45, cool: 6, drag: 9 }); }
    for (let i = N(34); i > 0; i--) { const t = rr(0, 6.28), u = rr(0.15, 1.5), s = rr(5, 27) * q, w = rr(0.028, 0.07); this.add(x, y + 0.3, z, Math.cos(t) * Math.cos(u) * s, Math.sin(u) * s + 2, Math.sin(t) * Math.cos(u) * s, { life: rr(1.8, 6.5), s0: 1.2 * q, s1: rr(3.6, 8) * q, c: [w * 1.06, w, w * 0.94], a: rr(0.5, 0.95), t: 1.1, cool: rr(7, 15), drag: rr(1.7, 4.4), lift: rr(0.1, 1.7), hard: i % 3, swirl: 2.6, keep: i % 2, roll: k > 0.45 && i % 3 }); }
    const J = 9 + Math.round(5 * q); for (let j = 0; j < J; j++) { // струи: каждая — цепочка клубов, верхние тоньше и быстрее
      const t = (j / J) * 6.28 + r() * 0.5, u = j % 3 ? rr(0.95, 1.5) : rr(0.5, 0.95), V = rr(17, 36) * q, ct = Math.cos(t) * Math.cos(u), su = Math.sin(u), st = Math.sin(t) * Math.cos(u);
      for (let m = Math.max(3, N(8)), i = m; i > 0; i--) { const f = i / m, s = V * (0.25 + 0.85 * f), w = rr(0.75, 1.3); this.add(x + ct * k, y + 0.2, z + st * k, ct * s + r() * 1.6, su * s, st * s + r() * 1.6, { life: rr(1.5, 3.1) * (0.7 + 0.6 * q), s0: (1.35 - 0.75 * f) * q, s1: rr(2.2, 3.8) * q * (1.25 - 0.6 * f), c: soil.map((c) => c * w), a: rr(0.75, 0.97), drag: 0.75, lift: -8.2, hard: 1, swirl: 0.5 }); }
    }
    for (let i = N(26 * D); i > 0; i--) { const t = rr(0, 6.28), s = rr(6, 30) * q, w = rr(0.24, 0.36) * (snow ? 1.8 : 1); this.add(x + Math.cos(t) * k, rr(0.2, 0.8), z + Math.sin(t) * k, Math.cos(t) * s, rr(0.2, 2), Math.sin(t) * s, { life: rr(3, 8), s0: 0.8 * q, s1: rr(2.4, 5) * q, c: [w, w * 0.92, w * 0.8], a: rr(0.22, 0.42), drag: 2, lift: 0.03, swirl: 1.4 }); } // низом бежит пыль
    for (let i = N(9 * D); i > 0; i--) { const w = rr(0.26, 0.34); this.add(x + r() * 6 * q, rr(0.5, 4) * q, z + r() * 6 * q, r(), 0.3, r(), { wait: rr(0.6, 2), life: rr(9, 17), s0: 2 * q, s1: rr(5, 8) * q, c: [w, w * 0.95, w * 0.87], a: 0.16, drag: 0.6, lift: 0.05, swirl: 0.8 }); }
    if (k > 0.45) this.ring(x, y + 1.5 * q, z, 3.2 * q, 10.5 * q, 0.95);
    this.sparks(x, y + 0.2, z, N(70), { dir: [0, 0.5, 0], speed: 44 * q, size: 0.026, life: 1.3, cool: 1.1 });
    this.vol.column(x, y, z, (k > 0.42 ? 1.3 : 0.8) * q, this.rise || (k > 0.42 ? 15 : 10) * q, k > 0.42 ? 1 : 0.35, [0.062, 0.058, 0.054], k > 0.42 ? 0.85 : 0.5, 0.2);
  },

  fireball(x, y, z, S) {
    const r = () => Math.random() - 0.5, N = (q) => Math.round(q * this.mult);
    this.lightWp.set(x, y, z, 130);
    for (let i = 0; i < N(54); i++) {
      const a = r(), b = r() * 0.8 + 0.1, c = r(), l = Math.hypot(a, b, c) + 0.01, sp = (5 + Math.random() * 17) * S, q = Math.random() * 1.5 * S;
      this.add(x + (a / l) * q, y + (b / l) * q, z + (c / l) * q, (a / l) * sp, (b / l) * sp + 1.5, (c / l) * sp, { life: 1 + Math.random() * 1.5, s0: 0.7 * S, s1: (2 + Math.random() * 1.9) * S, c: [0.045, 0.038, 0.033], a: 0.96, t: 1.15, cool: 2 + Math.random() * 3, drag: 4.6, lift: 2.6, hard: 1, swirl: 2, roll: 1 });
    }
    for (let i = 0; i < N(20); i++) { const a = r(), b = r(), c = r(), t = 0.6 + Math.random(); this.add(x + a * 3 * S, y + b * 2 * S, z + c * 3 * S, a * 6, 2 + b * 3, c * 6, { life: 3.5 + Math.random() * 4, s0: 1.1 * S, s1: (2.8 + Math.random() * 2) * S, c: [0.06 * t, 0.055 * t, 0.05 * t], a: 0.6, t: 0.5, cool: 3.5, drag: 1.7, lift: 0.9, hard: i % 2, roll: 1 }); }
    this.ring(x, y + 0.5 * S, z, 3.4 * S, 7.5 * Math.sqrt(S), 0.5);
    this.sparks(x, y, z, N(90), { speed: 30 * S, size: 0.022, life: 1.6, cool: 1 });
  },

  bomb(x, y, z, k, open) {
    const r = () => Math.random() - 0.5, rr = (a, b) => a + (b - a) * Math.random(), N = (q) => this.many(q), g = Math.max(0.4, y); k *= 1.28;
    this.lightWp.set(x, y + 1, z, 900); const low = y < 4, q0 = Math.sqrt(k), soil = low && open ? (MOOD.season === 2 ? [0.34, 0.33, 0.33] : [0.125, 0.092, 0.064]) : [0.24, 0.222, 0.195];
    for (let i = N(14); i > 0; i--) { const t = rr(0, 6.28), u = rr(0.05, 1.5), s = rr(40, 105) * q0; this.add(x, y, z, Math.cos(t) * Math.cos(u) * s, Math.sin(u) * s, Math.sin(t) * Math.cos(u) * s, { life: rr(0.09, 0.22), s0: 3 * k, s1: rr(5, 9) * k, c: [0.05, 0.045, 0.04], a: 0.92, t: 1.5, cool: 5, drag: 7 }); } // вспышка
    for (let i = N(46); i > 0; i--) { const a = r(), b = r() * 0.9 + 0.12, c = r(), l = Math.hypot(a, b, c) + 0.01, s = rr(12, 66) * k, w = rr(0.03, 0.06); this.add(x, y, z, (a / l) * s, (b / l) * s, (c / l) * s, { life: rr(0.9, 3.2), s0: 1.8 * k, s1: rr(4.4, 8.4) * k, c: [w, w * 0.92, w * 0.84], a: 0.95, t: 1.25, cool: rr(2.6, 7), drag: 4, lift: 2.4, swirl: 2, hard: 1, roll: 1 }); }
    // фронт волны: влага в воздухе на миг сгущается в белый купол
    for (let i = N(34); i > 0; i--) { const a = r(), b = Math.abs(r()), c = r(), l = Math.hypot(a, b, c) + 0.01, s = 78 * k; this.add(x + a / l * 3, y + b / l * 3, z + c / l * 3, (a / l) * s, (b / l) * s, (c / l) * s, { life: rr(0.16, 0.30), s0: 2.2 * k, s1: 5.5 * k, c: [0.8, 0.82, 0.85], a: 0.16, drag: 1.5, lift: 0, swirl: 0 }); }
    // выброс: струи грунта или битой стены веером, каждая тянет за собой цепочку
    const J = Math.round(13 * (0.6 + 0.4 * this.mult)); for (let j = 0; j < J; j++) {
      const t = (j / J) * 6.28 + r() * 0.4, u = j % 3 ? rr(0.9, 1.48) : rr(0.35, 0.9), V = rr(21, 46) * q0, ct = Math.cos(t) * Math.cos(u), su = Math.sin(u), st = Math.sin(t) * Math.cos(u);
      for (let m = Math.max(4, N(9)), i = m; i > 0; i--) { const f = i / m, s = V * (0.22 + 0.85 * f), w = rr(0.75, 1.3); this.add(x + ct * 1.5 * k, g, z + st * 1.5 * k, ct * s + r() * 3, su * s, st * s + r() * 3, { life: rr(2.4, 4.8), s0: (2.3 - 1.3 * f) * k, s1: rr(3.2, 6) * k * (1.3 - 0.65 * f), c: soil.map((c) => c * w), a: rr(0.75, 0.97), drag: 0.62, lift: -8.6, hard: 1, swirl: 0.7 }); }
    }
    // столб: чёрное ядро и бурая пыль вокруг, снизу подпитывается ещё пару секунд; вихрь закручивает верх в гриб
    for (let i = N(96); i > 0; i--) { const q = Math.random(), a = rr(0, 6.28), e = Math.sqrt(Math.random()) * 5 * k, dark = Math.random() < 0.45, w = (dark ? rr(0.03, 0.075) : rr(0.09, 0.19)) * (0.8 + q * 0.7), up = rr(2, 31) * q0 * (1 - q * 0.3); this.add(x + Math.cos(a) * e, g + rr(0, 1.5), z + Math.sin(a) * e, Math.cos(a) * rr(0, 3.5), up, Math.sin(a) * rr(0, 3.5), { wait: q * q * 2.6, life: rr(9, 21), s0: rr(1.4, 2.8) * k, s1: rr(6, 12.5) * k, c: [w * 1.12, w, w * 0.86], a: rr(0.66, 0.92), t: q < 0.3 ? 0.9 : 0, cool: 1.5, keep: true, drag: 0.72, lift: rr(0.3, 1), swirl: 2.4, hard: i % 4, roll: i % 3 }); }
    this.ring(x, g + 4 * k, z, 10 * k, 17 * q0, 0.42);
    // вал пыли бежит по двору
    const n = N(open ? 76 : 58); for (let i = 0; i < n; i++) { const a = (i / n) * 6.28 + r() * 0.2, s = rr(20, 66) * k, w = rr(0.28, 0.42) * (open && MOOD.season === 2 ? 1.75 : 1); this.add(x + Math.cos(a) * 1.5, rr(0.3, 1.6), z + Math.sin(a) * 1.5, Math.cos(a) * s, rr(0.2, 3.5), Math.sin(a) * s, { life: rr(6, 15), s0: rr(0.9, 1.8), s1: rr(3.2, 7.2) * k, c: [w, w * 0.92, w * 0.80], a: rr(0.26, 0.5), keep: i % 2, drag: 1.45, lift: 0.04, swirl: 1.6, hard: i % 3 === 0 }); }
    // дымка, которая долго не оседает
    for (let i = N(16); i > 0; i--) { const a = rr(0, 6.28), d = rr(3, 20) * k, w = rr(0.36, 0.44); this.add(x + Math.cos(a) * d, rr(1, 7), z + Math.sin(a) * d, r() * 1.2, rr(0, 0.25), r() * 1.2, { wait: rr(1, 4), life: rr(20, 34), s0: 5, s1: rr(9, 14), c: [w, w * 0.93, w * 0.82], a: 0.10, drag: 0.5, lift: 0, swirl: 0.6, spin: 0.15 }); }
    this.sparks(x, y, z, N(150), { speed: 46 * k, size: 0.035, life: 2.2, cool: 0.8 });
    this.vol.column(x, low ? 0 : y, z, 2.9 * k, this.rise || 27 * k, 1, [0.062, 0.056, 0.05], 1, 0.8);
  },
};

const MAXQ = 640;

/** Языки пламени: вертикальные лоскуты, шум внутри шейдера. */
export class Tongues {
  constructor(fx) {
    const U = fx.uniforms, g = new THREE.InstancedBufferGeometry(); this.n = 0; this.uT = { value: 0 }; this.uGain = { value: 1 };
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    this.at = ['aP', 'aH'].map((n) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(MAXQ * 4), 4); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, a); return a; });
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { uT: this.uT, uGain: this.uGain, uDepth: U.uDepth, uNF: U.uNF, uRes: U.uRes }, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, premultipliedAlpha: true,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: /* glsl */`
        attribute vec4 aP, aH; varying vec2 q; varying vec3 h; varying float vZ;
        void main(){ q=position.xy; h=aH.yzw; vec3 r=normalize(vec3(viewMatrix[0].x,0.,viewMatrix[2].x)); vec3 up=normalize(vec3(0.,1.,0.)+vec3(viewMatrix[0].y,viewMatrix[1].y,viewMatrix[2].y)*.45);
          vec3 w=aP.xyz+r*q.x*aP.w+up*q.y*aH.x; vec4 mv=viewMatrix*vec4(w,1.); vZ=-mv.z; gl_Position=projectionMatrix*mv; }`,
      fragmentShader: /* glsl */`
        varying vec2 q; varying vec3 h; varying float vZ; uniform float uT, uGain; uniform sampler2D uDepth; uniform vec2 uNF, uRes;
        float hh(vec2 p){ vec3 a=fract(vec3(p.xyx)*.1031); a+=dot(a,a.yzx+33.33); return fract((a.x+a.y)*a.z); }
        float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hh(i),hh(i+vec2(1,0)),f.x),mix(hh(i+vec2(0,1)),hh(i+vec2(1,1)),f.x),f.y); }
        float fbm(vec2 p){ return n(p)*.5+n(p*2.07+3.)*.28+n(p*4.3+9.)*.15+n(p*8.9)*.07; }
        void main(){
          float z=texture2D(uDepth, gl_FragCoord.xy/uRes).x, sz=uNF.x*uNF.y/(uNF.y-z*(uNF.y-uNF.x));
          float soft=clamp((sz-vZ)/.22+.25,0.,1.)*smoothstep(.12,.7,vZ); if(soft<=0.) discard;
          float t=uT*(.80+.3*fract(h.x*7.7)), s=h.x*61.;
          float big=fbm(vec2(q.x*1.15+s, q.y*1.5-t*1.25)), fine=fbm(vec2(q.x*3.1-s, q.y*3.0-t*2.6));
          float sway=(big-.5)*1.25*q.y+(fine-.5)*.42*sqrt(q.y)+sin(t*1.7+s)*.10*q.y;
          float x=q.x*1.12+sway, w=mix(.80,.10,pow(q.y,.9))*(.45+.95*big);
          float f=(1.-abs(x)/max(w,.02))*.75+(fine-.5)*1.9-q.y*.55+.20;           // тело языка с отрывающимися клочьями
          f*=smoothstep(1.,.72,abs(q.x))*smoothstep(1.,.80,q.y)*smoothstep(-.01,.05,q.y);
          float i=clamp(f*1.25,0.,1.); if(i<.02) discard; i*=soft;
          float heat=clamp(i*1.15-q.y*.38,0.,1.);
          vec3 c=mix(vec3(.85,.10,.010),vec3(1.,.33,.045),smoothstep(.05,.40,heat)); c=mix(c,vec3(1.,.66,.20),smoothstep(.38,.78,heat)); c=mix(c,vec3(1.,.86,.50),smoothstep(.86,1.05,heat));
          c*=(.50+2.1*heat*heat)*h.y*smoothstep(0.,.25,i);
          gl_FragColor=vec4(c*i*uGain, i*.55*h.y);
        }`,
    })); this.mesh.frustumCulled = false; this.mesh.renderOrder = 2; g.instanceCount = 0; fx.scene.add(this.mesh);
  }
  begin() { this.n = 0; }
  /** Основание, полуширина, высота, зерно, яркость. */
  put(x, y, z, w, h, seed, k) { if (this.n >= MAXQ || h < 0.05) return; const o = this.n++ * 4, [P, H] = this.at.map((a) => a.array); P[o] = x; P[o + 1] = y; P[o + 2] = z; P[o + 3] = w; H[o] = h; H[o + 1] = seed; H[o + 2] = clamp(k, 0, 1); H[o + 3] = 0; }
  end() { this.mesh.geometry.instanceCount = this.n; if (this.n) for (const a of this.at) { a.clearUpdateRanges(); a.addUpdateRange(0, this.n * 4); a.needsUpdate = true; } }
}
