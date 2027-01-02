// Карта «Бровары»: жилой район по настоящим контурам. Длинные дома собраны из корпусов по одной-две секции, каждый корпус рушится сам.
// Школа, садик и магазины — цельные здания по контуру (civic.js). Что за рамкой, стоит фоном и не рушится.

import { PI, BAY, SEC, site, at, dice, parking } from './kit.js';
import { fill } from './fill.js';
import { BLOCKS, CIVICS as LOW, PADS, STREETS, WALKS, TRAILS, LOTS as ROWS, PLAYS as YARDS, RINKS as FIELDS, STOPS, WOODS, HOUSES, SMALL, AROUND } from './rayon.data.js';

const SEED = { 'panel:2:9': 3, 'panel:1:9': 33, 'brick:2:9': 11, 'panel:2:10': 5, 'panel:1:10': 7, 'panel:1:14': 9, 'panel:1:16': 13, 'panel:1:17': 17 };
const SITES = BLOCKS.map(([type, n, floors, x, z, yaw]) => site(type, x, z, yaw, SEED[`${type}:${n}:${floors}`] || 3, 'Дом', n, floors));
const TEXT = { atb: ['СУПЕРМАРКЕТ', '#1f6a3a'], w27: ['ПРОДУКТЫ', '#b02318'], w28: ['ХОЗТОВАРЫ', '#1f5a9a'] }, NAMES = { school: 'Корпус', kinder: 'Корпус', office: 'Контора', boiler: 'Котельная', mart: 'Магазин', gym: 'Зал' };
// крыша школы: крылья с коньком, как оно и стоит — вокруг двора
const P = 0.42, WINGS = [[0, 42.4, 20.35, 34.93, 'x', P], [42.4, 66.75, 23.77, 39.39, 'x', P], [26.92, 72.65, -8.99, 3.47, 'x', P], [32.51, 42.4, -2.76, 27.64, 'z', P], [61.6, 72.65, -33.01, -2.76, 'z', P], [56.29, 97.65, -39.39, -26.63, 'x', P], [66.75, 97.65, 3.47, 34.93, 'x', 0.23], [91.88, 97.65, -33.01, -19.44, 'z', P]];
const CIVICS = LOW.map(([id, look, floors, x, z, yaw, xs, zs, plan], i) => { const h = xs.at(-1) / 2; return { type: 'civic', id, look, floors, c: [x, z], pos: [x - h * Math.cos(yaw), 0, z + h * Math.sin(yaw)], yaw, xs, zs, plan, seed: 20 + i, name: NAMES[look], wings: id === 'school' ? WINGS : null, text: TEXT[id]?.[0], bg: TEXT[id]?.[1] }; });

const ROADS = STREETS.map(([w, pts]) => ({ w, pts, main: w > 6 })), // двор между двумя длинными домами: слева и справа парковки в два ряда, в середине детская площадка
  YARD = [-267, -133, 174, 217], inYard = (x, z) => x > YARD[0] && x < YARD[1] && z > YARD[2] && z < YARD[3], APRON = [[-250, 196.8, 15.4, 18, 0], [-148.4, 196, 14, 18.2, 0]],
  LOTS = [...ROWS.map(([x, z, yaw, n]) => ({ c: [x, z], yaw, n })), ...[[-250, 182.4, 12], [-250, 211.4, 12], [-148.6, 181.4, 10], [-148.6, 210.6, 10]].map(([x, z, n]) => ({ c: [x, z], yaw: 0, n }))], RINKS = FIELDS.map(([x, z, yaw]) => ({ c: [x, z], yaw, hx: 9.5, hz: 4.9 }));
