// Свет, видимый в самом воздухе: лучи солнца между деревьями и через окна, конусы под фонарями, луч фонарика и фар.
// Идём вдоль взгляда от камеры к стене и на каждом шаге смотрим в карты теней. Рисуется в тот же уменьшенный буфер, что и дым.
import * as THREE from 'three';
import { GI } from './light.js';
import { SUN_DIR, SUN_COLOR, MOOD, LAMP } from './mood.js';

/** Шагов вдоль взгляда на каждом уровне качества. */
export const STEPS = [0, 12, 20, 32];
export const CONES = 3;

export class Rays {
  constructor(fx) {
    this.fx = fx; const F = fx.uniforms, arr = () => Array.from({ length: CONES }, () => new THREE.Vector4());
    this.u = { uDepth: F.uDepth, uNF: F.uNF, uRes: F.uRes, uSh: F.uSh, uShM: F.uShM, uShOn: F.uShOn, uFar: GI.uFar, uFarM: GI.uFarM, uPool: GI.uPool, uGIb: GI.uGIb, uPoolC: GI.uPoolC, uSun: { value: SUN_DIR }, uSunC: { value: new THREE.Vector3() }, uAir: { value: new THREE.Vector4(0.001, 70, 0, 1) }, uCP: { value: arr() }, uCD: { value: arr() }, uCC: { value: arr() }, uN: { value: 20 }, uCones: { value: 0 }, uHome: { value: new THREE.Vector3() } };
    const mat = this.mat = new THREE.ShaderMaterial({ uniforms: this.u, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation,
      vertexShader: 'varying vec3 vD; void main(){ vD=vec3(position.x/projectionMatrix[0][0],position.y/projectionMatrix[1][1],-1.)*mat3(viewMatrix); gl_Position=vec4(position.xy,0.,1.); }',
      fragmentShader: /* glsl */`
        precision highp float; varying vec3 vD; uniform sampler2D uDepth, uPool; uniform vec2 uNF, uRes; uniform highp sampler2DShadow uSh, uFar; uniform mat4 uShM, uFarM; uniform float uShOn; uniform vec4 uGIb, uAir, uCP[${CONES}], uCD[${CONES}], uCC[${CONES}]; uniform vec3 uSun, uSunC, uPoolC, uHome; uniform int uN, uCones;
        float lit(vec3 w){ vec3 s=(uShM*vec4(w,1.)).xyz; if(uShOn>.5&&all(greaterThan(s,vec3(.01)))&&all(lessThan(s,vec3(.99)))) return texture(uSh,vec3(s.xy,s.z-.0012));
          s=(uFarM*vec4(w,1.)).xyz; if(any(lessThan(s,vec3(0.)))||any(greaterThan(s,vec3(1.)))) return 1.; return texture(uFar,vec3(s.xy,s.z-.0006)); }
        void main(){
          float z=texture2D(uDepth,gl_FragCoord.xy/uRes).x, sz=min(uNF.x*uNF.y/(uNF.y-z*(uNF.y-uNF.x)),uAir.y), l=length(vD); vec3 d=vD/l; float far=sz*l, j=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
          float c=dot(d,uSun), g=.72, ph=.0796*(.35+.65*(1.-g*g)/pow(1.+g*g-2.*g*c,1.5)); vec3 S=vec3(0.); float n=float(uN), was=0.;
          for(int i=0;i<uN;i++){
            float q=(float(i)+1.)/n, t1=far*q*q, dt=t1-was, t=was+dt*j; was=t1; vec3 p=cameraPosition+d*t; float a=uAir.x*exp(-max(p.y,0.)/38.)*(1.+uAir.z*exp(-t*t*.006))*dt, T=exp(-uAir.x*t);
            if(uAir.w>0.) S+=uSunC*(ph*lit(p)*a*T);
            if(uPoolC.x>.01&&p.y<8.){ float h=clamp(1.-p.y/7.2,0.,1.); S+=uPoolC*(texture2D(uPool,(p.xz-uGIb.xy)*uGIb.zw).r*smoothstep(7.4,5.5,p.y)*(.35+.65*(1.-h))*a*T*.55); }
            for(int k=0;k<uCones;k++){ vec3 o=p-uCP[k].xyz; float r=length(o), e=dot(o,uCD[k].xyz)/max(r,.01); S+=uCC[k].rgb*(smoothstep(uCD[k].w,mix(uCD[k].w,1.,.55),e)*a*T*.05/(1.+r*r*.25)*smoothstep(uCP[k].w,uCP[k].w*.3,r)); }
          }
          gl_FragColor=vec4(S,0.);
        }` });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = -5; this.mesh.visible = false; fx.scene.add(this.mesh); this.level = 0;
  }

  setLevel(l) { this.level = l; this.u.uN.value = STEPS[l]; this.mesh.visible = l > 0; }
  /** room — 0 на улице, 1 в тёмной комнате: там пыль в луче видно гораздо лучше. haze — взвесь после взрыва. cones — [[точка, направление, косинус, дальность, цвет]]. */
  update(sun, room, haze, cones) {
    if (!this.level) return; const u = this.u, M = MOOD, k = sun.intensity; u.uSunC.value.set(SUN_COLOR.r, SUN_COLOR.g, SUN_COLOR.b).multiplyScalar(k); u.uAir.value.set(M.air * 0.9 + 0.006 * Math.min(1.5, haze), 48 + 42 * (1 - room), room * 9, k > 0.2 ? 1 : 0);
    const n = Math.min(CONES, cones.length); u.uCones.value = n; for (let i = 0; i < n; i++) { const [p, d, c, far, col] = cones[i]; u.uCP.value[i].set(p.x, p.y, p.z, far); u.uCD.value[i].set(d.x, d.y, d.z, c); u.uCC.value[i].set(...col, 1); }
    this.fx.visible = true;
  }
}
