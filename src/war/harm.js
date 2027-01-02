// Повреждения техники: модули внутри и то, что видно снаружи. Модель собрана из сотен отдельных деталей,
// поэтому от неё отлетает ровно то, во что попали: экран, коробка защиты, люк, крыло, хвост, лопасть.

import * as THREE from 'three';
import { clamp, lerp } from '../core/math.js';
import { L } from '../world/layers.js';

const V = THREE.Vector3, R1 = Math.random, rr = (a, b) => a + (b - a) * R1(), SCRAP = 0x00020001;

/** Модули: name, p — где стоит, r — размер, top — едет вместе с башней. */
const MODS = {
  t90: { engine: ['Двигатель', [-2.4, 1.0, 0], 1.05], ammo: ['Боекомплект', [0.1, 0.8, 0], 0.9], ring: ['Башня', [0.3, 1.45, 0], 0.8], gun: ['Пушка', [3.4, 1.79, 0], 0.5, 1], optics: ['Прицел', [0.75, 2.42, -0.6], 0.45, 1], trackR: ['Правая гусеница', [0, 0.5, 1.5], 0.6], trackL: ['Левая гусеница', [0, 0.5, -1.5], 0.6] },
  m1: { engine: ['Двигатель', [-2.8, 1.05, 0], 1.1], ammo: ['Боекомплект', [-2.3, 2.05, 0], 0.85, 1], ring: ['Башня', [0.28, 1.6, 0], 0.85], gun: ['Пушка', [3.5, 1.93, 0], 0.5, 1], optics: ['Прицел', [0.9, 2.66, 0.5], 0.45, 1], trackR: ['Правая гусеница', [0, 0.5, 1.45], 0.6], trackL: ['Левая гусеница', [0, 0.5, -1.45], 0.6] },
  ka52: { rotor: ['Винты', [-0.35, 4.6, 0], 1.0], engR: ['Правый двигатель', [-0.9, 2.9, 1.2], 0.75], engL: ['Левый двигатель', [-0.9, 2.9, -1.2], 0.75], tail: ['Хвост', [-6.6, 2.2, 0], 1.7], gun: ['Пушка', [1.2, 1.34, 0.98], 0.6], ctrl: ['Управление', [0.3, 1.9, 0], 0.7] },
  ah64: { rotor: ['Винт', [0, 3.9, 0], 0.9], engR: ['Правый двигатель', [-1.5, 2.6, 1.0], 0.75], engL: ['Левый двигатель', [-1.5, 2.6, -1.0], 0.75], tail: ['Хвостовой винт', [-7.4, 2.4, 0], 2.0], gun: ['Пушка', [2.8, 0.86, 0], 0.6], ctrl: ['Управление', [0.8, 1.8, 0], 0.7] },
};
/** Где ломается: хвост — левее x, крыло — дальше z. */
const SPLIT = { ka52: { tail: -4.7, wing: [-2.3, 0.9, 1.5] }, ah64: { tail: -5.3, wing: [-2.0, 0.9, 1.25] } };
/** Чем бьют: deep — насколько глубоко достаёт, м; mod — урон модулю; hole — пробоина, см. в шейдере; r — размер следа; dent — вмятина; tear — на сколько вокруг срывает детали. */
const HIT = {
  dart: { deep: 4.5, mod: 0.95, hole: 1, r: 0.34, dent: 0.05, tear: 0.25 }, heat: { deep: 2.6, mod: 0.75, hole: 1, r: 0.85, dent: 0.05, tear: 0.55 }, he: { deep: 1.1, mod: 0.5, hole: 0, r: 1.5, dent: 0.16, tear: 1.0 },
  auto: { deep: 0.9, mod: 0.14, hole: 1, r: 0.16, dent: 0, tear: 0 }, bullet: { deep: 0.5, mod: 0.02, hole: 1, r: 0.05, dent: 0, tear: 0 }, wave: { deep: 1.2, mod: 0.4, hole: 0, r: 1.3, dent: 0.14, tear: 0.9 },
};

// ---------------------------------------------------------------- геометрия
/** Разобрать сетку на отдельные детали. Один раз на модель, 5–15 мс. */
function islands(geo) {
  if (geo.userData.isl) return geo.userData.isl; const p = geo.attributes.position.array, ix = geo.index.array, n = p.length / 3, W = new Map(), w = new Uint32Array(n); let m = 0;
  for (let i = 0; i < n; i++) { const k = ((Math.round(p[i * 3] * 1000) + 20000) * 40000 + Math.round(p[i * 3 + 1] * 1000) + 20000) * 40000 + Math.round(p[i * 3 + 2] * 1000) + 20000; let v = W.get(k); if (v === undefined) W.set(k, (v = m++)); w[i] = v; }
  const P = new Int32Array(m).map((_, i) => i), f = (a) => { while (P[a] !== a) a = P[a] = P[P[a]]; return a; }; for (let i = 0; i < ix.length; i += 3) { const a = f(w[ix[i]]); P[f(w[ix[i + 1]])] = a; P[f(w[ix[i + 2]])] = a; }
  const S = new Map(), out = []; for (let i = 0; i < ix.length; i += 3) { const r = f(w[ix[i]]); let q = S.get(r); if (!q) { q = { t: [], b: [1e9, 1e9, 1e9, -1e9, -1e9, -1e9] }; S.set(r, q); out.push(q); } q.t.push(i); for (let k = 0; k < 3; k++) for (let a = 0; a < 3; a++) { const v = p[ix[i + k] * 3 + a]; if (v < q.b[a]) q.b[a] = v; if (v > q.b[a + 3]) q.b[a + 3] = v; } }
  for (const q of out) { const b = q.b; q.c = [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2]; q.size = Math.max(b[3] - b[0], b[4] - b[1], b[5] - b[2]); } return (geo.userData.isl = out);
}
const within = (c, b, e) => c[0] > b[0] - e && c[0] < b[3] + e && c[1] > b[1] - e && c[1] < b[4] + e && c[2] > b[2] - e && c[2] < b[5] + e;
const nrm = (v) => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

