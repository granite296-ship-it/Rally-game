// Невысокая застройка: магазины, контора, цеха, гаражи, частные дома и кирпичная труба.
// Всё собрано из тех же панелей и плит, что и девятиэтажки, поэтому рушится по тем же правилам.
// Оси дома: x — вдоль фасада, y — вверх, +z — лицевая сторона.

import { Building } from '../destruction/Structure.js';
import { L } from './layers.js';
import { F } from './flats.js';
import { COTTAGES, FACTORY, GARAGES, SHOPS } from './plan.js';

export const BRICK = { core: L.BRICKCORE, reinf: false, dens: 1800, side: L.CONCRETE, front: L.SILICATE, back: L.WHITEWASH, tint: 0xf1ead8, tint2: 0xe9e6da };
const BETON = { core: L.CORE, reinf: true, dens: 2400, side: L.CONCRETE, front: L.CONCRETE, back: L.CONCRETE, tint: 0xd6d2c6, tint2: 0xc8c6be };
export const WOODEN = { core: L.WOOD, reinf: false, dens: 700, side: L.WOOD, front: L.WOOD, back: L.WOOD };
const SHEET = { soft: true, reinf: false, dens: 1500, core: L.METAL, side: L.METAL, front: L.METAL, back: L.METAL, t: 0.05, kind: 'gate' };
const GOODS = [0xc04030, 0xe0c040, 0x3f78b0, 0x5f9a4a, 0xe8e4d8, 0xd87a2a, 0x8a3f7a, 0x2f6a6a];

/** Конструктор: стены вдоль x и z, плиты, окна, двери и вывески в координатах дома. */
export class Kit {
  constructor({ x, z, yaw, len, depth, name, kind, seed = 1, skin }) {
    const B = this.B = new Building({ name, seed, yaw, pos: [x - (len / 2) * Math.cos(yaw), 0, z + (len / 2) * Math.sin(yaw)] }); B.signs = []; B.small = true; B.kind = kind; this.R = B.rng; this.skin = skin; this.len = len; this.D = depth;
  }
  /** Стена вдоль x, face — куда лицом по z. Проёмы — в координатах дома. */
  wx(x0, x1, y0, y1, z, t, face, { holes = [], ...o } = {}) { return this.B.add({ kind: 'wall', o: face > 0 ? [x0, y0, z] : [x1, y0, z], u: [face, 0, 0], v: [0, 1, 0], n: [0, 0, face], t, w: x1 - x0, h: y1 - y0, ...this.skin, ...o, holes: holes.map(([x, y, w, h]) => ({ x: face > 0 ? x - x0 : x1 - x - w, y: y - y0, w, h })) }); }
  /** Стена вдоль z, face — куда лицом по x. Проём: [z, y, ширина, высота]. */
  wz(z0, z1, y0, y1, x, t, face, { holes = [], ...o } = {}) { return this.B.add({ kind: 'wall', o: face > 0 ? [x, y0, z1] : [x, y0, z0], u: [0, 0, -face], v: [0, 1, 0], n: [face, 0, 0], t, w: z1 - z0, h: y1 - y0, ...this.skin, ...o, holes: holes.map(([z, y, w, h]) => ({ x: face > 0 ? z1 - z - w : z - z0, y: y - y0, w, h })) }); }
  slab(x0, x1, z0, z1, top, t, o) { return this.B.add({ kind: 'slab', o: [x0, top - t / 2, z1], u: [1, 0, 0], v: [0, 0, -1], n: [0, 1, 0], t, w: x1 - x0, h: z1 - z0, core: L.CORE, side: L.CONCRETE, reinf: true, dens: 2200, front: L.CONCRETE, back: L.WHITEWASH, ...o }); }
  loc(el, p) { const q = el.toLocal(p); return [q[0], q[1]]; }

