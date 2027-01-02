// Двери: коробка с наличниками прибита к стене, а полотно — отдельная вещь на петлях (как оно качается и ломается — destruction/doors.js).
// Полотно стоит от петли: x — вдоль него, 0…w, y — вверх, +z — сторона, с которой стучат.

import { L } from './layers.js';

const BRASS = 0xc9a24e, STEEL = 0xb9bcbe, DARK = 0x23211f, CREAM = 0xefe9da;
const q = (x, y, z, sx, sy, sz, lay, c, shape = 0, tag = 0, tilt = 0) => [x, y, z, sx, sy, sz, lay, c, 0, shape, tag, tilt];
const dim = (c, k) => (Math.min(255, (c >> 16) * k) << 16) | (Math.min(255, ((c >> 8) & 255) * k) << 8) | Math.min(255, (c & 255) * k);

/** Ручка-рычаг с накладкой: z — сторона и отступ от середины полотна. */
const lever = (x, y, z, c) => { const s = Math.sign(z), f = s > 0 ? 'z+' : 'z-'; return [q(x, y - 0.03, z + s * 0.004, 0.042, 0.2, 0.008, L.METAL, c, f), q(x, y, z + s * 0.026, 0.02, 0.02, 0.052, L.METAL, c, 'xx'), q(x - 0.05, y, z + s * 0.052, 0.115, 0.019, 0.019, L.METAL, c, -1)]; };
const hinges = (h, c) => [0.24, h - 0.26].map((y) => q(-0.006, y, 0.012, 0.022, 0.13, 0.022, L.METAL, c));
/** Обвязка филёнчатой двери: стойки и поперечины. */
const frame = (w, h, t, c, bars) => [q(0.055, h / 2, 0, 0.11, h, t, L.WOOD, c), q(w - 0.055, h / 2, 0, 0.11, h, t, L.WOOD, c), ...bars.map(([y, s]) => q(w / 2, y, 0, w - 0.21, s, t, L.WOOD, c))];
/** Филёнка: тонкая фанера с приподнятой серединой. */
const panel = (x, y, sx, sy, c) => [q(x, y, 0, sx, sy, 0.012, L.WOOD, c, 'zz', 'p'), ...[1, -1].map((s) => q(x, y, s * 0.011, sx - 0.07, sy - 0.07, 0.014, L.WOOD, c, s > 0 ? 'z+' : 'z-', 'p'))];

const IRON = [0x5d3f30, 0x4a3a34, 0x3c4348, 0x6a2f28, 0x35463c, 0x6e6a62], PAD = [0x4a2618, 0x2b2623, 0x5a2a22, 0x3a2f26], OAK = [0x8c6239, 0x6e4a30, 0xa9794a, 0x5b3a26];

