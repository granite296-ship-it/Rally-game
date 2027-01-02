// Объёмное затенение: сколько света неба доходит в каждую точку здания (сетка 0.5 м).
// Свет диффундирует через окна и пробоины, стены его блокируют. Пересчитывается после разрушений.
// Второй, более мелкий объём хранит копоть от взрывов.

import * as THREE from 'three';
import { pointInPoly } from '../destruction/poly.js';
import { clamp, hash, noise2, quatRotate } from '../core/math.js';
import { SUN_DIR } from './mood.js';

const H = 0.5, SH = 0.25, BOUNCE = 0.91;
const TONE = Uint8Array.from({ length: 1024 }, (_, i) => Math.min(255, (0.04 + 0.96 * Math.pow(i / 1023, 0.62)) * 255));
const NOISE = Float32Array.from({ length: 4096 }, (_, i) => 0.55 + 0.75 * hash(i & 15, (i >> 4) & 15, i >> 8));

function vol(data, x, y, z, format = THREE.RedFormat) {
  const t = new THREE.Data3DTexture(data, x, y, z);
  t.format = format; t.type = THREE.UnsignedByteType;
  t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1;
  t.wrapS = t.wrapT = t.wrapR = THREE.ClampToEdgeWrapping;
  t.needsUpdate = true;
  return t;
}

export class LightVolume {
  constructor(b) {
    this.b = b;
    const s = b.size;
    this.min = [-2, -0.5, -s.depth - 2];
    this.n = [Math.ceil((s.len + 4) / H), Math.ceil((s.height + 2) / H), Math.ceil((s.depth * 2 + 4) / H)];
    const N = this.n[0] * this.n[1] * this.n[2];
    this.val = new Float32Array(N).fill(1);
    this.block = [new Uint8Array(N), new Uint8Array(N), new Uint8Array(N)]; // грань между i и i+1 по оси
    this.out = new Uint8Array(N);
    this.sunny = new Float32Array(N); this.inj = new Float32Array(N); this.beam = new Float32Array(N); this.pair = new Uint8Array(N * 2); // солнце, отражённое внутрь комнат: сколько его здесь, сколько падает на стены рядом, прямой луч
    this.tex = vol(this.pair, ...this.n, THREE.RGFormat);
    this.faces = new Map();
    this.dirty = new Set();
    this.sweeps = 0; this.wait = 0;
    this.sn = [Math.ceil((s.len + 4) / SH), Math.ceil((s.height + 2) / SH), Math.ceil((s.depth * 2 + 4) / SH)];
    this.soot = new Uint8Array(this.sn[0] * this.sn[1] * this.sn[2] * 2); // R — копоть, G — сколы отделки
    this.sootTex = vol(this.soot, ...this.sn, THREE.RGFormat); this.sootWait = 0;
    this.sootSrc = vol(this.soot, ...this.sn, THREE.RGFormat); this.sootSrc.version = 0; this.box = new THREE.Box3(); this.at0 = new THREE.Vector3();
  }

  /** Первый расчёт света, порциями. */
  *fill() {
    const { b } = this, s = b.size; let n = 0;
    for (const el of b.elements) { this.mark(el); if (++n % 40 === 0) yield; }
    // начальное приближение: внутри темно
    this.each((i, x, y, z) => { if (x > 0 && x < s.len && z > -s.depth && z < s.depth && y < s.height - 0.5) this.val[i] = 0.1; });
    yield; this.pour(); this.lit = `${b.yaw.toFixed(2)} ${SUN_DIR.x.toFixed(3)} ${SUN_DIR.y.toFixed(3)}`; yield; for (let k = 0; k < 40; k++) { this.sweep(k & 1); yield; }
    this.write();
  }

  each(fn) {
    const [nx, ny, nz] = this.n, m = this.min;
    for (let z = 0, i = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++, i++) fn(i, m[0] + (x + 0.5) * H, m[1] + (y + 0.5) * H, m[2] + (z + 0.5) * H);
  }

