// Постобработка: сцена + AO -> дым и огонь в половинном разрешении -> искры -> свечение -> тонмаппинг -> SMAA -> вывод с резкостью.
// Внутреннее разрешение живёт отдельно от холста: холст при его смене не перевыделяется и не мигает.

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { N8AOPass } from 'n8ao';

const VERT = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }';
const quad = (fragmentShader, uniforms, o = {}) => new FullScreenQuad(new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false, ...o }));
const HDR = (depth = false) => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: depth, samples: 0 });

/** Простой проход сцены с текстурой глубины — для режима без AO. */
class ScenePass extends Pass {
  constructor(scene, camera) {
    super();
    this.scene = scene; this.camera = camera;
    this.rt = HDR(true); this.rt.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
    this.q = quad('varying vec2 vUv; uniform sampler2D t; void main(){ gl_FragColor=texture2D(t,vUv); }', { t: { value: this.rt.texture } });
  }
  setSize(w, h) { this.rt.setSize(w, h); }
  render(r, write) { r.setRenderTarget(this.rt); r.clear(); r.render(this.scene, this.camera); r.setRenderTarget(write); this.q.render(r); }
  dispose() { this.rt.depthTexture.dispose(); this.rt.dispose(); this.q.material.dispose(); this.q.dispose(); }
  get depth() { return this.rt.depthTexture; }
}

/**
 * Дым — самое дорогое на экране: десятки прозрачных слоёв. Рисуем его в уменьшенный буфер и возвращаем
 * с оглядкой на глубину, чтобы на краях стен не было ореолов. Искры тонкие, они идут в полном размере.
 */
class ParticlePass extends Pass {
  constructor(fx, camera, depth, scale) {
    super(); this.fx = fx; this.camera = camera; this.depth = depth; this.scale = scale; this.needsSwap = false; this.rt = HDR();
    this.half = new THREE.Vector2(); this.full = new THREE.Vector2(); this.part = new THREE.Vector2(1, 1);
    // редкие шаги луча дают зернистость; в маленьком буфере её почти даром снимают четыре отсчёта на пиксель
    this.soft = HDR(); this.mix = quad('varying vec2 vUv; uniform sampler2D t; uniform vec2 uHalf, uPart; vec4 g(vec2 o){ return min(texture2D(t,clamp(vUv+o/uHalf,.5/uHalf,1.-.5/uHalf)*uPart),vec4(200.)); } void main(){ gl_FragColor=.25*(g(vec2(.6667))+g(vec2(-.6667,.6667))+g(vec2(-.6667))+g(vec2(.6667,-.6667))); }', { t: { value: this.rt.texture }, uHalf: { value: this.half }, uPart: { value: this.part } });
    this.q = quad(/* glsl */`
      varying vec2 vUv; uniform sampler2D tFx, tDepth; uniform vec2 uHalf, uNF, uPart;
      float lin(vec2 u){ float z=texture2D(tDepth,u).x; return uNF.x*uNF.y/(uNF.y-z*(uNF.y-uNF.x)); }
      void main(){
        vec2 p=vUv*uHalf-.5, f=fract(p), b=(floor(p)+.5)/uHalf, e=1./uHalf; float d=lin(vUv);
        vec4 s=vec4(0.); float w=1e-5;
        for(int i=0;i<2;i++) for(int j=0;j<2;j++){ vec2 o=vec2(i,j), u=b+o*e; float k=(i==0?1.-f.x:f.x)*(j==0?1.-f.y:f.y); k*=1./(.02+abs(lin(u)-d)/d); s+=texture2D(tFx,min(u,1.-.5*e)*uPart)*k; w+=k; }
        s/=w; if(s.a<.002&&s.r+s.g+s.b<.002) discard; gl_FragColor=min(s,vec4(200.));
      }`, { tFx: { value: this.rt.texture }, tDepth: { value: null }, uHalf: { value: this.half }, uPart: { value: this.part }, uNF: fx.uniforms.uNF },
    { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation });
  }
  setSize(w, h) { const k = this.scale; this.full.set(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))); this.rt.setSize(this.full.x, this.full.y); this.soft.setSize(this.full.x, this.full.y); this.fx.sparkU.uRes.value.set(w, h); this.fit(); }
  /** Когда дыма на пол-экрана, он рисуется в угол того же буфера: размер меняется без перевыделения памяти и без рывка. */
  fit() { const g = this.fx.vol?.grain ?? 1, { half, full, rt } = this; half.set(Math.max(1, Math.round(full.x * g)), Math.max(1, Math.round(full.y * g))); this.part.copy(half).divide(full); for (const t of [rt, this.soft]) { t.viewport.set(0, 0, half.x, half.y); t.scissor.set(0, 0, half.x, half.y); t.scissorTest = true; } this.fx.uniforms.uRes.value.copy(half); }
  render(r, write, read) {
    const { fx } = this; if (!fx.visible && !fx.sparking) return;
    const z = this.depth(), auto = r.autoClear; fx.uniforms.uDepth.value = fx.sparkU.uDepth.value = this.q.material.uniforms.tDepth.value = z; r.autoClear = false;
    if (fx.visible) {
      this.fit(); r.setRenderTarget(this.rt); r.getClearColor(C0); const a = r.getClearAlpha(); r.setClearColor(0, 0); r.clear(true, false, false); r.setClearColor(C0, a);
      const s = fx.vol && !fx.vol.flat && (fx.vol.level < 3 || fx.vol.grain < 1); if (fx.vol) fx.vol.u.uSoft.value = s ? 1 : 0;
      r.render(fx.scene, this.camera); if (s) { r.setRenderTarget(this.soft); this.mix.render(r); }
      this.q.material.uniforms.tFx.value = (s ? this.soft : this.rt).texture; r.setRenderTarget(read); this.q.render(r);
    }
    if (fx.sparking) { r.setRenderTarget(read); r.render(fx.sparkScene, this.camera); }
    r.autoClear = auto;
  }
  dispose() { this.rt.dispose(); this.soft.dispose(); this.mix.material.dispose(); this.mix.dispose(); this.q.material.dispose(); this.q.dispose(); }
}
const C0 = new THREE.Color();

