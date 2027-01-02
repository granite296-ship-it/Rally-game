// Чем занять пустоту между домами: ряды гаражей, парковки, площадки, будки, погреба, теплотрасса, беседки, мусорные площадки, стройка.
// Ищет свободные места на плане карты и раскладывает там вещи. Одинаковое зерно — одинаковый двор.

import { PI, SEC, BAY, at, dice } from './kit.js';

const Q = 1; // клетка разметки, м
const WORDS = [['ШАУРМА', '#c8641c'], ['КОФЕ', '#6a4a2c'], ['ПРОДУКТЫ', '#b02318'], ['ЦВЕТЫ', '#a03a78'], ['ОВОЩИ', '#2f7a3a'], ['ПЕЧАТЬ', '#1f5a9a'], ['РЕМОНТ ОБУВИ', '#4a5a66'], ['КВАС', '#a8741c'], ['ХЛЕБ', '#b8862c'], ['РЫБА', '#1f6a8a']];

/** Занятое место: 1 — нельзя ничего, 2 — роща, сюда только мелочь. */
class Plot {
  constructor([hx, hz]) { this.hx = hx; this.hz = hz; this.w = Math.ceil((2 * hx) / Q); this.h = Math.ceil((2 * hz) / Q); this.m = new Uint8Array(this.w * this.h); }
  at(x, z) { const i = Math.floor((x + this.hx) / Q), j = Math.floor((z + this.hz) / Q); return i < 0 || j < 0 || i >= this.w || j >= this.h ? 1 : this.m[i + j * this.w]; }
  *over(x, z, hx, hz, a, pad = 0) { const c = Math.cos(a), s = Math.sin(a), X = hx + pad, Z = hz + pad, nx = Math.max(1, Math.ceil((2 * X) / 0.9)), nz = Math.max(1, Math.ceil((2 * Z) / 0.9)); for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) { const u = -X + (2 * X * i) / nx, v = -Z + (2 * Z * j) / nz; yield [x + u * c + v * s, z - u * s + v * c]; } }
  take(x, z, hx, hz, a, pad = 0, v = 1) { for (const [p, q] of this.over(x, z, hx, hz, a, pad)) { const i = Math.floor((p + this.hx) / Q), j = Math.floor((q + this.hz) / Q); if (i >= 0 && j >= 0 && i < this.w && j < this.h && this.m[i + j * this.w] !== 1) this.m[i + j * this.w] = v; } }
  free(x, z, hx, hz, a, pad = 0, woods = false) { for (const [p, q] of this.over(x, z, hx, hz, a, pad)) { const v = this.at(p, q); if (v === 1 || (v && !woods)) return false; } return true; }
  line(pts, w) { for (let i = 1; i < pts.length; i++) { const [a, b] = pts[i - 1], [c, d] = pts[i], l = Math.hypot(c - a, d - b); this.take((a + c) / 2, (b + d) / 2, l / 2 + w * 0.3, w / 2, Math.atan2(-(d - b), c - a)); } }
}

/**
 * M — что уже есть на карте (списки дополняются на месте), want — сколько чего хочется, half — половины поля.
 * Возвращает YARD — новые дворовые вещи для world/yards.js.
 */
