// Склад мешей здания: страницы BatchedMesh фиксированного размера. Освободившееся место отдаётся
// следующему куску подходящего размера, поэтому буферы никогда не перезаливаются целиком.

import * as THREE from 'three';

const ATTR = [['position', 3, false], ['normal', 4, true], ['uv', 2, false], ['aSurf', 4, true], ['aEdge', 2, true]];

export function toBufferGeometry(data) {
  const g = new THREE.BufferGeometry();
  for (const [k, n, norm] of ATTR) g.setAttribute(k, new THREE.BufferAttribute(data[k], n, norm));
  return g;
}

const PAGE = 160000, INST = 1400;
const cls = (n) => Math.max(0, Math.ceil(Math.log(n / 48) / Math.log(1.3)));
const room = (c) => Math.ceil((48 * 1.3 ** c) / 3) * 3;

export class Batch {
  constructor(scene, material, first) {
    this.scene = scene; this.material = material; this.pages = [];
    this.v4 = new THREE.Vector4();
    this.page(Math.max(PAGE, first));
  }

  page(size) {
    const m = new THREE.BatchedMesh(INST, size, 0, this.material);
    m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.sortObjects = true;
    this.scene.add(m);
    const P = { m, left: size, free: new Map(), inst: 0 };
    this.pages.push(P);
    return P;
  }

  /** origin — начало координат куска в здании, char — обугленность 0..1. */
  add(data, origin, char = 0) {
    const c = cls(data.count), need = room(c), g = toBufferGeometry(data);
    let P, gid;
    for (const q of this.pages) {
      if (q.inst >= INST) continue;
      for (let k = c; k < c + 3 && gid === undefined; k++) { const f = q.free.get(k); if (f?.length) { gid = f.pop(); P = q; P.m.setGeometryAt(gid, g); } }
      if (gid !== undefined) break;
    }
    if (gid === undefined) {
      P = this.pages.find((q) => q.inst < INST && q.left >= need) || this.page(Math.max(PAGE, need));
      gid = P.m.addGeometry(g, need); P.left -= need;
      (P.size ??= [])[gid] = c;
    }
    const id = P.m.addInstance(gid); P.inst++;
    const h = { P, gid, id, origin };
    this.char(h, char);
    return h;
  }

  char(h, k) { h.P.m.setColorAt(h.id, this.v4.set(h.origin[0], h.origin[1], h.origin[2], 1 - k)); }
  matrix(h, m) { h.P.m.setMatrixAt(h.id, m); }

  drop(h) {
    const { P, gid, id } = h, k = P.size[gid];
    P.m.deleteInstance(id); P.inst--;
    let f = P.free.get(k); if (!f) P.free.set(k, f = []); f.push(gid);
  }

  get vertices() { return this.pages.reduce((s, p) => s + p.m._maxVertexCount, 0); }
  dispose() { for (const { m } of this.pages) { this.scene.remove(m); m.dispose(); } this.pages.length = 0; }
}