/** Свечение: цепочка уменьшений и обратная сборка. Битые пиксели (NaN, бесконечность) гасятся на входе и не расползаются по экрану. */
class Bloom extends Pass {
  constructor() {
    super(); this.needsSwap = false; this.mips = Array.from({ length: 6 }, () => HDR()); this.texture = this.mips[0].texture;
    const U = () => ({ t: { value: null }, px: { value: new THREE.Vector2() } });
    this.first = quad(/* glsl */`varying vec2 vUv; uniform sampler2D t; uniform vec2 px;
      vec4 g(vec2 o){ vec3 c=texture2D(t,vUv+o*px).rgb; if(!(c.r+c.g+c.b<1e4)) c=vec3(0.); c=clamp(c,0.,60.); float l=max(c.r,max(c.g,c.b)); c*=max(l-1.2,0.)/max(l,1e-3); return vec4(c,1.)/(1.+l*.25); }
      void main(){ vec4 s=g(vec2(-1.))+g(vec2(1.,-1.))+g(vec2(-1.,1.))+g(vec2(1.)); gl_FragColor=vec4(s.rgb/s.a,1.); }`, U());
    this.down = quad(/* glsl */`varying vec2 vUv; uniform sampler2D t; uniform vec2 px;
      void main(){ vec3 s=texture2D(t,vUv).rgb*4.; for(int i=0;i<4;i++){ vec2 o=vec2(i<2?-1.:1.,i==0||i==2?-1.:1.); s+=texture2D(t,vUv+o*px).rgb; } gl_FragColor=vec4(s*.125,1.); }`, U());
    this.up = quad(/* glsl */`varying vec2 vUv; uniform sampler2D t; uniform vec2 px;
      void main(){ vec3 s=vec3(0.); for(int i=0;i<4;i++){ vec2 o=vec2(i<2?-1.:1.,i==0||i==2?-1.:1.); s+=texture2D(t,vUv+o*px).rgb*2.; } 
        s+=texture2D(t,vUv+vec2(2.,0.)*px).rgb+texture2D(t,vUv-vec2(2.,0.)*px).rgb+texture2D(t,vUv+vec2(0.,2.)*px).rgb+texture2D(t,vUv-vec2(0.,2.)*px).rgb; gl_FragColor=vec4(s/12.,1.); }`, U(), { transparent: true, blending: THREE.AdditiveBlending });
  }
  setSize(w, h) { for (const m of this.mips) { w = Math.max(2, w >> 1); h = Math.max(2, h >> 1); m.setSize(w, h); } }
  pass(r, q, src, dst) { const u = q.material.uniforms; u.t.value = src.texture; u.px.value.set((q === this.up ? 0.75 : 1) / src.width, (q === this.up ? 0.75 : 1) / src.height); r.setRenderTarget(dst); q.render(r); }
  render(r, write, read) {
    const M = this.mips, auto = r.autoClear; r.autoClear = false;
    this.pass(r, this.first, read, M[0]); for (let i = 1; i < M.length; i++) this.pass(r, this.down, M[i - 1], M[i]);
    for (let i = M.length - 1; i > 0; i--) this.pass(r, this.up, M[i], M[i - 1]);
    r.autoClear = auto;
  }
  dispose() { for (const m of this.mips) m.dispose(); for (const q of [this.first, this.down, this.up]) { q.material.dispose(); q.dispose(); } }
}

