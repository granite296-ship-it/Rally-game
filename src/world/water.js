// Грунтовая вода: на дне глубокой воронки понемногу собирается мутная лужа.
import * as THREE from 'three';

const rr = (a, b) => a + (b - a) * Math.random();

export class Wells {
  constructor({ scene, time, fx, audio, land, quench }) {
    Object.assign(this, { scene, fx, audio, land, quench }); this.list = []; this.geo = new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2);
    this.mat = new THREE.MeshStandardMaterial({ color: 0x1d1710, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.93, envMapIntensity: 1.5 });
    this.mat.onBeforeCompile = (sh) => {
      sh.uniforms.uT = time; sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vW;').replace('#include <project_vertex>', '#include <project_vertex>\nvW=(modelMatrix*vec4(position,1.)).xz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vW; uniform float uT;').replace('#include <normal_fragment_maps>', `{ vec2 a=vW*3.1+uT*vec2(.9,.6), b=vec2(vW.y,-vW.x)*5.3-uT*vec2(1.1,.7), c=vW*11.+uT*2.1; vec2 q=vec2(sin(a.x+sin(a.y)),cos(a.y+sin(b.x)))*.035+vec2(sin(b.x),cos(b.y))*.025+vec2(sin(c.x+b.y),cos(c.y+a.x))*.018; normal=normalize((viewMatrix*vec4(q.x,1.,q.y,0.)).xyz); }`);
    };
  }

  add(x, z, r) {
    if (this.list.length > 3) this.drop(0);
    const m = new THREE.Mesh(this.geo, this.mat); m.scale.setScalar(r * 1.25); m.position.set(x, -9, z); m.receiveShadow = true; this.scene.add(m);
    this.list.push({ x, z, r, m, t: 0, wait: rr(0.8, 1.6), next: 0 });
  }
  drop(i) { const w = this.list[i]; this.scene.remove(w.m); this.list.splice(i, 1); }

  update(dt) {
    if (dt <= 0) return;
    for (const w of this.list) {
      if ((w.wait -= dt) > 0) continue; w.t += dt; const low = this.land.height(w.x, w.z), k = Math.min(1, w.t / 55), top = Math.max(low + 0.12, -0.9);
      if (low < top - 0.1) w.m.position.y = low + 0.04 + (top - low) * (1 - (1 - k) ** 1.6); // вода поднимается до краёв и встаёт
      if (w.t > 3) this.quench(w.x, Math.max(low, w.m.position.y) + 0.3, w.z, w.r * 1.1);
    }
  }
  clear() { while (this.list.length) this.drop(0); }
}
