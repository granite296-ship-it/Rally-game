// Дым, пыль, огонь и искры. Спрайты клубов заранее «отрендерены» ray-march'ем объёмного шума
// с шести направлений света, поэтому дым объёмный и правильно освещён солнцем.

import * as THREE from 'three';
import { SUN_DIR, SUN_COLOR } from './sky.js';
import { clamp, lerp } from '../core/math.js';

const GRID = 4;

const PUFF = /* glsl */`
precision highp float; in vec2 vUv; out vec4 o; uniform float uSide;
float h(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float n(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z); }
float fbm(vec3 p){ float s=0.,a=.5; for(int i=0;i<5;i++){ s+=a*n(p); p=p*2.03+1.7; a*=.5; } return s; }
float D(vec3 p, vec3 sd){ float r=length(p); if(r>1.) return 0.; float b=fbm(p*2.1+sd)+.35*fbm(p*5.+sd); return clamp((b*1.35-.18-r*1.02)*5.,0.,1.); }
void main(){
  vec2 g=vUv*${GRID}.; vec2 c=floor(g), f=(fract(g)*2.-1.)*1.04; vec3 sd=vec3(c.x*17.3,c.y*9.1,c.x*3.7+c.y*29.);
  float T=1.; vec3 L=vec3(0.); const int N=34; float dz=2./float(N);
  for(int i=0;i<N;i++){ vec3 p=vec3(f,1.-(float(i)+.5)*dz); float d=D(p,sd); if(d<.01) continue;
    vec3 sh=vec3(0.); for(int k=1;k<=5;k++){ float s=float(k)*float(k)*.028+.03; sh.x+=D(p+vec3(uSide*s,0,0),sd)*s; sh.y+=D(p+vec3(0,uSide*s,0),sd)*s; sh.z+=D(p+vec3(0,0,uSide*s),sd)*s; }
    float a=1.-exp(-d*dz*7.5); L+=T*a*exp(-sh*3.6); T*=1.-a; if(T<.01) break; }
  float al=1.-T; float e=smoothstep(1.,.86,length(f)); o=vec4(al>0.?L/al:vec3(0.),al*e);
}`;

export function bakePuffs(renderer, size, into) {
  const mk = () => new THREE.WebGLRenderTarget(size, size, { depthBuffer: false, type: THREE.UnsignedByteType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const mat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: { uSide: { value: 1 } }, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
    vertexShader: 'in vec3 position; in vec2 uv; out vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }', fragmentShader: PUFF });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat), s = new THREE.Scene(), cam = new THREE.Camera();
  quad.frustumCulled = false; s.add(quad);
  const out = [1, -1].map((side, i) => { const rt = into ? into[i] : mk(); rt.setSize(size, size); mat.uniforms.uSide.value = side; renderer.setRenderTarget(rt); renderer.render(s, cam); return rt; });
  renderer.setRenderTarget(null);
  mat.dispose(); quad.geometry.dispose();
  return out;
}

