// Обвал целиком. Тяжёлая бомба валит не стены по одной, а часть дома сразу: всё, что в ней было, разом выходит из расчёта.
// Панели падают своими же готовыми моделями — новых сеток и тел никто не строит, меняется только их место на экране (falls.js).
// Объём снесённого ложится под дом одной горой (heap.mound), и лишь пара десятков глыб летит с настоящей физикой.

import { clamp, noise2 } from '../core/math.js';
import { surge } from '../blast.js';
import { ruin } from './ruin.js';

const LOOSE = 1.7, PAVE = 8.5; // во сколько раз бой объёмнее целой стены; круче этого гора не растёт

/** Какая часть дома уходит: [p — место взрыва в доме, r — вполовину меньше ширины пролома, from — ближе этого не остаётся ничего]. */
function zone(D, b, p, r, from) {
  const s = D.rng() * 90, L = b.size.len, all = r > 30, low = r > 11 ? -9 : p[1] - r * 0.95 - 0.8;
  const wide = (x, y) => Math.abs(x - p[0]) < r * (all ? 0.9 + 0.1 * noise2(y * 0.5 + s, 3) : 0.62 + 0.3 * clamp((y - p[1]) / 9, 0, 1) + 0.55 * noise2(y * 0.55 + s, x > p[0] ? 3 : 8)); // край обвала на каждом этаже свой
  const stays = (x, y) => { if (y < low || !wide(x, y)) return true; const e = Math.min(x, L - x); return all && Math.abs(x - p[0]) > from && y < 8 * clamp(1 - e / 5, 0, 1) * (0.9 * noise2(x * 0.5 + s, y * 0.4)); }; // кусок торца, который устоял
  return { stays, low, all };
}

export class Collapse {
  constructor(D) { this.D = D; this.jobs = []; this.solo = 0; this.lost = []; }
  clear() { this.jobs.length = this.lost.length = 0; this.solo = 0; }
  get busy() { return this.jobs.length > 0; }

  /** Наметить обвал. Всё, что уходит, помечаем сразу: остальным последствиям взрыва эти стены больше не интересны. */
  raze(b, p, P, r, from) {
    const { D } = this, S = b.size, off = Math.max(0, Math.abs(p[2]) - S.depth); r = Math.sqrt(Math.max(0, r * r - off * off)); if (r < 2) return; // рвануло сбоку от секции — ей достаётся меньше
    this.at = P; const z = zone(D, b, p, r, from); if (this.topple(b, p, P, r, z) && !this.jobs.at(-1).left) this.lost.push(b);
  }

  /**
   * Рядом рухнул дом: этот стоит, но досталось и ему. Торец к завалу разорван: чем выше этаж, тем глубже, видны комнаты в разрезе и свисают плиты.
   * Из фасада, который смотрел на взрыв, волна вырвала панели — ближе чаще, дальше реже.
   */
  tear(b) {
    const { D } = this, S = b.size; if (b.razing || b.gone || b.torn || S.floors < 3) return;
    const gap = (x, z) => { const w = b.toWorld([x, 3, z]); let g = 99; for (const o of this.lost) { const q = o.toRest(w); g = Math.min(g, Math.hypot(Math.max(0, -q[0], q[0] - o.size.len), Math.max(0, Math.abs(q[2]) - o.size.depth))); } return g; };
    const s = D.rng() * 90, Dp = S.depth, ends = [0, S.len].map((x) => { const g = Math.min(gap(x, 0), gap(x, Dp), gap(x, -Dp)); return g > 20 ? null : { x, k: g < 2 ? 1 : 0.8 * (1 - g / 26), top: 2.6 + 3.2 * D.rng() }; }), side = [-1, 1].map((z) => { const a = []; for (let x = 0; x <= S.len + 2; x += 3) a.push(clamp(1 - gap(x, z * Dp) / 24, 0, 1)); return a; });
    const P = this.at || b.toWorld([S.len / 2, 5, 0]), from = b.toRest(P); if (!ends.some(Boolean) && !side.flat().some((v) => v > 0.05)) return; b.torn = true;
    const deep = (e, y, z) => { const f = Math.max(0, Math.floor((y - 1) / 2.7)); return y < 1 ? -1 : e.k * (e.top * (f / S.floors) ** 0.8 + 3.4 * (noise2(f * 0.55 + s + e.x, z * 0.12 + 5) - 0.42) + 1.5 * (noise2(f * 1.7 + s, z * 0.4) - 0.5)); };
    const stays = (x, y, z, el) => {
      for (const e of ends) if (e && Math.abs(x - e.x) < deep(e, y, z)) return false;
      if (!el?.outer || y < 1 || Math.abs(z) < Dp - 0.9 || Math.sign(from[2]) !== Math.sign(z)) return true; return noise2(x * 0.31 + s, y * 0.29, 7) * 0.75 + noise2(x * 1.3, y * 1.1 + s, 3) * 0.25 > 0.72 * side[z > 0 ? 1 : 0][clamp(Math.round(x / 3), 0, side[0].length - 1)];
    };
    const p = [clamp(from[0], 0, S.len), S.height * 0.55, 0]; this.topple(b, p, b.toWorld(p), 7, { stays, low: 1, all: false }, ends.filter((e) => e && e.k > 0.3).map((e) => clamp(e.x, 1, S.len - 1)));
  }

