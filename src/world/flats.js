// Мебель и техника в квартирах. Каждая вещь собрана из частей: q[10] — метка части (дверца, полка, матрас…).
// boxes — как видно в целой комнате; open() — та же вещь с начинкой: её строим, только когда вещь покалечило (см. destruction/furniture.js).

import { L } from './layers.js';

// Координаты относительно центра основания, +z — лицом в комнату. fuel — сколько секунд горит.
const SP = [0x7c2f27, 0x2f4a63, 0x3f5a3a, 0x8a6f3a, 0x5a3550, 0xb7a888, 0x31302e, 0x94503a], CHROME = 0xc4c8ca, FOAM = 0xe8cf86, MILK = 0xefece4;
const b = (x, y, z, sx, sy, sz, lay, c, shape = 0, tag = 0, tilt = 0) => [x, y, z, sx, sy, sz, lay, c, 0, shape, tag, tilt];
const mul = (c, k) => (Math.min(255, (c >> 16) * k) << 16) | (Math.min(255, ((c >> 8) & 255) * k) << 8) | Math.min(255, (c & 255) * k);
const row = (n, f) => Array.from({ length: n }, (_, i) => f(i)), legs = (w, d, h, t, c, lay = L.WOOD) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([p, q], i) => b(p * w, h / 2, q * d, t, h, t, lay, c, 0, `l${i}`));

/** Ящик с распашными дверцами: снаружи коробка и фасады; внутри стенки, полки и что на них лежит. */
function chest(name, { w, h, d, n, c, front = c, top = null, m, fuel, legs: lg = 0.06, drawers = 0, fill = 0, glass = false, handle = CHROME }) {
  const H = h - lg, y = lg + H / 2, fw = w / n, face = [];
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + (i + 0.5) * fw;
    if (drawers) for (let j = 0; j < drawers; j++) { const q = H / drawers; face.push(b(x, lg + (j + 0.5) * q, d / 2 + 0.008, fw - 0.012, q - 0.012, 0.018, L.WOOD, front, 'z+', `d${i}${j}`), b(x, lg + (j + 0.72) * q, d / 2 + 0.024, Math.min(0.16, fw * 0.4), 0.014, 0.018, L.METAL, handle, 'z+', `d${i}${j}`)); }
    else { const s = i % 2 ? -1 : 1; face.push(b(x, y, d / 2 + 0.008, fw - 0.012, H - 0.012, 0.018, glass && i % 2 ? L.METAL : L.WOOD, glass && i % 2 ? 0xaebac0 : front, 'z+', `d${i}`), b(x + s * (fw / 2 - 0.05), y + (h > 1.2 ? -0.05 : H * 0.28), d / 2 + 0.026, 0.016, h > 1.2 ? 0.22 : 0.1, 0.02, L.METAL, handle, 'z+', `d${i}`)); }
  }
  const lid = top == null ? [] : [b(0, h + 0.012, 0.01, w + 0.03, 0.026, d + 0.04, L.WOOD, top, 0, 'top')], feet = lg > 0.03 ? [b(0, lg / 2, -0.02, w - 0.06, lg, d - 0.1, L.WOOD, mul(c, 0.55))] : [];
  return { name, fuel, size: [w, h, d], m, boxes: [b(0, y, 0, w, H, d - 0.01, L.WOOD, c), ...feet, ...face, ...lid], open: (R) => {
    const t = 0.018, B = [b(-w / 2 + t / 2, y, 0, t, H, d, L.WOOD, c, 0, 's0'), b(w / 2 - t / 2, y, 0, t, H, d, L.WOOD, c, 0, 's1'), b(0, h - t / 2, 0, w - 2 * t, t, d, L.WOOD, c, 0, 'tp'), b(0, lg + t / 2, 0, w - 2 * t, t, d, L.WOOD, c), b(0, y, -d / 2 + 0.006, w - t, H, 0.008, L.WOOD, 0xc9ab7c, 'zz', 'bk'), ...feet, ...lid];
    const k = h > 1.4 ? 3 : h > 0.7 ? 1 : 0; for (let j = 1; j <= k; j++) B.push(b(0, lg + (H * j) / (k + 1), 0, w - 2 * t, t, d - 0.03, L.WOOD, c, 0, `p${j}`));
    if (fill === 1) { B.push(b(0, h - 0.16, 0.02, w - 0.05, 0.022, 0.022, L.METAL, CHROME, 0, 'rod')); for (let i = 0, g = Math.round(w * 6); i < g; i++) B.push(b(-w / 2 + 0.1 + (i * (w - 0.2)) / g, h - 0.17 - 0.3, 0.02, 0.035, R.range(0.5, 0.62), d * 0.66, L.FABRIC, R.pick(SP), 0, `c${i % 4}`, [2, R.range(-0.06, 0.06)])); } // одежда на плечиках
    else for (let j = 0; j <= k; j++) for (let i = 0; i < 3; i++) if (R() < 0.7) { const s = R.range(0.08, 0.2); B.push(b(-w / 2 + (i + 0.5) * (w / 3), lg + (H * j) / (k + 1) + 0.02 + s / 2, 0, Math.min(0.24, w / 3.6), s, d * 0.5, fill === 2 ? L.WHITEWASH : L.FABRIC, R.pick(fill === 2 ? [0xf2f0ea, 0xd9e2ea, 0xb0412f, 0x9aa3a6] : SP), 0, `c${j}`)); }
    return [...B, ...face];
  } };
}

