// Пылинки в комнате: висят вокруг игрока, медленно плывут и вспыхивают там, где в комнату попадает солнце. Снаружи их нет.

import * as THREE from 'three';
import { SUN_DIR } from './mood.js';

const N = 420, BOX = 5.5;

export class Motes {
  constructor(scene) {
    const p = new Float32Array(N * 3), s = new Float32Array(N); for (let i = 0; i < N; i++) { for (let k = 0; k < 3; k++) p[i * 3 + k] = Math.random() * BOX; s[i] = Math.random(); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('aS', new THREE.BufferAttribute(s, 1)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    this.u = { uT: { value: 0 }, uK: { value: 0 }, uH: { value: 500 }, uCam: { value: new THREE.Vector3() }, uVis: { value: null }, uInvB: { value: new THREE.Matrix4() }, uMin: { value: new THREE.Vector3() }, uInv: { value: new THREE.Vector3() }, uSun: { value: new THREE.Color(1, 0.9, 0.72) } };
    const m = new THREE.ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexShader: /* glsl */`
      precision highp sampler3D; uniform sampler3D uVis; uniform float uT, uK, uH; uniform vec3 uCam, uMin, uInv; uniform mat4 uInvB; attribute float aS; varying float vA; varying float vG;
      void main(){ float B = ${BOX.toFixed(1)}; vec3 p = position + vec3(sin(uT*.11 + aS*40.)*.5 + uT*.018*(aS - .5), sin(uT*.17 + aS*70.)*.16 - uT*.012, cos(uT*.09 + aS*55.)*.5);
        p = mod(p - uCam + B*.5, B) - B*.5; float l = length(p); vec3 w = uCam + p, r = (uInvB*vec4(w, 1.)).xyz; vec2 v = texture(uVis, (r - uMin)*uInv).rg;
        float sun = v.g*v.g, tw = .55 + .45*sin(uT*(.7 + aS*1.9) + aS*90.); vA = uK*tw*(1. - smoothstep(B*.32, B*.5, l))*smoothstep(.25, .7, l)*(1. - smoothstep(.72, .95, v.r)*.8)*(.05 + 1.9*sun + .14*v.r*v.r); vG = aS;
        vec4 q = viewMatrix*vec4(w, 1.); gl_Position = projectionMatrix*q; gl_PointSize = clamp(uH*(.0016 + .0035*aS*aS*aS)/max(.2, -q.z), 1.2, 9.); }`, fragmentShader: /* glsl */`
      uniform vec3 uSun; varying float vA; varying float vG; void main(){ vec2 c = gl_PointCoord - .5; float d = 1. - smoothstep(.1, .5, length(c)); if (vA*d < .004) discard; gl_FragColor = vec4(uSun*vA*d, 1.); }` });
    this.o = new THREE.Points(g, m); this.o.visible = false; this.o.renderOrder = 6; this.o.frustumCulled = false; scene.add(this.o); this.k = 0;
  }

  update(g, dt) {
    const on = g.settings.v.motes; let v = null; const e = g.camera.position; if (on) for (const b of g.D.buildings) { const q = b.toRest([e.x, e.y, e.z]), s = b.size; if (q[0] > 0 && q[0] < s.len && Math.abs(q[2]) < s.depth && q[1] > -0.5 && q[1] < s.height) { v = g.views.get(b); break; } }
    this.k += ((v ? 1 : 0) - this.k) * Math.min(1, dt * 2.5); if (v && v.volume) { const V = v.volume.uniforms(); this.u.uVis.value = V.uVis.value; this.u.uMin.value.copy(V.uVolMin.value); this.u.uInv.value.copy(V.uVisInv.value); this.u.uInvB.value.copy(v.matrix).invert(); }
    this.o.visible = this.k > 0.02 && !!this.u.uVis.value; if (!this.o.visible) return; this.u.uT.value += dt; this.u.uK.value = this.k * (0.25 + 0.75 * Math.max(0, Math.min(1, SUN_DIR.y * 4))); this.u.uH.value = g.renderer.domElement.height; this.u.uCam.value.copy(e);
  }
}
