// Прутья, на которых висят куски бетона: один конец в стене, другой в куске, посередине излом.
import * as THREE from 'three';

const PER = 3, MAX = 30;

export class Strands {
  constructor(scene) {
    const g = new THREE.CylinderGeometry(0.006, 0.006, 1, 5).translate(0, 0.5, 0);
    this.im = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ color: 0x5b3a26, roughness: 0.75, metalness: 0.5 }), MAX * PER * 2); this.im.count = 0; this.im.frustumCulled = false; this.im.castShadow = false; scene.add(this.im);
    this.a = new THREE.Vector3(); this.b = new THREE.Vector3(); this.d = new THREE.Vector3(); this.q = new THREE.Quaternion(); this.m = new THREE.Matrix4(); this.up = new THREE.Vector3(0, 1, 0); this.s = new THREE.Vector3(1, 1, 1);
  }
  rod(n, p, q) { this.a.set(...p); this.d.set(...q).sub(this.a); const l = this.d.length() || 1e-3; this.q.setFromUnitVectors(this.up, this.d.divideScalar(l)); this.im.setMatrixAt(n, this.m.compose(this.a, this.q, this.s.set(1, l, 1))); }
  update(hangs) {
    let n = 0;
    for (const h of hangs) {
      if (n + PER * 2 > MAX * PER * 2) break;
      for (let i = 0; i < PER; i++) { const o = (i - 1) * 0.09, p = h.p.map((v, k) => v + h.along[k] * o), mid = h.b.toWorld(p); this.rod(n++, mid, h.b.toWorld(p.map((v, k) => v + h.dir[k] * 0.22))); this.rod(n++, mid, h.k.toWorld(p.map((v, k) => v - h.dir[k] * (0.16 + 0.05 * i)))); }
    }
    if (n || this.im.count) { this.im.count = n; this.im.instanceMatrix.needsUpdate = true; }
  }
}