  /** Окно в проёме: рама nx на ny и стёкла. along — вдоль какой оси идёт стена, p — её плоскость. */
  win(el, along, [a, y, w, h], p, nx = 2, ny = 1, tint = 0xe6e2d6, { lay = L.WOOD, f = 0.06, trim = 0, face = 1, t = 0.25, skip = null } = {}) {
    const X = along === 'x', bx = (u, v, su, sv, d = 0.07, c = tint, off = 0) => (X ? [u, v, p + off, su, sv, d, lay, c] : [p + off, v, u, d, sv, su, lay, c]), boxes = [];
    for (let i = 0; i <= nx; i++) boxes.push(bx(a + f / 2 + ((w - f) * i) / nx, y + h / 2, f, h)); for (let j = 0; j <= ny; j++) boxes.push(bx(a + w / 2, y + f / 2 + ((h - f) * j) / ny, w, f));
    if (trim) { const o = face * (t / 2 + 0.02); boxes.push(bx(a - 0.07, y + h / 2, 0.14, h + 0.1, 0.04, trim, o), bx(a + w + 0.07, y + h / 2, 0.14, h + 0.1, 0.04, trim, o), bx(a + w / 2, y + h + 0.13, w + 0.42, 0.26, 0.05, trim, o), bx(a + w / 2, y - 0.07, w + 0.36, 0.14, 0.06, trim, o)); }
    const P = (u, v) => this.loc(el, X ? [u, v, p] : [p, v, u]), d = { boxes, anchors: [P(a - 0.06, y + h * 0.4), P(a + w + 0.06, y + h * 0.4), P(a + w * 0.4, y - 0.06), P(a + w * 0.6, y + h + 0.06)], need: 2, kind: 'window' }; el.decor.push(d);
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { if (skip?.(i, j)) continue; const u = a + f / 2 + ((w - f) * (i + 0.5)) / nx, v = y + f / 2 + ((h - f) * (j + 0.5)) / ny; el.glass.push({ c: X ? [u, v, p] : [p, v, u], w: (w - f) / nx - f, h: (h - f) / ny - f, axis: X ? 'z' : 'x', decor: d }); }
    return d;
  }
  /** Распахнутая дверь с коробкой. */
  door(el, along, [a, y, w, h], p, t, inw, c, lay = L.WOOD, fr = 0xd9d2c4) {
    const X = along === 'x', b = (u, v, o, su, sv, so, q, l = lay) => (X ? [u, v, o, su, sv, so, l, q] : [o, v, u, so, sv, su, l, q]), P = (v) => this.loc(el, X ? [a - 0.08, v, p] : [p, v, a - 0.08]);
    el.decor.push({ boxes: [b(a + 0.03, y + h / 2 - 0.02, p + inw * (t / 2 + w / 2), 0.05, h - 0.08, w - 0.08, c), b(a + 0.025, y + h / 2, p, 0.05, h, t + 0.03, fr), b(a + w - 0.025, y + h / 2, p, 0.05, h, t + 0.03, fr), b(a + w / 2, y + h - 0.025, p, w, 0.05, t + 0.03, fr)], anchors: [P(y + 0.6), P(y + 1.6)], need: 1, kind: 'door' });
  }
  /** Вывеска: короб на стене и надпись на нём. */
  sign(el, text, bg, c, w, h, neon = true) { const d = { boxes: [[c[0], c[1], c[2] - 0.05, w + 0.1, h + 0.1, 0.1, L.METAL, 0x4a4d50]], anchors: [this.loc(el, [c[0] - w * 0.3, c[1], el.o[2]]), this.loc(el, [c[0] + w * 0.3, c[1], el.o[2]])], need: 1, kind: 'rail' }; el.decor.push(d); this.B.signs.push({ text, bg, c: [c[0], c[1], c[2] + 0.006], w, h, d, neon }); }
  deco(el, boxes, at, o = {}) { el.decor.push({ boxes, anchors: at.map((p) => this.loc(el, p)), need: 1, kind: 'rail', ...o }); }
  put(it, x, y, z, yaw = 0) { this.B.props.push({ ...it, pos: [x, y + 0.004, z], yaw }); }

  /** Якорь мог попасть в проём: такие выкинуть. */
  anchor() { for (const el of this.B.elements) for (const d of el.decor) { const A = d.anchors.filter(([x, y]) => el.locate(x, y)); if (!A.length) { const c = [...el.cells][0]; A.push([c.cx, c.cy]); } d.anchors = A; d.need = Math.min(d.need, A.length); } }

  done({ height, roof = height, TE = 0.25, floors = 1 }) {
    const B = this.B; this.anchor();
    B.brick = !this.skin.reinf; B.size = { len: this.len, depth: this.D, height, roof, TE, floors }; return B.finalize();
  }
}

