// Фонарик: настоящий конус с тенью, пятном от отражателя и видимым лучом. Включается кнопкой или клавишей F, с наступлением ночи сам.
import * as THREE from 'three';

const ANGLE = 0.46, FAR = 46, V = new THREE.Vector3();

export class Torch {
  constructor(g) {
    this.g = g; this.on = false; this.k = 0; const L = this.light = new THREE.SpotLight(0xfff1dc, 0, FAR, ANGLE, 0.55, 1); L.castShadow = true; // источник в сцене всегда: появись он на ходу, все материалы пришлось бы собирать заново
    L.shadow.mapSize.set(512, 512); L.shadow.camera.near = 0.25; L.shadow.camera.far = FAR; L.shadow.bias = -0.0012; L.shadow.normalBias = 0.02; L.shadow.radius = 2.4; L.shadow.autoUpdate = false; L.shadow.needsUpdate = true;
    g.scene.add(L, L.target); this.dir = new THREE.Vector3(0, 0, -1); this.cone = [L.position, this.dir, Math.cos(ANGLE), FAR, [0, 0, 0]];
  }
  toggle(on = !this.on) { if (on === this.on) return; this.on = on; this.g.audio?.click?.(); }

  /** Луч идёт от плеча и чуть отстаёт от взгляда. Вернёт конус для видимого луча. */
  update(dt, cam, dim = 0) { // dim — тесная тёмная комната: глаз привыкает, и луч не слепит
    const L = this.light, from = this.from; this.k += ((this.on ? 1 : 0) - this.k) * Math.min(1, dt * 22); if (this.k < 0.01) { L.intensity = 0; return null; }
    if (from) { L.position.copy(from.p); this.dir.copy(from.d); } else { cam.getWorldDirection(V); this.dir.lerp(V, 1 - Math.exp(-dt * 14)).normalize(); if (this.dir.dot(V) < 0.6) this.dir.copy(V); L.position.set(0.26, -0.20, 0.05).applyQuaternion(cam.quaternion).add(cam.position); }
    L.target.position.copy(L.position).addScaledVector(this.dir, 5); L.updateMatrixWorld(); L.target.updateMatrixWorld(); L.intensity = (from ? 34 : 7 - 5.4 * dim) * this.k; const c = this.cone[4], q = L.intensity * (18 - 11 * dim); c[0] = q; c[1] = q * 0.94; c[2] = q * 0.84; return this.cone;
  }
}
