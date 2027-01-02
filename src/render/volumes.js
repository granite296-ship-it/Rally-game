// Объёмный огонь и огненные шары. Никаких картинок, повёрнутых к камере: луч шагает сквозь коробку с пламенем,
// плотность берётся из трёхмерного шума, поэтому огонь можно обойти кругом, а предметы стоят прямо в нём.

import * as THREE from 'three';
import { clamp } from '../core/math.js';
import { Tongues } from './flat.js';
import { GI } from './light.js';

/** Бесшовный трёхмерный шум, четыре независимых канала. Складки и клубы из него делает сам шейдер. */
export function noise3D(n = 32) {
  const d = new Uint8Array(n * n * n * 4), h = (x, y, z, s) => { let v = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 2147483647) + Math.imul(s, 1274126177); v = Math.imul(v ^ (v >>> 13), 1103515245); return ((v ^ (v >>> 16)) >>> 0) / 4294967295; };
  const out = new Float32Array(n * n * n);
  for (let c = 0; c < 4; c++) {
    out.fill(0); let sum = 0;
    for (const [p, a] of [[4, 0.62], [8, 0.30], [16, 0.08]]) {
      sum += a; const L = new Float32Array(p * p * p); for (let z = 0; z < p; z++) for (let y = 0; y < p; y++) for (let x = 0; x < p; x++) L[(z * p + y) * p + x] = h(x, y, z, c * 7 + p);
      const I = [], F = []; for (let i = 0; i < n; i++) { const q = (i / n) * p, k = Math.floor(q), f = q - k; I.push(k % p); F.push(f * f * f * (f * (f * 6 - 15) + 10)); }
      for (let z = 0, o = 0; z < n; z++) { const z0 = I[z] * p, z1 = ((I[z] + 1) % p) * p, fz = F[z]; for (let y = 0; y < n; y++) { const a0 = (z0 + I[y]) * p, a1 = (z0 + (I[y] + 1) % p) * p, b0 = (z1 + I[y]) * p, b1 = (z1 + (I[y] + 1) % p) * p, fy = F[y];
        for (let x = 0; x < n; x++, o++) { const i = I[x], j = (i + 1) % p, fx = F[x], m = (q, w) => q + (w - q) * fx, A = m(L[a0 + i], L[a0 + j]), B = m(L[a1 + i], L[a1 + j]), C = m(L[b0 + i], L[b0 + j]), D = m(L[b1 + i], L[b1 + j]), u = A + (B - A) * fy, v = C + (D - C) * fy; out[o] += a * (u + (v - u) * fz); } } }
    }
    for (let i = 0; i < out.length; i++) d[i * 4 + c] = clamp((out[i] / sum - 0.5) * 1.55 + 0.5, 0, 1) * 255;
  }
  const t = new THREE.Data3DTexture(d, n, n, n); t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.unpackAlignment = 1; t.needsUpdate = true; return t;
}

const FLAMES = 240, BALLS = 14, PLUMES = 18, STAND = 13;
const BLEND = { transparent: true, depthTest: false, depthWrite: false, toneMapped: false, premultipliedAlpha: true, side: THREE.BackSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor };
const boxes = (cap, names) => {
  const b = new THREE.BoxGeometry(2, 2, 2), g = new THREE.InstancedBufferGeometry(); g.index = b.index; g.setAttribute('position', b.attributes.position); g.instanceCount = 0;
  return [g, names.map((n) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, a); return a; })];
};
// вход и выход луча из коробки, с остановкой на ближайшей поверхности сцены
const RAY = /* glsl */`
  uniform sampler3D uN; uniform sampler2D uDepth; uniform vec2 uNF, uRes; uniform float uT, uQ, uSoft; uniform vec3 uFwd;
  float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }
  float jit(vec2 p){ if(uSoft<.5) return ign(p+fract(uT*7.)*61.); vec2 c=mod(floor(p),3.); return fract((3.*mod(c.x+c.y,3.)+mod(c.x+2.*c.y,3.)+.5)/9.+fract(uT*7.)); } // девять разных сдвигов в каждом квадрате 3×3: размыв того же размера убирает сетку без остатка
  bool span(vec3 lo, vec3 hi, vec3 rd, out float t0, out float t1){
    vec3 v=1./(abs(rd)+1e-5)*sign(rd+1e-9), a=(lo-cameraPosition)*v, b=(hi-cameraPosition)*v, mn=min(a,b), mx=max(a,b);
    float z=texture2D(uDepth,gl_FragCoord.xy/uRes).x, sz=uNF.x*uNF.y/(uNF.y-z*(uNF.y-uNF.x));
    t0=max(max(mn.x,mn.y),max(mn.z,.10)); t1=min(min(mx.x,min(mx.y,mx.z)), sz/max(.05,dot(rd,uFwd))); return t1>t0; }`;