// ---------------------------------------------------------------- вещи
/** Котельная: генератор на раме, котёл с горелкой и щит с приборами. */
export const generator = () => ({ name: 'generator', metal: true, size: [2.5, 1.5, 1.05], m: 420, boxes: [[0, 0.1, 0, 2.5, 0.16, 1, L.METAL, 0x3a3e40], [-0.45, 0.72, 0, 1.25, 0.95, 0.7, L.METAL, 0x3f6a4a], [-0.45, 1.24, 0, 1, 0.14, 0.5, L.METAL, 0x2c4a36], [0.62, 0.66, 0, 0.8, 0.78, 0.78, L.METAL, 0xb8742a], [1.1, 0.66, 0, 0.18, 0.5, 0.5, L.METAL, 0x55595a], [-1.14, 0.7, 0, 0.1, 0.9, 0.84, L.METAL, 0x22262a], [-0.2, 1.4, 0.2, 0.9, 0.12, 0.12, L.METAL, 0x6a5a50], ...[-0.8, -0.45, -0.1].map((x) => [x, 0.75, 0.38, 0.2, 0.3, 0.08, L.METAL, 0x24282a]), [0.62, 1.16, 0, 0.5, 0.3, 0.4, L.METAL, 0xc8ccca]] });
export const boiler = () => ({ name: 'boiler', metal: true, size: [1.5, 2.2, 1.6], m: 480, boxes: [[0, 0.12, 0, 1.4, 0.2, 1.4, L.CONCRETE, 0x9a968c], [0, 1.12, 0, 1.06, 1.8, 1.44, L.METAL, 0x5f87a6], [0, 1.12, 0, 1.44, 1.8, 1.06, L.METAL, 0x5f87a6], [0, 1.12, 0, 1.28, 1.9, 1.28, L.METAL, 0x557a96], [0, 0.72, 0.78, 0.5, 0.5, 0.14, L.METAL, 0x2a2e30], [0, 1.5, 0.75, 0.24, 0.24, 0.08, L.WHITEWASH, 0xf0f0ea], [0.4, 2.12, 0, 0.16, 0.3, 0.16, L.METAL, 0xb03428], [-0.4, 2.12, 0, 0.16, 0.3, 0.16, L.METAL, 0x3f74a8]] });
export const board = () => ({ name: 'board', metal: true, size: [1.1, 1.9, 0.45], m: 110, boxes: [[0, 0.95, 0, 1.1, 1.9, 0.42, L.METAL, 0xa8b0ac], [-0.27, 0.95, 0.22, 0.5, 1.7, 0.02, L.METAL, 0x9aa29e], [0.27, 0.95, 0.22, 0.5, 1.7, 0.02, L.METAL, 0x9aa29e], ...[0xb03428, 0x3f8a4a, 0xd8a826].map((c, i) => [-0.35 + i * 0.16, 1.5, 0.24, 0.07, 0.07, 0.03, L.METAL, c]), [0.27, 1.45, 0.24, 0.3, 0.2, 0.02, L.WHITEWASH, 0xe8e8e0]] });
/** Стеллаж с товаром. */
export const rack = (R, w, h = 1.7) => { const b = [[-w / 2, h / 2, 0, 0.04, h, 0.5, L.METAL, 0xd8dad8], [w / 2, h / 2, 0, 0.04, h, 0.5, L.METAL, 0xd8dad8], [0, h / 2, 0, w, h, 0.02, L.METAL, 0xc4c8c8]], n = Math.round(h / 0.42); for (let k = 0; k < n; k++) { const y = 0.1 + (k * (h - 0.2)) / (n - 0.4); b.push([0, y, 0, w, 0.03, 0.5, L.METAL, 0xe4e6e4]); for (const s of [-1, 1]) for (let x = -w / 2 + 0.1; x < w / 2 - 0.15;) { const q = R.range(0.16, 0.42), c = R.pick(GOODS); if (R() < 0.9) b.push([x + q / 2, y + 0.14, s * 0.13, q - 0.02, R.range(0.17, 0.27), 0.2, L.WHITEWASH, c]); x += q; } } return { name: 'goods', fuel: 30, size: [w, h, 0.5], m: 60 * w, boxes: b }; };
export const cooler = () => ({ name: 'fridge', metal: true, size: [1.2, 2, 0.7], m: 110, boxes: [[0, 1, -0.3, 1.2, 2, 0.1, L.METAL, 0xe8eaea], [0, 0.15, 0, 1.2, 0.3, 0.7, L.METAL, 0xd0d4d6], [0, 1.9, 0, 1.2, 0.2, 0.7, L.METAL, 0xb02a24], [-0.57, 1, 0, 0.06, 1.7, 0.7, L.METAL, 0xe8eaea], [0.57, 1, 0, 0.06, 1.7, 0.7, L.METAL, 0xe8eaea], ...[0.6, 1, 1.4].flatMap((y) => [[0, y, 0, 1.08, 0.02, 0.5, L.METAL, 0xd8dcdc], ...[-0.4, -0.2, 0, 0.2, 0.4].map((x, i) => [x, y + 0.14, 0.05, 0.1, 0.26, 0.1, L.WHITEWASH, GOODS[(i + Math.round(y * 5)) % 8]])])] });
export const till = () => ({ name: 'cabinet', fuel: 20, size: [1.8, 1.1, 0.6], m: 70, boxes: [[0, 0.45, 0, 1.8, 0.9, 0.6, L.WOOD, 0xb8a078], [0, 0.92, 0, 1.86, 0.04, 0.66, L.WHITEWASH, 0xd0d2d2], [0.5, 1.08, 0, 0.36, 0.28, 0.34, L.METAL, 0x35393c], [0.5, 1.3, -0.1, 0.3, 0.2, 0.04, L.METAL, 0x1c2022]] });
export const crate = (R) => { const s = R.range(0.7, 1.15), c = R.pick([0xa8825a, 0x8c6a46, 0xb8976a]); return { name: 'crate', fuel: 26, size: [s, s, s], m: 90 * s, boxes: [[0, s / 2, 0, s - 0.06, s - 0.06, s - 0.06, L.WOOD, c], ...[-1, 1].flatMap((k) => [0.08, s - 0.08].flatMap((y) => [[0, y, (k * (s - 0.03)) / 2, s, 0.12, 0.03, L.WOOD, c - 0x141008], [(k * (s - 0.03)) / 2, y, 0, 0.03, 0.12, s, L.WOOD, c - 0x141008]]))] }; };
const lathe = (c) => ({ name: 'machine', metal: true, size: [2.4, 1.5, 1], m: 900, boxes: [[0, 0.35, 0, 2.3, 0.7, 0.8, L.METAL, c], [-0.85, 1, 0, 0.6, 0.7, 0.85, L.METAL, c], [0.2, 0.78, 0, 1.6, 0.16, 0.5, L.METAL, 0x8a8e8e], [0.85, 1, 0, 0.3, 0.4, 0.4, L.METAL, c], [-0.45, 1.05, 0, 0.18, 0.34, 0.34, L.METAL, 0xa8acac], [-0.85, 1.38, 0.3, 0.3, 0.14, 0.2, L.METAL, 0x2c3032]] });
const press = (c) => ({ name: 'machine', metal: true, size: [1.5, 2.9, 1.3], m: 1700, boxes: [[0, 0.5, 0, 1.5, 1, 1.3, L.METAL, c], [-0.58, 1.7, 0, 0.3, 1.5, 1, L.METAL, c], [0.58, 1.7, 0, 0.3, 1.5, 1, L.METAL, c], [0, 2.55, 0, 1.5, 0.7, 1.2, L.METAL, c], [0, 1.95, 0, 0.6, 0.6, 0.6, L.METAL, 0x9a9e9e], [0.5, 1.25, 0.56, 0.3, 0.4, 0.14, L.METAL, 0xc8b020]] });
const drum = (c) => ({ name: 'drum', metal: true, size: [0.58, 0.88, 0.58], m: 60, boxes: [0, 0.785].map((a) => a).flatMap((a) => (a ? [[0, 0.44, 0, 0.42, 0.88, 0.56, L.METAL, c]] : [[0, 0.44, 0, 0.56, 0.88, 0.42, L.METAL, c]])).concat([[0, 0.3, 0, 0.58, 0.04, 0.45, L.METAL, c], [0, 0.6, 0, 0.58, 0.04, 0.45, L.METAL, c]]) });
export const desk = () => ({ name: 'table', fuel: 18, size: [1.4, 0.76, 0.7], m: 35, boxes: [[0, 0.74, 0, 1.4, 0.04, 0.7, L.WOOD, 0xa47a50], [-0.5, 0.36, 0, 0.36, 0.72, 0.62, L.WOOD, 0x8c6440], [0.66, 0.36, 0, 0.04, 0.72, 0.62, L.WOOD, 0x8c6440], [0.15, 0.98, -0.12, 0.5, 0.36, 0.05, L.METAL, 0x1d2224], [0.15, 0.79, -0.12, 0.2, 0.06, 0.16, L.METAL, 0x2a2e30]] });

