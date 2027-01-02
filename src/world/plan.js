// План выбранной карты: данные лежат в maps/, здесь общее для всех карт — где дорога, где фундамент, куда можно посадить дерево.
// Карта выбирается один раз при загрузке страницы; смена карты — перезагрузка.

import { PI, BAY, at, doors } from './maps/kit.js';
import { CITY } from './maps/city.js';
import { RAYON } from './maps/rayon.js';

export const MAPS = [RAYON, CITY];
const KEY = 'khr.map', known = (id) => MAPS.find((m) => m.id === id);
const mem = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* память браузера закрыта */ } } }, L = globalThis.location;
/** Сколько раз подряд большая карта не дозагрузилась: после двух раз открываем обычную, иначе игра не запустится никогда. */
const fails = +mem.get('khr.load') || 0; export const FELL = fails >= 2;
/** Какая карта сейчас: из адреса (#map=…), из памяти браузера или первая по списку. */
export const MAP = (FELL && known('city')) || known(/map=(\w+)/.exec(L?.hash || '')?.[1]) || known(/map=(\w+)/.exec(L?.search || '')?.[1]) || known(mem.get(KEY)) || known('city');
/** Перейти на другую карту: страница загрузится заново. Адрес запоминает выбор, даже если память браузера закрыта. */
export function travel(id) { if (id === MAP.id || !known(id)) return false; mem.set(KEY, id); L.hash = `map=${id}&pick`; L.reload(); return true; }
export const loading = () => mem.set('khr.load', MAP.id === 'city' ? null : fails + 1), loaded = () => mem.set('khr.load', null);

export { at, doors, BAY };
export const { SITES, ROADS, LOTS, PLAYS, RINKS, GARAGES, HUTS, KIOSKS, SHOPS, MARKET, FACTORY, COTTAGES, FAR, HORIZON, TRAILS, BEDS, LINES, RIDES, SPAWN, SPAWN_YAW } = MAP;
/** Подъезды: дом и сдвиг вдоль фасада. */
export const DOORS = SITES.flatMap((s) => doors(s).map((u) => ({ s, u })));

// ---------------------------------------------------------------- улицы
const CELL = 8, near = new Map(); // точки дорог по клеткам: проверок «далеко ли дорога» тысячи
for (const r of ROADS) { // точки через метр
  const P = r.pts, n = P.length, out = [], g = (i) => P[Math.max(0, Math.min(n - 1, i))];
  for (let i = 0; i < n - 1; i++) {
    const a = g(i - 1), b = g(i), c = g(i + 1), d = g(i + 2), m = Math.max(MAP.curve ? 2 : 1, Math.round(Math.hypot(c[0] - b[0], c[1] - b[1])));
    for (let k = 0; k < m; k++) { const t = k / m, f = MAP.curve ? (q) => 0.5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t * t + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t ** 3) : (q) => b[q] + (c[q] - b[q]) * t; out.push([f(0), f(1)]); }
  }
  out.push(P[n - 1]); r.line = out;
  for (const p of out) { const k = Math.floor(p[0] / CELL) * 4096 + Math.floor(p[1] / CELL); let q = near.get(k); if (!q) near.set(k, q = []); q.push([p[0], p[1], r]); }
}
/** Насколько точка вне дороги: меньше нуля — на асфальте. Дальше 8 м точность не нужна. */
export const toRoad = (x, z, skip = null) => { let m = 9; const i = Math.floor(x / CELL), j = Math.floor(z / CELL); for (let a = i - 2; a <= i + 2; a++) for (let b = j - 2; b <= j + 2; b++) { const q = near.get(a * 4096 + b); if (q) for (const p of q) if (p[2] !== skip) { const d = Math.hypot(p[0] - x, p[1] - z) - p[2].w / 2; if (d < m) m = d; } } return m; };

