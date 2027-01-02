// Собрать модели техники в public/war: node tools/war/bake.mjs [t90 m1 ka52 ah64]
// Каждая часть — два уровня подробности. Затенение в углах просчитано лучами и лежит в вершинах.
import { writeFileSync, mkdirSync } from 'node:fs';
import RAPIER from '@dimforge/rapier3d-simd-compat';
import { Kit, V } from './kit.mjs';

const { add, sub, mul, cross, len, norm } = V, OUT = process.env.OUT || new URL('../../public/war/', import.meta.url).pathname, CELL = 0.42;
const srgb = (h) => [(h >> 16) & 255, (h >> 8) & 255, h & 255];

/** Крупные грани дробим по самому длинному ребру: правило зависит только от ребра, поэтому щелей не бывает. */
function split(T, max) {
  const out = [], S = [...T]; while (S.length) {
    const t = S.pop(), e = [len(sub(t[1], t[0])), len(sub(t[2], t[1])), len(sub(t[0], t[2]))], i = e[0] >= e[1] && e[0] >= e[2] ? 0 : e[1] >= e[2] ? 1 : 2; if (e[i] <= max) { out.push(t); continue; }
    const j = (i + 1) % 3, k = (i + 2) % 3, m = mul(add(t[i], t[j]), 0.5), n = norm(add(t[3 + i], t[3 + j])), A = [], B = []; A[0] = t[i]; A[1] = m; A[2] = t[k]; A[3] = t[3 + i]; A[4] = n; A[5] = t[3 + k]; A[6] = t[6]; B[0] = m; B[1] = t[j]; B[2] = t[k]; B[3] = n; B[4] = t[3 + j]; B[5] = t[3 + k]; B[6] = t[6]; S.push(A, B);
  } return out;
}
const RAYS = Array.from({ length: 40 }, (_, i) => { const u = (i + 0.5) / 40, r = Math.sqrt(u), a = i * 2.39996; return [r * Math.cos(a), r * Math.sin(a), Math.sqrt(1 - u)]; });

/** Сколько неба видит каждая вершина части, если вокруг стоит всё из around. */
function shade(T, around, ground) {
  const W = new RAPIER.World({ x: 0, y: 0, z: 0 }), P = new Float32Array(around.length * 9), I = new Uint32Array(around.length * 3); around.forEach((t, i) => { for (let k = 0; k < 3; k++) { P.set(t[k], i * 9 + k * 3); I[i * 3 + k] = i * 3 + k; } }); W.createCollider(RAPIER.ColliderDesc.trimesh(P, I)); W.step();
  const ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }), memo = new Map(), FAR = 1.5;
  const sky = (p, n) => { const key = [...p.map((v) => Math.round(v * 500)), ...n.map((v) => Math.round(v * 20))].join(); let a = memo.get(key); if (a !== undefined) return a; const u = norm(cross(Math.abs(n[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], n)), v = cross(n, u), o = add(p, mul(n, 0.006)); ray.origin.x = o[0]; ray.origin.y = o[1]; ray.origin.z = o[2]; let s = 0;
    for (const [x, y, z] of RAYS) { const d = [u[0] * x + v[0] * y + n[0] * z, u[1] * x + v[1] * y + n[1] * z, u[2] * x + v[2] * y + n[2] * z]; ray.dir.x = d[0]; ray.dir.y = d[1]; ray.dir.z = d[2]; const h = W.castRay(ray, FAR, false); let t = h ? h.timeOfImpact : FAR; if (ground !== null && d[1] < 0) t = Math.min(t, 0.35 + (o[1] - ground) / -d[1]); s += Math.min(1, t / FAR) ** 0.6; } memo.set(key, (a = s / RAYS.length)); return a; };
  for (const t of T) { t[7] = sky(t[0], t[3]); t[8] = sky(t[1], t[4]); t[9] = sky(t[2], t[5]); } W.free();
}