export class Particles {
  constructor(renderer, capacity, puffSize) {
    this.cap = this.limit = capacity; this.n = 0; this.mult = 1; this.renderer = renderer; this.puffSize = puffSize;
    this.probe = null; this.turn = 0; // probe(x,y,z) — сколько неба видно из точки
    const F = (k) => new Float32Array(capacity * k);
    this.p = F(3); this.v = F(3); this.life = F(1); this.max = F(1); this.s0 = F(1); this.s1 = F(1); this.rot = F(1); this.rv = F(1);
    this.col = F(3); this.alpha = F(1); this.temp = F(1); this.cool = F(1); this.drag = F(1); this.lift = F(1); this.tile = F(1); this.kind = new Uint8Array(capacity); this.vis = F(1); this.vent = F(1); this.top = F(1); this.dustK = 0.35;
    this.order = new Uint32Array(capacity); this.depth = F(1);
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    this.a = [['aPos', 4], ['aCol', 4], ['aMisc', 4], ['aVel', 4]].map(([n, k]) => { const at = new THREE.InstancedBufferAttribute(F(k), k); at.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, at); return at; });
    const [t0, t1] = (this.puffs = bakePuffs(renderer, puffSize)).map((rt) => rt.texture);
    this.uniforms = { uSh: { value: null }, uShM: { value: new THREE.Matrix4() }, uShOn: { value: 0 }, uA: { value: t0 }, uB: { value: t1 }, uDepth: { value: null }, uNF: { value: new THREE.Vector2(0.05, 1500) }, uRes: { value: new THREE.Vector2(1, 1) }, uSun: { value: new THREE.Vector3() }, uSunC: { value: new THREE.Color(SUN_COLOR).multiplyScalar(2.5) }, uAmb: { value: new THREE.Color(0.47, 0.52, 0.58) }, uFog: { value: new THREE.Color(0.60, 0.625, 0.64) }, uBoom: { value: new THREE.Vector4(0, 0, 0, 0) }, uFire: { value: [0, 1, 2].map(() => new THREE.Vector4()) }, uCam: { value: new THREE.Vector3() } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthTest: false, depthWrite: false, premultipliedAlpha: true, toneMapped: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation,
      vertexShader: /* glsl */`
        attribute vec4 aPos, aCol, aMisc; attribute vec4 aVel; varying vec2 vQ, vT; varying vec2 vSh; uniform sampler2DShadow uSh; uniform mat4 uShM; uniform float uShOn; varying vec4 vC; varying float vTemp, vZ, vSoft, vSpark; varying vec3 vL; varying vec3 vWp; uniform vec3 uSun;
        float sun(vec3 w){ vec3 s=(uShM*vec4(w,1.)).xyz; if(any(lessThan(s,vec3(0.)))||any(greaterThan(s,vec3(1.)))) return 1.; return texture(uSh,vec3(s.xy,s.z-.0015)); }
        void main(){
          float r=aMisc.x, c=cos(r), s=sin(r); vec2 q=position.xy; vQ=q; vec2 cell=vec2(mod(aMisc.y,${GRID}.),floor(aMisc.y/${GRID}.)); vT=(cell+q*.5+.5)/${GRID}.;
          vec4 mv=viewMatrix*vec4(aPos.xyz,1.); vSpark=aMisc.w; vWp=aPos.xyz;
          if(aMisc.w>.5){ vec3 v=(viewMatrix*vec4(aVel.xyz,0.)).xyz; vec2 d=v.xy; float l=length(d); d=l>1e-4?d/l:vec2(0,1); vec2 nrm=vec2(-d.y,d.x); mv.xy+=d*q.y*(aPos.w+min(l*.014,.6))+nrm*q.x*aPos.w; }
          else mv.xy+=mat2(c,s,-s,c)*q*aPos.w;
          vC=aCol; vTemp=aMisc.z; vZ=-mv.z; vSoft=aPos.w;
          vec3 L=(viewMatrix*vec4(uSun,0.)).xyz; vL=vec3(mat2(c,-s,s,c)*L.xy,L.z);
          vSh=vec2(1.,aVel.w);
          if(uShOn>.5&&aMisc.w<.5){ // солнце по углам клуба: дым в тени дома темнеет, в просветах — лучи
            vec3 X=vec3(viewMatrix[0].x,viewMatrix[1].x,viewMatrix[2].x), Y=vec3(viewMatrix[0].y,viewMatrix[1].y,viewMatrix[2].y), e=(X*q.x+Y*q.y)*aPos.w;
            vSh.x=.25*(sun(aPos.xyz+e*.85)+sun(aPos.xyz+e*.45)+sun(aPos.xyz+e*.6+uSun*aPos.w*.6)+sun(aPos.xyz+e*.3-uSun*aPos.w*.5)); }
          gl_Position=projectionMatrix*mv;
        }`,
      fragmentShader: /* glsl */`
        varying vec2 vQ, vT; varying vec2 vSh; varying vec4 vC; varying float vTemp, vZ, vSoft, vSpark; varying vec3 vL; varying vec3 vWp;
        uniform sampler2D uA, uB, uDepth; uniform vec2 uNF, uRes; uniform vec3 uSunC, uAmb, uFog; uniform vec4 uBoom, uFire[3];
        vec3 fire(float t){ return vec3(1.,.36,.075)*pow(t,1.6)*9. + vec3(1.,.62,.24)*pow(t,4.)*16. + vec3(1.,.9,.7)*pow(t,10.)*30.; }
        void main(){
          float z=texture2D(uDepth, gl_FragCoord.xy/uRes).x; float sz=uNF.x*uNF.y/(uNF.y-z*(uNF.y-uNF.x));
          if(vSpark>.5){ if(vZ>sz) discard; float a=smoothstep(1.,.2,abs(vQ.x))*smoothstep(1.,.3,abs(vQ.y)); gl_FragColor=vec4(fire(vTemp)*a*vC.a,0.); return; }
          float soft=clamp((sz-vZ)/(vSoft*.55+.02),0.,1.)*smoothstep(.15,.9,vZ); if(soft<=0.) discard;
          vec4 a=texture2D(uA,vT), b=texture2D(uB,vT); float al=a.a*vC.a*soft; if(al<.003) discard;
          vec3 L=vL; vec3 w=L*L; float lit=(L.x>0.?a.x:b.x)*w.x+(L.y>0.?a.y:b.y)*w.y+(L.z>0.?a.z:b.z)*w.z;
          float amb=.35+.45*a.y+.2*a.z; vec3 c=vC.rgb*(uSunC*lit*vSh.x+uAmb*amb*vSh.y);
          vec3 db=uBoom.xyz-vWp; c+=vC.rgb*vec3(1.,.55,.22)*uBoom.w/(1.+dot(db,db));
          for(int i=0;i<3;i++){ vec3 df=uFire[i].xyz-vWp; c+=vC.rgb*vec3(1.,.36,.09)*uFire[i].w*6./(.5+dot(df,df)); }
          float t=vTemp*(.45+.75*a.z*a.a); vec3 e=fire(clamp(t,0.,1.05));
          float fg=1.-exp(-vZ*vZ*.0042*.0042); c=mix(c,uFog,fg);
          gl_FragColor=vec4(c*al+e*al*(1.-fg),al*mix(1.,.55,smoothstep(.2,.8,vTemp)));
        }`,
    });
    this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false;
    this.scene = new THREE.Scene(); this.scene.add(this.mesh);
    this.wind = new THREE.Vector3(0.55, 0, 0.25);
    this.lightWp = this.uniforms.uBoom.value;
  }

  add(x, y, z, vx, vy, vz, o) {
    let i = this.n;
    if (i >= this.limit) { i = Math.floor(Math.random() * this.limit); } else this.n++;
    const a = i * 3;
    this.p[a] = x; this.p[a + 1] = y; this.p[a + 2] = z; this.v[a] = vx; this.v[a + 1] = vy; this.v[a + 2] = vz;
    this.life[i] = 0; this.max[i] = o.life; this.s0[i] = o.s0; this.s1[i] = o.s1; this.rot[i] = Math.random() * 6.28; this.rv[i] = (Math.random() - 0.5) * (o.spin ?? 0.5);
    this.col[a] = o.c[0]; this.col[a + 1] = o.c[1]; this.col[a + 2] = o.c[2]; this.alpha[i] = o.a; this.temp[i] = o.t || 0; this.cool[i] = o.cool || 3; this.drag[i] = o.drag ?? 1.5; this.lift[i] = o.lift ?? 0;
    this.tile[i] = Math.floor(Math.random() * GRID * GRID); this.kind[i] = o.spark ? 1 : 0;
    this.vis[i] = this.probe ? this.probe(x, y, z) : 1; this.vent[i] = o.vent || 0; this.top[i] = o.top ?? 1e9;
  }

  update(dt, cam) {
    const { p, v } = this, w = this.wind;
    for (let i = this.n - 1; i >= 0; i--) {
      if ((this.life[i] += dt) >= this.max[i]) { this.copy(--this.n, i); continue; }
      const a = i * 3, k = Math.exp(-this.drag[i] * dt), f = this.kind[i] ? 0 : Math.min(1, this.life[i] * 0.25);
      v[a] = v[a] * k + w.x * f * dt; v[a + 2] = v[a + 2] * k + w.z * f * dt; v[a + 1] = v[a + 1] * k + (this.lift[i] + this.vent[i] * this.vis[i] ** 2) * dt;
      p[a] += v[a] * dt; p[a + 1] += v[a + 1] * dt; p[a + 2] += v[a + 2] * dt;
      if (p[a + 1] > this.top[i] && this.vis[i] < 0.62) { p[a + 1] = this.top[i]; v[a + 1] = 0; } // под потолком
      if (p[a + 1] < 0.05) { p[a + 1] = 0.05; if (this.kind[i]) { v[a + 1] *= -0.35; v[a] *= 0.6; v[a + 2] *= 0.6; } else v[a + 1] = Math.max(0, v[a + 1]); }
      this.rot[i] += this.rv[i] * dt;
    }
    if (this.probe && dt > 0) for (let i = this.turn = (this.turn + 1) % 6; i < this.n; i += 6) this.vis[i] = lerp(this.vis[i], this.probe(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]), 0.5);
    const n = this.n, cp = cam.position, e = cam.matrixWorld.elements, fx = -e[8], fy = -e[9], fz = -e[10], d = this.depth;
    for (let i = 0; i < n; i++) { this.order[i] = i; d[i] = (p[i * 3] - cp.x) * fx + (p[i * 3 + 1] - cp.y) * fy + (p[i * 3 + 2] - cp.z) * fz; }
    const ord = this.order.subarray(0, n).sort((i, j) => d[j] - d[i]);
    const [P, C, M, V] = this.a.map((x) => x.array);
    let m = 0;
    for (let q = 0; q < n; q++) {
      const i = ord[q];
      if (d[i] < -this.s1[i]) continue;
      const t = this.life[i] / this.max[i], a = i * 3, sz = lerp(this.s0[i], this.s1[i], 1 - (1 - t) * (1 - t));
      P[m * 4] = p[a]; P[m * 4 + 1] = p[a + 1]; P[m * 4 + 2] = p[a + 2]; P[m * 4 + 3] = sz;
      C[m * 4] = this.col[a]; C[m * 4 + 1] = this.col[a + 1]; C[m * 4 + 2] = this.col[a + 2];
      C[m * 4 + 3] = this.alpha[i] * (this.kind[i] ? 1 - t * t : clamp(t * 14, 0.15, 1) * (1 - t) ** 1.25);
      M[m * 4] = this.rot[i]; M[m * 4 + 1] = this.tile[i]; M[m * 4 + 2] = this.temp[i] * Math.exp(-this.life[i] * this.cool[i]); M[m * 4 + 3] = this.kind[i];
      V[m * 4] = v[a]; V[m * 4 + 1] = v[a + 1]; V[m * 4 + 2] = v[a + 2]; V[m * 4 + 3] = this.vis[i];
      m++;
    }
    for (const at of this.a) { at.clearUpdateRanges(); at.addUpdateRange(0, m * at.itemSize); at.needsUpdate = true; }
    this.mesh.geometry.instanceCount = m;
    this.visible = m > 0;
    this.uniforms.uSun.value.copy(SUN_DIR); this.uniforms.uCam.value.copy(cp); this.uniforms.uNF.value.set(cam.near, cam.far);
    this.uniforms.uBoom.value.w *= Math.exp(-dt * 9);
  }

  copy(s, d) {
    if (s === d) return;
    for (const k of ['p', 'v', 'col']) for (let j = 0; j < 3; j++) this[k][d * 3 + j] = this[k][s * 3 + j];
    for (const k of ['life', 'max', 's0', 's1', 'rot', 'rv', 'alpha', 'temp', 'cool', 'drag', 'lift', 'tile', 'kind', 'vis', 'vent', 'top']) this[k][d] = this[k][s];
  }

  setLevel({ limit, mult, puff }) {
    this.limit = Math.min(this.cap, limit); this.n = Math.min(this.n, this.limit); this.mult = mult;
    if (puff !== this.puffSize) { this.puffSize = puff; bakePuffs(this.renderer, puff, this.puffs); }
  }

  /** Тени от солнца на дыме. */
  setShadow(light) {
    const m = light.shadow.map, u = this.uniforms; u.uShOn.value = m ? 1 : 0;
    if (m) { u.uSh.value = m.depthTexture; u.uShM.value.copy(light.shadow.matrix); }
  }

  // ------------------------------------------------------------ готовые эффекты
  explosion(x, y, z, dx, dy, dz, scale = 1, smoke = 1) {
    const r = () => Math.random() - 0.5, S = scale;
    this.lightWp.set(x, y, z, 60);
    const N = (q) => Math.round(q * this.mult);
    for (let i = 0; i < N(26); i++) { // огненный шар
      const a = r(), b = r(), c = r(), l = Math.hypot(a, b, c) + 0.01, sp = (3 + Math.random() * 11) * S;
      this.add(x + a * 0.5, y + b * 0.5, z + c * 0.5, (a / l) * sp - dx * 3, (b / l) * sp + 1, (c / l) * sp - dz * 3, { life: 0.7 + Math.random() * 0.9, s0: 0.35 * S, s1: (1.2 + Math.random() * 1.1) * S, c: [0.055, 0.048, 0.043], a: 0.95, t: 1.05, cool: 4.5 + Math.random() * 4, drag: 5.5, lift: 1.6 });
    }
    smoke *= 0.3 + 0.7 * Math.min(1, this.dustK);
    for (let i = 0; i < N(20 * smoke); i++) { // чёрно-серый дым
      const a = r(), b = r(), c = r(), tone = 0.7 + Math.random() * 1.3;
      this.add(x + a * 1.2, y + b, z + c * 1.2, a * 7 - dx * 2.5, 1.2 + b * 4, c * 7 - dz * 2.5, { life: 2.4 + Math.random() * 3.4, s0: 0.7 * S, s1: (2.2 + Math.random() * 2) * S, c: [0.10 * tone, 0.095 * tone, 0.09 * tone], a: 0.46, t: 0.35, cool: 7, drag: 2.3, lift: 0.5 });
    }
    for (let i = 0; i < N(46); i++) { // искры
      const a = r(), b = r() + 0.25, c = r(), l = Math.hypot(a, b, c) + 0.01, sp = 8 + Math.random() * 26;
      this.add(x, y, z, (a / l) * sp - dx * 6, (b / l) * sp, (c / l) * sp - dz * 6, { life: 0.3 + Math.random() * 0.9, s0: 0.022, s1: 0.008, c: [1, 1, 1], a: 1, t: 1, cool: 1.5, drag: 1.6, lift: -9.8, spark: 1 });
    }
  }

  dust(x, y, z, vx, vy, vz, amount, c = [0.50, 0.475, 0.43], burst = false) {
    const D = this.dustK, q = (burst ? 9 : 4) * amount * this.mult * D; if (Math.random() > q) return;
    const n = clamp(Math.round(q), 1, 40);
    for (let i = 0; i < n; i++) {
      const s = Math.sqrt(amount), a = Math.random() - 0.5, b = Math.random() - 0.5, d = Math.random() - 0.5, k = burst ? 6 : 2.2, tone = 0.8 + Math.random() * 0.35;
      this.add(x + a * s * 1.3, y + b * s * 0.8, z + d * s * 1.3, vx + a * k, vy + b * k * 0.6 + 0.2, vz + d * k, { life: (1.6 + Math.random() * 3.2) * (0.6 + D * 0.6), s0: 0.3 * s + 0.12, s1: (1.1 + Math.random() * 1.5) * s + 0.4, c: c.map((q) => q * tone), a: (0.24 + 0.18 * Math.random()) * (0.6 + D * 0.5), drag: 1.7, lift: -0.03 });
    }
  }

  clear() { this.n = 0; }

  /** Сноп искр: проводка, удар металла, кумулятивная струя. */
  sparks(x, y, z, n, { dir = [0, 0, 0], speed = 7, spread = 1, temp = 1, size = 0.014, life = 1, cool = 1.6 } = {}) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() - 0.5, b = Math.random() - 0.5, c = Math.random() - 0.5, l = Math.hypot(a, b, c) + 0.01, s = speed * (0.25 + Math.random()), k = spread / l;
      this.add(x, y, z, (dir[0] + a * k) * s, (dir[1] + b * k) * s, (dir[2] + c * k) * s, { life: life * (0.3 + Math.random() * 0.9), s0: size, s1: size * 0.35, c: [1, 1, 1], a: 1, t: temp, cool, drag: 1.1, lift: -9.8, spark: 1 });
    }
  }

  /** Вода из перебитой батареи. */
  water(x, y, z, d, k) {
    for (let i = 0; i < 2; i++) this.add(x, y, z, d[0] * 2.4 * k + (Math.random() - 0.5) * 0.9, 1.1 * k + Math.random() * 0.8, d[1] * 2.4 * k + (Math.random() - 0.5) * 0.9, { life: 0.75 + Math.random() * 0.4, s0: 0.03, s1: 0.13, c: [0.42, 0.47, 0.50], a: 0.34, drag: 0.5, lift: -8.5 });
  }

  /** Термобарический боеприпас: сначала облако аэрозоля, потом объёмная вспышка. */
  cloud(x, y, z, S) {
    for (let i = 0; i < Math.round(20 * this.mult); i++) { const a = Math.random() - 0.5, b = Math.random() - 0.5, c = Math.random() - 0.5; this.add(x, y, z, a * 46 * S, b * 26 * S, c * 46 * S, { life: 0.34, s0: 0.5 * S, s1: 1.7 * S, c: [0.52, 0.50, 0.46], a: 0.5, drag: 12 }); }
  }
  fireball(x, y, z, S) {
    const r = () => Math.random() - 0.5, N = (q) => Math.round(q * this.mult);
    this.lightWp.set(x, y, z, 130);
    for (let i = 0; i < N(54); i++) {
      const a = r(), b = r() * 0.8 + 0.1, c = r(), l = Math.hypot(a, b, c) + 0.01, sp = (5 + Math.random() * 17) * S, q = Math.random() * 1.5 * S;
      this.add(x + (a / l) * q, y + (b / l) * q, z + (c / l) * q, (a / l) * sp, (b / l) * sp + 1.5, (c / l) * sp, { life: 1 + Math.random() * 1.5, s0: 0.7 * S, s1: (2 + Math.random() * 1.9) * S, c: [0.045, 0.038, 0.033], a: 0.96, t: 1.1, cool: 1.9 + Math.random() * 2.2, drag: 5, lift: 2.6 });
    }
    for (let i = 0; i < N(20); i++) { const a = r(), b = r(), c = r(), t = 0.6 + Math.random(); this.add(x + a * 3 * S, y + b * 2 * S, z + c * 3 * S, a * 6, 2 + b * 3, c * 6, { life: 3.5 + Math.random() * 4, s0: 1.1 * S, s1: (2.8 + Math.random() * 2) * S, c: [0.06 * t, 0.055 * t, 0.05 * t], a: 0.5, t: 0.5, cool: 3.5, drag: 1.7, lift: 0.9 }); }
    this.sparks(x, y, z, N(70), { speed: 26 * S, size: 0.022, life: 1.6, cool: 1 });
  }

  trail(x, y, z, vx, vy, vz, hot) {
    this.add(x, y, z, vx + (Math.random() - 0.5) * 0.7, vy + (Math.random() - 0.5) * 0.7, vz + (Math.random() - 0.5) * 0.7, { life: 1.6 + Math.random() * 2, s0: 0.09, s1: 0.55 + Math.random() * 0.5, c: [0.62, 0.61, 0.59], a: 0.34, t: hot ? 0.8 : 0, cool: 22, drag: 2.5, lift: 0.1 });
  }

  backblast(p, d) {
    for (let i = 0; i < 34; i++) {
      const s = 5 + Math.random() * 20, j = 0.16;
      this.add(p.x, p.y, p.z, (-d.x + (Math.random() - 0.5) * j * 3) * s, (-d.y + (Math.random() - 0.5) * j * 3) * s, (-d.z + (Math.random() - 0.5) * j * 3) * s, { life: 1.4 + Math.random() * 2.6, s0: 0.14, s1: 1 + Math.random() * 1.3, c: [0.55, 0.54, 0.52], a: 0.42, t: i < 12 ? 1 : 0, cool: 16, drag: 4.5, lift: 0.25 });
    }
    for (let i = 0; i < 10; i++) { const s = 2 + Math.random() * 5; this.add(p.x + d.x * 1.2, p.y + d.y * 1.2, p.z + d.z * 1.2, d.x * s + (Math.random() - 0.5) * 2, d.y * s + (Math.random() - 0.5) * 2, d.z * s + (Math.random() - 0.5) * 2, { life: 0.9 + Math.random(), s0: 0.1, s1: 0.7, c: [0.6, 0.59, 0.57], a: 0.3, t: 0.7, cool: 24, drag: 4, lift: 0.2 }); }
  }
}