export function fill(M, want, { half, woods = [], taken = [], seed = 5, far = 46, keep = [], roam = 0.3 }) {
  const R = dice(seed * 7919 + 17), P = new Plot([half[0] + 4, half[1] + 4]), rr = (a, b) => a + (b - a) * R(), Y = { shells: [], huts: [], cellars: [], trash: [], tables: [], sport: [], pong: [], pipes: [], sites: [], heaps: [], dogs: [], lawns: [], spools: [] }, { SITES, ROADS, LOTS, PLAYS, RINKS, GARAGES, HUTS, KIOSKS, APRON, TRAILS } = M;
  for (const b of woods) for (const p of b) P.take(...p, 0, 2);
  for (const r of ROADS) P.line(r.pts, r.w + 2.4);
  for (const t of TRAILS) P.line(t[1], t[0] + 1.2); for (const t of M.WALKS || []) P.line(t[1], t[0] + 1.2);
  for (const s of SITES) { P.take(...s.c, s.n * SEC / 2 + 1.5, 7.4, s.yaw, 1); P.take(...at(s, 0, 9), s.n * SEC / 2 + 1.5, 3.4, s.yaw); for (let k = 0; k < s.n; k++) P.take(...at(s, (k - (s.n - 1) / 2) * SEC, 12), 1.8, 3.5, s.yaw); for (const q of [-4.5, 4.5]) P.take(...at(s, q * s.n, -15), 2.6, 1.2, s.yaw); }
  for (const l of LOTS) P.take(...l.c, (l.n * BAY) / 2, 3, l.yaw, 1); for (const [x, z, a] of PLAYS) P.take(x, z, 7.6, 6.4, a, 0.5); for (const r of RINKS) P.take(...r.c, r.hx, r.hz, r.yaw, 1); for (const g of GARAGES) P.take(...g.c, g.n * 1.55 + 0.3, 3.3, g.yaw, 0.6);
  for (const [x, z, a] of [...HUTS.tp, ...HUTS.stop]) P.take(x, z, 2.4, 2.4, a, 0.6); for (const [x, z, a] of KIOSKS) P.take(x, z, 3.2, 3, a, 0.6); for (const b of [...APRON, ...taken]) P.take(...b.slice(0, 5), 1);
  for (const [x, z, r] of keep) P.take(x, z, r, r, 0);

  /** Найти место для прямоугольника hx на hz у какого-нибудь дома; n — сколько раз, gap — не ближе к такому же. */
  const spot = (n, hx, hz, { pad = 1, gap = 0, woods: w = false, reach = far, turn = true, tries = 260 } = {}, fn) => {
    const old = []; let k = 0; for (let t = 0; t < n * tries && k < n; t++) {
      const s = SITES[Math.floor(R() * SITES.length)], L = (s.n * SEC) / 2, u = rr(-L - 24, L + 24), d = (R() < 0.5 ? 1 : -1) * rr(12, reach), p = R() < (w ? 0.35 : roam) ? [rr(-half[0], half[0]), rr(-half[1], half[1])] : at(s, u, d), a = s.yaw + (turn && R() < 0.5 ? PI / 2 : 0) + (R() < 0.5 ? PI : 0);
      if (Math.abs(p[0]) > half[0] - 6 || Math.abs(p[1]) > half[1] - 6 || (gap && old.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < gap)) || !P.free(...p, hx, hz, a, pad, w)) continue; P.take(...p, hx, hz, a, pad * 0.6); old.push(p); k++; fn(p, a, s);
    } return k;
  };
  /** Вдоль проезжей части: место боком к дороге, o — от края асфальта до середины. */
  const curb = (n, hx, hz, o, { main = false, gap = 20, pad = 0.4 } = {}, fn) => {
    const old = [], L = ROADS.filter((r) => !!r.main === main && !r.dirt); let k = 0; for (let t = 0; t < n * 420 && k < n; t++) {
      const r = L[Math.floor(R() * L.length)], i = 1 + Math.floor(R() * (r.pts.length - 1)), [a, b] = r.pts[i - 1], [c, d] = r.pts[i], l = Math.hypot(c - a, d - b); if (l < hx * 2 + 4) continue; const q = rr(hx + 2, l - hx - 2) / l, s = R() < 0.5 ? 1 : -1, tx = (c - a) / l, tz = (d - b) / l, e = r.w / 2 + o, p = [a + (c - a) * q - tz * s * e, b + (d - b) * q + tx * s * e], yaw = Math.atan2(tz * s, -tx * s); // лицом к дороге
      if (Math.abs(p[0]) > half[0] - 6 || Math.abs(p[1]) > half[1] - 6 || old.some((w) => Math.hypot(w[0] - p[0], w[1] - p[1]) < gap)) continue; const back = (e - r.w / 2 - 1.3) - hz; // полоса у самой дороги занята обочиной: проверяем то, что дальше
      const dx = -tz * s, dz = tx * s, m = Math.max(0, 0.9 - back); if (!P.free(p[0] + dx * m, p[1] + dz * m, hx, hz - m / 2, yaw, pad)) continue; P.take(...p, hx, hz, yaw, 0.8); old.push(p); k++; fn(p, yaw);
    } return k;
  };
  const W = (k) => want[k] || 0, got = {};
  got.lots = curb(W('lots'), 5 * BAY, 3, 3.1, { gap: 34 }, (p, a) => LOTS.push({ c: p, yaw: a, n: 10 })) + curb(W('bays'), 3 * BAY, 3, 3.1, { gap: 22 }, (p, a) => LOTS.push({ c: p, yaw: a, n: 6 }));
  got.garages = spot(W('garages'), 9.6, 6.4, { gap: 90, reach: 60 }, (p, a) => { const g = { c: [p[0] - 2.9 * Math.sin(a), p[1] - 2.9 * Math.cos(a)], yaw: a, n: 6 }; GARAGES.push(g); APRON.push([p[0] + 3.4 * Math.sin(a), p[1] + 3.4 * Math.cos(a), 9.4, 2.9, a]); });
  got.build = spot(W('build'), 11, 9, { gap: 160, reach: 62 }, (p, a) => Y.sites.push([...p, a]));
  got.rinks = spot(W('rinks'), 10, 5.4, { gap: 110 }, (p, a) => RINKS.push({ c: p, yaw: a, hx: 9.5, hz: 4.9 }));
  got.pipes = spot(W('pipes'), 21, 0.9, { gap: 60, pad: 0.6, reach: 40 }, (p, a) => { const b = { c: p, yaw: a }; for (let i = 0; i < 7; i++) Y.pipes.push([...at(b, (i - 3) * 6, 0), a, i === 3 ? 1 : 0]); });
  got.plays = spot(W('plays'), 7.6, 6.4, { gap: 48 }, (p, a) => PLAYS.push([...p, a + 0.1]));
  const shells = (m) => (p, a) => { const b = { c: p, yaw: a }, h = m * 1.78; for (let i = 0; i < m; i++) if (m < 4 || R() < 0.9) Y.shells.push([...at(b, (i - (m - 1) / 2) * 3.55, -1.9), a + rr(-0.03, 0.03), Math.floor(R() * 4)]); TRAILS.push([3.6, [at(b, -h, 2.6), at(b, h, 2.6)]]); };
  got.shells = spot(W('shells'), 9.2, 5.2, { gap: 40 }, shells(5)); got.shells += spot(Math.round((W('shells') - got.shells) * 1.5), 5.6, 5, { gap: 26, pad: 0.5 }, shells(3));
  got.tp = spot(W('tp'), 2.1, 2.1, { gap: 70, reach: 34 }, (p, a) => HUTS.tp.push([...p, a]));
  got.kiosks = curb(W('kiosks'), 3.3, 2, 4.6, { main: true, gap: 60, pad: 0.6 }, (p, a) => KIOSKS.push([...p, a, ...WORDS[KIOSKS.length % WORDS.length]]));
  got.cellars = spot(W('cellars'), 6, 3.2, { gap: 60, pad: 0.8 }, (p, a) => { const b = { c: p, yaw: a }; for (let i = 0; i < 3; i++) Y.cellars.push([...at(b, (i - 1) * 4.1, 0), a + rr(-0.06, 0.06)]); });
  got.trash = curb(W('trash'), 3, 2, 3.2, { gap: 44 }, (p, a) => { Y.trash.push([...p, a]); (M.BINS2 ??= []).push(...[-1.55, 0, 1.55].map((u) => [...at({ c: p, yaw: a }, u, -0.35), a + rr(-0.08, 0.08)])); });
  got.dogs = spot(W('dogs'), 7, 5, { gap: 120, pad: 0.8 }, (p, a) => Y.dogs.push([...p, a]));
  got.sport = spot(W('sport'), 4.2, 2.8, { gap: 55, pad: 0.7, woods: true }, (p, a) => Y.sport.push([...p, a]));
  got.huts = spot(W('huts'), 2.1, 2.1, { gap: 34, pad: 0.7, woods: true }, (p, a) => Y.huts.push([...p, a]));
  got.pong = spot(W('pong'), 2.4, 1.8, { gap: 50, pad: 0.6, woods: true }, (p, a) => Y.pong.push([...p, a]));
  got.tables = spot(W('tables'), 1.6, 1.4, { gap: 26, pad: 0.5, woods: true, reach: 30 }, (p, a) => Y.tables.push([...p, a]));
  got.heaps = spot(W('heaps'), 2, 1.6, { gap: 40, pad: 0.5 }, (p, a) => Y.heaps.push([...p, a, Math.floor(R() * 2)]));
  got.lawns = spot(W('lawns'), 2.2, 2.2, { gap: 22, pad: 0.5, reach: 30 }, (p, a) => Y.lawns.push([...p, a]));
  got.spools = spot(W('spools'), 1.2, 1.2, { gap: 50, pad: 0.4, reach: 30 }, (p, a) => Y.spools.push([...p, a]));
  // куда нельзя сажать деревья: [x, z, пол-длины, пол-ширины, угол]
  const box = (l, hx, hz) => l.map(([x, z, a]) => [x, z, hx, hz, a]); Y.boxes = [...box(Y.shells, 1.9, 3.4), ...box(Y.huts, 2, 2), ...box(Y.cellars, 1.9, 2.6), ...box(Y.trash, 2.8, 1.8), ...box(Y.sport, 4, 2.6), ...box(Y.pong, 2, 1.4), ...box(Y.pipes, 3, 0.8), ...box(Y.sites, 11, 9), ...box(Y.dogs, 7, 5), ...box(Y.tables, 1.4, 1.2), ...box(Y.heaps, 1.8, 1.5), ...box(Y.lawns, 1.6, 1.6), ...box(Y.spools, 1, 1)]; Y.got = got; return Y;
}
