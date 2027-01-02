// Второй арсенал: шестьдесят с лишним единиц к тем, что в arsenal.js. Силуэты собираются из деталей, масса взрывчатки определяет всё остальное (см. rated в blast.js).

import { rated } from './blast.js';

export const p = (d) => `<path d="${d}"/>`, line = (d, w = 2.2) => `<path d="${d}" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round"/>`, r = (x, y, w, h) => p(`M${x} ${y}h${w}v${h}h-${w}z`);

/** Ствол сбоку, дуло слева. b — где начинается ствол, s — приклад, m — магазин, o — оптика. */
export function gun({ b = 4, th = 2.4, sup = 0, fore = [26, 46], box = [44, 78], s = 'fix', m = 'horn', mx = 58, o = '', bip = 0, brake = 0, drum = 0 }) {
  let d = r(b, 19 - th / 2, box[0] - b, th) + r(box[0], 13, box[1] - box[0], 9) + r(fore[0], 15, fore[1] - fore[0], 7);
  if (sup) d += r(b, 16, sup, 6); if (brake) d += r(b, 15, 7, 8); else if (!sup) d += r(b + 2, 12, 2, 6);
  d += p(`M${box[1] - 9} 22h7l5 13h-7z`);
  d += { fix: p(`M${box[1]} 14l30 1 6 1v14h-5l-17-7H${box[1]}z`), ar: r(box[1], 16, 12, 4) + p(`M${box[1] + 11} 13h17v15h-7l-4-7h-6z`), wire: line(`M${box[1]} 15h28v13M${box[1]} 20l28 8`), sniper: p(`M${box[1]} 15h34v15H${box[1] + 12}l-6-5H${box[1]}z`), none: '' }[s];
  d += { horn: p(`M${mx} 22h9c0 6-2 11-6 16l-8-4c4-4 5-8 5-12z`), box: r(mx, 22, 8, 13), flat: r(mx, 22, 10, 6), belt: r(mx - 4, 22, 16, 13), none: '', tube: r(b + 4, 21, fore[1] - b, 3) }[m];
  if (o === 'dot') d += r(box[0] + 8, 7, 10, 6); if (o === 'scope') d += r(box[0] - 2, 6, 30, 4.5) + r(box[0] + 8, 10, 4, 4); if (bip) d += line(`M${b + 16} 21l-5 15M${b + 19} 21l6 15`);
  return d;
}
/** Труба на плече. */
export const tube = ({ h = 9, a = 6, b = 112, bell = 0, cone = 0, grip = 46, box = 0 }) => r(a, 20 - h / 2, b - a, h) + (cone ? p(`M${a - 2} 20l12-${cone}h12l6 3v${2 * cone - 6}l-6 3h-12z`) : '') + (bell ? p(`M${b - 4} ${20 - h / 2}l8-${bell}v${h + 2 * bell}l-8-${bell}z`) : '') + p(`M${grip} ${20 + h / 2}h6l2 11h-7z`) + (box ? r(grip - 22, 20 - h / 2 - 8, 15, 8) : '');
/** Ракета или бомба в полёте: нос слева. w — крылья [x, вынос, хорда], f — хвост, n — длина носа. */
export const fly = ({ h = 9, a = 4, b = 112, n = 14, w = null, f = [96, 10, 13], under = 0 }) => p(`M${a} 20C${a + n * 0.4} ${20 - h / 2} ${a + n * 0.7} ${20 - h / 2} ${a + n} ${20 - h / 2}H${b}v${h}H${a + n}C${a + n * 0.7} ${20 + h / 2} ${a + n * 0.4} ${20 + h / 2} ${a} 20z`) + (w ? p(`M${w[0]} 20l${w[1] * 0.9}-${w[1]}h${w[2] * 0.6}l-${w[1] * 0.35} ${w[1]} ${w[1] * 0.35} ${w[1]}h-${w[2] * 0.6}z`) : '') + (f ? p(`M${f[0]} ${20 - h / 2}l${f[2] * 0.6}-${f[1]}h${f[2] * 0.6}v${2 * f[1] + h}h-${f[2] * 0.6}l-${f[2] * 0.6}-${f[1]}z`) : '') + (under ? r(under, 20 + h / 2, 18, 3) : '');
const egg = (k = 0) => p('M48 12c8-6 18-6 24 0 8 6 8 16 0 22-6 6-18 6-24 0-8-6-8-16 0-22z') + r(54, 1, 12, 8) + line('M66 4c10 0 14 6 12 16') + (k ? line('M46 22h28') : '');