  /** Отметить грани сетки, которые перекрывает элемент. */
  mark(el) {
    const old = this.faces.get(el), axis = el.n.findIndex((v) => Math.abs(v) > 0.9);
    if (axis < 0 || el.kind === 'flight' || el.kind === 'canopy' || el.kind === 'balcony') return;
    const B = this.block[axis];
    if (old) for (const i of old) B[i]--;
    const list = [], n = this.n, st = [1, n[0], n[0] * n[1]];
    const k = Math.floor((el.o[axis] - this.min[axis]) / H - 0.5);
    const a = (axis + 1) % 3, c = (axis + 2) % 3;
    if (k >= 0 && k < n[axis] - 1) {
      const a0 = Math.max(0, Math.floor((el.lo[a] - this.min[a]) / H)), a1 = Math.min(n[a] - 1, Math.floor((el.hi[a] - this.min[a]) / H));
      const c0 = Math.max(0, Math.floor((el.lo[c] - this.min[c]) / H)), c1 = Math.min(n[c] - 1, Math.floor((el.hi[c] - this.min[c]) / H));
      const cells = [...el.cells].filter((q) => !q.cluster), p = [0, 0, 0];
      p[axis] = el.o[axis];
      for (let i = a0; i <= a1; i++) for (let j = c0; j <= c1; j++) {
        p[a] = this.min[a] + (i + 0.5) * H; p[c] = this.min[c] + (j + 0.5) * H;
        const l = el.toLocal(p);
        if (cells.some((q) => pointInPoly(q.poly, l[0], l[1], 1e-3))) { const id = k * st[axis] + i * st[a] + j * st[c]; B[id]++; list.push(id); }
      }
    }
    this.faces.set(el, list);
  }

  /**
   * Прямое солнце внутри дома: идём по клеткам от солнца вглубь, свет проходит в окна и проломы и садится на пол и стены.
   * Оттуда он расходится по комнате в sweep вместе со светом неба.
   */
  pour() {
    const { b, n: [nx, ny, nz], beam: L, inj: J, block: [bx, by, bz] } = this, S = b.size, q = { x: 0, y: -Math.sin(b.yaw / 2), z: 0, w: Math.cos(b.yaw / 2) }, d = quatRotate(q, SUN_DIR.x, SUN_DIR.y, SUN_DIR.z, [0, 0, 0]), ax = Math.abs(d[0]), ay = Math.abs(d[1]), az = Math.abs(d[2]), sum = ax + ay + az, wx = ax / sum, wy = ay / sum, wz = az / sum, sy = nx, sz = nx * ny;
    const fx = d[0] > 0, fz = d[2] > 0, i0 = Math.ceil(-this.min[0] / H), i1 = Math.floor((S.len - this.min[0]) / H), k0 = Math.ceil((-S.depth - this.min[2]) / H), k1 = Math.floor((S.depth - this.min[2]) / H), j1 = Math.floor((S.height - 0.4 - this.min[1]) / H); J.fill(0);
    for (let c = 0; c < nz; c++) { const z = fz ? nz - 1 - c : c; for (let y = ny - 1; y >= 0; y--) for (let a = 0; a < nx; a++) {
      const x = fx ? nx - 1 - a : a, i = z * sz + y * sy + x; if (!c || !a || y === ny - 1) { L[i] = 1; continue; }
      const px = fx ? i + 1 : i - 1, pz = fz ? i + sz : i - sz, vx = bx[fx ? i : px] ? 0 : L[px], vy = by[i] ? 0 : L[i + sy], vz = bz[fz ? i : pz] ? 0 : L[pz], v = L[i] = vx * wx + vy * wy + vz * wz;
      if (v > 0.02 && x >= i0 && x < i1 && z >= k0 && z < k1 && y > 0 && y < j1) J[i] = v * ((bx[fx ? i - 1 : i] ? ax : 0) + (by[i - sy] ? ay : 0) + (bz[fz ? i - sz : i] ? az : 0)) * 0.5; // упёрлось в пол или стену
    } }
  }
  /** Солнце сдвинулось: пересветить комнаты, понемногу за кадр. */
  relight() { const k = `${this.b.yaw.toFixed(2)} ${SUN_DIR.x.toFixed(3)} ${SUN_DIR.y.toFixed(3)}`; if (k === this.lit) return; this.lit = k; this.fresh = true; this.sweeps = Math.max(this.sweeps, 45); }

