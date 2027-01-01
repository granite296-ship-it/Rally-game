// Здание по настоящему контуру: школа, садик, супермаркет, спортзал. Контур любой, лишь бы углы были прямые, хоть с внутренним двором.
// Это одно цельное здание: общие перекрытия, наружные стены по контуру, внутри комнаты, коридоры и лестницы, сверху крыша.

import { Kit, rack, cooler, till, crate, desk, generator, boiler, board, BRICK, WOODEN } from './halls.js';
import { F } from './flats.js';
import { L } from './layers.js';

const T = 0.3, TI = 0.2, TS = 0.22, PLATE = 0.15, STEP = 6.3; // стена снаружи, стена внутри, перекрытие, пол на земле, шаг комнат

/** Виды: высота этажа, окна [ширина, высота, от пола, шаг], отделка, чем заставлено. */
const LOOK = {
  school: { H: 3.5, win: [2.0, 2.05, 0.85, 2.9], skin: { ...BRICK, tint: 0xc9ccca }, band: 0x7c8488, room: 'class', open: 0.16 },
  kinder: { H: 3.1, win: [1.9, 1.6, 0.8, 2.9], skin: { ...BRICK, front: L.MOSAIC, tint: 0xf2e4c0 }, band: 0x5f9a8a, room: 'play', open: 0.16 },
  office: { H: 3.1, win: [1.7, 1.6, 0.85, 2.9], skin: { ...BRICK, tint: 0xe9dfca }, band: 0x6a7a8a, room: 'desk', open: 0.2 },
  boiler: { H: 3.8, win: [1.5, 1.9, 1.1, 3.1], skin: { ...BRICK, tint: 0xfbf9f2 }, band: 0x9a9c98, room: 'plant', open: 1 },
  mart: { H: 4.3, win: [2.1, 1.3, 1.6, 3.1], skin: { ...BRICK, front: L.SHEET, tint: 0xe6e8e6, dens: 1100 }, band: 0xc23a2c, room: 'shop', open: 1, glass: true },
  gym: { H: 7.4, win: [2.2, 2.2, 4.2, 3.1], skin: { ...BRICK, tint: 0xe8dcc4 }, band: 0xa8503a, room: 'gym', open: 1 },
};
const split = (v) => { const out = [v[0]], of = []; for (let i = 0; i + 1 < v.length; i++) { const n = Math.max(1, Math.ceil((v[i + 1] - v[i]) / STEP - 0.12)); for (let k = 1; k <= n; k++) { out.push(v[i] + ((v[i + 1] - v[i]) * k) / n); of.push(i); } } return [out, of]; };

/**
 * o: { id, look, floors, pos, yaw, xs, zs, plan, text, bg, seed, name } — xs и zs линии сетки в координатах дома (x от 0, z вокруг нуля),
 * wings — крылья под двускатной крышей: [x0, x1, z0, z1, вдоль какой оси конёк, уклон]; нет их — крыша плоская.
 * plan[i][j] = '1', где между линиями i, i+1 и j, j+1 стоит здание. +z — лицевая сторона.
 */