/** Полотно. kind: iron — железная квартирная, pad — обитая дерматином, wood — филёнчатая, glass — со стеклом, flush — гладкая в ванную, street — подъездная. */
export function leafOf(kind, w, h, rng, tint) {
  const k = w - 0.075; // где ручка
  if (kind === 'iron' || kind === 'pad') {
    const c = tint ?? rng.pick(IRON), t = 0.05, B = [q(w / 2, h / 2, 0, w, h, t, L.METAL, c, 'grid')], f = t / 2;
    for (const [x, y, sx, sy] of [[w / 2, h - 0.03, w, 0.06], [w / 2, 0.03, w, 0.06], [0.03, h / 2, 0.06, h], [w - 0.03, h / 2, 0.06, h]]) B.push(q(x, y, f + 0.005, sx, sy, 0.012, L.METAL, dim(c, 0.86), 'z+')); // нащельник
    if (kind === 'pad') { const p = rng.pick(PAD), nx = 2, ny = 5, W = (w - 0.2) / nx, H = (h - 0.2) / ny; for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) B.push(q(0.1 + (i + 0.5) * W, 0.1 + (j + 0.5) * H, f + 0.02, W, H, 0.044, L.FABRIC, p, 'z+', 'p')); for (let j = 1; j < ny; j++) for (const x of [0.1, 0.1 + W, 0.1 + 2 * W]) B.push(q(x, 0.1 + j * H, f + 0.018, 0.018, 0.018, 0.014, L.METAL, BRASS, 'z+')); } // дерматин на гвоздиках
    else { const style = rng.int(3), e = dim(c, 1.14); // штампованный рисунок
      if (style === 0) B.push(q(w / 2, 1.42, f + 0.007, w - 0.3, 0.78, 0.016, L.METAL, e, 'z+'), q(w / 2, 0.55, f + 0.007, w - 0.3, 0.62, 0.016, L.METAL, e, 'z+'));
      else if (style === 1) for (const y of [0.35, 0.85, 1.35, 1.78]) B.push(q(w / 2, y, f + 0.007, w - 0.28, 0.3, 0.016, L.METAL, e, 'z+'));
      else for (const x of [0.27, w / 2, w - 0.27]) B.push(q(x, h / 2, f + 0.007, 0.12, h - 0.34, 0.016, L.METAL, e, 'z+')); }
    B.push(q(w / 2, h / 2, -f - 0.005, w - 0.06, h - 0.06, 0.012, L.WOOD, rng.pick(OAK), 'z-')); // изнутри — панель под дерево
    const m = rng() < 0.5 ? BRASS : STEEL; B.push(...lever(k, 1.0, f + 0.01, m), ...lever(k, 1.0, -f - 0.012, m), ...hinges(h, DARK), q(k, 1.24, f + 0.014, 0.05, 0.05, 0.014, L.METAL, m, 'z+'), q(k, 1.24, -f - 0.022, 0.03, 0.05, 0.03, L.METAL, m, 'z-'), // второй замок и его вертушок
      q(w / 2, 1.5, f + 0.016, 0.024, 0.024, 0.02, L.METAL, BRASS, 'z+'), q(w / 2, 1.5, -f - 0.016, 0.026, 0.026, 0.02, L.METAL, BRASS, 'z-'), q(w / 2, 1.62, f + 0.018, 0.09, 0.055, 0.006, L.METAL, rng() < 0.6 ? BRASS : 0xe8e6dd, 'z+')); // глазок и номер
    return { boxes: B, t, m: 62, iron: true };
  }
  if (kind === 'street') { // подъездная: толстая, с окошком, скобой, доводчиком и объявлениями
    const c = tint ?? 0x59422f, t = 0.06, f = t / 2, B = [q(w / 2, h / 2, 0, w, h, t, L.METAL, c, 'grid')];
    for (const [x, y, sx, sy] of [[w / 2, h - 0.05, w, 0.1], [w / 2, 0.06, w, 0.12], [0.04, h / 2, 0.08, h], [w - 0.04, h / 2, 0.08, h], [w / 2, 0.95, w, 0.06]]) for (const s of [1, -1]) B.push(q(x, y, s * (f + 0.006), sx, sy, 0.014, L.METAL, dim(c, 0.84), s > 0 ? 'z+' : 'z-'));
    B.push(q(w / 2, 1.5, 0, 0.3, 0.42, t + 0.012, L.WHITEWASH, 0x9fb2b4, 'zz', 'g')); for (let i = -1; i <= 1; i++) B.push(q(w / 2 + i * 0.075, 1.5, f + 0.016, 0.012, 0.44, 0.012, L.METAL, dim(c, 0.7))); for (const s of [1, -1]) for (const y of [1.28, 1.72]) B.push(q(w / 2, y, s * (f + 0.01), 0.36, 0.035, 0.016, L.METAL, dim(c, 0.84), s > 0 ? 'z+' : 'z-'));
    for (const s of [1, -1]) B.push(q(w - 0.13, 1.08, s * (f + 0.06), 0.024, 0.42, 0.024, L.METAL, STEEL, -2), q(w - 0.13, 0.9, s * (f + 0.03), 0.022, 0.022, 0.07, L.METAL, STEEL), q(w - 0.13, 1.26, s * (f + 0.03), 0.022, 0.022, 0.07, L.METAL, STEEL));
    B.push(q(0.3, h - 0.09, f + 0.045, 0.24, 0.06, 0.06, L.METAL, 0x77797a, 0.01), q(0.42, h - 0.05, f + 0.1, 0.34, 0.02, 0.03, L.METAL, 0x77797a, 0, 0, [1, 0.3]), ...hinges(h, DARK), q(0.02, h / 2, 0.012, 0.03, 0.16, 0.03, L.METAL, DARK)); // доводчик и петли
    for (let i = 0; i < 4; i++) if (rng() < 0.75) B.push(q(rng.range(0.16, w - 0.3), rng.range(1.02, 1.2) + (i & 1) * 0.72, f + 0.016, rng.range(0.1, 0.2), rng.range(0.1, 0.26), 0.003, L.WHITEWASH, rng.pick([0xf6f2e6, 0xf3e6a8, 0xdfe8f0, 0xf0c9c0]), 'zz', 0, [2, rng.range(-0.09, 0.09)]));
    return { boxes: B, t, m: 85, iron: true };
  }
  const c = tint ?? (rng() < 0.62 ? CREAM : rng.pick(OAK)), t = 0.04, metal = rng.pick([STEEL, BRASS, 0x8a8d8e]), H = [...lever(k, 1.0, t / 2, metal), ...lever(k, 1.0, -t / 2, metal), ...hinges(h, metal)];
  if (kind === 'flush') return { boxes: [q(w / 2, h / 2, 0, w, h, 0.034, L.WOOD, c, 0, 'p'), q(w / 2, 0.2, 0.02, 0.3, 0.1, 0.008, L.METAL, 0xd9d6cc, 'z+'), ...H], t: 0.034, m: 17, iron: false };
  const iw = w - 0.2, B = [];
  if (kind === 'glass') {
    B.push(...frame(w, h, t, c, [[h - 0.06, 0.12], [0.72, 0.13], [0.11, 0.22]]), ...panel(w / 2, 0.44, iw, 0.45, c)); const y0 = 0.785, y1 = h - 0.12, cols = w > 0.72 ? 2 : 1, rows = 3, gw = iw / cols, gh = (y1 - y0) / rows;
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) B.push(q(w / 2 - iw / 2 + (i + 0.5) * gw, y0 + (j + 0.5) * gh, 0, gw, gh, 0.005, L.WHITEWASH, rng() < 0.08 ? 0xc9b48a : 0xd3dedc, 'zz', 'g'));
    for (let i = 1; i < cols; i++) B.push(q(w / 2 - iw / 2 + i * gw, (y0 + y1) / 2, 0, 0.03, y1 - y0, 0.03, L.WOOD, c)); for (let j = 1; j < rows; j++) B.push(q(w / 2, y0 + j * gh, 0, iw, 0.03, 0.03, L.WOOD, c));
  } else if (rng() < 0.5) { B.push(...frame(w, h, t, c, [[h - 0.06, 0.12], [1.0, 0.14], [0.11, 0.22]]), q(w / 2, 1.49, 0, 0.09, 0.85, t, L.WOOD, c), q(w / 2, 0.575, 0, 0.09, 0.72, t, L.WOOD, c)); for (const s of [-1, 1]) B.push(...panel(w / 2 + s * (iw / 4 + 0.022), 1.49, iw / 2 - 0.03, 0.85, c), ...panel(w / 2 + s * (iw / 4 + 0.022), 0.575, iw / 2 - 0.03, 0.72, c)); }
  else B.push(...frame(w, h, t, c, [[h - 0.06, 0.12], [1.42, 0.1], [0.72, 0.12], [0.11, 0.22]]), ...panel(w / 2, 1.67, iw, 0.4, c), ...panel(w / 2, 1.075, iw, 0.6, c), ...panel(w / 2, 0.44, iw, 0.45, c));
  return { boxes: [...B, ...H], t, m: 24, iron: false };
}