/** Мягкое: сиденья и спинки отдельными подушками, под ними рама с рейками. */
function couch(name, { w, d = 0.88, n = 2, c, m, fuel, arm = 0.16, wood = 0x4b3426 }) {
  const iw = w - arm * 2, cw = iw / n, pad = row(n, (i) => b(-iw / 2 + (i + 0.5) * cw, 0.395, 0.07, cw - 0.012, 0.17, d - 0.2, L.FABRIC, mul(c, 1.07), 0.03, `c${i}`)), bk = row(n, (i) => b(-iw / 2 + (i + 0.5) * cw, 0.63, -d / 2 + 0.25, cw - 0.014, 0.4, 0.17, L.FABRIC, mul(c, 1.03), 0.035, `k${i}`, [0, -0.14]));
  const side = [-1, 1].map((s, i) => b(s * (w / 2 - arm / 2), 0.33, 0, arm, 0.52, d - 0.02, L.FABRIC, c, 0, `a${i}`)), back = b(0, 0.45, -d / 2 + 0.07, w - 0.02, 0.72, 0.13, L.FABRIC, c, 0, 'bk'), feet = [-1, 1].flatMap((s) => [-1, 1].map((q) => b(s * (w / 2 - 0.09), 0.035, q * (d / 2 - 0.09), 0.045, 0.07, 0.045, L.WOOD, wood)));
  const deco = n > 1 ? [b(iw / 2 - 0.2, 0.62, -d / 2 + 0.38, 0.38, 0.36, 0.11, L.FABRIC, mul(c, 1.45), 0, 'dc', [0, -0.3])] : [];
  return { name, fuel, size: [w, 0.84, d], m, boxes: [b(0, 0.19, 0, w - 0.02, 0.24, d - 0.03, L.FABRIC, mul(c, 0.94)), ...pad, ...bk, ...side, back, ...feet, ...deco], open: () => [
    ...[-1, 1].map((s) => b(0, 0.19, s * (d / 2 - 0.05), w - 0.04, 0.2, 0.035, L.WOOD, 0xb58a58)), ...[-1, 0, 1].map((s) => b(s * (w / 2 - 0.05), 0.19, 0, 0.035, 0.2, d - 0.1, L.WOOD, 0xb58a58)), ...row(Math.round(w * 6), (i) => b(-w / 2 + 0.08 + i / 6, 0.3, 0, 0.055, 0.014, d - 0.1, L.WOOD, 0xc9a26c, 0, `r${i % 5}`)), ...pad, ...bk, ...side, back, ...feet, ...deco] };
}

/** Кровать: рама, изголовье, матрас, одеяло. Порванный матрас — поролон наружу (destruction/furniture.js). */
function bedOf(w, c, m, wood = 0x6e4a30) {
  const len = 2, pill = w > 1.2 ? [-w / 4, w / 4] : [0], soft = [b(0, 0.45, 0.03, w - 0.08, 0.2, len - 0.1, L.FABRIC, MILK, 0, 'm'), b(0, 0.5, 0.26, w - 0.02, 0.14, len * 0.72, L.FABRIC, c, 0.03, 'bl'), ...pill.map((x, i) => b(x, 0.6, -len / 2 + 0.28, Math.min(0.62, w * 0.72), 0.12, 0.4, L.FABRIC, 0xf6f4ee, 0.03, `p${i}`, [0, -0.1]))];
  const head = b(0, 0.55, -len / 2 + 0.03, w, 1.0, 0.05, L.WOOD, wood, 0, 'hd'), foot = b(0, 0.3, len / 2 - 0.02, w, 0.36, 0.035, L.WOOD, wood, 0, 'ft'), rail = [-1, 1].map((s, i) => b(s * (w / 2 - 0.016), 0.28, 0, 0.032, 0.22, len - 0.06, L.WOOD, wood, 0, `s${i}`)), lg = legs(w / 2 - 0.05, len / 2 - 0.05, 0.18, 0.05, wood);
  return { name: 'bed', fuel: 34, size: [w, 0.72, len], m, boxes: [head, foot, b(0, 0.27, 0, w - 0.01, 0.2, len - 0.05, L.WOOD, wood), ...lg, ...soft], open: () => [head, foot, ...rail, ...lg, b(0, 0.25, 0, 0.05, 0.05, len - 0.08, L.WOOD, 0xc09a68), ...row(13, (i) => b(0, 0.335, -len / 2 + 0.12 + i * 0.146, w - 0.06, 0.014, 0.07, L.WOOD, 0xcda874, 0, `r${i % 6}`)), ...soft] };
}
const tableOf = (name, w, h, d, c, leg, m, extra = [], lay = L.WOOD) => ({ name, fuel: 16, size: [w, h, d], m, boxes: [b(0, h - 0.018, 0, w, 0.036, d, L.WOOD, c, 0, 'top'), ...legs(w / 2 - 0.06, d / 2 - 0.06, h - 0.036, 0.05, leg, lay), ...extra] });

