// Чертёж девятиэтажки. Координаты здания: x — вдоль фасада, y — вверх, z — в глубину (+z — сторона подъездов).
// Поперечные несущие стены, плиты перекрытий, навесные фасадные панели. В секции три квартиры на этаж:
// трёшка слева, двушка справа и однушка окнами назад, между ними лестница, лифт и мусоропровод. Чётные секции зеркальные.

import { Building } from '../destruction/Structure.js';
import { L } from './layers.js';
import { furnish } from './flats.js';

const BASE = 1.05, H = 2.7, TS = 0.2, D = 6.0;
const SEC = 15.4, AXES = [0, 3.4, 6.2, 9.2, 12, 15.4];  // оси поперечных стен секции
const WET = 1.9;                                       // глубина прихожих и санузлов от средней стены
const SHAFT = 8.05, PIT = 2.1, CAP = 2.55;             // лифт: боковая стена, глубина шахты, высота надстройки на крыше
const TILE = [0xbcd6e2, 0xe9eef0, 0xe6cfd0, 0xcfe3d2, 0xe8dfc2];

/** Построить сразу целиком. */
export function buildPanelka(o) { const g = planPanelka(o); for (;;) { const s = g.next(); if (s.done) return s.value; } }

/** То же порциями: между yield можно показать кадр. */
export function* planPanelka({ type = 'panel', sections = 2, floors = 9, ...opts }) {
  const B = new Building(opts), rng = B.rng;
  const panel = type === 'panel';
  const TE = panel ? 0.3 : 0.38, TI = panel ? 0.16 : 0.25;
  const gap = panel ? 0.01 : 0;                       // шов между панелями
  const EXT = panel ? L.MOSAIC : L.SILICATE;
  const CORE = panel ? L.CORE : L.BRICKCORE;
  const reinf = panel, dens = panel ? 2400 : 1800;
  const wallTint = panel ? 0xfbf4e4 : 0xfaf5ec, accent = panel ? 0xdccaa2 : 0xc98a6c;

  const X = [0];
  for (let s = 0; s < sections; s++) for (let k = 1; k < 6; k++) X.push(s * SEC + AXES[k]);
  const NB = X.length - 1, LEN = X[NB], ref = {};     // ref — стены и потолки комнат, на них вешаем люстры, полки и ковры
  const yF = (f) => BASE + f * H;                     // верх плиты этажа f
  const secOf = (i) => Math.floor(i / 5), role = (i) => (secOf(i) & 1 ? 4 - (i % 5) : i % 5); // 0, 1 — трёшка, 2 — лестница, 3, 4 — двушка
  const at = (s, x) => s * SEC + (s & 1 ? SEC - x : x); // чертёж секции → дом
  const span = (s, a, b) => { const p = at(s, a), q = at(s, b); return p < q ? [p, q] : [q, p]; };
  const isStair = (i) => i % 5 === 2;
  const hue = (i, side, f) => Math.imul((i + 7) * 31 + (side + 2) * 17 + f * 101 + (panel ? 5 : 77), 2654435761) >>> 0;
  const paper = (i, side, f) => {                     // отделка комнаты
    if (side > 0 && isStair(i)) return [L.PODEZD, i < 5 ? 0x9fc0b0 : 0x9db4c9];
    const h = hue(i, side, f), kitchen = side > 0 ? role(i) === 1 || role(i) === 3 : role(i) === 2;
    if (kitchen) return [L.WHITEWASH, [0xd6e4cc, 0xefe0b4, 0xcbdde6, 0xeed3c2][(h >>> 3) % 4]];
    const tints = [0xffffff, 0xffe9c9, 0xd9e8d2, 0xe9d7e2, 0xcfdfea, 0xf0d9b8];
    return [h & 1 ? L.WALLPAPER_A : L.WALLPAPER_B, tints[(h >>> 3) % tints.length]];
  };

  const rooms = [];
  // --- помощники: стена вдоль x, вдоль z и плита ---------------------------------------------------
  /** Фасад/перегородка в плоскости XY. face=+1 — лицом к +z. */
  const wallX = (x0, x1, y0, y1, z, t, face, o) => B.add({
    kind: 'wall', o: face > 0 ? [x0, y0, z] : [x1, y0, z],
    u: [face, 0, 0], v: [0, 1, 0], n: [0, 0, face], t, w: x1 - x0, h: y1 - y0,
    core: CORE, reinf, dens, side: L.WHITEWASH, ...o,
    holes: (o.holes || []).map((q) => (face > 0 ? { ...q, x: q.x - x0, y: q.y - y0 } : { ...q, x: x1 - q.x - q.w, y: q.y - y0 })),
  });
  /** Стена в плоскости YZ. face=+1 — лицом к +x. */
  const wallZ = (z0, z1, y0, y1, x, t, face, o) => B.add({
    kind: 'wall', o: face > 0 ? [x, y0, z1] : [x, y0, z0],
    u: [0, 0, -face], v: [0, 1, 0], n: [face, 0, 0], t, w: z1 - z0, h: y1 - y0,
    core: CORE, reinf, dens, side: L.WHITEWASH, ...o,
    holes: (o.holes || []).map((q) => (face > 0 ? { x: z1 - q.x - q.w, y: q.y - y0, w: q.w, h: q.h } : { x: q.x - z0, y: q.y - y0, w: q.w, h: q.h })),
  });
  const slab = (x0, x1, z0, z1, top, t, o) => B.add({
    kind: 'slab', o: [x0, top - t / 2, z1], u: [1, 0, 0], v: [0, 0, -1], n: [0, 1, 0], t, w: x1 - x0, h: z1 - z0,
    core: L.CORE, side: L.CONCRETE, reinf: true, dens: panel ? 2000 : 1700, front: L.PARQUET, back: L.WHITEWASH, ...o,
  });

  // --- окна и двери ----------------------------------------------------------------------------------
  /** Оконный блок в проёме (мировые координаты здания: x0,y0,w,h в плоскости фасада z). */
  const windowAt = (el, x0, y0, w, h, zc, face, kind) => {
    const col = kind === 'pvc' ? 0xf4f6f6 : rng() < 0.75 ? 0xe4e0d4 : 0x8a5a3a;
    const f = 0.06, boxes = [], z = zc;
    const bx = (cx, cy, sx, sy, sz = 0.07, lay = L.WOOD, c = col, dz = 0) => boxes.push([cx, cy, z + dz, sx, sy, sz, lay, c]);
    bx(x0 + w / 2, y0 + f / 2, w, f); bx(x0 + w / 2, y0 + h - f / 2, w, f);
    bx(x0 + f / 2, y0 + h / 2, f, h); bx(x0 + w - f / 2, y0 + h / 2, f, h);
    const panes = [];
    if (kind === 'door') {
      bx(x0 + w / 2, y0 + 0.4, w - f, 0.8, 0.05); bx(x0 + w / 2, y0 + 0.8, w, f);
      bx(x0 + f * 1.4, y0 + h / 2, f, h); bx(x0 + w - f * 1.4, y0 + h / 2, f, h);
      panes.push([x0 + w / 2, y0 + (h + 0.8) / 2, w - 0.2, h - 0.95]);
    } else if (w < 0.8) panes.push([x0 + w / 2, y0 + h / 2, w - 2 * f, h - 2 * f]);
    else {
      const m = kind === 'pvc' ? w / 2 : w * (rng() < 0.5 ? 0.36 : 0.64);
      bx(x0 + m, y0 + h / 2, f * 1.3, h);
      const small = m < w / 2 ? [x0, m] : [x0 + m, w - m], big = m < w / 2 ? [x0 + m, w - m] : [x0, m];
      panes.push([big[0] + big[1] / 2, y0 + h / 2, big[1] - 0.1, h - 2 * f]);
      if (kind === 'pvc') panes.push([small[0] + small[1] / 2, y0 + h / 2, small[1] - 0.1, h - 2 * f]);
      else { // форточка
        const ty = y0 + h * 0.68;
        bx(small[0] + small[1] / 2, ty, small[1], f);
        panes.push([small[0] + small[1] / 2, (y0 + ty) / 2, small[1] - 0.1, ty - y0 - f * 1.5]);
        panes.push([small[0] + small[1] / 2, (ty + y0 + h) / 2, small[1] - 0.1, y0 + h - ty - f * 1.5]);
      }
      // отлив снаружи и подоконник внутри
      bx(x0 + w / 2, y0 - 0.005, w + 0.06, 0.02, TE * 0.62, L.METAL, 0xb8bcc0, face * (TE * 0.36));
      bx(x0 + w / 2, y0 + 0.01, w + 0.1, 0.04, 0.24, L.WHITEWASH, 0xffffff, -face * (TE * 0.3 + 0.08));
    }
    const loc = (px, py) => { const q = el.toLocal([px, py, z]); return [q[0], q[1]]; };
    const anchors = [loc(x0 - 0.05, y0 + h * 0.4), loc(x0 + w + 0.05, y0 + h * 0.4), loc(x0 + w * 0.4, y0 - 0.05), loc(x0 + w * 0.6, y0 + h + 0.05)];
    const d = { boxes, anchors, need: 2, kind: 'window' };
    el.decor.push(d);
    for (const p of panes) el.glass.push({ c: [p[0], p[1], z], w: p[2], h: p[3], axis: 'z', decor: d });
    // занавески
    if (kind !== 'door' && kind !== 'stair' && rng() < 0.7) {
      const cz = z - face * (TE / 2 + 0.14), cloth = rng.pick([0xe9e4d8, 0xd8c8a4, 0xb98d7a, 0x9db0a4, 0xe8e8ee, 0xc7a86a]);
      const cw = rng.range(0.28, 0.55), ch = h + 0.35, cy = y0 + h / 2 + 0.02;
      const parts = [];
      for (const s of [0, 1]) for (let k = 0; k < 5; k++) {
        const px = s ? x0 + w + 0.12 - (k + 0.5) * cw / 5 : x0 - 0.12 + (k + 0.5) * cw / 5;
        parts.push([px, cy, cz, cw / 4.55 + 0.006, ch, 0.006, L.FABRIC, cloth, 0, 'zz', 0, [1, (k + s) % 2 ? 0.44 : -0.44]]); // складки гармошкой, без щелей
      }
      parts.push([x0 + w / 2, cy + ch / 2, cz, w + 0.5, 0.03, 0.03, L.WOOD, 0x7a5a3c]);
      el.decor.push({ boxes: parts, anchors: [loc(x0 + w * 0.5, y0 + h + 0.12), loc(x0 + w * 0.25, y0 + h + 0.12)], need: 1, kind: 'cloth' });
    }
  };

  // --- балкон ----------------------------------------------------------------------------------------
  const balcony = (i, f, face) => {
    const x0 = X[i] + 0.12, x1 = X[i + 1] - 0.12, top = yF(f) - 0.04, zi = face * (D + TE), zo = face * (D + TE + 0.85);
    const el = slab(x0, x1, Math.min(zi, zo), Math.max(zi, zo), top, 0.14, { front: L.CONCRETE, back: L.CONCRETE, side: L.CONCRETE, jointK: 9, kind: 'balcony', dens: 2300 });
    const style = rng.int(4), boxes = [], rail = 1.0;
    const zf = zo - face * 0.04, w = x1 - x0, cx = (x0 + x1) / 2, cz = (zi + zo) / 2, dp = 0.8;
    const steel = 0x59605e, pal = [0x7f9fb0, 0x8fae93, 0xc9b27a, 0xb87f63, 0x9aa3a6];
    const bar = (a, b, c, sx, sy, sz, lay = L.METAL, t = steel) => boxes.push([a, b, c, sx, sy, sz, lay, t]);
    bar(cx, top + rail, zf, w, 0.04, 0.04); bar(x0 + 0.02, top + rail, cz, 0.04, 0.04, dp); bar(x1 - 0.02, top + rail, cz, 0.04, 0.04, dp);
    for (const px of [x0 + 0.02, cx, x1 - 0.02]) bar(px, top + rail / 2, zf, 0.035, rail, 0.035);
    if (style === 0) {
      bar(cx, top + 0.1, zf, w, 0.025, 0.025);
      for (let k = 1; k < 24; k++) bar(x0 + (w * k) / 24, top + 0.55, zf, 0.014, 0.9, 0.014);
      for (const px of [x0 + 0.02, x1 - 0.02]) for (let k = 1; k < 7; k++) bar(px, top + 0.55, zi + ((zo - zi) * k) / 7, 0.014, 0.9, 0.014);
    } else {
      const lay = style === 1 ? L.SHEET : style === 2 ? L.WOOD : L.SHEET, c = rng.pick(pal);
      bar(cx, top + 0.53, zf + face * 0.03, w, 0.86, 0.02, lay, c);
      bar(x0, top + 0.53, cz, 0.02, 0.86, dp, lay, c); bar(x1, top + 0.53, cz, 0.02, 0.86, dp, lay, c);
    }
    const loc = (px, pz) => { const q = el.toLocal([px, top, pz]); return [q[0], q[1]]; };
    const d = { boxes, anchors: [loc(x0 + 0.15, cz), loc(x1 - 0.15, cz), loc(cx, zf - face * 0.08)], need: 2, kind: 'rail' };
    el.decor.push(d);
    if (style >= 2) { // застеклён
      const g = [], y0 = top + rail, h = H - rail - 0.2, wood = rng() < 0.6 ? 0xd9d2c0 : 0xf2f4f4, n = 4;
      for (let k = 0; k <= n; k++) g.push([x0 + 0.03 + ((w - 0.06) * k) / n, y0 + h / 2, zf, 0.05, h, 0.05, L.WOOD, wood]);
      for (const y of [y0 + 0.03, y0 + h * 0.72, y0 + h - 0.03]) g.push([cx, y, zf, w, 0.05, 0.05, L.WOOD, wood]);
      for (const px of [x0 + 0.03, x1 - 0.03]) for (const y of [y0 + 0.03, y0 + h - 0.03]) g.push([px, y, cz, 0.05, 0.05, dp, L.WOOD, wood]);
      g.push([cx, y0 + h + 0.02, cz + face * 0.05, w + 0.1, 0.025, dp + 0.16, L.METAL, 0x9aa0a0]);
      const gd = { boxes: g, anchors: d.anchors, need: 2, kind: 'rail' };
      el.decor.push(gd);
      for (let k = 0; k < n; k++) el.glass.push({ c: [x0 + 0.03 + ((w - 0.06) * (k + 0.5)) / n, y0 + h * 0.37, zf], w: (w - 0.06) / n - 0.05, h: h * 0.64, axis: 'z', decor: gd });
      for (const px of [x0 + 0.03, x1 - 0.03]) el.glass.push({ c: [px, y0 + h / 2, cz], w: dp - 0.08, h: h - 0.1, axis: 'x', decor: gd });
    } else if (rng() < 0.6) { // бельё на верёвке / хлам
      const g = [], y = top + 1.9;
      for (let k = 0; k < 5; k++) if (rng() < 0.75) g.push([x0 + 0.4 + k * 0.52, y - 0.3, cz, 0.36, rng.range(0.45, 0.75), 0.012, L.FABRIC, rng.pick([0xf0efe8, 0xb7c7d8, 0xc98f86, 0xe3d7a6])]);
      g.push([cx, y, cz, w, 0.012, 0.012, L.METAL, 0x444444]);
      el.decor.push({ boxes: g, anchors: d.anchors, need: 2, kind: 'cloth' });
    }
  };

  // --- двери -----------------------------------------------------------------------------------------
  /** Дверь в проёме: коробка и открытое полотно. Проём [a, b] вдоль стены, p — её плоскость, along — ось стены, inw — куда открыта. */
  const doorAt = (el, along, a, b, p, y0, t, inw, c, hinge = 1) => {
    const w = b - a, hx = hinge > 0 ? b : a, boxes = [], fr = 0xd9d2c4;
    const bx = (u, y, v, su, sy, sv, tint) => boxes.push(along === 'x' ? [u, y, v, su, sy, sv, L.WOOD, tint] : [v, y, u, sv, sy, su, L.WOOD, tint]);
    bx(hx - hinge * 0.03, y0 + 1, p + inw * (t / 2 + w / 2), 0.045, 1.98, w - 0.08, c);
    bx(a + 0.02, y0 + 1.02, p, 0.05, 2.04, t + 0.03, fr); bx(b - 0.02, y0 + 1.02, p, 0.05, 2.04, t + 0.03, fr); bx((a + b) / 2, y0 + 2.03, p, w, 0.05, t + 0.03, fr);
    const loc = (y) => { const u = hx + hinge * 0.07, q = el.toLocal(along === 'x' ? [u, y, p] : [p, y, u]); return [q[0], q[1]]; };
    el.decor.push({ boxes, anchors: [loc(y0 + 0.6), loc(y0 + 1.6)], need: 1, kind: 'door' });
  };
  const leaf = () => rng.pick([0xe6e0d0, 0xe6e0d0, 0xd6c19a, 0x8c6239]), steel = () => rng.pick([0x5b3a26, 0x6e4a30, 0x7d3b2b, 0x3f4f5a, 0x4a2c20]);
  /** Межкомнатная перегородка: не несущая, стоит на плите и до потолка не держит. */
  const soft = { soft: true, reinf: false, dens: 1150, core: panel ? L.WHITEWASH : L.REDBRICK, t: 0.08 };
  const conc = { front: L.CONCRETE, back: L.CONCRETE, side: L.CONCRETE, core: L.CORE, reinf: true, dens: 2400 };

  // --- цоколь и подвал -------------------------------------------------------------------------------
  const yb = BASE - TS;
  for (let i = 0; i < NB; i++) {
    const x0 = i === 0 ? -TE : X[i], x1 = i === NB - 1 ? LEN + TE : X[i + 1], cx = (X[i] + X[i + 1]) / 2;
    for (const face of [1, -1]) if (!(face > 0 && isStair(i))) wallX(x0, x1, 0, yb, face * (D + TE / 2), TE, face, { ...conc, tint: 0x9b978f, holes: [{ x: cx - 0.25, y: 0.35, w: 0.5, h: 0.25 }] });
    wallX(X[i] + TI / 2, X[i + 1] - TI / 2, 0, yb, 0, TI, 1, isStair(i) ? { ...conc, front: L.PODEZD, tint: 0xa9c0b4 } : conc);
    if (!isStair(i)) continue;
    wallX(X[i] + TI / 2, X[i + 1] - TI / 2, 0, yb, -PIT, 0.14, 1, conc); wallZ(-PIT + 0.07, -TI / 2, 0, yb, at(secOf(i), SHAFT), 0.12, 1, conc);
  }
  for (let i = 0; i <= NB; i++) {
    const edge = i === 0 ? -TE / 2 : i === NB ? TE / 2 : 0, t = edge ? TE : TI;
    for (const [z0, z1] of [[-D, 0], [0, D]]) wallZ(z0, z1, 0, yb, X[i] + edge, t, i === 0 ? -1 : 1, { ...conc, tint: edge ? 0x9b978f : 0xffffff });
  }

  // --- этажи -----------------------------------------------------------------------------------------
  for (let f = 0; f < floors; f++) {
    const y0 = yF(f), y1 = yF(f + 1) - TS, yp0 = y0 - TS, yp1 = y1; yield;
    for (let i = 0; i <= NB; i++) { // поперечные стены
      const outer = i === 0 || i === NB, face = i === 0 ? -1 : 1;
      for (const s of [1, -1]) {
        const z0 = s > 0 ? 0 : -D, z1 = s > 0 ? D : 0;
        if (outer) {
          const [lay, tint2] = paper(i === 0 ? 0 : NB - 1, s, f);
          ref[`w${f}:${i}:${s}`] = wallZ(z0 + gap, z1 - gap, yp0 + gap, yp1 - gap, X[i] + (i === 0 ? -TE / 2 : TE / 2), TE, face, { front: EXT, back: lay, tint: wallTint, tint2, seam: panel });
          continue;
        }
        const k = i % 5, j = secOf(i - (k ? 0 : 1)) & 1 ? 5 - (k || 5) : k || 5; // ось по чертежу секции
        const hz = s > 0 ? [null, 0.5, 0.45, 0.45, 0.5, null][j] : [null, -1.5, null, -1.5, null, null][j];
        const R = paper(i, s, f), Lp = paper(i - 1, s, f);
        const el = ref[`w${f}:${i}:${s}`] = wallZ(z0, z1, y0, y1, X[i], TI, 1, { front: R[0], tint: R[1], back: Lp[0], tint2: Lp[1], holes: hz == null ? [] : [{ x: hz, y: y0, w: 0.9, h: 2.05 }] });
        if (hz == null) continue;
        const entry = s > 0 && (j === 2 || j === 3), toCore = k < 3 ? 1 : -1; // дверь квартиры открыта внутрь неё
        doorAt(el, 'z', hz, hz + 0.9, X[i], y0, TI, entry || s < 0 ? -toCore : k < 3 ? -1 : 1, entry ? steel() : leaf(), s);
      }
    }
    for (let i = 0; i < NB; i++) {
      const st = isStair(i), cx = (X[i] + X[i + 1]) / 2, k = role(i), s = secOf(i), xa = X[i] + TI / 2, xb = X[i + 1] - TI / 2;
      // средняя продольная стена
      const A = paper(i, 1, f), C = paper(i, -1, f);
      const gate = k === 1 ? [span(s, 3.65, 4.55)] : k === 2 ? [span(s, 6.68, 7.58), span(s, 8.2, 9.05)] : k === 4 ? [span(s, 12.25, 13.15)] : [];
      const mid = wallX(xa, xb, y0, y1, 0, TI, 1, { front: A[0], tint: A[1], back: st ? L.CONCRETE : C[0], tint2: st ? 0xffffff : C[1], holes: gate.map(([a, b]) => ({ x: a, y: y0, w: b - a, h: 2.05 })) });
      ref[`m${f}:${i}`] = mid;
      gate.forEach(([a, b], n) => {
        if (!st) return doorAt(mid, 'x', a, b, 0, y0, TI, -1, leaf(), s & 1 ? -1 : 1);
        if (n) return doorAt(mid, 'x', a, b, 0, y0, TI, -1, steel(), s & 1 ? -1 : 1);
        // двери лифта: стальные створки — отдельная деталь, сквозь неё не пройти, пока не выбьет
        wallX(a + 0.005, b - 0.005, y0 + 0.004, y0 + 2.04, 0.02, 0.05, 1, { ...soft, t: 0.05, dens: 1600, front: L.METAL, back: L.METAL, side: L.METAL, core: L.METAL, tint: 0xa9a294, tint2: 0x8d8a82, kind: 'gate' });
        const q = mid.toLocal([b + 0.12, y0 + 1.15, 0]), c = (a + b) / 2, z = TI / 2 + 0.012;
        mid.decor.push({ boxes: [[a - 0.05, y0 + 1.04, z, 0.1, 2.1, 0.04, L.METAL, 0x6f6a5e], [b + 0.05, y0 + 1.04, z, 0.1, 2.1, 0.04, L.METAL, 0x6f6a5e], [c, y0 + 2.1, z, b - a + 0.2, 0.1, 0.04, L.METAL, 0x6f6a5e], [c, y0 + 1.02, 0.052, 0.012, 2.0, 0.012, L.METAL, 0x1c1b19], [b + 0.17, y0 + 1.15, z, 0.07, 0.14, 0.03, L.METAL, 0x2a2826], [b + 0.17, y0 + 1.17, z + 0.02, 0.025, 0.025, 0.01, L.METAL, 0xc43a28], [c, y0 + 2.24, z, 0.26, 0.13, 0.012, L.WOOD, 0x35506b]], anchors: [[q[0], q[1]], [mid.toLocal([a - 0.1, y0 + 1, 0])[0], q[1]]], need: 1, kind: 'rail' });
      });
      // фасады
      const xl = i === 0 ? -TE : X[i], xr = i === NB - 1 ? LEN + TE : X[i + 1];
      for (const face of [1, -1]) {
        if (face > 0 && st) continue;
        const z = face * (D + TE / 2), bal = f > 0 && (face > 0 ? k === 0 || k === 4 : k === 1 || k === 3);
        const holes = bal
          ? [{ x: cx - 1.05, y: y0 + 0.06, w: 0.75, h: 2.14 }, { x: cx - 0.3, y: y0 + 0.85, w: 1.35, h: 1.35 }]
          : [{ x: cx - (st ? 0.6 : 0.8), y: y0 + 0.8, w: st ? 1.2 : 1.6, h: 1.45 }];
        const R = paper(i, face, f);
        const el = wallX(xl + gap, xr - gap, yp0 + gap, yp1 - gap, z, TE, face, { front: EXT, back: R[0], tint: bal && !panel ? accent : wallTint, tint2: R[1], holes, seam: panel });
        const kind = rng() < 0.45 ? 'pvc' : 'wood';
        if (bal) {
          windowAt(el, holes[0].x, holes[0].y, 0.75, 2.14, z, face, 'door');
          windowAt(el, holes[1].x, holes[1].y, 1.35, 1.35, z, face, kind);
          balcony(i, f, face);
        } else windowAt(el, holes[0].x, holes[0].y, holes[0].w, 1.45, z, face, kind);
        if (!bal && !st && rng() < 0.18) { // кондиционер
          const q = el.toLocal([cx + 1.15, y0 + 0.5, z]);
          el.decor.push({ boxes: [[cx + 1.15, y0 + 0.5, z + face * (TE / 2 + 0.17), 0.72, 0.5, 0.28, L.METAL, 0xe8e8e2], [cx + 1.13, y0 + 0.5, z + face * (TE / 2 + 0.315), 0.4, 0.4, 0.012, L.METAL, 0x5c6060]], anchors: [[q[0], q[1]]], need: 1, kind: 'box', name: 'ac' });
        }
        const q = el.toLocal([cx, y0 + 0.42, z]), g = []; // батарея под окном
        for (let n = 0; n < 7; n++) g.push([cx - 0.3 + n * 0.1, y0 + 0.42, z - face * (TE / 2 + 0.08), 0.075, 0.5, 0.09, L.METAL, 0xe6e1d2]);
        el.decor.push({ boxes: g, anchors: [[q[0], q[1]]], need: 1, kind: 'box', name: 'radiator' });
      }
      // перекрытия (пол этажа f): под лифтом проём
      if (st) { ref[`f${f}:${i}:-1`] = slab(X[i], X[i + 1], -D, -PIT, y0, TS, {}); const [a, b] = span(s, SHAFT, 9.2); slab(a, b, -PIT, 0, y0, TS, {}); }
      else { ref[`f${f}:${i}:-1`] = slab(X[i], X[i + 1], -D, 0, y0, TS, {}); ref[`f${f}:${i}:1`] = slab(X[i], X[i + 1], 0, D, y0, TS, {}); }

      // --- перегородки, санузлы, шахта ---
      const tile = [L.MOSAIC, TILE[hue(i, 3, f) % TILE.length]], P = (a, b, z, hole, o) => { const el = wallX(a, b, y0, y1, z, 0.08, 1, { ...soft, ...o, holes: [{ x: hole[0], y: y0, w: hole[1] - hole[0], h: 2.05 }] }); doorAt(el, 'x', hole[0], hole[1], z, y0, 0.08, Math.sign(z), leaf(), s & 1 ? -1 : 1); return el; };
      const bath = (x, a, b) => { // санузел между перегородкой x и стеной: [a, b] — его границы по чертежу
        const px = at(s, x), to = s & 1 ? -1 : 1, el = wallZ(-WET + 0.04, -TI / 2, y0, y1, px, 0.08, to, { ...soft, front: tile[0], tint: tile[1], back: C[0], tint2: C[1], holes: [{ x: -1.3, y: y0, w: 0.7, h: 2.05 }] });
        doorAt(el, 'z', -1.3, -0.6, px, y0, 0.08, -to, leaf(), 1);
        const [p, q] = span(s, a, b), wall = at(s, b), c = (p + q) / 2, t = (bx, e, ax, az) => { const l = e.toLocal([ax, y0 + 1, az]); e.decor.push({ boxes: bx, anchors: [[l[0], l[1]]], need: 1, kind: 'cloth', name: 'tile' }); };
        t([[c, y0 + 0.9, -TI / 2 - 0.008, q - p, 1.8, 0.014, ...tile]], mid, c, 0); // кафель на несущих стенах
        const far = ref[`w${f}:${s & 1 ? i : i + 1}:-1`]; if (far) t([[wall - to * 0.008, y0 + 0.9, -(WET + TI / 2) / 2, 0.014, 1.8, WET - TI / 2 - 0.05, ...tile]], far, wall, -0.9);
        rooms.push({ kind: 'bath', x0: p, x1: q, z0: -WET + 0.04, z1: -TI / 2, y: y0, to });
      };
      if (k === 1 || k === 3) P(xa, xb, WET, k === 1 ? span(s, 4.4, 5.2) : span(s, 10.0, 10.8), { front: A[0], tint: A[1], back: A[0], tint2: A[1] });
      if (k === 1 || k === 3 || k === 4) P(xa, xb, -WET, k === 1 ? span(s, 3.72, 4.52) : k === 3 ? span(s, 9.5, 10.3) : span(s, 12.3, 13.1), { front: tile[0], tint: tile[1], back: C[0], tint2: C[1] });
      if (k === 1) bath(4.75, 4.79, 6.12); if (k === 3) bath(10.5, 10.54, 11.92); if (k === 4) bath(13.4, 13.44, 15.32);
      if (st) {
        const kd = span(s, 8.25, 9.05), el = wallX(xa, xb, y0, y1, -PIT, 0.14, 1, { ...conc, tint: 0xffffff, back: C[0], tint2: C[1], holes: [{ x: kd[0], y: y0, w: 0.8, h: 2.05 }] }); // задняя стена шахты и кухни однушки
        doorAt(el, 'x', kd[0], kd[1], -PIT, y0, 0.14, -1, leaf(), s & 1 ? -1 : 1);
        wallZ(-PIT + 0.07, -TI / 2, y0, y1, at(s, SHAFT), 0.12, s & 1 ? -1 : 1, { ...conc, front: L.WALLPAPER_B, tint: 0xe9dcc0 });
        const q = el.toLocal([at(s, 7.1), y0 + 1, -PIT]), g = []; // направляющие и трос
        for (const x of [6.5, 7.75]) g.push([at(s, x), y0 + H / 2 - TS / 2, -PIT + 0.11, 0.06, H, 0.07, L.METAL, 0x55524c]);
        g.push([at(s, 7.13), y0 + H / 2 - TS / 2, -1.1, 0.025, H, 0.025, L.METAL, 0x2b2a28]); el.decor.push({ boxes: g, anchors: [[q[0], q[1]]], need: 1, kind: 'rail', name: 'guide' });
      }
      // комнаты под мебель: [вид, сторона, начало по z]
      const room = (kind, side, z) => rooms.push({ kind, side, z, x0: xa, x1: xb, y: y0, i, f });
      if (k === 0 || k === 4) { room('hall', 1, 0); room('bed', -1, k === 4 ? WET : 0); }
      else if (k === 2) room('kitchen', -1, PIT); else { room('kitchen', 1, WET); room(k === 3 ? 'studio' : 'bed', -1, WET); rooms.push({ kind: 'lobby', x0: xa, x1: xb, y: y0, sx: at(s, k === 1 ? 5.35 : 10.6) }); }
    }
  }
  // --- лестничные клетки -------------------------------------------------------------------------------
  const Z0 = 1.9, Z1 = 4.3;
  const flight = (x0, x1, y0, rise, steps, up) => { // up=+1: поднимается к фасаду (+z)
    const d = (Z1 - Z0) / steps, r = rise / steps, polys = [];
    // плоскость элемента: u=-z, v=+y
    for (let k = 0; k < steps; k++) {
      const top = (k + 1) * r, za = up > 0 ? Z0 + k * d : Z1 - (k + 1) * d, zb = za + d;
      const bA = k * r - 0.16, bB = (k + 1) * r - 0.16, lo = up > 0 ? [bA, bB] : [bB, bA];
      const ua = Z1 - zb, ub = Z1 - za;
      polys.push([ua, lo[1], ub, lo[0], ub, top, ua, top]);
    }
    return B.add({ kind: 'flight', o: [(x0 + x1) / 2, y0, Z1], u: [0, 0, -1], v: [0, 1, 0], n: [1, 0, 0], t: x1 - x0, w: 0, h: 0, polys, front: L.CONCRETE, back: L.CONCRETE, side: L.CONCRETE, core: L.CORE, dens: 2400, jointK: 2 });
  };
  const yr = yF(floors);
  for (let i = 2; i < NB; i += 5) {
    const s = secOf(i), xa = X[i] + TI / 2, xb = X[i + 1] - TI / 2, z = D + TE / 2, cx = (xa + xb) / 2, wF = (xb - xa - 0.2) / 2;
    const stairTint = i < 5 ? 0x9fc0b0 : 0x9db4c9, land = { front: L.CONCRETE, tint: 0xb9a99a };
    slab(xa, xb, 0.1, D, 0.1, 0.1, { ...conc, tint: 0xb9b2a6 });
    flight(xb - wF, xb, 0.1, BASE - 0.1, 7, -1);
    for (let f = 0; f <= floors; f++) {
      const y = yF(f); slab(X[i], X[i + 1], 0, Z0, y, TS, land);
      // щиток со счётчиками у средней стены
      if (f < floors) { const m = ref[`m${f}:${i}`], l = m.toLocal([at(s, 7.9), y + 1.5, 0]); m.decor.push({ boxes: [[at(s, 7.9), y + 1.5, TI / 2 + 0.05, 0.42, 0.6, 0.1, L.METAL, 0x7d8a86], [at(s, 7.9), y + 1.55, TI / 2 + 0.104, 0.3, 0.16, 0.008, L.METAL, 0x20262a]], anchors: [[l[0], l[1]]], need: 1, kind: 'box', name: 'panel' }); }
      if (f === floors) break;
      const up = flight(xa, xa + wF, y, H / 2, 9, 1);
      const half = slab(xa, xb, Z1, D, y + H / 2, TS, land);
      flight(xb - wF, xb, y + H / 2, H / 2, 9, -1);
      // перила: стойки и поручень по ступеням
      const g = [];
      for (let k = 0; k <= 8; k++) { const t = k / 8; g.push([cx - 0.06, y + (H / 2) * t + 0.45, Z0 + (Z1 - Z0) * t, 0.018, 0.9, 0.018, L.METAL, 0x4c5a55]); }
      for (let k = 0; k < 20; k++) { const t = (k + 0.5) / 20; g.push([cx - 0.06, y + (H / 2) * t + 0.92, Z0 + (Z1 - Z0) * t, 0.045, H / 40 + 0.035, (Z1 - Z0) / 20 + 0.006, L.WOOD, 0x6e3b26]); }
      up.decor.push({ boxes: g, anchors: [[Z1 - 2.4, 0.05], [Z1 - 3.6, 0.6]], need: 1, kind: 'rail' });
      // мусоропровод: ствол в углу площадки, через этаж — клапан
      const px = at(s, 6.62), pz = 5.62, l = half.toLocal([px, y + H / 2, pz]), pipe = [];
      for (const a of [0, 1]) pipe.push([px, y + H / 2 + (H - TS) / 2, pz, a ? 0.3 : 0.42, H - TS, a ? 0.42 : 0.3, L.METAL, 0x7c8a80]);
      if (f & 1) pipe.push([px + (s & 1 ? -0.24 : 0.24), y + H / 2 + 0.95, pz, 0.1, 0.36, 0.34, L.METAL, 0x565f59]);
      half.decor.push({ boxes: pipe, anchors: [[l[0], l[1]]], need: 1, kind: 'box', name: 'chute' });
    }
    // фасад лестницы: панели смещены на пол-этажа
    const opt = (o) => ({ front: EXT, back: L.PODEZD, tint: panel ? 0xe9d6ae : accent, tint2: stairTint, seam: panel, ...o });
    const yl = (f) => yF(f) + H / 2 - TS;
    const g0 = wallX(X[i] + gap, X[i + 1] - gap, 0, yl(0) - gap, z, TE, 1, opt({ holes: [{ x: cx - 0.55, y: 0.02, w: 1.1, h: 2.05 }] }));
    const q = (px, py) => { const l = g0.toLocal([px, py, z]); return [l[0], l[1]]; };
    g0.decor.push({ boxes: [
      [cx - 0.6, 1.04, z + 0.62, 0.05, 2.02, 1.04, L.METAL, 0x6b4a35],
      [cx - 0.55, 1.04, z, 0.06, 2.05, TE + 0.04, L.METAL, 0x59422f], [cx + 0.55, 1.04, z, 0.06, 2.05, TE + 0.04, L.METAL, 0x59422f],
      [cx + 0.95, 1.55, z + TE / 2 + 0.02, 0.4, 0.55, 0.03, L.WOOD, 0x35506b], [cx + 0.95, 1.55, z + TE / 2 + 0.04, 0.3, 0.42, 0.01, L.WHITEWASH, 0xe6e2d5],
    ], anchors: [q(cx - 0.7, 1), q(cx + 0.7, 1)], need: 1, kind: 'door' });
    for (let f = 0; f < floors; f++) {
      const w0 = yl(f) + TS + 0.75;
      const el = wallX(X[i] + gap, X[i + 1] - gap, yl(f) + gap, yl(f + 1) - gap, z, TE, 1, opt({ holes: [{ x: cx - 0.6, y: w0, w: 1.2, h: 1.2 }] }));
      windowAt(el, cx - 0.6, w0, 1.2, 1.2, z, 1, 'stair');
    }
    // надстройка на крыше: выход с лестницы и машинное отделение лифта
    const yt = yr + CAP, out = s & 1 ? i : i + 1, cap = { front: EXT, back: L.PODEZD, tint: wallTint, tint2: 0xb9c4bc, seam: panel };
    wallX(X[i] + gap, X[i + 1] - gap, yl(floors) + gap, yt - TS, z, TE, 1, opt({}));
    for (const e of [i, i + 1]) {
      const face = e === i ? -1 : 1, el = wallZ(0, D, yr, yt - TS, X[e], TI, face, { ...cap, holes: e === out ? [{ x: 0.5, y: yr, w: 0.9, h: 2.05 }] : [] });
      if (e === out) doorAt(el, 'z', 0.5, 1.4, X[e], yr, TI, face, 0x59422f, 1);
      wallZ(-PIT, 0, yr, yt - TS, X[e], TI, face, cap);
    }
    wallX(X[i] + TI / 2, X[i + 1] - TI / 2, yr, yt - TS, -PIT, TI, -1, cap);
    const mh = span(s, 8.2, 9.05), mw = wallX(xa, xb, yr, yt - TS, 0, TI, 1, { ...conc, front: L.PODEZD, tint: 0xb9c4bc, holes: [{ x: mh[0], y: yr, w: 0.85, h: 2.0 }] });
    doorAt(mw, 'x', mh[0], mh[1], 0, yr, TI, 1, 0x6b4a35, s & 1 ? 1 : -1);
    for (const [z0, z1] of [[-PIT - 0.25, 0], [0, D + TE]]) slab(X[i] - 0.25, X[i + 1] + 0.25, z0, z1, yt, TS, { front: L.ROOF, back: L.WHITEWASH, dens: 2200 });
    B.props.push({ name: 'winch', metal: true, size: [1.1, 0.95, 0.8], m: 260, pos: [at(s, 7.2), yr + 0.004, -1.1], yaw: 0, boxes: [[0, 0.1, 0, 1.1, 0.2, 0.7, L.METAL, 0x4a4f4c], [-0.25, 0.5, 0, 0.5, 0.6, 0.5, L.METAL, 0x55705f], [0.3, 0.5, 0, 0.14, 0.8, 0.78, L.METAL, 0x3a3c3a], [0.3, 0.5, 0, 0.16, 0.78, 0.56, L.METAL, 0x77746a]] });
    // кабина: висит на случайном этаже, от удара рядом срывается вниз
    const car = [[0, 0.06, 0, 1.36, 0.12, 1.5, L.METAL, 0x4b4843], [0, 2.1, 0, 1.36, 0.06, 1.5, L.METAL, 0x5b5750], [-0.66, 1.08, 0, 0.04, 2.0, 1.5, L.WOOD, 0x8a5f3c], [0.66, 1.08, 0, 0.04, 2.0, 1.5, L.WOOD, 0x8a5f3c], [0, 1.08, -0.73, 1.36, 2.0, 0.04, L.WOOD, 0x94683f], [0, 2.06, 0, 0.5, 0.02, 0.5, L.WHITEWASH, 0xfff4d8], [0.63, 1.2, 0.45, 0.02, 0.36, 0.14, L.METAL, 0xb9b6ac], [0, 2.3, 0, 1.2, 0.1, 0.12, L.METAL, 0x3c3a36]];
    B.props.push({ name: 'lift', metal: true, size: [1.36, 2.3, 1.5], m: 480, pos: [at(s, 7.13), yF(rng.int(floors - 1) + 1) - 0.1, -1.1], yaw: 0, boxes: car });
    // козырёк
    slab(cx - 1.2, cx + 1.2, D + TE, D + TE + 1.25, 2.42 - 0.03, 0.13, { front: L.ROOF, back: L.WHITEWASH, jointK: 9, kind: 'canopy' });
  }
  // --- крыша ---------------------------------------------------------------------------------------------
  for (let i = 0; i < NB; i++) {
    for (const s of [1, -1]) {
      const st = isStair(i), x0 = i === 0 ? -TE : X[i], x1 = i === NB - 1 ? LEN + TE : X[i + 1];
      if (st && s > 0) continue;
      const el = ref[`f${floors}:${i}:${s}`] = slab(X[i], X[i + 1], s > 0 ? 0 : -D, s > 0 ? D : st ? -PIT : 0, yr, TS, { front: L.ROOF, dens: 2200 });
      if (st) slab(X[i], X[i + 1], -PIT, 0, yr, TS, { front: L.CONCRETE, back: L.CONCRETE, dens: 2400 });
      wallX(x0 + gap, x1 - gap, yr - TS + gap, yr + 0.45, s * (D + TE / 2), TE, s, { front: EXT, back: L.CONCRETE, side: L.METAL, tint: wallTint, seam: panel });
      const cx = (X[i] + X[i + 1]) / 2, z = s * (st ? 4 : 2.6);
      if (role(i) === 1 || role(i) === 3) { // вентшахты над кухнями и санузлами
        const q = el.toLocal([cx, yr, z]);
        el.decor.push({ boxes: [[cx, yr + 0.55, z, 1.1, 1.1, 0.5, L.REDBRICK, 0xffffff], [cx, yr + 1.13, z, 1.3, 0.07, 0.7, L.CONCRETE, 0xffffff]], anchors: [[q[0], q[1]], [q[0] + 0.3, q[1]]], need: 1, kind: 'box' });
      } else if (rng() < 0.5) { // антенны
        const q = el.toLocal([cx, yr, z]), h = rng.range(2.2, 3.4), g = [[cx, yr + h / 2, z, 0.035, h, 0.035, L.METAL, 0x6d6f70], [cx, yr + h - 0.15, z, 1.3, 0.02, 0.02, L.METAL, 0x8a8d8e]];
        for (let k = 0; k < 7; k++) g.push([cx - 0.6 + k * 0.2, yr + h - 0.15, z, 0.012, 0.012, 0.9 - k * 0.07, L.METAL, 0x8a8d8e]);
        el.decor.push({ boxes: g, anchors: [[q[0], q[1]]], need: 1, kind: 'rail' });
      }
    }
  }
  for (const i of [0, NB]) for (const s of [1, -1]) wallZ(s > 0 ? 0 : -D, s > 0 ? D : 0, yr - TS + gap, yr + 0.45, X[i] + (i ? TE / 2 : -TE / 2), TE, i ? 1 : -1, { front: EXT, back: L.CONCRETE, side: L.METAL, tint: wallTint, seam: panel });

  for (const [n, r] of rooms.entries()) { if (n % 12 === 0) yield; furnish(B, rng, { ...r, D, TI, H, TS, ceil: ref[`f${r.f + 1}:${r.i}:${r.side}`], left: ref[`w${r.f}:${r.i}:${r.side}`], right: ref[`w${r.f}:${r.i + 1}:${r.side}`] }); }

  B.seams = []; for (let s = 1; s < sections; s++) B.seams.push(s * SEC);
  B.brick = !panel; B.kind = `${type}:${sections}:${floors}`;
  B.size = { len: LEN, depth: D, height: yr + CAP, roof: yr + 0.45, TE, floors, X, BASE, H };
  yield* B.finalizing(); return B;
}
