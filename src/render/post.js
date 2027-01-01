// Постобработка: сцена + AO -> частицы с мягкими краями -> bloom -> тонмаппинг и цвет -> SMAA.

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { N8AOPass } from 'n8ao';

/** Простой проход сцены с текстурой глубины — для режима без AO. */
class ScenePass extends Pass {
  constructor(scene, camera) {
    super();
    this.scene = scene; this.camera = camera;
    this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 0 });
    this.rt.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
    this.q = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: { t: { value: this.rt.texture } }, vertexShader: 'varying vec2 u; void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: 'varying vec2 u; uniform sampler2D t; void main(){gl_FragColor=texture2D(t,u);}', depthTest: false, depthWrite: false }));
  }
  setSize(w, h) { this.rt.setSize(w, h); }
  render(r, write) { r.setRenderTarget(this.rt); r.clear(); r.render(this.scene, this.camera); r.setRenderTarget(write); this.q.render(r); }
  get depth() { return this.rt.depthTexture; }
}

class ParticlePass extends Pass {
  constructor(fx, camera, depth) { super(); this.fx = fx; this.camera = camera; this.depth = depth; this.needsSwap = false; }
  setSize(w, h) { this.fx.uniforms.uRes.value.set(w, h); }
  render(r, write, read) {
    if (!this.fx.visible) return;
    this.fx.uniforms.uDepth.value = this.depth();
    r.setRenderTarget(read);
    const a = r.autoClear; r.autoClear = false;
    r.render(this.fx.scene, this.camera);
    r.autoClear = a;
  }
}

const Grade = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uExp: { value: 1 }, uHurt: { value: 0 }, uFilm: { value: 1 }, uAspect: { value: 1 }, uShock: { value: new THREE.Vector4(0, 0, 0, 0) }, uRes: { value: new THREE.Vector2() } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }',
  fragmentShader: /* glsl */`
    varying vec2 vUv; uniform sampler2D tDiffuse; uniform float uTime, uExp, uHurt, uFilm, uAspect; uniform vec2 uRes; uniform vec4 uShock;
    vec3 aces(vec3 v){ // подгонка RRT+ODT (Stephen Hill)
      v=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777)*v;
      v=(v*(v+.0245786)-.000090537)/(v*(.983729*v+.4329510)+.238081);
      return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*v,0.,1.); }
    float h(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
    void main(){
      vec2 d=vUv-.5; float r2=dot(d,d); vec2 o=d*r2*(.006*uFilm+uHurt*.05), uv=vUv;
      if(uShock.w>0.){ // фронт ударной волны преломляет воздух
        vec2 s=(vUv-uShock.xy)*vec2(uAspect,1.); float l=length(s), w=.035+uShock.z*.16, q=(l-uShock.z)/w;
        uv-=s/max(l,1e-4)/vec2(uAspect,1.)*q*exp(-q*q*2.)*uShock.w; }
      vec3 c=vec3(texture2D(tDiffuse,uv+o).r,texture2D(tDiffuse,uv).g,texture2D(tDiffuse,uv-o).b);
      c=aces(c*uExp*1.25);
      float l=dot(c,vec3(.2126,.7152,.0722));
      c=mix(vec3(l),c,.90-uHurt*.6);                          // чуть приглушённый цвет
      c=mix(c*vec3(.955,.995,1.045),c*vec3(1.035,1.,.955),smoothstep(.05,.7,l)); // холодные тени, тёплый свет
      c*=1.-r2*(.62*uFilm+uHurt);
      c=mix(c*12.92,1.055*pow(max(c,vec3(0.)),vec3(1./2.4))-.055,step(.0031308,c));
      c+=(h(vUv*uRes+fract(uTime)*311.)-.5)*mix(.006,.024,uFilm);
      gl_FragColor=vec4(c,1.);
    }`,
};

export class Post {
  constructor(renderer, scene, camera, fx) {
    this.renderer = renderer; this.scene = scene; this.camera = camera; this.fx = fx;
    this.composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false }));
    this.grade = new ShaderPass(Grade);
  }

  configure({ ao, bloom, smaa }) {
    const C = this.composer, { scene, camera } = this;
    for (const p of [...C.passes]) { C.removePass(p); if (p !== this.grade) p.dispose?.(); }
    let depth;
    if (ao) {
      const p = new N8AOPass(scene, camera, 4, 4);
      Object.assign(p.configuration, { aoRadius: 1.6, distanceFalloff: 1, intensity: 2.6, gammaCorrection: false, halfRes: ao === 'half', depthAwareUpsampling: true });
      p.setQualityMode(ao === 'half' ? 'Medium' : 'High');
      p.configuration.halfRes = ao === 'half';
      C.addPass(p); depth = () => p.beautyRenderTarget.depthTexture;
    } else { const p = new ScenePass(scene, camera); C.addPass(p); depth = () => p.depth; }
    C.addPass(new ParticlePass(this.fx, camera, depth));
    if (bloom) C.addPass(new UnrealBloomPass(new THREE.Vector2(4, 4), 0.22, 0.55, 1.35));
    C.addPass(this.grade);
    if (smaa) C.addPass(new SMAAPass());
    if (this.size) this.setSize(...this.size);
  }

  setSize(w, h, pr) {
    this.size = [w, h, pr];
    this.composer.setPixelRatio(pr); this.composer.setSize(w, h);
    this.grade.uniforms.uRes.value.set(w * pr, h * pr); this.grade.uniforms.uAspect.value = w / h;
  }

  render(dt, t) { this.grade.uniforms.uTime.value = t % 10; this.composer.render(dt); }
}