  /** part из of — обойти только часть слоёв: один проход растягивается на несколько кадров. */
  sweep(rev, part = 0, of = 1) {
    const [nx, ny, nz] = this.n, v = this.val, g = this.sunny, J = this.inj, [bx, by, bz] = this.block, sy = nx, sz = nx * ny;
    const m = nz - 2; for (let q = 1 + Math.floor((m * part) / of), e = 1 + Math.floor((m * (part + 1)) / of); q < e; q++) {
      const z = rev ? nz - 1 - q : q;
      for (let y = 1; y < ny - 1; y++) {
        let i = z * sz + y * sy + 1;
        for (let x = 1; x < nx - 1; x++, i++) {
          let s = 0, w = 6, t = J[i];
          if (bx[i]) w -= BOUNCE; else { s += v[i + 1]; t += g[i + 1]; }
          if (bx[i - 1]) w -= BOUNCE; else { s += v[i - 1]; t += g[i - 1]; }
          if (by[i]) w -= BOUNCE; else { s += v[i + sy]; t += g[i + sy]; }
          if (by[i - sy]) w -= BOUNCE; else { s += v[i - sy]; t += g[i - sy]; }
          if (bz[i]) w -= BOUNCE; else { s += v[i + sz]; t += g[i + sz]; }
          if (bz[i - sz]) w -= BOUNCE; else { s += v[i - sz]; t += g[i - sz]; }
          v[i] = s / w; g[i] = t / w;
        }
      }
    }
  }

  write() {
    const v = this.val, o = this.out, g = this.sunny, P = this.pair;
    for (let i = 0; i < v.length; i++) { P[i * 2] = o[i] = TONE[Math.min(1023, (v[i] * 1023.5) | 0)]; P[i * 2 + 1] = Math.min(255, Math.sqrt(g[i]) * 360); } // корень: полутёмным комнатам нужна точность
    this.tex.needsUpdate = true;
  }

  changed(el) { this.dirty.add(el); }

  update(dt) {
    this.sootWait -= dt;
    if (this.sootDirty && this.sootWait <= 0) { // копоть занимает пару мегабайт: в видеопамять отправляем только изменившийся кусок
      this.sootDirty = false; this.sootWait = 0.12; const B = this.box, R = LightVolume.renderer, v = B.getSize(this.at0);
      if (!R || !R.properties.get(this.sootTex).__webglTexture || v.x * v.y * v.z > this.soot.length * 0.3) this.sootTex.needsUpdate = true; else R.copyTextureToTexture(this.sootSrc, this.sootTex, B, this.at0.copy(B.min));
      B.makeEmpty();
    }
    this.wait -= dt;
    if (this.dirty.size && this.wait <= 0) {
      const t0 = performance.now(); for (const el of this.dirty) { this.mark(el); this.dirty.delete(el); if (performance.now() - t0 > 1.5) break; }
      this.sweeps = Math.max(this.sweeps, 30); this.wait = this.dirty.size ? 0 : 0.25; this.redo = !this.dirty.size;
    }
    if (this.sweeps > 0) {
      if (this.fresh || this.redo) { this.fresh = this.redo = false; this.pour(); }
      const q = --this.sweeps; this.sweep(Math.floor(q / 3) & 1, 2 - (q % 3), 3); // по трети прохода за кадр: свет доходит в комнату за полсекунды, зато без рывка
      if (q % 9 === 0) this.write();
    }
  }

  /** То же, что sample, но в мировых координатах и без мусора в куче (зовётся тысячи раз за кадр). */
  at(x, y, z) {
    const b = this.b, c = this.cs ??= Math.cos(b.yaw), s = this.sn2 ??= Math.sin(b.yaw), dx = x - b.pos[0], dz = z - b.pos[2];
    const i = Math.floor((dx * c - dz * s - this.min[0]) / H), j = Math.floor((y - b.pos[1] - this.min[1]) / H), k = Math.floor((dx * s + dz * c - this.min[2]) / H), n = this.n;
    return i < 0 || j < 0 || k < 0 || i >= n[0] || j >= n[1] || k >= n[2] ? 1 : this.out[(k * n[1] + j) * n[0] + i] / 255;
  }