export const F = {
  wardrobe: (c = 0x7a5030) => chest('wardrobe', { w: 1.5, h: 2.1, d: 0.56, n: 3, c, front: mul(c, 1.08), m: 92, fuel: 36, fill: 1 }),
  coupe: (c = 0x7a5030) => chest('wardrobe', { w: 1.5, h: 2.3, d: 0.5, n: 2, c, front: mul(c, 1.06), m: 110, fuel: 36, fill: 1, glass: true }),
  sofa: (c = 0x566b4a) => couch('sofa', { w: 2.05, n: 2, c, m: 58, fuel: 34 }),
  long: (c = 0x566b4a) => couch('sofa', { w: 2.6, n: 2, d: 0.94, c, m: 78, fuel: 40 }),
  armchair: (c = 0x6b5a44) => couch('sofa', { w: 0.9, n: 1, c, m: 30, fuel: 22 }),
  bed: (c = 0x7d4038) => bedOf(1.6, c, 66),
  single: (c = 0x4a5a70) => bedOf(0.92, c, 42, 0xa98254),
  table: () => tableOf('table', 1.1, 0.75, 0.7, 0x9a6a42, 0x7a5030, 25, [b(0.1, 0.757, 0.05, 0.22, 0.012, 0.22, L.WHITEWASH, 0xf2f0ea, 'y+', 'c'), b(-0.25, 0.795, -0.1, 0.07, 0.09, 0.07, L.WHITEWASH, 0xd9e2ea, 0, 'c'), b(0.32, 0.825, -0.12, 0.15, 0.15, 0.15, L.METAL, 0xb0412f, 0, 'c')]),
  dining: (c = 0xa9794a) => tableOf('table', 1.4, 0.76, 0.82, c, mul(c, 0.8), 36, [b(0, 0.8, 0, 0.26, 0.08, 0.26, L.WHITEWASH, 0xdfe6ea, 0, 'c'), b(0.03, 0.87, 0.02, 0.09, 0.08, 0.09, L.FABRIC, 0xb8502c, 0, 'c'), b(-0.05, 0.87, -0.03, 0.08, 0.08, 0.08, L.FABRIC, 0xc9a03a, 0, 'c')]),
  coffee: (c = 0x5b3a26) => tableOf('table', 0.95, 0.42, 0.55, c, 0x2c2a28, 14, [b(-0.2, 0.435, 0.05, 0.24, 0.03, 0.17, L.FABRIC, 0x2f4a63, 0, 'c'), b(0.25, 0.47, -0.06, 0.07, 0.1, 0.07, L.WHITEWASH, 0xe8e4da, 0, 'c')], L.METAL),
  desk: (c = 0xb08a5a) => { const q = tableOf('table', 1.25, 0.75, 0.62, c, 0xd8d6d0, 32, [b(0, 0.98, -0.16, 0.56, 0.34, 0.03, L.METAL, 0x17191b, 0, 'mon'), b(0, 0.79, -0.16, 0.05, 0.1, 0.05, L.METAL, 0x2b2d2f, 0, 'mon'), b(0, 0.755, -0.16, 0.22, 0.012, 0.16, L.METAL, 0x2b2d2f, 0, 'mon'), b(0, 0.757, 0.1, 0.42, 0.02, 0.14, L.METAL, 0x2b2d2f, 0, 'kb'), b(0.48, 0.3, 0.02, 0.2, 0.46, 0.46, L.METAL, 0x1f2224, 0, 'pc')], L.METAL); return q; },
  chair: (c = 0x8c6239) => ({ name: 'chair', fuel: 9, size: [0.44, 0.92, 0.46], m: 6, boxes: [b(0, 0.455, 0.01, 0.42, 0.045, 0.42, L.FABRIC, mul(c, 0.8), 0, 'st'), ...[-1, 1].flatMap((s, i) => [b(s * 0.185, 0.46, -0.2, 0.034, 0.92, 0.034, L.WOOD, c, 0, `l${i}`, [0, 0]), b(s * 0.18, 0.22, 0.19, 0.034, 0.44, 0.034, L.WOOD, c, 0, `l${i + 2}`)]), b(0, 0.8, -0.2, 0.35, 0.17, 0.022, L.WOOD, c, 0, 'bk'), b(0, 0.58, -0.2, 0.35, 0.045, 0.02, L.WOOD, c, 0, 'bk')] }),
  stool: (c = 0xb08a5a) => ({ name: 'chair', fuel: 7, size: [0.34, 0.45, 0.34], m: 3.5, boxes: [b(0, 0.435, 0, 0.34, 0.03, 0.34, L.WOOD, c, 0, 'top'), ...legs(0.13, 0.13, 0.42, 0.034, mul(c, 0.85))] }),
  fridge: () => { const H = 1.85, B = (s) => [b(0, 1.24, 0.29, 0.59, 1.16, 0.05, L.METAL, s, 'z+', 'd0'), b(0, 0.35, 0.29, 0.59, 0.58, 0.05, L.METAL, s, 'z+', 'd1'), b(0.25, 1.0, 0.33, 0.022, 0.42, 0.03, L.METAL, CHROME, 0, 'd0'), b(0.25, 0.5, 0.33, 0.022, 0.24, 0.03, L.METAL, CHROME, 0, 'd1')], c = 0xe9eaea;
    return { name: 'fridge', metal: true, size: [0.6, H, 0.62], m: 74, boxes: [b(0, H / 2, -0.01, 0.6, H, 0.56, L.METAL, c), ...B(0xf1f2f2)], open: (R) => [b(-0.285, H / 2, -0.01, 0.03, H, 0.56, L.METAL, c), b(0.285, H / 2, -0.01, 0.03, H, 0.56, L.METAL, c), b(0, H / 2, -0.28, 0.58, H, 0.03, L.METAL, c), b(0, H - 0.02, -0.01, 0.58, 0.04, 0.56, L.METAL, c), b(0, 0.05, -0.01, 0.58, 0.1, 0.56, L.METAL, 0x8a8d8e), b(0, 0.65, -0.01, 0.56, 0.05, 0.54, L.METAL, c), ...[0.9, 1.15, 1.4].map((y, i) => b(0, y, -0.02, 0.54, 0.012, 0.48, L.WHITEWASH, 0xcfe0e4, 0, `p${i}`)), ...row(7, (i) => b(R.range(-0.2, 0.2), [0.9, 1.15, 1.4][i % 3] + 0.07, R.range(-0.15, 0.12), R.range(0.06, 0.14), R.range(0.08, 0.14), 0.09, L.FABRIC, R.pick([0xb8502c, 0xd9c26a, 0x6a8a4a, 0xe8e4da, 0x7d4038]), 0, `p${i % 3}`)), ...B(0xf1f2f2)] }; },
  stove: () => ({ name: 'stove', metal: true, size: [0.58, 0.88, 0.58], m: 45, boxes: [b(0, 0.44, 0, 0.58, 0.87, 0.56, L.METAL, 0xe8e6de), b(0, 0.42, 0.288, 0.5, 0.46, 0.016, L.METAL, 0x191d1f, 'z+', 'd0'), b(0, 0.67, 0.31, 0.44, 0.018, 0.024, L.METAL, CHROME, 0, 'd0'), b(0, 0.88, 0, 0.55, 0.016, 0.54, L.METAL, 0x202020), ...[[-0.14, -0.12], [0.14, -0.12], [-0.14, 0.13], [0.14, 0.13]].map(([x, z]) => b(x, 0.897, z, 0.19, 0.016, 0.19, L.METAL, 0x0f0f10, 'y+')), ...row(4, (i) => b(-0.18 + i * 0.12, 0.79, 0.295, 0.036, 0.036, 0.026, L.METAL, 0x222222, 'z+')), b(0.13, 0.99, -0.11, 0.21, 0.16, 0.21, L.METAL, 0xa9483a, -2, 'pot')] }),
  tv: (c = 0x4a3a30) => { const q = chest('tv', { w: 1.5, h: 0.44, d: 0.4, n: 3, c, m: 42, fuel: 18, legs: 0.05 }), T = [b(0, 0.455, 0, 0.36, 0.018, 0.2, L.METAL, 0x1a1b1c, 0, 'tv'), b(0, 0.5, -0.01, 0.07, 0.08, 0.04, L.METAL, 0x1a1b1c, 0, 'tv'), b(0, 0.83, -0.01, 1.08, 0.62, 0.035, L.METAL, 0x121314, 0, 'tv'), b(0, 0.835, 0.0085, 1.05, 0.585, 0.004, L.METAL, 0x20282c, 'z+', 'tv')]; return { ...q, size: [1.5, 1.14, 0.4], boxes: [...q.boxes, ...T], open: (R) => [...q.open(R), ...T] }; },
  shelf: (c, rng) => { const books = [0.45, 0.83, 1.21, 1.59].flatMap((y, j) => { const out = []; let x = -0.5; while (x < 0.36) { const w = rng.range(0.09, 0.26), h = rng.range(0.19, 0.28); if (rng() < 0.85) out.push(b(x + w / 2, y + 0.011 + h / 2, rng.range(-0.02, 0.03), w - 0.006, h, 0.18, L.FABRIC, rng.pick(SP), 0, `p${j + 1}`)); x += w; } return out; });
    return { name: 'shelf', fuel: 36, size: [1.1, 1.9, 0.32], m: 75, boxes: [b(-0.54, 0.95, 0, 0.025, 1.9, 0.3, L.WOOD, c, 0, 's0'), b(0.54, 0.95, 0, 0.025, 1.9, 0.3, L.WOOD, c, 0, 's1'), b(0, 0.95, -0.145, 1.08, 1.9, 0.012, L.WOOD, c, 'zz', 'bk'), ...[0.05, 0.45, 0.83, 1.21, 1.59, 1.88].map((y, j) => b(0, y, 0, 1.06, 0.022, 0.29, L.WOOD, c, 0, `p${j}`)), ...books, ...[-0.265, 0.265].map((x, i) => b(x, 0.25, 0.14, 0.52, 0.37, 0.02, L.WOOD, mul(c, 1.08), 'z+', `d${i}`))] }; },
  cabinet: (c = 0xcfc8b4) => { const q = chest('cabinet', { w: 0.8, h: 0.84, d: 0.54, n: 2, c, m: 35, fuel: 22, legs: 0.09, fill: 2, top: 0x6a6660 }); return { ...q, size: [0.8, 0.87, 0.56] }; },
  drawers: (c = 0xcfc8b4) => chest('cabinet', { w: 0.6, h: 0.84, d: 0.54, n: 1, drawers: 3, c, m: 32, fuel: 22, legs: 0.09, fill: 2, top: 0x6a6660 }),
  sink: (c = 0xcfc8b4) => { const q = chest('cabinet', { w: 0.8, h: 0.84, d: 0.54, n: 2, c, m: 38, fuel: 20, legs: 0.09, fill: 2, top: 0x6a6660 }), T = [b(0.05, 0.873, 0.02, 0.5, 0.012, 0.4, L.METAL, CHROME, 0, 'sk'), b(0.05, 0.876, 0.03, 0.4, 0.012, 0.3, L.METAL, 0x50565a, 'y+', 'sk'), b(0.05, 0.98, -0.18, 0.026, 0.22, 0.026, L.METAL, CHROME, 0, 'sk'), b(0.05, 1.08, -0.1, 0.022, 0.022, 0.18, L.METAL, CHROME, 0, 'sk')]; return { ...q, boxes: [...q.boxes, ...T], open: (R) => [...q.open(R), ...T] }; },
  dresser: (c = 0x8c6239) => chest('cabinet', { w: 1.0, h: 0.86, d: 0.45, n: 1, drawers: 4, c, m: 44, fuel: 26, top: mul(c, 0.9) }),
  night: (c = 0x8c6239) => { const q = chest('cabinet', { w: 0.44, h: 0.48, d: 0.38, n: 1, drawers: 2, c, m: 11, fuel: 14 }), T = [b(0, 0.5, 0, 0.11, 0.03, 0.11, L.METAL, 0x8d7a4a, 'y+', 'lp'), b(0, 0.58, 0, 0.02, 0.14, 0.02, L.METAL, 0x8d7a4a, 0, 'lp'), b(0, 0.7, 0, 0.16, 0.15, 0.16, L.FABRIC, 0xf1e2bd, 0, 'lp')]; return { ...q, boxes: [...q.boxes, ...T], open: (R) => [...q.open(R), ...T] }; },
  shoes: (c = 0x8c6239) => { const q = chest('cabinet', { w: 0.9, h: 0.46, d: 0.32, n: 2, c, m: 18, fuel: 14 }), T = [b(-0.22, 0.505, 0, 0.1, 0.09, 0.26, L.FABRIC, 0x2a2622, 0, 'c'), b(-0.1, 0.505, 0, 0.1, 0.09, 0.26, L.FABRIC, 0x2a2622, 0, 'c'), b(0.18, 0.505, 0, 0.1, 0.09, 0.26, L.FABRIC, 0x5a3a28, 0, 'c')]; return { ...q, boxes: [...q.boxes, ...T], open: (R) => [...q.open(R), ...T] }; },
  plant: (rng) => ({ name: 'plant', fuel: 5, size: [0.36, 1.1, 0.36], m: 8, boxes: [b(0, 0.15, 0, 0.3, 0.3, 0.3, L.CONCRETE, 0xb4684a, -2, 'pt'), b(0, 0.3, 0, 0.2, 0.012, 0.2, L.DIRT, 0x8a7a66, 'y+', 'pt'), ...row(8, (i) => { const a = i * 2.4, r = 0.05 + 0.1 * rng(); return b(Math.cos(a) * r, 0.55 + rng() * 0.38, Math.sin(a) * r, 0.11, 0.5 + rng() * 0.2, 0.01, L.FABRIC, rng.pick([0x35502c, 0x465f34, 0x2c4a2c]), 'zz', `v${i % 3}`, [i % 2 ? 0 : 2, rng.range(-0.5, 0.5)]); })] }),
  lamp: () => ({ name: 'floorlamp', fuel: 6, size: [0.36, 1.6, 0.36], m: 5, boxes: [b(0, 0.015, 0, 0.26, 0.03, 0.26, L.METAL, 0x2b2b2c, 'y+'), b(0, 0.72, 0, 0.024, 1.4, 0.024, L.METAL, 0x2b2b2c), b(0, 1.46, 0, 0.36, 0.26, 0.36, L.FABRIC, 0xf0e3c4, -2, 'lp')] }),
  tub: () => ({ name: 'tub', metal: true, size: [0.72, 0.58, 1.6], m: 60, boxes: [b(0, 0.16, 0, 0.6, 0.08, 1.46, L.METAL, 0xf2f2ee), b(-0.33, 0.34, 0, 0.06, 0.48, 1.6, L.METAL, 0xf2f2ee, 0), b(0.33, 0.34, 0, 0.06, 0.48, 1.6, L.METAL, 0xf2f2ee, 0), b(0, 0.34, 0.77, 0.72, 0.48, 0.06, L.METAL, 0xf2f2ee, 0), b(0, 0.34, -0.77, 0.72, 0.48, 0.06, L.METAL, 0xf2f2ee, 0), b(0, 0.72, -0.72, 0.03, 0.24, 0.03, L.METAL, CHROME, 0, 'tap'), b(0, 0.82, -0.62, 0.03, 0.03, 0.2, L.METAL, CHROME, 0, 'tap')] }),
  toilet: () => ({ name: 'toilet', metal: true, size: [0.38, 0.8, 0.62], m: 25, boxes: [b(0, 0.2, 0.04, 0.24, 0.4, 0.34, L.WHITEWASH, 0xfafaf6), b(0, 0.41, 0.08, 0.37, 0.05, 0.44, L.WHITEWASH, 0xfafaf6, 0.02, 'lid'), b(0, 0.62, -0.22, 0.38, 0.36, 0.17, L.WHITEWASH, 0xfafaf6, 0, 'tk')] }),
  washer: () => ({ name: 'washer', metal: true, size: [0.58, 0.85, 0.5], m: 60, boxes: [b(0, 0.43, 0, 0.58, 0.85, 0.48, L.METAL, 0xf0f0ec), b(0, 0.4, 0.25, 0.36, 0.36, 0.03, L.METAL, 0x9aa0a4, -3, 'd0'), b(0, 0.4, 0.262, 0.28, 0.28, 0.02, L.METAL, 0x1c2428, 'z+', 'd0'), b(0, 0.78, 0.245, 0.5, 0.07, 0.01, L.METAL, 0xb8bcc0, 'z+')] }),
  basin: () => ({ name: 'basin', metal: true, size: [0.5, 0.95, 0.42], m: 18, boxes: [b(0, 0.35, -0.08, 0.14, 0.7, 0.14, L.WHITEWASH, 0xf6f6f2), b(0, 0.77, 0, 0.5, 0.14, 0.42, L.WHITEWASH, 0xfafaf6, 0.04, 'bw'), b(0, 0.843, 0.02, 0.36, 0.01, 0.27, L.WHITEWASH, 0xb9c2c4, 'y+', 'bw'), b(0, 0.89, -0.15, 0.03, 0.1, 0.03, L.METAL, CHROME, 0, 'tap'), b(0, 0.935, -0.09, 0.026, 0.026, 0.13, L.METAL, CHROME, 0, 'tap')] }),
};
export { FOAM };