const Grade = {
  uniforms: { tDiffuse: { value: null }, tBloom: { value: null }, uBloom: { value: 0 }, uExp: { value: 1 }, uHurt: { value: 0 }, uFilm: { value: 1 }, uAspect: { value: 1 }, uShock: { value: new THREE.Vector4(0, 0, 0, 0) }, uDaze: { value: new THREE.Vector2() } },
  vertexShader: VERT,
  fragmentShader: /* glsl */`
    varying vec2 vUv; uniform sampler2D tDiffuse, tBloom; uniform float uBloom, uExp, uHurt, uFilm, uAspect; uniform vec2 uDaze; uniform vec4 uShock;
    vec3 aces(vec3 v){ // подгонка RRT+ODT (Stephen Hill)
      v=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777)*v;
      v=(v*(v+.0245786)-.000090537)/(v*(.983729*v+.4329510)+.238081);
      return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*v,0.,1.); }
    void main(){
      vec2 d=vUv-.5; float r2=dot(d,d); vec2 o=d*r2*(.0012*uFilm+uHurt*.05), uv=vUv;
      if(uShock.w>0.){ // фронт ударной волны преломляет воздух
        vec2 s=(vUv-uShock.xy)*vec2(uAspect,1.); float l=length(s), w=.035+uShock.z*.16, q=(l-uShock.z)/w;
        uv-=s/max(l,1e-4)/vec2(uAspect,1.)*q*exp(-q*q*2.)*uShock.w; }
      vec3 c=vec3(texture2D(tDiffuse,uv+o).r,texture2D(tDiffuse,uv).g,texture2D(tDiffuse,uv-o).b);
      if(uDaze.x>.001) c=mix(c,.5*(texture2D(tDiffuse,uv+uDaze).rgb+texture2D(tDiffuse,uv-uDaze*.7).rgb),.55); // контузия: в глазах двоится
      if(!(c.r+c.g+c.b<1e5)) c=vec3(0.);
      c+=texture2D(tBloom,uv).rgb*uBloom;
      c=aces(c*uExp*1.25);
      float l=dot(c,vec3(.2126,.7152,.0722));
      c=mix(vec3(l),c,.90-uHurt*.6);                          // чуть приглушённый цвет
      c=mix(c*vec3(.955,.995,1.045),c*vec3(1.035,1.,.955),smoothstep(.05,.7,l)); // холодные тени, тёплый свет
      c*=1.-r2*(.62*uFilm+uHurt);
      gl_FragColor=vec4(mix(c*12.92,1.055*pow(max(c,vec3(0.)),vec3(1./2.4))-.055,step(.0031308,c)),1.);
    }`,
};