// ---------------------------------------------------------------- магазин и контора
function shop([x, z, yaw, n, text, bg, wall], i) {
  const len = n * 5, D = 4.5, H = 3.5, T = 0.25, K = new Kit({ x, z, yaw, len, depth: D, name: text, kind: `shop${n}`, seed: 40 + i, skin: { ...BRICK, tint: wall } }), R = K.R, door = n >> 1, band = parseInt(bg.slice(1), 16), fr = R() < 0.5 ? 0xe8e8e4 : 0x3c4246;
  K.slab(0, len, -D, D, 0.12, 0.12, { front: L.MOSAIC, tint: 0xd8d4c8 });
  for (const e of [0, 1]) for (const s of [-1, 1]) K.wz(s < 0 ? -D : -1.9, s < 0 ? -1.9 : D, 0, H + 0.95, e ? len + T / 2 : -T / 2, T, e ? 1 : -1);
  for (let k = 0; k < n; k++) {
    const a = k * 5, b = a + 5, x0 = k ? a : -T, x1 = k === n - 1 ? b + T : b, hole = k === door ? [[a + 0.5, 0.45, 2.1, 2.5], [a + 2.9, 0.12, 1.5, 2.83]] : [[a + 0.4, 0.45, 4.2, 2.5]];
    const f = K.wx(x0, x1, 0, H, D + T / 2, T, 1, { holes: hole }); K.win(f, 'x', hole[0], D + T / 2, k === door ? 1 : 2, 1, fr, { lay: L.METAL, f: 0.08 });
    if (k === door) { K.win(f, 'x', [a + 2.9, 2.35, 1.5, 0.6], D + T / 2, 1, 1, fr, { lay: L.METAL, f: 0.08 }); K.door(f, 'x', [a + 2.9, 0.12, 0.75, 2.2], D + T / 2, T, -1, 0x5a5f62, L.METAL, fr); K.deco(f, [[a + 3.65, 3.05, D + 0.95, 2.6, 0.09, 1.5, L.METAL, band], [a + 2.5, 3.3, D + 0.9, 0.03, 0.6, 1.3, L.METAL, 0x555a5c], [a + 4.8, 3.3, D + 0.9, 0.03, 0.6, 1.3, L.METAL, 0x555a5c]], [[a + 2.6, 3.2, D], [a + 4.7, 3.2, D]]); }
    const back = K.wx(x0, x1, 0, H, -D - T / 2, T, -1, { holes: k % 2 ? [[a + 1.7, 2.1, 1.6, 0.8]] : [] }); if (k % 2) K.win(back, 'x', [a + 1.7, 2.1, 1.6, 0.8], -D - T / 2, 2);
    const gate = k === door ? [[a + 1.9, 0.12, 1, 2.1]] : [], mid = K.wx(a, b, 0.12, H, -1.9, 0.14, 1, { holes: gate, front: L.WHITEWASH, tint: 0xdfe3e0 }); if (gate.length) K.door(mid, 'x', gate[0], -1.9, 0.14, -1, 0xd6d2c6);
    K.slab(a, b, -D, -1.9, H + 0.2, 0.2, { front: L.ROOF }); K.slab(a, b, -1.9, D, H + 0.2, 0.2, { front: L.ROOF });
    K.wx(x0, x1, H + 0.001, H + 0.95, D + T / 2, T, 1, { front: L.SHEET, tint: band, side: L.METAL }); K.wx(x0, x1, H + 0.001, H + 0.65, -D - T / 2, T, -1, { side: L.METAL });
  }
  const top = K.B.elements.filter((e) => e.o[2] > D && e.lo[1] > 3); for (let k = 0; k < n; k += 3) { const m = Math.min(n - 1, k + 1); if (k && k === n - 1) break; K.sign(top[m], text, bg, [m * 5 + 2.5, H + 0.5, D + T + 0.1], 4.9, 0.72); }
  for (let a = 1.6; a < len - 1.4; a += 2.6) { if (Math.abs(a - door * 5 - 3.6) < 1.7) continue; K.put(rack(R, 1.9), a, 0.12, R() < 0.5 ? 0.3 : 0.6, 0); if (len > 16) K.put(rack(R, 1.9), a, 0.12, 2.1, 0); }
  for (let a = 1; a < len - 1; a += 1.35) if (R() < 0.75 && Math.abs(a - door * 5 - 2.4) > 1.3) K.put(R() < 0.6 ? cooler() : rack(R, 1.1, 1.9), a, 0.12, -1.42, 0);
  K.put(till(), door * 5 + 1.2, 0.12, 3, Math.PI / 2); for (let a = 1; a < len; a += 2.2) if (R() < 0.7) K.put(crate(R), a, 0.12, -3.4 + R() * 0.6, R() * 0.4);
  return K.done({ height: H + 1, roof: H + 0.95 });
}

