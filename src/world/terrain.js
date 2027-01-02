// Живая земля. Двор поделён на квадраты по 8 м. Нетронутый квадрат — просто плоскость, а как только его взрывают
// или на него падает плита, он получает собственную сетку высот: по ней и рисуем, и сталкиваемся.

import * as THREE from 'three';
import { MAP } from './plan.js';
import { clamp, smoothstep, noise2 } from '../core/math.js';

const TILE = 8, CELLS = 25, STEP = TILE / CELLS, [X0, Z0, TX, TZ] = MAP.dig, FAR = MAP.reach, BL = 4, BX = TX / BL, W = TX * CELLS + 1, H = TZ * CELLS + 1, DEEP = -4.4;

export class Terrain {
  /** solids — места, где рыть нельзя (фундаменты): [x, z, пол-длины, пол-ширины, угол]. */
  constructor({ scene, world, R, material, mask, solids }) {
    Object.assign(this, { scene, world, R, material, mask, heap: null, grid: { W, H, CELLS, STEP, X0, Z0, TX, TZ } });
    this.h = new Float32Array(W * H); this.dirt = new Float32Array(W * H); this.hard = new Uint8Array(W * H); this.tiles = Array.from({ length: TX * TZ }, () => ({ col: null, mesh: null })); this.dirty = new Set(); this.stirred = new Set(); this.touched = false;
    for (let i = 0; i < W; i++) this.hard[i] = this.hard[(H - 1) * W + i] = 1; for (let j = 0; j < H; j++) this.hard[j * W] = this.hard[j * W + W - 1] = 1;
    for (const [x, z, hx, hz, a] of solids) { const c = Math.cos(a), s = Math.sin(a), q = Math.hypot(hx, hz), at = (v, o) => Math.round((v - o) / STEP); for (let j = Math.max(0, at(z - q, Z0)); j <= Math.min(H - 1, at(z + q, Z0)); j++) for (let i = Math.max(0, at(x - q, X0)); i <= Math.min(W - 1, at(x + q, X0)); i++) { const dx = X0 + i * STEP - x, dz = Z0 + j * STEP - z; if (Math.abs(dx * c - dz * s) < hx && Math.abs(dx * s + dz * c) < hz) this.hard[j * W + i] = 1; } }
    const slab = (x0, z0, x1, z1) => world.createCollider(R.ColliderDesc.cuboid((x1 - x0) / 2, 20, (z1 - z0) / 2).setTranslation((x0 + x1) / 2, -20, (z0 + z1) / 2).setFriction(0.9).setCollisionGroups(0xfffffbff)); // группы: низ танка землю не цепляет, его держат катки (war/drive.js)
    this.slab = slab; const X1 = X0 + TX * TILE, Z1 = Z0 + TZ * TILE;
    slab(-FAR, -FAR, FAR, Z0); slab(-FAR, Z1, FAR, FAR); slab(-FAR, Z0, X0, Z1); slab(X1, Z0, FAR, Z1);
    this.blocks = []; for (let b = 0; b < BX * (TZ / BL); b++) this.whole(b); // нетронутая земля — плиты 32×32 м, на квадраты плита делится, когда её роют
    world.createCollider(R.ColliderDesc.cuboid(TX * TILE / 2, 3, TZ * TILE / 2).setTranslation(X0 + TX * TILE / 2, DEEP - 3.9, Z0 + TZ * TILE / 2)); // дно на случай, если что-то проскочит сквозь сетку
  }

  whole(b) { const s = BL * TILE, x = X0 + (b % BX) * s, z = Z0 + Math.floor(b / BX) * s; this.blocks[b] = this.slab(x, z, x + s, z + s); }
  split(k) {
    const bx = Math.floor((k % TX) / BL), bz = Math.floor(Math.floor(k / TX) / BL), b = bz * BX + bx; if (!this.blocks[b]) return; this.world.removeCollider(this.blocks[b], false); this.blocks[b] = null;
    for (let j = 0; j < BL; j++) for (let i = 0; i < BL; i++) this.flat((bz * BL + j) * TX + bx * BL + i);
  }
  flat(k) { const x = X0 + (k % TX) * TILE, z = Z0 + Math.floor(k / TX) * TILE; this.tiles[k].col = this.slab(x, z, x + TILE, z + TILE); }