/** Вывод на холст: растягивание с подчёркиванием мелких деталей (CAS) и зерно уже в родных пикселях. */
const Present = {
  uniforms: { tDiffuse: { value: null }, uIn: { value: new THREE.Vector2(1, 1) }, uSharp: { value: 0.5 }, uTime: { value: 0 }, uFilm: { value: 1 } },
  vertexShader: VERT,
  fragmentShader: /* glsl */`
    varying vec2 vUv; uniform sampler2D tDiffuse; uniform vec2 uIn; uniform float uSharp, uTime, uFilm;
    float h(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
    void main(){
      vec3 c=texture2D(tDiffuse,vUv).rgb;
      if(uSharp>0.){ vec3 a=texture2D(tDiffuse,vUv+vec2(0.,uIn.y)).rgb, b=texture2D(tDiffuse,vUv-vec2(0.,uIn.y)).rgb, d=texture2D(tDiffuse,vUv+vec2(uIn.x,0.)).rgb, e=texture2D(tDiffuse,vUv-vec2(uIn.x,0.)).rgb;
        vec3 mn=min(c,min(min(a,b),min(d,e))), mx=max(c,max(max(a,b),max(d,e))), w=sqrt(clamp(min(mn,1.-mx)/max(mx,vec3(1e-3)),0.,1.))*-mix(.08,.2,uSharp);
        c=clamp((c+(a+b+d+e)*w)/(1.+4.*w),0.,1.); }
      c+=(h(gl_FragCoord.xy+fract(uTime)*311.)-.5)*mix(.006,.024,uFilm);
      gl_FragColor=vec4(c,1.);
    }`,
};

export class Post {
  constructor(renderer, scene, camera, fx) {
    this.renderer = renderer; this.scene = scene; this.camera = camera; this.fx = fx;
    this.composer = new EffectComposer(renderer, HDR());
    this.grade = new ShaderPass(Grade); this.present = new ShaderPass(Present);
  }

  /** ao: false | 'half' | 'full'; fx — доля разрешения для дыма. */
  configure({ ao, bloom, smaa, fx = 0.5 }) {
    const C = this.composer, { scene, camera } = this, keep = [this.grade, this.present];
    for (const p of [...C.passes]) { C.removePass(p); if (!keep.includes(p)) p.dispose?.(); }
    let depth;
    if (ao) {
      const p = new N8AOPass(scene, camera, 4, 4);
      Object.assign(p.configuration, { aoRadius: 1.6, distanceFalloff: 1, intensity: 2.6, gammaCorrection: false });
      p.setQualityMode(ao === 'half' ? 'Low' : 'Medium');
      p.configuration.halfRes = ao === 'half'; p.configuration.depthAwareUpsampling = true;
      C.addPass(p); depth = () => p.beautyRenderTarget.depthTexture;
    } else { const p = new ScenePass(scene, camera); C.addPass(p); depth = () => p.depth; }
    C.addPass(new ParticlePass(this.fx, camera, depth, fx));
    const G = this.grade.uniforms; G.uBloom.value = bloom ? 0.10 : 0;
    if (bloom) { const b = new Bloom(); C.addPass(b); G.tBloom.value = b.texture; } else G.tBloom.value = null;
    C.addPass(this.grade);
    if (smaa) C.addPass(new SMAAPass());
    C.addPass(this.present);
    if (this.size) this.setSize(...this.size);
  }

  /** pr — внутренняя плотность пикселей; размер холста задаёт сам рендерер. */
  setSize(w, h, pr) {
    this.size = [w, h, pr];
    const W = Math.max(8, Math.round(w * pr)), H = Math.max(8, Math.round(h * pr));
    this.composer.setPixelRatio(1); this.composer.setSize(W, H);
    this.present.uniforms.uIn.value.set(1 / W, 1 / H); this.grade.uniforms.uAspect.value = w / h;
  }

  render(dt, t) { this.present.uniforms.uTime.value = t % 10; this.composer.render(dt); }
}