  /** Копоть в точке мира, 0..1. */
  sootAt(x, y, z) {
    const b = this.b, c = this.cs ??= Math.cos(b.yaw), s = this.sn2 ??= Math.sin(b.yaw), dx = x - b.pos[0], dz = z - b.pos[2];
    const i = Math.floor((dx * c - dz * s - this.min[0]) / SH), j = Math.floor((y - b.pos[1] - this.min[1]) / SH), k = Math.floor((dx * s + dz * c - this.min[2]) / SH), n = this.sn;
    return i < 0 || j < 0 || k < 0 || i >= n[0] || j >= n[1] || k >= n[2] ? 0 : this.soot[((k * n[1] + j) * n[0] + i) * 2] / 255;
  }

  /** Освещённость небом в точке (координаты здания). */
  sample(p) {
    const q = p.map((c, k) => Math.floor((c - this.min[k]) / H));
    if (q.some((c, k) => c < 0 || c >= this.n[k])) return 1;
    return this.out[(q[2] * this.n[1] + q[1]) * this.n[0] + q[0]] / 255;
  }

  /** Закоптить (ch 0) или отбить отделку (ch 1) вокруг точки p (координаты здания), r — радиус, k — сила. */
  burn(p, r, k = 1, ch = 0, part = 0, of = 1, hide = false) { // part из of — только часть слоёв: большой взрыв коптит в несколько приёмов; hide — горит внутри: фасад лишь чуть темнеет, сильнее над окном
    const [nx, ny, nz] = this.sn, R = Math.ceil(r / SH) + 1, c = p.map((v, q) => (v - this.min[q]) / SH - 0.5), S = this.soot, A = k * 210; if (k > 0.05) this.b.scarred = true; // копоть и сколы остаются на доме: «Заново» его перестроит
    const x0 = Math.max(0, Math.floor(c[0] - R)), x1 = Math.min(nx - 1, c[0] + R), y0 = Math.max(0, Math.floor(c[1] - R)), y1 = Math.min(ny - 1, c[1] + R), zl = c[2] - R, zh = (R * 2 + 1) / of, z0 = Math.max(0, Math.floor(zl + zh * part)), z1 = Math.min(nz - 1, part === of - 1 ? c[2] + R : Math.floor(zl + zh * (part + 1)) - 1);
    const iq = (SH * SH) / (r * r), { len, depth, TE = 0.3 } = this.b.size, M = this.min, zo = (z) => Math.abs(M[2] + (z + 0.5) * SH) > depth + TE, xa = (-TE - M[0]) / SH - 0.5, xb = (len + TE - M[0]) / SH - 0.5; // откосы окон ещё чернеют, фасад уже нет
    for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) {
      const e = ((y - c[1]) ** 2 + (z - c[2]) ** 2) * iq; if (e >= 1) continue; // строка целиком вне шара
      const w = Math.sqrt((1 - e) / iq), a = Math.max(x0, Math.ceil(c[0] - w)), b = Math.min(x1, c[0] + w), o = (z * ny + y) * nx, h = (y * 71 + z * 263) | 0;
      if (hide) { // снаружи копоть не набирается выше лёгкой дымки
        const top = 22 + 56 * clamp((y - c[1]) * SH / 0.9, 0, 1), far = zo(z), yard = this.b.outer;
        for (let x = a; x <= b; x++) { const dx = x - c[0], i = (o + x) * 2 + ch, add = (1 - e - dx * dx * iq) * NOISE[(h + x * 31) & 4095] * A; if (far || x < xa || x > xb || (yard && this.open(x, y, z))) { if (S[i] < top) S[i] = Math.min(top, S[i] + add * 0.5); } else S[i] = Math.min(255, S[i] + add); }
        continue;
      }
      for (let x = a; x <= b; x++) { const dx = x - c[0], i = (o + x) * 2 + ch; S[i] = Math.min(255, S[i] + (1 - e - dx * dx * iq) * NOISE[(h + x * 31) & 4095] * A); }
    }
    if (x1 < x0 || y1 < y0 || z1 < z0) return;
    const B = this.box, a = B.min, b = B.max; a.x = Math.min(a.x, x0); a.y = Math.min(a.y, y0); a.z = Math.min(a.z, z0); b.x = Math.max(b.x, Math.floor(x1) + 1); b.y = Math.max(b.y, Math.floor(y1) + 1); b.z = Math.max(b.z, Math.floor(z1) + 1);
    this.sootDirty = true;
  }

  /**
   * Огненный шар лизнул фасад: стена обуглена пятнами, гуще у самого взрыва и выше него, краска и штукатурка облезли. part из of — полоса фасада.
   */
  sear(p, r, k = 1, part = 0, of = 1) {
    const [nx, ny, nz] = this.sn, M = this.min, { len, depth, TE = 0.3 } = this.b.size, S = this.soot, s = (this.seed ??= Math.random() * 90); if (k > 0.05) this.b.scarred = true;
    const X0 = Math.max(0, Math.floor((p[0] - r - M[0]) / SH)), X1 = Math.min(nx - 1, Math.ceil((p[0] + r - M[0]) / SH)), a = Math.floor(X0 + ((X1 - X0 + 1) * part) / of), b = Math.floor(X0 + ((X1 - X0 + 1) * (part + 1)) / of) - 1, y0 = Math.max(0, Math.floor((p[1] - r - M[1]) / SH)), y1 = Math.min(ny - 1, Math.ceil((p[1] + r * 1.7 - M[1]) / SH)); if (b < a || y1 < y0) return;
    const box = this.box; for (const side of [1, -1]) {
      if (p[2] * side < depth - 3.2) continue; const f = depth * side, dz = Math.abs(p[2] * side - depth), z0 = Math.max(0, Math.floor((Math.min(f - side * 0.3, f + side * 1.6) - M[2]) / SH)), z1 = Math.min(nz - 1, Math.ceil((Math.max(f - side * 0.3, f + side * 1.6) - M[2]) / SH));
      for (let y = y0; y <= y1; y++) for (let x = a; x <= b; x++) {
        const wx = M[0] + (x + 0.5) * SH, wy = M[1] + (y + 0.5) * SH, dy = wy - p[1], e = ((wx - p[0]) ** 2 + (dy > 0 ? dy * 0.6 : dy) ** 2 + dz * dz) / (r * r); if (e >= 1) continue;
        const g = (1 - e) ** 0.55, n = 0.5 + 0.9 * noise2(wx * 0.34 + s, wy * 0.16, 5) + 0.6 * noise2(wx * 1.3, wy * 0.7 + s, 6), v = Math.max(0, g * (0.35 + n) - 0.28 * (1 - g)) * k; if (v < 0.02) continue;
        const A = Math.min(255, v * 215), C = n > 0.72 ? Math.min(190, (n - 0.72) * g * 420 * k) : 0; for (let z = z0; z <= z1; z++) { const i = ((z * ny + y) * nx + x) * 2; if (S[i] < A) S[i] = A; if (S[i + 1] < C) S[i + 1] = C; }
      }
      box.min.x = Math.min(box.min.x, a); box.min.y = Math.min(box.min.y, y0); box.min.z = Math.min(box.min.z, z0); box.max.x = Math.max(box.max.x, b + 1); box.max.y = Math.max(box.max.y, y1 + 1); box.max.z = Math.max(box.max.z, z1 + 1); this.sootDirty = true;
    }
  }

  /** Под открытым небом ли эта ячейка копоти: у дома сложной формы двор попадает в его габариты. */
  open(x, y, z) { const n = this.n, i = Math.floor((x + 0.5) * SH / H), j = Math.floor((y + 0.5) * SH / H), k = Math.floor((z + 0.5) * SH / H); return i < 0 || j < 0 || k < 0 || i >= n[0] || j >= n[1] || k >= n[2] || this.out[(k * n[1] + j) * n[0] + i] > 165; }
  /** Точка (координаты здания) внутри дома; m — сколько метров снаружи ещё считать домом: рама стоит в толще стены, балкон висит на ней. */
  within(p, m = 0) { const { len, depth, roof } = this.b.size; return p[0] > -m && p[0] < len + m && Math.abs(p[2]) < depth + m && p[1] < (roof ?? 1e9) + m && (m > 0 || !this.b.outer || this.sample(p) <= 0.65); }

  uniforms() {
    const inv = (n, h) => new THREE.Vector3(1 / (n[0] * h), 1 / (n[1] * h), 1 / (n[2] * h));
    return {
      uVis: { value: this.tex }, uVolMin: { value: new THREE.Vector3(...this.min) }, uVisInv: { value: inv(this.n, H) },
      uSoot: { value: this.sootTex }, uSootInv: { value: inv(this.sn, SH) },
    };
  }
}