  /** Всё, что не stays, — в обвал. */
  topple(b, p, P, r, { stays, low, all }, bite = null) {
    const { D } = this, S = b.size, y0 = Math.max(1, low), list = []; let vol = 0, left = 0, brick = 0, x0 = 1e9, x1 = -1e9;
    const at = (x, y, z) => D.born + 0.05 + surge(Math.hypot(x - p[0], (y - p[1]) * 0.7, z - p[2])) * 1.6 + Math.max(0, y - y0) * 0.045, now = bite ? D.time - D.born + 0.1 : 0;
    for (const el of b.elements) {
      if (el.razed || !el.cells.size) continue; const [x, y, z] = el.pos, v = el.w * el.h * el.t;
      if (stays(x, y, z, el) || (!all && !bite && el.spine && Math.abs(x - p[0]) > r * (r > 11 ? 0.6 : 0) && D.rng() < 0.5)) { left += v; continue; }
      el.razed = true; vol += v; if (!el.reinf) brick += v; x0 = Math.min(x0, el.lo[0]); x1 = Math.max(x1, el.hi[0]); list.push({ el, d: Math.hypot(x - p[0], y - p[1], z - p[2]), at: now + at(x, y, z) + D.rng() * 0.07 });
    }
    if (!list.length) return false;
    if (!bite && left < vol * (all ? 0.45 : 0.07)) { for (const el of b.elements) if (!el.razed && el.cells.size) { el.razed = true; list.push({ el, d: 99, at: at(...el.pos) + 0.1 }); } left = 0; x0 = 0; x1 = S.len; } // от секции осталась пара панелей: одни они не стоят
    for (const q of [...b.dorm, ...D.props]) if (q.building === b) { const t = q.dormant ? q.pos : b.toRest(Object.values(q.body.translation())); if (!left || !stays(t[0], t[1], t[2])) list.push({ q, at: now + at(t[0], t[1], t[2]) + 0.06 }); }
    list.sort((a, c) => a.at - c.at); if (D.time > (this.quiet || 0)) this.solo = 0; this.quiet = D.time + 4; // глыбы с физикой — общие на все секции одного взрыва
    const job = { b, p, P, r, list, i: 0, vol, left, x0, x1, core: Math.min(6.5, r * 0.34), last: list.at(-1).at }; this.jobs.push(job); b.razing = true; b.scarred = true;
    const end = job.last - D.time, H = S.height; if (!bite) D.hooks.slump?.(b.toWorld([(x0 + x1) / 2, 0, 0]), Math.min(r, S.len / 2), H);
    if (!bite) D.hooks.mound?.({ b, x0: x0 <= 1.5 ? -1e3 : x0, x1: x1 >= S.len - 1.5 ? 1e3 : x1, vol: vol * LOOSE, brick: brick / Math.max(1, vol), wait: 0.5 + Math.max(0, y0 - 2) * 0.03, dur: end + 0.5, cap: PAVE });
    job.edges = bite || [x0 > 1.5 ? x0 : null, x1 < S.len - 1.5 ? x1 : null].filter((v) => v !== null); return true;
  }

