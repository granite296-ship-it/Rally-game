// Склад мешей здания: страницы BatchedMesh фиксированного размера. Освободившееся место отдаётся
// следующему куску подходящего размера, поэтому буферы никогда не перезаливаются целиком.
// Отбор видимого — свой: у каждого куска заранее посчитан шар в мире, а стены, лежащие в буфере подряд, рисуются одним вызовом.

import * as THREE from 'three';

const ATTR = [['position', 3, false], ['normal', 4, true], ['uv', 2, false], ['aSurf', 4, true], ['aEdge', 2, true]];

export function toBufferGeometry(data) {
  const g = new THREE.BufferGeometry();
  for (const [k, n, norm] of ATTR) g.setAttribute(k, new THREE.BufferAttribute(data[k], n, norm));
  return g;
}

const PAGE = 160000, INST = 1400, BINS = 48;
const cls = (n) => Math.max(0, Math.ceil(Math.log(n / 48) / Math.log(1.3)));
const room = (c) => Math.ceil((48 * 1.3 ** c) / 3) * 3;
const F = new THREE.Frustum(), M = new THREE.Matrix4(), PL = new Float64Array(24);
const pick = new Int32Array(INST + 64), bin = new Uint8Array(INST + 64), head = new Int32Array(BINS + 1), ord = new Int32Array(INST + 64);

/** Мельче этого (радиус на расстояние) кусок на экране не виден: для глаза, для отражения в луже. */
export const TINY = { eye: 0.0017, mirror: 0.012, shadow: 0.075 };

class Page extends THREE.BatchedMesh {
  constructor(size, material) {
    super(INST, size, 0, material);
    this.castShadow = this.receiveShadow = true; this.frustumCulled = false;
    this.ball = new Float32Array(INST * 4); this.from = new Int32Array(INST); this.len = new Int32Array(INST); this.cap = new Int32Array(INST);
    this.on = new Uint8Array(INST); // 1 — сам по себе, 2 — неподвижная часть дома
    this.chunk = new Int32Array(INST); this.see = new Float32Array(INST).fill(1e9);
    this.runs = { n: 0, ball: new Float32Array(INST * 4), from: new Int32Array(INST), len: new Int32Array(INST), id: new Int32Array(INST) }; this.stale = true; this.top = 0;
  }

  /** Залить модель в отведённое место: целыми массивами, хвост — нулями. В three это делается по одному числу. */
  setGeometryAt(gid, geo) {
    const G = this._geometryInfo[gid], A = this.geometry.attributes; G.vertexCount = geo.attributes.position.count; G.start = G.vertexStart; G.count = G.vertexCount; G.boundingBox = G.boundingSphere = null;
    for (const k in A) { const d = A[k], s = geo.attributes[k], n = d.itemSize, o = G.vertexStart * n, e = o + G.reservedVertexCount * n; d.array.set(s.array, o); d.array.fill(0, o + s.array.length, e); d.needsUpdate = true; d.addUpdateRange(o, e - o); }
    return gid;
  }

  /** Стены, которые в буфере лежат подряд и относятся к одному отсеку дома, склеиваем в один отрезок. */
  join() {
    this.stale = false; const R = this.runs, L = []; R.n = 0;
    for (let i = 0; i < this.top; i++) if (this.on[i] === 2) L.push(i);
    L.sort((a, b) => this.from[a] - this.from[b]);
    let end = -1, ch = -1;
    for (const i of L) {
      const o = i * 4, B = this.ball;
      if (this.from[i] === end && this.chunk[i] === ch) {
        const k = R.n - 1, q = k * 4, Q = R.ball, dx = B[o] - Q[q], dy = B[o + 1] - Q[q + 1], dz = B[o + 2] - Q[q + 2], d = Math.hypot(dx, dy, dz);
        R.len[k] = this.from[i] + this.len[i] - R.from[k];
        if (d + B[o + 3] > Q[q + 3]) { if (d + Q[q + 3] <= B[o + 3]) { for (let j = 0; j < 4; j++) Q[q + j] = B[o + j]; } else { const r = (d + Q[q + 3] + B[o + 3]) / 2, t = (r - Q[q + 3]) / d; Q[q] += dx * t; Q[q + 1] += dy * t; Q[q + 2] += dz * t; Q[q + 3] = r; } }
      } else { const k = R.n++; for (let j = 0; j < 4; j++) R.ball[k * 4 + j] = B[o + j]; R.from[k] = this.from[i]; R.len[k] = this.len[i]; R.id[k] = i; }
      end = this.from[i] + this.cap[i]; ch = this.chunk[i];
    }
  }

