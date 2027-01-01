// Плоское отражение двора для луж и мокрого асфальта: сцена ещё раз рисуется камерой, отражённой относительно земли.

import * as THREE from 'three';

export class Mirror {
  constructor() {
    this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, samples: 0 });
    this.cam = new THREE.PerspectiveCamera(); this.cam.matrixAutoUpdate = false; this.cam.userData.mirror = true;
    this.flip = new THREE.Matrix4().makeScale(1, -1, 1); this.plane = new THREE.Plane(); this.v4 = new THREE.Vector4(); this.q = new THREE.Vector4();
    this.uniforms = { uMirror: { value: this.rt.texture }, uMirrorM: { value: new THREE.Matrix4() }, uMirrorOn: { value: 0 }, uMirrorLod: { value: 5 } };
    this.scale = 0; this.hide = [];
  }

  setSize(w, h, scale) {
    this.scale = scale; this.uniforms.uMirrorOn.value = scale > 0 ? 1 : 0;
    const a = scale ? Math.max(4, Math.round(w * scale)) : 4, b = scale ? Math.max(4, Math.round(h * scale)) : 4;
    this.rt.setSize(a, b); this.uniforms.uMirrorLod.value = Math.max(2, Math.log2(b) - 3);
  }

  render(renderer, scene, camera) {
    if (!this.scale || camera.matrixWorld.elements[13] < 0.05) return;
    const c = this.cam, { plane, v4, q } = this;
    // отражаем камеру по Y; вторая инверсия (ось X камеры) возвращает правую тройку, поэтому картинка зеркальна по горизонтали
    c.matrix.copy(camera.matrixWorld).premultiply(this.flip).multiply(Mirror.FX);
    c.matrixWorld.copy(c.matrix); c.matrixWorldInverse.copy(c.matrixWorld).invert(); c.matrixWorldNeedsUpdate = false; c.matrixWorldAutoUpdate = false;
    c.near = camera.near; c.far = camera.far;
    const P = c.projectionMatrix.copy(camera.projectionMatrix).elements;
    this.uniforms.uMirrorM.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
    // косая ближняя плоскость отсекает всё, что под землёй (Lengyel)
    plane.set(Mirror.UP, 0.01).applyMatrix4(c.matrixWorldInverse);
    v4.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    q.set((Math.sign(v4.x) + P[8]) / P[0], (Math.sign(v4.y) + P[9]) / P[5], -1, (1 + P[10]) / P[14]);
    v4.multiplyScalar(2 / v4.dot(q)); P[2] = v4.x; P[6] = v4.y; P[10] = v4.z + 1; P[14] = v4.w;
    c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
    const off = this.hide.filter((o) => o && o.visible); off.forEach((o) => (o.visible = false));
    const su = renderer.shadowMap.needsUpdate, old = renderer.getRenderTarget(); renderer.shadowMap.needsUpdate = false;
    renderer.setRenderTarget(this.rt); renderer.clear(); renderer.render(scene, c); renderer.setRenderTarget(old);
    renderer.shadowMap.needsUpdate = su;
    off.forEach((o) => (o.visible = true));
  }
}
Mirror.UP = new THREE.Vector3(0, 1, 0);
Mirror.FX = new THREE.Matrix4().makeScale(-1, 1, 1);