function office([x, z, yaw, n]) {
  const len = n * 5, D = 4.5, H = 3.05, T = 0.3, fl = 2, K = new Kit({ x, z, yaw, len, depth: D, name: 'Контора', kind: `office${n}`, seed: 61, skin: { ...BRICK, tint: 0xe6d9c0 } }), R = K.R, door = 1;
  K.slab(0, len, -D, D, 0.15, 0.15, { front: L.PARQUET });
  for (let f = 0; f < fl; f++) {
    const y0 = f * H, y1 = y0 + H - 0.2, fy = f ? y0 : 0.15, top = f === fl - 1 ? 0.5 : 0;
    for (const e of [0, 1]) for (const s of [-1, 1]) K.wz(s < 0 ? -D : 0, s < 0 ? 0 : D, f ? y0 - 0.2 : 0, y1 + (top && 0.7), e ? len + T / 2 : -T / 2, T, e ? 1 : -1);
    for (let k = 0; k < n; k++) {
      const a = k * 5, b = a + 5, x0 = k ? a : -T, x1 = k === n - 1 ? b + T : b;
      for (const s of [1, -1]) { const ent = s > 0 && k === door && !f, H2 = ent ? [[a + 0.5, fy + 0.85, 1.5, 1.5], [a + 2.9, 0.15, 1.1, 2.15]] : [[a + 0.5, fy + 0.85, 1.5, 1.5], [a + 3, fy + 0.85, 1.5, 1.5]], w = K.wx(x0, x1, f ? y0 - 0.2 : 0, y1 + (top && 0.7), s * (D + T / 2), T, s, { holes: H2 }); K.win(w, 'x', H2[0], s * (D + T / 2)); if (!ent) K.win(w, 'x', H2[1], s * (D + T / 2)); else { K.door(w, 'x', H2[1], D + T / 2, T, -1, 0x6b4a35); K.deco(w, [[a + 3.45, 2.6, D + 1, 2, 0.1, 1.5, L.CONCRETE, 0xa8a49a], [a + 3.45, 0.08, D + 1, 2, 0.16, 1.4, L.CONCRETE, 0x9b978d]], [[a + 2.7, 2.5, D], [a + 4.2, 2.5, D]]); } }
      const g = [a + 2, fy, 0.9, 2.05], m = K.wx(a, b, f ? y0 : 0.15, y1, 0, 0.2, 1, { holes: [g], front: L.WHITEWASH, tint: 0xcfd9d0 }); K.door(m, 'x', g, 0, 0.2, -1, 0xd6c19a);
      for (const s of [1, -1]) { K.slab(a, b, s > 0 ? 0 : -D, s > 0 ? D : 0, y0 + H, 0.2, { front: f === fl - 1 ? L.ROOF : L.PARQUET }); K.put(desk(), a + 1.3, fy, s * 3.4, s > 0 ? 0 : Math.PI); if (R() < 0.7) K.put(F.shelf(0x9a7a54, R), a + 4, fy, s * 0.35, s > 0 ? 0 : Math.PI); }
      if (k) K.wz(-D, 0, fy, y1, a, 0.12, 1, { front: L.WHITEWASH, soft: true, dens: 1150, tint: 0xe2dccb });
    }
  }
  const e = K.B.elements.find((q) => q.o[2] > D && q.lo[1] > 2 && q.lo[0] > 4); K.sign(e, 'ЗАВОД ЖБИ', '#2c4f6e', [7.5, 2 * H + 0.15, D + T + 0.1], 4.4, 0.6);
  return K.done({ height: 2 * H + 0.6, TE: T, floors: fl });
}

