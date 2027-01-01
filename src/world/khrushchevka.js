// Чертёж пятиэтажки. Координаты здания: x — вдоль фасада, y — вверх, z — в глубину (+z — сторона подъездов).
// Конструктив как у серии 1-464: поперечные несущие стены, плиты перекрытий, навесные фасадные панели.

import { Building } from '../destruction/Structure.js';
import { L } from './layers.js';

const BASE = 1.05, H = 2.7, TS = 0.2, D = 6.0;
const BAYS = [3.2, 3.2, 2.6, 3.2, 3.2]; // одна секция: подъезд в середине
const STAIR = 2;

export function buildKhrushchevka({ type = 'panel', sections = 2, floors = 5, ...opts }) {
  const B = new Building(opts), rng = B.rng;
  const panel = type === 'panel';
  const TE = panel ? 0.3 : 0.38, TI = panel ? 0.16 : 0.25;
  const gap = panel ? 0.01 : 0;                       // шов между панелями
  const EXT = panel ? L.MOSAIC : L.SILICATE;
  const CORE = panel ? L.CORE : L.BRICKCORE;
  const reinf = panel, dens = panel ? 2400 : 1800;
  const wallTint = panel ? 0xfbf4e4 : 0xfaf5ec, accent = panel ? 0xdccaa2 : 0xc98a6c;

  const X = [0];
  for (let s = 0; s < sections; s++) for (const b of BAYS) X.push(X[X.length - 1] + b);
  const NB = X.length - 1, LEN = X[NB], ref = {}; // ref — стены и потолки комнат, на них вешаем люстры, полки и ковры
  const yF = (f) => BASE + f * H;                     // верх плиты этажа f
  const isStair = (i) => i % 5 === STAIR;
  const paper = (i, side, f) => {                     // отделка комнаты
    if (side > 0 && isStair(i)) return [L.PODEZD, i < 5 ? 0x9fc0b0 : 0x9db4c9];
    const h = Math.imul((i + 7) * 31 + (side + 2) * 17 + f * 101 + (panel ? 5 : 77), 2654435761) >>> 0;
    const tints = [0xffffff, 0xffe9c9, 0xd9e8d2, 0xe9d7e2, 0xcfdfea, 0xf0d9b8];
    return [h & 1 ? L.WALLPAPER_A : L.WALLPAPER_B, tints[(h >>> 3) % tints.length]];
  };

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
        parts.push([px, cy, cz + (k % 2 ? 0.018 : -0.018), cw / 5 + 0.012, ch, 0.012, L.FABRIC, cloth]);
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

  // --- цоколь и подвал -------------------------------------------------------------------------------
  const yb = BASE - TS;
  for (let i = 0; i < NB; i++) {
    const x0 = i === 0 ? -TE : X[i], x1 = i === NB - 1 ? LEN + TE : X[i + 1];
    for (const face of [1, -1]) {
      if (face > 0 && isStair(i)) continue;
      const cx = (X[i] + X[i + 1]) / 2;
      wallX(x0, x1, 0, yb, face * (D + TE / 2), TE, face, { front: L.CONCRETE, back: L.CONCRETE, side: L.CONCRETE, core: L.CORE, reinf: true, dens: 2400, tint: 0x9b978f, holes: [{ x: cx - 0.25, y: 0.35, w: 0.5, h: 0.25 }] });
    }
    if (!isStair(i)) wallX(X[i] + TI / 2, X[i + 1] - TI / 2, 0, yb, 0, TI, 1, { front: L.CONCRETE, back: L.CONCRETE, core: L.CORE, reinf: true, dens: 2400 });
    else wallX(X[i] + TI / 2, X[i + 1] - TI / 2, 0, yb, 0, TI, 1, { front: L.PODEZD, tint: 0xa9c0b4, back: L.CONCRETE, core: L.CORE, reinf: true, dens: 2400 });
  }
  for (let i = 0; i <= NB; i++) {
    const edge = i === 0 ? -TE / 2 : i === NB ? TE / 2 : 0, t = edge ? TE : TI;
    for (const [z0, z1] of [[-D, 0], [0, D]]) wallZ(z0, z1, 0, yb, X[i] + edge, t, i === 0 ? -1 : 1, { front: L.CONCRETE, back: L.CONCRETE, core: L.CORE, reinf: true, dens: 2400, tint: edge ? 0x9b978f : 0xffffff });
  }

  // --- этажи -----------------------------------------------------------------------------------------
  for (let f = 0; f < floors; f++) {
    const y0 = yF(f), y1 = yF(f + 1) - TS, yp0 = y0 - TS, yp1 = y1;
    for (let i = 0; i <= NB; i++) { // поперечные стены
      const outer = i === 0 || i === NB, face = i === 0 ? -1 : 1;
      for (const s of [1, -1]) {
        const z0 = s > 0 ? 0 : -D, z1 = s > 0 ? D : 0;
        if (outer) {
          const [lay, tint2] = paper(i === 0 ? 0 : NB - 1, s, f);
          ref[`w${f}:${i}:${s}`] = wallZ(z0 + gap, z1 - gap, yp0 + gap, yp1 - gap, X[i] + (i === 0 ? -TE / 2 : TE / 2), TE, face, { front: EXT, back: lay, tint: wallTint, tint2, seam: panel });
          continue;
        }
        const holes = [], sec = i % 5;
        const door = (z) => holes.push({ x: z, y: y0, w: 0.9, h: 2.05 });
        if (s > 0 && (sec === STAIR || sec === STAIR + 1)) door(0.45);
        else if (s < 0 && sec !== 0) door(sec % 2 ? -1.35 : -2.6);
        const R = paper(i, s, f), Lp = paper(i - 1, s, f);
        const el = ref[`w${f}:${i}:${s}`] = wallZ(z0, z1, y0, y1, X[i], TI, 1, { front: R[0], tint: R[1], back: Lp[0], tint2: Lp[1], holes });
        if (s > 0 && holes.length) { // дверь квартиры, приоткрыта внутрь
          const inw = sec === STAIR ? -1 : 1, loc = (z, y) => { const q = el.toLocal([X[i], y, z]); return [q[0], q[1]]; };
          const boxes = [[X[i] + inw * (TI / 2 + 0.42), y0 + 1.0, 1.33, 0.82, 1.98, 0.045, L.WOOD, rng.pick([0x5b3a26, 0x6e4a30, 0x7d3b2b, 0x3f4f5a])]];
          boxes.push([X[i], y0 + 1.02, 0.47, TI + 0.03, 2.04, 0.05, L.WOOD, 0xd9d2c4], [X[i], y0 + 1.02, 1.33, TI + 0.03, 2.04, 0.05, L.WOOD, 0xd9d2c4]);
          el.decor.push({ boxes, anchors: [loc(1.42, y0 + 0.6), loc(1.42, y0 + 1.6)], need: 1, kind: 'door' });
        }
      }
    }
    for (let i = 0; i < NB; i++) {
      const st = isStair(i), cx = (X[i] + X[i + 1]) / 2;
      // средняя продольная стена
      const A = paper(i, 1, f), C = paper(i, -1, f);
      wallX(X[i] + TI / 2, X[i + 1] - TI / 2, y0, y1, 0, TI, 1, { front: A[0], tint: A[1], back: C[0], tint2: C[1], holes: st ? [] : [{ x: cx - 0.45 + (i % 2 ? 0.7 : -0.7), y: y0, w: 0.9, h: 2.05 }] });
      // фасады
      const xl = i === 0 ? -TE : X[i], xr = i === NB - 1 ? LEN + TE : X[i + 1];
      for (const face of [1, -1]) {
        if (face > 0 && st) continue;
        const sec = i % 5, z = face * (D + TE / 2);
        const bal = f > 0 && (face > 0 ? sec === 0 || sec === 4 : sec === 1 || sec === 3);
        const holes = bal
          ? [{ x: cx - 1.05, y: y0 + 0.06, w: 0.75, h: 2.14 }, { x: cx - 0.3, y: y0 + 0.85, w: 1.35, h: 1.35 }]
          : [{ x: cx - (st ? 0.6 : 0.8), y: y0 + 0.8, w: st ? 1.2 : 1.6, h: 1.45 }];
        const R = paper(i, face, f);
        const el = wallX(xl + gap, xr - gap, yp0 + gap, yp1 - gap, z, TE, face, { front: EXT, back: R[0], tint: bal && !panel ? accent : wallTint, tint2: R[1], holes, seam: panel });
        const kind = rng() < 0.38 ? 'pvc' : 'wood';
        if (bal) {
          windowAt(el, holes[0].x, holes[0].y, 0.75, 2.14, z, face, 'door');
          windowAt(el, holes[1].x, holes[1].y, 1.35, 1.35, z, face, kind);
          balcony(i, f, face);
        } else windowAt(el, holes[0].x, holes[0].y, holes[0].w, 1.45, z, face, kind);
        if (!bal && !st && rng() < 0.16) { // кондиционер
          const q = el.toLocal([cx + 1.15, y0 + 0.5, z]);
          el.decor.push({ boxes: [[cx + 1.15, y0 + 0.5, z + face * (TE / 2 + 0.17), 0.72, 0.5, 0.28, L.METAL, 0xe8e8e2], [cx + 1.13, y0 + 0.5, z + face * (TE / 2 + 0.315), 0.4, 0.4, 0.012, L.METAL, 0x5c6060]], anchors: [[q[0], q[1]]], need: 1, kind: 'box', name: 'ac' });
        }
        if (!st) { // батарея под окном
          const q = el.toLocal([cx, y0 + 0.42, z]), g = [];
          for (let k = 0; k < 8; k++) g.push([cx - 0.35 + k * 0.1, y0 + 0.42, z - face * (TE / 2 + 0.08), 0.075, 0.5, 0.09, L.METAL, 0xe6e1d2]);
          el.decor.push({ boxes: g, anchors: [[q[0], q[1]]], need: 1, kind: 'box', name: 'radiator' });
        }
      }
      // перекрытия (пол этажа f)
      ref[`f${f}:${i}:-1`] = slab(X[i], X[i + 1], -D, 0, y0, TS, {});
      if (!st) ref[`f${f}:${i}:1`] = slab(X[i], X[i + 1], 0, D, y0, TS, {});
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
    B.add({ kind: 'flight', o: [(x0 + x1) / 2, y0, Z1], u: [0, 0, -1], v: [0, 1, 0], n: [1, 0, 0], t: x1 - x0, w: 0, h: 0, polys, front: L.CONCRETE, back: L.CONCRETE, side: L.CONCRETE, core: L.CORE, dens: 2400, jointK: 2 });
  };
  for (let i = STAIR; i < NB; i += 5) {
    const xa = X[i] + TI / 2, xb = X[i + 1] - TI / 2, z = D + TE / 2, cx = (xa + xb) / 2, wF = (xb - xa - 0.2) / 2;
    const stairTint = i < 5 ? 0x9fc0b0 : 0x9db4c9;
    slab(xa, xb, 0.1, D, 0.1, 0.1, { front: L.CONCRETE, back: L.CONCRETE, tint: 0xb9b2a6 });
    flight(xb - wF, xb, 0.1, BASE - 0.1, 7, -1);
    for (let f = 0; f < floors; f++) {
      const y = yF(f);
      slab(X[i], X[i + 1], 0, Z0, y, TS, { front: L.CONCRETE, tint: 0xb9a99a });
      if (f === floors - 1) break;
      flight(xa, xa + wF, y, H / 2, 9, 1);
      slab(xa, xb, Z1, D, y + H / 2, TS, { front: L.CONCRETE, tint: 0xb9a99a });
      flight(xb - wF, xb, y + H / 2, H / 2, 9, -1);
      // перила
      const g = [], cxr = (xa + xb) / 2;
      for (let k = 0; k <= 8; k++) { const t = k / 8, zz = Z0 + (Z1 - Z0) * t; g.push([cxr - 0.06, y + (H / 2) * t + 0.45, zz, 0.018, 0.9, 0.018, L.METAL, 0x4c5a55]); }
      const el = B.elements[B.elements.length - 3];
      el.decor.push({ boxes: g, anchors: [[Z1 - 2.4, 0.05], [Z1 - 3.6, 0.6]], need: 1, kind: 'rail' });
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
    for (let f = 0; f < floors - 1; f++) {
      const w0 = yl(f) + TS + 0.75;
      const el = wallX(X[i] + gap, X[i + 1] - gap, yl(f) + gap, yl(f + 1) - gap, z, TE, 1, opt({ holes: [{ x: cx - 0.6, y: w0, w: 1.2, h: 1.2 }] }));
      windowAt(el, cx - 0.6, w0, 1.2, 1.2, z, 1, 'stair');
    }
    wallX(X[i] + gap, X[i + 1] - gap, yl(floors - 1) + gap, yF(floors) - TS - gap, z, TE, 1, opt({}));
    // козырёк
    slab(cx - 1.2, cx + 1.2, D + TE, D + TE + 1.25, 2.42 - 0.03, 0.13, { front: L.ROOF, back: L.WHITEWASH, jointK: 9, kind: 'canopy' });
  }
  // --- крыша ---------------------------------------------------------------------------------------------
  const yr = yF(floors);
  for (let i = 0; i < NB; i++) {
    for (const s of [1, -1]) {
      const el = ref[`f${floors}:${i}:${s}`] = slab(X[i], X[i + 1], s > 0 ? 0 : -D, s > 0 ? D : 0, yr, TS, { front: L.ROOF, dens: 2200 });
      const x0 = i === 0 ? -TE : X[i], x1 = i === NB - 1 ? LEN + TE : X[i + 1];
      wallX(x0 + gap, x1 - gap, yr - TS + gap, yr + 0.45, s * (D + TE / 2), TE, s, { front: EXT, back: L.CONCRETE, side: L.METAL, tint: wallTint, seam: panel });
      const cx = (X[i] + X[i + 1]) / 2, z = s * 1.2;
      if (s > 0 && i % 2 === 0) { // вентшахты
        const q = el.toLocal([cx, yr, z]);
        el.decor.push({ boxes: [[cx, yr + 0.55, z, 1.1, 1.1, 0.5, L.REDBRICK, 0xffffff], [cx, yr + 1.13, z, 1.3, 0.07, 0.7, L.CONCRETE, 0xffffff]], anchors: [[q[0], q[1]], [q[0] + 0.3, q[1]]], need: 1, kind: 'box' });
      } else if (s < 0 && i % 3 === 0) { // антенны
        const q = el.toLocal([cx, yr, z]), h = rng.range(2.2, 3.4), g = [[cx, yr + h / 2, z, 0.035, h, 0.035, L.METAL, 0x6d6f70], [cx, yr + h - 0.15, z, 1.3, 0.02, 0.02, L.METAL, 0x8a8d8e]];
        for (let k = 0; k < 7; k++) g.push([cx - 0.6 + k * 0.2, yr + h - 0.15, z, 0.012, 0.012, 0.9 - k * 0.07, L.METAL, 0x8a8d8e]);
        el.decor.push({ boxes: g, anchors: [[q[0], q[1]]], need: 1, kind: 'rail' });
      }
    }
  }
  for (const i of [0, NB]) for (const s of [1, -1]) wallZ(s > 0 ? 0 : -D, s > 0 ? D : 0, yr - TS + gap, yr + 0.45, X[i] + (i ? TE / 2 : -TE / 2), TE, i ? 1 : -1, { front: EXT, back: L.CONCRETE, side: L.METAL, tint: wallTint, seam: panel });

  // --- мебель ----------------------------------------------------------------------------------------------
  for (let f = 0; f < floors; f++) for (let i = 0; i < NB; i++) for (const s of [1, -1]) {
    if (s > 0 && isStair(i)) continue;
    furnish(B, rng, { x0: X[i] + TI / 2, x1: X[i + 1] - TI / 2, y: yF(f), s, D, TI, H, TS, ceil: ref[`f${f + 1}:${i}:${s}`], left: ref[`w${f}:${i}:${s}`], right: ref[`w${f}:${i + 1}:${s}`] });
  }

  B.brick = !panel;
  B.size = { len: LEN, depth: D, height: yr + 0.45, TE, floors, X, BASE, H };
  return B.finalize();
}

// Мебель — простые составные тела. Координаты относительно центра основания. fuel — сколько секунд горит.
const SP = [0x7c2f27, 0x2f4a63, 0x3f5a3a, 0x8a6f3a, 0x5a3550, 0xb7a888, 0x31302e, 0x94503a];
const F = {
  wardrobe: (c) => ({ name: 'wardrobe', fuel: 34, size: [1.5, 2.0, 0.5], m: 90, boxes: [[0, 1, 0, 1.5, 2, 0.48, L.WOOD, c], ...[-0.5, 0, 0.5].map((x) => [x, 1.02, 0.25, 0.47, 1.86, 0.02, L.WOOD, c + 0x0a0806]), ...[-0.3, 0.2, 0.7].map((x) => [x, 1.02, 0.27, 0.02, 0.12, 0.02, L.METAL, 0xb9a66a])] }),
  sofa: (c) => ({ name: 'sofa', fuel: 32, size: [1.9, 0.85, 0.85], m: 55, boxes: [[0, 0.22, 0, 1.9, 0.30, 0.8, L.FABRIC, c], ...[-0.44, 0.44].map((x) => [x, 0.42, 0.06, 0.84, 0.12, 0.66, L.FABRIC, c + 0x0c0a08]), [0, 0.62, -0.32, 1.9, 0.48, 0.18, L.FABRIC, c], [-0.88, 0.45, 0.02, 0.14, 0.4, 0.8, L.WOOD, 0x5b3a26], [0.88, 0.45, 0.02, 0.14, 0.4, 0.8, L.WOOD, 0x5b3a26], [0.5, 0.6, -0.14, 0.4, 0.34, 0.12, L.FABRIC, 0xc9b48a]] }),
  bed: (c) => ({ name: 'bed', fuel: 32, size: [1.5, 0.75, 1.95], m: 60, boxes: [[0, 0.2, 0, 1.45, 0.25, 1.9, L.WOOD, 0x6e4a30], [0, 0.4, 0, 1.4, 0.2, 1.85, L.FABRIC, 0xe6e0d2], [0, 0.49, 0.22, 1.46, 0.05, 1.4, L.FABRIC, c], ...[-0.35, 0.35].map((x) => [x, 0.56, -0.7, 0.6, 0.13, 0.4, L.FABRIC, 0xf0eee6]), [0, 0.45, -0.95, 1.5, 0.85, 0.05, L.WOOD, 0x6e4a30]] }),
  table: () => ({ name: 'table', fuel: 16, size: [1.1, 0.76, 0.7], m: 25, boxes: [[0, 0.74, 0, 1.1, 0.04, 0.7, L.WOOD, 0x9a6a42], ...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [a * 0.48, 0.36, b * 0.28, 0.05, 0.72, 0.05, L.WOOD, 0x7a5030]), [0.1, 0.765, 0.05, 0.22, 0.012, 0.22, L.WHITEWASH, 0xf2f0ea], [-0.25, 0.80, -0.1, 0.07, 0.09, 0.07, L.WHITEWASH, 0xd9e2ea], [0.32, 0.83, -0.12, 0.15, 0.15, 0.15, L.METAL, 0xb0412f]] }),
  chair: (c) => ({ name: 'chair', fuel: 9, size: [0.44, 0.9, 0.44], m: 6, boxes: [[0, 0.45, 0, 0.42, 0.035, 0.42, L.WOOD, c], ...[[-1, -1], [1, -1]].map(([a, b]) => [a * 0.18, 0.45, b * 0.19, 0.035, 0.9, 0.035, L.WOOD, c]), ...[[-1, 1], [1, 1]].map(([a, b]) => [a * 0.18, 0.22, b * 0.18, 0.035, 0.44, 0.035, L.WOOD, c]), [0, 0.82, -0.19, 0.36, 0.12, 0.02, L.WOOD, c], [0, 0.62, -0.19, 0.36, 0.05, 0.018, L.WOOD, c]] }),
  fridge: () => ({ name: 'fridge', metal: true, size: [0.58, 1.45, 0.6], m: 70, boxes: [[0, 0.74, 0, 0.58, 1.42, 0.56, L.METAL, 0xeeeee8], [0.2, 0.9, 0.3, 0.03, 0.35, 0.03, L.METAL, 0x9a9da0], [0, 1.12, 0.285, 0.57, 0.01, 0.01, L.METAL, 0x777777]] }),
  stove: () => ({ name: 'stove', metal: true, size: [0.55, 0.88, 0.58], m: 45, boxes: [[0, 0.44, 0, 0.55, 0.88, 0.56, L.METAL, 0xe8e6de], [0, 0.4, 0.285, 0.42, 0.34, 0.01, L.METAL, 0x22282a], [0, 0.89, 0, 0.5, 0.02, 0.5, L.METAL, 0x2b2b2b], ...[-0.18, -0.06, 0.06, 0.18].map((x) => [x, 0.79, 0.295, 0.04, 0.04, 0.02, L.METAL, 0x222222]), [0.12, 0.98, -0.1, 0.2, 0.15, 0.2, L.METAL, 0x9aa3a6]] }),
  tv: () => ({ name: 'tv', fuel: 15, size: [0.9, 1.0, 0.45], m: 40, boxes: [[0, 0.25, 0, 0.9, 0.5, 0.42, L.WOOD, 0x6b4630], [0, 0.75, 0, 0.62, 0.46, 0.4, L.WOOD, 0x3a2a20], [-0.06, 0.76, 0.205, 0.44, 0.36, 0.012, L.METAL, 0x1b2320], [0.24, 0.84, 0.205, 0.07, 0.16, 0.012, L.METAL, 0x9a968a]] }),
  shelf: (c, rng) => ({ name: 'shelf', fuel: 36, size: [1.1, 1.9, 0.32], m: 75, boxes: [[-0.54, 0.95, 0, 0.025, 1.9, 0.3, L.WOOD, c], [0.54, 0.95, 0, 0.025, 1.9, 0.3, L.WOOD, c], [0, 0.95, -0.145, 1.08, 1.9, 0.012, L.WOOD, c], ...[0.05, 0.45, 0.83, 1.21, 1.59, 1.88].map((y) => [0, y, 0, 1.06, 0.022, 0.29, L.WOOD, c]),
    ...[0.45, 0.83, 1.21, 1.59].flatMap((y) => { const out = []; let x = -0.5; while (x < 0.36) { const w = rng.range(0.05, 0.17), h = rng.range(0.19, 0.28); if (rng() < 0.85) out.push([x + w / 2, y + 0.011 + h / 2, rng.range(-0.02, 0.03), w - 0.006, h, 0.18, L.FABRIC, rng.pick(SP)]); x += w; } return out; }), [0, 0.25, 0.14, 1.04, 0.37, 0.02, L.WOOD, c + 0x080604]] }),
  cabinet: (c) => ({ name: 'cabinet', fuel: 22, size: [0.9, 0.86, 0.5], m: 35, boxes: [[0, 0.41, 0, 0.9, 0.82, 0.48, L.WOOD, c], [0, 0.84, 0, 0.94, 0.03, 0.52, L.WOOD, 0xb9b0a0], ...[-0.225, 0.225].map((x) => [x, 0.42, 0.25, 0.42, 0.74, 0.016, L.WOOD, c + 0x0c0c0c]), [-0.2, 0.90, 0, 0.16, 0.09, 0.16, L.WHITEWASH, 0xe8e4da]] }),
};

function furnish(B, rng, { x0, x1, y, s, D, TI, H, TS, ceil, left, right }) {
  const zi = s * (TI / 2), w = x1 - x0, cx = (x0 + x1) / 2;
  const put = (it, x, z, yaw) => B.props.push({ ...it, pos: [x, y + 0.004, z], yaw });
  const cloth = () => rng.pick([0x7d4038, 0x566b4a, 0x6b5a44, 0x8a7a50, 0x4a5a70, 0x82603f]);
  const wood = () => rng.pick([0x5b3a26, 0x7a5030, 0x8c6239, 0x6a3b2a]);
  const kind = rng.int(3);
  const side = rng() < 0.5 ? -1 : 1, wall = (d) => (side < 0 ? x0 + d : x1 - d), far = (d) => (side < 0 ? x1 - d : x0 + d), yawIn = side < 0 ? Math.PI / 2 : -Math.PI / 2;
  const near = side < 0 ? left : right, opp = side < 0 ? right : left;
  /** Повесить на стену el у координаты x: коробки даны в мировых осях дома. */
  const hang = (el, boxes, p, o) => { if (!el) return; const q = el.toLocal(p); el.decor.push({ boxes, anchors: [[q[0], q[1]]], need: 1, ...o }); };
  if (kind === 0) { // зал
    put(F.sofa(cloth()), wall(0.47), s * 4.1, yawIn);
    put(F.tv(), far(0.27), s * 4.2, -yawIn);
    if (rng() < 0.7) put(F.shelf(wood(), rng), far(0.2), s * 5.35, -yawIn);
    if (w > 2.6) { put(F.table(), cx, s * 5.2, 0); put(F.chair(wood()), cx - 0.2, s * 4.62, s > 0 ? 0 : Math.PI); }
    if (rng() < 0.75) hang(near, [[wall(0.012), y + 1.72, s * 4.1, 0.012, 1.15, 1.75, L.CARPET, 0xffffff, 1]], [wall(0), y + 1.9, s * 4.1], { kind: 'cloth', name: 'carpet' });
  } else if (kind === 1) { // спальня
    put(F.bed(cloth()), wall(0.8), s * 4.6, s > 0 ? 0 : Math.PI);
    put(F.wardrobe(wood()), far(0.3), s * 3.9, -yawIn);
    if (rng() < 0.6) put(F.shelf(wood(), rng), far(0.2), s * 5.3, -yawIn); else put(F.chair(wood()), far(0.35), s * 5.3, -yawIn);
    if (rng() < 0.7) hang(near, [[wall(0.015), y + 1.6, s * 4.9, 0.025, 0.42, 0.56, L.WOOD, 0x7a5a34], [wall(0.03), y + 1.6, s * 4.9, 0.006, 0.34, 0.48, L.WHITEWASH, rng.pick([0x9fb4a0, 0xa9b9c6, 0xc2a98a])]], [wall(0), y + 1.6, s * 4.9], { kind: 'cloth', name: 'picture' });
  } else { // кухня
    put(F.fridge(), wall(0.35), s * 5.5, yawIn);
    put(F.stove(), wall(0.33), s * 4.6, yawIn);
    put(F.cabinet(rng.pick([0xcfc8b4, 0xa9b7a8, 0xb98f5a])), wall(0.28), s * 3.75, yawIn);
    put(F.table(), far(0.42), s * 4.7, Math.PI / 2);
    for (const z of [4.0, 5.45]) if (rng() < 0.8) put(F.chair(wood()), far(0.45), s * z, (z < 4.5 ? 0 : Math.PI) + (s > 0 ? 0 : Math.PI));
    const c = rng.pick([0xd6cfba, 0xb4c0b0, 0xc09a66]), z = s * 3.75;
    hang(near, [[wall(0.16), y + 1.75, z, 0.3, 0.6, 0.9, L.WOOD, c], ...[-0.225, 0.225].map((q) => [wall(0.318), y + 1.75, z + q, 0.014, 0.56, 0.42, L.WOOD, c + 0x080808])], [wall(0), y + 1.75, z], { kind: 'box', name: 'cupboard' });
  }
  if (rng() < 0.55) B.props.push({ // ковёр на полу
    name: 'rug', fuel: 9, size: [1.9, 0.02, 1.3], m: 6, flat: true, boxes: [[0, 0.01, 0, 1.9, 0.016, 1.3, L.CARPET, 0xffffff, 1]], pos: [cx, y + 0.004, zi + s * 2.4], yaw: 0,
  });
  // люстра: шнур, обод и плафоны
  const t = y + H - TS, z = s * 3.1, c = rng.pick([0xf3ead2, 0xe9d9b0, 0xdfe6e6]), many = rng() < 0.6;
  hang(ceil, [[cx, t - 0.02, z, 0.11, 0.04, 0.11, L.METAL, 0x8d7a4a], [cx, t - 0.2, z, 0.014, 0.36, 0.014, L.METAL, 0x6d6142], ...(many
    ? [[cx, t - 0.38, z, 0.5, 0.018, 0.018, L.METAL, 0x8d7a4a], [cx, t - 0.38, z, 0.018, 0.018, 0.5, L.METAL, 0x8d7a4a], ...[[-0.24, 0], [0.24, 0], [0, -0.24], [0, 0.24]].map(([a, b]) => [cx + a, t - 0.45, z + b, 0.11, 0.12, 0.11, L.WHITEWASH, c])]
    : [[cx, t - 0.45, z, 0.28, 0.17, 0.28, L.WHITEWASH, c]])], [cx, t, z], { kind: 'box', name: 'lamp' });
  // розетка и выключатель
  hang(opp, [[far(0.008), y + 1.35, s * 2.55, 0.016, 0.085, 0.085, L.WHITEWASH, 0xf1ede2], [far(0.008), y + 0.3, s * 3.2, 0.016, 0.08, 0.15, L.WHITEWASH, 0xf1ede2]], [far(0), y + 1.0, s * 2.8], { kind: 'cloth', name: 'socket' });
}