/** Вынуть треугольники в отдельную сетку; в старой на их месте пусто. */
function cut(geo, tris) {
  const ix = geo.index.array, A = geo.attributes, N = A.normal.data, of = new Map(), idx = new Uint32Array(tris.length * 3); let n = 0, k = 0; for (const t of tris) for (let j = 0; j < 3; j++) { const v = ix[t + j]; let q = of.get(v); if (q === undefined) of.set(v, (q = n++)); idx[k++] = q; }
  const pos = new Float32Array(n * 3), nr = new Int8Array(n * 4), col = new Uint8Array(n * 4), mat = new Uint8Array(n * 4); for (const [v, q] of of) { for (let a = 0; a < 3; a++) pos[q * 3 + a] = A.position.array[v * 3 + a]; for (let a = 0; a < 4; a++) { nr[q * 4 + a] = N.array[v * 4 + a]; col[q * 4 + a] = A.aCol.array[v * 4 + a]; mat[q * 4 + a] = A.aMat.array[v * 4 + a]; } }
  const g = new THREE.BufferGeometry(), I = new THREE.InterleavedBuffer(nr, 4); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.InterleavedBufferAttribute(I, 3, 0, true)); g.setAttribute('aTall', new THREE.InterleavedBufferAttribute(I, 1, 3, true)); g.setAttribute('aCol', new THREE.BufferAttribute(col, 4, true)); g.setAttribute('aMat', new THREE.BufferAttribute(mat, 4, true)); g.setIndex(new THREE.BufferAttribute(idx, 1)); g.computeBoundingBox(); g.computeBoundingSphere(); drop(geo, tris); return g;
}
function drop(geo, tris) { const ix = geo.index.array; for (const t of tris) ix[t] = ix[t + 1] = ix[t + 2] = 0; geo.index.needsUpdate = true; }

export class Harm {
  constructor(u) {
    this.u = u; this.m = u.m; this.g = u.g; this.mods = {}; for (const [k, [name, p, r, top]] of Object.entries(MODS[u.id])) this.mods[k] = { name, p: new V(...p), r, top: !!top, hp: 1 }; this.gone = {}; this.a = new V(); this.b = new V(); this.still = 0; this.blades = {}; this.turn = 0;
  }
  ok(k) { const m = this.mods[k]; return !m || m.hp > 0; }
  hp(k) { return Math.max(0, this.mods[k]?.hp ?? 1); }

