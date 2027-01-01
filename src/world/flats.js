// Мебель и техника в квартирах.

import { L } from './layers.js';

// Простые составные тела. Координаты относительно центра основания. fuel — сколько секунд горит.
const SP = [0x7c2f27, 0x2f4a63, 0x3f5a3a, 0x8a6f3a, 0x5a3550, 0xb7a888, 0x31302e, 0x94503a];
export const F = {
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
Object.assign(F, {
  tub: () => ({ name: 'tub', metal: true, size: [0.68, 0.58, 1.5], m: 60, boxes: [[0, 0.16, 0, 0.56, 0.08, 1.36, L.METAL, 0xf2f2ee], [-0.31, 0.34, 0, 0.06, 0.48, 1.5, L.METAL, 0xf2f2ee], [0.31, 0.34, 0, 0.06, 0.48, 1.5, L.METAL, 0xf2f2ee], [0, 0.34, 0.72, 0.68, 0.48, 0.06, L.METAL, 0xf2f2ee], [0, 0.34, -0.72, 0.68, 0.48, 0.06, L.METAL, 0xf2f2ee]] }),
  toilet: () => ({ name: 'toilet', metal: true, size: [0.38, 0.8, 0.62], m: 25, boxes: [[0, 0.2, 0.04, 0.24, 0.4, 0.34, L.WHITEWASH, 0xfafaf6], [0, 0.41, 0.08, 0.37, 0.05, 0.44, L.WHITEWASH, 0xfafaf6], [0, 0.62, -0.22, 0.38, 0.36, 0.17, L.WHITEWASH, 0xfafaf6]] }),
  washer: () => ({ name: 'washer', metal: true, size: [0.58, 0.85, 0.5], m: 60, boxes: [[0, 0.43, 0, 0.58, 0.85, 0.48, L.METAL, 0xf0f0ec], [0, 0.4, 0.245, 0.34, 0.34, 0.012, L.METAL, 0x2a3236], [0, 0.78, 0.245, 0.5, 0.07, 0.01, L.METAL, 0xb8bcc0]] }),
  shoes: (c) => ({ name: 'cabinet', fuel: 14, size: [0.9, 0.5, 0.32], m: 18, boxes: [[0, 0.24, 0, 0.9, 0.46, 0.3, L.WOOD, c], [-0.22, 0.52, 0, 0.1, 0.09, 0.26, L.FABRIC, 0x2a2622], [0.1, 0.52, 0, 0.1, 0.09, 0.26, L.FABRIC, 0x5a3a28]] }),
});

/** Расставить мебель. kind: hall — зал, bed — спальня, studio — комната однушки, kitchen — кухня, bath — санузел, lobby — прихожая. z — где комната начинается от средней стены. */
export function furnish(B, rng, { kind, x0, x1, y, side: s, z: z0, z0: za, to, left: near0, right: far0, ceil, D, TI, H, TS, ...r }) {
  const w = x1 - x0, cx = (x0 + x1) / 2;
  const put = (it, x, z, yaw) => B.props.push({ ...it, pos: [x, y + 0.004, z], yaw });
  const cloth = () => rng.pick([0x7d4038, 0x566b4a, 0x6b5a44, 0x8a7a50, 0x4a5a70, 0x82603f]), wood = () => rng.pick([0x5b3a26, 0x7a5030, 0x8c6239, 0x6a3b2a]);
  if (kind === 'bath') { // ванна вдоль дальней стены, унитаз у средней, стиралка через раз
    const wall = (d) => (to > 0 ? x1 - d : x0 + d); put(F.tub(), wall(0.36), za + 0.82, 0);
    put(F.toilet(), (to > 0 ? x0 : x1) + to * 0.3, -TI / 2 - 0.36, Math.PI); if (w > 1.6 && rng() < 0.8) put(F.washer(), (to > 0 ? x0 : x1) + to * 0.34, za + 0.3, 0); return;
  }
  if (kind === 'lobby') { if (rng() < 0.8) put(F.shoes(wood()), r.sx, TI / 2 + 0.17, 0); return; } // у средней стены, чтобы не загородить дверь на кухню
  const side = rng() < 0.5 ? -1 : 1, wall = (d) => (side < 0 ? x0 + d : x1 - d), far = (d) => (side < 0 ? x1 - d : x0 + d), yawIn = side < 0 ? Math.PI / 2 : -Math.PI / 2;
  const near = side < 0 ? near0 : far0, opp = side < 0 ? far0 : near0;
  /** Повесить на стену el у координаты x: коробки даны в мировых осях дома. */
  const hang = (el, boxes, p, o) => { if (!el) return; const q = el.toLocal(p); el.decor.push({ boxes, anchors: [[q[0], q[1]]], need: 1, ...o }); };
  const carpet = (z) => hang(near, [[wall(0.012), y + 1.72, s * z, 0.012, 1.15, 1.75, L.CARPET, 0xffffff, 1]], [wall(0), y + 1.9, s * z], { kind: 'cloth', name: 'carpet' });
  if (kind === 'hall') {
    put(F.sofa(cloth()), wall(0.47), s * 4.1, yawIn); put(F.tv(), far(0.27), s * 4.2, -yawIn);
    put(F.shelf(wood(), rng), far(0.2), s * 3.0, -yawIn); if (rng() < 0.7) put(F.shelf(wood(), rng), far(0.2), s * 5.35, -yawIn);
    put(F.table(), cx, s * 5.2, 0); put(F.chair(wood()), cx - 0.2, s * 4.62, s > 0 ? 0 : Math.PI);
    if (rng() < 0.75) carpet(4.1);
  } else if (kind === 'bed' || kind === 'studio') {
    if (kind === 'studio' || rng() < 0.3) { put(F.sofa(cloth()), wall(0.47), s * 4.5, yawIn); put(F.tv(), far(0.27), s * 4.6, -yawIn); if (rng() < 0.6) carpet(4.5); } else {
      put(F.bed(cloth()), wall(0.8), s * 4.7, s > 0 ? 0 : Math.PI);
      if (rng() < 0.7) hang(near, [[wall(0.015), y + 1.6, s * 4.9, 0.025, 0.42, 0.56, L.WOOD, 0x7a5a34], [wall(0.03), y + 1.6, s * 4.9, 0.006, 0.34, 0.48, L.WHITEWASH, rng.pick([0x9fb4a0, 0xa9b9c6, 0xc2a98a])]], [wall(0), y + 1.6, s * 4.9], { kind: 'cloth', name: 'picture' });
    }
    put(F.wardrobe(wood()), far(0.3), s * 3.4, -yawIn); if (rng() < 0.5) put(F.shelf(wood(), rng), far(0.2), s * 5.4, -yawIn); else put(F.chair(wood()), far(0.35), s * 5.4, -yawIn);
  } else {
    put(F.fridge(), wall(0.35), s * 5.5, yawIn); put(F.stove(), wall(0.33), s * 4.6, yawIn);
    put(F.cabinet(rng.pick([0xcfc8b4, 0xa9b7a8, 0xb98f5a])), wall(0.28), s * 3.75, yawIn);
    put(F.table(), far(0.42), s * 4.7, Math.PI / 2);
    for (const z of [4.0, 5.45]) if (rng() < 0.8) put(F.chair(wood()), far(0.45), s * z, (z < 4.5 ? 0 : Math.PI) + (s > 0 ? 0 : Math.PI));
    const c = rng.pick([0xd6cfba, 0xb4c0b0, 0xc09a66]), z = s * 3.75;
    hang(near, [[wall(0.16), y + 1.75, z, 0.3, 0.6, 0.9, L.WOOD, c], ...[-0.225, 0.225].map((q) => [wall(0.318), y + 1.75, z + q, 0.014, 0.56, 0.42, L.WOOD, c + 0x080808])], [wall(0), y + 1.75, z], { kind: 'box', name: 'cupboard' });
  }
  if (kind !== 'kitchen' && rng() < 0.55) B.props.push({ name: 'rug', fuel: 9, size: [1.9, 0.02, 1.3], m: 6, flat: true, boxes: [[0, 0.01, 0, 1.9, 0.016, 1.3, L.CARPET, 0xffffff, 1]], pos: [cx, y + 0.004, s * 3.1], yaw: 0 });
  // люстра: шнур, обод и плафоны
  const t = y + H - TS, z = s * (z0 + 6) / 2, c = rng.pick([0xf3ead2, 0xe9d9b0, 0xdfe6e6]), many = rng() < 0.6;
  hang(ceil, [[cx, t - 0.02, z, 0.11, 0.04, 0.11, L.METAL, 0x8d7a4a], [cx, t - 0.2, z, 0.014, 0.36, 0.014, L.METAL, 0x6d6142], ...(many
    ? [[cx, t - 0.38, z, 0.5, 0.018, 0.018, L.METAL, 0x8d7a4a], [cx, t - 0.38, z, 0.018, 0.018, 0.5, L.METAL, 0x8d7a4a], ...[[-0.24, 0], [0.24, 0], [0, -0.24], [0, 0.24]].map(([a, b]) => [cx + a, t - 0.45, z + b, 0.11, 0.12, 0.11, L.WHITEWASH, c])]
    : [[cx, t - 0.45, z, 0.28, 0.17, 0.28, L.WHITEWASH, c]])], [cx, t, z], { kind: 'box', name: 'lamp' });
  hang(opp, [[far(0.008), y + 1.35, s * 2.55, 0.016, 0.085, 0.085, L.WHITEWASH, 0xf1ede2], [far(0.008), y + 0.3, s * 3.2, 0.016, 0.08, 0.15, L.WHITEWASH, 0xf1ede2]], [far(0), y + 1.0, s * 2.8], { kind: 'cloth', name: 'socket' }); // выключатель и розетка
}
