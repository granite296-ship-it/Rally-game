// План квартала: дома, улицы, парковки, площадки. Координаты в метрах, x — на восток, z — на юг.
// Дома стоят под разными углами, как в настоящем микрорайоне, поэтому всё остальное считается от них.

const HALF = 15.4; // половина длины дома в две секции
const site = (type, x, z, yaw, seed, name) => ({ type, seed, name, yaw, c: [x, z], pos: [x - HALF * Math.cos(yaw), 0, z + HALF * Math.sin(yaw)] });
export const SITES = [
  site('panel', -2, -19, 0.10, 3, 'северная'),
  site('brick', 28, 3, -Math.PI / 2 - 0.28, 11, 'восточная'),
  site('brick', -41, 14, Math.PI / 2 - 0.20, 21, 'западная'),
  site('panel', 2, 46, Math.PI + 0.18, 33, 'южная'),
];
/** Точка у дома: u — вдоль фасада от середины, d — от оси дома в сторону подъездов. */
export const at = ({ c, yaw }, u, d) => [c[0] + u * Math.cos(yaw) + d * Math.sin(yaw), c[1] - u * Math.sin(yaw) + d * Math.cos(yaw)];
export const DOORS = SITES.flatMap((s) => [-7.7, 7.7].map((u) => ({ s, u })));
const [N, E, W, S] = SITES;

// ---------------------------------------------------------------- улицы: плавная кривая через точки
export const ROADS = [
  { w: 5.5, loop: true, pts: [[-14.7, -5.2], [-1, -6.5], [9.5, -7.5], [15.4, -6.2], [16.6, -1.5], [13.9, 7.4], [11.5, 16], [10.8, 25], [7, 31.6], [-2, 33.9], [-12, 35.9], [-20.5, 36.3], [-27.6, 32], [-29.8, 23.5], [-28.2, 13], [-26.4, 4], [-22.3, -3]] },
  { w: 5, pts: [[-25.2, 1], [-29, -8], [-32.3, -18], [-33.6, -31], [-34, -46]] },
  { w: 5, pts: [[14.6, -6.2], [20.2, -15], [23.8, -28], [25, -47]] },
  { w: 5, pts: [[-25.2, 34], [-29, 42], [-31, 54], [-31, 68]] },
  { w: 5, pts: [[8.5, 29.5], [18, 30.6], [32, 30.5], [48, 27], [70, 29], [97, 34]] },
  { w: 9, main: true, pts: [[-97, 55], [-60, 63], [-31, 68], [0, 70.5], [35, 69], [65, 61], [97, 51]] },
  { w: 6.5, main: true, pts: [[-97, -37], [-60, -43], [-34, -46], [0, -47], [25, -47], [55, -50], [97, -45]] },
];
for (const r of ROADS) { // точки через метр
  const P = r.pts, n = P.length, out = [], g = (i) => (r.loop ? P[(i + n) % n] : P[Math.max(0, Math.min(n - 1, i))]);
  for (let i = 0; i < (r.loop ? n : n - 1); i++) { const a = g(i - 1), b = g(i), c = g(i + 1), d = g(i + 2), m = Math.max(2, Math.round(Math.hypot(c[0] - b[0], c[1] - b[1]))); for (let k = 0; k < m; k++) { const t = k / m, f = (q) => 0.5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t * t + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t ** 3); out.push([f(0), f(1)]); } }
  out.push(r.loop ? out[0] : P[n - 1]); r.line = out;
}
/** Насколько точка внутри дороги: меньше нуля — на асфальте. */
export const toRoad = (x, z, skip = null) => { let m = 1e9; for (const r of ROADS) if (r !== skip) for (const p of r.line) { const d = Math.hypot(p[0] - x, p[1] - z) - r.w / 2; if (d < m) m = d; } return m; };