  /** Свои сетки: пока машина цела, все такие же пользуются одной. */
  own(name) {
    const { m } = this, M = m.mesh[name]; m.own ??= {}; if (m.own[name]) return m.own[name]; const L2 = m.own[name] = M.P.geo.map((g) => { const c = new THREE.BufferGeometry(); for (const k of ['normal', 'aTall', 'aCol', 'aMat']) c.setAttribute(k, g.attributes[k]); c.setAttribute('position', new THREE.BufferAttribute(g.attributes.position.array.slice(), 3)); c.setIndex(new THREE.BufferAttribute(g.index.array.slice(), 1)); c.boundingBox = g.boundingBox; c.boundingSphere = g.boundingSphere; c.base = g; return c; }); M.geometry = L2[Math.min(m.lod, L2.length - 1)]; return L2;
  }
  /** Какая часть в этой точке, и точка в её координатах. */
  part(a, d) { const { m, u } = this, T = m.mesh.turret, out = { name: 'hull', p: a.clone(), d: d.clone() }; if (!T || u.lost) return out; const I = u.I; if (a.y > I.turret[1] + 0.06) { out.name = 'turret'; out.p.sub(this.b.set(...I.turret)).applyAxisAngle(THREE.Object3D.DEFAULT_UP, -u.aimYaw); out.d.applyAxisAngle(THREE.Object3D.DEFAULT_UP, -u.aimYaw); } return out; }
  /** Луч до настоящей обшивки: коробка для физики грубее модели. */
  skin(name, o, d, max = 6) {
    const M = this.m.mesh[name], g = (this.m.own?.[name] || M.P.geo).at(-1), p = g.attributes.position.array, ix = g.index.array; let t = max, n = null; const ox = o.x, oy = o.y, oz = o.z, dx = d.x, dy = d.y, dz = d.z;
    for (let i = 0; i < ix.length; i += 3) { const a = ix[i] * 3, b = ix[i + 1] * 3, c = ix[i + 2] * 3, ax = p[a], ay = p[a + 1], az = p[a + 2], ux = p[b] - ax, uy = p[b + 1] - ay, uz = p[b + 2] - az, vx = p[c] - ax, vy = p[c + 1] - ay, vz = p[c + 2] - az, nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, det = -(dx * nx + dy * ny + dz * nz); if (det < 1e-9) continue; const sx = ox - ax, sy = oy - ay, sz = oz - az, q = (sx * nx + sy * ny + sz * nz) / det; if (q < 0 || q >= t) continue; const ex = sy * dz - sz * dy, ey = sz * dx - sx * dz, ez = sx * dy - sy * dx, v1 = (vx * ex + vy * ey + vz * ez) / det, w1 = -(ux * ex + uy * ey + uz * ez) / det; if (v1 < 0 || w1 < 0 || v1 + w1 > 1) continue; t = q; n = [nx, ny, nz]; }
    return n && { p: new V(ox + dx * t, oy + dy * t, oz + dz * t), n: new V(...nrm(n)) };
  }
  /** След в краске: копоть, голый металл, дыра. */
  mark(name, p, n, r, hole) { const H = this.m.hits[name]; if (!H) return; const i = H.at++ % H.p.length; H.n.value = Math.min(H.p.length, Math.max(H.n.value, i + 1)); H.p[i].set(p.x, p.y, p.z, r); H.d[i].set(n.x, n.y, n.z, hole ? 1 : 0); }
  /** Вмятина: металл уходит вдоль удара и морщится. max — сильнее не смять. */
  dent(name, p, d, r, depth, max = 0.7) {
    for (const g of this.own(name)) { const a = g.attributes.position.array, b = g.rest || g.base.attributes.position.array, r2 = r * r; for (let i = 0; i < a.length; i += 3) { const x = a[i] - p.x, y = a[i + 1] - p.y, z = a[i + 2] - p.z, q = x * x + y * y + z * z; if (q > r2) continue; const f = 1 - q / r2, w = Math.sin(b[i] * 13.7 + b[i + 1] * 9.1) * Math.sin(b[i + 2] * 11.3 - b[i] * 7.7), s = depth * f * (0.55 + 0.45 * f) * (1 + 0.55 * w); let X = a[i] + d.x * s + w * depth * 0.22 * f - b[i], Y = a[i + 1] + d.y * s - w * depth * 0.18 * f - b[i + 1], Z = a[i + 2] + d.z * s + w * depth * 0.2 * f - b[i + 2]; const l = Math.hypot(X, Y, Z), k = l > max ? max / l : 1; a[i] = b[i] + X * k; a[i + 1] = b[i + 1] + Y * k; a[i + 2] = b[i + 2] + Z * k; } g.attributes.position.needsUpdate = true; } this.g.shadowDirty = true;
  }
  /** Сорвать детали вокруг точки. big — крупнее этого не отлетает, n — сколько кусков. */
  tear(name, p, r, v, { n = 4, big = 2.3, out = null } = {}) {
    const base = this.m.mesh[name].P.geo, G = this.gone[name] ??= base.map(() => new Set()), I = islands(base[0]), C = []; for (let i = 0; i < I.length; i++) { const q = I[i], b = q.b; if (q.size > big || G[0].has(i)) continue; const d = Math.hypot(Math.max(b[0] - p.x, 0, p.x - b[3]), Math.max(b[1] - p.y, 0, p.y - b[4]), Math.max(b[2] - p.z, 0, p.z - b[5])); if (d < r) C.push([q, i, d]); }
    C.sort((a, b) => b[0].size - a[0].size); const S = []; for (const [q, i, d] of C) { const home = S.find((s) => within(q.c, s.b, 0.05)); if (home) home.i.push(i); else if (S.length < n * 2 && q.size > 0.12 && R1() > d / r - 0.35) S.push({ b: q.b, i: [i] }); } if (!S.length) return 0;
    const own = this.own(name); S.length = Math.min(S.length, n); for (const s of S) { for (const i of s.i) G[0].add(i); this.scrap(name, cut(own[0], s.i.flatMap((i) => I[i].t)), v, out || this.a.set(...I[s.i[0]].c).sub(p)); }
    for (let l = 1; l < own.length; l++) { const J = islands(base[l]), T = []; J.forEach((q, i) => { if (!G[l].has(i) && S.some((s) => within(q.c, s.b, 0.03))) { G[l].add(i); T.push(...q.t); } }); drop(own[l], T); } return S.length;
  }
  /** Оторванный кусок живёт своей жизнью. extra — что ещё уносит с собой. */
  scrap(name, geo, v, out, { mass, extra = [], spin = 5, boxes = null } = {}) {
    const { g, u } = this, R = u.R, M = this.m.mesh[name], c = geo.boundingBox.getCenter(new V()), s = geo.boundingBox.getSize(new V()), o = new THREE.Group(), q = new THREE.Mesh(geo, this.m.mat); M.updateWorldMatrix(true, false); M.localToWorld(o.position.copy(c)); M.getWorldQuaternion(o.quaternion); q.position.copy(c).negate(); q.castShadow = q.receiveShadow = true; o.add(q); g.scene.add(o); for (const e of extra) o.attach(e);
    const w = this.a.copy(out || c).normalize().applyQuaternion(o.quaternion), m = mass ?? clamp(s.x * s.y * s.z * 420, 3, 260), sp = clamp(9 / Math.sqrt(m / 10), 0.8, 6); const rb = g.world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(o.position.x, o.position.y, o.position.z).setRotation(o.quaternion).setLinvel(u.vel.x + v.x + w.x * sp, u.vel.y + v.y + Math.abs(w.y) * sp + sp * 0.5, u.vel.z + v.z + w.z * sp).setAngvel({ x: rr(-spin, spin), y: rr(-spin, spin), z: rr(-spin, spin) }).setAngularDamping(0.4));
    for (const b of boxes || [[0, 0, 0, s.x / 2, s.y / 2, s.z / 2]]) g.world.createCollider(R.ColliderDesc.cuboid(Math.max(0.02, b[3] * 0.94), Math.max(0.02, b[4] * 0.94), Math.max(0.02, b[5] * 0.94)).setTranslation(b[0], b[1], b[2]).setMass(m / (boxes?.length || 1)).setFriction(0.7).setCollisionGroups(SCRAP), rb); return u.war.bit({ o, rb, geo, u });
  }

  // ---------------------------------------------------------------- попадание
  /** p, d — точка и направление в мире; side — поправка на броню. Возвращает сколько прочности снять. */
  strike(p, d, kind, side = 1) {
    const { u, g, m } = this, H = HIT[kind], a = u.local(p, this.a).clone(), ld = d.clone().applyQuaternion(u.inv), P = this.part(a, ld), S = this.skin(P.name, P.p.clone().addScaledVector(P.d, -0.6), P.d, 3.2), at = S ? S.p : P.p, n = S ? S.n : P.d.clone().negate(), soft = u.I.heli; if (m.hits[P.name]) this.mark(P.name, at, n, H.r, H.hole);
    if (kind === 'dart' && soft) { const back = this.skin(P.name, at.clone().addScaledVector(P.d, 3), P.d.clone().negate(), 2.9); if (back) this.mark(P.name, back.p, back.n, 0.5, 1); }
    const v = d.clone().multiplyScalar(kind === 'dart' ? 2 : -1); if (H.dent) this.dent(P.name, at, P.d, H.r * (soft ? 1.5 : 1), H.dent * (soft ? 3.2 : 1), soft ? 0.7 : 0.22); if (H.tear) this.tear(P.name, at, H.tear * (soft ? 1.3 : 1), v, { n: kind === 'he' || kind === 'wave' ? 6 : 3, out: n }); else if (soft && kind === 'auto' && R1() < 0.3) this.tear(P.name, at, 0.2, v, { n: 1, big: 0.9, out: n });
    // что внутри на пути
    const end = this.b.copy(a).addScaledVector(ld, H.deep), dx = end.x - a.x, dy = end.y - a.y, dz = end.z - a.z, l2 = dx * dx + dy * dy + dz * dz || 1; for (const [k, q] of Object.entries(this.mods)) { const c = this.where(q), t = clamp(((c.x - a.x) * dx + (c.y - a.y) * dy + (c.z - a.z) * dz) / l2, 0, 1); let e; if (k.startsWith('track')) { const s = Math.sign(q.p.z); e = a.y < 1.05 && a.z * s > u.I.track.z - 0.45 ? 0.2 : 9; } else e = Math.hypot(a.x + dx * t - c.x, a.y + dy * t - c.y, a.z + dz * t - c.z); if (e < q.r) this.damage(k, H.mod * side * (1.15 - 0.55 * e / q.r) * rr(0.75, 1.2) * (soft ? 1.3 : 1)); }
  }
  where(q) { const { u } = this, T = u.I.turret; if (!q.top || !T) return q.p; const c = this.c ??= new V(); return c.copy(q.p).sub(this.e ??= new V(...T)).applyAxisAngle(THREE.Object3D.DEFAULT_UP, u.aimYaw).add(this.e); }
  /** Взрыв рядом: k — 0..1+, насколько близко и сильно. */
  wave(p, k) {
    const { u } = this, c = this.b.copy(u.pos); c.y += 1.2; const d = c.clone().sub(p).normalize(), o = p.clone().addScaledVector(d, Math.max(0, c.distanceTo(p) - 5)), a = u.local(o, new V()), ld = d.clone().applyQuaternion(u.inv), soft = u.I.heli; for (let i = k > 0.5 ? 3 : 1; i > 0; i--) { const q = a.clone(); q.x += rr(-1.6, 1.6); q.y += rr(-0.5, 0.7); q.z += rr(-0.8, 0.8); const P = this.part(new V(0, q.y, 0), ld); if (P.name === 'turret') { P.p.copy(q).sub(new V(...u.I.turret)).applyAxisAngle(THREE.Object3D.DEFAULT_UP, -u.aimYaw); } else P.p.copy(q); const S = this.skin(P.name, P.p, P.d, 9); if (!S) continue; const r = (0.6 + 0.8 * Math.min(1.4, k)); this.mark(P.name, S.p, S.n, r, 0); if (k > 0.15) this.dent(P.name, S.p, P.d, r * (soft ? 1.4 : 1), (soft ? 0.45 : 0.07) * Math.min(1.5, k), soft ? 0.7 : 0.2); if (k > 0.2) this.tear(P.name, S.p, r * 0.7, d.clone().multiplyScalar(-1.5), { n: Math.round(2 + k * 4), out: S.n }); }
    for (const [key, q] of Object.entries(this.mods)) { const w = this.where(q), near = clamp(1.35 - Math.hypot(w.x - a.x, w.y - a.y, w.z - a.z) / 9, 0.3, 1), s = { optics: 1.5, trackR: 1.15, trackL: 1.15, rotor: 1.3, tail: 1.2, ammo: 0.15, ring: 0.5, gun: 0.5, engine: 0.45 }[key] ?? 0.8; if (k * s * near > 0.06) this.damage(key, k * s * near * rr(0.4, 1)); }
  }
  /** Урон модулю и что из этого следует. */
  damage(k, x) {
    const q = this.mods[k], { u, g } = this; if (!q || q.hp <= 0 || x <= 0 || u.ash) return; q.hp -= x; this.still = 0; const mine = u === u.war.me; if (q.hp > 0) { if (q.hp < 0.5 && !q.told && mine) { q.told = true; g.hud.hint(`${q.name}: повреждение`, 1.6); } return; } q.hp = 0; if (mine && !u.dead) g.hud.hint(`${q.name}: ${{ engine: 'заглох, ход потерян', ring: 'заклинило', gun: 'стрелять нельзя', optics: 'разбит', tail: u.id === 'ka52' ? 'отломан' : 'отказал, крутит', rotor: 'разрушен', ammo: 'горит!' }[k] || (k.startsWith('track') ? 'порвана' : 'отказ')}`, 3); g.audio.clang([u.pos.x, u.pos.y + 1, u.pos.z], 1);
    if (k.startsWith('track')) this.unroll(k === 'trackR' ? 0 : 1); else if (k === 'gun') this.bend(); else if (k === 'engine' || k.startsWith('eng')) { const w = u.at([q.p.x, q.p.y + 0.3, q.p.z], new V()); g.fx.fireball(w.x, w.y, w.z, 0.35); g.fire.spot(w.x, w.y, w.z, 0.5, 14, 0.9, true); this.smoke = rr(25, 50); } else if (k === 'optics') { const M = u.m.mesh.eye || u.m.mesh.turret; void M; g.rubble.emit('glass', u.pos.x, u.pos.y + 2.4, u.pos.z, 0, 2, 0, 0.1, 0.01, 0.1, [0.5, 0.55, 0.55], L.CORE, null, 8); }
    else if (k === 'ammo') { if (u.id === 'm1') { this.jets = 3.4; g.audio.launch([u.pos.x, u.pos.y + 2, u.pos.z], 1); this.tear('turret', new V(-2.2, 1.1, 0), 1.2, new V(0, 9, 0), { n: 3, out: new V(0, 1, 0) }); } else u.war.hurt(u, 9); } else if (k === 'rotor') { for (const r of u.I.rotors) this.trim(r.part, rr(1.2, 2.6)); } else if (k === 'tail') this.snapTail();
    if (u.I.heli && !this.ok('engL') && !this.ok('engR')) this.dry = true;
  }

  // ---------------------------------------------------------------- что видно
  /** Гусеница порвана: верхняя ветвь сползла, звенья лежат рядом. */
  unroll(s) {
    const { u, g, m } = this; m.slack ??= [0, 0]; m.slack[s] = 1; u.set = false; const t = u.I.track, z = s ? -t.z : t.z, R = u.R; for (let i = 0; i < 4; i++) { const n = 7, im = new THREE.InstancedMesh(m.K.parts.link.geo[0], m.mat, n), M = new THREE.Matrix4(); for (let k = 0; k < n; k++) { const a = (k - 3) * (i % 2 ? 0.05 : -0.09); M.makeRotationZ(a).setPosition((k - 3) * t.pitch, Math.abs(k - 3) * 0.012 * (i - 1), 0); M.multiply(new THREE.Matrix4().set(1, 0, 0, 0, 0, -1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1)); im.setMatrixAt(k, M); } im.castShadow = im.receiveShadow = true; const o = new THREE.Group(); o.add(im); u.at([2.9 - i * 1.5, i % 2 ? 0.9 : 0.5, z + Math.sign(z) * 0.55], o.position); o.quaternion.copy(u.q); g.scene.add(o);
      const rb = g.world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(o.position.x, o.position.y, o.position.z).setRotation(o.quaternion).setLinvel(u.vel.x * 0.4 + u.right.x * Math.sign(z) * 1.5, 1, u.vel.z * 0.4 + u.right.z * Math.sign(z) * 1.5).setAngvel({ x: rr(-3, 3), y: rr(-2, 2), z: rr(-3, 3) })); g.world.createCollider(R.ColliderDesc.cuboid(n * t.pitch / 2, 0.05, t.w / 2).setMass(150).setFriction(0.9).setCollisionGroups(SCRAP), rb); u.war.bit({ o, rb, u }); }
  }
  relink() { const { m, u } = this; if (m.slack) m.slack = [0, 0]; u.set = false; }
  // ---------------------------------------------------------------- крушение
  /** Удар корпусом: p — точка на обшивке, d — куда она бьёт (в системе машины), dv — скорость удара, floor — о землю. */
  smash(p, d, dv, floor) {
    const { u, g } = this, e = clamp(dv / 15, 0.1, 2), back = d.clone().negate(), w = u.m.body.localToWorld(p.clone()), P = [w.x, w.y, w.z]; if (!this.m.bones) this.ribs();
    if (floor) { this.squash(clamp(dv * 0.035, 0.04, 0.55)); } else this.dent('hull', p, back, clamp(0.9 + dv * 0.085, 1, 2.5), clamp(dv * 0.06, 0.06, 1.1), 1.7); if (dv > 5) this.fold(p, d, clamp(dv * 0.011, 0.02, 0.26));
    const v = u.vel.clone().multiplyScalar(0.25).addScaledVector(back.clone().applyQuaternion(u.q), dv * 0.25); this.rip(p, Math.round(1 + e * 4.5), 0.75 + e * 0.9, v); if (dv > 4) this.tear('hull', p, 0.5 + e * 0.9, v, { n: Math.round(1 + e * 4), big: 2.6 }); this.litter(P, v, Math.round(24 * e + 8));
    if (dv > 8 && this.m.mesh.gear?.visible && (floor || p.y < 1)) { this.m.mesh.gear.visible = false; const G = this.m.mesh.gear.P.geo[0], all = []; const own = this.own('gear')[0]; for (let i = 0; i < own.index.array.length; i += 3) all.push(i); void G; this.scrap('gear', cut(own, all), v, new V(0, -0.2, 0), { mass: 160, spin: 3 }); }
    if (e > 0.5) { g.rubble.rods(P, Math.round(7 * e), [v.x, 2, v.z], 0.8); g.rubble.wool(P, Math.round(6 * e), [v.x, 2, v.z], { spread: 0.7, fan: 3, size: 0.14 }); }
  }
  /** Мелочь от машины: клочья листа, крепёж, куски пластика. Остаётся лежать. */
  litter(P, v, n) {
    const Q = this.g.rubble, c = this.u.id === 'ka52' ? [0.30, 0.35, 0.40] : [0.22, 0.24, 0.17]; for (let i = Math.round(n * clamp(this.g.fx.mult, 0.5, 1.3)); i > 0; i--) { const s = 0.05 + R1() ** 2.4 * 0.42, k = rr(0.6, 1.2), bare = R1(), t = bare < 0.25 ? [0.55 * k, 0.56 * k, 0.57 * k] : bare < 0.4 ? [0.05, 0.05, 0.05] : c.map((q) => q * k); Q.emit('piece', P[0] + rr(-0.7, 0.7), P[1] + rr(-0.4, 0.8), P[2] + rr(-0.7, 0.7), v.x * rr(0.2, 1.4) + rr(-4, 4), v.y * 0.5 + rr(0, 5), v.z * rr(0.2, 1.4) + rr(-4, 4), s, rr(0.008, 0.03), s * rr(0.3, 1.1), t, L.METAL, null, 16); }
  }
  /** Рвёт обшивку клочьями неправильной формы: n кусков в пределах reach от точки. */
  rip(p, n, reach, v) {
    const own = this.own('hull'), G = own[0], q = G.index.array, a = G.attributes.position.array, C = []; if ((this.torn_ = this.torn_ || 0) > 46) return; const pool = []; let r2 = (reach + 0.5) ** 2; for (let i = 0; i < q.length; i += 3) { if (q[i] === q[i + 1]) continue; const k = q[i] * 3, x = a[k] - p.x, y = a[k + 1] - p.y, z = a[k + 2] - p.z; if (x * x + y * y + z * z < r2) pool.push(i); } if (!pool.length) return;
    for (let i = 0; i < n; i++) { const k = q[pool[Math.floor(R1() * pool.length)]] * 3; C.push({ x: a[k], y: a[k + 1], z: a[k + 2], r: rr(0.22, 0.62), f: rr(3, 7), h: rr(0, 6), t: [] }); }
    const own_ = (ix, t, i, out) => { const A = ix[i] * 3, B = ix[i + 1] * 3, D = ix[i + 2] * 3, x = (t[A] + t[B] + t[D]) / 3, y = (t[A + 1] + t[B + 1] + t[D + 1]) / 3, z = (t[A + 2] + t[B + 2] + t[D + 2]) / 3; for (const c of C) { const X = x - c.x, Y = y - c.y, Z = z - c.z, l = Math.hypot(X, Y, Z); if (l < c.r * (1 + 0.35 * Math.sin(Math.atan2(Y, X + Z) * c.f + c.h))) { out(c, i); return; } } };
    for (const i of pool) own_(q, a, i, (c, i) => c.t.push(i)); for (let l = 1; l < own.length; l++) { const ix = own[l].index.array, t = own[l].attributes.position.array, T = []; for (let i = 0; i < ix.length; i += 3) if (ix[i] !== ix[i + 1]) own_(ix, t, i, (c, i) => T.push(i)); if (T.length) drop(own[l], T); }
    this.m.open(); this.g.shadowDirty = true; for (const c of C) { if (c.t.length < 2) continue; this.torn_++; const geo = cut(G, c.t), t = geo.attributes.position.array, k = rr(0.5, 1.6) * (R1() < 0.5 ? -1 : 1), ax = R1() * 6.283, ca = Math.cos(ax), sa = Math.sin(ax); for (let i = 0; i < t.length; i += 3) { const X = t[i] - c.x, Z = t[i + 2] - c.z, s = X * ca + Z * sa; t[i + 1] += s * s * k; t[i] += Math.sin(Z * 9) * 0.03; } geo.computeBoundingBox(); geo.computeBoundingSphere(); /* лист закручивает */ this.scrap('hull', geo, v.clone().multiplyScalar(rr(0.5, 1.3)), new V(c.x - p.x * 0.5, c.y - 1.4, c.z), { mass: rr(4, 14), spin: 9 }); }
  }
  /** Корпус ломает поперёк: всё, что по эту сторону от перегиба, уходит на угол k. */
  fold(p, d, k) {
    const nose = p.x > 0.4, x0 = nose ? 1.2 : this.tailOff ? -1.5 : -3.6, sgn = nose ? 1 : -1, lim = 0.5; this.bends ??= [[0, 0], [0, 0]]; const B = this.bends[nose ? 0 : 1], up = clamp(B[0] - d.y * k - (nose ? 0.35 * k : 0) + rr(-0.3, 0.3) * k, -lim, lim), side = clamp(B[1] - d.z * k + rr(-0.5, 0.5) * k, -lim, lim), du = up - B[0], ds = side - B[1]; B[0] = up; B[1] = side; const f = (o) => { const q = (o[0] - x0) * sgn; if (q <= 0) return; const s = Math.min(1, q / 1.1), y = q * du * s, z = q * ds * s; o[1] += y; o[2] += z; o[0] -= sgn * q * (du * du + ds * ds) * 0.5 * s; }, o = [0, 0, 0];
    const run = (t) => { for (let i = 0; i < t.length; i += 3) { if ((t[i] - x0) * sgn <= 0) continue; o[0] = t[i]; o[1] = t[i + 1]; o[2] = t[i + 2]; f(o); t[i] = o[0]; t[i + 1] = o[1]; t[i + 2] = o[2]; } }; for (const g of this.own('hull')) { g.rest ??= g.base.attributes.position.array.slice(); run(g.rest); run(g.attributes.position.array); g.attributes.position.needsUpdate = true; }
    const bones = this.m.bones; if (bones) { run(bones.geometry.attributes.position.array); bones.geometry.attributes.position.needsUpdate = true; } for (const n of ['gun', 'eye', 'tail', 'gear']) { const M = this.m.mesh[n]; if (!M) continue; o[0] = M.position.x; o[1] = M.position.y; o[2] = M.position.z; f(o); M.position.set(...o); } this.g.shadowDirty = true;
  }
  /** Сел брюхом: низ сплющен, борта раздались. */
  squash(k) {
    this.flat = Math.min(0.75, (this.flat || 0) + k); const y0 = 1.55; for (const g of this.own('hull')) { g.rest ??= g.base.attributes.position.array.slice(); for (const t of [g.rest, g.attributes.position.array]) for (let i = 0; i < t.length; i += 3) { const q = y0 - t[i + 1]; if (q <= 0) { t[i + 1] -= k * 0.12 * Math.sin(t[i] * 2.1 + 1) ** 2; continue; } const w = 0.75 + 0.25 * Math.sin(t[i] * 7.3 + t[i + 2] * 5.1); t[i + 1] += q * k * w; t[i + 2] *= 1 + Math.min(0.12, q * k * 0.16); } g.attributes.position.needsUpdate = true; } this.g.shadowDirty = true;
  }
  /** Скелет под обшивкой: шпангоуты, стрингеры, жгуты проводов. Виден, когда листы сорвало. */
  ribs() {
    const P = [], I = [], ka = this.u.id === 'ka52', X1 = 3.2, X0 = -2.9, c = [ka ? 1.95 : 1.75, ka ? 0.78 : 0.68, ka ? 0.72 : 0.66], rod = (a, b, r) => { const d = new V().subVectors(b, a), l = d.length() || 1; d.divideScalar(l); const u = new V(0, 1, 0); if (Math.abs(d.y) > 0.9) u.set(1, 0, 0); const s = new V().crossVectors(d, u).normalize(), t = new V().crossVectors(d, s), n = P.length / 3; for (const q of [a, b]) for (let i = 0; i < 4; i++) { const k = i * Math.PI / 2, x = Math.cos(k) * r, y = Math.sin(k) * r; P.push(q.x + s.x * x + t.x * y, q.y + s.y * x + t.y * y, q.z + s.z * x + t.z * y); } for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; I.push(n + i, n + j, n + 4 + i, n + j, n + 4 + j, n + 4 + i); } };
    const at = (x, k) => { const t = x < X0 ? clamp((x - X0) / -4.2, 0, 1) : x > 2 ? clamp((x - 2) / 1.6, 0, 1) * 0.5 : 0, a = (k / 10) * 6.283; return new V(x, c[0] + (x < X0 ? 0.35 * t : -0.2 * t) + Math.sin(a) * c[1] * (1 - 0.62 * t), Math.cos(a) * c[2] * (1 - 0.68 * t)); };
    const xs = []; for (let x = X1; x > -6.9; x -= 0.52) xs.push(x); for (const x of xs) for (let k = 0; k < 10; k++) rod(at(x, k), at(x, k + 1), 0.022); for (let k = 0; k < 10; k += 1) for (let i = 1; i < xs.length; i++) rod(at(xs[i - 1], k), at(xs[i], k), 0.014); for (let j = 0; j < 9; j++) { let q = at(rr(-2.5, 2.6), rr(0, 10)).multiply(new V(1, 1, 0.8)); for (let i = 0; i < 4; i++) { const w = q.clone().add(new V(rr(-0.5, 0.5), rr(-0.45, 0.1), rr(-0.3, 0.3))); rod(q, w, 0.008); q = w; } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals(); const m = this.m.bones = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x6d7064, roughness: 0.6, metalness: 0.55 })); m.castShadow = true; this.m.body.add(m); (this.m.caps ??= []).push(g); this.m.boneMat = m.material;
  }

  /** Ствол погнут. */
  bend() { if (!this.m.mesh.gun || this.u.I.heli) return; const a = rr(0.10, 0.2) * (R1() < 0.5 ? -1 : 1), b = -rr(0.05, 0.16), x0 = rr(2, 2.8); for (const g of this.own('gun')) { const p = g.attributes.position.array; for (let i = 0; i < p.length; i += 3) { const x = p[i] - x0; if (x <= 0) continue; const k = Math.min(1, x / 0.5); p[i + 1] += x * b * k; p[i + 2] += x * a * k; } g.attributes.position.needsUpdate = true; } this.bent = true; }
  /** Лопасть обломилась: остаётся огрызок длиной len. ang — какая именно (в системе винта). */
  trim(part, len, ang = null, v = null) {
    const { u, m } = this, own = this.own(part), g0 = own[0], p = g0.attributes.position.array, ix = g0.index.array, n = u.id === 'ka52' ? 3 : 4, step = Math.PI * 2 / n; let base = this.blades[part]; if (base === undefined) { let far = 0; for (let i = 0; i < p.length; i += 3) { const r = Math.hypot(p[i], p[i + 2]); if (r > far) { far = r; base = Math.atan2(p[i + 2], p[i]); } } this.blades[part] = base; }
    const pick = ang === null ? null : Math.round((ang - base) / step) * step + base, test = (q, i, t) => { const a = ix2(q, i, 0), b = ix2(q, i, 1), c = ix2(q, i, 2), x = (t[a] + t[b] + t[c]) / 3, z = (t[a + 2] + t[b + 2] + t[c + 2]) / 3; if (Math.hypot(x, z) < len + Math.sin(z * 40 + x * 23) * 0.05) return false; if (pick === null) return true; const d = Math.atan2(z, x) - pick; return Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) < step / 2; }, ix2 = (q, i, k) => q[i + k] * 3;
    own.forEach((g, l) => { const q = g.index.array, t = g.attributes.position.array, T = [], by = new Map(); for (let i = 0; i < q.length; i += 3) if (q[i] !== q[i + 1] && test(q, i, t)) T.push(i); if (!T.length) return; if (l) { drop(g, T); return; }
      for (const i of T) { const a = q[i] * 3, k = Math.round((Math.atan2(t[a + 2], t[a]) - base) / step); const key = ((k % n) + n) % n; if (!by.has(key)) by.set(key, []); by.get(key).push(i); } for (const [k, list] of by) { const a = k * step + base, d = new V(Math.cos(a), 0, Math.sin(a)), geo = cut(g, list), s = u.rev * 32 * 4.5, w = (v || new V(-Math.sin(a), 0.12, Math.cos(a)).multiplyScalar(s * (part === 'rotor2' ? 1 : -1)).applyQuaternion(u.q)); this.scrap(part, geo, w.clone().multiplyScalar(rr(0.4, 1)), d, { mass: 45, spin: 14 }); } });
    this.cutoff = (this.cutoff || 0) + 1; this.g.shadowDirty = true;
  }
  /** Отломить всё, что подходит под условие: хвост или крыло. */
  sever(test, opt) {
    const own = this.own('hull'); let bit = null; own.forEach((g, l) => { const q = g.index.array, p = g.attributes.position.array, T = []; for (let i = 0; i < q.length; i += 3) { if (q[i] === q[i + 1]) continue; const a = q[i] * 3, b = q[i + 1] * 3, c = q[i + 2] * 3; if (test((p[a] + p[b] + p[c]) / 3, (p[a + 1] + p[b + 1] + p[c + 1]) / 3, (p[a + 2] + p[b + 2] + p[c + 2]) / 3)) T.push(i); } if (!T.length) return; if (l) drop(g, T); else bit = this.scrap('hull', cut(g, T), opt.v || new V(), opt.out, opt); }); this.m.open(); this.g.shadowDirty = true; return bit;
  }
  snapTail() {
    const { u } = this, X = SPLIT[u.id]?.tail; if (!X || this.tailOff) return; this.tailOff = true; if (this.mods.tail) this.mods.tail.hp = 0; const T = u.m.mesh.tail, extra = T ? [T] : [], [b1, b2] = [u.I.box[1], u.I.box[2]]; const bit = this.sever((x, y, z) => x < X + Math.sin(y * 9 + z * 7) * 0.22, { mass: 420, extra, spin: 1.5, out: new V(-1, 0.2, 0) }); if (T) delete u.m.mesh.tail; void b1; void b2; void bit;
    for (const i of [2, 1]) { const c = u.cols[i]; if (!c) continue; u.war.byHandle.delete(c.handle); this.g.world.removeCollider(c, true); u.cols.splice(i, 1); } this.g.audio.clang([u.pos.x, u.pos.y + 2, u.pos.z], 1); const w = u.at([X, 2.2, 0], new V()); this.g.fx.sparks(w.x, w.y, w.z, 50, { speed: 9, temp: 1.1, life: 0.8 }); this.m.cap([X + 0.12, u.id === 'ka52' ? 2.25 : 2.2, 0], u.id === 'ka52' ? [0.42, 0.5] : [0.3, 0.42]);
  }
  snapWing(s) { const W = SPLIT[this.u.id]?.wing; this.wings ??= [0, 0]; const i = s > 0 ? 0 : 1; if (!W || this.wings[i]) return; this.wings[i] = 1; this.sever((x, y, z) => x > W[0] && x < W[1] && y < 2.5 && z * s > W[2] + Math.sin(x * 11) * 0.08, { mass: 220, spin: 3, out: new V(0, 0.2, s) }); const im = this.m.inst.missile; if (im) { const Z = new THREE.Matrix4().makeScale(0, 0, 0); im.seats.forEach((q, k) => { if (q[2] * s > 0) im.setMatrixAt(k, Z); }); im.instanceMatrix.needsUpdate = true; } }

  /** Ремонт: постоял десяток секунд без попаданий — экипаж починил, что можно. */
  update(dt) {
    const { u, g } = this, { fx } = g; if (this.jets > 0) { this.jets -= dt; const p = u.m.mesh.turret.localToWorld(this.a.set(-2.3, 1.05, rr(-0.8, 0.8))); for (let i = 0; i < 3; i++) fx.add(p.x, p.y, p.z, rr(-1.4, 1.4), rr(14, 24), rr(-1.4, 1.4), { life: rr(0.3, 0.6), s0: 0.35, s1: rr(1.2, 2.2), c: [0.1, 0.07, 0.05], a: 0.9, t: rr(1.1, 1.5), cool: 2.4, drag: 1.5, lift: 3 }); g.flash.position.copy(p); g.flash.intensity = Math.max(g.flash.intensity, 500); }
    if (this.smoke > 0) { this.smoke -= dt; for (const k of ['engine', 'engL', 'engR']) { const q = this.mods[k]; if (!q || q.hp > 0 || R1() > dt * 9 * fx.mult) continue; const p = u.at([q.p.x, q.p.y + 0.4, q.p.z], this.a); fx.add(p.x, p.y, p.z, rr(-0.5, 0.5), rr(1, 2.5), rr(-0.5, 0.5), { life: rr(2, 4.5), s0: 0.35, s1: rr(1.4, 2.8), c: [0.07, 0.065, 0.06], a: 0.5, t: R1() < 0.15 ? 0.9 : 0.3, cool: 4, drag: 0.8, lift: 1.2, swirl: 0.8 }); } }
    if (u.dead || u.I.heli && u.rev > 0.1) return; if (u.vel.length() > 0.6) { this.still = Math.min(this.still, 2); return; } this.still += dt; if (this.still < 12) return; const bad = Object.entries(this.mods).filter(([k, q]) => q.hp < 0.7 && !(k === 'tail' && this.tailOff) && k !== 'rotor'); if (!bad.length) return; this.still = 7; const [k, q] = bad.find(([, q]) => q.hp <= 0) || bad[0]; q.hp = k === 'ammo' ? 1 : 0.75; q.told = false; if (k.startsWith('track')) { const s = k === 'trackR' ? 0 : 1; if (this.m.slack) this.m.slack[s] = 0; u.set = false; } if (k === 'gun' && this.bent) { this.bent = false; for (const c of this.own('gun')) { c.attributes.position.array.set(c.base.attributes.position.array); c.attributes.position.needsUpdate = true; } } this.dry = false; if (u === u.war.me) { g.hud.hint(`${q.name}: починили`, 2); g.audio.stick([u.pos.x, u.pos.y + 1, u.pos.z]); }
  }
  /** Как новая. */
  heal() { for (const q of Object.values(this.mods)) { q.hp = 1; q.told = false; } this.smoke = this.jets = 0; this.dry = false; if (this.m.slack) this.m.slack = [0, 0]; this.u.set = false; }
  get torn() { return !!(this.tailOff || this.wings || this.cutoff || Object.keys(this.m.own || {}).length); }
  /** Готовить разбор заранее, чтобы первое попадание не дёрнуло картинку. */
  async prepare() { for (const n of ['hull', 'turret']) for (const g of this.m.mesh[n]?.P.geo || []) { islands(g); await new Promise((r) => setTimeout(r)); } }
}
void lerp;
