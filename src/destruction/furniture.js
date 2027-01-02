// Мебель ломается по частям: дверцу отбило, полка выпала, матрас порвало, ножка подломилась. Что отлетело крупным куском — отдельная вещь со своей физикой,
// мелкое рассыпается на щепки. Метки частей — q[10] у коробок (world/flats.js). Сгоревшая мебель остаётся обугленным каркасом.

import { clamp, conj, quatRotate, rigidAt } from '../core/math.js';
import { L } from '../world/layers.js';

const FOAM = 0xe9cf84, soft = (q) => q[6] === L.FABRIC;

export class Furniture {
  constructor(D) { this.D = D; }

  /** Точка мира в координатах вещи. */
  local(p, w) { const t = p.body.translation(); return quatRotate(conj(p.body.rotation()), w[0] - t.x, w[1] - t.y, w[2] - t.z, [0, 0, 0]); }
  unfold(p) { if (p.open) { p.boxes = p.open(this.D.rng); p.open = null; } }

  /**
   * Вещи досталось. E — сила: 0,3 — пуля, 0,6 — кинуло об пол, 1 — взрыв рядом; больше 1,25 не остаётся ничего.
   * P — откуда или куда ударило. o: { vel — куда летят части, hole — точечный удар, страдает ближайшее }.
   */
  hurt(p, P, E, o = {}) {
    const { D } = this; if (!p.alive) return; if (p.door) { const t = p.body.translation(); D.doors.blast(p, P || [t.x + 0.3, t.y - 0.6, t.z + 0.3], P ? E : E * 0.5); return; }
    if (p.burnt) E *= 2; const kill = () => D.removeProp(p, true, { from: P, power: clamp(E, 0.5, 2), vel: o.vel, burnt: p.burnt });
    if (p.boom || E > 1.25 || (p.hurts || 0) > 3 || (!p.open && !p.boxes.some((q) => q[10]))) { kill(); return; }
    this.unfold(p); const rng = D.rng, parts = new Map(); for (const q of p.boxes) { const k = q[10]; if (!k) continue; const a = parts.get(k); if (a) a.push(q); else parts.set(k, [q]); }
    const s = P ? this.local(p, P) : [0, p.size[1] * rng(), 0], far = [], body = p.size[0] + p.size[1];
    for (const [k, a] of parts) { const c = [0, 1, 2].map((i) => a.reduce((v, q) => v + q[i], 0) / a.length); far.push([k, a, c, Math.hypot(c[0] - s[0], c[1] - s[1], c[2] - s[2]) / body]); } far.sort((a, b) => a[3] - b[3]);
    const d0 = far[0]?.[3] ?? 0, fall = o.hole ? 9 : 2.6 - 1.6 * E, out = []; let torn = false;
    for (const [k, a, c, d] of far) { const q = clamp(E * 1.25, 0, 0.96) * Math.exp(-(d - d0) * fall); if (k === 'm' && !p.torn && rng() < q * 1.6) { torn = true; continue; } if (rng() < q) out.push([k, a, c]); }
    if (!out.length && !torn) { if (far.length) out.push(far[0].slice(0, 3)); else { kill(); return; } }
    const gone = new Set(out.map((q) => q[0])), keep = p.boxes.filter((q) => !gone.has(q[10])); if (torn) this.rip(p, keep);
    const V = (A) => A.reduce((v, q) => v + q[3] * q[4] * q[5], 0), left = V(keep) / Math.max(1e-6, V(p.boxes)); if (keep.length < 2 || left < 0.16) { kill(); return; }
    p.hurts = (p.hurts || 0) + 1; p.boxes = keep; for (const [, a, c] of out) this.fling(p, a, c, P, E, o.vel); if (torn) D.hooks.fluff?.(p, P, E);
    p.m = Math.max(2, p.m * clamp(left, 0.35, 1)); this.fit(p); D.hooks.propAdded(p); const t = p.body.translation(); D.hooks.knock?.([t.x, t.y + p.size[1] / 2, t.z], p.metal ? 'metal' : 'wood', 2600 * E);
    if (!o.calm && (!p.dormant || E > 0.3 || out.some((q) => /^l\d/.test(q[0])))) { if (p.dormant) D.rouse(p); else D.freeProp(p); if (!p.dormant && P) { D.shove(p.body, p.m, P, clamp(4.5 * E * (o.hole ? 0.3 : 1), 0, 7)); p.hit = D.time; } } p.building.scarred = true;
  }

