// Пачка одинаковых предметов. Видеочипу достаётся только то, что сейчас в кадре: вблизи — подробная модель,
// дальше — простая, совсем далеко — ничего. Список пересобирается, когда камера заметно сдвинулась или повернулась.

import * as THREE from 'three';
import { REACH } from './batch.js';

const V = { x: 1e9, z: 0, fx: 1, fz: 0, c: 0, s: 1, all: true, safe: 30, zoom: 1, pitch: 0, fov: 0 }, D = new THREE.Vector3(), ALL = new Set();

/** Та же геометрия под другим именем: вершины общие, а список копий у каждой пачки свой. */
export function share(g, index = g.index) {
  const q = new THREE.BufferGeometry(); for (const k in g.attributes) q.setAttribute(k, g.attributes[k]); if (index) q.setIndex(index); q.groups = g.groups; q.boundingSphere = g.boundingSphere; return q;
}

export class Herd {
  /**
   * levels: [{ to, parts: [[геометрия, материал, материал тени]], cast }] — до какого расстояния годится модель.
   * r — радиус предмета; extra — имя дополнительных чисел у каждой копии, wide — сколько их; room — запас мест под копии, которые появятся позже (add); tint — у копий свой цвет, его берут части с четвёртым полем true.
   */
  constructor(scene, n, levels, { r = 1, extra = null, wide = 1, room = 0, tint = false, order = 0 } = {}) {
    Object.assign(this, { scene, n, r, wide }); this.base = n; n = this.cap = n + room; this.array = new Float32Array(n * 16); this.extra = extra ? new Float32Array(n * wide) : null; this.tint = tint ? new Float32Array(n * 3) : null; this.dirty = true;
    this.levels = levels.map(({ to, parts, cast = true }) => {
      const at = new THREE.InstancedBufferAttribute(new Float32Array(n * 16), 16).setUsage(THREE.DynamicDrawUsage), ex = extra ? new THREE.InstancedBufferAttribute(new Float32Array(n * wide), wide).setUsage(THREE.DynamicDrawUsage) : null, ct = tint ? new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage) : null;
      const ims = parts.map(([g, m, depth, col]) => { const geo = ex ? share(g) : g; if (ex) geo.setAttribute(extra, ex); const im = new THREE.InstancedMesh(geo, m, 0); im.instanceMatrix = at; im.count = 0; im.visible = false; im.castShadow = cast; im.receiveShadow = true; im.frustumCulled = false; im.matrixAutoUpdate = false; im.renderOrder = order; if (depth) im.customDepthMaterial = depth; if (col) im.instanceColor = ct; scene.add(im); return im; });
      return { to, cast, at, ex, ct, ims, ids: new Uint16Array(n).fill(65535), k: 0, was: -1 };
    });
    this.far = levels.at(-1).to; ALL.add(this);
  }

  set(i, m) { m.toArray(this.array, i * 16); this.dirty = true; }
  hide(i) { this.array.fill(0, i * 16, i * 16 + 12); this.array[i * 16 + 13] = -50; this.dirty = true; }
  touch() { this.dirty = true; }
  /** Занять ещё одно место. −1 — мест нет. */
  add() { return this.n < this.cap ? this.n++ : -1; }
  set visible(v) { this.off = !v; this.dirty = true; }

  pick() {
    const A = this.array, L = this.levels, { r, far, n } = this, { x, z, fx, fz, c, s, all, safe, zoom } = V; for (const l of L) l.k = 0;
    if (!this.off) for (let i = 0; i < n; i++) {
      const o = i * 16; if (A[o + 5] === 0 && A[o] === 0) continue;
      const dx = A[o + 12] - x, dz = A[o + 14] - z, d = Math.sqrt(dx * dx + dz * dz), e = d * zoom; if (e > far * REACH.far) continue;
      if (d > safe + r && !all && Math.abs(dx * fz - dz * fx) * c - (dx * fx + dz * fz) * s > r + 1.5) continue; // не в кадре и тени сюда не бросает
      let q = 0; while (e * Herd.haste > L[q].to * REACH.lod && q < L.length - 1) q++;
      const l = L[q], k = l.k++; if (l.ids[k] !== i) { l.ids[k] = i; l.new = true; }
    }
    for (const l of L) {
      if (!this.dirty && !l.new && l.k === l.was) continue; const B = l.at.array, k = l.k;
      for (let j = 0; j < k; j++) { const a = l.ids[j] * 16, b = j * 16; for (let q = 0; q < 16; q++) B[b + q] = A[a + q]; if (l.ex) { const w = this.wide, o = l.ids[j] * w; for (let q = 0; q < w; q++) l.ex.array[j * w + q] = this.extra[o + q]; } if (l.ct) for (let q = 0; q < 3; q++) l.ct.array[j * 3 + q] = this.tint[l.ids[j] * 3 + q]; }
      l.was = k; l.new = false; for (const im of l.ims) { im.count = k; im.visible = k > 0; } if (!k) continue;
      l.at.clearUpdateRanges(); l.at.addUpdateRange(0, k * 16); l.at.needsUpdate = true; if (l.ex) { l.ex.clearUpdateRanges(); l.ex.addUpdateRange(0, k * this.wide); l.ex.needsUpdate = true; } if (l.ct) { l.ct.clearUpdateRanges(); l.ct.addUpdateRange(0, k * 3); l.ct.needsUpdate = true; }
    }
    this.dirty = false;
  }

  /** Для запекания теней: в списки попадает всё, что отбрасывает тень, на всём районе или на его куске [x0, z0, x1, z1], а не только видимое. */
  static freeze(area) {
    for (const h of ALL) {
      const L = h.levels; let q = -1; if (h.r > 1.4 && !h.off) L.forEach((l, i) => { if (l.cast) q = i; }); const A = h.array;
      L.forEach((l, j) => { l.was = -1; l.ids.fill(65535); if (j !== q) { for (const im of l.ims) { im.count = 0; im.visible = false; } return; }
        const B = l.at.array, w = h.wide; let k = 0; for (let i = 0; i < h.n; i++) { const o = i * 16, x = A[o + 12], z = A[o + 14]; if ((A[o + 5] === 0 && A[o] === 0) || (area && (x < area[0] - 60 || x > area[2] + 60 || z < area[1] - 60 || z > area[3] + 60))) continue; for (let e = 0; e < 16; e++) B[k * 16 + e] = A[o + e]; if (l.ex) for (let e = 0; e < w; e++) l.ex.array[k * w + e] = h.extra[i * w + e]; k++; }
        for (const im of l.ims) { im.count = k; im.visible = k > 0; } l.at.clearUpdateRanges(); l.at.addUpdateRange(0, k * 16); l.at.needsUpdate = true; if (l.ex) { l.ex.clearUpdateRanges(); l.ex.addUpdateRange(0, k * w); l.ex.needsUpdate = true; } }); h.dirty = true;
    }
  }

  /** Во сколько раз раньше подробная модель сменяется простой: растёт, когда телефон не успевает. */
  static haste = 1;
  /** Звать раз в кадр до отрисовки. half — половина стороны карты теней. Возвращает true, если список менялся целиком. */
  static update(cam, half) {
    cam.getWorldDirection(D); const e = cam.matrixWorld.elements, x = e[12], z = e[14], h = Math.hypot(D.x, D.z), pitch = Math.atan2(D.y, h), ty = Math.tan(cam.fov * Math.PI / 360), tx = ty * cam.aspect;
    const fx = h > 1e-3 ? D.x / h : V.fx, fz = h > 1e-3 ? D.z / h : V.fz;
    const turn = Math.hypot(x - V.x, z - V.z) > 1.2 || fx * V.fx + fz * V.fz < 0.9982 || Math.abs(pitch - V.pitch) > 0.06 || Math.abs(cam.fov - V.fov) > 1.5 || V.half !== half || V.haste !== Herd.haste;
    if (turn) { // клин видимости сверху: с запасом, чтобы между пересборками ничего не пропадало
      const q = Math.cos(pitch) - ty * Math.abs(Math.sin(pitch)), a = q > 0.05 ? Math.atan2(tx, q) + 0.1 : 9;
      Object.assign(V, { x, z, fx, fz, pitch, fov: cam.fov, half, haste: Herd.haste, all: a > 1.5, c: Math.cos(a), s: Math.sin(a), safe: half * 0.6 + 6, zoom: Math.min(1, ty / 0.7) });
    }
    for (const q of ALL) if (turn || q.dirty) q.pick();
    return turn;
  }
}
