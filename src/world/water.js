// Перебитый водопровод: из воронки бьёт фонтан, а она понемногу заполняется мутной водой.
import * as THREE from 'three';

const DROPS = 420;
const rr = (a, b) => a + (b - a) * Math.random();

export class Wells {
  constructor({ scene, time, fx, audio, land, quench }) {
    Object.assign(this, { scene, fx, audio, land, quench }); this.list = []; this.geo = new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2);
    this.mat = new THREE.MeshStandardMaterial({ color: 0x1d1710, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.93, envMapIntensity: 1.5 });
    this.mat.onBeforeCompile = (sh) => {
      sh.uniforms.uT = time; sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vW;').replace('#include <project_vertex>', '#include <project_vertex>\nvW=(modelMatrix*vec4(position,1.)).xz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vW; uniform float uT;').replace('#include <normal_fragment_maps>', `{ vec2 a=vW*3.1+uT*vec2(.9,.6), b=vec2(vW.y,-vW.x)*5.3-uT*vec2(1.1,.7), c=vW*11.+uT*2.1; vec2 q=vec2(sin(a.x+sin(a.y)),cos(a.y+sin(b.x)))*.035+vec2(sin(b.x),cos(b.y))*.025+vec2(sin(c.x+b.y),cos(c.y+a.x))*.018; normal=normalize((viewMatrix*vec4(q.x,1.,q.y,0.)).xyz); }`);
    };
    // струя: капли летят по баллистике прямо в вершинном шейдере, процессор их не трогает
    const g = this.jetGeo = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('aS', new THREE.InstancedBufferAttribute(new Float32Array(DROPS * 4).map(Math.random), 4)); g.instanceCount = DROPS; this.time = time;
  }

  jet(ang) {
    const mat = new THREE.ShaderMaterial({
      uniforms: { uT: this.time, uP: { value: new THREE.Vector4() }, uQ: { value: 0 }, uA: { value: ang } }, transparent: true, depthWrite: false,
      vertexShader: /* glsl */`attribute vec4 aS; uniform float uT, uQ, uA; uniform vec4 uP; varying vec2 q; varying float vA;
        void main(){ q=position.xy; float sp=mix(6.5,11.,aS.y)*uQ, life=2.*sp/9.8+.05, t=fract(uT/life*.97+aS.x)*life, a=uA+(aS.z-.5)*(aS.w>.7?6.28:1.5), out_=(aS.w*.13+.02)*sp;
          vec3 v0=vec3(cos(a)*out_,sp,sin(a)*out_), p=uP.xyz+v0*t; p.y-=4.9*t*t; vec3 v=v0-vec3(0.,9.8*t,0.);
          vec4 mv=viewMatrix*vec4(p,1.); vec2 d=(viewMatrix*vec4(v,0.)).xy; float l=length(d); d=l>.01?d/l:vec2(0.,1.); float f=t/life, w=mix(.030,.13,f)*(.5+aS.z), h=w*1.3+l*.030*(.5+aS.y);
          mv.xy+=d*q.y*h+vec2(d.y,-d.x)*q.x*w; vA=mix(.60,.20,f)*smoothstep(0.,.03,f)*smoothstep(1.,.93,f)*step(uP.w,p.y); gl_Position=projectionMatrix*mv; }`,
      fragmentShader: /* glsl */`varying vec2 q; varying float vA; void main(){ float r=dot(q,q); if(r>1.) discard; float e=1.-r; gl_FragColor=vec4(mix(vec3(.30,.33,.34),vec3(.62,.67,.70),e*e),vA*e); }`,
    });
    const m = new THREE.Mesh(this.jetGeo, mat); m.frustumCulled = false; m.renderOrder = 3; this.scene.add(m); return m;
  }

  add(x, z, r) {
    if (this.list.length > 3) this.drop(0);
    const m = new THREE.Mesh(this.geo, this.mat); m.scale.setScalar(r * 1.25); m.position.set(x, -9, z); m.receiveShadow = true; this.scene.add(m);
    this.list.push({ x, z, r, m, t: 0, wait: rr(0.8, 1.6), next: 0, hiss: 0, jet: this.jet(rr(0, 6.28)) }); this.list.at(-1).jet.visible = false;
  }
  drop(i) { const w = this.list[i]; this.scene.remove(w.m, w.jet); w.jet.material.dispose(); this.list.splice(i, 1); }

  update(dt) {
    if (dt <= 0) return;
    for (const w of this.list) {
      if ((w.wait -= dt) > 0) continue; w.t += dt; const low = this.land.height(w.x, w.z), k = Math.min(1, w.t / 55), top = -0.42;
      if (low < top - 0.1) w.m.position.y = low + 0.04 + (top - low) * (1 - (1 - k) ** 1.6); // вода поднимается до краёв и встаёт
      const lvl = Math.max(low, w.m.position.y), q = w.t < 50 ? Math.min(1, w.t * 1.5) * (1 - w.t / 62) * (0.94 + 0.06 * Math.sin(w.t * 5)) : 0, U = w.jet.material.uniforms; // напор
      w.jet.visible = q > 0.02; if (w.t > 3) this.quench(w.x, lvl + 0.3, w.z, w.r * 1.1); if (q <= 0.02) continue;
      U.uQ.value = q; U.uP.value.set(w.x, lvl + 0.1, w.z, lvl);
      for (w.next -= dt; w.next <= 0; w.next += 0.09 / this.fx.mult) { const s = rr(4, 9) * q; this.fx.add(w.x + rr(-0.4, 0.4), lvl + rr(0.3, 2.5) * q, w.z + rr(-0.4, 0.4), rr(-0.9, 0.9), s * 0.5, rr(-0.9, 0.9), { life: rr(0.8, 1.6), s0: 0.25, s1: rr(0.9, 1.6), c: [0.62, 0.66, 0.68], a: 0.10, drag: 1.2, lift: -3.5, swirl: 0.5 }); } // водяная пыль
      if ((w.hiss -= dt) <= 0) { w.hiss = 2.6; this.audio.splash([w.x, 0, w.z], q); }
    }
  }
  clear() { while (this.list.length) this.drop(0); }
}