const WOOD = [0x5b3a26, 0x7a5030, 0x8c6239, 0x6a3b2a, 0xb08a5a, 0xd9d0c0], CLOTH = [0x7d4038, 0x566b4a, 0x6b5a44, 0x8a7a50, 0x4a5a70, 0x82603f, 0x6e7478, 0x9a8f80];

/**
 * Обставить комнату. r: kind — hall (зал), bed, kids, kitchen, bath, lobby (прихожая); x0…x1, z0…z1 — чистый пол; y — верх плиты; out — куда окно (±1 по z, 0 — окна нет);
 * keep — места у дверей, которые нельзя загораживать; W — стены { w, e, n, s } (элементы: x0, x1, z0, z1); ceil — плита над комнатой; key — чья проводка; sw — [сторона, координата вдоль стены] выключателя.
 */
export function furnish(B, rng, { kind, x0, x1, z0, z1, y, out, keep = [], W, ceil, key, sw, top, fit, ex }) {
  const busy = keep.map((k) => [...k]), cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0, d = z1 - z0, wood = rng.pick(WOOD), cloth = () => rng.pick(CLOTH);
  const drop = (it, x, z, yaw) => B.props.push({ ...it, pos: [x, y + 0.004, z], yaw });
  const hit = (a, b0, c, e) => a < x0 - 0.01 || b0 > x1 + 0.01 || c < z0 - 0.01 || e > z1 + 0.01 || busy.some((q) => a < q[1] && b0 > q[0] && c < q[3] && e > q[2]);
  const SIDE = { w: [1, 0, Math.PI / 2], e: [-1, 0, -Math.PI / 2], n: [0, 1, 0], s: [0, -1, Math.PI] }, outer = out > 0 ? 's' : 'n', inner = out > 0 ? 'n' : 's';
  /** Поставить у стены side: t — где вдоль неё (0…1, от внутренней стены к окну либо от x0 к x1), pad — сколько оставить перед вещью. Возвращает место или null. */
  const put = (it, side, t = rng(), pad = 0, slack = 1) => {
    const [nx, nz, yaw] = SIDE[side], [sx, , sz] = it.size, along = nx ? [z0, z1] : [x0, x1], gap = side === outer ? 0.2 : 0.025, lo = along[0] + sx / 2 + 0.02, hi = along[1] - sx / 2 - 0.02; if (hi < lo) return null; if (nx && out < 0) t = 1 - t;
    for (let k = 0; k < 9; k++) {
      const u = lo + (hi - lo) * Math.min(1, Math.max(0, t + (k ? (k & 1 ? 1 : -1) * 0.12 * ((k + 1) >> 1) * slack : 0))), v = sz / 2 + gap, x = nx > 0 ? x0 + v : nx < 0 ? x1 - v : u, z = nz > 0 ? z0 + v : nz < 0 ? z1 - v : u, hx = nx ? sz / 2 : sx / 2, hz = nx ? sx / 2 : sz / 2;
      if (hit(x - hx, x + hx, z - hz, z + hz)) continue; drop(it, x, z, yaw); busy.push([x - hx - (nx < 0 ? pad : 0), x + hx + (nx > 0 ? pad : 0), z - hz - (nz < 0 ? pad : 0), z + hz + (nz > 0 ? pad : 0)]); return { x, z, yaw, side, nx, nz, u, hx, hz };
    }
    return null;
  };
  const free = (it, x, z, yaw, pad = 0) => { const c = Math.abs(Math.cos(yaw)), s = Math.abs(Math.sin(yaw)), hx = (it.size[0] * c + it.size[2] * s) / 2 + pad, hz = (it.size[0] * s + it.size[2] * c) / 2 + pad; if (hit(x - hx, x + hx, z - hz, z + hz)) return false; drop(it, x, z, yaw); busy.push([x - hx, x + hx, z - hz, z + hz]); return true; };
  /** Повесить на стену: коробки [вдоль, высота, от стены, ширина, высота, толщина, слой, цвет, форма]. */
  const hang = (side, u, list, o) => {
    const el = W[side]; if (!el) return; const [nx, nz] = SIDE[side], at = (a, v) => (nx ? [nx > 0 ? x0 + v : x1 - v, 0, a] : [a, 0, nz > 0 ? z0 + v : z1 - v]), turn = (s) => (typeof s === 'string' && s[0] === 'z' ? (nx ? 'x' : 'z') + ((nx || nz) > 0 ? s[1] : s[1] === '+' ? '-' : s[1]) : s);
    const boxes = list.map(([a, h, v, sa, sh, sv, lay, c, sh2 = 0]) => { const p = at(u + a, v); return [p[0], y + h, p[2], nx ? sv : sa, sh, nx ? sa : sv, lay, c, 0, turn(sh2)]; }), p = at(u, 0), q = el.toLocal([p[0], y + list[0][1], p[2]]); const d0 = { boxes, anchors: [[q[0], q[1]]], need: 1, ...o }; el.decor.push(d0); if (o.name === 'switch') (B.switches ??= []).push({ d: d0, key, p: [p[0], y + list[0][1], p[2]] });
  };
  const opp = { w: 'e', e: 'w', n: 's', s: 'n' }, pic = (side, u, h = 1.55) => hang(side, u, [[0, h, 0.012, 0.56, 0.42, 0.022, L.WOOD, rng.pick([0x7a5a34, 0x2b2622, 0xd8d2c4])], [0, h, 0.026, 0.48, 0.34, 0.005, L.WHITEWASH, rng.pick([0x9fb4a0, 0xa9b9c6, 0xc2a98a, 0xb98d7a]), 'z+']], { kind: 'cloth', name: 'picture' });
  const rug = (x, z, sx, sz, c = 0xffffff) => B.props.push({ name: 'rug', fuel: 9, size: [sx, 0.02, sz], m: 6, flat: true, boxes: [[0, 0.008, 0, sx, 0.014, sz, L.CARPET, c, 1, 'y+']], pos: [x, y + 0.004, z], yaw: 0 }); // ковёр лежит на полу

  if (kind === 'unit') {
    fit({ put, free, hang, rng, x0, x1, z0, z1, ex, W });
  } else if (kind === 'bath') {
    const far = rng() < 0.5 && !keep.some((k) => k[1] > x1 - 0.5) ? 'e' : keep.some((k) => k[0] < x0 + 0.5) ? 'e' : 'w'; put(F.tub(), far, 1) || put(F.tub(), 'n', 0.5); put(F.toilet(), 's', far === 'e' ? 0 : 1) || put(F.toilet(), opp[far]) || put(F.toilet(), 'n');
    const s = put(F.basin(), 'n', far === 'e' ? 0.1 : 0.9) || put(F.basin(), opp[far]); if (s) hang(s.side, s.u, [[0, 1.5, 0.01, 0.46, 0.6, 0.014, L.METAL, 0xd6e0e4, 'z+']], { kind: 'cloth', name: 'mirror' }); if (w > 1.7) put(F.washer(), opp[far]) || put(F.washer(), 's');
  } else if (kind === 'lobby') {
    const s = put(F.coupe(wood), 'n', rng() < 0.5 ? 0.02 : 0.98, 0.1) || put(F.coupe(wood), 's', 0.9); put(F.shoes(wood), s?.side === 'n' ? 's' : 'n', 0.3); const q = put(F.stool(), 's');
    if (q) hang('s', q.u, [[0, 1.65, 0.014, 0.7, 0.09, 0.024, L.WOOD, wood], ...[-0.24, 0.02, 0.25].map((a) => [a, 1.28, 0.09, 0.3, 0.74, 0.12, L.FABRIC, cloth(), 0.04])], { kind: 'cloth', name: 'coats' }); // вешалка с куртками
  } else if (kind === 'kitchen') {
    const c = rng.pick([0xe6e0d2, 0xb9c4b8, 0xb98f5a, 0xd9d9d6, 0x8fa3a8, 0xa86a4c]), side = rng() < 0.5 ? 'w' : 'e', line = [F.fridge(), F.drawers(c), F.sink(c), F.stove(), F.cabinet(c)], ups = [];
    for (const s of [side, opp[side], inner]) { // гарнитур в одну линию: от окна или от угла
      const nx = SIDE[s][0], a0 = nx ? z0 : x0, a1 = nx ? z1 : x1, len = line.reduce((q, i) => q + i.size[0] + 0.01, 0), L0 = a1 - a0 < len + 0.1 ? line.slice(0, 4) : line, l2 = L0.reduce((q, i) => q + i.size[0] + 0.01, 0); if (l2 > a1 - a0) continue;
      const from = out < 0 ? a0 + 0.06 : a1 - 0.06 - l2, dp = 0.66, R = nx ? (nx > 0 ? [x0, x0 + dp, from, from + l2] : [x1 - dp, x1, from, from + l2]) : (SIDE[s][1] > 0 ? [from, from + l2, z0, z0 + dp] : [from, from + l2, z1 - dp, z1]); if (hit(...R)) continue;
      let u = from; for (const it of out < 0 ? L0 : [...L0].reverse()) { const q = u + it.size[0] / 2, v = it.size[2] / 2 + 0.03; u += it.size[0] + 0.01; drop(it, nx ? (nx > 0 ? x0 + v : x1 - v) : q, nx ? q : SIDE[s][1] > 0 ? z0 + v : z1 - v, SIDE[s][2]); if (it.name === 'cabinet') ups.push([q, it.size[0]]); }
      busy.push([R[0] - (nx < 0 ? 0.5 : 0), R[1] + (nx > 0 ? 0.5 : 0), R[2], R[3]]); for (const [q, sw2] of ups) hang(s, q, [[0, 1.78, 0.16, sw2, 0.62, 0.3, L.WOOD, c], [-sw2 / 4, 1.78, 0.318, sw2 / 2 - 0.012, 0.6, 0.016, L.WOOD, mul(c, 1.06), 'z+'], [sw2 / 4, 1.78, 0.318, sw2 / 2 - 0.012, 0.6, 0.016, L.WOOD, mul(c, 1.06), 'z+']], { kind: 'box', name: 'cupboard' });
      if (ups.length) { const q0 = Math.min(...ups.map((q) => q[0] - q[1] / 2)), q1 = Math.max(...ups.map((q) => q[0] + q[1] / 2)); hang(s, (q0 + q1) / 2, [[0, 1.17, 0.006, q1 - q0, 0.58, 0.008, L.MOSAIC, rng.pick([0xbcd6e2, 0xe9eef0, 0xe8dfc2]), 'z+']], { kind: 'cloth', name: 'tile' }); } break;
    }
    const T = rng() < 0.5 && w > 3 ? F.dining() : F.table(), s2 = opp[side], p = put(T, s2, 0.8) || put(T, side, 0.9) || put(T, outer, 0.5); if (p) for (const e of [-1, 1]) { const q = p.hx * (p.nx ? 0 : 1) * 0.5, gx = p.nx ? p.nx * (p.hx + 0.24) : e * q, gz = p.nx ? e * p.hz * 0.5 : p.nz * (p.hz + 0.24); if (rng() < 0.9) free(rng() < 0.6 ? F.chair(wood) : F.stool(), p.x + gx, p.z + gz, Math.atan2(-gx * (p.nx ? 1 : 0), -gz * (p.nx ? 0 : 1)) + rng.range(-0.2, 0.2), -0.05); }
  } else if (kind === 'hall') {
    const s = rng() < 0.5 ? 'w' : 'e', c = cloth(), so = put(rng() < 0.55 ? F.long(c) : F.sofa(c), s, rng.range(0.35, 0.6), 0.5); const tv = put(F.tv(wood), opp[s], so ? 0.5 : 0.4, 0.5);
    if (so) { const mx = so.x + so.nx * 1.15; rug(Math.min(x1 - 1.1, Math.max(x0 + 1.1, mx)), so.z, 2, Math.min(2.9, d - 0.6), rng.pick([0xffffff, 0xd8c8b0, 0xb8c4d0])); busy.pop(); busy.push([so.x - so.hx, so.x + so.hx, so.z - so.hz, so.z + so.hz]); free(F.coffee(rng.pick(WOOD)), so.x + so.nx * 1.05, so.z, Math.PI / 2); pic(s, so.u, 1.5); }
    put(F.shelf(wood, rng), opp[s], 0.02); if (rng() < 0.75) put(F.wardrobe(wood), opp[s], 0.98) || put(F.wardrobe(wood), inner, 0.1); put(F.armchair(c), outer, s === 'w' ? 0.3 : 0.7, 0.3); put(F.plant(rng), outer, rng() < 0.5 ? 0.02 : 0.98); if (rng() < 0.6) put(F.lamp(), s, 0.97);
    if (w > 4.5) { const T = F.dining(rng.pick(WOOD)), tx = cx + (s === 'w' ? 0.35 : -0.35) * rng(), tz = out > 0 ? z1 - 1.05 : z0 + 1.05; if (free(T, tx, tz, 0, 0.1)) for (const [dx, dz] of [[-0.35, 0.62], [0.35, 0.62], [-0.35, -0.62], [0.35, -0.62]]) { const keepB = busy.pop(); if (rng() < 0.85) drop(F.chair(wood), tx + dx, tz + dz, (dz > 0 ? Math.PI : 0) + rng.range(-0.15, 0.15)); busy.push(keepB); } }
    if (rng() < 0.6) put(F.dresser(wood), inner, rng()); if (rng() < 0.6) pic(opp[s], tv ? tv.u : cz, 1.75);
  } else { // спальня и детская
    const kid = kind === 'kids', s = rng() < 0.5 ? 'w' : 'e', bd = kid ? F.single(cloth()) : F.bed(cloth()), turned = { ...bd };
    let p = null; if (!kid && d > 3.4) { const yaw = s === 'w' ? Math.PI / 2 : -Math.PI / 2, x = s === 'w' ? x0 + 1.03 : x1 - 1.03; for (const t of [0.55, 0.65, 0.45, 0.75, 0.35]) { const z = out > 0 ? z0 + d * t : z1 - d * t; if (free(turned, x, z, yaw)) { p = { x, z, s }; break; } } if (p) for (const e of [-1, 1]) free(F.night(wood), s === 'w' ? x0 + 0.22 : x1 - 0.22, p.z + e * 1.06, yaw); } // изголовьем к стене, тумбочки по бокам
    if (!p) { const sz = bd.size, x = s === 'w' ? x0 + sz[0] / 2 + 0.04 : x1 - sz[0] / 2 - 0.04; for (const z of out > 0 ? [z1 - 1.25, z1 - 1.7, z0 + 1.1] : [z0 + 1.25, z0 + 1.7, z1 - 1.1]) if (free(bd, x, z, out > 0 ? Math.PI : 0)) { p = { x, z, s }; break; } }
    put(F.wardrobe(wood), opp[s], 0.05, 0.4) || put(F.wardrobe(wood), inner, 0.5, 0.4) || put(F.wardrobe(wood), s, 0.02); if (kid) { const t = put(F.desk(), opp[s], 0.95) || put(F.desk(), outer, 0.5); if (t) free(F.chair(wood), t.x + t.nx * 0.55, t.z + t.nz * 0.55, t.yaw + Math.PI + rng.range(-0.4, 0.4), -0.06); put(F.shelf(wood, rng), opp[s], 0.5); } else { const t = put(F.dresser(wood), opp[s], 0.7); if (t) hang(t.side, t.u, [[0, 1.45, 0.01, 0.6, 0.8, 0.016, L.METAL, 0xd6e0e4, 'z+'], [0, 1.45, 0.005, 0.66, 0.86, 0.01, L.WOOD, wood, 'z+']], { kind: 'cloth', name: 'mirror' }); if (rng() < 0.5) put(F.plant(rng), outer, 0.97); }
    if (p) { rug(cx, p.z, Math.min(1.5, w - 1.2), Math.min(2.2, d - 1), rng.pick([0xffffff, 0xd8c8b0, 0xc4b0a8])); if (rng() < 0.7) pic(s, p.z, 1.6); }
  }

  // люстра: шнур, обод и плафоны
  const t = top, many = rng() < 0.55 && kind !== 'bath' && kind !== 'lobby', c = rng.pick([0xf3ead2, 0xe9d9b0, 0xdfe6e6]);
  if (ceil) { const q = ceil.toLocal([cx, t, cz]); ceil.decor.push({ anchors: [[q[0], q[1]]], need: 1, kind: 'box', name: 'lamp', room: key, boxes: kind === 'bath' || kind === 'lobby' ? [[cx, t - 0.05, cz, 0.26, 0.09, 0.26, L.WHITEWASH, c, 0, -2]] : [[cx, t - 0.02, cz, 0.11, 0.04, 0.11, L.METAL, 0x8d7a4a], [cx, t - 0.2, cz, 0.014, 0.36, 0.014, L.METAL, 0x6d6142], ...(many
    ? [[cx, t - 0.38, cz, 0.5, 0.018, 0.018, L.METAL, 0x8d7a4a], [cx, t - 0.38, cz, 0.018, 0.018, 0.5, L.METAL, 0x8d7a4a], ...[[-0.24, 0], [0.24, 0], [0, -0.24], [0, 0.24]].map(([p, q2]) => [cx + p, t - 0.45, cz + q2, 0.11, 0.12, 0.11, L.WHITEWASH, c])]
    : [[cx, t - 0.45, cz, 0.3, 0.17, 0.3, L.WHITEWASH, c, 0, -2]])] }); }
  if (sw) hang(sw[0], sw[1], [[0, 0.95, 0.008, 0.084, 0.084, 0.014, L.WHITEWASH, 0xf1ede2, 'z+'], [0, 0.95, 0.018, 0.04, 0.056, 0.01, L.WHITEWASH, 0xfbf8f0, 'z+']], { kind: 'cloth', name: 'switch', room: key }); // выключатель у двери
  const so2 = rng() < 0.5 ? 'w' : 'e'; if (kind !== 'bath' && kind !== 'lobby') hang(so2, cz + rng.range(-0.3, 0.3) * d, [[0, 0.3, 0.008, 0.15, 0.08, 0.014, L.WHITEWASH, 0xf1ede2, 'z+']], { kind: 'cloth', name: 'socket', room: key });
}
