// Дым, пыль, огонь и искры. Спрайты клубов заранее «отрендерены» ray-march'ем объёмного шума
// с шести направлений света, поэтому дым объёмный и правильно освещён солнцем.

import * as THREE from 'three';
import { SUN_DIR, SUN_COLOR, MOOD } from './mood.js';
import { FLAT } from './flat.js';
import { clamp, lerp } from '../core/math.js';

const GRID = 4;

const PUFF = /* glsl */`
precision highp float; in vec2 vUv; out vec4 o; uniform float uSide;
float h(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float n(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z); }
float fbm(vec3 p){ float s=0.,a=.5; for(int i=0;i<5;i++){ s+=a*n(p); p=p*2.03+1.7; a*=.5; } return s; }
float bl(vec3 p){ float s=0.,a=.56; for(int i=0;i<5;i++){ s+=a*abs(2.*n(p)-1.); p=p*2.07+2.3; a*=.5; } return s; } // округлые бугры с острыми складками между ними
float D(vec3 p, vec3 sd){ float r=length(p); if(r>1.) return 0.; if(sd.z>500.) return clamp((.47+1.15*bl(p*1.55+sd)-.22*(1.-r)-r)*11.,0.,1.); float b=fbm(p*2.1+sd)+.35*fbm(p*5.+sd); return clamp((b*1.35-.18-r*1.02)*5.,0.,1.); }
void main(){
  vec2 g=vUv*${GRID}.; vec2 c=floor(g), f=(fract(g)*2.-1.)*1.04; vec3 sd=vec3(c.x*17.3,c.y*9.1,c.x*3.7+c.y*29.+(c.y>1.5?600.:0.)); bool hard=c.y>1.5;
  float T=1.; vec3 L=vec3(0.); const int N=34; float dz=2./float(N);
  for(int i=0;i<N;i++){ vec3 p=vec3(f,1.-(float(i)+.5)*dz); float d=D(p,sd); if(d<.01) continue;
    vec3 sh=vec3(0.); for(int k=1;k<=5;k++){ float s=float(k)*float(k)*.028+.03; sh.x+=D(p+vec3(uSide*s,0,0),sd)*s; sh.y+=D(p+vec3(0,uSide*s,0),sd)*s; sh.z+=D(p+vec3(0,0,uSide*s),sd)*s; }
    float a=1.-exp(-d*dz*(hard?6.5:7.5)); L+=T*a*exp(-sh*(hard?4.6:3.6)); T*=1.-a; if(T<.01) break; }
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

// Грубая сетка плотности: по ней клубы затеняют друг друга, поэтому густой дым снизу тёмный, а сверху светлый
const GX = 30, GY = 18, GZ = 30, CELL = 2.4;
const BINS = 1024, FIELDS = ['life', 'max', 's0', 's1', 'rot', 'rv', 'alpha', 'temp', 'cool', 'drag', 'lift', 'tile', 'kind', 'vis', 'vent', 'top', 'sh', 'ao', 'swirl', 'keep', 'rank', 'rolls', 'leg', 'jet'];

const quadGeo = (cap, attrs) => {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = 0;
  return [g, attrs.map((n) => { const at = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); at.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, at); return at; })];
};
const BLEND = { transparent: true, depthTest: false, depthWrite: false, premultipliedAlpha: true, toneMapped: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation };
const HEAT = 'vec3 fire(float t){ return vec3(1.,.36,.075)*pow(t,1.6)*9. + vec3(1.,.62,.24)*pow(t,4.)*16. + vec3(1.,.9,.7)*pow(t,10.)*30.; }';

export class Particles {
  constructor(renderer, capacity, puffSize) {
    this.cap = this.limit = capacity; this.n = 0; this.mult = this.base = 1; this.renderer = renderer; this.puffSize = puffSize;
    this.probe = null; this.fill = 10; this.thin = 1; this.cover = 0; this.turn = 0; this.time = 0; // probe(x,y,z) — сколько неба видно из точки
    const F = (k) => new Float32Array(capacity * k);
    this.p = F(3); this.v = F(3); this.col = F(3); for (const k of FIELDS) this[k] = F(1); this.kind = new Uint8Array(capacity); this.dustK = 0.35; this.way = new Array(capacity).fill(null);
    this.order = new Uint32Array(capacity); this.depth = F(1); this.bin = new Uint16Array(capacity); this.head = new Uint32Array(BINS + 1);
    this.grid = new Float32Array(GX * GY * GZ); this.g0 = [0, 0, 0];
    const [g, a] = quadGeo(capacity, ['aPos', 'aCol', 'aMisc', 'aExt']), [gf, af] = quadGeo(capacity, ['aPos', 'aCol', 'aMisc', 'aExt']), SPARKS = this.maxSparks = Math.min(1600, capacity), [gs, as] = quadGeo(SPARKS, ['aPos', 'aVel']); this.a = a; this.af = af; this.as = as;
    const [t0, t1] = (this.puffs = bakePuffs(renderer, puffSize)).map((rt) => rt.texture);
    this.uniforms = { uSh: { value: null }, uShM: { value: new THREE.Matrix4() }, uShOn: { value: 0 }, uA: { value: t0 }, uB: { value: t1 }, uDepth: { value: null }, uNF: { value: new THREE.Vector2(0.05, 1500) }, uRes: { value: new THREE.Vector2(1, 1) }, uSun: { value: new THREE.Vector3() }, uSunC: { value: new THREE.Color(SUN_COLOR).multiplyScalar(2.5) }, uAmb: { value: new THREE.Color(0.47, 0.52, 0.58) }, uFog: { value: new THREE.Color(0.60, 0.625, 0.64) }, uFogD: { value: 0.0042 }, uBoom: { value: new THREE.Vector4(0, 0, 0, 0) }, uFire: { value: [0, 1, 2].map(() => new THREE.Vector4()) }, uCam: { value: new THREE.Vector3() } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms, ...BLEND,
      vertexShader: /* glsl */`
        attribute vec4 aPos, aCol, aMisc, aExt; varying vec2 vQ, vT, vSh; uniform sampler2DShadow uSh; uniform mat4 uShM; uniform float uShOn; varying vec4 vC; varying float vTemp, vZ, vSoft, vAge; flat varying vec2 vCell; varying vec3 vL; varying vec3 vWp; uniform vec3 uSun;
        float sun(vec3 w){ vec3 s=(uShM*vec4(w,1.)).xyz; if(any(lessThan(s,vec3(0.)))||any(greaterThan(s,vec3(1.)))) return 1.; return texture(uSh,vec3(s.xy,s.z-.0015)); }
        void main(){
          float r=aMisc.x, c=cos(r), s=sin(r); vec2 q=position.xy; vQ=q;  vec2 cell=vec2(mod(aMisc.y,${GRID}.),floor(aMisc.y/${GRID}.)); vT=q*.5+.5; vCell=cell;
          vec4 mv=viewMatrix*vec4(aPos.xyz,1.); vWp=aPos.xyz; mv.xy+=mat2(c,s,-s,c)*(q*vec2(1.+aExt.w,1.))*aPos.w;
          vC=aCol; vTemp=aMisc.z; vZ=-mv.z; vSoft=aPos.w; vAge=aExt.x;
          vec3 L=(viewMatrix*vec4(uSun,0.)).xyz; vL=vec3(mat2(c,-s,s,c)*L.xy,L.z);
          vSh=vec2(1.,aMisc.w*aExt.z);
          if(uShOn>.5){ // солнце по углам клуба: дым в тени дома темнеет, в просветах — лучи
            vec3 X=vec3(viewMatrix[0].x,viewMatrix[1].x,viewMatrix[2].x), Y=vec3(viewMatrix[0].y,viewMatrix[1].y,viewMatrix[2].y), e=(X*q.x+Y*q.y)*aPos.w;
            vSh.x=.333*(sun(aPos.xyz+e*.85)+sun(aPos.xyz+e*.5+uSun*aPos.w*.5)+sun(aPos.xyz+e*.3-uSun*aPos.w*.5)); }
          vSh.x*=aExt.y; gl_Position=projectionMatrix*mv;
        }`,
      fragmentShader: /* glsl */`
        varying vec2 vQ, vT, vSh; varying vec4 vC; varying float vTemp, vZ, vSoft, vAge; flat varying vec2 vCell; varying vec3 vL; varying vec3 vWp;
        uniform sampler2D uA, uB, uDepth; uniform vec2 uNF, uRes; uniform vec3 uSunC, uAmb, uFog; uniform float uFogD; uniform vec4 uBoom, uFire[3];
        ${HEAT}
        float hn(vec2 p){ p=fract(p*vec2(.1031,.1030)); p+=dot(p,p.yx+33.33); return fract((p.x+p.y)*p.x*7.); } float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hn(i),hn(i+vec2(1,0)),f.x),mix(hn(i+vec2(0,1)),hn(i+vec2(1,1)),f.x),f.y); }
        void main(){
          float z=texture2D(uDepth, gl_FragCoord.xy/uRes).x; float sz=uNF.x*uNF.y/(uNF.y-z*(uNF.y-uNF.x));
          float soft=clamp((sz-vZ)/(vSoft*.55+.02),0.,1.)*smoothstep(.15,.9+min(vSoft*.5,2.),vZ); if(soft<=0.) discard;
          vec2 fq=vec2(.5)+vQ*.22+vec2(.12*sin(vAge*4.+vCell.x*2.),.12*cos(vAge*3.3+vCell.y*3.+vCell.x)); vec2 fl=texture2D(uA,(vec2(1.,0.)+fq)/${GRID}.).xy-.38;
          vec2 tc=(vCell+clamp(vT+fl*(.05+.30*vAge)*max(0.,1.-dot(vQ,vQ)),.012,.988))/${GRID}.; vec4 a=texture2D(uA,tc); vec2 np=vQ*2.6+vCell*17.3; float nz=vn(np)*.6+vn(np*2.7+4.)*.4, hd=step(1.5,vCell.y), er=max(.015,vAge*vAge*.72+(nz-.5)*(.34+.25*vAge)), al=smoothstep(er,er+mix(.30+.42*(1.-vAge),.34+.62*min(1.,vAge*1.6),hd),a.a)*vC.a*soft; if(al<.003) discard; // клуб не гаснет разом, а рвётся на клочья
          vec4 b=texture2D(uB,tc); vec3 L=vL; vec3 w=L*L; float lit=(L.x>0.?a.x:b.x)*w.x+(L.y>0.?a.y:b.y)*w.y+(L.z>0.?a.z:b.z)*w.z;
          float amb=.35+.45*a.y+.2*a.z; vec3 c=vC.rgb*(uSunC*lit*vSh.x+uAmb*amb*vSh.y);
          c+=vC.rgb*uSunC*vSh.x*(1.-a.a)*.55*pow(max(-L.z,0.),3.); // против солнца края просвечивают
          vec3 db=uBoom.xyz-vWp; c+=vC.rgb*vec3(1.,.55,.22)*uBoom.w/(1.+dot(db,db));
          for(int i=0;i<3;i++){ vec3 df=uFire[i].xyz-vWp; c+=vC.rgb*vec3(1.,.36,.09)*uFire[i].w*6./(.5+dot(df,df)); }
          vec3 e=vec3(0.); if(vTemp>.02){ float t=vTemp*mix(.38+.80*a.z*a.a,.16+1.15*pow(1.-a.z,1.4),smoothstep(.95,.5,vTemp))*mix(1.,.45+1.1*nz,smoothstep(1.02,.55,vTemp)); // остывая, светится уже только из складок
            e=fire(clamp(t,0.,1.05))*smoothstep(.06,.30,t); // остывает пятнами: сажа проступает сквозь пламя
          }
          float fg=1.-exp(-vZ*vZ*uFogD*uFogD); c=mix(c,uFog,fg);
          gl_FragColor=vec4(c*al+e*al*(1.-fg),al*mix(1.,.55,smoothstep(.2,.8,vTemp)));
        }`,
    });
    this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false; this.scene = new THREE.Scene(); this.scene.add(this.mesh); this.front = new THREE.Mesh(gf, mat); this.front.frustumCulled = false; this.front.renderOrder = 2; this.scene.add(this.front); // дым перед огненным шаром рисуется после него
    // искры тонкие: рисуются отдельно, в полном разрешении
    this.sparkU = { uDepth: { value: null }, uRes: { value: new THREE.Vector2(1, 1) }, uNF: this.uniforms.uNF };
    this.sparkMesh = new THREE.Mesh(gs, new THREE.ShaderMaterial({ uniforms: this.sparkU, ...BLEND,
      vertexShader: /* glsl */`attribute vec4 aPos, aVel; varying vec2 vQ; varying float vZ, vT;
        void main(){ vec2 q=position.xy; vQ=q; vT=aVel.w; vec4 mv=viewMatrix*vec4(aPos.xyz,1.); vec2 d=(viewMatrix*vec4(aVel.xyz,0.)).xy; float l=length(d); d=l>1e-4?d/l:vec2(0,1);
          float w=max(aPos.w,-mv.z*.0011); mv.xy+=d*q.y*(w+min(l*.014,.6))+vec2(-d.y,d.x)*q.x*w; vZ=-mv.z; gl_Position=projectionMatrix*mv; }`,
      fragmentShader: /* glsl */`varying vec2 vQ; varying float vZ, vT; uniform sampler2D uDepth; uniform vec2 uNF, uRes; ${HEAT}
        void main(){ float z=texture2D(uDepth, gl_FragCoord.xy/uRes).x; if(vZ>uNF.x*uNF.y/(uNF.y-z*(uNF.y-uNF.x))) discard; float a=smoothstep(1.,.2,abs(vQ.x))*smoothstep(1.,.3,abs(vQ.y)); gl_FragColor=vec4(fire(vT)*a,0.); }` }));
    this.sparkMesh.frustumCulled = false; this.sparkScene = new THREE.Scene(); this.sparkScene.add(this.sparkMesh); this.sparking = false;
    this.wind = new THREE.Vector3(0.55, 0, 0.25); this.rings = [];
    this.lightWp = this.uniforms.uBoom.value;
  }

  add(x, y, z, vx, vy, vz, o) {
    let i = this.n;
    if (i >= this.limit) { // места нет: уступает тот, кто почти растаял; столб от бомбы (keep) мелкой пыли не уступает
      let top = -9; for (let k = 0; k < 7; k++) { const j = Math.floor(Math.random() * this.limit), q = this.life[j] / this.max[j] - this.keep[j] * 0.7; if (q > top) { top = q; i = j; } }
    } else this.n++;
    const a = i * 3;
    this.p[a] = x; this.p[a + 1] = y; this.p[a + 2] = z; this.v[a] = vx; this.v[a + 1] = vy; this.v[a + 2] = vz;
    this.life[i] = -(o.wait || 0); this.max[i] = o.life; this.s0[i] = o.s0; this.s1[i] = o.s1; this.rank[i] = Math.random(); this.rot[i] = Math.random() * 6.28; this.rv[i] = (Math.random() - 0.5) * (o.spin ?? 0.5);
    this.col[a] = o.c[0]; this.col[a + 1] = o.c[1]; this.col[a + 2] = o.c[2]; this.alpha[i] = o.a; this.temp[i] = o.t || 0; this.cool[i] = o.cool || 3; this.drag[i] = o.drag ?? 1.5; this.lift[i] = o.lift ?? 0;
    this.tile[i] = Math.floor(Math.random() * 8) + (o.hard ? 8 : 0); this.kind[i] = o.spark ? 1 : 0; this.swirl[i] = o.swirl ?? 1; this.keep[i] = o.keep ? 1 : 0; this.rolls[i] = o.roll ? 1 : 0; this.sh[i] = this.ao[i] = 1;
    this.vis[i] = this.probe ? this.probe(x, y, z) : 1; this.vent[i] = o.vent || 0; this.top[i] = o.top ?? 1e9; this.way[i] = o.way || null; this.leg[i] = 0; this.jet[i] = o.jet || 0;
  }

  update(dt, cam) {
    const { p, v, life, max, kind, drag, lift, vent, vis, top, rot, rv, swirl, s0, s1, alpha, keep, rank, jet } = this, w = this.wind, T = (this.time += dt), third = (this.turn + 1) % 3;
    const rings = this.rings; for (let i = rings.length - 1; i >= 0; i--) { const r = rings[i]; r.x += w.x * dt; r.z += w.z * dt; r.y += r.U * dt; r.R += r.U * 0.17 * dt; r.U *= Math.exp(-dt * r.k); if (r.U < 0.9) rings.splice(i, 1); }
    for (let i = this.n - 1; i >= 0; i--) {
      if ((life[i] += dt) >= max[i]) { this.copy(--this.n, i); continue; }
      if (life[i] < 0) continue; // ещё не родилась
      const a = i * 3, k = Math.exp(-drag[i] * dt), spark = kind[i], f = spark ? 0 : Math.min(1, life[i] * 0.25);
      if (!spark && i % 3 === third) { // вихри: без них дым расплывается ровными шарами
        const q = swirl[i] * dt * 3.6, x = p[a] * 0.55, y = p[a + 1] * 0.55, z = p[a + 2] * 0.55;
        v[a] += (Math.sin(y * 1.3 + T * 0.9) + Math.cos(z * 1.7 - T * 0.6)) * q; v[a + 1] += (Math.sin(z * 1.1 + T * 0.7) + Math.cos(x * 1.6 + T * 0.5)) * q * 0.6; v[a + 2] += (Math.sin(x * 1.4 - T * 0.8) + Math.cos(y * 1.2 + T * 0.4)) * q;
      }
      v[a] = v[a] * k + w.x * f * dt; v[a + 2] = v[a + 2] * k + w.z * f * dt; v[a + 1] = v[a + 1] * k + (lift[i] + vent[i] * vis[i] * vis[i]) * dt;
      if (rings.length && this.rolls[i]) for (const r of rings) this.roll(r, a, dt);
      if (this.way[i]) this.lead(i, a, dt);
      p[a] += v[a] * dt; p[a + 1] += v[a + 1] * dt; p[a + 2] += v[a + 2] * dt;
      if (p[a + 1] > top[i] && vis[i] < 0.62) { p[a + 1] = top[i]; v[a + 1] = 0; } // под потолком
      if (p[a + 1] < 0.05) { p[a + 1] = 0.05; if (spark) { v[a + 1] *= -0.35; v[a] *= 0.6; v[a + 2] *= 0.6; } else v[a + 1] = Math.max(0, v[a + 1]); }
      rot[i] += rv[i] * dt;
    }
    const n = this.n, cp = cam.position, e = cam.matrixWorld.elements, fx = -e[8], fy = -e[9], fz = -e[10], d = this.depth;
    if (dt > 0) this.shade(cp, fx, fz);
    // сортировка по глубине раскладкой в корзины: линейная, без сравнений
    let lo = 1e9, hi = -1e9, m = 0, ms = 0;
    const [SP, SV] = this.as.map((x) => x.array), { head, bin, order: ord, col, temp, cool, tile, sh, ao } = this;
    for (let i = 0; i < n; i++) {
      const a = i * 3, t = life[i] / max[i];
      if (t < 0) { d[i] = 1e9; continue; }
      if (kind[i]) {
        d[i] = 1e9; if (ms >= this.maxSparks) continue;
        const o = ms++ * 4; SP[o] = p[a]; SP[o + 1] = p[a + 1]; SP[o + 2] = p[a + 2]; SP[o + 3] = lerp(s0[i], s1[i], t); SV[o] = v[a]; SV[o + 1] = v[a + 1]; SV[o + 2] = v[a + 2]; SV[o + 3] = temp[i] * Math.exp(-life[i] * cool[i]) * (1 - t * t * 0.7);
        continue;
      }
      const q = d[i] = (p[a] - cp.x) * fx + (p[a + 1] - cp.y) * fy + (p[a + 2] - cp.z) * fz; if (q < -s1[i]) { d[i] = 1e9; continue; }
      if (q < lo) lo = q; if (q > hi) hi = q;
    }
    // Видеочип тонет не от числа клубов, а от закрашенной площади: вблизи каждый клуб — весь экран. Считаем, сколько раз дым
    // перекрывает экран, и если слишком много — часть клубов не рисуем, а оставшиеся делаем гуще. Общая густота та же.
    const fc = cam.projectionMatrix.elements[5], asp = cam.aspect || 1; let cover = 0;
    for (let i = 0; i < n; i += 2) if (d[i] < 1e8) { const t = life[i] / max[i], r = (s0[i] + (s1[i] - s0[i]) * (1 - (1 - t) * (1 - t))) * fc / Math.max(0.6, d[i]); cover += Math.min(1, r * 0.8) * Math.min(1, r * 0.8 / asp); }
    cover *= 2; this.cover = cover; const need = Math.min(1, this.fill / Math.max(1, cover)); this.thin += (need - this.thin) * (need < this.thin ? 0.35 : 0.03); const thin = this.thin, gain = 1 / thin;
    if (thin < 0.985) for (let i = 0; i < n; i++) if (d[i] < 1e8 && rank[i] > (keep[i] ? thin * 1.7 : thin) + 0.06) d[i] = 1e9;
    const K = (BINS - 1) / Math.max(0.01, hi - lo); head.fill(0);
    for (let i = 0; i < n; i++) if (d[i] < 1e8) head[(bin[i] = ((hi - d[i]) * K) | 0) + 1]++;
    for (let b = 0; b < BINS; b++) head[b + 1] += head[b];
    m = head[BINS];
    for (let i = 0; i < n; i++) if (d[i] < 1e8) ord[head[bin[i]]++] = i;
    const N0 = this.vol?.near, cut = N0 ? (N0.x - cp.x) * fx + (N0.y - cp.y) * fy + (N0.z - cp.z) * fz - N0.R * 0.35 : -1e9; let back = m; if (N0) { back = 0; while (back < m && d[ord[back]] > cut) back++; }
    let P, C, M, V; const take = (L) => { [P, C, M, V] = L.map((x) => x.array); }; take(this.a);
    for (let q = 0; q < m; q++) {
      if (q === back) take(this.af);
      const i = ord[q], t = life[i] / max[i], a = i * 3, o = (q < back ? q : q - back) * 4, u = 1 - t;
      P[o] = p[a]; P[o + 1] = p[a + 1]; P[o + 2] = p[a + 2]; P[o + 3] = s0[i] + (s1[i] - s0[i]) * (1 - u * u);
      const al = thin < 0.985 && !keep[i] ? (1 - Math.pow(1 - Math.min(0.98, alpha[i]), gain)) * clamp((thin + 0.06 - rank[i]) / 0.06, 0, 1) : alpha[i];
      C[o] = col[a]; C[o + 1] = col[a + 1]; C[o + 2] = col[a + 2]; C[o + 3] = al * Math.min(1, Math.max(0.15, t * 14)) * Math.min(1, u * 3.2) * (1 - t * 0.55);
      M[o] = rot[i]; M[o + 1] = tile[i]; M[o + 2] = temp[i] > 0 ? temp[i] * Math.exp(-life[i] * cool[i]) : 0; M[o + 3] = vis[i];
      V[o] = t; V[o + 1] = sh[i]; V[o + 2] = ao[i]; V[o + 3] = 0;
      if (jet[i]) { const ax = v[a] * e[0] + v[a + 1] * e[1] + v[a + 2] * e[2], ay = v[a] * e[4] + v[a + 1] * e[5] + v[a + 2] * e[6], sp = Math.hypot(ax, ay); if (sp > 0.6) M[o] = rot[i] = Math.atan2(ay, ax); V[o + 3] = Math.min(3, (sp * 0.085 * jet[i]) / P[o + 3]); }
    }
    for (const [L, c] of [[this.a, back], [this.af, m - back], [this.as, ms]]) if (c) for (const at of L) { at.clearUpdateRanges(); at.addUpdateRange(0, c * 4); at.needsUpdate = true; }
    this.mesh.geometry.instanceCount = back; this.front.geometry.instanceCount = m - back; this.sparkMesh.geometry.instanceCount = ms;
    this.visible = m > 0; this.sparking = ms > 0;
    this.uniforms.uSun.value.copy(SUN_DIR); this.uniforms.uAmb.value.setRGB(0.47, 0.52, 0.58).multiplyScalar(MOOD.light); this.uniforms.uCam.value.copy(cp); this.uniforms.uNF.value.set(cam.near, cam.far);
    this.uniforms.uBoom.value.w *= Math.exp(-dt * 15);
  }

  /** Дым в комнате: поднимается к потолку, стелется под ним к проёму, ныряет под верх окна и снаружи встаёт столбом. */
  lead(i, a, dt) {
    const { p, v } = this, w = this.way[i], L = w.pts, g = Math.min(this.leg[i], L.length - 1), last = g === L.length - 1, q = L[g], dx = q[0] - p[a], dz = q[1] - p[a + 2], l = Math.hypot(dx, dz), t = this.life[i] / this.max[i], size = this.s0[i] + (this.s1[i] - this.s0[i]) * t;
    if (l < 0.35 || (last && dx * w.out[0] + dz * w.out[1] < 0.1)) {
      if (!last) { this.leg[i]++; return; }
      const s = size; this.way[i] = null; this.top[i] = 1e9; this.vis[i] = 1; this.s0[i] = s * 0.9; this.s1[i] = 2.6 + 3.4 * this.rank[i]; this.max[i] = 9 + 9 * this.rank[i]; this.life[i] = this.max[i] * 0.05; this.drag[i] = 0.5; this.lift[i] = 1.15; this.vent[i] = 0; this.alpha[i] = Math.min(0.95, this.alpha[i] * 1.15);
      v[a] = w.out[0] * (1.1 + this.rank[i]) + v[a] * 0.2; v[a + 2] = w.out[1] * (1.1 + this.rank[i]) + v[a + 2] * 0.2; v[a + 1] = 0.9 + this.rank[i]; return;
    }
    const sp = (0.8 + 0.9 * this.rank[i]) * (last && l < 2 ? 1.5 : 1), k = 1 - Math.exp(-dt * (this.life[i] < 0.7 ? 0.6 : 2.6)), near = last ? Math.max(0, 1 - l / 1.5) : 0, y = w.top - size * 0.42 - 0.05, yy = y + (Math.min(y, w.y - size * 0.30) - y) * near;
    v[a] += (dx / l * sp - v[a]) * k; v[a + 2] += (dz / l * sp - v[a + 2]) * k; if (p[a + 1] > yy - 0.5) v[a + 1] += ((yy - p[a + 1]) * 2.2 - v[a + 1]) * (1 - Math.exp(-dt * 5));
  }

  /** Вихрь Хилла: внутри всплывающего шара дым поднимается по оси и опускается по краям — столб закручивается в гриб. */
  roll(r, a, dt) {
    const { p, v } = this, x = p[a] - r.x, h = p[a + 1] - r.y, z = p[a + 2] - r.z, q = x * x + z * z, d2 = q + h * h, R2 = r.R * r.R; if (d2 > R2 * 1.5) return;
    const g = 1.5 * r.U / R2, k = (1 - Math.exp(-dt * 4.2)) * Math.min(1, (1.5 - d2 / R2) * 1.6);
    v[a] += (g * x * h - v[a]) * k; v[a + 2] += (g * z * h - v[a + 2]) * k; v[a + 1] += (r.U * 2.5 - g * (2 * q + h * h) - v[a + 1]) * k;
  }
  ring(x, y, z, R, U, k) { if (this.rings.length > 3) this.rings.shift(); this.rings.push({ x, y, z, R, U, k }); }

  /** Плотность дыма раскладываем по сетке и для каждого клуба смотрим, сколько дыма между ним и солнцем, между ним и небом. */
  shade(cp, fx, fz) {
    const { p, n, grid: G, g0, vis, sh, ao, life, max, s0, s1, alpha, kind } = this, turn = (this.turn = (this.turn + 1) % 12) % 4;
    g0[0] = cp.x + fx * 18 - GX * CELL / 2; g0[1] = -1; g0[2] = cp.z + fz * 18 - GZ * CELL / 2;
    G.fill(0);
    for (let i = 0; i < n; i++) {
      if (kind[i] || life[i] < 0) continue;
      const a = i * 3, x = ((p[a] - g0[0]) / CELL) | 0, y = ((p[a + 1] - g0[1]) / CELL) | 0, z = ((p[a + 2] - g0[2]) / CELL) | 0; if (x < 0 || y < 0 || z < 0 || x >= GX || y >= GY || z >= GZ) continue;
      const t = life[i] / max[i], s = s0[i] + (s1[i] - s0[i]) * t; G[(z * GY + y) * GX + x] += alpha[i] * (1 - t) * Math.min(s * s, 9);
    }
    const S = SUN_DIR;
    for (let i = turn; i < n; i += 4) {
      if (kind[i]) continue; const a = i * 3; let sum = 0, up = 0;
      for (let k = 1; k <= 5; k++) { const q = k * CELL * 0.95, x = ((p[a] + S.x * q - g0[0]) / CELL) | 0, y = ((p[a + 1] + S.y * q - g0[1]) / CELL) | 0, z = ((p[a + 2] + S.z * q - g0[2]) / CELL) | 0; if (x < 0 || y < 0 || z < 0 || x >= GX || y >= GY || z >= GZ) break; sum += G[(z * GY + y) * GX + x]; }
      for (let k = 1; k <= 3; k++) { const x = ((p[a] - g0[0]) / CELL) | 0, y = ((p[a + 1] + k * CELL - g0[1]) / CELL) | 0, z = ((p[a + 2] - g0[2]) / CELL) | 0; if (x < 0 || y < 0 || z < 0 || x >= GX || y >= GY || z >= GZ) break; up += G[(z * GY + y) * GX + x]; }
      sh[i] = lerp(sh[i], 0.10 + 0.90 * Math.exp(-sum * 0.075), 0.35); ao[i] = lerp(ao[i], 0.42 + 0.58 * Math.exp(-up * 0.05), 0.35);
      if (this.probe && ((i / 4) | 0) % 3 === ((this.turn / 4) | 0)) vis[i] = lerp(vis[i], this.probe(p[a], p[a + 1], p[a + 2]), 0.6);
    }
  }

  copy(s, d) {
    if (s === d) return;
    for (let j = 0; j < 3; j++) { this.p[d * 3 + j] = this.p[s * 3 + j]; this.v[d * 3 + j] = this.v[s * 3 + j]; this.col[d * 3 + j] = this.col[s * 3 + j]; }
    for (const k of FIELDS) this[k][d] = this[k][s]; this.way[d] = this.way[s];
  }

  setLevel({ limit, mult, puff, fill = 10 }) {
    this.fill = this.fill0 = fill;
    this.limit = Math.min(this.cap, limit); this.n = Math.min(this.n, this.limit); this.mult = this.base = mult;
    if (puff !== this.puffSize) { this.puffSize = puff; bakePuffs(this.renderer, puff, this.puffs); }
  }

  /** Тени от солнца на дыме. */
  setShadow(light) {
    const m = light.shadow.map, u = this.uniforms; u.uShOn.value = m ? 1 : 0;
    if (m) { u.uSh.value = m.depthTexture; u.uShM.value.copy(light.shadow.matrix); }
  }

  // ------------------------------------------------------------ готовые эффекты
  /** Сколько клубов дать: в залпе каждому следующему взрыву достаётся меньше, иначе они вытеснят друг друга. */
  many(q) { return Math.round(q * this.mult * (1 - 0.65 * Math.min(1, this.n / this.limit))); }

  /** Разрыв у стены. n — куда смотрит поверхность: туда бьют струи пыли. */
  explosion(x, y, z, dx, dy, dz, scale = 1, smoke = 1, n = null) {
    if (this.vol.flat) this.vol.veil(x, y + 0.5, z, 1.9 * scale, 4.5, 1.5 * smoke); if (this.vol.flat) return FLAT.explosion.call(this, x, y, z, dx, dy, dz, scale, smoke, n);
    const r = () => Math.random() - 0.5, rr = (a, b) => a + (b - a) * Math.random(), S = scale, N = (q) => this.many(q), D = Math.min(1, this.dustK);
    this.lightWp.set(x, y, z, 60);
    const room = this.vol.room, q = n || [0, 0.3, 0];
    if (room > 2) { // огонь и дым — объёмные
      this.vol.ball(x + q[0] * 0.5 * S, y + q[1] * 0.5 * S, z + q[2] * 0.5 * S, { R: 1.45 * S, life: 1.5 + 0.7 * S, rise: 1.4, vx: q[0] * 3, vz: q[2] * 3, hot: 1.25, cool: 5.2, grow: 19, lag: 0.3, c: [0.045, 0.04, 0.036], fine: 2, dens: 1.1, roll: 0.7 });
      if (room > 6 && smoke > 0.3) this.vol.ball(x + q[0] * 1.1 * S, y + 0.3 + q[1] * S, z + q[2] * 1.1 * S, { wait: 0.05, R: 2.2 * S, life: rr(3.4, 4.6) * (0.7 + 0.3 * S), rise: 1.1, vx: q[0] * 5, vz: q[2] * 5, hot: 0.5, cool: 5, grow: 5.5, lag: 0.06, c: n ? [0.20, 0.19, 0.17] : [0.10, 0.095, 0.088], fine: 2.3, dens: 0.62 * smoke, roll: 1 });
    } else for (let i = N(16); i > 0; i--) { // залп: на все разрывы объёмных шаров не хватит, мелкие — клубами
      const a = r(), b = r(), c = r(), l = Math.hypot(a, b, c) + 0.01, sp = rr(3, 15) * S;
      this.add(x + a * 0.5, y + b * 0.5, z + c * 0.5, (a / l) * sp - dx * 3, (b / l) * sp + 1, (c / l) * sp - dz * 3, { life: rr(0.6, 2.1), s0: 0.4 * S, s1: rr(1.2, 2.7) * S, c: [0.050, 0.045, 0.041], a: 0.95, t: 1.15, cool: rr(7, 16), drag: 5.4, lift: 1.3, hard: 1, swirl: 1.6 });
    }
    if (S > 0.7 && smoke > 0.3) { const wall = Math.abs(q[1]) < 0.5; this.vol.column(x + q[0] * 0.35, y - (wall ? 0.3 : 0), z + q[2] * 0.35, 0.5 * S, this.rise || 11 * S, 0.45, [0.062, 0.058, 0.054], 0.62, 0.3, !wall); } // дымит сама пробоина: столб не сползает к земле
    smoke *= 0.45 + 0.55 * D;
    for (let i = N(9 * smoke); i > 0; i--) { // дым, который расползается дальше шара
      const a = r(), b = r(), c = r(), w = 0.075 * rr(0.7, 2);
      this.add(x + a * 1.2, y + b, z + c * 1.2, a * 9 - dx * 2.5, 1.2 + b * 4, c * 9 - dz * 2.5, { life: rr(3, 7.5), s0: 0.7 * S, s1: rr(2.4, 4.8) * S, c: [w * 1.05, w, w * 0.95], a: 0.42, t: 0.2, cool: 12, drag: 2.2, lift: 0.5 });
    }
    for (let i = N(8); i > 0; i--) { // острые струи: взрыв не бывает круглым
      const a = r() + (n ? n[0] * 0.6 : 0), b = r() + 0.15 + (n ? n[1] * 0.6 : 0), c = r() + (n ? n[2] * 0.6 : 0), l = Math.hypot(a, b, c) + 0.01, w = rr(0.10, 0.22);
      for (let j = 0; j < 5; j++) { const sp = (9 + j * 8) * S; this.add(x, y, z, (a / l) * sp - dx * 2, (b / l) * sp, (c / l) * sp - dz * 2, { life: rr(1, 2.4), s0: 0.14, s1: (1.1 - j * 0.16) * S, c: [w, w * 0.95, w * 0.9], a: 0.5, t: 0.7, cool: 9, drag: 4.6, lift: -0.6, jet: 1 }); }
    }
    if (n && room > 5) this.vol.ball(x + n[0] * 0.2, y, z + n[2] * 0.2, { R: 3.1 * S, life: rr(1.6, 2.4) + 0.5 * S, rise: 0, hot: 0.3, cool: 9, grow: 9, lag: 0.05, c: [0.24, 0.222, 0.195], fine: 2.6, dens: 0.85 * (0.5 + 0.5 * D), fan: 0.35, vx: n[0] * 2, vz: n[2] * 2 }); // размолотая стена вылетает навстречу
    if (n) for (let i = N(5 + 9 * D); i > 0; i--) {
      const a = r() * 1.5, b = r() * 1.4, c = r() * 1.5, sp = rr(4, 21) * S, w = rr(0.20, 0.32);
      this.add(x + n[0] * 0.3 + a * 0.5, y + b * 0.5, z + n[2] * 0.3 + c * 0.5, (n[0] + a * 0.7) * sp, (n[1] + b * 0.7) * sp + 0.8, (n[2] + c * 0.7) * sp, { life: rr(3, 8), s0: 0.35 * S, s1: rr(1.9, 4.2) * S, c: [w, w * 0.94, w * 0.84], a: rr(0.16, 0.34), drag: 2.5, lift: rr(-0.5, 0), swirl: 1.2, jet: 0.5 });
    }
    for (let i = 0; i < N(60); i++) { // искры
      const a = r(), b = r() + 0.25, c = r(), l = Math.hypot(a, b, c) + 0.01, sp = rr(8, 42);
      this.add(x, y, z, (a / l) * sp - dx * 6, (b / l) * sp, (c / l) * sp - dz * 6, { life: rr(0.25, 1.2), s0: 0.022, s1: 0.008, c: [1, 1, 1], a: 1, t: 1, cool: 1.5, drag: 1.6, lift: -9.8, spark: 1 });
    }
  }

  /** Разрыв в земле: вспышка тонет в чёрном дыму, грунт встаёт веером струй. k: РПГ 0,2, миномёт 0,3, 152 мм 0,5. */
  burst(x, y, z, k, { hard = false, snow = false } = {}) {
    if (this.vol.flat) this.vol.veil(x, y + 1.5, z, 4.2 * Math.sqrt(k), 6, 1.7); if (this.vol.flat) return FLAT.burst.call(this, x, y, z, k, { hard, snow });
    const r = () => Math.random() - 0.5, rr = (a, b) => a + (b - a) * Math.random(), N = (q) => this.many(q * (0.55 + 0.9 * k)), q = Math.sqrt(k), D = 0.55 + 0.45 * Math.min(1, this.dustK);
    const soil = snow ? [0.62, 0.64, 0.68] : hard ? [0.17, 0.16, 0.15] : [0.115, 0.083, 0.056], soot = [0.062, 0.058, 0.054]; /* дым серо-чёрный, цвет земли только у самой земли */ this.lightWp.set(x, y + 0.5, z, 60 + 500 * k);
    if (this.vol.room > 3) {
      this.vol.ball(x, y + 0.8 * q, z, { R: 3.6 * q, life: 1.6 + 1.6 * q, rise: 4 * q, hot: 1.2, cool: 4.4, grow: 16, lag: 0.3, c: [0.05, 0.042, 0.035], fine: 2.1, dens: 1.1, roll: 1.1, floor: y - 0.1 });
      this.vol.ball(x, y + 1.6 * q, z, { wait: 0.06, R: 4.6 * q, life: 5 + 3.5 * q, rise: 5.5 * q, hot: 0.45, cool: 3, grow: 4, lag: 0.12, c: soot, fine: 2.3, dens: 0.9, roll: 1.7, floor: y - 0.1 });
      this.vol.column(x, y, z, (k > 0.42 ? 1.3 : 0.8) * q, this.rise || (k > 0.42 ? 15 : 10) * q, k > 0.42 ? 1 : 0.35, soot, k > 0.42 ? 0.85 : 0.5, 0.2);
    } else for (let i = N(22); i > 0; i--) { const t = rr(0, 6.28), u = rr(0.15, 1.5), s = rr(5, 27) * q, w = rr(0.028, 0.07); this.add(x, y + 0.3, z, Math.cos(t) * Math.cos(u) * s, Math.sin(u) * s + 2, Math.sin(t) * Math.cos(u) * s, { life: rr(1.8, 5), s0: 1.2 * q, s1: rr(3.6, 7) * q, c: [w * 1.06, w, w * 0.94], a: rr(0.5, 0.95), t: 1.1, cool: rr(7, 15), drag: rr(1.7, 4.4), lift: rr(0.1, 1.7), hard: i % 3, swirl: 2.6 }); }
    if (this.vol.room > 1) this.vol.ball(x, y, z, { R: 7.2 * q, life: 2.7 + 1.3 * q, rise: 0, hot: 0.55, cool: 6, grow: 5.5, lag: 0.12, c: soil.map((c, i) => c * 0.45 + soot[i] * 0.4), fine: 2.8, dens: 1.5, fan: 0.16, floor: y - 0.1, squash: 1.15 }); // грунт встаёт веером
    const J = 6 + Math.round(4 * q); for (let j = 0; j < J; j++) { // отдельные струи обгоняют веер
      const t = (j / J) * 6.28 + r() * 0.5, u = j % 3 ? rr(0.95, 1.5) : rr(0.5, 0.95), V = rr(17, 36) * q, ct = Math.cos(t) * Math.cos(u), su = Math.sin(u), st = Math.sin(t) * Math.cos(u);
      for (let m = Math.max(3, N(6)), i = m; i > 0; i--) { const f = i / m, s = V * (0.35 + 0.75 * f), w = rr(0.75, 1.3); this.add(x + ct * k, y + 0.2, z + st * k, ct * s + r() * 0.9, su * s, st * s + r() * 0.9, { life: rr(1.5, 3.1) * (0.7 + 0.6 * q), s0: (0.7 - 0.35 * f) * q, s1: rr(1.3, 2.4) * q * (1.2 - 0.6 * f), c: soil.map((c) => c * w), a: rr(0.45, 0.8), drag: 0.75, lift: -8.2, hard: 1, swirl: 0.4, jet: 1 }); }
    }
    for (let i = N(26 * D); i > 0; i--) { const t = rr(0, 6.28), s = rr(6, 30) * q, w = rr(0.24, 0.36) * (snow ? 1.8 : 1); this.add(x + Math.cos(t) * k, rr(0.2, 0.8), z + Math.sin(t) * k, Math.cos(t) * s, rr(0.2, 2), Math.sin(t) * s, { life: rr(3, 8), s0: 0.8 * q, s1: rr(2.8, 5.6) * q, c: [w * 0.72, w * 0.70, w * 0.66], a: rr(0.12, 0.26), drag: 2, lift: 0.03, swirl: 1.4, jet: 0.6 }); } // низом бежит пыль
    for (let i = N(9 * D); i > 0; i--) { const w = rr(0.26, 0.34); this.add(x + r() * 6 * q, rr(0.5, 4) * q, z + r() * 6 * q, r(), 0.3, r(), { wait: rr(0.6, 2), life: rr(9, 17), s0: 2 * q, s1: rr(5, 8) * q, c: [w, w * 0.95, w * 0.87], a: 0.16, drag: 0.6, lift: 0.05, swirl: 0.8 }); }
    if (k > 0.45) this.ring(x, y + 1.5 * q, z, 3.2 * q, 10.5 * q, 0.95);
    this.sparks(x, y + 0.2, z, N(70), { dir: [0, 0.5, 0], speed: 44 * q, size: 0.026, life: 1.3, cool: 1.1 });
  }

  /** Осколок чиркнул по земле: пыльный фонтанчик. */
  kick(x, y, z, hard, s = 1) {
    const c = hard ? [0.30, 0.285, 0.26] : [0.19, 0.145, 0.10], v = 2 + Math.random() * 4.5;
    for (let i = 0; i < 2; i++) this.add(x, y + 0.05, z, (Math.random() - 0.5) * 1.2, v * (0.5 + i * 0.6), (Math.random() - 0.5) * 1.2, { life: 0.6 + Math.random() * 0.9, s0: 0.07 * s, s1: (0.35 + Math.random() * 0.5) * s, c, a: 0.6, drag: 2.4, lift: -4 });
  }

  dust(x, y, z, vx, vy, vz, amount, c = [0.50, 0.475, 0.43], burst = false) {
    const D = this.dustK, q = (burst ? 9 : 4) * amount * this.mult * D; if (Math.random() > q) return;
    const n = clamp(Math.round(q), 1, 40);
    for (let i = 0; i < n; i++) {
      const s = Math.sqrt(amount), a = Math.random() - 0.5, b = Math.random() - 0.5, d = Math.random() - 0.5, k = burst ? 6 : 2.2, tone = 0.8 + Math.random() * 0.35;
      this.add(x + a * s * 1.3, y + b * s * 0.8, z + d * s * 1.3, vx + a * k, vy + b * k * 0.6 + 0.2, vz + d * k, { life: (1.6 + Math.random() * 3.2) * (0.6 + D * 0.6), s0: 0.3 * s + 0.12, s1: (1.1 + Math.random() * 1.5) * s + 0.4, c: c.map((q) => q * tone), a: (0.24 + 0.18 * Math.random()) * (0.6 + D * 0.5), drag: 1.7, lift: -0.03 });
    }
  }

  clear() { this.n = 0; this.rings.length = 0; }

  /** Сноп искр: проводка, удар металла, кумулятивная струя. */
  sparks(x, y, z, n, { dir = [0, 0, 0], speed = 7, spread = 1, temp = 1, size = 0.014, life = 1, cool = 1.6 } = {}) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() - 0.5, b = Math.random() - 0.5, c = Math.random() - 0.5, l = Math.hypot(a, b, c) + 0.01, s = speed * (0.25 + Math.random()), k = spread / l;
      this.add(x, y, z, (dir[0] + a * k) * s, (dir[1] + b * k) * s, (dir[2] + c * k) * s, { life: life * (0.3 + Math.random() * 0.9), s0: size, s1: size * 0.35, c: [1, 1, 1], a: 1, t: temp, cool, drag: 1.1, lift: -9.8, spark: 1 });
    }
  }

  /** Вода из перебитой батареи. */

  /** Термобарический боеприпас: сначала облако аэрозоля, потом объёмная вспышка. */
  cloud(x, y, z, S) {
    for (let i = 0; i < Math.round(20 * this.mult); i++) { const a = Math.random() - 0.5, b = Math.random() - 0.5, c = Math.random() - 0.5; this.add(x, y, z, a * 46 * S, b * 26 * S, c * 46 * S, { life: 0.34, s0: 0.5 * S, s1: 1.7 * S, c: [0.52, 0.50, 0.46], a: 0.5, drag: 12 }); }
  }
  fireball(x, y, z, S) {
    if (this.vol.flat) this.vol.veil(x, y + 1.2, z, 3.6 * S, 7, 1.8, 3); if (this.vol.flat) return FLAT.fireball.call(this, x, y, z, S);
    const r = () => Math.random() - 0.5, N = (q) => Math.round(q * this.mult), q = Math.sqrt(S); this.lightWp.set(x, y, z, 130);
    this.vol.ball(x, y + 0.4 * S, z, { R: 3.5 * S, life: 2.6 + 1.5 * S, rise: 3.2 * q, hot: 1.16, cool: 1.5 / q, grow: 6, lag: 0.34, c: [0.05, 0.044, 0.038], fine: 2.1, dens: 1.2, roll: 1.5, floor: Math.min(y, 0) - 0.1 });
    this.vol.ball(x, y + 1.4 * S, z, { wait: 0.25, R: 3.9 * S, life: 10 + 4 * S, rise: 4.4 * q, hot: 0.7, cool: 1.1, grow: 2.6, lag: 0.2, c: [0.06, 0.055, 0.05], fine: 2.2, dens: 0.9, roll: 2.1 });
    for (let i = 0; i < N(14); i++) { const a = r(), b = r() + 0.2, c = r(), l = Math.hypot(a, b, c) + 0.01, sp = (8 + Math.random() * 14) * S, w = 0.04 + Math.random() * 0.03; this.add(x, y, z, (a / l) * sp, (b / l) * sp + 2, (c / l) * sp, { life: 3 + Math.random() * 4, s0: 0.6 * S, s1: (1.8 + Math.random() * 1.6) * S, c: [w, w * 0.93, w * 0.86], a: 0.6, t: 0.9, cool: 2.4, drag: 3, lift: 1.6, hard: i % 2, roll: 1 }); }
    this.ring(x, y + 0.5 * S, z, 3.4 * S, 7.5 * q, 0.5);
    this.sparks(x, y, z, N(110), { speed: 30 * S, size: 0.022, life: 1.8, cool: 0.9 });
  }

  /** Авиабомба: вспышка, огненный ком, пылевой вал по земле, столб дыма и долгая дымка. */
  bomb(x, y, z, k, open) {
    if (this.vol.flat) { this.vol.veil(x, y + 3, z, 11 * k, 14, 2, 3); this.vol.veil(x, y + 13 * k, z, 9 * k, 18, 2, 4); } if (this.vol.flat) return FLAT.bomb.call(this, x, y, z, k, open);
    const r = () => Math.random() - 0.5, rr = (a, b) => a + (b - a) * Math.random(), N = (q) => this.many(q), g = Math.max(0.4, y); k *= 1.28;
    this.lightWp.set(x, y + 1, z, 900); const low = y < 4, q0 = Math.sqrt(k), soil = low && open ? (MOOD.season === 2 ? [0.34, 0.33, 0.33] : [0.125, 0.092, 0.064]) : [0.24, 0.222, 0.195];
    const top = this.rise || 27 * k, V = this.vol, soot = low && open ? soil.map((c) => c * 0.5) : [0.10, 0.092, 0.082], fl = low ? 0 : y - 9 * k;
    V.ball(x, y + 1.2 * k, z, { R: 6.6 * k, life: 3.4 + 1.6 * k, rise: 8 * q0, hot: 1.2, cool: 1.9, grow: 11, lag: 0.34, c: [0.038, 0.033, 0.029], fine: 2.4, dens: 1.3, roll: 1.4, floor: fl }); // огненный ком
    V.ball(x, y + 4 * k, z, { wait: 0.35, R: 8.6 * k, life: (16 + 7 * k) * clamp(0.6 + V.linger / 50, 0.7, 2.6), rise: 15 * q0, hot: 0.85, cool: 1.0, grow: 1.5, lag: 0.26, c: soot.map((c) => c * 0.62 + 0.02), fine: 2.7, dens: 1.0, roll: 2.6, squash: 0.82, floor: fl, top }); // шляпка гриба: едет вверх вместе со столбом
    V.ball(x, Math.max(y - 1, 0.8), z, { wait: 0.12, R: 13 * k, life: 10 + 4 * k, rise: 0.5, hot: 0, grow: 1.9, lag: 0.08, c: open && MOOD.season === 2 ? [0.5, 0.5, 0.52] : [0.22, 0.20, 0.172], fine: 3, dens: 1.1, roll: 2, squash: 0.30, floor: low ? -0.2 : y - 6 * k }); // пыльная юбка
    if (V.room > 2) for (let i = 0; i < 2; i++) { const a = rr(0, 6.28); V.ball(x + Math.cos(a) * 3.4 * k, y + rr(1, 3) * k, z + Math.sin(a) * 3.4 * k, { wait: rr(0.1, 0.3), R: rr(3, 4.4) * k, life: rr(5, 8), rise: rr(3, 7) * q0, vx: Math.cos(a) * 9 * k, vz: Math.sin(a) * 9 * k, hot: 0.95, cool: 1.7, grow: 4, lag: 0.25, c: [0.04, 0.036, 0.032], fine: 2.3, dens: 1, roll: 1.8, floor: fl }); } // боковые клубы: взрыв не бывает круглым
    V.column(x, low ? 0 : y, z, 2.9 * k, top, 1, soot.map((c) => c * 0.85 + 0.012), 1, 0.8);
    // фронт волны: влага в воздухе на миг сгущается в белый купол
    for (let i = N(34); i > 0; i--) { const a = r(), b = Math.abs(r()), c = r(), l = Math.hypot(a, b, c) + 0.01, s = 78 * k; this.add(x + a / l * 3, y + b / l * 3, z + c / l * 3, (a / l) * s, (b / l) * s, (c / l) * s, { life: rr(0.16, 0.30), s0: 2.2 * k, s1: 5.5 * k, c: [0.8, 0.82, 0.85], a: 0.16, drag: 1.5, lift: 0, swirl: 0 }); }
    // выброс: струи грунта или битой стены веером, каждая тянет за собой цепочку
    V.ball(x, low ? 0 : y, z, { R: 21 * k, life: 5 + 1.6 * k, rise: 0, hot: 0.7, cool: 4, grow: 2.6, lag: 0.16, c: soil.map((c) => c * 0.75), fine: 3.4, dens: 2.2, fan: 0.055, floor: low ? -0.2 : y - 14 * k, squash: 1.15 });
    const J = Math.round(9 * (0.6 + 0.4 * this.mult)); for (let j = 0; j < J; j++) {
      const t = (j / J) * 6.28 + r() * 0.4, u = j % 3 ? rr(0.9, 1.48) : rr(0.35, 0.9), V = rr(24, 50) * q0, ct = Math.cos(t) * Math.cos(u), su = Math.sin(u), st = Math.sin(t) * Math.cos(u);
      for (let m = Math.max(4, N(7)), i = m; i > 0; i--) { const f = i / m, s = V * (0.4 + 0.7 * f), w = rr(0.75, 1.3); this.add(x + ct * 1.5 * k, g, z + st * 1.5 * k, ct * s + r() * 1.6, su * s, st * s + r() * 1.6, { life: rr(2.4, 4.8), s0: (1.2 - 0.6 * f) * k, s1: rr(2.2, 4) * k * (1.3 - 0.65 * f), c: soil.map((c) => c * w), a: rr(0.5, 0.85), drag: 0.62, lift: -8.6, hard: 1, swirl: 0.5, jet: 1 }); }
    }
    // столб: чёрное ядро и бурая пыль вокруг, снизу подпитывается ещё пару секунд; вихрь закручивает верх в гриб
    for (let i = N(34); i > 0; i--) { const q = Math.random(), a = rr(0, 6.28), e = Math.sqrt(Math.random()) * 5 * k, dark = Math.random() < 0.45, w = (dark ? rr(0.03, 0.075) : rr(0.09, 0.19)) * (0.8 + q * 0.7), up = rr(2, 31) * q0 * (1 - q * 0.3); this.add(x + Math.cos(a) * e, g + rr(0, 1.5), z + Math.sin(a) * e, Math.cos(a) * rr(0, 3.5), up, Math.sin(a) * rr(0, 3.5), { wait: q * q * 2.6, life: rr(9, 21), s0: rr(1.4, 2.8) * k, s1: rr(6, 12.5) * k, c: [w * 1.12, w, w * 0.86], a: rr(0.66, 0.92), t: q < 0.3 ? 0.9 : 0, cool: 1.5, keep: true, drag: 0.72, lift: rr(0.3, 1), swirl: 2.4, hard: i % 4, roll: i % 3 }); }
    this.ring(x, g + 4 * k, z, 10 * k, 17 * q0, 0.42);
    // вал пыли бежит по двору
    const n = N(open ? 46 : 36); for (let i = 0; i < n; i++) { const a = (i / n) * 6.28 + r() * 0.2, s = rr(20, 66) * k, w = rr(0.17, 0.27) * (open && MOOD.season === 2 ? 2.4 : 1); this.add(x + Math.cos(a) * 1.5, rr(0.3, 1.6), z + Math.sin(a) * 1.5, Math.cos(a) * s, rr(0.2, 3.5), Math.sin(a) * s, { life: rr(6, 15), s0: rr(0.9, 1.8), s1: rr(3.2, 7.2) * k, c: [w, w * 0.92, w * 0.80], a: rr(0.20, 0.38), keep: i % 2, drag: 1.45, lift: 0.04, swirl: 1.6, jet: 0.7 }); }
    // дымка, которая долго не оседает
    for (let i = N(16); i > 0; i--) { const a = rr(0, 6.28), d = rr(3, 20) * k, w = rr(0.36, 0.44); this.add(x + Math.cos(a) * d, rr(1, 7), z + Math.sin(a) * d, r() * 1.2, rr(0, 0.25), r() * 1.2, { wait: rr(1, 4), life: rr(20, 34), s0: 5, s1: rr(9, 14), c: [w, w * 0.93, w * 0.82], a: 0.10, drag: 0.5, lift: 0, swirl: 0.6, spin: 0.15 }); }
    this.sparks(x, y, z, N(150), { speed: 46 * k, size: 0.035, life: 2.2, cool: 0.8 });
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