// ---------------------------------------------------------------- цех
function hall({ c: [x, z], yaw, n }, { D, H, kind, name, gates, crane }) {
  const W = 6, len = n * W, T = 0.22, K = new Kit({ x, z, yaw, len, depth: D, name, kind, seed: 70 + n, skin: BETON }), R = K.R, h1 = H * 0.2, h2 = H * 0.6, hc = H - 1.3, steel = 0x6f7f86;
  const side = (k, s) => { const a = k * W, b = a + W, x0 = k ? a : -T, x1 = k === n - 1 ? b + T : b, p = s * (D + T / 2), g = gates.some(([i, q]) => i === k && q === s), seam = { seam: true, tint: 0xdcd8cc };
    if (g) { const q = [a + 1, 0, 4, h2 - 0.6], w = K.wx(x0, x1, 0, h2, p, T, s, { ...seam, holes: [q] }); K.wx(a + 1.01, a + 3, 0.01, h2 - 0.61, p, 0.05, s, { ...SHEET, tint: 0x4f7a6a, tint2: 0x7f8a86 }); K.deco(w, [[a + 5.95, (h2 - 0.6) / 2, p + s * 0.3, 1.9, h2 - 0.7, 0.06, L.METAL, 0x4f7a6a], [a + 3.5, h2 - 0.5, p + s * 0.2, 7, 0.1, 0.12, L.METAL, 0x555a5c]], [[a + 5.4, 1.5, p], [a + 5.4, 3, p]]); }
    else { K.wx(x0, x1, 0, h1, p, T, s, { ...seam, tint: 0xb9b4a6 }); const q = [a + 0.35, h1 + 0.3, 5.3, h2 - h1 - 0.6], w = K.wx(x0, x1, h1, h2, p, T, s, { ...seam, holes: [q] }); K.win(w, 'x', q, p, 5, 2, steel, { lay: L.METAL, f: 0.05, skip: () => R() < 0.07 }); }
    K.wx(x0, x1, h2, H + 0.35, p, T, s, { ...seam, side: L.METAL }); };
  for (let k = 0; k < n; k++) for (const s of [1, -1]) { side(k, s); K.slab(k * W, (k + 1) * W, s > 0 ? 0 : -D, s > 0 ? D : 0, H, 0.25, { front: L.ROOF, back: L.CONCRETE, dens: 1800 }); }
  const beam = []; for (let i = 0; i <= n; i++) { const q = Math.min(len - 0.23, Math.max(0.23, i * W)); for (const s of [1, -1]) K.wx(q - 0.225, q + 0.225, 0, hc, s * (D - 0.235), 0.45, s, { tint: 0xc2beb2 }); beam.push(K.wz(-D, D, hc, H - 0.25, i ? (i === n ? len - 0.16 : q) : 0.16, 0.3, 1, { tint: 0xc2beb2, jointK: 3 })); }
  const q = D / 2; for (const e of [0, 1]) for (let j = 0; j < 4; j++) { const a = -D + j * q, p = e ? len + T / 2 : -T / 2, f = e ? 1 : -1; K.wz(a, a + q, 0, h1, p, T, f, { seam: true, tint: 0xb9b4a6 }); const g = [a + 0.4, h1 + 0.3, q - 0.8, h2 - h1 - 0.6], w = K.wz(a, a + q, h1, h2, p, T, f, { seam: true, holes: [g] }); K.win(w, 'z', g, p, Math.max(2, Math.round(q - 1)), 2, steel, { lay: L.METAL, f: 0.05, skip: () => R() < 0.07 }); K.wz(a, a + q, h2, H + 0.35, p, T, f, { seam: true, side: L.METAL }); }
  for (let i = 1; i < n; i += 2) K.deco(beam[i], [[i * W, hc - 0.5, 0, 0.03, 1, 0.03, L.METAL, 0x444848], [i * W, hc - 1.1, 0, 0.5, 0.3, 0.5, L.METAL, 0x5f6a6c]], [[i * W, hc + 0.2, 0]]); // светильники
  if (crane) for (const i of [3]) K.deco(beam[i], [[i * W, hc - 0.35, 0, 0.7, 0.6, 2 * D - 1.3, L.METAL, 0xd0a020], [i * W, hc - 0.9, 2, 1.2, 0.5, 1.2, L.METAL, 0x4a5052], [i * W, hc - 2.3, 2, 0.04, 2.4, 0.04, L.METAL, 0x2a2a2a], [i * W, hc - 3.5, 2, 0.3, 0.4, 0.14, L.METAL, 0xb03020]], [[i * W, hc + 0.3, -D * 0.5], [i * W, hc + 0.3, D * 0.5]], { need: 1 });
  for (let k = 0; k < n; k++) for (const s of [1, -1]) { const a = k * W + 3; if (gates.some(([i, g]) => i === k && g === s)) continue; if (crane) { K.put(R() < 0.6 ? lathe(R.pick([0x4f7a6a, 0x5a7a8a, 0x7a8a5a])) : press(R.pick([0x4f7a6a, 0x3f6a8a])), a, 0, s * (D - 3.2), R() * 0.1); if (R() < 0.6) K.put(drum(R.pick([0x2f5a8a, 0x8a3a2a, 0x3a3e40])), a + 2, 0, s * (D - 1.4), R()); } else for (const u of [-1.6, 0, 1.6]) { const c = crate(R); K.put(c, a + u, 0, s * (D - 1.6), R() * 0.2); if (R() < 0.5) K.put({ ...crate(R) }, a + u, c.size[1], s * (D - 1.6), R() * 0.2); } }
  return K.done({ height: H + 0.5, roof: H + 0.35, TE: T });
}

// ---------------------------------------------------------------- ряд гаражей
function garages({ c: [x, z], yaw, n }, i) {
  const W = 3.1, len = n * W, D = 3, H = 2.3, T = 0.14, K = new Kit({ x, z, yaw, len, depth: D, name: 'Гаражи', kind: `garage${n}`, seed: 90 + i, skin: { ...BRICK, back: L.SILICATE, tint: 0xe0d6c6, tint2: 0xd8d0c0 } }), R = K.R, pal = [0x5f7f5a, 0x8c4a34, 0x6b7f95, 0x9a8a5a, 0x7a3f33, 0x4f6a72];
  for (let k = 0; k <= n; k++) K.wz(-D, D, 0, H, k ? (k === n ? len - T / 2 : k * W) : T / 2, T, k === n ? 1 : -1);
  for (let k = 0; k < n; k++) {
    const a = k * W, c = R.pick(pal), q = [a + 0.3, 0.02, 2.5, 2.08]; K.wx(a, a + W, 0, H, -D - T / 2, T, -1); const f = K.wx(a, a + W, 0, H, D + T / 2, T, 1, { holes: [q] }); K.slab(a, a + W, -D - T, D + T + 0.15, H + 0.14, 0.14, { front: L.ROOF, back: L.CONCRETE });
    if (R() < 0.8) for (const s of [0, 1]) K.wx(a + 0.31 + s * 1.25, a + 1.54 + s * 1.25, 0.03, 2.08, D + T / 2, 0.05, 1, { ...SHEET, tint: c, tint2: 0x6a6660 }); else K.deco(f, [[a + 0.3, 1.06, D + 0.75, 0.05, 2.04, 1.25, L.METAL, c], [a + 2.8, 1.06, D + 0.75, 0.05, 2.04, 1.25, L.METAL, c]], [[a + 0.15, 1, D], [a + 2.95, 1, D]], { kind: 'door' });
    if (R() < 0.6) K.put(crate(R), a + 0.8, 0, -2.2, R() * 0.5); if (R() < 0.6) K.put(F.shelf(0x7a5a3a, R), a + 2.2, 0, -2.75, 0); if (R() < 0.5) K.put(drum(0x3a4a5a), a + 2.3, 0, -1.6, 0);
  }
  return K.done({ height: H + 0.3, TE: T });
}