const PLAYS = [...YARDS.filter(([x, z]) => !inYard(x, z)), [-224, 188.5, 0], [-207.5, 203.5, 0.2], [-191, 188, -0.15], [-174, 203.5, 0.1], [-174.5, 186, 3.1], [-224.5, 204.5, 2.9]].filter(([x, z]) => !RINKS.some(({ c }) => Math.hypot(c[0] - x, c[1] - z) < 13));
const cottage = ([x, z]) => (x > 95 && z > 60) || (x > -72 && x < 0 && z > 180), COTTAGES = HOUSES.filter(cottage).map(([x, z, a], i) => [x, z, a, i % 4]);
const inRow = (x, z) => LOTS.some((l) => Math.hypot(l.c[0] - x, l.c[1] - z) < l.n * 1.4 + 2), HUTS = { tp: [...HOUSES.filter((h) => !cottage(h)), ...SMALL.filter((s) => s[3] > 4.5 && s[3] < 9)].filter(([x, z]) => !inRow(x, z)).map(([x, z, a]) => [x, z, a]), stop: STOPS.map(([x, z, a]) => [x, z, a]) };
const beside = (i, du, text, bg) => { const [x, z, a] = STOPS[i]; return [x + du * Math.cos(a), z - du * Math.sin(a), a, text, bg]; };
const KIOSKS = [beside(7, 8, 'ШАУРМА', '#c8641c'), beside(4, -8, 'ЦВЕТЫ', '#a03a78'), beside(3, 8, 'КОФЕ', '#6a4a2c'), beside(8, -8, 'ПЕЧАТЬ', '#1f5a9a')];
const GARAGES = [{ c: [191.1, 126.6], yaw: -PI / 2, n: 12 }, { c: [221.1, 159.8], yaw: PI / 2 + 0.04, n: 11 }, { c: [-257.1, -250.5], yaw: 0.018, n: 10 }];