/**
 * Повесить дверь в проём. Проём [a, b] вдоль оси along ('x' или 'z'), p — плоскость стены толщиной t, y0 — пол.
 * inw — в какую сторону открывается (±1 поперёк стены), hinge — у какого края петли (±1), open — насколько открыта сразу, lock — заперта.
 * el — стена, B — дом. Возвращает описание полотна.
 */
export function hangDoor(B, rng, el, { along, a, b, p, y0, t, inw, hinge = 1, kind = 'wood', open = null, lock = false, h = 2.02, tint, trim, shut = false }) {
  const iron = kind === 'iron' || kind === 'pad' || kind === 'street', fr = trim ?? (iron ? 0x4b4138 : CREAM), lay = iron ? L.METAL : L.WOOD, w = b - a, boxes = [], J = 0.035, top = y0 + h;
  const bx = (u, y, v, su, sy, sv, l = lay, c = fr, shape = 0) => boxes.push(along === 'x' ? q(u, y, v, su, sy, sv, l, c, shape) : q(v, y, u, sv, sy, su, l, c, shape));
  bx(a + J / 2, y0 + h / 2, p, J, h, t + 0.012); bx(b - J / 2, y0 + h / 2, p, J, h, t + 0.012); bx((a + b) / 2, top - J / 2, p, w, J, t + 0.012); // коробка
  for (const g of [1, -1]) { const v = p + g * (t / 2 + 0.01), cw = iron ? 0.05 : 0.075, f = (along === 'x' ? 'z' : 'x') + (g > 0 ? '+' : '-'); bx(a - cw / 2 + 0.02, y0 + h / 2 + 0.01, v, cw, h + 0.02, 0.022, lay, fr, f); bx(b + cw / 2 - 0.02, y0 + h / 2 + 0.01, v, cw, h + 0.02, 0.022, lay, fr, f); bx((a + b) / 2, top + cw / 2 - 0.012, v, w + cw * 2 - 0.04, cw, 0.024, lay, fr, f); } // наличники
  if (iron || kind === 'flush') bx((a + b) / 2, y0 + 0.012, p, w, 0.024, t * 0.8, lay, dim(fr, 0.8)); // порог
  if (kind === 'street') bx(b + 0.16, y0 + 1.35, p + t / 2 + 0.02, 0.13, 0.24, 0.04, L.METAL, 0x8e9496, 0.01), bx(b + 0.16, y0 + 1.4, p + t / 2 + 0.043, 0.09, 0.1, 0.006, L.METAL, 0x202426); // домофон
  const at = (u, y) => { const l = el.toLocal(along === 'x' ? [u, y, p] : [p, y, u]); return [l[0], l[1]]; }, hx = hinge > 0 ? b : a;
  const d = { boxes, anchors: [at(hx + hinge * 0.07, y0 + 0.5), at(hx + hinge * 0.07, y0 + 1.6)], need: 1, kind: 'door', iron }; el.decor.push(d);
  const lw = w - J * 2 - 0.006, lh = h - J - 0.022, dir = -hinge, v = p + inw * (t / 2 - 0.02), u0 = hx - hinge * (J + 0.002), M = leafOf(kind, lw, lh, rng, tint);
  const base = along === 'x' ? (dir > 0 ? 0 : Math.PI) : -dir * Math.PI / 2, sgn = along === 'x' ? -inw * dir : inw * dir, max = open === 0 || !open ? 1.72 : Math.max(1.72, open);
  const A = open ?? (lock ? 0 : rng() < 0.3 ? 0 : rng() < 0.5 ? rng.range(0.15, 0.7) : rng.range(1.2, 1.65));
  // наружной стороной (+z полотна) дверь смотрит туда, откуда приходят: против хода открывания
  const face = along === 'x' ? dir : -dir; // куда при закрытой двери глядит +z полотна: вдоль оси x — ±z, вдоль z — ±x
  if (face === inw) for (const g of M.boxes) { g[2] = -g[2]; if (g[11]) g[11] = [g[11][0], g[11][0] === 2 ? g[11][1] : -g[11][1]]; }
  B.props.push({ name: iron ? 'irondoor' : 'leaf', metal: iron, fuel: iron ? 0 : 20, size: [lw, lh, M.t], off: [lw / 2, lh / 2, 0], m: M.m, boxes: M.boxes, pos: along === 'x' ? [u0, y0 + 0.02, v] : [v, y0 + 0.02, u0], yaw: base + sgn * A, door: { kind, iron, w: lw, h: lh, t: M.t, base, sgn, a: A, v: 0, max, lock, shut, hinges: 2, frame: d } });
  return B.props.at(-1);
}
