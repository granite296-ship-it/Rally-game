// «Каждый осколок»: после взрыва летит не рисунок на стене, а сами осколки — по лучу на каждый.
// Куда прилетел, там и след: своя картинка, свой размер, свой поворот. У бомбы это десятки тысяч лучей, поэтому они разложены по кадрам.

import * as THREE from 'three';
import { L } from './world/layers.js';
import { HITS } from './render/pocks.js';

const R1 = Math.random, rr = (a, b) => a + (b - a) * R1(), MAX = 30000, SIDE = 4, Z = new THREE.Vector3(0, 0, 1), ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

/** Шестнадцать сколов в одной картинке: рваная отбитая штукатурка, под ней тёмная ямка. */
function atlas() {
  const S = 128, c = document.createElement('canvas'); c.width = c.height = S * SIDE; const g = c.getContext('2d');
  for (let n = 0; n < SIDE * SIDE; n++) {
    const X = (n % SIDE + 0.5) * S, Y = (Math.floor(n / SIDE) + 0.5) * S, turn = R1() * 6.283, long = n % 4 === 3 ? 2.6 : rr(1, 1.7), m = 9 + Math.floor(R1() * 8), a = Array.from({ length: m }, () => rr(0.62, 1.18));
    const at = (t, r) => { const x = Math.cos(t) * r, y = (Math.sin(t) * r) / long; return [X + x * Math.cos(turn) - y * Math.sin(turn), Y + x * Math.sin(turn) + y * Math.cos(turn)]; };
    const blob = (r, color, j = 0.1, dx = 0, dy = 0) => { g.fillStyle = color; g.beginPath(); for (let i = 0; i < m * 4; i++) { const f = (i / 4) % m, k = Math.floor(f), q = a[k] + (a[(k + 1) % m] - a[k]) * (f - k), p = at((i / (m * 4)) * 6.283, r * q * rr(1 - j, 1 + j)); g.lineTo(p[0] + dx, p[1] + dy); } g.fill(); };
    if (n % 3 === 0) { g.strokeStyle = 'rgba(44,41,36,.5)'; g.lineWidth = 1.3; for (let i = 0; i < 4; i++) { let t = R1() * 6.283, x = X, y = Y; g.beginPath(); g.moveTo(x, y); for (let j = 0; j < 5; j++) { t += rr(-0.5, 0.5); x += Math.cos(t) * 10; y += Math.sin(t) * 10; g.lineTo(x, y); } g.stroke(); } }
    blob(45, 'rgba(104,98,88,.85)', 0.07); blob(40, 'rgba(188,180,166,.95)', 0.06, 1.5, 1.5); blob(rr(20, 30), 'rgba(126,119,107,1)', 0.14); blob(rr(8, 17), 'rgba(34,31,28,1)', 0.16, rr(-5, 5), rr(-5, 5));
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

export class Hail {
  constructor(game) { this.g = game; this.on = false; this.jobs = []; this.marks = []; this.next = this.scan = 0; this.q = new THREE.Quaternion(); this.q2 = new THREE.Quaternion(); this.v = new THREE.Vector3(); this.s = new THREE.Vector3(); this.m = new THREE.Matrix4(); this.ray = new game.physics.R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }); }

  /** Память под следы занимаем, только когда их включили. */
  enable(on) {
    if (on === this.on) return; this.on = HITS.each = on; if (!on || this.im) return;
    const geo = new THREE.PlaneGeometry(1, 1), cell = new Float32Array(MAX); for (let i = 0; i < MAX; i++) cell[i] = Math.floor(R1() * SIDE * SIDE); geo.setAttribute('aCell', new THREE.InstancedBufferAttribute(cell, 1));
    const mat = new THREE.MeshStandardMaterial({ map: atlas(), transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    mat.onBeforeCompile = (sh) => { sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aCell;').replace('#include <uv_vertex>', `#include <uv_vertex>\nvMapUv = (vMapUv + vec2(mod(aCell, ${SIDE}.), floor(aCell/${SIDE}.)))/${SIDE}.;`); };
    const im = this.im = new THREE.InstancedMesh(geo, mat, MAX); im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.frustumCulled = false; im.receiveShadow = true; im.count = 0; this.g.scene.add(im);
  }

  /** N осколков разлетаются шаром из точки p. n — куда смотрит поверхность, на которой рвануло. */
  burst(p, n, N, kg) { this.jobs.push({ x: p.x + n.x * 0.12, y: p.y + n.y * 0.12, z: p.z + n.z * 0.12, n: [n.x, n.y, n.z], left: Math.min(60000, N), far: 25 + 45 * Math.min(1, N / 4000), big: Math.min(1, kg / 300) }); }

  mark(p, n, size, c) {
    const i = this.next; this.next = (i + 1) % MAX; this.marks[i] = c; this.q.setFromUnitVectors(Z, this.v.set(...n)).multiply(this.q2.setFromAxisAngle(Z, R1() * 6.283));
    this.m.compose(this.v.multiplyScalar(0.004).add(this.s.set(...p)), this.q, this.s.set(size, size, 1)); this.im.setMatrixAt(i, this.m); this.im.count = Math.max(this.im.count, i + 1); this.im.instanceMatrix.addUpdateRange(i * 16, 16); this.im.instanceMatrix.needsUpdate = true;
  }

  shard(J) {
    const { g, ray } = this, { D, rubble: Q, fx } = g; let x, y, z, l; do { x = rr(-1, 1); y = rr(-1, 1); z = rr(-1, 1); l = x * x + y * y + z * z; } while (l > 1 || l < 0.01); l = Math.sqrt(l); x /= l; y /= l; z /= l;
    if (x * J.n[0] + y * J.n[1] + z * J.n[2] < 0) { x = -x; y = -y; z = -z; } // в поверхность, на которой рвануло, осколки уходят сразу: там воронка
    ray.origin.x = J.x; ray.origin.y = J.y; ray.origin.z = J.z; ray.dir.x = x; ray.dir.y = y; ray.dir.z = z;
    const h = g.world.castRayAndGetNormal(ray, J.far, true, undefined, undefined, undefined, g.player.body); if (!h || h.timeOfImpact < 0.05) return;
    const t = h.timeOfImpact, w = [J.x + x * t, J.y + y * t, J.z + z * t], N = [h.normal.x, h.normal.y, h.normal.z], H = h.collider.handle, c = D.byCollider.get(H), near = t < 16 || R1() < 0.2;
    const it = Q.owned.get(H); if (it) { it.rb.applyImpulse({ x: x * 0.4, y: y * 0.4 + 0.1, z: z * 0.4 }, true); return; }
    const size = 0.035 + 0.11 * R1() ** 2.5 + J.big * 0.34 * R1() ** 7; // мелких много, крупный — один на сотню
    if (c?.el) {
      const el = c.el, b = el.building, front = el.toLocal(c.cluster ? c.cluster.toRest(w) : b.toRest(w))[2] > 0; if (!c.cluster) this.mark(w, N, size * 1.6, c);
      if (size > 0.12 && !c.cluster) g.views.get(b)?.volume.burn(b.toRest(w), size * 1.4, 1, 1);
      if (near) { Q.flakes({ pos: w, vel: N.map((v) => v * 2.5), spread: 0.04, count: 1, layer: front ? el.front : el.back, tint: (front ? el.tint : el.tint2) ?? 0xffffff, size: 0.04, fan: 1.6 }); if (R1() < 0.5) Q.burst({ pos: w, vel: N.map((v) => v * 4), spread: 0.03, count: 1, kind: el.reinf ? 'concrete' : 'brick', size: 0.03, fan: 2 }); if (R1() < 0.06) fx.sparks(...w, 3, { dir: N.map((v) => v * 0.6), speed: 5, size: 0.011, life: 0.4 }); }
      return;
    }
    if (c?.isProp) { if (near && R1() < 0.4 && D.furniture && !c.dormant) D.furniture.hurt(c, w, Math.min(0.5, size * 3), { hole: true, calm: true, vel: [x * 1.5, 0.4, z * 1.5] }); return; }
    if (c || g.env.cars.byHandle.has(H) || g.war.byHandle.has(H) || g.env.street.byHandle.has(H) || g.env.copse.byHandle.has(H)) { if (near && R1() < 0.1) fx.sparks(...w, 3, { dir: N.map((v) => v * 0.6), speed: 5, size: 0.011, life: 0.4 }); return; }
    if (w[1] < 0.6 && N[1] > 0.6) { const [sa, sc] = g.env.surface(w[0], w[2]), stony = sa > 90 || sc > 90; if (stony) this.mark(w, N, size * 1.3, null); if (near && R1() < 0.3) fx.kick(w[0], w[1], w[2], stony, rr(0.5, 1)); return; }
    this.mark(w, N, size * 1.6, null); // дом вдалеке, гараж, ларёк
  }

  update() {
    const t0 = performance.now(); while (this.jobs.length) { const J = this.jobs[0]; for (let i = 0; i < 16 && J.left > 0; i++, J.left--) this.shard(J); if (J.left <= 0) this.jobs.shift(); if (performance.now() - t0 > 5) break; }
    if (this.im?.count) for (let n = Math.min(900, this.im.count); n > 0; n--) { const i = this.scan = (this.scan + 1) % this.im.count, c = this.marks[i]; if (c && (c.cluster || !c.el.cells.has(c))) { this.marks[i] = null; this.im.setMatrixAt(i, ZERO); this.im.instanceMatrix.addUpdateRange(i * 16, 16); this.im.instanceMatrix.needsUpdate = true; } } // кусок отвалился — след ушёл с ним
  }
  clear() { this.jobs.length = this.marks.length = this.next = this.scan = 0; if (this.im) { this.im.count = 0; this.im.instanceMatrix.clearUpdateRanges(); } }
}