export function* planCivic(o) {
  const look = LOOK[o.look], { H } = look, { floors } = o, [X, ix] = split(o.xs), [Z, iz] = split(o.zs), len = X.at(-1), D = Z.at(-1), nx = ix.length, nz = iz.length;
  const K = new Kit({ x: 0, z: 0, yaw: 0, len, depth: D, name: o.name, kind: `civic-${o.id}`, seed: o.seed || 5, skin: look.skin }), R = K.R, B = K.B; B.pos = [...o.pos]; B.yaw = o.yaw; B.quat = { x: 0, y: Math.sin(o.yaw / 2), z: 0, w: Math.cos(o.yaw / 2) }; B.outer = true;
  const In = (i, j) => i >= 0 && j >= 0 && i < nx && j < nz && o.plan[ix[i]][iz[j]] === '1', y0 = (f) => (f ? f * H : PLATE), cap = floors * H, pitched = !!o.wings;
  let n = 0;

  // ---------------------------------------------------------------- где лестницы и входы
  const stairs = new Map(), at = (i, j) => i * 100 + j;
  if (floors > 1) for (const far of [34, 18, 0]) { if (stairs.size) break; for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    if (!In(i, j) || X[i + 1] - X[i] < 4 || Z[j + 1] - Z[j] < 4.6) continue; const s = In(i, j - 1) ? 1 : In(i, j + 1) ? -1 : 0; if (!s || In(i, j + s)) continue; // дверь на площадку с одной стороны, окно с другой
    if ([...stairs.values()].every((q) => Math.hypot(X[q.i] - X[i], Z[q.j] - Z[j]) > far)) stairs.set(at(i, j), { i, j, s });
  } }
  const faces = []; for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) if (In(i, j)) for (const s of [1, -1]) if (!In(i, j + s) && !stairs.has(at(i, j)) && X[i + 1] - X[i] > 4) faces.push([i, j, s, (s > 0 ? Z[j + 1] : -Z[j]) * 3 - Math.abs((X[i] + X[i + 1]) / 2 - len / 2) + (s > 0 ? 400 : 0)]);
  faces.sort((a, b) => b[3] - a[3]); const doors = new Set(), front = faces[0]; for (const q of [front, faces.find((f) => f[2] < 0), faces.find((f) => f !== front && Math.hypot(X[f[0]] - X[front[0]], Z[f[1]] - Z[front[1]]) > 30)]) if (q) doors.add(`${q[0]},${q[1]},${q[2]}`);

  // ---------------------------------------------------------------- наружные стены
  const outer = (axis, i, j, s) => { // axis x — стена вдоль x, с наружной стороны s по z
    const ax = axis === 'x', A = ax ? X : Z, k = ax ? i : j, side = (d) => (ax ? [In(i + d, j), In(i + d, j + s)] : [In(i, j + d), In(i + s, j + d)]);
    const ends = [-1, 1].map((d) => { const [body, beyond] = side(d); return !body ? (ax ? T : 0) : beyond ? (ax ? -T : 0) : 0; }), a = A[k] - ends[0], b = A[k + 1] + ends[1], p = (ax ? Z[s > 0 ? j + 1 : j] : X[s > 0 ? i + 1 : i]) + (s * T) / 2, W = A[k + 1] - A[k], c = (A[k] + A[k + 1]) / 2;
    const st = stairs.get(at(i, j)), face = ax && s > 0;
    for (let f = 0; f < floors; f++) {
      const lo = f ? f * H - TS : 0, hi = (f + 1) * H - TS + (f === floors - 1 ? TS + (pitched ? 0 : 0.62) : 0), door = ax && !f && doors.has(`${i},${j},${s}`), glassy = look.glass && face && !f, [ww, wh, sill, pitch] = look.win;
      const yw = y0(f) + sill, holes = []; let m = Math.floor((W - 0.55) / pitch);
      if (glassy) holes.push(door ? [c - W / 2 + 0.5, 0.45, W / 2 - 1.1, 2.9] : [c - W / 2 + 0.5, 0.45, W - 1, 2.9]); else if (st) holes.push([c - 0.8, yw, 1.6, Math.min(wh, 1.7)]); else if (W > 1.9) { if (!m) m = 1; const w = Math.min(ww, W / m - 0.75); for (let q = 0; q < m; q++) { const u = A[k] + (W * (q + 0.5)) / m - w / 2; if (door && Math.abs(u + w / 2 - c) < w / 2 + 1) continue; if (look.room === 'shop' && f === 0 && R() < 0.6) continue; holes.push([u, yw, w, wh]); } }
      const dh = glassy ? [c + 0.1, PLATE, 1.7, 2.4] : [c - 0.8, PLATE, 1.6, 2.35]; if (door) holes.push(dh);
      const top = f === floors - 1, tint = look.skin.tint, el = ax ? K.wx(a, b, lo, hi, p, T, s, { holes, tint }) : K.wz(a, b, lo, hi, p, T, s, { holes, tint }); el.outer = 'wall'; void top;
      holes.forEach((h, q) => { if (door && q === holes.length - 1) K.door(el, axis, [h[0], h[1], h[2] * 0.5, h[3]], p, T, -s, look.glass ? 0x5a5f62 : 0x6b4a35, look.glass ? L.METAL : L.WOOD); else K.win(el, axis, h, p, h[2] > 3 ? 3 : h[2] > 1.7 ? 3 : 2, glassy ? 1 : st ? 2 : 1, look.glass ? 0x4a5054 : 0xeeeeea, look.glass ? { lay: L.METAL, f: 0.07 } : {}); });
      const q = s * (T / 2 + 0.03), bx = (u, y, su, sy, d, lay, col, off = 0) => (ax ? [u, y, p + q + off, su, sy, d, lay, col] : [p + q + off, y, u, d, sy, su, lay, col]), on = (u, y) => (ax ? [u, y, p] : [p, y, u]), boxes = [];
      if (!f && !door && !glassy) boxes.push(bx((a + b) / 2, 0.24, b - a, 0.48, 0.07, L.CONCRETE, 0x8f8b82)); // цоколь
      // пояс между этажами и край крыши — кусками по два метра: каждый держится за свой участок стены и падает вместе с ним
      const strip = (y, h, d, mat, grip, over) => { const n = Math.max(1, Math.round((b - a) / 2)), w = (b - a + over) / n; for (let i = 0; i < n; i++) { const u = a - over / 2 + w * (i + 0.5); K.deco(el, [bx(u, y, w, h, d, mat, look.band)], [on(u - w * 0.3, grip), on(u + w * 0.3, grip)], { trim: true, need: 2 }); } };
      if (f) strip(f * H - 0.14, 0.3, 0.06, L.CONCRETE, lo + 0.14, 0);
      if (f === floors - 1 && !pitched) strip(cap + 0.5, 0.28, 0.1, L.METAL, cap + 0.3, 0.06);
      if (boxes.length) K.deco(el, boxes, [on(a + 0.3, lo + 0.14), on(b - 0.3, lo + 0.14)]);
      for (const h of holes) if (h[1] > 0.6) K.deco(el, [bx(h[0] + h[2] / 2, h[1] - 0.05, h[2] + 0.12, 0.04, 0.16, L.METAL, 0xb4b8b8, s * 0.05)], [on(h[0] + h[2] / 2, h[1] - 0.15)]);
      if (door) { const u = dh[0] + dh[2] / 2; K.deco(el, [bx(u, 2.85, 3.4, 0.16, 2, L.CONCRETE, 0xa8a49a, s * 1), bx(u - 1.5, 1.4, 0.16, 2.8, 0.16, L.METAL, look.band, s * 1.8), bx(u + 1.5, 1.4, 0.16, 2.8, 0.16, L.METAL, look.band, s * 1.8), bx(u, 0.07, 3.8, 0.14, 2.2, L.CONCRETE, 0x9a968c, s * 1.1)], [on(u, 2.85)]); }
      if (face && o.text && top && i === front[0] && j === front[1]) K.sign(el, o.text, o.bg, [c, look.glass ? cap - 0.2 : 3.35, p + T / 2 + 0.16], Math.min(W - 0.2, 6), 0.9);
    }
  };
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { if (!In(i, j)) continue; for (const s of [1, -1]) { if (!In(i, j + s)) outer('x', i, j, s); if (!In(i + s, j)) outer('z', i, j, s); } if (++n % 4 === 0) yield; }

  // ---------------------------------------------------------------- перекрытия, комнаты, лестницы
  const paint = { front: L.WHITEWASH, back: L.WHITEWASH, tint: 0xdfe8dc, tint2: 0xe8e2d0, side: L.CONCRETE }, hall = { front: L.PODEZD, back: L.PODEZD, tint: 0xa9c4b4, tint2: 0xa9c4b4, side: L.CONCRETE };
  const inner = (axis, i, j, f) => { // стена между клетками: вдоль z по линии X[i] или вдоль x по линии Z[j]
    const ax = axis === 'x', A = ax ? X : Z, k = ax ? i : j, t = ax ? TI / 2 : 0, a = A[k] + (ax ? t : 0), b = A[k + 1] - (ax ? t : 0), W = b - a, lo = y0(f), hi = (f + 1) * H - TS, cells = ax ? [[i, j - 1], [i, j]] : [[i - 1, j], [i, j]], st = cells.map(([p, q]) => stairs.get(at(p, q))).find(Boolean);
    let hole = null; const r = R(); if (st) { if (ax && (st.s > 0 ? j === st.j : j === st.j + 1)) hole = [a + W / 2 - 0.55, lo, 1.1, 2.15]; } else if (look.open === 1) hole = [a + 0.35, lo, W - 0.7, hi - lo - 0.55]; else if (W > 2.6 && r < look.open) hole = [a + 0.5, lo, W - 1, 2.7]; else if (W > 2 && r < 0.88) hole = [R() < 0.5 ? a + 0.5 : b - 1.5, lo, 1, 2.1];
    const s = { ...(r < 0.5 ? paint : hall), holes: hole ? [hole] : [] }, el = ax ? K.wx(a, b, lo, hi, Z[j], TI, 1, s) : K.wz(a, b, lo, hi, X[i], TI, 1, s); if (hole && hole[2] < 1.5) K.door(el, axis, hole, ax ? Z[j] : X[i], TI, R() < 0.5 ? 1 : -1, 0xe0d8c4); return el;
  };
  for (let f = 0; f < floors; f++) {
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      if (!In(i, j)) continue; if (In(i - 1, j)) inner('z', i, j, f); if (In(i, j - 1)) inner('x', i, j, f); const st = stairs.get(at(i, j)), a = X[i], b = X[i + 1], z0 = Z[j], z1 = Z[j + 1], W = b - a, G = z1 - z0;
      if (!f) { const g = K.slab(a, b, z0, z1, PLATE, PLATE, { front: look.glass ? L.CONCRETE : L.PARQUET, tint: look.glass ? 0xd8d4c8 : 0xffffff }); void g; }
      if (!(st && f < floors - 1)) { const top = f === floors - 1, el = K.slab(a, b, z0, z1, (f + 1) * H, TS, top ? { front: L.ROOF, dens: 2200 } : { front: R() < 0.5 ? L.PARQUET : L.CONCRETE, tint: 0xd6c8b0 }); if (top) { el.outer = pitched ? null : 'roof'; if (!pitched && R() < 0.3) { const u = a + W / 2, v = z0 + G / 2; K.deco(el, [[u, cap + 0.5, v, 0.7, 1, 0.7, L.SILICATE, 0xd8cbb8], [u, cap + 1.04, v, 0.9, 0.08, 0.9, L.METAL, 0x8a8e8e]], [[u, cap, v]]); } } }
      if (st && f < floors - 1) flights(st, f, a, b, z0, z1);
      else if (!st || f) furnish(a, b, z0, z1, f);
      if (++n % 4 === 0) yield;
    }
  }
  /** Два марша и промежуточная площадка от этажа f до следующего. */
  function flights({ s }, f, a, b, z0, z1) {
    const y = y0(f), rise = ((f + 1) * H - y) / 2, N = 11, tight = z1 - z0 < 5.1, run = (tight ? 0.25 : 0.28) * N, q0 = Math.min(1.5, z1 - z0 - run - (tight ? 1 : 1.1)), at = (q) => (s > 0 ? z0 + q : z1 - q), x0 = a + TI / 2, x1 = b - TI / 2, w = (x1 - x0 - 0.24) / 2, land = { front: L.CONCRETE, tint: 0xb9a99a }, two = (p, q) => [Math.min(at(p), at(q)), Math.max(at(p), at(q))];
    K.slab(x0, x1, ...two(0, q0), (f + 1) * H, TS, land); K.slab(x0, x1, ...two(q0 + run, z1 - z0), y + rise, TS, land);
    const go = (c, from, dir, y1) => { const P = [], d = run / N, r = rise / N; for (let k = 0; k < N; k++) P.push([k * d, k * r - 0.16, (k + 1) * d, (k + 1) * r - 0.16, (k + 1) * d, (k + 1) * r, k * d, (k + 1) * r]); return B.add({ kind: 'flight', o: [c, y1, from], u: [0, 0, dir], v: [0, 1, 0], n: [-dir, 0, 0], t: w, w: 0, h: 0, polys: P, front: L.CONCRETE, back: L.CONCRETE, side: L.CONCRETE, core: L.CORE, dens: 2400, jointK: 2 }); };
    const A = go(x0 + w / 2, at(q0), s, y); go(x1 - w / 2, at(q0 + run), -s, y + rise); const g = []; for (let k = 0; k <= 6; k++) g.push([x0 + w + 0.05, y + (rise * k) / 6 + 0.45, at(q0 + (run * k) / 6), 0.03, 0.95, 0.03, L.METAL, 0x4c5a55]); for (let k = 0; k < 14; k++) g.push([x0 + w + 0.05, y + (rise * (k + 0.5)) / 14 + 0.94, at(q0 + (run * (k + 0.5)) / 14), 0.05, rise / 14 + 0.04, run / 14 + 0.01, L.WOOD, 0x6e3b26]);
    A.decor.push({ boxes: g, anchors: [[run * 0.3, rise * 0.3 - 0.05], [run * 0.7, rise * 0.7 - 0.05]], need: 1, kind: 'rail' });
  }
  /** Чем заставлена комната. */
  function furnish(a, b, z0, z1, f) {
    const W = b - a, G = z1 - z0, y = y0(f), put = (it, u, v, w = 0) => K.put(it, a + u, y, z0 + v, w); if (W < 3.4 || G < 3.4) { if (R() < 0.4 && W > 2 && G > 2) put(F.shelf(0x9a7a54, R), W / 2, G / 2); return; }
    const r = R();
    if (look.room === 'shop') { for (let v = 1.5; v < G - 1; v += 2.2) for (let u = 1.6; u < W - 1; u += 2.1) if (R() < 0.85) put(rack(R, 1.9), u, v); if (!f && z1 > D - 1 && R() < 0.6) put(till(), W / 2, G - 0.9, 0); if (z0 < -D + 1) for (let u = 1; u < W - 0.7; u += 1.35) if (R() < 0.7) put(cooler(), u, 0.55); return; }
    if (look.room === 'plant') { const t = Math.PI / 2; if (!f && r < 0.5) { put(generator(), W / 2, G * 0.35, R() < 0.5 ? 0 : t); if (G > 4.5) put(generator(), W / 2, G * 0.72, 0); } else if (r < 0.85) { put(boiler(), W * 0.3, G * 0.4); if (W > 4) put(boiler(), W * 0.72, G * 0.4); } if (R() < 0.6) put(board(), W - 0.9, 0.45); if (f && R() < 0.5) put(desk(), W * 0.4, G - 1); return; }
    if (look.room === 'gym') { if (r < 0.25) put(crate(R), 1.5, 1.5, r); return; }
    if (look.room === 'play') { if (r < 0.45) for (const u of [1.4, 3.2]) for (const v of [1.5, 3.7]) { if (R() < 0.8) put(F.bed([0x8a7a50, 0x4a5a70, 0x82603f, 0x5f8a6a][R.int(4)]), u, v); } else { put(F.table(), W * 0.4, G * 0.5, R() * 0.4); if (R() < 0.7) put(F.chair(0xc8a060), W * 0.4 + 1, G * 0.5, R() * 3); if (R() < 0.6) put(F.cabinet(0x9a7a54), W - 0.8, 0.5); } return; }
    if (look.room === 'class' && r < 0.72) { for (const u of [1.5, 3.6]) for (const v of [1.6, 3.3]) if (R() < 0.88) { put(desk(), u, v, 0); if (R() < 0.6) put(F.chair(0xb08a5a), u, v + 0.62, Math.PI + R() * 0.3); } if (R() < 0.5) put(F.shelf(0x9a7a54, R), W - 1, 0.35); return; }
    put(desk(), W * 0.35, G * 0.4, R() < 0.5 ? 0 : Math.PI / 2); if (R() < 0.7) put(F.shelf(0x9a7a54, R), W - 1, 0.35); if (R() < 0.4) put(F.cabinet(0x8a6a4a), 0.9, 0.5);
  }

  const ridge = pitched ? gables(K, o.wings, cap, look) : 0;
  K.anchor(); B.sliver = 0.06; B.brick = true; B.civic = true; B.small = cap < 12; B.size = { len, depth: D, height: cap + Math.max(0.7, ridge), roof: cap + 0.6, TE: T, floors }; yield* B.finalizing(); return B;
}