// ---------------------------------------------------------------- парковки, площадки, постройки: [x, z, пол-ширины, пол-глубины, угол]
export const LOTS = [{ c: [26, 25.3], yaw: 0, n: 8 }, { c: at(W, 0.4, 17.75), yaw: W.yaw, n: 5 }];
export const BAY = 2.55;
export const PLAY = [-13, 7], RINK = { c: [-3.5, 23.6], yaw: 0.10, hx: 9.5, hz: 4.9 };
export const GARAGES = { c: [-41.5, -20], yaw: Math.PI / 2 - 0.28, n: 6 };
export const HUTS = { tp: [-24, -20, 0.1], shop: [-20.8, 45.5, -Math.PI / 2], stop: [-9, 63.6, -0.05] };
const HOUSES = SITES.map((s) => [...s.c, 16.3, 7.2, s.yaw]);
const PADS = [[...GARAGES.c, 9.5, 3.3, GARAGES.yaw], [HUTS.tp[0], HUTS.tp[1], 1.9, 1.9, 0.1], [HUTS.shop[0], HUTS.shop[1], 3.2, 1.9, HUTS.shop[2]]];
export const SHELTERS = HOUSES;

// дома второго ряда: [x, z, длина, этажей, поворот, вид]
export const FAR = [
  [-74, 0, 46.2, 5, 1.37, 0], [-76, 41, 30.8, 5, 1.25, 1], [-46, -66, 46.2, 5, 0.10, 2], [6, -67, 61.6, 5, -0.05, 0], [60, -74, 46.2, 9, -0.16, 1],
  [66, -14, 46.2, 5, 1.29, 2], [51, 45, 18.5, 9, 0.42, 3], [82, 8, 18.5, 9, 0.42, 3], [-62, 88, 46.2, 9, -0.18, 1], [-4, 92, 43.1, 3, 0.04, 4], [54, 88, 61.6, 5, 0.17, 0],
];
export const HORIZON = [[-130, -60, 40, 27, 0.4], [-30, -140, 30, 27, 0], [50, -150, 60, 15, 0.1], [140, -60, 30, 27, 0.2], [150, 60, 60, 27, 1.5], [-150, 60, 60, 15, 1.3], [-40, 160, 40, 27, 0.1]];

const inside = (b, x, z, m = 0) => { const dx = x - b[0], dz = z - b[1], c = Math.cos(b[4]), s = Math.sin(b[4]); return Math.abs(dx * c - dz * s) < b[2] + m && Math.abs(dx * s + dz * c) < b[3] + m; };
/** Здесь фундамент: травы и воронок нет. */
export const solid = (x, z, m = 0) => HOUSES.some((b) => inside(b, x, z, m)) || PADS.some((b) => inside(b, x, z, m));
const LOT = LOTS.map((l) => [...l.c, (l.n * BAY) / 2, 3.0, l.yaw]);
export const inLot = (x, z, m = 0) => LOT.some((b) => inside(b, x, z, m));
const APRON = [GARAGES.c[0] + 5.6 * Math.sin(GARAGES.yaw), GARAGES.c[1] + 5.6 * Math.cos(GARAGES.yaw), 9.5, 2.8, GARAGES.yaw];
export const PAVED = [...LOT, APRON, [...RINK.c, RINK.hx, RINK.hz, RINK.yaw]];
export const inApron = (x, z, m) => inside(APRON, x, z, m);
/** Можно ли посадить дерево: m — запас в метрах. */
export const free = (x, z, m) => toRoad(x, z) > m && !solid(x, z, m + 1.6) && !PAVED.some((b) => inside(b, x, z, m)) && !FAR.some((f) => inside([f[0], f[1], f[2] / 2, 7, f[4]], x, z, m + 1.5)) && !(Math.hypot((x - PLAY[0]) / 7.2, (z - PLAY[1]) / 6) < 1) && Math.hypot(x - HUTS.stop[0], z - HUTS.stop[1]) > 4;