  cull(cam) {
    if (this.stale) this.join();
    M.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); F.setFromProjectionMatrix(M, cam.coordinateSystem, cam.reversedDepth);
    for (let i = 0; i < 6; i++) { const p = F.planes[i]; PL[i * 4] = p.normal.x; PL[i * 4 + 1] = p.normal.y; PL[i * 4 + 2] = p.normal.z; PL[i * 4 + 3] = p.constant; }
    const e = cam.matrixWorld.elements, cx = e[12], cy = e[13], cz = e[14], fx = -e[8], fy = -e[9], fz = -e[10], flat = cam.isOrthographicCamera, tiny = cam.userData.mirror ? TINY.mirror : TINY.eye, short = cam.userData.mirror ? 0.3 : 1;
    const R = this.runs, N = R.n, all = N + this.top; let n = 0; head.fill(0);
    for (let j = 0; j < all; j++) {
      const own = j >= N, i = own ? j - N : j; if (own && this.on[i] !== 1) continue;
      const B = own ? this.ball : R.ball, o = i * 4, x = B[o], y = B[o + 1], z = B[o + 2], r = B[o + 3];
      if (own && flat && r < TINY.shadow) continue;
      let out = false; for (let p = 0; p < 24; p += 4) if (PL[p] * x + PL[p + 1] * y + PL[p + 2] * z + PL[p + 3] < -r) { out = true; break; } if (out) continue;
      const dx = x - cx, dy = y - cy, dz = z - cz, q = dx * fx + dy * fy + dz * fz;
      if (own) { const d = flat ? q * 0.5 : Math.sqrt(dx * dx + dy * dy + dz * dz); if (!flat && r < d * tiny || d > this.see[i] * short) continue; }
      const b = bin[n] = Math.max(0, Math.min(BINS - 1, ((q - r) * (q < 48 ? 0.5 : 0.25) + (q < 48 ? 0 : 12)) | 0)); pick[n++] = j; head[b + 1]++;
    }
    for (let b = 0; b < BINS; b++) head[b + 1] += head[b];
    for (let k = 0; k < n; k++) ord[head[bin[k]]++] = pick[k];
    const S = this._multiDrawStarts, C = this._multiDrawCounts, I = this._indirectTexture.image.data;
    for (let k = 0; k < n; k++) { const j = ord[k]; if (j < N) { S[k] = R.from[j]; C[k] = R.len[j]; I[k] = R.id[j]; } else { const i = j - N; S[k] = this.from[i]; C[k] = this.len[i]; I[k] = i; } }
    this._indirectTexture.needsUpdate = true; this._multiDrawCount = n; this._multiDrawBytesPerElement = 1; this._visibilityChanged = false;
  }
  onBeforeRender(r, s, cam) { this.cull(cam); }
  onBeforeShadow(r, o, cam, shadowCam) { this.cull(shadowCam); }
}

export class Batch {
  /** first — сколько вершин ждём сразу, many — сколько кусков: на страницу их влезает INST, поэтому большой дом сразу делим на страницы. */
  constructor(scene, material, first, step = PAGE, many = 0) {
    this.scene = scene; this.material = material; this.pages = []; this.step = step; this.on = true;
    this.v4 = new THREE.Vector4();
    this.page(Math.max(step, Math.round(many > INST ? (first * INST) / many : first)));
  }

  page(size) {
    const m = new Page(size, this.material); m.visible = this.on; if (this.pages.length) m.castShadow = this.pages[0].m.castShadow;
    this.scene.add(m);
    const P = { m, left: size, free: new Map(), inst: 0, size: [] };
    this.pages.push(P);
    return P;
  }

  /** origin — начало координат куска в здании, char — обугленность 0..1. chunk — отсек дома, если кусок неподвижен; see — дальше не рисуем. */
  add(data, origin, char = 0, chunk = -1, see = 1e9) {
    const c = cls(data.count), need = room(c), g = toBufferGeometry(data);
    let P, gid;
    for (const q of this.pages) {
      if (q.inst >= INST) continue;
      for (let k = c; k < c + 3 && gid === undefined; k++) { const f = q.free.get(k); if (f?.length) { gid = f.pop(); P = q; P.m.setGeometryAt(gid, g); } }
      if (gid !== undefined) break;
    }
    if (gid === undefined) {
      P = this.pages.find((q) => q.inst < INST && q.left >= need) || this.page(Math.max(this.step, need));
      gid = P.m.addGeometry(g, need); P.left -= need;
      P.size[gid] = c;
    }
    const m = P.m, id = m.addInstance(gid), G = m._geometryInfo[gid]; P.inst++;
    m.from[id] = G.vertexStart; m.len[id] = data.count; m.cap[id] = G.reservedVertexCount; m.on[id] = chunk >= 0 ? 2 : 1; m.chunk[id] = chunk; m.see[id] = see; m.top = Math.max(m.top, id + 1); m.stale ||= chunk >= 0;
    // шар вокруг куска: середина коробки и самая дальняя вершина
    const A = data.position, n = data.count * 3; let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9, r = 0;
    for (let i = 0; i < n; i += 3) { const x = A[i], y = A[i + 1], z = A[i + 2]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z; }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, cz = (z0 + z1) / 2; for (let i = 0; i < n; i += 3) { const x = A[i] - cx, y = A[i + 1] - cy, z = A[i + 2] - cz, d = x * x + y * y + z * z; if (d > r) r = d; }
    const h = { P, gid, id, origin, cx, cy, cz, r: Math.sqrt(r) };
    this.char(h, char);
    return h;
  }

  char(h, k) { h.P.m.setColorAt(h.id, this.v4.set(h.origin[0], h.origin[1], h.origin[2], 1 - k)); }
  matrix(h, m) {
    const p = h.P.m, o = h.id * 4; p.setMatrixAt(h.id, m);
    const e = m.elements, x = h.cx, y = h.cy, z = h.cz, B = p.ball; B[o] = e[0] * x + e[4] * y + e[8] * z + e[12]; B[o + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]; B[o + 2] = e[2] * x + e[6] * y + e[10] * z + e[14]; B[o + 3] = h.r;
  }
  reach(h, see) { h.P.m.see[h.id] = see; }

  drop(h) {
    const { P, gid, id } = h, k = P.size[gid];
    if (P.m.on[id] === 2) P.m.stale = true; P.m.on[id] = 0;
    P.m.deleteInstance(id); P.inst--;
    let f = P.free.get(k); if (!f) P.free.set(k, f = []); f.push(gid);
  }

  /** Спящий дом не рисуем вовсе. */
  show(on) { this.on = on; for (const { m } of this.pages) m.visible = on; }
  get vertices() { return this.pages.reduce((s, p) => s + p.m._maxVertexCount, 0); }
  dispose() { for (const { m } of this.pages) { this.scene.remove(m); m.dispose(); } this.pages.length = 0; }
}