// ---------------------------------------------------------------- фундаменты: [x, z, пол-длины, пол-ширины, угол]
const HOUSES = SITES.map((s) => [...s.c, s.n * 7.7 + 0.9, 7.2, s.yaw]), shopBox = ([x, z, a, n]) => [x, z, n * 2.5 + 0.3, 4.9, a];
const PADS = [...GARAGES.map((g) => [...g.c, g.n * 1.55 + 0.2, 3.3, g.yaw]), ...HUTS.tp.map(([x, z, a]) => [x, z, 1.9, 1.9, a]), ...KIOSKS.map(([x, z, a]) => [x, z, 3.2, 1.9, a]), ...SHOPS.map(shopBox), ...COTTAGES.map(([x, z, a]) => [x, z, 5, 4.4, a]),
  ...(FACTORY ? [[...FACTORY.hall.c, 24.5, 10.5, FACTORY.hall.yaw], [...FACTORY.shed.c, 15.5, 7.5, 0], [FACTORY.office[0], FACTORY.office[1], 7.8, 4.9, FACTORY.office[2]], ...FACTORY.tanks.map(([x, z]) => [x, z, 3.8, 3.8, 0]), ...FACTORY.chimney.map(([x, z]) => [x, z, 2, 2, 0])] : []), ...(MAP.PADS || [])];
export const SHELTERS = HOUSES, SOLIDS = [...HOUSES, ...PADS];

const inside = (b, x, z, m = 0) => { const dx = x - b[0], dz = z - b[1], c = Math.cos(b[4]), s = Math.sin(b[4]); return Math.abs(dx * c - dz * s) < b[2] + m && Math.abs(dx * s + dz * c) < b[3] + m; };
/** Список прямоугольников, разложенный по клеткам 32 м: на большой карте перебирать все подряд долго. */
const lookup = (list, skirt = 6) => {
  const G = new Map(), Q = 32; for (const b of list) { const r = Math.hypot(b[2], b[3]) + skirt; for (let i = Math.floor((b[0] - r) / Q); i <= Math.floor((b[0] + r) / Q); i++) for (let j = Math.floor((b[1] - r) / Q); j <= Math.floor((b[1] + r) / Q); j++) { const k = i * 4096 + j; let a = G.get(k); if (!a) G.set(k, a = []); a.push(b); } }
  return (x, z, m = 0) => { const a = G.get(Math.floor(x / Q) * 4096 + Math.floor(z / Q)); return !!a && a.some((b) => inside(b, x, z, m)); };
};
/** Здесь фундамент: травы и воронок нет. */
export const solid = lookup(SOLIDS);
const LOT = LOTS.map((l) => [...l.c, (l.n * BAY) / 2, 3.0, l.yaw]), { APRON } = MAP, B = MAP.ban;
export const inLot = lookup(LOT), inApron = lookup(APRON);
const SQUARE = MARKET ? [[...MARKET.c, 12.6, 11.4, 0]] : []; // рынок вымощен плиткой
export const PAVED = [...LOT, ...APRON, ...RINKS.map((r) => [...r.c, r.hx, r.hz, r.yaw])];
export const TILED = [...SQUARE, ...SHOPS.map(([x, z, a, n]) => [x + 6.6 * Math.sin(a), z + 6.6 * Math.cos(a), n * 2.5 + 1, 1.9, a]), ...HUTS.stop.map(([x, z, a]) => [x, z, 3.4, 1.8, MAP.curve ? 0 : a]), ...KIOSKS.map(([x, z, a]) => [x + 2.5 * Math.sin(a), z + 2.5 * Math.cos(a), 3.6, 1.3, a])];
const things = lookup(MAP.YARD?.boxes || [], 2);
const paved = lookup(PAVED), tiled = lookup(TILED), distant = lookup([...FAR.map((f) => [f[0], f[1], f[2] / 2, 7, f[4]]), ...(MAP.around?.boxes || [])], 8);
const inPlay = (x, z) => PLAYS.some(([a, b]) => Math.hypot((x - a) / 7.2, (z - b) / 6) < 1);
/** Можно ли посадить дерево: m — запас в метрах. */
export const free = (x, z, m) => toRoad(x, z) > m && !solid(x, z, m + 1.6) && !paved(x, z, m) && !tiled(x, z, m) && !distant(x, z, m + 1.5) && !things(x, z, Math.min(m, 1.6)) && !inPlay(x, z) && !(B && x > B[0] && x < B[2] && z > B[1] && z < B[3]);

const done = MAP.finish({ toRoad, solid, free, inLot, distant, DOORS });
export const LAMPS = done.LAMPS, CARS = done.CARS || MAP.CARS, PATHS = done.PATHS || MAP.PATHS, BINS = done.BINS || MAP.BINS, RACKS = done.RACKS || MAP.RACKS, ZEBRAS = done.ZEBRAS, SIGNS = done.SIGNS, ADS = done.ADS;