export class Volumes {
  constructor(fx) {
    const U = fx.uniforms; this.fx = fx; this.noise = noise3D();
    this.u = { uN: { value: this.noise }, uT: { value: 0 }, uQ: { value: 1 }, uSoft: { value: 0 }, uGain: { value: 1 }, uFwd: { value: new THREE.Vector3(0, 0, -1) }, uDepth: U.uDepth, uNF: U.uNF, uRes: U.uRes, uSun: U.uSun, uSunC: U.uSunC, uAmb: U.uAmb, uFog: U.uFog, uFogD: U.uFogD, uFire: U.uFire };
    this.load = 1; this.steps = 1; this.grain = 1; this.flat = false; this.shady = true; this.veils = []; this.list = []; this.nf = 0; this.linger = 20; this.tall = 1; this.most = BALLS; this.stand = STAND; this.tongues = new Tongues(fx);
    const [g, a] = boxes(FLAMES, ['aP', 'aS', 'aB', 'aK']); this.fa = a;
    this.flames = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.u, ...BLEND,
      vertexShader: /* glsl */`
        attribute vec4 aP, aS, aB, aK; varying vec3 vW; flat varying vec3 vLo, vHi, vC, vR; flat varying vec4 vB, vCut; flat varying vec2 vK;
        void main(){ vCut=aK; float m=.16+.20*aS.y; vec3 b=vec3(aB.x,0.,aB.y); vC=aP.xyz; vR=aS.xyz; vB=vec4(aB.xyz,aP.w); vK=vec2(aS.w,aB.w);
          vLo=aP.xyz+min(b,0.)-vec3(aS.x+m,0.,aS.z+m); vHi=aP.xyz+max(b,0.)+vec3(aS.x+m,aS.y,aS.z+m);
          vW=mix(vLo,vHi,position*.5+.5); gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.); }`,
      fragmentShader: /* glsl */`
        varying vec3 vW; flat varying vec3 vLo, vHi, vC, vR; flat varying vec4 vB, vCut; flat varying vec2 vK; uniform float uGain; ${RAY}
        void main(){
          vec3 rd=normalize(vW-cameraPosition); float t0,t1; if(!span(vLo,vHi,rd,t0,t1)) discard;
          float n=clamp(ceil((t1-t0)*13.*uQ),5.,24.*min(uQ,1.)+2.), dt=(t1-t0)/n, T=1., H=vR.y, up=uT*(.50+.20*sqrt(H))*vB.z; vec3 C=vec3(0.), sd=vec3(vB.w*7.3,vB.w*3.1,vB.w*5.7);
          t0+=dt*jit(gl_FragCoord.xy);
          for(int i=0;i<26;i++){ if(float(i)>=n||T<.04) break;
            vec3 q=cameraPosition+rd*(t0+dt*float(i))-vC; float y=q.y/H; if(y<0.||y>1.||dot(q.xz,vCut.xy)>vCut.z) continue; // за целую наружную стену пламя не пролезает
            q.xz-=vB.xy*y*y;
            vec4 a=texture(uN,vec3(q.x*.36,(q.y-up)*.20,q.z*.36)+sd);                       // медленное дыхание всего факела
            q.xz+=(a.rg-.5)*(.10+.62*y)*min(1.,.35+H*.45);
            vec4 b=texture(uN,vec3(q.x*.92,(q.y-up*1.15)*.34,q.z*.92)+sd.zxy);
            vec2 e=abs(q.xz)/((vR.xz+.10)*(1.02-.62*y)); float r=sqrt(dot(e*e,e*e)); r=sqrt(r);
            float sheet=1.-abs(2.*b.b-1.);                                                    // пламя горит тонкими полотнищами, внутри оно прозрачнее
            float f=(1.-r)*.95+(b.r-.5)*2.5-y*1.28+.42+.25*(a.b-.5); if(f<-.3) continue;
            #ifndef LITE
            f+=(texture(uN,vec3(q.x*2.3,(q.y-up*1.35)*.95,q.z*2.3)+sd.yzx).g-.5)*.85;
            #endif
            f*=smoothstep(1.,.86,y);
            float d=smoothstep(.0,.42,f); if(d<.01) continue;
            float h=clamp(f*.62+sheet*.34-y*.30+.10,0.,1.);
            vec3 k=mix(vec3(.55,.035,.002),vec3(1.,.17,.010),smoothstep(.06,.36,h)); k=mix(k,vec3(1.,.36,.045),smoothstep(.34,.66,h)); k=mix(k,vec3(1.,.62,.19),smoothstep(.66,1.,h));
            float g=d*(.28+1.25*sheet*sheet)*(.35+2.6*h*h)*smoothstep(0.,.07,q.y+.02);
            C+=T*k*g*dt*5.0; T*=exp(-d*dt*(2.2+2.2*(1.-h)));
          }
          float al=1.-T; if(al<.004) discard; C*=vK.x*vK.y*uGain; gl_FragColor=vec4(C,al*.75*min(1.,vK.x*1.4));
        }` }));
    const [gb, ab] = boxes(BALLS, ['aP', 'aS', 'aB', 'aC']); this.ba = ab;
    this.balls = new THREE.Mesh(gb, new THREE.ShaderMaterial({ uniforms: this.u, ...BLEND,
      vertexShader: /* glsl */`
        attribute vec4 aP, aS, aB, aC; varying vec3 vW; flat varying vec3 vLo, vHi; flat varying vec4 vP, vS, vB, vC;
        void main(){ vP=aP; vS=aS; vB=aB; vC=aC; vec3 r=vec3(aP.w,aP.w*aS.w,aP.w)*1.32; vLo=aP.xyz-r; vLo.y=max(vLo.y,aB.w); vHi=aP.xyz+r; vW=mix(vLo,vHi,position*.5+.5); gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.); }`,
      // aP центр и радиус; aS жар, размыв, плотность, сплюснутость; aB зерно, закрут, мелкость, пол; aC цвет сажи и свет изнутри
      fragmentShader: /* glsl */`
        varying vec3 vW; flat varying vec3 vLo, vHi; flat varying vec4 vP, vS, vB, vC; ${RAY} uniform vec3 uSun, uSunC, uAmb, uFog; uniform float uFogD; uniform vec4 uFire[3];
        vec4 wp; // крупная неровность шара: считается раз на шаг, тень берёт её же
        #ifdef LITE
          #define FINE false
        #else
          #define FINE fine
        #endif
        float lump(vec3 p){ // грубая плотность в сторону солнца: один отсчёт шума вместо шести
          vec3 q=(p-vP.xyz)/vP.w; q.y/=vS.w; q+=wp.rgb*(.80+.25*vS.y); float r=length(q)*(1.-1.15*wp.a); if(r>1.35) return 0.;
          float a=1.-abs(2.*texture(uN,q*vB.z*.30+vB.x*vec3(3.1,7.7,5.3)).r-1.); return smoothstep(0.,.2+.55*vS.y,1.-r+(a-.60)*1.02-vS.y*.72); }
        float jet(vec3 e, float k){ return .20+1.25*smoothstep(.42,.86,texture(uN,e*.62+vB.x*vec3(3.1,7.7,5.3)).r*.72+k*.28)*(.55+.6*max(e.y,0.)); }
        float shade(vec3 p){ vec3 q=(p-vP.xyz)/vP.w; q.y=q.y/vS.w+(-vB.y-1.)*dot(q,q)*.9; float r=length(q), len=jet(q/max(r,1e-3),.5); return smoothstep(0.,.5,(len-r)/max(len,.1)*.9-vS.y*1.1); }
        vec2 dens(vec3 p, bool fine){ // x плотность, y складка
          vec3 q=(p-vP.xyz)/vP.w; q.y/=vS.w; float r=length(q); if(r>1.3) return vec2(0.);
          if(vB.y<0.){ // выброс: струи грунта веером, каждая — луч шума, идущий из центра; со временем концы клонит вниз
            q.y+=(-vB.y-1.)*dot(q,q)*.9; r=length(q); vec3 e=q/max(r,1e-3); if(r>1.45*(.55+.6*max(e.y,0.))+.62) return vec2(0.); float len=jet(e,texture(uN,e*1.5+vB.x).g), slack=.615-vS.y*1.1; if((len-r)/max(len,.1)*.9<-slack) return vec2(0.); // дальше самой длинной струи ничего нет
            float w=texture(uN,vec3(q*vB.z*.55)-e*uT*.02+vB.x).b, w2=FINE?texture(uN,q*vB.z*1.6+vB.x).a:.5, d=(len-r)/max(len,.1)*.9+(w-.5)*.85+(w2-.5)*.5-vS.y*1.1-.06; return vec2(smoothstep(0.,.34,d)*(1.-.45*r),w*.6+w2*.4); }
          wp=texture(uN,q*.30+vB.x*vec3(1.3,2.9,4.1))-.5; if(r-.45>1.3) return vec2(0.); q+=wp.rgb*(.80+.25*vS.y); r=length(q)*(1.-1.15*wp.a); // крупная неровность: шар расползается на доли
          float rho=length(q.xz); vec2 o=vec2(rho-.52,q.y), w=rho>1e-3?q.xz/rho:vec2(1.,0.); float an=vB.y*exp(-dot(o,o)*3.2), cs=cos(an), sn=sin(an); o=mat2(cs,sn,-sn,cs)*o; // тор катится сам в себя
          vec3 s=vec3(w*(.52+o.x),o.y).xzy*vB.z+vB.x*vec3(3.1,7.7,5.3);
          float a=1.-abs(2.*texture(uN,s*.30).r-1.), b=1.-abs(2.*texture(uN,s*.66+.3).g-1.), c=FINE?1.-abs(2.*texture(uN,s*1.5+.7).b-1.):.5;
          float n=a*.60+b*.29+c*.11, d=1.-r+(n-.64)*(1.02+.35*vS.y)-vS.y*.72; return vec2(smoothstep(0.,.15+.55*vS.y,d)*(.55+.45*smoothstep(0.,.5,d)),n); }
        vec3 glow(float t){ return vec3(1.,.30,.045)*pow(t,1.7)*7.+vec3(1.,.55,.16)*pow(t,4.)*15.+vec3(1.,.86,.6)*pow(t,9.)*34.; }
        void main(){
          vec3 rd=normalize(vW-cameraPosition); float t0,t1; if(!span(vLo,vHi,rd,t0,t1)) discard;
          vec3 m=vP.xyz-cameraPosition; vec3 iq=vec3(1.,1./vS.w,1.); vec3 om=m*iq, od=rd*iq; float A=dot(od,od), B=dot(om,od)/A, D=B*B-(dot(om,om)-1.69*vP.w*vP.w)/A; if(D<=0.) discard; D=sqrt(D); t0=max(t0,B-D); t1=min(t1,B+D); if(t1<=t0) discard;
          float n=floor(mix(10.,vB.y<0.?20.:26.,clamp((t1-t0)/(2.4*vP.w),0.,1.))*clamp(uQ,.3,1.))+3., dt=(t1-t0)/n, T=1., K=vS.z*9./vP.w, zc=t0; vec3 C=vec3(0.); t0+=dt*jit(gl_FragCoord.xy);
          float cold=smoothstep(.9,.25,vS.x), ph=.72+.5*pow(max(dot(rd,uSun),0.),4.);
          for(int i=0;i<32;i++){ if(float(i)>=n||T<.03) break; vec3 p=cameraPosition+rd*(t0+dt*float(i)); vec2 d=dens(p,true); if(d.x<.01) continue;
            float a=1.-exp(-d.x*dt*K), sh=(vB.y<0.?shade(p+uSun*vP.w*.3):lump(p+uSun*vP.w*.28))*1.55, h=clamp((p.y-vP.y)/vP.w/vS.w*.5+.5,0.,1.);
            vec3 c=vC.rgb*(uSunC*exp(-sh*2.3)*ph+uAmb*(.35+.65*h)*(.5+.5*d.y));
            for(int k=0;k<3;k++){ vec3 df=uFire[k].xyz-p; c+=vC.rgb*vec3(1.,.36,.09)*uFire[k].w*6./(.5+dot(df,df)); }
            float cr=1.-d.y, l=length(p-vP.xyz)/vP.w, t=vS.x*mix(1.12-.30*l,.10+1.75*cr*cr+.25*(1.-l),cold)*(.72+.5*d.y*(1.-cold)+.25*cold);
            c+=glow(clamp(t,0.,1.15))*vC.w*smoothstep(.05,.22,t); C+=T*a*c; T*=1.-a; }
          float al=1.-T; if(al<.004) discard; float fg=1.-exp(-zc*zc*uFogD*uFogD); C=mix(C,uFog*al,fg*(1.-.7*min(1.,vS.x))); gl_FragColor=vec4(C,al*mix(1.,.7,smoothstep(.5,1.,vS.x)));
        }` }));
    const [gp, ap] = boxes(PLUMES, ['aP', 'aS', 'aB', 'aC']); this.pa = ap; this.stacks = [];
    this.plumes = new THREE.Mesh(gp, new THREE.ShaderMaterial({ uniforms: this.u, ...BLEND,
      // aP низ столба и радиус у основания; aS высота, где он уже оторвался от огня, густота, зерно; aB снос ветром, расширение, скорость; aC цвет и отсвет огня снизу
      vertexShader: /* glsl */`
        attribute vec4 aP, aS, aB, aC; varying vec3 vW; flat varying vec3 vLo, vHi; flat varying vec4 vP, vS, vB, vC;
        void main(){ vP=aP; vS=aS; vB=aB; vC=aC; float h=aS.x, r=(aP.w+h*aB.z*2.15)*1.2; vec3 b=vec3(aB.x,0.,aB.y)*h; vLo=aP.xyz+min(b,0.)-vec3(r,0.,r); vHi=aP.xyz+max(b,0.)+vec3(r,h,r); vLo.y+=aS.y*h;
          vW=mix(vLo,vHi,position*.5+.5); gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.); }`,
      fragmentShader: /* glsl */`
        varying vec3 vW; flat varying vec3 vLo, vHi; flat varying vec4 vP, vS, vB, vC; ${RAY} uniform vec3 uSun, uSunC, uAmb, uFog; uniform float uFogD; uniform vec4 uFire[3];
        vec2 mw; float sc; // sc — у высокого столба и клубы крупнее
        float wid(float h, float y){ return vP.w+h*vB.z*(.45+1.7*y*y); } // чем выше, тем шире расходится
        bool around(vec3 p){ vec3 q=p-vP.xyz; float y=q.y/vS.x; if(y<vS.y||y>1.) return false; q.xz-=vB.xy*q.y*(.35+.65*y); return length(q.xz)<wid(q.y,y)*(1.35+.75*min(1.,q.y*.35)); } // без шума: попал ли вообще в столб
        float lump(vec3 p){ vec3 q=p-vP.xyz; float y=q.y/vS.x; if(y>1.) return 0.; q.xz-=vB.xy*q.y*(.35+.65*y)-mw; float R=wid(q.y,y), r=length(q.xz)/R; if(r>1.35) return 0.;
          float a=1.-abs(2.*texture(uN,vec3(q.x*sc,q.y*sc-uT*vB.w,q.z*sc)*.19*vec3(1.,.8,1.)+vS.w*3.1).r-1.); return smoothstep(0.,.4+.3*y,1.-r+(a-.58)*(1.05+.9*y)-.30*y)*smoothstep(1.,.45,y)*(1.-.75*y); }
        vec2 dens(vec3 p){
          vec3 q=p-vP.xyz; float y=q.y/vS.x; if(y<vS.y||y>1.) return vec2(0.); q.xz-=vB.xy*q.y*(.35+.65*y); float R=wid(q.y,y), w=q.y*sc-uT*vB.w; if(length(q.xz)>R*(1.35+.75*min(1.,q.y*.35))) return vec2(0.);
          vec2 m=(texture(uN,vec3(q.x*sc*.05,w*.045,q.z*sc*.05)+vS.w).rg-.5)*R*1.7*min(1.,q.y*.35); q.xz+=m; mw=m; float r=length(q.xz)/R; if(r>1.35) return vec2(0.);
          vec3 u=vec3(q.x*sc,w,q.z*sc); float a=1.-abs(2.*texture(uN,u*.19*vec3(1.,.8,1.)+vS.w*3.1).r-1.), b=1.-abs(2.*texture(uN,u*.44+vS.w*1.7).g-1.);
          #ifdef LITE
          float c=.55;
          #else
          float c=1.-abs(2.*texture(uN,u*1.05).b-1.);
          #endif
          float k=smoothstep(0.,5.,q.y), n=mix(b*.62+c*.38,a*.56+b*.31+c*.13,k), d=1.-r+(n-.60)*(1.05+.9*y)-.30*y; float e=smoothstep(1.,.45,y)*(1.-.75*y)*smoothstep(vS.y-.001,vS.y+.10,y+.0001)*smoothstep(-.1,1.4,q.y);
          return vec2(smoothstep(0.,.30+.35*y,d)*e,n); }
        void main(){
          vec3 rd=normalize(vW-cameraPosition); float t0,t1; if(!span(vLo,vHi,rd,t0,t1)) discard;
          sc=pow(clamp(30./vS.x,.02,1.),.62);
          { float s=(t1-t0)/14., a=-1., b=t0; for(int i=0;i<15;i++){ float t=t0+s*float(i); if(around(cameraPosition+rd*t)){ if(a<0.) a=t; b=t; } } if(a<0.) discard; t0=max(t0,a-s); t1=min(t1,b+s); } // отрезать пустоту: шаги тратятся только на сам дым
          float n=floor(mix(8.,26.,clamp((t1-t0)/12.,0.,1.))*clamp(uQ,.3,1.))+3., dt=(t1-t0)/n, T=1., zc=-1.; vec3 C=vec3(0.); t0+=dt*jit(gl_FragCoord.xy); float ph=.72+.6*pow(max(dot(rd,uSun),0.),4.);
          for(int i=0;i<34;i++){ if(float(i)>=n||T<.03) break; float t=t0+dt*float(i); vec3 p=cameraPosition+rd*t; vec2 d=dens(p); if(d.x<.01) continue; if(zc<0.) zc=t;
            float q=p.y-vP.y, R=wid(q,clamp(q/vS.x,0.,1.)), K=vS.z/(.35+R*.55), a=1.-exp(-d.x*dt*K), sh=lump(p+uSun*R*.62)*R*K*.8;
            vec3 c=vC.rgb*(uSunC*exp(-sh)*ph*(.75+.5*d.y)+uAmb*(.45+.55*d.y)*(.55+.45*exp(-sh*.5)));
            c+=vec3(1.,.24,.035)*vC.w*exp(-q*1.5/(.5+vP.w))*.34*(1.1-d.y); for(int k=0;k<3;k++){ vec3 df=uFire[k].xyz-p; c+=vC.rgb*vec3(1.,.36,.09)*uFire[k].w*6./(.5+dot(df,df)); }
            C+=T*a*c; T*=1.-a; }
          float al=1.-T; if(al<.004) discard; float fg=1.-exp(-zc*zc*uFogD*uFogD); gl_FragColor=vec4(mix(C,uFog*al,fg),al);
        }` }));
    for (const [m, o] of [[this.plumes, 1], [this.balls, 1.5], [this.flames, 4]]) { m.frustumCulled = false; m.renderOrder = o; fx.scene.add(m); }
  }

  // ------------------------------------------------------------ языки пламени: список собирается каждый кадр заново
  begin() { this.nf = 0; this.area = 0; this.tongues.begin(); }
  /** Качество дыма из настроек: на низком меньше шагов луча и столбов и нет мелкого зерна. */
  setLevel(l) { this.level = l; this.steps = [0.5, 0.62, 0.8, 1.15][l]; this.most = [5, 8, 11, 14][l]; this.stand = [5, 8, 11, 13][l]; const lite = l < 2; for (const m of [this.flames, this.balls, this.plumes]) { const D = m.material.defines; if (!!D.LITE !== lite) { if (lite) D.LITE = 1; else delete D.LITE; m.material.needsUpdate = true; } } }
  /** Вид огня и дыма: плоские клубы, как раньше, или объёмные. Очаги, копоть и время дыма от него не зависят. */
  setFlat(on) { on = !!on; if (on === this.flat) return; this.flat = on; this.list.length = this.nf = 0; this.near = null; for (const m of [this.flames, this.balls, this.plumes, this.tongues.mesh]) m.geometry.instanceCount = 0; }
  /** x y z — середина основания, rx rz — полуразмеры, h — высота, (bx,bz) — куда отклоняется верхушка, в метрах. */
  flame(x, y, z, rx, h, rz, heat, seed, bx = 0, bz = 0, gain = 1, speed = 1, cut = null) {
    if (this.nf >= FLAMES || h < 0.05) return; const o = this.nf++ * 4, [P, S, B, K] = this.fa.map((a) => a.array); K[o] = cut ? cut[0] : 0; K[o + 1] = cut ? cut[1] : 0; K[o + 2] = cut ? cut[2] - x * cut[0] - z * cut[1] : 9;
    P[o] = x; P[o + 1] = y; P[o + 2] = z; P[o + 3] = seed; S[o] = rx; S[o + 1] = h; S[o + 2] = rz; S[o + 3] = heat; B[o] = bx; B[o + 1] = bz; B[o + 2] = speed; B[o + 3] = gain;
  }
  end(cam) {
    this.tongues.uT.value = this.u.uT.value; this.tongues.uGain.value = this.u.uGain.value; this.tongues.end(); if (this.flat) { this.fcover = 0; return; }
    const n = this.nf, [P, , S] = [this.fa[0].array, 0, this.fa[1].array], c = cam.position, f = cam.projectionMatrix.elements[5] / 2; let cover = 0;
    for (let i = 0; i < n; i++) { const o = i * 4, d = Math.max(0.5, Math.hypot(P[o] - c.x, P[o + 1] - c.y, P[o + 2] - c.z)), k = f / d; cover += Math.min(1.2, (S[o + 1] + 0.2) * k) * Math.min(1.2, 2 * (Math.max(S[o], S[o + 2]) + 0.3) * k / (cam.aspect || 1)); }
    this.fcover = cover; this.flames.geometry.instanceCount = n; if (n) for (const a of this.fa) { a.clearUpdateRanges(); a.addUpdateRange(0, n * 4); a.needsUpdate = true; }
  }

  // ------------------------------------------------------------ огненные шары
  /**
   * R — конечный радиус, life — сколько живёт, rise — скорость всплытия, c — цвет сажи, hot — начальный жар, cool — как быстро гаснет,
   * roll — закрут в гриб, lag — сколько ещё плотный дым стоит до распада, floor — ниже не опускается.
   */
  ball(x, y, z, o) {
    if (this.flat) return;
    if (this.list.length >= this.most) { let k = 0; this.list.forEach((b, i) => { if (b.t / b.life * (1 + 2 / b.R) > this.list[k].t / this.list[k].life * (1 + 2 / this.list[k].R)) k = i; }); this.list.splice(k, 1); }
    this.list.push({ x, y, z, t: 0, seed: Math.random() * 9, R: 2, life: 3, rise: 1.5, grow: 9, hot: 1.15, cool: 1.6, c: [0.05, 0.045, 0.04], roll: 1.2, squash: 1, dens: 1, lag: 0.25, floor: 0, fine: 2.2, glow: 1, vx: 0, vz: 0, wait: 0, ...o }); const b = this.list.at(-1), s = this.sky?.(x, y, z) ?? 1; if (s < 0.7) b.c = b.c.map((v) => v * (0.15 + 1.2 * s)); // в тёмной комнате дым не светится сам
  }
  // ------------------------------------------------------------ тени от дыма
  /** В плоском стиле шаров нет, поэтому клуб для тени заводим отдельно. */
  veil(x, y, z, R, life, k = 1.6, rise = 1.5) { if (this.flat && this.shady) { if (this.veils.length > 20) this.veils.shift(); this.veils.push({ x, y, z, R, life, k, rise, t: 0 }); } }
  /** Дюжина самых заметных клубов и кусков столбов уходит в общий свет: сквозь них солнце доходит до земли и стен слабее. */
  shade(dt, cam, wind) {
    const N = 12, L = this.shady ? (this.cast ??= []) : []; L.length = 0; const c = cam.position, put = (x, y, z, R, k) => { if (k > 0.05) L.push({ x, y, z, R, k, w: k * R * R / (30 + Math.hypot(x - c.x, z - c.z)) }); };
    GI.uSmkT.value = (GI.uSmkT.value + dt * 0.55) % 628.318; if (!this.shady) { GI.uSmkN.value = 0; return; }
    for (const b of this.list) { if (b.wait > 0) continue; const g = 1 - Math.exp(-b.grow * b.t), er = clamp((b.k - b.lag) / (1 - b.lag), 0, 1); put(b.x, b.y, b.z, b.R * (0.16 + 0.84 * g) * (1.05 + 0.35 * b.k), 2.3 * b.dens * (1 - er) ** 1.4); }
    for (let i = this.veils.length - 1; i >= 0; i--) { const v = this.veils[i]; v.t += dt; if (v.t > v.life) { this.veils.splice(i, 1); continue; } const u = v.t / v.life; v.y += v.rise * Math.exp(-v.t * 0.4) * dt; v.x += wind.x * 0.8 * dt; v.z += wind.z * 0.8 * dt; put(v.x, v.y, v.z, v.R * (0.3 + 0.7 * (1 - Math.exp(-v.t * 5))) * (1 + 0.5 * u), v.k * (1 - u) ** 1.2); }
    for (const q of this.stacks) for (let i = 0; i < 4; i++) { const u = [0.1, 0.27, 0.5, 0.78][i], y = q.h * u; if (u < q.cut) continue; const e = y * (0.35 + 0.65 * u) * 0.4, R = q.r + y * (q.fat || 0.13) * (0.45 + 1.7 * u * u); put(q.x + wind.x * e, q.y + y, q.z + wind.z * e, Math.max(R * 1.35, q.h * 0.13), 2.4 * q.k * (1 - 0.55 * u) * (1 - q.cut * 0.6)); }
    L.sort((a, b) => b.w - a.w); const n = Math.min(N, L.length), { uSmk, uSmkK, uSmkN } = GI; for (let i = 0; i < n; i++) { uSmk.value[i].set(L[i].x, L[i].y, L[i].z, L[i].R); uSmkK.value[i] = L[i].k; } uSmkN.value = n;
  }
  // ------------------------------------------------------------ столбы дыма
  /** Столб от бомбы: бьёт вверх за пару секунд, живёт сам по себе t секунд и отрывается от земли. */
  column(x, y, z, r, h, t, tone, k = 1, hot = 0.6, stand = true) {
    const L = this.stacks; if (this.span === 0) return; t = this.span > 0 ? this.span : t * this.linger; let own = null, n = 0; for (const q of L) if (q.self > 0 && !q.cut) { n++; if (!own || q.r * q.k + q.born * 1e-4 < own.r * own.k + own.born * 1e-4) own = q; }
    if (n >= this.stand && own) own.self = 1e-3; // самый жидкий и старый уступает место: отрывается и уплывает
    if (L.length >= PLUMES) { let i = L.findIndex((q) => q.cut); if (i < 0) i = L.findIndex((q) => q.self); if (i < 0) return; L.splice(i, 1); }
    L.push({ stand, born: this.u.uT.value, deep: k, next: 2, key: null, x, y, z, r, k: k * 0.7, want: k, h: 2, cut: 0, max: h, seed: Math.random() * 7, tone, hot, t: 0, self: Math.max(t, 2.5), fat: 0.15 * Math.min(1, (27 / Math.max(1, h)) ** 0.12) });
  }
  /** Сколько секунд дымится место удара. Уже стоящие столбы перестраиваются под новый срок. */
  setLinger(s) { for (const q of this.stacks) if (q.self > 0 && !q.cut) q.self *= s / this.linger; this.linger = s; }
  /**
   * Каждый кадр источник просит столб: key — чей он, r — радиус у огня, k — густота 0..1, hot — отсвет, h — высота, которую он набирает.
   * Перестали просить — низ отрывается от огня и столб уходит вверх.
   */
  plume(key, x, y, z, r, k, hot = 0.5, h = 26, tone = 0.035) {
    if (this.flat) return false;
    let q = this.stacks.find((q) => q.key === key && !q.cut); if (!q) { if (this.stacks.length >= PLUMES) return false; this.stacks.push(q = { key, x, y, z, r, k: 0, h: 0.5, cut: 0, max: h, seed: Math.random() * 7, tone, hot, t: 0 }); }
    q.ask = true; q.x += (x - q.x) * 0.05; q.y += (y - q.y) * 0.05; q.z += (z - q.z) * 0.05; q.r += (r - q.r) * 0.02; q.want = k; q.hot = hot; q.max = h; return true;
  }
  /** Плоский стиль: столб — это источник клубов. Чем их больше сразу, тем реже пыхает каждый. */
  puff(dt) {
    const L = this.stacks, fx = this.fx, all = Math.max(1, L.length / 5), r = () => Math.random() - 0.5;
    for (const q of L) { if (!q.ask && q.cut) continue; const S = 0.5 + 0.55 * q.r; q.emit = (q.emit || 0) + dt * (1.6 + 3.4 * q.k) * fx.mult / all;
      while (q.emit > 1) { q.emit--; const u = Math.random(), T = q.tone, c = T.length ? T : [T, T, T], w = 0.8 + 0.5 * u, up = this.tall ** 0.5, big = Math.max(1, q.max / 34), life = clamp(q.max * up / 2.6, 2.5, 24) * (0.7 + 0.6 * u);
        fx.add(q.x + r() * q.r * 1.6, q.y + 0.3 + Math.random() * 0.5, q.z + r() * q.r * 1.6, r() * 0.7 * big ** 0.9, (1.5 + 1.7 * u + 0.5 * S) * up * big ** 0.75, r() * 0.7 * big ** 0.9, { life, s0: 0.5 * S, s1: (1.5 + 1.7 * u) * S * big ** 0.55, c: c.map((v) => v * w), a: 0.30 + 0.38 * q.k, t: q.hot * 0.5 * u, cool: 4, drag: 0.22, lift: 0.35, hard: u > 0.6 ? 1 : 0, swirl: 1.2, keep: true }); } }
  }
  stack(dt, cam, wind) {
    const L = this.stacks, e = cam.position, [P, S, B, C] = this.pa.map((a) => a.array); let n = 0;
    for (let i = L.length - 1; i >= 0; i--) { const q = L[i], top = q.max * this.tall; q.t += dt; if (q.self) { q.ask = q.t < q.self; q.hot *= Math.exp(-dt * 1.3); q.h += Math.min((top - q.h) * (1 - Math.exp(-dt * 0.85)), (3 + 0.03 * Math.max(0, top - q.h)) * dt);
        q.want = q.deep * (q.t < 9 ? 1 : 0.5 + 0.5 * Math.exp(-(q.t - 9) * 0.04)) * (0.9 + 0.1 * Math.sin(q.t * 0.23 + q.seed)); if (q.t > q.next && q.stand && this.ground && q.ask) { q.next = q.t + 1.5; q.y += (this.ground(q.x, q.y, q.z) - 0.2 - q.y) * 0.5; } } else q.h += (top - q.h) * (1 - Math.exp(-dt * 0.11)) + Math.min(2.2, top - q.h) * dt * 0.5; if (!q.ask) { q.cut = Math.min(1, q.cut + dt * 2.6 / q.h); q.want = q.k * 0.995; } q.ask = dt > 0 ? false : q.ask; q.k += (q.want - q.k) * (1 - Math.exp(-dt * 0.8)); if (q.cut >= 0.97 || (q.k < 0.02 && q.t > 4)) { L.splice(i, 1); continue; } q.d = Math.hypot(q.x - e.x, q.z - e.z); }
    if (this.flat) { this.puff(dt); return 0; }
    L.sort((a, b) => b.d - a.d); const wl = 0.20;
    for (const q of L) { const o = n++ * 4; P[o] = q.x; P[o + 1] = q.y; P[o + 2] = q.z; P[o + 3] = q.r; S[o] = q.h; S[o + 1] = q.cut; S[o + 2] = 3.4 * q.k * (1 - q.cut * 0.6); S[o + 3] = q.seed; B[o] = wind.x * wl * 2; B[o + 1] = wind.z * wl * 2; const lean = Math.min(1, 42 / q.h) ** 0.55; B[o] *= lean; B[o + 1] *= lean; B[o + 2] = (q.fat || 0.13) + 0.05 * q.cut; B[o + 3] = 2.1; const T = q.tone, c = T.length ? T : [T * 1.05, T, T * 0.96]; C[o] = c[0]; C[o + 1] = c[1]; C[o + 2] = c[2]; C[o + 3] = q.cut ? 0 : q.hot; }
    const f = cam.projectionMatrix.elements[5]; let cover = 0; for (const q of L) { const d = Math.max(1, q.d - q.r), w = (2 * (q.r + q.h * 0.12) * f) / d / (cam.aspect || 1) / 2; cover += Math.min(1, w) * Math.min(1, (q.h * f) / d / 2); } this.pcover = cover;
    this.plumes.geometry.instanceCount = n; if (n) for (const a of this.pa) { a.clearUpdateRanges(); a.addUpdateRange(0, n * 4); a.needsUpdate = true; }
    return n;
  }

  /** Шейдеры собираются на экране загрузки: первый взрыв не должен дёрнуть кадр. */
  warm(r, cam) { const L = [this.flames, this.balls, this.plumes, this.tongues.mesh, this.fx.mesh, this.fx.front]; for (const m of L) m.geometry.instanceCount = 1; r.compile(this.fx.scene, cam); r.render(this.fx.scene, cam); r.compile(this.fx.sparkScene, cam); for (const m of L) m.geometry.instanceCount = 0; }
  /** Сколько ещё больших шаров можно пустить. */
  get room() { return this.most - this.list.length; }
  /** Пожар потушен: столбы отрываются от земли и расходятся. */
  hush() { for (const q of this.stacks) if (q.self) q.self = Math.min(q.self, q.t + Math.random() * 1.5); }
  clear() { this.list.length = this.stacks.length = this.veils.length = GI.uSmkN.value = 0; this.tongues.begin(); this.tongues.end(); this.plumes.geometry.instanceCount = 0; this.nf = 0; this.flames.geometry.instanceCount = this.balls.geometry.instanceCount = 0; }

  update(dt, cam, wind) {
    const L = this.list, c = cam.position, [P, S, B, C] = this.ba.map((a) => a.array); this.u.uT.value = (this.u.uT.value + dt) % 7200; cam.getWorldDirection(this.u.uFwd.value);
    for (let i = L.length - 1; i >= 0; i--) { const b = L[i]; if (b.wait > 0 && (b.wait -= dt) > 0) continue; b.t += dt; if (b.t >= b.life) { L.splice(i, 1); continue; }
      const k = b.t / b.life; b.y += b.rise * (b.rise > 3 ? this.tall ** 0.7 : 1) * Math.exp(-b.t * 0.55) * dt; if (b.top) { const s = 0.03 * Math.max(0, b.top * this.tall - (b.up || 0)) * Math.min(1, b.t * 0.5) * dt; b.up = (b.up || 0) + s; b.y += s; } const w = Math.min(1, b.t * 0.3); b.x += (b.vx * Math.exp(-b.t * 2) + wind.x * w) * dt; b.z += (b.vz * Math.exp(-b.t * 2) + wind.z * w) * dt; b.k = k; b.d = Math.hypot(b.x - c.x, b.y - c.y, b.z - c.z); }
    L.sort((p, q) => q.d - p.d); let n = 0, cover = 0; const f = cam.projectionMatrix.elements[5]; this.near = null;
    for (const b of L) { if (b.wait > 0) continue; const o = n++ * 4, g = 1 - Math.exp(-b.grow * b.t), R = b.R * (0.16 + 0.84 * g) * (1 + 0.35 * b.k) * (b.top ? 1 + 2.7 * Math.min(1, (b.up || 0) / b.top) : 1), er = clamp((b.k - b.lag) / (1 - b.lag), 0, 1);
      P[o] = b.x; P[o + 1] = b.y; P[o + 2] = b.z; P[o + 3] = R; S[o] = b.hot * Math.exp(-b.cool * b.t); S[o + 1] = er ** 1.3; S[o + 2] = b.dens * (1 - er) ** 1.4; S[o + 3] = b.squash;
      B[o] = b.seed; B[o + 1] = b.roll * 1.05 * (1 - Math.exp(-b.t * 0.7)); if (b.fan) B[o + 1] = -1 - b.fan * b.t * b.t; B[o + 2] = b.fine; B[o + 3] = b.floor; C[o] = b.c[0]; C[o + 1] = b.c[1]; C[o + 2] = b.c[2]; C[o + 3] = b.glow;
      const q = Math.min(1, (1.3 * R * f) / Math.max(0.5, b.d)); cover += q * q; if (!this.near || R / b.d > this.near.w) this.near = { w: R / b.d, x: b.x, y: b.y, z: b.z, R }; }
    this.balls.geometry.instanceCount = n; if (n) for (const a of this.ba) { a.clearUpdateRanges(); a.addUpdateRange(0, n * 4); a.needsUpdate = true; }
    // чем больше экрана занято огнём, тем крупнее шаг луча: цена кадра остаётся ровной
    const all = cover * 1.4 + (this.fcover || 0) + (this.pcover || 0), spend = this.load * this.steps, want = clamp(spend * 2.6 / Math.max(2.6, all), 0.3, 1); this.cover = all; this.u.uQ.value += (want - this.u.uQ.value) * (want < this.u.uQ.value ? 0.5 : 0.08);
    // и мельче буфер, в который он рисуется: у дыма нет острых краёв. Меняем ступенями и с запасом, чтобы картинка не мерцала
    const g = clamp(Math.sqrt(spend * 2.2 / Math.max(0.5, all)), 0.5, 1), G = [1, 0.84, 0.7, 0.59, 0.5]; let j = G.indexOf(this.grain); if (j < 4 && g < this.grain * 0.9) j++; else if (j > 0 && g > G[j - 1] * 1.04 && (this.calm = (this.calm || 0) + dt) > 0.5) { j--; this.calm = 0; } this.grain = G[j];
    const s = this.stack(dt, cam, wind); this.shade(dt, cam, wind); return n > 0 || this.nf > 0 || s > 0 || this.tongues.n > 0;
  }
}