// ---------------------------------------------------------------- дом в частном секторе
const IZBA = [
  { front: L.WOOD, back: L.WHITEWASH, core: L.WOOD, side: L.WOOD, dens: 700, tint: 0x7f9a86, tint2: 0xe6dcc4, roof: 0x8a8f90, trim: 0xf0f2f0 },
  { ...BRICK, front: L.REDBRICK, tint: 0xf0e4dc, tint2: 0xe2d8c0, roof: 0x7a3a2c, trim: 0xf0ece0 },
  { front: L.WOOD, back: L.WHITEWASH, core: L.WOOD, side: L.WOOD, dens: 700, tint: 0xb08a5a, tint2: 0xdce2d4, roof: 0x5f7a66, trim: 0x3f78a8 },
  { ...BRICK, tint: 0xefe6cf, tint2: 0xe4dccb, roof: 0x6a7078, trim: 0x4f7a52 },
];
function cottage([x, z, yaw, k], i) {
  const len = 9, D = 3.7, H = 2.95, T = 0.28, up = 2.5, { roof, trim, ...skin } = IZBA[k], K = new Kit({ x, z, yaw, len, depth: D, name: 'Дом', kind: `izba${skin.reinf === false ? 1 : 0}`, seed: 110 + i, skin: { reinf: false, ...skin } }), R = K.R, FL = 0.45, base = { ...BRICK, front: L.CONCRETE, back: L.CONCRETE, tint: 0x9b978d };
  for (const s of [1, -1]) { K.wx(-T, len + T, 0, FL, s * (D + T / 2), T, s, base); K.wz(-D, D, 0, FL, s > 0 ? len + T / 2 : -T / 2, T, s, base); } K.wx(0, len, 0, FL, 0, 0.2, 1, base);
  for (const s of [1, -1]) K.slab(0, len, s > 0 ? 0 : -D, s > 0 ? D : 0, FL, 0.14, { ...WOODEN, front: L.PARQUET, dens: 600 });
  const wy = FL + 0.85, W = 1.15, Q = 1.3, X = [[-T, len / 2], [len / 2, len + T]];
  X.forEach(([a, b], n) => { for (const s of [1, -1]) {
    const ent = s > 0 && n === 1, holes = ent ? [[len / 2 + 0.5, FL, 0.95, 2.05], [len / 2 + 2.3, wy, W, Q]] : [[n ? len / 2 + 0.6 : 0.8, wy, W, Q], [n ? len / 2 + 2.6 : 2.7, wy, W, Q]], w = K.wx(a, b, FL, H, s * (D + T / 2), T, s, { holes });
    holes.forEach((q, j) => { if (ent && !j) K.door(w, 'x', q, D + T / 2, T, -1, 0x6b4a35); else K.win(w, 'x', q, s * (D + T / 2), 2, 1, 0xeeeae0, { trim, face: s, t: T }); });
    if (ent) { const c = len / 2 + 0.98; K.deco(w, [[c, 0.12, D + 1.1, 1.7, 0.24, 1.6, L.WOOD, 0x8c6a46], [c, 0.34, D + 0.9, 1.7, 0.2, 1.2, L.WOOD, 0x8c6a46], [c - 0.8, 1.5, D + 1.75, 0.1, 2.3, 0.1, L.WOOD, trim], [c + 0.8, 1.5, D + 1.75, 0.1, 2.3, 0.1, L.WOOD, trim], [c, 2.68, D + 1.15, 2, 0.08, 1.7, L.SHEET, roof]], [[c - 0.65, 1.6, D], [c + 0.65, 1.6, D]]); }
  } });
  for (const e of [0, 1]) for (const s of [1, -1]) { const g = [s > 0 ? 1.3 : -2.4, wy, W, Q], w = K.wz(s > 0 ? 0 : -D, s > 0 ? D : 0, FL, H, e ? len + T / 2 : -T / 2, T, e ? 1 : -1, { holes: [g] }); K.win(w, 'z', g, e ? len + T / 2 : -T / 2, 2, 1, 0xeeeae0, { trim, face: e ? 1 : -1, t: T }); }
  const gm = [[1.6, FL, 0.9, 2.05], [6.4, FL, 0.9, 2.05]], mid = K.wx(0, len, FL, H, 0, 0.16, 1, { front: L.WALLPAPER_A, tint: 0xf0e4c8, back: L.WALLPAPER_B, tint2: 0xe4ead8, holes: gm }); for (const g of gm) K.door(mid, 'x', g, 0, 0.16, -1, 0xe0d8c4);
  K.wz(0.08, D, FL, H, len / 2 + 0.1, 0.12, 1, { front: L.WHITEWASH, soft: true, tint: 0xdfe6da }); K.wz(-D, -0.08, FL, H, len / 2 - 0.3, 0.12, 1, { back: L.WALLPAPER_B, soft: true, tint: 0xdfe6da });
  for (const s of [1, -1]) for (const [a, b] of [[0, len / 2], [len / 2, len]]) K.slab(a, b, s > 0 ? 0 : -D, s > 0 ? D : 0, H, 0.14, { ...WOODEN, dens: 600, back: L.WHITEWASH, tint2: 0xf0ece2 });
  // двускатная крыша: фронтоны и скаты
  const zb = D + T / 2, cs = zb / Math.hypot(zb, up), sn = up / Math.hypot(zb, up), sl = Math.hypot(zb, up), t = 0.14, y0 = H + t / 2 / cs;
  for (const e of [0, 1]) { const f = e ? 1 : -1, px = e ? len + T / 2 : -T / 2; const g = K.B.add({ kind: 'wall', o: [px, H, f > 0 ? zb : -zb], u: [0, 0, -f], v: [0, 1, 0], n: [f, 0, 0], t: 0.16, w: 2 * zb, h: up, polys: [[0.1, 0, zb, 0, zb, up - 0.05], [zb, 0, 2 * zb - 0.1, 0, zb, up - 0.05]], ...K.skin, holes: [], front: L.WOOD, back: L.WOOD, core: L.WOOD, side: L.WOOD, tint: trim, tint2: 0x9a7a54, dens: 700 }); K.deco(g, [[px + f * 0.1, H + 0.95, 0, 0.05, 0.8, 0.7, L.WOOD, 0xf0ece0], [px + f * 0.13, H + 0.95, 0, 0.02, 0.62, 0.52, L.METAL, 0x1a2024]], [[px, H + 0.95, 0.5]], { kind: 'window' }); }
  for (const s of [1, -1]) for (const [a, b] of [[-0.6, len / 2], [len / 2, len + 0.6]]) { const over = 0.55, el = K.B.add({ kind: 'roof', o: [s > 0 ? a : b, y0 - over * sn, s * (zb + over * cs)], u: [s, 0, 0], v: [0, sn, -s * cs], n: [0, cs, s * sn], t, w: b - a, h: sl + over, holes: [], ...WOODEN, front: L.SHEET, tint: roof, tint2: 0xa08058, side: L.WOOD, dens: 600 }); if (s < 0 && a < 0) { const q = el.toRest(el.w - 2.6, sl * 0.72); K.deco(el, [[q[0], q[1] + 0.5, q[2], 0.55, 1.6, 0.55, L.REDBRICK, 0xffffff], [q[0], q[1] + 1.32, q[2], 0.66, 0.1, 0.66, L.CONCRETE, 0xb0aca0]], [[q[0], q[1], q[2]]], { kind: 'box' }); K.B.vent = { el, p: [q[0], q[1] + 1.5, q[2]] }; } }
  K.put(F.sofa(R.pick([0x7d4038, 0x566b4a, 0x4a5a70])), 1.1, FL, 2.9, Math.PI); K.put(F.tv(), 3.9, FL, 0.45, 0); K.put(F.table(), 3.2, FL, 2.4, 0.1); K.put(F.bed(R.pick([0x8a7a50, 0x4a5a70, 0x82603f])), 1.2, FL, -2.5, Math.PI); K.put(F.wardrobe(0x7a5030), 3.1, FL, -3.3, 0); K.put(F.stove(), 7.9, FL, -0.5, Math.PI); K.put(F.cabinet(0xd8d2c0), 6.2, FL, -3.3, 0); K.put(F.fridge(), 8.5, FL, -3.2, 0); K.put(F.shoes(0x7a5030), 8.3, FL, 0.35, 0);
  return K.done({ height: H + up + 0.3, roof: H, TE: T });
}