// ---------------------------------------------------------------- дорожки: [ширина, точки]
export const PATHS = [
  ...SITES.map((s) => [1.3, [at(s, -16.4, 6.9), at(s, 16.4, 6.9)]]), ...DOORS.map(({ s, u }) => [2.4, [at(s, u, 7), at(s, u, 10)]]),
  [1.5, [at(N, -7.7, 15), [-7.6, 2], [-4.4, 9], [0.5, 13.5], [6, 16.5], [9, 18]]], [1.5, [[-4.4, 9], [-9.5, 15.2], [-16, 19.5], [-20, 24.5]]], [1.5, [[-16, 19.5], [-15.6, 27], [-12.5, 33.5]]], [1.5, [at(E, 7.7, 15), [5.5, 10.5], [0.5, 13.5]]],
  [1.8, [[-18.3, 39], [-23.4, 41.5], [-23.8, 49.5]]], [1.6, [[-27, 46], [-27.4, 56], [-26.5, 64], [-9, 64.4], [18, 64.6], [44, 62]]],
];
export const TRAILS = [[0.9, [[8, 0], [1, 5], [-4, 10]]], [0.8, [[-19, 21], [-20.5, 12], [-19, 3], [-15, -3]]], [0.8, [[3, 15], [7.6, 21], [8.4, 28]]], [0.9, [[19, 20], [13, 24]]], [0.9, [[-16, 50], [-20, 58], [-26, 63]]], [0.9, [[-18, -20], [-22, -30], [-20, -43]]]];

// ---------------------------------------------------------------- машины: [x, z, угол, цвет, масштаб]
let q = 77; const rnd = () => ((q = (q * 16807) % 2147483647) / 2147483647);
const COLORS = [0x8c2f22, 0xc9c3ad, 0x2f5d6e, 0x6d7a4c, 0xb9b9b4, 0x3d5a3c, 0x7a8f9c, 0xa8843c, 0x1f2c3f, 0xd8d6cf, 0x5a1e1e, 0x8a8d8f, 0x24262a, 0x4f7f95];
const SIZES = [[1, 1, 1], [1, 1, 1], [0.93, 1.07, 0.99], [1.07, 1.02, 1.03], [1.03, 1, 1.02]];
const cars = [], put = ([x, z], a) => cars.push([x, z, a + (rnd() - 0.5) * 0.07, COLORS[Math.floor(rnd() * COLORS.length)], SIZES[Math.floor(rnd() * SIZES.length)]]);
put(at(N, -9.5, 14.2), N.yaw); put(at(N, -1.4, 14.3), N.yaw + Math.PI); put(at(N, 5.2, 14.2), N.yaw); put(at(E, 3.4, 14.2), E.yaw); put(at(E, 11, 14.3), E.yaw + Math.PI); put(at(S, -5.5, 14.2), S.yaw); put(at(S, 3.5, 14.3), S.yaw); put(at(W, 11.5, 10.9), W.yaw + Math.PI);
for (const l of LOTS) for (let i = 0; i < l.n; i++) if (rnd() < 0.78) put(at(l, (i - (l.n - 1) / 2) * BAY, (rnd() - 0.5) * 0.5), l.yaw + (rnd() < 0.6 ? 1 : -1) * Math.PI / 2);
put(at(GARAGES, 4.6, 6.4), GARAGES.yaw + Math.PI / 2);
export const CARS = cars;

// фонари: [x, z, куда смотрит плечо]
const lamp = (s, u) => [...at(s, u, 16.2), Math.atan2(Math.cos(s.yaw), -Math.sin(s.yaw))];
export const LAMPS = [lamp(N, -12), lamp(N, 3), lamp(E, -1), lamp(E, 14), lamp(S, -9), lamp(S, 7), lamp(W, -9), lamp(W, 9.5), [-30.5, -12, 2.9], [31, 33.9, 1.57], [-20, 63.2, -1.57], [14, 65, -1.57]];
// столбы с проводами
export const LINES = [[[-27, -29], [-21.5, -27.5], [2, -31.5], [20.5, -33], [47, -38]], [[10.3, -2.6], [8.6, 12.2], [7.8, 27.2], [-14.6, 32.9], [-22.4, 41]]];
export const SPAWN = [-16, 0, 17.4], SPAWN_YAW = -0.45;
