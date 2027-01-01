// Вороны сидят на берёзах. Бахнуло — срываются стаей и ещё долго кружат над двором.
import * as THREE from 'three';

const N = 34, rr = (a, b) => a + (b - a) * Math.random();

function crow() {
  const P = [], W = [], tri = (...v) => { for (const [x, y, z, w = 0] of v) { P.push(x, y, z); W.push(w); } };
  tri([0, 0, -0.24], [0.055, 0, 0.02], [-0.055, 0, 0.02]); tri([0, 0.05, -0.02], [0.055, 0, 0.02], [0, 0, -0.24]); tri([0, 0.05, -0.02], [0, 0, -0.24], [-0.055, 0, 0.02]); tri([0.055, 0, 0.02], [0, 0.05, -0.02], [0, 0, 0.16]); tri([-0.055, 0, 0.02], [0, 0, 0.16], [0, 0.05, -0.02]); tri([0, 0.01, 0.13], [0.07, 0.01, 0.28], [-0.07, 0.01, 0.28]);
  for (const s of [1, -1]) { tri([0.03 * s, 0.03, -0.08], [0.24 * s, 0.03, -0.10, 0.5], [0.03 * s, 0.03, 0.09]); tri([0.24 * s, 0.03, -0.10, 0.5], [0.24 * s, 0.03, 0.06, 0.5], [0.03 * s, 0.03, 0.09]); tri([0.24 * s, 0.03, -0.10, 0.5], [0.47 * s, 0.03, 0.02, 1], [0.24 * s, 0.03, 0.06, 0.5]); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aWing', new THREE.Float32BufferAttribute(W, 1)); g.computeVertexNormals(); return g;
}

export class Birds {
  constructor(scene, spots) {
    this.flap = new THREE.InstancedBufferAttribute(new Float32Array(N * 2), 2); const g = crow(); g.setAttribute('aFlap', this.flap);
    const mat = new THREE.MeshStandardMaterial({ color: 0x0d0e11, roughness: 0.6, side: THREE.DoubleSide });
    mat.onBeforeCompile = (sh) => { sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aWing; attribute vec2 aFlap;').replace('#include <begin_vertex>', 'vec3 transformed=position; transformed.y+=aWing*aWing*.34*sin(aFlap.x)*aFlap.y+aWing*.05; transformed.x*=mix(.34,1.,smoothstep(0.,.25,aFlap.y)*.9+.1*step(aWing,.01));'); };
    const im = this.im = new THREE.InstancedMesh(g, mat, N); im.frustumCulled = false; im.castShadow = false; scene.add(im); this.spots = spots;
    this.m = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.e = new THREE.Euler(0, 0, 0, 'YXZ'); this.s = new THREE.Vector3(); this.v = new THREE.Vector3(); this.reset();
  }

  reset() {
    this.t = 0; this.up = false; this.list = Array.from({ length: N }, () => { const [x, z] = this.spots[Math.floor(Math.random() * this.spots.length)], a = rr(0, 6.28), r = rr(0.1, 0.9); return { p: new THREE.Vector3(x + Math.cos(a) * r, rr(6.2, 9.3), z + Math.sin(a) * r), v: new THREE.Vector3(), yaw: rr(0, 6.28), ph: rr(0, 6.28), wait: 1e9, off: new THREE.Vector3(rr(-9, 9), rr(-5, 5), rr(-9, 9)), sz: rr(0.85, 1.2), fly: 0, w: rr(0.8, 1.2) }; });
    this.draw(0);
  }

  /** Вспугнуть всех, кто ближе r. */
  scare(p, r) {
    let n = 0; for (const b of this.list) { const d = b.p.distanceTo(p); if (b.wait < 1e8 || d > r) continue; b.wait = d / 340 + rr(0.02, 0.9); b.v.set(b.p.x - p.x, 6, b.p.z - p.z).setLength(rr(4, 7)); n++; }
    if (n) this.up = true; return n;
  }

  update(dt) {
    if (!this.up || dt <= 0) return; this.t += dt; const a = this.t * 0.16, cx = Math.cos(a) * 34, cz = 6 + Math.sin(a) * 30, cy = Math.min(38, 15 + this.t * 1.6) + Math.sin(a * 1.7) * 4;
    for (const b of this.list) {
      if ((b.wait -= dt) > 0) continue; b.wait = 0; b.fly = Math.min(1, b.fly + dt * 3);
      const d = this.v.set(cx + b.off.x, cy + b.off.y, cz + b.off.z).sub(b.p), l = d.length(); d.multiplyScalar(Math.min(14, 5 + l * 0.25) / Math.max(l, 0.01));
      b.v.lerp(d, 1 - Math.exp(-dt * 0.9 * b.w)); b.v.y += Math.sin(this.t * 1.3 + b.ph) * dt * 2; b.p.addScaledVector(b.v, dt); b.ph += dt * (b.v.y > 0.3 ? 15 : 7.5) * b.w;
    }
    this.draw(dt);
  }

  draw(dt) {
    this.list.forEach((b, i) => {
      if (b.fly) { const y = Math.atan2(-b.v.x, -b.v.z); let d = y - b.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); b.yaw += d * Math.min(1, dt * 5); b.roll = (b.roll || 0) + (THREE.MathUtils.clamp(d * 2, -0.9, 0.9) - (b.roll || 0)) * Math.min(1, dt * 4); this.q.setFromEuler(this.e.set(Math.atan2(b.v.y, Math.hypot(b.v.x, b.v.z)) * 0.6, b.yaw, b.roll)); } else this.q.setFromEuler(this.e.set(0.9, b.yaw, 0));
      this.im.setMatrixAt(i, this.m.compose(b.p, this.q, this.s.setScalar(b.sz))); this.flap.setXY(i, b.ph, b.fly);
    });
    this.im.instanceMatrix.needsUpdate = true; this.flap.needsUpdate = true;
  }
}