// ---------------------------------------------------------------- кирпичная труба котельной
function stack([x, z], i) {
  const r0 = 1.9, N = 8, lv = 6, h = 5, T = 0.36, K = new Kit({ x, z, yaw: 0, len: 2 * r0, depth: r0, name: 'Труба', kind: 'stack', seed: 130 + i, skin: { ...BRICK, front: L.REDBRICK, back: L.BRICKCORE, tint: 0xf4e8e0, tint2: 0x6a5a50 } });
  for (let l = 0; l < lv; l++) { const r = r0 - l * 0.09, w = 2 * r * Math.tan(Math.PI / N), top = l === lv - 1; for (let k = 0; k < N; k++) { const a = (k / N) * 2 * Math.PI, c = Math.cos(a), s = Math.sin(a), u = [-s, 0, c]; K.B.add({ kind: 'wall', o: [r0 + c * r - u[0] * w / 2, l * h, s * r - u[2] * w / 2], u, v: [0, 1, 0], n: [u[1] * 0 - u[2] * 1, 0, u[0]], t: T, w, h, ...K.skin, holes: !l && k === 2 ? [{ x: w / 2 - 0.35, y: 0, w: 0.7, h: 1.3 }] : [], tint: l > 3 ? (l === 4 ? 0xf0f0ea : 0xb84838) : K.skin.tint }); if (k % 2 === 0) { const e = K.B.elements.at(-1); K.deco(e, [[r0 + c * (r + T / 2 + 0.02), l * h + h - 0.12, s * (r + T / 2 + 0.02), 0.06 + Math.abs(s) * w, 0.1, 0.06 + Math.abs(c) * w, L.METAL, 0x4a4644]], [[r0 + c * r, l * h + h - 0.12, s * r]]); } } void top; }
  K.B.vent = { el: K.B.elements.at(-1), p: [r0, lv * h + 0.3, 0], big: true };
  return K.done({ height: lv * h, TE: T });
}

/** Чертежи всей невысокой застройки: имя и функция, которая строит. */
export const HALLS = [
  ...SHOPS.map((s, i) => () => shop(s, i)), ...(FACTORY ? [() => office(FACTORY.office),
  () => hall(FACTORY.hall, { D: 10, H: 9, kind: 'hall', name: 'Цех', gates: [[0, -1], [5, -1]], crane: true }), () => hall(FACTORY.shed, { D: 7, H: 6.4, kind: 'shed', name: 'Склад', gates: [[1, -1], [3, -1]], crane: false })] : []),
  ...GARAGES.map((g, i) => () => garages(g, i)), ...COTTAGES.map((c, i) => () => cottage(c, i)), ...(FACTORY?.chimney || []).map((p, i) => () => stack(p, i)),
];