  /** Отметка земли в точке. */
  height(x, z) {
    if (!this.touched) return 0; if (!this.heap?.tiles.size) return this.sample(this.h, x, z);
    const u = (x - X0) / STEP, v = (z - Z0) / STEP; if (u < 0 || v < 0 || u >= W - 1 || v >= H - 1) return 0; const i = u | 0, j = v | 0, a = u - i, b = v - j, o = j * W + i, T = this.heap, tx = (i / CELLS) | 0, tz = (j / CELLS) | 0, k = tz * TX + tx, Y = this.tiles[k].was;
    if (Y && !this.dirty.has(k)) { const p = (j - tz * CELLS) * (CELLS + 1) + i - tx * CELLS, q = p + CELLS + 1; return (Y[p] * (1 - a) + Y[p + 1] * a) * (1 - b) + (Y[q] * (1 - a) + Y[q + 1] * a) * b; } // ровно та поверхность, что нарисована и толкает
    return (T.top(o) * (1 - a) + T.top(o + 1) * a) * (1 - b) + (T.top(o + W) * (1 - a) + T.top(o + W + 1) * a) * b;
  }
  sample(A, x, z) {
    const u = (x - X0) / STEP, v = (z - Z0) / STEP; if (u < 0 || v < 0 || u >= W - 1 || v >= H - 1) return 0;
    const i = u | 0, j = v | 0, a = u - i, b = v - j, o = j * W + i; return (A[o] * (1 - a) + A[o + 1] * a) * (1 - b) + (A[o + W] * (1 - a) + A[o + W + 1] * a) * b;
  }

