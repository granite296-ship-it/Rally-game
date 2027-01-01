// Что сыплется с неба: снег зимой, тополиный пух летом, редкий лист осенью. Летит целиком в вершинном шейдере.
import * as THREE from 'three';
import { GUST, WAVE } from '../render/gust.js';
import { SHELTERS } from './plan.js';

const N = 1500, NEAR = Math.min(16, SHELTERS.length), // домов рядом с игроком, в которых не метёт
   KINDS = [{ n: 70, size: 0.035, fall: 0.9, sway: 1.5, c: [0.62, 0.34, 0.06], spin: 2.5, a: 1 }, { n: 170, size: 0.017, fall: 0.14, sway: 0.9, c: [0.95, 0.95, 0.92], spin: 0.3, a: 0.8 }, { n: N, size: 0.014, fall: 1.25, sway: 0.55, c: [0.93, 0.96, 1], spin: 0, a: 0.9 }];

export class Weather {
  constructor(scene, time) {
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('aS', new THREE.InstancedBufferAttribute(new Float32Array(N * 4).map(Math.random), 4)); this.g = g;
    this.U = { uT: time, uWave: WAVE, uCam: { value: new THREE.Vector3() }, uK: { value: new THREE.Vector4() }, uC: { value: new THREE.Vector4() }, uL: { value: new THREE.Color() }, uBox: { value: SHELTERS.slice(0, NEAR).map((h) => new THREE.Vector4(h[0], h[1], h[2], h[3])) }, uTurn: { value: SHELTERS.slice(0, NEAR).map((h) => new THREE.Vector2(Math.cos(h[4]), Math.sin(h[4]))) } };
    const mat = new THREE.ShaderMaterial({ uniforms: this.U, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
      vertexShader: /* glsl */`attribute vec4 aS; uniform float uT; uniform vec3 uCam; uniform vec4 uK, uBox[${NEAR}]; uniform vec2 uTurn[${NEAR}]; varying vec2 q; varying float vA; ${GUST}
        void main(){ q=position.xy; vec3 S=vec3(44.,18.,44.); float t=uT, k=.7+aS.w*.6;
          vec3 p=aS.xyz*S+vec3(t*.75+sin(t*.7*k+aS.w*40.)*uK.z*.6,-t*uK.y*k,t*.35+cos(t*.6*k+aS.x*50.)*uK.z*.6); vec3 o=uCam-S*.5+vec3(0.,3.,0.); p=mod(p-o,S)+o; p.xz+=gust(p.xz)*.7;
          float in_=step(p.y,.02); for(int i=0;i<${NEAR};i++){ vec4 b=uBox[i]; vec2 r=p.xz-b.xy, c=uTurn[i]; if(abs(r.x*c.x-r.y*c.y)<b.z&&abs(r.x*c.y+r.y*c.x)<b.w-1.&&p.y<26.) in_=1.; } // в домах не метёт
          vec3 e=abs(p-uCam)/(S*.5); vec4 mv=viewMatrix*vec4(p,1.); vA=(1.-in_)*smoothstep(1.,.75,max(e.x,e.z))*smoothstep(.3,1.2,-mv.z);
          float a=t*uK.w*k+aS.y*9.; float w=uK.x*(.6+aS.x*.8); mv.xy+=mat2(cos(a),sin(a),-sin(a),cos(a))*(q*vec2(w*(uK.w>1.?abs(sin(a*1.3))+.15:1.),w))*step(.01,vA); gl_Position=projectionMatrix*mv; }`,
      fragmentShader: /* glsl */`varying vec2 q; varying float vA; uniform vec4 uC; uniform vec3 uL; void main(){ float r=dot(q,q); if(r>1.||vA<.01) discard; gl_FragColor=vec4(uC.rgb*uL,uC.a*vA*(1.-r*r)); }` });
    this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 3; scene.add(this.mesh);
  }
  /** Камера ушла: взять дома поближе к ней. */
  follow(x, z) { if (SHELTERS.length <= NEAR || Math.hypot(x - (this.x ?? 1e9), z - this.z) < 6) return; this.x = x; this.z = z; const d = (h) => Math.hypot(h[0] - x, h[1] - z) - h[2]; [...SHELTERS].sort((a, b) => d(a) - d(b)).slice(0, NEAR).forEach((h, i) => { this.U.uBox.value[i].set(h[0], h[1], h[2], h[3]); this.U.uTurn.value[i].set(Math.cos(h[4]), Math.sin(h[4])); }); }
  set(season, mood, on) { const k = KINDS[season]; this.mesh.visible = on; this.g.instanceCount = k.n; this.U.uK.value.set(k.size, k.fall, k.sway, k.spin); this.U.uC.value.set(...k.c, k.a); this.U.uL.value.setScalar(mood.light * 0.95); }
}
