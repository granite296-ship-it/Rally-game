// Чертёж девятиэтажки. Координаты здания: x — вдоль фасада, y — вверх, z — в глубину (+z — сторона подъездов).
// Поперечные несущие стены, плиты перекрытий, навесные фасадные панели. На площадке две большие квартиры, между ними лестница, лифт и мусоропровод.
// Со стороны подъезда у каждой прихожая и зал на два окна, назад — кухня, санузел и спальни; комната за лифтом отошла правой. Чётные секции зеркальные.

import { Building } from '../destruction/Structure.js';
import { L } from './layers.js';
import { UNITS, MIX } from './units.js';
import { furnish } from './flats.js';
import { hangDoor } from './doorkit.js';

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
  const near = (i) => (isStair(i) ? i : i - (i % 5) + (i % 5 < 2 ? 0 : 3)); // окна по фасаду, за которыми одна комната: зал занимает два
  const cookAt = (i, f) => (hue(secOf(i), 9, f) & 64 ? 0 : 1); // кухня левой квартиры: в углу или у санузла
  const isKitchen = (i, f) => role(i) === 4 || role(i) === cookAt(i, f);
  const unitOf = (i) => { const r = i % 5, k = role(i); if (r === 2) return null; const h = hue(secOf(i) * 5 + (k < 2 ? 0 : 3), 33, 0); return h % 9 < 5 ? MIX[(h >>> 5) % MIX.length] : null; }; // заведение на первом этаже вместо зала
  const paper = (i, side, f) => {                     // отделка комнаты
    if (side > 0 && !f && unitOf(i)) return [L.WHITEWASH, UNITS[unitOf(i)].wall];
    if (side > 0 && isStair(i)) return [L.PODEZD, i < 5 ? 0xd2f0e0 : 0xd0e4f6];
    const h = hue(side > 0 ? near(i) : i, side, f);
    if (side < 0 && isKitchen(i, f)) return [L.WHITEWASH, [0xd6e4cc, 0xefe0b4, 0xcbdde6, 0xeed3c2, 0xe8e4da][(h >>> 3) % 5]];
    const tints = [0xffffff, 0xffe9c9, 0xd9e8d2, 0xe9d7e2, 0xcfdfea, 0xf0d9b8, 0xe4e0d8];
    return [h & 1 ? L.WALLPAPER_A : L.WALLPAPER_B, tints[(h >>> 3) % tints.length]];
  };

  const rooms = []; B.signs = []; B.doorway = {};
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

  /** Решётка первого этажа: сварная, стоит перед стеклом на рамке, к стене на штырях. */
  const grille = (el, x0, y0, w, h, zc, face) => {
    const z = zc + face * (TE / 2 + 0.05), c = rng.pick([0xe9e7df, 0x3a3f42, 0x6e7a5c, 0xb9bcba]), g = [], bar = (a, b, sx, sy, t = 0.016, turn = 0) => g.push([a, b, z, sx, sy, t, L.METAL, c, 0, 0, 0, turn]), cx = x0 + w / 2, W = w + 0.1, H = h + 0.06, yb = y0 - 0.02, style = rng.int(3);
    bar(cx, yb, W, 0.028, 0.028); bar(cx, yb + H, W, 0.028, 0.028); bar(cx - W / 2, yb + H / 2, 0.028, H, 0.028); bar(cx + W / 2, yb + H / 2, 0.028, H, 0.028);
    if (style === 0) { // солнышко в углу
      for (let i = 1; i < 8; i++) { const a = (i / 8) * Math.PI / 2, l = Math.min(W / Math.max(0.05, Math.cos(a)), H / Math.max(0.05, Math.sin(a))) - 0.34; bar(cx - W / 2 + Math.cos(a) * (0.33 + l / 2), yb + Math.sin(a) * (0.33 + l / 2), l, 0.016, 0.016, [2, a]); }
      for (let i = 0; i < 5; i++) { const a = ((i + 0.5) / 5) * Math.PI / 2; bar(cx - W / 2 + Math.cos(a) * 0.33, yb + Math.sin(a) * 0.33, 0.016, 0.11, 0.016, [2, a]); }
    } else { const n = Math.round(W / 0.14); for (let i = 1; i < n; i++) bar(cx - W / 2 + (W * i) / n, yb + H / 2, 0.016, H); for (const k of style === 1 ? [0.5] : [0.22, 0.78]) bar(cx, yb + H * k, W, 0.022, 0.01); if (style === 2) for (let i = 0; i < n; i++) bar(cx - W / 2 + (W * (i + 0.5)) / n, yb + H / 2, 0.1, 0.1, 0.012, [2, Math.PI / 4]); }
    for (const sx of [-1, 1]) for (const k of [0.15, 0.85]) g.push([cx + sx * W / 2, yb + H * k, z - face * 0.035, 0.02, 0.02, 0.09, L.METAL, c]); // штыри в стену
    const q = (px, py) => { const l = el.toLocal([px, py, zc]); return [l[0], l[1]]; }; el.decor.push({ boxes: g, anchors: [q(x0 - 0.08, y0 + 0.2), q(x0 + w + 0.08, y0 + 0.2), q(x0 - 0.08, y0 + h - 0.2), q(x0 + w + 0.08, y0 + h - 0.2)], need: 2, kind: 'rail', name: 'grille' });
  };

  // --- заведения на первом этаже -----------------------------------------------------------------------
  /** Витрина: рама из металла, n стёкол. */
  const showcase = (el, x0, y0, w, h, z, n, c) => { const f = 0.07, g = []; for (let k = 0; k <= n; k++) g.push([x0 + f / 2 + ((w - f) * k) / n, y0 + h / 2, z, f, h, 0.09, L.METAL, c]); for (const y of [y0 + f / 2, y0 + h - f / 2]) g.push([x0 + w / 2, y, z, w, f, 0.09, L.METAL, c]); g.push([x0 + w / 2, y0 - 0.01, z + TE * 0.36, w + 0.08, 0.025, TE * 0.6, L.METAL, 0xb8bcc0]);
    const q = (a, b) => { const l = el.toLocal([a, b, z]); return [l[0], l[1]]; }, d = { boxes: g, anchors: [q(x0 - 0.06, y0 + h * 0.4), q(x0 + w + 0.06, y0 + h * 0.4), q(x0 + w * 0.4, y0 - 0.06), q(x0 + w * 0.6, y0 + h + 0.06)], need: 2, kind: 'window' }; el.decor.push(d); for (let k = 0; k < n; k++) el.glass.push({ c: [x0 + f / 2 + ((w - f) * (k + 0.5)) / n, y0 + h / 2, z], w: (w - f) / n - f, h: h - 2 * f, axis: 'z', decor: d }); };
  const TONE = (c) => 0xffffff & ((((c >> 16) + 255) >> 1 << 16) | ((((c >> 8) & 255) + 255) >> 1 << 8) | (((c & 255) + 255) >> 1));
  /** Фасад заведения: в крайнем пролёте витрина, в ближнем к подъезду — дверь с крыльцом и узкое окно. */
  const frontage = (i, k, xl, xr, yp0, yp1, y0, z) => {
    const U = UNITS[unitOf(i)], cx = (X[i] + X[i + 1]) / 2, c = rng.pick([0xe4e6e6, 0x3a4044, 0x8a5a3a]), o = { front: L.WHITEWASH, tint: TONE(U.skin), back: L.WHITEWASH, tint2: U.wall, seam: panel }; B.frame ??= c;
    if (k === 0 || k === 4) { const w = Math.min(2.5, X[i + 1] - X[i] - 0.7); showcase(wallX(xl + gap, xr - gap, yp0 + gap, yp1 - gap, z, TE, 1, { ...o, holes: [{ x: cx - w / 2, y: y0 + 0.38, w, h: 1.8 }] }), cx - w / 2, y0 + 0.38, w, 1.8, z, 3, c); return; }
    const s = secOf(i), out = (k === 1 ? -1 : 1) * (s & 1 ? -1 : 1), d0 = cx - out * 0.62 - 0.48, d1 = d0 + 0.96, wx = cx + out * 0.66 - 0.55; // out — куда от подъезда: туда же спускаются ступеньки
    const el = wallX(xl + gap, xr - gap, yp0 + gap, yp1 - gap, z, TE, 1, { ...o, holes: [{ x: d0, y: y0, w: 0.96, h: 2.1 }, { x: wx, y: y0 + 0.38, w: 1.1, h: 1.8 }] }); showcase(el, wx, y0 + 0.38, 1.1, 1.8, z, 1, c); hung(el, 'x', d0, d1, z, y0, TE, -1, out > 0 ? -1 : 1, { kind: 'glass', tint: 0xe6e8e8, trim: c, h: 2.08, ...(rng() < 0.4 ? { open: 0 } : {}) });
    B.doorway[`${s}:${k === 1 ? 0 : 3}`] = [d0, d1];
    // крыльцо: площадка и ступеньки вдоль стены
    const zi = D + TE, zo = zi + 1.3, pa = Math.min(d0 - 0.25, d1 + 0.25), pb = Math.max(d0 - 0.25, d1 + 0.25), top = y0 - 0.02, edge = out > 0 ? pb : pa, rise = top, steps = 6, run = 0.29, polys = [], stone = { front: L.CONCRETE, back: L.CONCRETE, side: L.CONCRETE, core: L.CORE, dens: 2300, tint: 0xb8b2a6, tint2: 0xb8b2a6 };
    slab(pa, pb, zi, zo, top, 0.14, { ...stone, jointK: 9, kind: 'balcony' }); wallX(pa, pb, 0, top - 0.14, zo - 0.06, 0.12, 1, stone); wallZ(zi, zo - 0.12, 0, top - 0.14, out > 0 ? pa + 0.06 : pb - 0.06, 0.12, out > 0 ? -1 : 1, stone);
    for (let n = 0; n < steps; n++) { const u0 = n * run, t = rise * (1 - (n + 1) / (steps + 1)); polys.push([u0, 0, u0 + run, 0, u0 + run, t, u0, t]); } const u = out; B.add({ kind: 'flight', o: [edge, 0, (zi + zo) / 2], u: [u, 0, 0], v: [0, 1, 0], n: [0, 0, u], t: zo - zi - 0.02, w: 0, h: 0, polys, ...stone, jointK: 2 });
    const r = [], m = (x, y, sx, sy, zz = zo - 0.05, sz = 0.035, tilt = 0) => r.push([x, y, zz, sx, sy, sz, L.METAL, 0x50585a, 0, 0, 0, tilt]), l = steps * run, a = Math.atan2(rise * 0.86, l); for (const x of [pa + 0.04, (pa + pb) / 2, pb - 0.04]) m(x, top + 0.48, 0.035, 0.96); m((pa + pb) / 2, top + 0.96, pb - pa, 0.04); m((pa + pb) / 2, top + 0.5, pb - pa, 0.025); const fx = out > 0 ? pa + 0.04 : pb - 0.04; m(fx, top + 0.96, 0.04, 0.04, (zi + zo) / 2, zo - zi - 0.08); m(fx, top + 0.5, 0.025, 0.025, (zi + zo) / 2, zo - zi - 0.08);
    m(edge + u * l / 2, top / 2 + 0.98, Math.hypot(l, rise * 0.86), 0.04, zo - 0.05, 0.035, [2, -u * a]); m(edge + u * (l - 0.04), 0.62, 0.035, 0.98); const q = el.toLocal([cx, y0 + 0.2, z]); el.decor.push({ boxes: r, anchors: [[q[0], q[1]]], need: 1, kind: 'rail' });
    const h = el.toLocal([cx, y0 + 2.3, z]); el.decor.push({ boxes: [[cx - out * 0.2, y0 + 2.34, zi + 0.62, 2.3, 0.07, 1.25, L.METAL, parseInt(U.text[0][1].slice(1), 16), 0, 0, 0, [0, 0.09]], [cx - out * 0.2 - 1.05, y0 + 2.36, zi + 0.6, 0.03, 0.03, 1.2, L.METAL, 0x555a5c], [cx - out * 0.2 + 1.05, y0 + 2.36, zi + 0.6, 0.03, 0.03, 1.2, L.METAL, 0x555a5c]], anchors: [[h[0], h[1]]], need: 1, kind: 'rail' });
  };
  /** Вывеска: короб над козырьком, висит на стене второго этажа. */
  const plateOn = (el, id, cx, y, z) => { const zf = z + TE / 2, q = (x) => { const l = el.toLocal([x, y + 0.14, z]); return [l[0], l[1]]; }, w = Math.min(2.7, 2.6), d = { boxes: [[cx, y + 0.1, zf + 0.06, w + 0.08, 0.62, 0.12, L.METAL, 0x4a4d50]], anchors: [q(cx - 0.8), q(cx + 0.8)], need: 1, kind: 'rail', name: 'sign' }; el.decor.push(d); B.signs.push({ alts: UNITS[id].text, c: [cx, y + 0.1, zf + 0.126], w, h: 0.54, d }); };
  /** Вход в подвал с задней стороны: кирпичный тамбур с железной дверью и скатом из профнастила. */
  const cellar = (i) => {
    const c = X[i], zi = -D - TE, zo = zi - 1.9, w = 0.72, br = { front: L.REDBRICK, back: L.REDBRICK, side: L.REDBRICK, core: L.BRICKCORE, reinf: false, dens: 1800, tint: 0xf0e0d8, tint2: 0xd8c8c0, jointK: 3 };
    for (const k of [-1, 1]) wallZ(zo + 0.14, zi, 0, 1.95, c + k * (w - 0.07), 0.14, k, br); const f = wallX(c - w, c + w, 0, 2.02, zo + 0.07, 0.14, -1, { ...br, holes: [{ x: c - 0.42, y: 0.04, w: 0.84, h: 1.82 }] }); hung(f, 'x', c - 0.42, c + 0.42, zo + 0.07, 0.04, 0.14, -1, 1, { kind: 'iron', h: 1.8, ...(rng() < 0.5 ? { open: 0, lock: true } : {}) });
    slab(c - w - 0.1, c + w + 0.1, zo - 0.2, zi, 2.1, 0.08, { front: L.SHEET, back: L.METAL, side: L.METAL, core: L.METAL, dens: 900, tint: 0x8a9094, jointK: 4, kind: 'balcony' });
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
  const hung = (el, along, lo, hi, p, y0, t, inw, hinge, o) => hangDoor(B, rng, el, { along, a: lo, b: hi, p, y0, t, inw, hinge, ...o });
  /** Дверь квартиры: железная или обитая, каждая третья заперта. */
  const entry = () => ({ kind: rng() < 0.72 ? 'iron' : 'pad', ...(rng() < 0.35 ? { lock: true, open: 0 } : rng() < 0.55 ? { open: 0 } : {}) });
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
        if (s > 0 && (j === 1 || j === 4)) continue; // зал на два окна: стены между ними нет
        const hz = s > 0 ? [null, null, 0.45, 0.45, null, null][j] : [null, -1.5, null, -1.5, -1.5, null][j];
        const R = paper(i, s, f), Lp = paper(i - 1, s, f);
        const el = ref[`w${f}:${i}:${s}`] = wallZ(z0, z1, y0, y1, X[i], TI, 1, { front: R[0], tint: R[1], back: Lp[0], tint2: Lp[1], holes: hz == null ? [] : [{ x: hz, y: y0, w: 0.9, h: 2.05 }] });
        if (hz == null) continue;
        const toCore = k < 3 ? 1 : -1, door = s > 0; // дверь квартиры открывается наружу, на площадку, остальные — в комнаты
        if (door) hung(el, 'z', hz, hz + 0.9, X[i], y0, TI, toCore, 1, entry());
        else if (j !== 3) hung(el, 'z', hz, hz + 0.9, X[i], y0, TI, j === 1 ? (k === 1 ? -1 : 1) : (k === 4 ? 1 : -1), 1, { kind: 'wood' });
      }
    }
    for (let i = 0; i < NB; i++) {
      const st = isStair(i), cx = (X[i] + X[i + 1]) / 2, k = role(i), s = secOf(i), xa = X[i] + TI / 2, xb = X[i + 1] - TI / 2;
      // средняя продольная стена
      const A = paper(i, 1, f), C = paper(i, -1, f);
      const gate = k === 1 ? [span(s, 3.62, 4.52)] : k === 2 ? [span(s, 6.68, 7.58)] : k === 3 ? [span(s, 10.88, 11.78)] : [];
      const i5 = i % 5, ma = i5 === 1 || i5 === 4 ? X[i] : xa, mb = i5 === 0 || i5 === 3 ? X[i + 1] : xb;
      const mid = wallX(ma, mb, y0, y1, 0, TI, 1, { front: A[0], tint: A[1], back: st ? L.CONCRETE : C[0], tint2: st ? 0xffffff : C[1], holes: gate.map(([a, b]) => ({ x: a, y: y0, w: b - a, h: 2.05 })) });
      ref[`m${f}:${i}`] = mid;
      gate.forEach(([a, b]) => {
        if (!st) return hung(mid, 'x', a, b, 0, y0, TI, -1, s & 1 ? 1 : -1, { kind: rng() < 0.3 ? 'glass' : 'wood' });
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
        if (face > 0 && !f && unitOf(i)) { frontage(i, k, xl, xr, yp0, yp1, y0, z); continue; }
        const R = paper(i, face, f);
        const el = wallX(xl + gap, xr - gap, yp0 + gap, yp1 - gap, z, TE, face, { front: EXT, back: R[0], tint: bal && !panel ? accent : wallTint, tint2: R[1], holes, seam: panel });
        if (face > 0 && f === 1 && unitOf(i) && (k === 1 || k === 3)) plateOn(el, unitOf(i), cx, y0 - 0.02, z);
        const kind = rng() < 0.45 ? 'pvc' : 'wood';
        if (bal) {
          windowAt(el, holes[0].x, holes[0].y, 0.75, 2.14, z, face, 'door');
          windowAt(el, holes[1].x, holes[1].y, 1.35, 1.35, z, face, kind);
          balcony(i, f, face);
        } else { windowAt(el, holes[0].x, holes[0].y, holes[0].w, 1.45, z, face, kind); if (!f && rng() < 0.8) grille(el, holes[0].x, holes[0].y, holes[0].w, 1.45, z, face); }
        if (!bal && !st && rng() < 0.18) { // кондиционер
          const q = el.toLocal([cx + 1.15, y0 + 0.5, z]);
          el.decor.push({ boxes: [[cx + 1.15, y0 + 0.5, z + face * (TE / 2 + 0.17), 0.72, 0.5, 0.28, L.METAL, 0xe8e8e2], [cx + 1.13, y0 + 0.5, z + face * (TE / 2 + 0.315), 0.4, 0.4, 0.012, L.METAL, 0x5c6060]], anchors: [[q[0], q[1]]], need: 1, kind: 'box', name: 'ac' });
        }
        const q = el.toLocal([cx, y0 + 0.42, z]), g = []; // батарея под окном
        for (let n = 0; n < 5; n++) g.push([cx - 0.3 + n * 0.15, y0 + 0.42, z - face * (TE / 2 + 0.08), 0.12, 0.5, 0.09, L.METAL, 0xe6e1d2]);
        el.decor.push({ boxes: g, anchors: [[q[0], q[1]]], need: 1, kind: 'box', name: 'radiator' });
      }
      // перекрытия (пол этажа f): под лифтом проём
      if (st) { ref[`f${f}:${i}:-1`] = slab(X[i], X[i + 1], -D, -PIT, y0, TS, {}); const [a, b] = span(s, SHAFT, 9.2); slab(a, b, -PIT, 0, y0, TS, {}); }
      else {
        ref[`f${f}:${i}:-1`] = slab(X[i], X[i + 1], -D, 0, y0, TS, k === 4 || (k === 1 && !cookAt(i, f)) ? {} : k === 1 ? { front: L.MOSAIC, tint: TILE[hue(i, 4, f) % TILE.length] } : {});
        if (i % 5 === 0 || i % 5 === 3) ref[`f${f}:${i}:1`] = ref[`f${f}:${i + 1}:1`] = slab(X[i], X[i + 2], 0, D, y0, TS, !f && unitOf(i) ? { front: UNITS[unitOf(i)].floor[0], tint: UNITS[unitOf(i)].floor[1] } : {}); // над залом плита во всю квартиру: ложится на торец и стену подъезда
      }

      // --- перегородки, санузлы, шахта ---
      const tile = [L.MOSAIC, TILE[hue(i, 3, f) % TILE.length]], flip = s & 1 ? -1 : 1, door = (el, p, o) => hung(el, 'x', p[0], p[1], o.z, y0, o.t ?? 0.08, o.inw, (o.hinge ?? 1) * flip, o);
      const P = (a, b, z, holes, o) => wallX(a, b, y0, y1, z, 0.08, 1, { ...soft, ...o, holes: holes.map((q) => ({ x: q[0], y: y0, w: q[1] - q[0], h: q[2] || 2.05 })) });
      const H0 = hue(near(i), 21, f), key = (r, side) => [s * 5 + (side > 0 ? (r ? (s & 1 ? 0 : 3) : s & 1 ? 3 : 0) : s & 1 ? 4 - r : r), side > 0 ? 1 : 0, f], add = (kind, r, side, x, z, W2, o) => rooms.push({ kind, key: key(r, side), x0: x[0], x1: x[1], z0: z[0], z1: z[1], y: y0, top: y1, out: side, W: W2, ceil: `f${f + 1}:${i}:${side}`, ...o });
      /** Санузел между перегородкой x и поперечной стеной на оси ax. */
      const bath = (x, ax) => {
        const a = x + 0.04, b = ax - TI / 2, px = at(s, x), to = flip, el = wallZ(-WET + 0.04, -TI / 2, y0, y1, px, 0.08, to, { ...soft, front: tile[0], tint: tile[1], back: C[0], tint2: C[1], holes: [{ x: -1.3, y: y0, w: 0.7, h: 2.05 }] });
        hung(el, 'z', -1.3, -0.6, px, y0, 0.08, -to, 1, { kind: 'flush' });
        const [p, q] = span(s, a, b), wall = at(s, b), c = (p + q) / 2, t = (bx, e, ax, az) => { const l = e.toLocal([ax, y0 + 1, az]); e.decor.push({ boxes: bx, anchors: [[l[0], l[1]]], need: 1, kind: 'cloth', name: 'tile' }); };
        t([[c, y0 + 0.9, -TI / 2 - 0.008, q - p, 1.8, 0.014, ...tile]], mid, c, 0); // кафель на несущих стенах
        const far = ref[`w${f}:${s & 1 ? i : i + 1}:-1`]; if (far) t([[wall - to * 0.008, y0 + 0.9, -(WET + TI / 2) / 2, 0.014, 1.8, WET - TI / 2 - 0.05, ...tile]], far, wall, -0.9);
        const fl = ref[`f${f}:${i}:-1`]; if (fl.front !== L.MOSAIC) { const l = fl.toLocal([c, y0, -1]); fl.decor.push({ boxes: [[c, y0 + 0.004, -(WET + TI / 2) / 2 + 0.02, q - p, 0.008, WET - TI / 2 - 0.05, tile[0], tile[1], 0, 'y+']], anchors: [[l[0], l[1]]], need: 1, kind: 'cloth', name: 'tile' }); }
        add('bath', k, -1, [p, q], [-WET + 0.04, -TI / 2], { [to > 0 ? 'w' : 'e']: el, [to > 0 ? 'e' : 'w']: far, s: mid }, { out: 0, keep: [[px - (to < 0 ? 0.55 : 0), px + (to > 0 ? 0.55 : 0), -1.35, -0.55]], sw: null });
      };
      const wl = ref[`w${f}:${i}:-1`], wr = ref[`w${f}:${i + 1}:-1`], fr = (q, z, dp) => [Math.min(...q) - 0.05, Math.max(...q) + 0.05, Math.min(z, z + dp), Math.max(z, z + dp)]; // fr — место у двери
      if (k === 1 || k === 3) { // коридорчик к санузлу и комната за ним
        const dr = k === 1 ? span(s, 3.72, 4.52) : span(s, 9.9, 10.7), cook = isKitchen(i, f), el = P(xa, xb, -WET, [dr], { front: C[0], tint: C[1], back: C[0], tint2: C[1] });
        door(el, dr, { z: -WET, inw: -1, hinge: -1, kind: cook ? 'glass' : 'wood' });
        add(cook ? 'kitchen' : k === 1 ? 'kids' : hue(i, 5, f) & 32 ? 'kids' : 'bed', k, -1, [xa, xb], [-D, -WET - 0.04], { w: wl, e: wr, s: el }, { keep: [fr(dr, -WET, -0.95)], sw: ['s', dr[0] - 0.14 > xa + 0.05 ? dr[0] - 0.14 : dr[1] + 0.14] });
      }
      if (k === 1) bath(4.64, 6.2);
      if (k === 4) { // прихожая кухни, санузел и большая кухня
        const dr = span(s, 12.3, 13.1), el = P(xa, xb, -WET, [dr], { front: tile[0], tint: tile[1], back: C[0], tint2: C[1] }); door(el, dr, { z: -WET, inw: -1, hinge: -1, kind: 'glass' }); bath(13.4, 15.4);
        add('kitchen', k, -1, [xa, xb], [-D, -WET - 0.04], { w: wl, e: wr, s: el }, { keep: [fr(dr, -WET, -0.95)], sw: ['s', at(s, 13.24)] });
      }
      if (k === 0) { const hx = at(s, 3.4) - flip * TI / 2, ck = cookAt(i, f) === 0; add(ck ? 'kitchen' : 'bed', k, -1, [xa, xb], [-D, -TI / 2], { w: wl, e: wr, s: mid }, { keep: [[Math.min(hx, hx - flip * 0.95), Math.max(hx, hx - flip * 0.95), -1.55, -0.55]], sw: [s & 1 ? 'w' : 'e', -1.66] }); }
      if (k === 0 || k === 3) { // прихожая во всю квартиру, за ней зал: стеклянная дверь, широкая арка или вовсе без перегородки
        const a = Math.min(at(s, k ? 9.2 : 0), at(s, k ? 15.4 : 6.2)) + TI / 2, b = Math.max(at(s, k ? 9.2 : 0), at(s, k ? 15.4 : 6.2)) - TI / 2, sty = H0 % 8, op = sty < 2, arch = !op && sty < 5, dr = k ? span(s, arch ? 11.2 : 12.0, arch ? 12.8 : 12.9) : span(s, arch ? 2.6 : 2.5, arch ? 4.2 : 3.4), lo = Math.min(near(i), near(i)), l = s * 5 + (s & 1 ? 4 - (k ? 4 : 1) : k ? 3 : 0);
        if (!f && unitOf(i)) { const gt = k ? span(s, 10.88, 11.78) : span(s, 3.62, 4.52), ex = at(s, k ? 9.2 : 6.2), e = ex < (a + b) / 2; rooms.push({ kind: 'unit', gate: `${s}:${k}`, key: key(k ? 3 : 0, 1), x0: a, x1: b, z0: TI / 2, z1: D, y: y0, top: y1, out: 1, W: { w: ref[`w0:${l}:1`], e: ref[`w0:${l + 2}:1`], n: ref[`m0:${i}`], s: null }, ceil: `f1:${i}:1`, keep: [fr(gt, 0, 0.8), [e ? a : b - 0.9, e ? a + 0.9 : b, 0.3, 1.5]], sw: [e ? 'w' : 'e', 1.62], fit: UNITS[unitOf(i)].fit, ex }); continue; }
        const el = op ? null : P(a, b, WET, [dr], { front: A[0], tint: A[1], back: A[0], tint2: A[1] }); if (el && !arch) door(el, dr, { z: WET, inw: 1, hinge: 1, kind: 'glass' });
        const wa = ref[`w${f}:${l}:1`], wb = ref[`w${f}:${l + 2}:1`], gt = k ? span(s, 10.88, 11.78) : span(s, 3.62, 4.52), ex = at(s, k ? 9.2 : 6.2), side = ex < (a + b) / 2 ? [a, a + 1.0] : [b - 1.0, b], M2 = ref[`m${f}:${i}`];
        add('hall', k ? 3 : 0, 1, [a, b], [op ? 1.1 : WET + 0.04, D], { w: wa, e: wb, n: el }, { keep: op ? [[a, b, 0, 1.15]] : [fr(dr, WET, arch ? 0.5 : 1.0)], sw: el ? ['n', dr[1] + 0.14] : [ex < (a + b) / 2 ? 'w' : 'e', 1.5] });
        add('lobby', k ? 3 : 0, 1, [a, b], [TI / 2, op ? 1.5 : WET - 0.04], { w: wa, e: wb, n: M2, s: el }, { out: 0, keep: [[...side, 0.3, 1.5], fr(gt, 0, 0.9), ...(el ? [fr(dr, WET, -0.7)] : [])], sw: [ex < (a + b) / 2 ? 'w' : 'e', 0.28], ceil: null });
      }
      if (st) {
        const kd = span(s, 8.25, 9.05), el = wallX(xa, xb, y0, y1, -PIT, 0.14, 1, { ...conc, tint: 0xffffff, back: C[0], tint2: C[1], holes: [{ x: kd[0], y: y0, w: 0.8, h: 2.05 }] }); // задняя стена шахты, за ней спальня правой квартиры
        door(el, kd, { z: -PIT, t: 0.14, inw: -1, kind: 'wood' });
        wallZ(-PIT + 0.07, -TI / 2, y0, y1, at(s, SHAFT), 0.12, s & 1 ? -1 : 1, { ...conc, front: L.WALLPAPER_B, tint: 0xe9dcc0 });
        const q = el.toLocal([at(s, 7.1), y0 + 1, -PIT]), g = []; // направляющие и трос
        for (const x of [6.5, 7.75]) g.push([at(s, x), y0 + H / 2 - TS / 2, -PIT + 0.11, 0.06, H, 0.07, L.METAL, 0x55524c]);
        g.push([at(s, 7.13), y0 + H / 2 - TS / 2, -1.1, 0.025, H, 0.025, L.METAL, 0x2b2a28]); el.decor.push({ boxes: g, anchors: [[q[0], q[1]]], need: 1, kind: 'rail', name: 'guide' });
        add('bed', k, -1, [xa, xb], [-D, -PIT - 0.07], { w: wl, e: wr, s: el }, { keep: [fr(kd, -PIT, -0.95)], sw: ['s', at(s, 8.1)] });
      }
    }
  }
  for (let s = 0; s < sections; s++) if (hue(s, 41, 0) % 3) cellar(s * 5 + (hue(s, 42, 0) & 1 ? 1 : 4));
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
      if (f < floors) { const m = ref[`m${f}:${i}`], l = m.toLocal([at(s, 7.9), y + 1.5, 0]); m.decor.push({ boxes: [[at(s, 7.9), y + 1.5, TI / 2 + 0.05, 0.42, 0.6, 0.1, L.METAL, 0x7d8a86], [at(s, 7.9), y + 1.55, TI / 2 + 0.104, 0.3, 0.16, 0.008, L.METAL, 0x20262a]], anchors: [[l[0], l[1]]], need: 1, kind: 'box', name: 'panel', room: [s, 0, f] }); }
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
    hung(g0, 'x', cx - 0.55, cx + 0.55, z, 0.02, TE, 1, -1, { kind: 'street', tint: [0x59422f, 0x3f5a4a, 0x46505a, 0x6a3a2e][(s + floors + (panel ? 0 : 2)) % 4], trim: 0x59422f, open: rng() < 0.5 ? 1.5 : 0 });
    g0.decor.push({ boxes: [[cx + 0.95, 1.55, z + TE / 2 + 0.02, 0.4, 0.55, 0.03, L.WOOD, 0x35506b], [cx + 0.95, 1.55, z + TE / 2 + 0.04, 0.3, 0.42, 0.01, L.WHITEWASH, 0xe6e2d5]], anchors: [q(cx + 0.95, 1.5)], need: 1, kind: 'cloth', name: 'board' });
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
      if (e === out) hung(el, 'z', 0.5, 1.4, X[e], yr, TI, face, 1, { kind: 'iron', tint: 0x59422f, open: rng() < 0.6 ? 1.2 : 0 });
      wallZ(-PIT, 0, yr, yt - TS, X[e], TI, face, cap);
    }
    wallX(X[i] + TI / 2, X[i + 1] - TI / 2, yr, yt - TS, -PIT, TI, -1, cap);
    const mh = span(s, 8.2, 9.05), mw = wallX(xa, xb, yr, yt - TS, 0, TI, 1, { ...conc, front: L.PODEZD, tint: 0xb9c4bc, holes: [{ x: mh[0], y: yr, w: 0.85, h: 2.0 }] });
    hung(mw, 'x', mh[0], mh[1], 0, yr, TI, 1, s & 1 ? 1 : -1, { kind: 'iron', tint: 0x6b4a35, h: 1.97, open: 0 });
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
      const two = s > 0 && (i % 5 === 0 || i % 5 === 3), el = s > 0 && !two ? ref[`f${floors}:${i}:1`] : ref[`f${floors}:${i}:${s}`] = slab(X[i], X[two ? i + 2 : i + 1], s > 0 ? 0 : -D, s > 0 ? D : st ? -PIT : 0, yr, TS, { front: L.ROOF, dens: 2200 });
      if (two) ref[`f${floors}:${i + 1}:1`] = el;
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

  for (const [n, r] of rooms.entries()) { if (n % 10 === 0) yield; furnish(B, rng, { ...r, ...(r.gate ? { keep: [[B.doorway[r.gate][0] - 0.1, B.doorway[r.gate][1] + 0.1, D - 1.5, D], ...r.keep] } : {}), ceil: r.ceil && ref[r.ceil] }); }

  B.seams = []; for (let s = 1; s < sections; s++) B.seams.push(s * SEC);
  B.brick = !panel; B.kind = `${type}:${sections}:${floors}`;
  B.size = { len: LEN, depth: D, height: yr + CAP, roof: yr + 0.45, TE, floors, X, BASE, H };
  yield* B.finalizing(); return B;
}
