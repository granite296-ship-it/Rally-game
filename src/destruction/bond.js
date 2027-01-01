// Кирпичная кладка: где в стене проходят швы. Ряды и вертикальные швы сняты с самих фотографий кирпича (public/tex),
// поэтому излом идёт ровно по тому шву, который видно на стене.
import { L } from '../world/layers.js';
import { clamp } from '../core/math.js';

// h — высота ряда, w — ширина повтора фотографии, ph — где первый шов, j — вертикальные швы чётных и нечётных рядов в долях w
export const BOND = {
  [L.SILICATE]: { h: 0.075, w: 1.04, ph: -0.0047, j: [[0.011, 0.195, 0.38, 0.637, 0.824], [0.102, 0.285, 0.54, 0.728, 0.915]] },
  [L.REDBRICK]: { h: 0.06, w: 1.04, ph: -0.0023, j: [[0.116, 0.282, 0.451, 0.61, 0.777, 0.946], [0.033, 0.2, 0.368, 0.528, 0.697, 0.865]] },
};
const LEAF = 0.13; // полкирпича: на столько слоёв делится толщина стены

/** Кладка ли это. n — сколько слоёв по толщине, lays — чем сложен каждый слой: снаружи облицовка, внутри красный кирпич. */
export function bondOf(el) {
  if (el.kind !== 'wall' || el.reinf || el.front === L.SHEET || !(BOND[el.front] || BOND[el.back] || el.core === L.BRICKCORE || el.core === L.REDBRICK)) return null;
  const face = BOND[el.front] ? el.front : BOND[el.back] ? el.back : el.core === L.REDBRICK ? L.REDBRICK : L.SILICATE, n = Math.max(1, Math.round(el.t / LEAF));
  const lays = Array.from({ length: n }, (_, l) => (l === 0 && BOND[el.front] ? el.front : l === n - 1 && BOND[el.back] ? el.back : L.REDBRICK));
  return { ...BOND[face], face, n, lays };
}

/** Номер ряда на высоте y и высота шва под рядом r. */
export const rowAt = (el, y) => Math.floor((y + el.vo - el.bond.ph) / el.bond.h + 1e-4);
export const lineOf = (el, r) => r * el.bond.h + el.bond.ph - el.vo;

/** Ближайший к x вертикальный шов ряда r. */
export function snapX(el, x, r) {
  const { w, j } = el.bond, J = j[((r % 2) + 2) % 2], u = (x + el.uo) / w, f0 = Math.floor(u), f = u - f0; let b = J[0] + 1, d = b - f;
  for (const q of J) if (Math.abs(q - f) < d) { d = Math.abs(q - f); b = q; }
  if (f - J[J.length - 1] + 1 < d) b = J[J.length - 1] - 1;
  return (f0 + b) * w - el.uo;
}

/** Разрезать выпуклый кусок кладки на блоки по несколько кирпичей. size(x0, y0, x1, y1) — каких размеров нужны блоки в этом месте. */
export function courses(el, poly, size, clip, area, rng) {
  const out = [], Q = [poly], H = el.bond.h;
  while (Q.length) {
    const p = Q.pop(); let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]); }
    const w = x1 - x0, h = y1 - y0, s = size(x0, y0, x1, y1), W = Math.max(0.27, s * 1.35), T = Math.max(0.15, s * 0.8), a = w / W, b = h / T; let done = false;
    for (const tall of a > b ? [false, true] : [true, false]) {
      if (done || (tall ? b : a) < 1.35) continue;
      let A, B;
      if (tall) { // по ряду
        const r0 = rowAt(el, y0 + H * 1.6), r1 = rowAt(el, y1 - H * 0.9), r = clamp(rowAt(el, y0 + h * rng.range(0.34, 0.66)), r0, r1); if (r0 > r1) continue;
        const y = lineOf(el, r); if (y < y0 + H * 0.9 || y > y1 - H * 0.9) continue; A = clip(p, 0, 1, y); B = clip(p, 0, -1, -y);
      } else { if (w < 0.37) continue; const x = clamp(x0 + w * rng.range(0.34, 0.66), x0 + 0.18, x1 - 0.18); A = clip(p, 1, 0, x); B = clip(p, -1, 0, -x); }
      if (!A || !B || area(A) < 0.01 || area(B) < 0.01) continue; Q.push(A, B); done = true;
    }
    if (!done) out.push(p);
  }
  return out;
}