  /** Раз в кадр, не дольше ms: убрать из расчёта то, чей черёд пришёл. */
  update(ms) {
    const { D } = this, t0 = performance.now(); let n = 0;
    for (let j = this.jobs.length - 1; j >= 0; j--) {
      const J = this.jobs[j], { b, list } = J;
      if (b.gone) { this.jobs.splice(j, 1); continue; }
      while (J.i < list.length && list[J.i].at <= D.time) { const o = list[J.i++]; try { if (o.el) this.fell(J, o); else if (o.q.alive) this.toss(o.q); } catch (e) { D.fault(e); } if ((++n & 3) === 0 && performance.now() - t0 > ms) return; }
      if (J.i < list.length) continue; this.jobs.splice(j, 1); this.finish(J); // секция легла: смотрим, кто остался стоять рядом
      if (!J.left) D.after(0.15, () => { for (const q of [...D.buildings]) this.tear(q); });
    }
  }

  fell(J, { el, d }) {
    const { D } = this, { b, p } = J, L = Math.max(0.5, d), mid = b.toWorld(el.pos), live = [...el.cells].filter((c) => !c.cluster && !c.dead); if (!live.length) { el.building.wipe(el); return; }
    const out = Math.sign(el.pos[2] || D.rng() - 0.5), low = el.pos[1] < 4, k = clamp(1.2 - d / (J.core * 3.2), 0, 1), push = [((el.pos[0] - p[0]) / L) * 9 * k + (D.rng() - 0.5) * 1.6, ((el.pos[1] - p[1]) / L) * 6 * k + (low ? 0.4 : -1.2), ((el.pos[2] - p[2]) / L) * 9 * k + out * (el.outer ? 1 + 2.6 * D.rng() : 0.4 * D.rng())], v = D.turn(b, push);
    const big = el.reinf || el.w * el.h < 14; // настоящими глыбами летит немногое: наружные стены и крыша, что ближе к взрыву
    if (d > J.core * 0.55 && !el.soft && big && el.kind !== 'flight' && this.solo < D.solos && D.rng() < (el.outer ? 0.34 : 0.05) * (d < J.core * 3 ? 1.4 : 0.55)) { this.solo++; for (const part of D.carve(live)) D.spawnCluster(b, part, null, { dv: v, spin: 1.3, fly: true }); D.fixDecor([el]); return; }
    for (const g of el.glass) { g.broken = true; D.hooks.glassGone?.(g, b); } // и зубья уже выбитых стёкол тоже
    for (const q of el.decor) { q.gone = true; if (q.leaf) { const f = q.leaf; if (f.alive) this.toss(f); } }
    D.hooks.fall?.({ obj: el, b, pos: mid, v, near: d < J.core });
    if (d < J.core && D.rng() < 0.5) D.hooks.shards({ pos: mid, vel: v, spread: 1.2, count: 14, kind: el.reinf ? 'concrete' : 'brick', size: 0.2 });
    for (const c of live) D.dropCollider(c); b.wipe(el);
  }

  /** Мебель падает вместе с полом. */
  toss(q) { const { D } = this, t = q.body.translation(); D.hooks.fall?.({ obj: q, b: q.building, pos: [t.x, t.y + 0.4, t.z], v: [0, -1, 0], prop: true }); D.removeProp(q, false); }

  finish(J) {
    const { D } = this, { b, p, P, r, edges } = J, M = b.size; b.razing = false; b.dirty = true; D.due(b, 0.05);
    // всё, что лежало на упавших этажах и рядом, хоронит гора
    for (const k of [...D.clusters]) { if (!k.frozen && !k.resting) continue; const t = k.body.translation(), q = b.toRest([t.x, t.y, t.z]); if (q[0] > J.x0 && q[0] < J.x1 && Math.abs(q[2]) < M.depth) { if (q[1] < 3) D.removeCluster(k); else D.wake(k); } }
    if (!J.left) return; for (const x of edges) for (const [t, late] of [[0.25, false], [0.9, true], [2, false]]) D.after(t, () => { if (!b.gone) ruin(D, b, b.toWorld([x, clamp(p[1], 3, M.height - 3), 0]), r, 1, late, (el) => Math.abs(el.pos[0] - x) < 3.6); });
  }
}