  /** Отлетевшая часть: лист или подушка — целиком, остальное — щепой. */
  fling(p, a, c, P, E, vel) {
    const { D } = this, rng = D.rng, t = p.body.translation(), Q = p.body.rotation(), at = rigidAt(t, Q); let lo = [9, 9, 9], hi = [-9, -9, -9]; for (const q of a) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], q[i] - q[3 + i] / 2); hi[i] = Math.max(hi[i], q[i] + q[3 + i] / 2); }
    const size = hi.map((v, i) => Math.max(0.012, v - lo[i])), big = [...size].sort((x, y) => y - x), whole = big[1] > 0.17 && big[0] < 2.4 && !p.burnt && D.stats.props < 90 && D.props.size < 160 && rng() < 0.75, w = at(c, [0, 0, 0]), dir = P ? [w[0] - P[0], w[1] - P[1], w[2] - P[2]] : [rng() - 0.5, 0.3, rng() - 0.5], l = Math.max(0.4, Math.hypot(...dir)), v = 1 + 5 * E * rng();
    const u = vel ? vel.map((x) => x * (0.5 + 0.5 * rng())) : [(dir[0] / l) * v, (dir[1] / l) * v * 0.6 + 1.2 * E, (dir[2] / l) * v]; if (!whole) { D.hooks.shatter({ boxes: a, at, q: Q, from: P, power: clamp(E, 0.3, 1.2), vel: u.map((x) => x * 0.5), char: p.char || 0 }); return; }
    const mid = lo.map((x, i) => x + size[i] / 2), m = clamp(size[0] * size[1] * size[2] * (soft(a[0]) ? 60 : p.metal ? 900 : 550), 0.6, 25), r = () => (rng() - 0.5) * (2 + 8 * E);
    D.addProp(p.building, { name: soft(a[0]) ? 'cushion' : 'board', part: true, metal: p.metal, fuel: p.metal ? 0 : 8, size, m, centered: true, boxes: a.map((q) => [q[0] - mid[0], q[1] - mid[1], q[2] - mid[2], ...q.slice(3, 10), 0, q[11]]), pos: at(mid, [0, 0, 0]), yaw: 0, char: p.char || 0 }, { dynamic: true, world: true, rot: Q, vel: u, ang: [r(), r(), r()] });
  }

  /** Матрас порвало: клочья ткани по краям дыры, наружу лезет поролон. */
  rip(p, keep) {
    const i = keep.findIndex((q) => q[10] === 'm'); if (i < 0) return; const q = keep[i], rng = this.D.rng, n = 5, L0 = q[5], out = []; p.torn = true; const g = 1 + Math.floor(rng() * 3), side = rng() < 0.5 ? -1 : 1;
    for (let k = 0; k < n; k++) { const z = q[2] - L0 / 2 + (L0 * (k + 0.5)) / n, cut = k === g ? 0.34 + 0.3 * rng() : Math.abs(k - g) === 1 ? 0.10 + 0.16 * rng() : 0, w = q[3] * (1 - cut); out.push([q[0] - (side * q[3] * cut) / 2, q[1], z, w, q[4], L0 / n + 0.002, q[6], q[7], 0, 0, `m${k}`, 0]);
      if (cut) { out.push([q[0] + side * (w / 2 + 0.01), q[1] - 0.012, z, q[3] * cut * 0.9, q[4] * 0.62, (L0 / n) * 0.9, L.FABRIC, FOAM, 0, 0, `m${k}`, [1, (rng() - 0.5) * 0.3]]); for (let j = 0; j < 3; j++) out.push([q[0] + side * (w / 2 + rng() * 0.14), q[1] + q[4] / 2 + 0.01 + rng() * 0.03, z + (rng() - 0.5) * 0.3, 0.16 + 0.1 * rng(), 0.006, 0.07 + 0.08 * rng(), q[6], q[7], 0, 'yy', `m${k}`, [j & 1 ? 0 : 2, (rng() - 0.5) * 1.4]]); } }
    keep.splice(i, 1, ...out); for (let k = keep.length - 1; k >= 0; k--) if (keep[k][10] === 'bl' && rng() < 0.7) keep.splice(k, 1);
  }

  /** Коллайдер по тому, что осталось. */
  fit(p) {
    let lo = [9, 9, 9], hi = [-9, -9, -9]; for (const q of p.boxes) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], q[i] - q[3 + i] / 2); hi[i] = Math.max(hi[i], q[i] + q[3 + i] / 2); }
    p.size = hi.map((v, i) => Math.max(0.03, v - lo[i])); p.off = lo.map((v, i) => v + p.size[i] / 2); p.collider.setHalfExtents({ x: p.size[0] / 2, y: p.size[1] / 2, z: p.size[2] / 2 }); p.collider.setTranslationWrtParent({ x: p.off[0], y: p.off[1], z: p.off[2] }); p.collider.setMass(p.m);
  }

  /** Догорело: ткань и тонкое обратилось в пепел, стоит чёрный каркас. Раз в несколько раз не выдерживает и он. */
  burnt(p) {
    const { D } = this, rng = D.rng; p.char = 1; if (!p.alive) return; if (p.part || p.flat || p.boom || (!p.open && !p.boxes.some((q) => q[10])) || rng() < 0.12) { D.removeProp(p, true, { power: 0.15, burnt: true }); return; }
    this.unfold(p); const drop = new Map(), gone = [], keep = []; for (const q of p.boxes) { const k = q[10]; if (soft(q)) continue; if (k && !drop.has(k)) drop.set(k, rng() < (/^[lsr]\d/.test(k) ? 0.16 : 0.5)); if (k && drop.get(k)) gone.push(q); else keep.push(q); }
    if (keep.length < 2) { D.removeProp(p, true, { power: 0.15, burnt: true }); return; }
    const t = p.body.translation(), Q = p.body.rotation(); if (gone.length) D.hooks.shatter({ boxes: gone, at: rigidAt(t, Q), q: Q, power: 0.12, char: 1 });
    p.boxes = keep.map((q) => { const c = [...q]; if (c[10] && rng() < 0.5) { const i = 3 + (c[3] >= c[4] && c[3] >= c[5] ? 0 : c[4] >= c[5] ? 1 : 2); c[i] *= 0.72 + 0.26 * rng(); } if (!c[11] && c[10] && rng() < 0.35) c[11] = [Math.floor(rng() * 3), (rng() - 0.5) * 0.16]; return c; }); // обгоревшие доски короче и повело
    p.burnt = true; p.fuel = 0; p.m = Math.max(2, p.m * 0.5); this.fit(p); D.hooks.propAdded(p); p.building.scarred = true; if (!p.dormant) D.freeProp(p);
  }
}