// bomb(kg, ...) — авиабомба, rocket(...) — крылатая или баллистическая; kg — масса взрывчатки или боевой части
export const B = (id, name, kind, kg, far, drop, icon) => ({ id, group: 'bomb', name, kind, hand: 'laser', far, drop: { kg, way: 'steep', v: 215, eta: 4.6, size: 1, scale: 1, fuse: 'set', blast: rated(kg), ...drop }, icon });
export const R = (id, name, kind, kg, far, drop, icon) => ({ id, group: 'fly', name, kind, hand: 'laser', far, drop: { kg, size: 1, scale: 1, fuse: 'set', blast: rated(kg), ...drop }, icon });
export const low = { way: 'cruise', eta: 7, motor: true, low: 90, v: 235 }, hyper = { way: 'ballistic', eta: 4 };
export const G = (id, name, kind, hold, g, icon) => ({ id, group: 'gun', name, kind, hand: 'gun', hold, gun: { kick: 0.01, reload: 2.4, spread: 0.01, dmg: 1, mag: 30, rpm: 600, snd: 'rifle', zoom: 40, ...g }, icon });
export const T = (id, name, kind, hold, g, icon) => ({ id, group: 'rpg', name, kind, hand: 'gun', hold, gun: { rpm: 60, mag: 1, reload: 3, spread: 0.004, kick: 0.045, snd: 'launch', zoom: 30, v0: 110, k: 1, shot: id, ...g }, icon });
export const A = (id, name, kind, far, eta, arty, icon) => ({ id, group: 'art', name, kind, hand: 'laser', far, drop: { way: 'arty', eta, arty }, icon });
const H = (id, name, kind, hand, icon, o = {}) => ({ id, group: 'hand', name, kind, hand, hold: id, icon, ...o });