  /** Обойти узлы в круге. */
  around(x, z, r, fn) {
    const i0 = Math.max(0, Math.ceil((x - r - X0) / STEP)), i1 = Math.min(W - 1, Math.floor((x + r - X0) / STEP)), j0 = Math.max(0, Math.ceil((z - r - Z0) / STEP)), j1 = Math.min(H - 1, Math.floor((z + r - Z0) / STEP));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const o = j * W + i, px = X0 + i * STEP, pz = Z0 + j * STEP, d = Math.hypot(px - x, pz - z); if (d < r && !this.hard[o]) { fn(o, px, pz, d); this.touch(i, j); } }
  }
  touch(i, j) {
    const a = Math.floor(i / CELLS), b = Math.floor(j / CELLS);
    for (const tx of i % CELLS ? [a] : [a - 1, a]) for (const tz of j % CELLS ? [b] : [b - 1, b]) if (tx >= 0 && tz >= 0 && tx < TX && tz < TZ) { this.dirty.add(tz * TX + tx); this.stirred.add(tz * TX + tx); }
  }

  /** Воронка радиуса r: чаша, вал по краю, разбросанный грунт вокруг. */
  dig(x, z, r, depth = 0.5) {
    const s = Math.random() * 6.28; this.touched = true; this.heap?.dig(x, z, r * 1.15, r * depth * 1.3);
    this.around(x, z, r * 2.7, (o, px, pz, d) => {
      const a = Math.atan2(pz - z, px - x), u = d / (r * (1 + 0.09 * Math.sin(a * 3 + s) + 0.06 * Math.sin(a * 5 + s * 2.3) + 0.04 * Math.sin(a * 9 + s * 4.1)));
      const was = this.h[o], ray = 0.5 + 0.5 * Math.sin(a * 9 + s * 3 + Math.sin(a * 4 + s) * 1.4), lump = noise2(px * 1.7, pz * 1.7, 3), rim = r * 0.17 * smoothstep(0.7, 1.05, u) * (1 - smoothstep(1.08, 1.9, u)) * (1 + 0.6 * lump) + r * 0.030 * smoothstep(1, 1.3, u) * (1 - smoothstep(1.5, 2.6, u)) * (0.35 + ray) * (1 + lump), bowl = u < 1.02 ? r * depth * Math.max(0, 1 - (u / 1.02) ** 2) ** 0.85 * (1 + 0.12 * noise2(px * 1.3, pz * 1.3, 7)) : 0;
      this.h[o] = clamp(was + rim * (was < -0.3 ? 0.3 : 1) - bowl * (was < 0 ? 1 / (1 - was * 0.45) : 1), DEEP, 1.1); // в готовой яме рыть труднее
      this.dirt[o] = Math.max(this.dirt[o], u < 1 ? 1 : Math.max(1 - smoothstep(1, 1.9, u), ray * ray * (1 - smoothstep(1.7, 2.7, u))));
    });
  }

  /** Вмятина от упавшей глыбы: земля уходит вниз и выдавливается по краям. */
  dent(x, z, r, depth) {
    this.touched = true;
    this.around(x, z, r * 1.8, (o, px, pz, d) => { const u = d / r; this.h[o] = clamp(this.h[o] - depth * Math.max(0, 1 - u * u) + depth * 0.35 * smoothstep(0.8, 1.15, u) * (1 - smoothstep(1.15, 1.8, u)), DEEP, 1.1); this.dirt[o] = Math.max(this.dirt[o], 0.75 * (1 - smoothstep(0.7, 1.6, u))); });
  }

  /** Перестроить тронутые квадраты, не больше n за кадр. */
  update(n = 2) {
    let moved = false;
    for (const k of this.dirty) { if (n-- <= 0) break; this.dirty.delete(k); this.build(k); moved = true; }
    return moved;
  }

  /** soft — завал подрос: тот же коллайдер получает новую форму, и лежащее на нём не просыпается. */
  build(k, soft = false) {
    this.onBuild?.(X0 + (k % TX) * TILE, Z0 + Math.floor(k / TX) * TILE, TILE);
    const { R, world, h } = this, T = this.tiles[k], a = k % TX, b = Math.floor(k / TX), n = CELLS + 1, i0 = a * CELLS, j0 = b * CELLS;
    if (!T.mesh) {
      const g = new THREE.BufferGeometry(), I = []; for (const [name, s] of [['position', 3], ['normal', 3], ['uv', 2], ['aDirt', 1], ['aHeap', 3]]) g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(n * n * s), s));
      for (let j = 0; j < CELLS; j++) for (let i = 0; i < CELLS; i++) { const p = j * n + i; I.push(p, p + n, p + 1, p + 1, p + n, p + n + 1); }
      g.setIndex(I); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(X0 + (a + 0.5) * TILE, 0, Z0 + (b + 0.5) * TILE), TILE);
      T.mesh = new THREE.Mesh(g, this.material); T.mesh.receiveShadow = true; T.mesh.layers.enable(3); this.scene.add(T.mesh); this.mask.image.data[k] = 255; this.mask.needsUpdate = true;
    }
    const g = T.mesh.geometry, P = g.attributes.position.array, N = g.attributes.normal.array, D = g.attributes.aDirt.array, Q = this.heap?.tiles.size ? this.heap : null, A = g.attributes.aHeap.array, S = n + 2, Y = new Float32Array(S * S); let heaped = false;
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const gi = clamp(i0 + i - 1, 0, W - 1), gj = clamp(j0 + j - 1, 0, H - 1), o = gj * W + gi, m = Q ? Q.amount(o) : 0; Y[j * S + i] = Q ? Q.face(o) : h[o]; if (i && j && i <= n && j <= n) { const p = (j - 1) * n + i - 1; A[p * 3] = Math.min(1, m / 0.3); A[p * 3 + 1] = m > 0.006 ? Q.brick(o) : 0; A[p * 3 + 2] = m > 0.006 ? (this.hard[o] && !Q.razed(o) ? 1 : 0) : 0.5; if (m > 0.2) heaped = true; } }
    const at = (i, j) => Y[(j - j0 + 1) * S + i - i0 + 1]; T.mesh.castShadow = heaped;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const p = j * n + i, gi = i0 + i, gj = j0 + j, y = at(gi, gj), dx = (at(gi + 1, gj) - at(gi - 1, gj)) / (2 * STEP), dz = (at(gi, gj + 1) - at(gi, gj - 1)) / (2 * STEP), l = Math.hypot(dx, 1, dz);
      P[p * 3] = X0 + gi * STEP; P[p * 3 + 1] = y; P[p * 3 + 2] = Z0 + gj * STEP; N[p * 3] = -dx / l; N[p * 3 + 1] = 1 / l; N[p * 3 + 2] = -dz / l; D[p] = Math.max(0.002, this.dirt[gj * W + gi]);
    }
    for (const q of ['position', 'normal', 'aDirt', 'aHeap']) g.attributes[q].needsUpdate = true; this.split(k); const size = { x: TILE, y: 1, z: TILE };
    if (soft && T.was) for (let p = 0; p < n * n; p++) T.rise[p] = P[p * 3 + 1] - T.was[p]; T.was ??= new Float32Array(n * n); T.rise ??= new Float32Array(n * n); for (let p = 0; p < n * n; p++) T.was[p] = P[p * 3 + 1];
    // столкновениям сетка нужна вдвое реже рисунка: глыба на мелкой сетке касается десятков треугольников сразу, и шаг физики дорожает в полтора раза
    const M = heaped ? 12 : CELLS, F = new Float32Array((M + 1) * (M + 1)), q = CELLS / M; for (let i = 0; i <= M; i++) for (let j = 0; j <= M; j++) { const u = i * q, v = j * q, a0 = Math.min(CELLS - 1, u | 0), b0 = Math.min(CELLS - 1, v | 0), s = u - a0, t = v - b0, y = (c, d) => P[(d * n + c) * 3 + 1]; F[i * (M + 1) + j] = 20 + (y(a0, b0) * (1 - s) + y(a0 + 1, b0) * s) * (1 - t) + (y(a0, b0 + 1) * (1 - s) + y(a0 + 1, b0 + 1) * s) * t; } // в Rapier столбцы идут вдоль X
    if (soft) { T.col.setShape(new R.Heightfield(M, M, F, size)); return; } // середина коллайдера всегда на −20: по ней землю узнаёт DestructionWorld.holds
    world.removeCollider(T.col, true); T.col = world.createCollider(R.ColliderDesc.heightfield(M, M, F, size).setTranslation(X0 + (a + 0.5) * TILE, -20, Z0 + (b + 0.5) * TILE).setFriction(0.95).setCollisionGroups(0xfffffbff));
  }

  /** На сколько поднялась поверхность квадрата k при последней перестройке. */
  lifted(k, x, z) { const T = this.tiles[k], i = Math.round((x - X0) / STEP) - (k % TX) * CELLS, j = Math.round((z - Z0) / STEP) - Math.floor(k / TX) * CELLS; return T.rise && i >= 0 && j >= 0 && i <= CELLS && j <= CELLS ? T.rise[j * (CELLS + 1) + i] : 0; }

  clear() {
    if (!this.touched) return; this.touched = false; this.dirty.clear(); this.heap?.clear();
    this.tiles.forEach((T, k) => { if (!T.mesh && !this.stirred.has(k)) return; const i = (k % TX) * CELLS, j0 = Math.floor(k / TX) * CELLS; for (let j = j0; j <= j0 + CELLS; j++) { this.h.fill(0, j * W + i, j * W + i + CELLS + 1); this.dirt.fill(0, j * W + i, j * W + i + CELLS + 1); } }); this.stirred.clear(); // на большой карте чистим только перерытое
    this.tiles.forEach((T, k) => { if (T.mesh) { this.scene.remove(T.mesh); T.mesh.geometry.dispose(); T.mesh = T.was = T.rise = null; this.mask.image.data[k] = 0; } if (T.col) { this.world.removeCollider(T.col, false); T.col = null; } }); this.mask.needsUpdate = true;
    this.blocks.forEach((q, b) => { if (!q) this.whole(b); });
  }
}
Terrain.AREA = [X0, Z0, TX * TILE, TZ * TILE, TX, TZ];
