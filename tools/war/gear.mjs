// Ходовая: каток, звёздочка, ленивец, звено гусеницы — общие для танков, размеры у каждого свои.
import { Kit, V } from './kit.mjs';
const Z = [0, 0, 1];

/** Опорный каток, двойной. Ось z, наружу +z. */
export function wheel(lod, { r, w, gap = 0.09, tyre = 0.05, holes = 6, hub = 0.13, dish = 0.045, bolts = 10 }) {
  const k = new Kit(lod), half = w / 2, one = (w - gap) / 2;
  for (const s of [1, -1]) {
    const z0 = s > 0 ? gap / 2 : -half, z1 = z0 + one, o = s > 0 ? z1 : z0;
    k.paint('rubber', () => k.lathe([[z0, r - tyre], [z0, r - 0.014], [z0 + 0.012, r], [z1 - 0.012, r], [z1, r - 0.014], [z1, r - tyre]], [0, 0, 0], Z, 40));
    k.paint('hull', () => { // обод и тарелка
      if (s > 0) { k.lathe([[z0, r - tyre], [z0, 0.05]].reverse(), [0, 0, 0], [0, 0, 1], 24); k.lathe([[z1, r - tyre], [z1 - 0.006, r - tyre - 0.02], [z1 - dish, r - tyre - 0.045], [z1 - dish - 0.012, hub + 0.09], [z1 - 0.01, hub + 0.02], [z1 + 0.012, hub], [z1 + 0.05, hub * 0.92], [z1 + 0.062, hub * 0.7], [z1 + 0.062, 0]], [0, 0, 0], Z, 40); }
      else { k.lathe([[z0, 0], [z0, r - tyre]], [0, 0, 0], Z, 30); k.lathe([[z1, r - tyre], [z1, 0.05]], [0, 0, 0], Z, 24); }
    });
    if (s < 0) continue;
    for (let i = 0; i < holes; i++) { const a = (i / holes) * 6.2832, c = Math.cos(a), q = Math.sin(a), R = (r - tyre + hub) / 2 + 0.02, h = k.seg(14), rr = Math.min(0.075, (r - hub) * 0.2); // окна и рёбра
      k.paint('black', () => k.lathe([[0, rr], [0.004, rr * 0.96], [0.004, 0]], [c * R, q * R, o - dish - 0.006], Z, h));
      const b = a + 3.1416 / holes, u = [Math.cos(b), Math.sin(b), 0], n = [-u[1], u[0], 0], P = (t, d, z) => [u[0] * t + n[0] * d, u[1] * t + n[1] * d, z]; k.mid(() => k.solid([P(hub + 0.02, -0.022, o - dish - 0.02), P(hub + 0.02, 0.022, o - dish - 0.02), P(r - tyre - 0.03, 0.014, o - dish - 0.02), P(r - tyre - 0.03, -0.014, o - dish - 0.02), P(hub + 0.02, -0.016, o - 0.012), P(hub + 0.02, 0.016, o - 0.012), P(r - tyre - 0.03, 0.01, o - 0.016), P(r - tyre - 0.03, -0.01, o - 0.016)], [[0, 1, 2, 3].reverse(), [4, 5, 6, 7], [0, 1, 5, 4].reverse(), [2, 3, 7, 6].reverse(), [1, 2, 6, 5].reverse(), [3, 0, 4, 7].reverse()].map((f) => f.reverse()), 0.004)); }
    k.paint('steel', () => k.bolts(Array.from({ length: bolts }, (_, i) => { const a = (i / bolts) * 6.2832; return [Math.cos(a) * hub * 0.78, Math.sin(a) * hub * 0.78, o + 0.056]; }), Z, 0.011, 0.01));
  }
  return k;
}

/** Ведущая звёздочка: два венца с зубьями и ступица. */
export function sprocket(lod, { r, w, teeth = 14, tooth = 0.055, hub = 0.17 }) {
  const k = new Kit(lod); for (const s of [1, -1]) {
    const z = s * (w / 2 - 0.05), P = []; for (let i = 0; i < teeth; i++) for (const [a, q] of [[-0.5, r - tooth], [-0.24, r - tooth], [-0.1, r], [0.1, r], [0.24, r - tooth]]) { const t = ((i + a) / teeth) * 6.2832; P.push([Math.cos(t) * q, Math.sin(t) * q]); }
    k.paint('iron', () => k.side(k.lod ? P.filter((_, i) => i % 5 !== 0) : P, z - 0.022, z + 0.022, 0.006)); k.paint('steel', () => k.bolts(Array.from({ length: teeth }, (_, i) => { const t = ((i + 0.5) / teeth) * 6.2832; return [Math.cos(t) * (r - tooth - 0.05), Math.sin(t) * (r - tooth - 0.05), z + 0.022]; }), Z, 0.013, 0.012));
  }
  k.paint('hull', () => { k.lathe([[-w / 2 + 0.03, r * 0.7], [-w / 2 + 0.08, r * 0.62], [w / 2 - 0.08, r * 0.62], [w / 2 - 0.03, r * 0.7], [w / 2 - 0.02, r * 0.66], [w / 2 - 0.05, hub + 0.04], [w / 2 + 0.01, hub], [w / 2 + 0.05, hub * 0.85], [w / 2 + 0.05, 0]], [0, 0, 0], Z, 32); k.lathe([[-w / 2 + 0.03, 0], [-w / 2 + 0.03, r * 0.7]], [0, 0, 0], Z, 24); }); return k;
}

/** Звено: низ (наружу) смотрит в -y, вдоль x, ширина по z. */
export function link(lod, { pitch, w, t = 0.05, pad = true, horn = 0.075, horns = [0] }) {
  const k = new Kit(lod), h = pitch / 2; k.paint('iron', () => {
    k.box(0, 0, 0, pitch * 0.72, t, w * 0.94, k.lod ? 0 : 0.007); for (const s of k.lod ? [] : [1]) k.cyl([s * h * 0.98, 0, -w / 2], [s * h * 0.98, 0, w / 2], t * 0.36, t * 0.36, 6, 0);
    k.fine(() => { for (let i = 0; i < 3; i++) { const z = (-0.33 + i * 0.33) * w; k.box(h * (i % 2 ? 0.92 : -0.92), 0, z, pitch * 0.34, t * 0.94, w * 0.2, 0); } });
    for (const z of horns) k.side([[-0.045, t / 2], [0.045, t / 2], [0.016, t / 2 + horn], [-0.016, t / 2 + horn]], z - 0.018, z + 0.018, 0);
  });
  k.paint(pad ? 'rubber' : 'steel', () => { for (const s of [-1, 1]) k.box(0, -t / 2 - 0.009, s * w * 0.25, pitch * 0.62, 0.02, w * 0.36, 0); }); return k;
}
export const ring = (n, f) => Array.from({ length: n }, (_, i) => f((i / n) * 6.2831853, i)); void V;