function weld(T, up) {
  const map = new Map(), v = [], I = new Uint32Array(T.length * 3); let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const t of T) for (let k = 0; k < 3; k++) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], t[k][a]); hi[a] = Math.max(hi[a], t[k][a]); }
  const c = lo.map((l, a) => (l + hi[a]) / 2), s = Math.max(...lo.map((l, a) => hi[a] - l)) / 2 || 1, q = (x) => Math.round(Math.max(-1, Math.min(1, x)) * 32767), b = (x) => Math.round(Math.max(-1, Math.min(1, x)) * 127);
  T.forEach((t, i) => { const [hex, camo, rough, metal, kind] = t[6], col = srgb(hex); for (let k = 0; k < 3; k++) { const r = [...t[k].map((x, a) => q((x - c[a]) / s)), ...t[3 + k].map(b), ...col, Math.round((t[7 + k] ?? 1) * 255), Math.round(camo * 255), Math.round(rough * 255), Math.round(metal * 255), kind * 40, Math.round(Math.max(0, Math.min(1, ((t[k][1] + up) / 2.54))) * 127)], key = r.join(); let j = map.get(key); if (j === undefined) { map.set(key, (j = v.length)); v.push(r); } I[i * 3 + k] = j; } });
  return { v, I, c, s, n: v.length, box: [lo, hi] };
}

await RAPIER.init(); mkdirSync(OUT, { recursive: true });
const want = process.argv.slice(2), ALL = ['t90', 'm1', 'ka52', 'ah64'];
for (const id of want.length ? want : ALL) {
  const t0 = performance.now(), { default: make, info } = await import(`./${id}.mjs`), parts = {}, chunks = []; let off = 0;
  const put = (A) => { const pad = (4 - (off % 4)) % 4; if (pad) { chunks.push(Buffer.alloc(pad)); off += pad; } const o = off; chunks.push(Buffer.from(A.buffer, A.byteOffset, A.byteLength)); off += A.byteLength; return o; };
  const near = make(0), low = make(1), says = [];
  const all = (M, names) => names.flatMap((n) => { const q = M[n], o = q.at || [0, 0, 0], seat = q.seats || [o]; return seat.flatMap((s) => q.kit.T.map((t) => [add(t[0], s), add(t[1], s), add(t[2], s)])); });
  for (const [name, P] of Object.entries(near)) {
    const e = { at: P.at || [0, 0, 0], lods: [], ...(P.seats ? { seats: P.seats } : {}), ...(P.glass ? { glass: true } : {}), ...(P.spin ? { spin: P.spin } : {}), ...(P.more || {}) };
    [near, low].forEach((M, l) => { if (!M[name]) return; const Q = M[name]; let T = Q.kit.T; if (!T.length) return; if (!l) T = split(T, P.cell || CELL); else T = T.map((t) => [...t]);
      const o = (Q.seats || [Q.at || [0, 0, 0]])[0], around = Q.glass ? null : all(M, (P.near || Object.keys(M)).filter((n) => M[n] && !M[n].glass && (!M[n].ghost || n === name))).map((t) => t.map((v) => sub(v, o))); if (around) shade(T, around, info.heli ? null : -o[1]);
      const w = weld(T, o[1]); const pos = new Int16Array(w.n * 4), nor = new Int8Array(w.n * 4), col = new Uint8Array(w.n * 4), mat = new Uint8Array(w.n * 4); w.v.forEach((r, i) => { pos.set([r[0], r[1], r[2], 0], i * 4); nor.set([r[3], r[4], r[5], r[14]], i * 4); col.set(r.slice(6, 10), i * 4); mat.set(r.slice(10, 14), i * 4); });
      const idx = w.n > 65535 ? w.I : Uint16Array.from(w.I); e.lods.push({ n: w.n, i: w.I.length, big: w.n > 65535, c: w.c.map((x) => +x.toFixed(5)), s: +w.s.toFixed(5), box: w.box.map((b) => b.map((x) => +x.toFixed(3))), o: [put(pos), put(nor), put(col), put(mat), put(idx)] }); });
    if (e.lods.length) { parts[name] = e; says.push(`${name} ${e.lods.map((q) => (q.i / 3) | 0).join('/')}${P.seats ? `×${P.seats.length}` : ''}`); }
  }
  const head = Buffer.from(JSON.stringify({ id, info, parts })), pad = (4 - (head.length % 4)) % 4, pre = Buffer.alloc(8); pre.writeUInt32LE(0x31574d53, 0); pre.writeUInt32LE(head.length + pad, 4); const file = Buffer.concat([pre, head, Buffer.alloc(pad, 32), ...chunks]); writeFileSync(`${OUT}${id}.bin`, file);
  const tri = (l) => Object.values(parts).reduce((s, e) => s + ((e.lods[l]?.i || 0) / 3) * (e.seats?.length || 1), 0); console.log(`${id}: ${(file.length / 1e6).toFixed(2)} МБ, треугольников ${Math.round(tri(0) / 1000)}к вблизи, ${Math.round(tri(1) / 1000)}к вдали, ${((performance.now() - t0) / 1000).toFixed(1)} с\n  ${says.join(', ')}`);
}