export const MORE = [
  G('ak12', 'АК-12', 'автомат, коллиматор, ровная очередь', 'ak12', { rpm: 700, auto: true, spread: 0.008, kick: 0.008, zoom: 34 }, gun({ s: 'ar', o: 'dot' })),
  G('akm', 'АКМ', '7,62 мм, бьёт тяжелее АК-74', 'akm', { rpm: 600, auto: true, spread: 0.013, dmg: 1.6, pierce: 2, kick: 0.015, rate: 0.88 }, gun({ b: 8 })),
  G('m4', 'M4A1', 'автомат 5,56 мм', 'm4', { rpm: 850, auto: true, spread: 0.008, dmg: 0.95, kick: 0.007, rate: 1.08, zoom: 34 }, gun({ s: 'ar', m: 'box', mx: 54, o: 'dot' })),
  G('scar', 'SCAR-H', '7,62 мм, двадцать тяжёлых пуль', 'scar', { rpm: 600, auto: true, mag: 20, spread: 0.008, dmg: 2, pierce: 2, kick: 0.018, rate: 0.84, zoom: 30 }, gun({ b: 8, s: 'ar', m: 'box', mx: 52, box: [40, 80], o: 'dot' })),
  G('val', 'АС «Вал»', 'почти бесшумный, 9 мм', 'val', { rpm: 900, auto: true, mag: 20, spread: 0.010, dmg: 1.5, pierce: 2, kick: 0.007, rate: 1.25, loud: 0.28 }, gun({ b: 10, sup: 34, s: 'wire', fore: [42, 48] })),
  G('pp19', 'ПП-19 «Витязь»', 'пистолет-пулемёт 9 мм', 'pp19', { rpm: 750, auto: true, spread: 0.014, dmg: 0.55, kick: 0.005, rate: 1.3, loud: 0.7, reload: 2 }, gun({ b: 18, s: 'wire', m: 'box', mx: 52, fore: [30, 46] })),
  G('pm', 'ПМ', 'пистолет Макарова', 'pm', { rpm: 320, mag: 8, spread: 0.014, dmg: 0.5, kick: 0.010, rate: 1.4, loud: 0.6, reload: 1.5, zoom: 48 }, p('M34 11h46l4 4v8H62l-4 4H48l-2-4H34z') + p('M66 22h16l6 16H72z')),
  G('deagle', 'Desert Eagle', '.50, крошит кирпич с одного магазина', 'deagle', { rpm: 220, mag: 7, spread: 0.010, dmg: 3.6, pierce: 2, kick: 0.045, rate: 0.9, loud: 1.2, reload: 1.8, snd: 'sniper', zoom: 46 }, p('M22 9h60l6 5v10H64l-4 4H50l-2-4H22z') + p('M68 23h18l6 16H74z')),
  G('m249', 'M249 SAW', 'пулемёт 5,56 мм, лента на 200', 'm249', { rpm: 850, auto: true, mag: 200, spread: 0.014, dmg: 1.1, kick: 0.006, snd: 'mg', rate: 1.08, reload: 5, zoom: 42 }, gun({ b: 2, m: 'belt', mx: 56, bip: 1 })),
  G('kord', '«Корд» 12,7 мм', 'крупнокалиберный, пилит стены', 'kord', { rpm: 620, auto: true, mag: 50, spread: 0.012, dmg: 9, pierce: 4, kick: 0.020, snd: 'mg', rate: 0.66, loud: 1.4, reload: 5.5, zoom: 38 }, gun({ b: 0, th: 4, brake: 1, m: 'belt', mx: 54, box: [40, 84], fore: [30, 40], bip: 1 })),
  G('minigun', 'M134 Minigun', 'шесть стволов, стена тает на глазах', 'minigun', { rpm: 1800, auto: true, mag: 600, pellets: 2, fan: 0.011, spread: 0.006, dmg: 1.3, kick: 0.003, snd: 'mg', rate: 1.35, loud: 0.8, reload: 6, zoom: 46, brass: true }, r(2, 12, 58, 3) + r(2, 17, 58, 3) + r(2, 22, 58, 3) + r(20, 10, 4, 17) + r(50, 10, 5, 17) + r(58, 8, 34, 20) + r(92, 12, 20, 6) + r(68, 28, 20, 9)),
  G('t5000', 'Т-5000', '.338, болтовая, точно вдаль', 't5000', { rpm: 46, mag: 5, spread: 0.008, dmg: 6, pierce: 3, kick: 0.045, snd: 'sniper', rate: 0.9, loud: 1.2, reload: 3, zoom: 5, sight: 'pso' }, gun({ b: 0, brake: 1, s: 'sniper', m: 'box', o: 'scope', box: [42, 78], fore: [34, 44], bip: 1 })),
  G('m82', 'Barrett M82', '12,7 мм, полуавтомат', 'm82', { rpm: 130, mag: 10, spread: 0.014, dmg: 15, pierce: 4, kick: 0.055, snd: 'sniper', rate: 0.74, loud: 1.5, reload: 3.4, zoom: 6.5, sight: 'pso' }, gun({ b: 0, th: 3.4, brake: 1, s: 'sniper', m: 'box', o: 'scope', box: [36, 82], fore: [30, 38], bip: 1 })),
  G('ks23', 'КС-23', 'карабин 23 мм, картечь с кулак', 'ks23', { rpm: 62, mag: 4, pellets: 14, fan: 0.045, spread: 0.01, dmg: 1.5, kick: 0.060, snd: 'shotgun', rate: 0.74, loud: 1.3, reload: 3, zoom: 46 }, gun({ b: 6, th: 5, m: 'tube', fore: [22, 40] })),

  T('rpg26', 'РПГ-26 «Аглень»', 'одноразовая труба, кумулятивный', 'rpg26', { model: 'heat', v0: 144, vmax: 150 }, tube({ h: 9, a: 14, b: 106 })),
  T('rpg28', 'РПГ-28 «Клюква»', 'тандем 125 мм, прошивает дом', 'rpg28', { model: 'tandem', v0: 120, vmax: 150, kick: 0.06 }, tube({ h: 14, a: 6, b: 114 })),
  T('rpg29', 'РПГ-29 «Вампир»', 'тандем 105 мм, далеко и точно', 'rpg29', { model: 'tandem', v0: 180, vmax: 280, spread: 0.002, zoom: 18, sight: 'pgo' }, tube({ h: 8, a: 0, b: 116, bell: 2, box: 1 })),
  T('at4', 'AT4', 'кумулятивный, 84 мм', 'at4', { model: 'heat', v0: 180, vmax: 290 }, tube({ h: 10, a: 12, b: 108, bell: 4 })),
  T('carl', '«Карл Густав»', 'фугас 84 мм, крошит стены', 'carl', { model: 'metis', v0: 160, vmax: 240, reload: 2.6, zoom: 18, sight: 'pgo' }, tube({ h: 8, a: 8, b: 106, bell: 7, box: 1 })),
  T('nlaw', 'NLAW', 'захват цели, бьёт сверху', 'nlaw', { model: 'jav', v0: 40, vmax: 200, guide: 'top', spread: 0, zoom: 16, sight: 'pgo' }, tube({ h: 11, a: 12, b: 106, bell: 4, box: 1 }) + r(10, 11, 8, 18)),
  T('kornet', '«Корнет»', 'термобар, десять кило тротила', 'kornet', { model: 'metis', v0: 90, vmax: 250, guide: 'look', spread: 0, zoom: 12, sight: 'pgo' }, tube({ h: 9, a: 4, b: 112, box: 1 }) + line('M52 30L36 39M58 30l16 9')),
  T('stugna', '«Стугна-П»', 'управляемая, 130 мм', 'stugna', { model: 'metis', v0: 80, vmax: 220, guide: 'look', spread: 0, zoom: 11, sight: 'pgo' }, tube({ h: 11, a: 8, b: 110 }) + r(50, 4, 22, 10) + line('M52 31L34 39M58 31l18 8')),
  T('ags30', 'АГС-30', 'гранаты очередью, тридцать в ленте', 'ags30', { model: 'vog', rpm: 400, auto: true, mag: 30, reload: 4.5, spread: 0.012, kick: 0.012, snd: 'thump', v0: 120, puff: 0, lob: 1 }, r(10, 16, 34, 5) + r(40, 11, 44, 13) + `<circle cx="58" cy="28" r="10"/>` + line('M50 30L30 39M70 30l20 9')),
  T('m32', 'M32 MGL', 'шесть гранат 40 мм', 'rg6', { model: 'vog', rpm: 200, mag: 6, reload: 3.6, spread: 0.006, kick: 0.033, snd: 'thump', rate: 1.1, v0: 80, puff: 0, lob: 1 }, r(14, 15, 28, 6) + r(40, 10, 24, 18) + r(64, 14, 22, 8) + r(86, 15, 10, 4) + r(95, 12, 7, 17) + p('M68 22h7l4 13h-7z')),
  { id: 'lpo', group: 'rpg', name: 'ЛПО-50', kind: 'струйный огнемёт, льёт огнём', hand: 'gun', hold: 'lpo', gun: { flame: true, auto: true, rpm: 900, mag: 120, reload: 4, spread: 0.02, kick: 0.0015, snd: null, zoom: 46 }, icon: r(8, 17, 56, 6) + r(2, 15, 8, 10) + r(64, 14, 16, 9) + p('M68 23h7l3 12h-6z') + line('M80 18c14 0 10 12 24 10', 3) + r(100, 8, 8, 28) + r(110, 8, 8, 28) },

  H('rgd5', 'РГД-5', 'наступательная, 110 г тротила', 'toss', egg()),
  H('rgo', 'РГО', 'рвётся от удара', 'toss', egg(1)),
  H('rkg3', 'РКГ-3', 'кумулятивная, прожигает вниз', 'toss', r(40, 9, 32, 22) + r(72, 16, 30, 8) + p('M40 9c-6 4-8 18 0 22z')),
  H('rdg2', 'РДГ-2', 'дымовая, закрывает двор', 'toss', r(34, 12, 52, 16) + r(30, 14, 4, 12) + line('M30 18c-10-2-12-8-22-6M30 24c-10 2-10 8-20 6')),
  H('an14', 'Термитная AN-M14', 'прожигает перекрытие насквозь', 'toss', r(42, 9, 36, 22) + r(78, 14, 8, 12) + line('M84 14c10-2 12 6 10 14')),
  H('satchel', 'Сумка с взрывчаткой', 'десять килограммов, по кнопке', 'charge', r(30, 12, 60, 24) + p('M34 12c4-12 48-12 52 0h-6c-4-6-36-6-40 0z'), { bang: ['shell', 1.13, 10] }),
  H('tm62', 'ТМ-62', 'противотанковая мина, по кнопке', 'charge', `<ellipse cx="60" cy="24" rx="44" ry="12"/>` + r(48, 7, 24, 6), { bang: ['shell', 1.03, 7.5] }),

  A('podnos', '2Б14 «Поднос»', 'миномёт 82 мм, частит', 30, 4, { kg: 0.42, cal: 0.16, v: 200, el: 1.3, max: 40, min: 0.1 }, p('M34 36L70 6l5 6-36 29z') + line('M62 18l16 20M62 18l2 20M28 38h60')),
  A('tulip', '«Тюльпан» 240 мм', 'самый большой миномёт, пробивает дом', 90, 5.5, { kg: 32, cal: 0.88, v: 260, el: 1.4, max: 8, min: 1 }, p('M8 22h104l6 7-8 9H16l-10-8z') + p('M44 22L98 0l4 7-46 19z')),
  A('m777', 'M777 155 мм', 'лёгкая гаубица, ложится кучно', 55, 5, { kg: 10.8, cal: 0.56, v: 310, el: 0.9, max: 40, min: 0.14, wide: 0.6 }, p('M0 8l4-3 62 17 8-2 10 8-6 7H52l-4-9z') + line('M72 34l42 4M58 34l-30 5') + `<circle cx="68" cy="31" r="7"/>`),
  A('koal', '«Коалиция-СВ»', '152 мм, самая скорострельная', 55, 5, { kg: 8.5, cal: 0.54, v: 320, el: 0.95, max: 40, min: 0.1, wide: 0.8 }, r(0, 9, 52, 4) + r(0, 7, 8, 8) + p('M50 2h40l8 8v10h12l6 6-6 9H34l-6-8 8-7h12z')),
  A('himars', 'HIMARS', 'шесть точных ракет по 90 кг', 75, 6, { kg: 51, cal: 0.66, v: 420, el: 1.1, max: 6, min: 0.5, jet: true, wide: 0.15 }, r(2, 24, 112, 7) + p('M4 24V12h14l6 12z') + p('M46 2l58 6v15H46z') + `<circle cx="18" cy="33" r="6"/><circle cx="74" cy="33" r="6"/><circle cx="96" cy="33" r="6"/>`),
  A('tornado', '«Торнадо-С»', '300 мм, с наведением', 90, 6, { kg: 95, cal: 0.86, v: 380, el: 0.95, max: 12, min: 0.4, jet: true, wide: 0.35 }, r(2, 25, 112, 7) + p('M26 0l84 8-2 13-84-8z') + p('M2 25V13h16l6 12z') + `<circle cx="16" cy="34" r="5"/><circle cx="32" cy="34" r="5"/><circle cx="78" cy="34" r="5"/><circle cx="94" cy="34" r="5"/>`),

  B('fab100', 'ФАБ-100', 'маленькая, выбивает комнату', 45, 25, { model: 'dumb', scale: 0.62, blast: rated(45) }, fly({ h: 14, a: 34, b: 84, n: 16, f: [78, 5, 12] })),
  B('gbu39', 'GBU-39 SDB', 'малая планирующая, бьёт точно', 16, 20, { way: 'glide', v: 220, model: 'sdb', scale: 1, fuse: 'in', blast: rated(16) }, fly({ h: 6, a: 20, b: 98, n: 18, w: [48, 15, 10], f: [88, 6, 10] })),
  B('gbu38', 'JDAM GBU-38', '227 кг, по спутнику', 89, 30, { way: 'glide', v: 225, model: 'jdam', scale: 0.8, blast: rated(89) }, fly({ h: 9, a: 14, b: 100, n: 22, w: [50, 7, 20], f: [90, 8, 12] })),
  B('gbu31', 'JDAM GBU-31', '907 кг, по спутнику', 429, 55, { way: 'glide', v: 225, model: 'jdam', scale: 1.35, blast: rated(429) }, fly({ h: 14, a: 4, b: 104, n: 26, w: [46, 8, 24], f: [94, 9, 14] })),
  B('odab1500', 'ОДАБ-1500', 'объёмный взрыв на весь двор', 1100, 90, { v: 190, model: 'odab', scale: 1.4, size: 1.4, blast: 'odab', fuse: 'air' }, fly({ h: 20, a: 12, b: 96, n: 10, f: [88, 6, 14] }) + r(2, 19, 12, 2)),
  B('zab500', 'ЗАБ-500', 'зажигательная, льёт термит', 0, 50, { v: 200, model: 'dumb', scale: 1, cluster: { n: 46, r: 15, high: 70, v: 90, kind: 'star' } }, fly({ h: 14, a: 6, b: 62, n: 12, f: [54, 5, 10] }) + [[76, 8], [84, 24], [94, 14], [104, 30], [110, 8], [90, 34]].map(([x, y]) => p(`M${x} ${y}c5 5 4 9 0 9s-5-4 0-9z`)).join('')),
  B('fab5000', 'ФАБ-5000', '2,2 тонны взрывчатки', 2210, 110, { v: 205, eta: 5.2, model: 'dumb', scale: 1.95, blast: rated(2210) }, fly({ h: 24, a: 4, b: 100, n: 26, f: [92, 6, 16] })),
  B('fab9000', 'ФАБ-9000', '4,3 тонны, квартал не переживёт', 4297, 150, { v: 205, eta: 5.6, model: 'dumb', scale: 2.5, blast: rated(4297) }, fly({ h: 30, a: 2, b: 104, n: 28, f: [96, 4, 16] })),
  B('moab', 'GBU-43 MOAB', '11 тонн, рвётся над землёй', 11000, 200, { way: 'glide', v: 150, eta: 6, model: 'moab', scale: 1, fuse: 'now', blast: rated(11000) }, fly({ h: 24, a: 2, b: 106, n: 22, w: [44, 7, 26], f: [96, 7, 16] })),
  B('gbu57', 'GBU-57 MOP', '13 тонн стали, рвётся в подвале', 2420, 110, { v: 320, eta: 5, model: 'mop', scale: 1, fuse: 'deep', blast: rated(2420) }, fly({ h: 13, a: 0, b: 110, n: 30, w: [52, 8, 20], f: [100, 11, 12] })),

  R('zircon', '«Циркон»', 'гиперзвук, 300 кг, не увернёшься', 300, 55, { ...hyper, v: 2400, model: 'zircon', blast: rated(300, true) }, p('M2 20l34-5h60l10-6h8v22h-8l-10-6H36z') + r(50, 25, 30, 5) + p('M70 15l12-9h10l-4 9z')),
  R('kinzhal', '«Кинжал»', 'гиперзвук, 480 кг, бьёт отвесно', 480, 65, { ...hyper, v: 3000, model: 'kinzhal', blast: rated(480, true) }, p('M0 20c14-5 30-8 46-8h48l12 3v10l-12 3H46C30 28 14 25 0 20z') + p('M90 12l10-9h10l-3 10zM90 28l10 9h10l-3-10z')),
  R('tochka', '«Точка-У»', 'баллистическая, 162 кг', 162, 45, { ...hyper, v: 1000, model: 'tochka', blast: rated(162, true) }, fly({ h: 15, a: 4, b: 108, n: 34, w: [64, 12, 16], f: [98, 7, 12] })),
  R('atacms', 'ATACMS', 'баллистическая, 227 кг боевая часть', 100, 40, { ...hyper, v: 1000, model: 'atacms', blast: rated(100, true) }, fly({ h: 13, a: 4, b: 110, n: 30, f: [98, 9, 14] })),
  R('x59', 'Х-59МК2', 'крылатая, 310 кг, влетает в окно', 310, 50, { ...low, v: 260, model: 'x59', fuse: 'in' }, fly({ h: 10, a: 4, b: 108, n: 14, w: [56, 15, 14], f: [14, 8, 10] }) + r(60, 27, 34, 7)),
  R('x69', 'Х-69', 'малозаметная, 310 кг', 310, 50, { ...low, v: 260, model: 'x69' }, p('M2 20l14-7h82l12 4v6l-12 4H16z') + p('M46 13L66 1h10L64 13z') + p('M92 13l8-8h9v30h-9l-8-8z')),
  R('x101', 'Х-101', 'стратегическая, 450 кг', 450, 60, { ...low, model: 'x101' }, fly({ h: 10, a: 0, b: 112, n: 20, w: [48, 17, 12], f: [102, 7, 11] }) + r(78, 25, 16, 6)),
  R('tomahawk', '«Томагавк»', 'крылатая, 450 кг', 450, 60, { ...low, model: 'tomahawk' }, fly({ h: 9, a: 2, b: 112, n: 12, w: [52, 16, 10], f: [102, 8, 11], under: 74 })),
  R('storm', 'Storm Shadow', 'пробивает дом и рвётся внизу', 450, 60, { ...low, v: 270, model: 'storm', fuse: 'deep' }, p('M2 20l12-7h86l10 3v8l-10 3H14z') + p('M40 13L62 1h12L60 13z') + p('M90 13l8-9h9v32h-9l-8-9z')),
  R('x22', 'Х-22', '630 кг, сверхзвук, летит в дом целиком', 630, 75, { way: 'steep', v: 1100, eta: 4.4, motor: true, model: 'x22', scale: 1, fuse: 'set' }, fly({ h: 14, a: 2, b: 112, n: 30, w: [46, 15, 34], f: [98, 9, 16] })),
  R('iskk2', '«Искандер-К»', 'крылатая, 480 кг, низко над крышами', 480, 65, { ...low, v: 245, low: 75, model: 'tomahawk' }, fly({ h: 10, a: 2, b: 110, n: 16, w: [54, 13, 12], f: [100, 9, 12], under: 70 })),
  R('oniks', '«Оникс»', 'сверхзвуковая, 300 кг, с разгона в стену', 300, 55, { way: 'flat', v: 750, eta: 3.8, motor: true, model: 'oniks', fuse: 'in' }, p('M0 20l14-3v-5h92v16H14v-5z') + p('M48 12L64 2h14l-4 10zM48 28l16 10h14l-4-10zM96 12l8-8h8v8zM96 28l8 8h8v-8z')),
  R('neptun', '«Нептун»', 'крылатая, 150 кг', 150, 40, { ...low, v: 250, model: 'x69', scale: 1.1 }, fly({ h: 10, a: 6, b: 106, n: 12, w: [44, 13, 16], f: [92, 10, 14], under: 60 })),
  R('flamingo', '«Фламинго»', 'огромная крылатая, тонна с лишним', 1150, 100, { ...low, v: 245, eta: 7.5, low: 110, model: 'flamingo' }, fly({ h: 12, a: 2, b: 110, n: 20, w: [46, 18, 12], f: [98, 8, 12] }) + r(60, 4, 46, 7)),
  R('jassm', 'AGM-158 JASSM', 'малозаметная, 450 кг, пробивает бетон', 450, 60, { ...low, v: 255, model: 'storm', fuse: 'deep' }, p('M2 21l16-8h80l14 5v6l-14 3H12z') + p('M44 13L66 2h12L64 13z') + p('M94 13l6-11h8v11z')),
  { id: 'tu22', group: 'fly', name: 'Ту-22М3, ковёр', kind: 'двенадцать ФАБ-500 полосой', hand: 'laser', far: 130, drop: { kg: 200, way: 'steep', v: 210, eta: 5.6, size: 1, model: 'dumb', scale: 1, blast: 'b500', fuse: 'set', line: { n: 12, gap: 13, lag: 0.2 } }, icon: p('M0 20l22-4h30L84 0h10L76 16h26l12-12h6l-6 16 6 16h-6l-12-12H76l18 16H84L52 24H22z') },
  { id: 'b52', group: 'fly', name: 'B-52, ковёр', kind: 'двадцать бомб по 227 кг', hand: 'laser', far: 150, drop: { kg: 89, way: 'steep', v: 210, eta: 6, size: 1, model: 'dumb', scale: 0.8, blast: rated(89), fuse: 'set', line: { n: 20, gap: 10, lag: 0.15 } }, icon: p('M0 20c4-4 8-4 14-4h30L70 0h8L62 16h40l10-9h6l-4 13 4 13h-6l-10-9H62l16 16h-8L44 24H14c-6 0-10 0-14-4z') + r(62, 5, 9, 3) + r(62, 32, 9, 3) },
  { id: 'a10', group: 'fly', name: 'A-10, пушка GAU-8', kind: 'сто снарядов 30 мм за секунду', hand: 'laser', far: 25, drop: { way: 'plane', eta: 4.2, salvo: { kind: 'gsh', n: 100, gap: 0.014, v: 980, r: 1.5, line: 22 } }, icon: p('M0 20l12-4h34V0h10v16h34l6-9h10v26H96l-6-9H56v16H46V24H12z') + r(72, 6, 16, 6) + r(72, 28, 16, 6) },
  R('lancet', '«Ланцет»', 'барражирующий, 3 кг, пикирует', 3, 20, { way: 'cruise', eta: 8, low: 55, v: 75, buzz: 2.5, model: 'lancet', blast: 'shell', size: 0.76, fuse: 'now' }, r(6, 18, 106, 4) + p('M30 20L18 3h7l16 17-16 17h-7zM82 20L70 3h7l16 17-16 17h-7z')),
  R('hellfire', 'AGM-114 Hellfire', 'с вертолёта, 9 кг', 9, 25, { way: 'flat', eta: 3.4, v: 380, motor: true, model: 'hellfire', blast: 'shell', size: 1.1, fuse: 'now' }, fly({ h: 9, a: 14, b: 100, n: 12, w: [44, 7, 10], f: [88, 9, 14] })),
  R('s13', 'С-13', 'десять бетонобойных ракет', 1.8, 40, { way: 'plane', eta: 4.2, salvo: { kind: 's13', n: 10, gap: 0.16, v: 500, r: 5 } }, [[10, 9], [2, 22], [14, 35]].map(([x, y]) => `<g transform="translate(${x} ${y - 6})">${p('M0 6l12-4h66v8H12z')}${p('M74 2l9-4h6v16h-6l-9-4z')}</g>`).join('')),

  { id: 'tgun', group: 'tool', name: 'Тулган', kind: 'гравипушка, спавн, удаление, ремонт', hand: 'gun', hold: 'tgun', gun: { tool: true, auto: true, rpm: 600, mag: 1, reload: 0, spread: 0, kick: 0, snd: null, zoom: 70 }, icon: p('M30 12h46l12 5v12H74l-4 9H58l3-9H30z') + r(80, 4, 20, 12) + p('M30 14l-18-6 2-4 18 5zM30 27l-18 6 2 4 18-5z') + r(16, 18, 14, 5) },
  { id: 'ext', group: 'tool', name: 'Огнетушитель', kind: 'порошковый, сбивает пламя', hand: 'gun', hold: 'ext', gun: { foam: true, auto: true, rpm: 1200, mag: 600, reload: 1.5, spread: 0.03, kick: 0, snd: null, zoom: 50 }, icon: r(46, 12, 42, 18) + p('M88 12c8 2 8 16 0 18z') + r(40, 17, 6, 8) + line('M40 20C26 20 26 32 10 30', 3.4) + p('M12 26L2 24v12l10-3z') },
];