/** Соседняя застройка: контуры в метрах и коробки вокруг них. */
const around = { list: AROUND.map((a) => ({ floors: a[0], pts: Array.from({ length: (a.length - 1) / 2 }, (_, i) => [a[1 + i * 2] / 2, a[2 + i * 2] / 2]) })), boxes: [] };
for (const h of around.list) { // прямоугольник вдоль самой длинной стены
  let best = [0, 0]; h.pts.forEach((p, i) => { const q = h.pts[(i + 1) % h.pts.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (l > best[0]) best = [l, Math.atan2(-(q[1] - p[1]), q[0] - p[0])]; });
  const a = best[1], c = Math.cos(a), s = Math.sin(a), U = h.pts.map(([x, z]) => x * c - z * s), V = h.pts.map(([x, z]) => x * s + z * c), u = (Math.min(...U) + Math.max(...U)) / 2, v = (Math.min(...V) + Math.max(...V)) / 2;
  h.box = [u * c + v * s, -u * s + v * c, (Math.max(...U) - Math.min(...U)) / 2, (Math.max(...V) - Math.min(...V)) / 2, a]; if (Math.abs(h.box[0]) < 440 && Math.abs(h.box[1]) < 440) around.boxes.push(h.box);
}

/** Свободные места дворов: гаражи, парковки, площадки и мелочь. */
const grovePts = []; for (const p of WOODS) { const X = p.map((q) => q[0]), Z = p.map((q) => q[1]), g = []; for (let x = Math.min(...X); x < Math.max(...X); x += 0.9) for (let z = Math.min(...Z); z < Math.max(...Z); z += 0.9) { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if (p[i][1] > z !== p[j][1] > z && x < ((p[j][0] - p[i][0]) * (z - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; if (c) g.push([x, z]); } grovePts.push(g); }
const EXTRA = { SITES, ROADS, LOTS, PLAYS, RINKS, GARAGES, HUTS, KIOSKS, APRON, TRAILS, WALKS }, YARDSET = fill(EXTRA, { lots: 6, bays: 10, garages: 5, build: 2, rinks: 3, pipes: 7, plays: 9, shells: 12, tp: 13, kiosks: 8, cellars: 7, trash: 18, dogs: 3, sport: 16, huts: 24, pong: 11, tables: 28, heaps: 12, lawns: 44, spools: 9 }, { half: [412, 384], woods: grovePts, taken: [...PADS, ...around.boxes, ...COTTAGES.map(([x, z, a]) => [x, z, 9, 10, a]), ...[...HOUSES, ...SMALL].map(([x, z, a]) => [x, z, 4, 4, a])], keep: [[-262, 46, 9]], seed: 3, roam: 0, far: 58 });

/** Точка внутри какой-нибудь рощи? */
const groves = WOODS.map((p) => ({ p, b: [Math.min(...p.map((q) => q[0])), Math.min(...p.map((q) => q[1])), Math.max(...p.map((q) => q[0])), Math.max(...p.map((q) => q[1]))] }));
const wood = (x, z) => groves.some(({ p, b }) => { if (x < b[0] || x > b[2] || z < b[1] || z > b[3]) return false; let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if (p[i][1] > z !== p[j][1] > z && x < ((p[j][0] - p[i][0]) * (z - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; });

/** Вдоль дороги r через каждые step метров: [x, z, направление дороги]. */
function* along(r, step, from = step / 2) { const l = r.line; for (let t = from; t < l.length - 2; t += step) { const i = Math.floor(t), [x, z] = l[i], [a, b] = l[Math.min(l.length - 1, i + 2)], d = Math.hypot(a - x, b - z) || 1; yield [x, z, (a - x) / d, (b - z) / d]; } }

function finish({ toRoad, solid, free, inLot, distant, DOORS }) {
  const rnd = dice(91), { cars, put } = parking(rnd), ok = (x, z, m) => !solid(x, z, m) && !distant(x, z, m) && !PLAYS.some(([a, b]) => Math.hypot(x - a, z - b) < 7.5);
  // машины: на парковках и вдоль дворовых проездов
  for (const l of LOTS) for (let i = 0; i < l.n; i++) if (rnd() < (l.n === 6 || l.n === 10 ? 0.36 : 0.5)) put(at(l, (i - (l.n - 1) / 2) * BAY, (rnd() - 0.5) * 0.5), l.yaw + (rnd() < 0.6 ? 1 : -1) * PI / 2);
  const curb = []; for (const r of ROADS) if (!r.main) for (const [x, z, tx, tz] of along(r, 6.4)) for (const s of [1, -1]) { const o = r.w / 2 + 0.55, p = [x - tz * s * o, z + tx * s * o]; if (rnd() < 0.3 && ok(...p, 1.4) && toRoad(...p, r) > 2.2 && !inLot(...p, 1.5) && Math.abs(p[0]) < 400 && Math.abs(p[1]) < 372) curb.push([p, Math.atan2(-tz, tx) + (rnd() < 0.5 ? PI : 0)]); }
  for (let i = curb.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [curb[i], curb[j]] = [curb[j], curb[i]]; } for (const [p, a] of curb.slice(0, 90)) put(p, a);
  // фонари: [x, z, куда смотрит плечо]
  const LAMPS = []; for (const r of ROADS) { let k = 0; for (const [x, z, tx, tz] of along(r, r.main ? 33 : 42)) { const s = k++ % 2 ? 1 : -1, o = r.w / 2 + 1, p = [x - tz * s * o, z + tx * s * o]; if (Math.abs(p[0]) < 405 && Math.abs(p[1]) < 405 && toRoad(...p) > 0.5 && !solid(...p, 0.6) && !distant(...p, 0.4) && !inLot(...p, 0.5)) LAMPS.push([...p, Math.atan2(-(-tx * s), tz * s)]); } }
  // дорожки: вдоль фасада и от подъезда до проезда
  const PATHS = [...WALKS, ...SITES.map((s) => [1.3, [at(s, -(s.n * SEC / 2) - 1, 6.9), at(s, (s.n * SEC / 2) + 1, 6.9)]]), ...DOORS.map(({ s, u }) => { let d = 9.5; while (d < 15 && toRoad(...at(s, u, d)) > 0) d += 0.5; return [2.4, [at(s, u, 7), at(s, u, d < 15 ? d : 10)]]; })];
  // баки и ковровые перекладины: в торце или за домом, где есть место
  const BINS = [...(EXTRA.BINS2 || [])], RACKS = []; SITES.forEach((s, i) => { const h = s.n * SEC / 2; if (i % 3 === 0) for (const [u, d] of [[h + 3, 8], [-h - 3, 8], [0, 19], [0, -11]]) { const g = [-1.5, 0, 1.5].map((q) => at(s, u, d + q)); if (g.every((p) => free(...p, 0.9))) { g.forEach((p, k) => BINS.push([...p, s.yaw + PI / 2 + 0.06 * (k - 1)])); break; } } if (i % 4 === 1) { const p = at(s, 3, -14); if (free(...p, 1.5)) RACKS.push([...p, s.yaw + 0.3]); } });
  // переходы через большие улицы и знаки к ним: не у перекрёстка, а перед ним
  const ZEBRAS = [], SIGNS = []; for (const r of ROADS) if (r.main) for (const [x, z, tx, tz] of along(r, 9)) { if (toRoad(x, z, r) < 3 || ZEBRAS.some((q) => Math.hypot(q[0] - x, q[1] - z) < 85) || Math.abs(x) > 400 || Math.abs(z) > 400) continue; const a = Math.atan2(-tz, tx), o = r.w / 2 + 0.9; ZEBRAS.push([x, z, a, r.w]); for (const s of [1, -1]) SIGNS.push([x - tz * s * o - tx * s * 2.2, z + tx * s * o - tz * s * 2.2, a + (s > 0 ? -PI / 2 : PI / 2), 1]); }
  for (const l of LOTS) SIGNS.push([...at(l, (-l.n * BAY) / 2 - 0.8, 0), l.yaw, 2]);
  const ADS = [], say = [['ОКНА · ДВЕРИ', 'Ставим за один день', '#a8441c'], ['НОВЫЙ РАЙОН', 'Дома, которые стоят', '#2f6a3a'], ['РЕМОНТ КВАРТИР', 'Под ключ, с гарантией', '#1f4f7a'], ['СПОРТЗАЛ', 'Первое занятие бесплатно', '#6a3a7a']];
  for (const r of ROADS) if (r.main) for (const [x, z, tx, tz] of along(r, 60, 40)) { const s = ADS.length % 2 ? 1 : -1, o = r.w / 2 + 3, p = [x - tz * s * o, z + tx * s * o]; if (ADS.length < say.length && ADS.every((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) > 150) && free(...p, 2)) ADS.push([...p, Math.atan2(-tz, tx) + (s > 0 ? -PI / 2 : PI / 2), ...say[ADS.length]]); }
  return { CARS: cars, LAMPS, PATHS, BINS, RACKS, ZEBRAS, SIGNS: SIGNS.filter(([x, z]) => free(x, z, 0.2) || !solid(x, z, 0.5)), ADS };
}

/** Деревья: рядами вдоль улиц, гуще в парке, вразброс по дворам. */
function grove(put, R) {
  for (const r of ROADS) if (r.main) for (const [x, z, tx, tz] of along(r, 7.6)) for (const s of [1, -1]) { if (R() < 0.2) continue; const o = r.w / 2 + 3.4 + R.range(-0.4, 0.4); put(x - tz * s * o, z + tx * s * o, 4.6, 0.8, r.w > 9 ? (R() < 0.6 ? 4 : 3) : [0, 2, 3, 3, 7][R.int(5)], R.range(0.8, 1)); }
  for (const [x, z, a] of COTTAGES) for (const [u, v] of [[-5.5, 7.5], [6, 8.5], [-7, -8]]) put(...at({ c: [x, z], yaw: a }, u, v), 3, 0.4, 2 + R.int(2), R.range(0.42, 0.56));
  for (let i = 0; i < 15000; i++) { const x = R.range(-418, 418), z = R.range(-418, 418); if (wood(x, z)) { const q = R(); put(x, z, 4.7, 0.9, q < 0.34 ? 6 : q < 0.46 ? 5 : q < 0.68 ? R.int(2) : q < 0.82 ? 3 : q < 0.93 ? 2 : 7, R.range(0.85, 1.1)); } }
  return [4200, () => [R.range(-410, 410), R.range(-380, 380)]];
}

const M = (r, dir, s, v, c) => [r, dir, s, v, c], big = ROADS.map((r, i) => [i, r.pts.reduce((l, p, k) => l + (k ? Math.hypot(p[0] - r.pts[k - 1][0], p[1] - r.pts[k - 1][1]) : 0), 0)]).filter(([i, l]) => ROADS[i].main && l > 330).sort((a, b) => b[1] - a[1]).slice(0, 4);
const RIDES = big.flatMap(([i, l], k) => [M(i, 1, l * 0.2, 9 - k * 0.5, 0xd8d6cf), M(i, -1, l * 0.55, 8.6 - k * 0.4, 0x24262a), M(i, 1, l * 0.75, 8.2, [0x8c2f22, 0x7a8f9c, 0x3d5a3c, 0xa8843c][k])]);

export const RAYON = {
  id: 'rayon', title: 'Бровары', about: 'Район по настоящей карте: высотки, дворы, школа, магазины, частный сектор и парк', card: 'rayon.webp', curve: false,
  span: 848, paper: 3072, marks: 2048, half: [412, 384], near: [418, 418], dig: [-416, -384, 104, 96], reach: 2400, band: 760, wake: 30, haze: 0.6,
  SITES, CIVICS, PADS, ROADS, LOTS, PLAYS, RINKS, GARAGES, HUTS, KIOSKS, SHOPS: [], MARKET: null, FACTORY: null, COTTAGES, FAR: [], HORIZON: [], APRON, TRAILS, BEDS: [], CARS: [], RIDES, YARD: YARDSET, LINES: [], finish, grove, around,
  SPAWN: [-262, 0, 46], SPAWN_YAW: -1.2, VIEW: [[-262, 3, 46], [-230, 10, 34]],
};