/** Отрезать от выпуклого многоугольника часть, где a·x + b·y + c ≥ 0 (keep = 1) или меньше нуля (keep = −1). */
const cut = (P, [a, b, c], keep) => { const out = []; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length], f = (a * p[0] + b * p[1] + c) * keep, g = (a * q[0] + b * q[1] + c) * keep; if (f >= 0) out.push(p); if (f * g < 0) { const t = f / (f - g); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); } } return out; };
const area = (P) => P.reduce((s, p, i) => { const q = P[(i + 1) % P.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;

/** Двускатные крыши крыльев: фронтоны, стропила, скаты. Где крылья сходятся, скаты обрезаны по ендове. Вернёт высоту конька над стенами. */
function gables(K, wings, cap, look) {
  const over = T + 0.5, t = 0.13, W = wings.map(([x0, x1, z0, z1, axis, k]) => { const X = axis === 'x'; return { X, k, a: X ? x0 : z0, b: X ? x1 : z1, m: X ? (z0 + z1) / 2 : (x0 + x1) / 2, w: (X ? z1 - z0 : x1 - x0) / 2 }; }), Y = (r) => cap + r.k * T + 0.01;
  const over_ = (r, x, z) => { const p = r.X ? x : z, q = r.X ? z : x; return p < r.a - 0.01 || p > r.b + 0.01 || Math.abs(q - r.m) > r.w ? -1e9 : Y(r) + r.k * (r.w - Math.abs(q - r.m)); }, hidden = (me, p, q, y) => W.some((r) => r !== me && over_(r, me.X ? p : q, me.X ? q : p) > y + 0.02);
  for (const r of W) {
    const { X, k, a, b, m, w } = r, y0 = Y(r), cs = 1 / Math.hypot(1, k), sn = k * cs, top = y0 + k * w, ends = [a, b].map((e) => !hidden(r, e, m, top)), tri = (p, th, d, lift) => { const half = w - d, h = top - cap - k * d - 0.02, f = 1; return K.B.add({ kind: 'wall', o: X ? [p, cap, m + w - d] : [m - w + d, cap, p], u: X ? [0, 0, -f] : [f, 0, 0], v: [0, 1, 0], n: X ? [f, 0, 0] : [0, 0, f], t: th, w: 2 * half, h: h + k * 0, polys: rafters(half, k, top - cap, lift - 0.012), ...look.skin, holes: [] }); };
    ends.forEach((open, e) => { if (!open) return; const g = tri((e ? b : a) + (e ? 1 : -1) * (wingAt(W, r, e) ? -T / 2 : T / 2), T, 0, 0.02); g.outer = 'wall'; const p = e ? b + T : a - T, s = e ? 1 : -1; K.deco(g, [X ? [p + s * 0.03, cap + k * w * 0.42, m, 0.08, 0.9, 1.1, L.WOOD, 0xdedad0] : [m, cap + k * w * 0.42, p + s * 0.03, 1.1, 0.9, 0.08, L.WOOD, 0xdedad0], X ? [p + s * 0.06, cap + k * w * 0.42, m, 0.06, 0.7, 0.9, L.METAL, 0x22282c] : [m, cap + k * w * 0.42, p + s * 0.06, 0.9, 0.7, 0.06, L.METAL, 0x22282c]], [X ? [p, cap + k * w * 0.42, m + 0.9] : [m + 0.9, cap + k * w * 0.42, p]], { kind: 'window' }); });
    const n = Math.max(1, Math.round((b - a) / 5.2)), at = (i) => a + ((b - a) * i) / n; for (let i = 1; i < n; i++) if (!hidden(r, at(i), m, top)) Object.assign(tri(at(i), 0.12, 0.2, 0.02), { front: L.WOOD, back: L.WOOD, core: L.WOOD, side: L.WOOD, tint: 0xa08058, tint2: 0xa08058 }); // стропильные щиты
    for (const s of [1, -1]) for (let i = 0; i < n; i++) {
      const p0 = i || !ends[0] ? at(i) : a - over, p1 = i < n - 1 || !ends[1] ? at(i + 1) : b + over, polys = [], nu = Math.ceil((p1 - p0) / 2.7), nv = Math.ceil((w + over) / 2.1);
      for (let g = 0; g < nu; g++) for (let h = 0; h < nv; h++) {
        let rest = [[[p0 + ((p1 - p0) * g) / nu, -over + ((w + over) * h) / nv], [p0 + ((p1 - p0) * (g + 1)) / nu, -over + ((w + over) * h) / nv], [p0 + ((p1 - p0) * (g + 1)) / nu, -over + ((w + over) * (h + 1)) / nv], [p0 + ((p1 - p0) * g) / nu, -over + ((w + over) * (h + 1)) / nv]]];
        for (const q of W) if (q !== r) { // скрыто под крылом q: пересечение полуплоскостей, остаток — выпуклые куски
          const c = s > 0 ? [0, -1, m + w] : [0, 1, m - w], lin = (A, B) => A.map((v, j) => v + B[j]), mul = (A, v) => A.map((z) => z * v), along = q.X === X ? [1, 0, 0] : c, cross = q.X === X ? c : [1, 0, 0], dy = Y(q) - y0;
          const H = [lin(along, [0, 0, -q.a + 0.01]), lin(mul(along, -1), [0, 0, q.b + 0.01]), ...[1, -1].flatMap((e) => [lin(mul(cross, -e), [0, 0, e * q.m + q.w + over]), lin(lin(mul(cross, -e * q.k), [0, -k, 0]), [0, 0, q.k * (q.w + e * q.m) + dy - 0.01])])], out = [];
          for (let P of rest) { for (const h_ of H) { if (P.length < 3) break; const o = cut(P, h_, -1); if (o.length > 2 && Math.abs(area(o)) > 0.02) out.push(o); P = cut(P, h_, 1); } } rest = out;
        }
        for (const P of rest) { const Q = P.map(([p, d]) => [(X ? s > 0 : s < 0) ? p - p0 : p1 - p, (d + over) / cs]); if (area(Q) < 0) Q.reverse(); polys.push(Q.flat()); }
      }
      if (!polys.length) continue; const e0 = m + s * (w + over), y = y0 - k * over + t / 2 / cs;
      const el = K.B.add({ kind: 'roof', o: X ? [s > 0 ? p0 : p1, y, e0] : [e0, y, s > 0 ? p1 : p0], u: X ? [s, 0, 0] : [0, 0, -s], v: X ? [0, sn, -s * cs] : [-s * cs, sn, 0], n: X ? [0, cs, s * sn] : [s * sn, cs, 0], t, w: p1 - p0, h: (w + over) / cs, polys, holes: [], ...WOODEN, front: L.SHEET, tint: 0x9a9fa0, tint2: 0xa08058, dens: 520, jointK: 2 }); el.outer = 'pitch';
      if (i % 4 === 2 && s > 0 && w > 5) { const q = el.toRest(el.w * 0.5, el.h * 0.72); if (el.locate(el.w * 0.5, el.h * 0.72)) K.deco(el, [[q[0], q[1] + 0.5, q[2], 0.7, 1.6, 0.7, L.SILICATE, 0xe0dcd0], [q[0], q[1] + 1.34, q[2], 0.9, 0.1, 0.9, L.METAL, 0x8a8e8e]], [q], { kind: 'box' }); }
    }
  }
  return Math.max(...W.map((r) => r.k * (r.w + T))) + 0.4;
}
/** За торцом крыла — другое крыло, а не улица? */
const wingAt = (W, r, e) => { const p = (e ? r.b : r.a) + (e ? 0.6 : -0.6), x = r.X ? p : r.m, z = r.X ? r.m : p; return W.some((q) => q !== r && (q.X ? x > q.a && x < q.b && Math.abs(z - q.m) < q.w : z > q.a && z < q.b && Math.abs(x - q.m) < q.w)); };
/** Треугольный щит под скатами, нарезанный столбиками: half — полширины, top — высота в середине. */
const rafters = (half, k, top, lift) => { const out = [], n = Math.max(2, Math.ceil(half / 2.6)) * 2, y = (u) => Math.max(0.04, top - k * Math.abs(u - half) - lift); for (let i = 0; i < n; i++) { const a = (2 * half * i) / n, b = (2 * half * (i + 1)) / n, A = y(a), B = y(b); if (Math.max(A, B) < 2) out.push([a, 0, b, 0, b, B, a, A]); else { const h = Math.min(A, B) * 0.5; out.push([a, 0, b, 0, b, h, a, h], [a, h, b, h, b, B, a, A]); } } return out; };
export function buildCivic(o) { const g = planCivic(o); for (;;) { const s = g.next(); if (s.done) return s.value; } }
