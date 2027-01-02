// Третий арсенал: выстрелы к РПГ-7, ещё пятнадцать стволов, одноразовые трубы, бомбы, ракеты и удары авиацией.
// Устроено как armory.js; JOLT — что делает граната или ракета, когда долетела.

import { rated } from './blast.js';
import { A, B, G, R, T, fly, gun, hyper, line, low, p, r, tube } from './armory.js';

// jet — сила кумулятивной струи (light — без заброневого взрыва), fog — объёмный взрыв, blast и size — строка BLAST,
// act: screen — дым, spill — разлившийся огонь, hop — подпрыгивает и рвётся на высоте двух метров; war — насколько больно бронетехнике
export const JOLT = {
  pg7v: { jet: 0.86, light: 1, war: 0.24 }, pg7vm: { jet: 0.84, light: 1, war: 0.23 }, pg7vs: { jet: 0.95, light: 1, war: 0.3 }, type69: { act: 'hop', blast: 'frag', size: 1.05, war: 0.05 }, gtb: { fog: 0.92, war: 0.14 }, pgsmoke: { act: 'screen', war: 0 }, pgburn: { act: 'spill', war: 0.05 },
  mine82: { blast: 'he84', size: 0.95, war: 0.1 }, mine120: { blast: 'shell', size: 0.76, war: 0.2 }, diy: { fog: 1.25, war: 0.16 },
  rpg18: { jet: 0.8, light: 1, war: 0.22 }, m72: { jet: 0.84, light: 1, war: 0.24 }, rshg2: { fog: 0.95, war: 0.15 }, rpg27: { jet: 1.28, war: 0.52 }, rpg30: { jet: 1.36, war: 0.66 }, pzf3: { jet: 1.35, war: 0.62 }, tow: { jet: 1.52, war: 0.72 },
};
export const JOLTS = (k) => JOLT[k] || null;

const P = (id, name, kind, v0, vmax, icon) => ({ id, group: 'pg', name, kind, v0, vmax, icon });
/** Выстрел к РПГ-7: l и h — длина и калибр боевой части, k — форма носа. */
const shot = (l, h, k = 'cone') => ({ cone: p(`M${62 - l} 20l8-3h6l${l * 0.34}-${h - 3}h${l * 0.28}l${l * 0.22} ${h - 4}h40l14-6h5l-5 10 5 10h-5l-14-6H${62 - l + 14 + l * 0.84}l-${l * 0.22} ${h - 4}h-${l * 0.28}l-${l * 0.34}-${h - 3}h-6z`), pipe: p(`M${62 - l} 20l6-${h * 0.6}l8-${h * 0.4}h${l - 18}l8 ${h - 4}h36l14-6h5l-5 10 5 10h-5l-14-6H64l-8 ${h - 4}H${76 - l}l-8-${h * 0.4}z`), mine: p(`M${62 - l} 20l5-4h6c6-${h} 20-${h} 30-${h * 0.6}l12 ${h * 0.6 - 4}h38l14-6h5l-5 10 5 10h-5l-14-6H${103 - l}l-12 ${h * 0.6 - 4}c-10 ${h * 0.4}-24 ${h * 0.4}-30-${h * 0.6 - 4}h-6z`) })[k];

/** Ставятся сразу за родными выстрелами РПГ-7. */
export const ROUNDS7 = [
  P('pg7v', 'ПГ-7В', 'самый первый, 85 мм', 120, 300, shot(56, 13)),
  P('pg7vm', 'ПГ-7ВМ', '70 мм, легче и быстрее', 140, 335, shot(50, 10.5)),
  P('pg7vs', 'ПГ-7ВС', '72 мм, пробивает глубже', 140, 320, shot(54, 11)),
  P('type69', '«Тип 69» осколочный', 'подпрыгивает и рвётся над землёй', 110, 260, shot(46, 9, 'pipe')),
  P('gtb', 'ГТБ-7', 'болгарский термобар, 93 мм', 95, 220, shot(52, 12, 'pipe')),
  P('pgsmoke', 'Дымовой', 'ставит белую завесу', 110, 240, shot(44, 9, 'pipe') + line('M4 8c6-6 10 4 16-3M2 33c7 5 10-4 17 2')),
  P('pgburn', 'Зажигательный', 'разливает огонь там, куда попал', 105, 230, shot(48, 11, 'pipe') + p('M4 6c6 5 5 9 0 9s-5-4 0-9zM10 26c6 5 5 9 0 9s-5-4 0-9z')),
  P('mine82', 'Мина 82 мм', 'самоделка: мина на пороховом заряде', 80, 170, shot(54, 15, 'mine')),
  P('mine120', 'Мина 120 мм', 'самоделка: летит недалеко, бьёт как снаряд', 58, 110, shot(60, 21, 'mine')),
  P('diy', 'Самодельный термобар', 'четыре кило смеси в толстой трубе', 68, 140, shot(58, 17, 'pipe')),
];

const su = (w, n) => p('M0 20l16-3h30L66 2h9l-9 15h26l9-10h7l-3 13 3 13h-7l-9-10H66l9 15h-9L46 23H16z') + Array.from({ length: n }, (_, i) => r(50 + i * w, 33 - i * 9, 14, 4)).join('');
const C = (id, name, kind, far, n, gap, lag, o, icon) => ({ id, group: 'fly', name, kind, hand: 'laser', far, drop: { size: 1, scale: 1, fuse: 'set', line: { n, gap, lag, ...o.line }, ...Object.fromEntries(Object.entries(o).filter(([k]) => k !== 'line')) }, icon });

export const DEPOT = [
  // ---------------------------------------------------------------- стрелковое
  G('aks74u', 'АКС-74У', 'укороченный, громкий и злой', 'aks74u', { rpm: 700, auto: true, spread: 0.016, dmg: 0.9, kick: 0.011, rate: 1.12, loud: 1.15, reload: 2.1 }, gun({ b: 20, s: 'wire', fore: [32, 46] })),
  G('an94', 'АН-94 «Абакан»', 'бьёт парами: две пули в одну точку', 'an94', { rpm: 330, auto: true, mag: 15, pellets: 2, brass: true, fan: 0.001, spread: 0.007, kick: 0.009, rate: 1.04 }, gun({ b: 2, brake: 1 })),
  G('rpk74', 'РПК-74М', 'ручной пулемёт, 45 патронов', 'rpk74', { rpm: 600, auto: true, mag: 45, spread: 0.009, dmg: 1.1, kick: 0.007, rate: 0.96, zoom: 36 }, gun({ b: 0, th: 3, bip: 1 })),
  G('hk416', 'HK416', '5,56 мм, ровный как по линейке', 'hk416', { rpm: 850, auto: true, spread: 0.007, kick: 0.006, rate: 1.05, zoom: 30 }, gun({ b: 6, s: 'ar', m: 'box', mx: 54, o: 'dot', fore: [18, 46] })),
  G('fal', 'FN FAL', '7,62 мм, одиночными крошит кирпич', 'fal', { rpm: 420, mag: 20, spread: 0.007, dmg: 2.2, pierce: 2, kick: 0.020, rate: 0.82, zoom: 36 }, gun({ b: 0, m: 'box', mx: 54 })),
  G('shak12', 'ШАК-12', '12,7 мм вблизи, сносит двери', 'shak12', { rpm: 600, auto: true, mag: 20, spread: 0.012, dmg: 4.6, pierce: 2, kick: 0.028, rate: 0.7, loud: 1.1, reload: 2.8, zoom: 32 }, gun({ b: 14, th: 4, s: 'ar', m: 'box', mx: 70, o: 'dot', fore: [26, 46], brake: 1 })),
  G('mp5', 'MP5', '9 мм, мягкая очередь', 'mp5', { rpm: 800, auto: true, spread: 0.010, dmg: 0.55, kick: 0.004, rate: 1.34, loud: 0.65, reload: 2 }, gun({ b: 22, s: 'wire', fore: [30, 46] })),
  G('glock', 'Glock 18', 'пистолет, стреляет очередями', 'glock', { rpm: 1100, auto: true, mag: 33, spread: 0.018, dmg: 0.5, kick: 0.009, rate: 1.45, loud: 0.6, reload: 1.5, zoom: 48 }, p('M30 11h54v12H62l-3 4H46l-2-4H30z') + p('M66 22h15l6 18H73z')),
  G('m1911', 'M1911', '.45, тяжёлая тихая пуля', 'm1911', { rpm: 300, mag: 7, spread: 0.012, dmg: 1, kick: 0.018, rate: 1.1, loud: 0.8, reload: 1.5, zoom: 47 }, p('M26 11h56l4 3v9H62l-3 4H46l-2-4H26z') + p('M68 22h15l6 16H75z')),
  G('pecheneg', '«Печенег»', '7,62 мм, лента на 200, точнее ПКМ', 'pecheneg', { rpm: 720, auto: true, mag: 200, spread: 0.010, dmg: 2, pierce: 2, kick: 0.007, snd: 'mg', rate: 0.88, reload: 5, zoom: 38 }, gun({ b: 0, th: 4, m: 'belt', mx: 56, bip: 1, fore: [4, 40] })),
  G('mg3', 'MG3', '1200 выстрелов в минуту', 'mg3', { rpm: 1200, auto: true, mag: 250, spread: 0.016, dmg: 1.8, pierce: 2, kick: 0.007, snd: 'mg', rate: 1.16, reload: 5, zoom: 42 }, gun({ b: 0, th: 5, m: 'belt', mx: 52, bip: 1, box: [38, 82] })),
  G('vss', 'ВСС «Винторез»', 'бесшумная снайперская, 9 мм', 'vss', { rpm: 380, mag: 20, spread: 0.007, dmg: 1.9, pierce: 2, kick: 0.010, rate: 1.2, loud: 0.26, zoom: 12, sight: 'pso' }, gun({ b: 10, sup: 36, s: 'sniper', o: 'scope', fore: [44, 50] })),
  G('awm', 'AWM', '.338, болтовая, одна пуля — одна дыра', 'awm', { rpm: 42, mag: 5, spread: 0.007, dmg: 7, pierce: 3, kick: 0.050, snd: 'sniper', rate: 0.86, loud: 1.25, reload: 3, zoom: 4.5, sight: 'pso' }, gun({ b: 0, th: 3.2, brake: 1, s: 'sniper', m: 'box', o: 'scope', box: [40, 76], bip: 1 })),
  G('benelli', 'Benelli M4', 'полуавтомат 12 калибра', 'benelli', { rpm: 300, mag: 7, pellets: 9, fan: 0.030, spread: 0.01, dmg: 1, kick: 0.034, snd: 'shotgun', rate: 1.05, reload: 2.8, zoom: 44 }, gun({ b: 4, th: 4, m: 'tube', fore: [20, 42], s: 'ar' })),
  G('aa12', 'AA-12', 'картечь очередью, барабан на 20', 'aa12', { rpm: 300, auto: true, mag: 20, pellets: 9, fan: 0.040, spread: 0.012, dmg: 1, kick: 0.014, snd: 'shotgun', rate: 0.94, reload: 3.4, zoom: 46 }, gun({ b: 14, th: 5, m: 'none', box: [30, 84], fore: [20, 32], s: 'fix' }) + '<circle cx="62" cy="31" r="9"/>'),

  // ---------------------------------------------------------------- трубы
  T('rpg18', 'РПГ-18 «Муха»', 'самая лёгкая труба, 64 мм', 'rpg18', { model: 'pg7vm', v0: 114, vmax: 118 }, tube({ h: 7, a: 18, b: 102 })),
  T('m72', 'M72 LAW', 'кумулятивный, 66 мм', 'm72', { model: 'pg7vm', v0: 145, vmax: 150 }, tube({ h: 7, a: 22, b: 98, bell: 2 })),
  T('rshg2', 'РШГ-2', 'штурмовая, термобар в комнату', 'rshg2', { model: 'gtb', v0: 140, vmax: 145 }, tube({ h: 9, a: 14, b: 106 }) + r(40, 15, 3, 9)),
  T('rpg27', 'РПГ-27 «Таволга»', 'тандем 105 мм, одноразовая', 'rpg27', { model: 'tandem', v0: 115, vmax: 125, kick: 0.055 }, tube({ h: 12, a: 8, b: 110 })),
  T('rpg30', 'РПГ-30 «Крюк»', 'вперёд летит обманка, следом тандем', 'rpg30', { model: 'tandem', v0: 120, vmax: 135, kick: 0.06 }, tube({ h: 12, a: 6, b: 112 }) + r(20, 27, 60, 5)),
  T('pzf3', 'Panzerfaust 3', 'надкалиберный, 110 мм', 'pzf3', { model: 'heat', v0: 152, vmax: 245, spread: 0.003, zoom: 20, sight: 'pgo' }, tube({ h: 7, a: 26, b: 108, cone: 10, grip: 60, box: 1 })),
  T('tow', 'TOW-2', 'тяжёлый ПТРК, 152 мм', 'tow', { model: 'metis', v0: 75, vmax: 300, guide: 'look', spread: 0, zoom: 10, sight: 'pgo' }, tube({ h: 12, a: 2, b: 114 }) + r(50, 5, 24, 9) + line('M54 32L34 39M60 32l20 8M57 32v8')),

  // ---------------------------------------------------------------- бомбы
  B('ofab100', 'ОФАБ-100-120', 'лёгкая, много осколков', 46, 25, { model: 'dumb', scale: 0.66 }, fly({ h: 13, a: 30, b: 86, n: 14, f: [80, 5, 12] }) + r(52, 12, 3, 16)),
  B('kab250', 'КАБ-250ЛГ', 'лазерная, кладёт в окно', 91, 30, { way: 'steep', v: 225, model: 'kab', scale: 0.8, fuse: 'in', blast: rated(91) }, fly({ h: 9, a: 14, b: 100, n: 20, w: [56, 11, 12], f: [90, 9, 12] })),
  B('upab1500', 'УПАБ-1500', 'планирующая, тонна взрывчатки', 1010, 85, { way: 'glide', v: 215, eta: 5, model: 'x59', scale: 1.25, blast: rated(1010) }, fly({ h: 15, a: 2, b: 108, n: 24, w: [52, 11, 18], f: [96, 8, 14] })),
  B('kabod', 'КАБ-1500-ОД', 'лазерная с объёмным взрывом', 900, 85, { v: 205, model: 'kab', scale: 1.4, size: 1.3, blast: 'odab', fuse: 'air' }, fly({ h: 18, a: 8, b: 102, n: 14, w: [60, 8, 18], f: [92, 7, 14] }) + r(1, 18, 9, 4)),
  B('betabshp', 'БетАБ-500ШП', 'с ускорителем, пробивает до подвала', 109, 50, { v: 420, eta: 4.2, motor: true, model: 'betab', scale: 1, blast: 'deep', size: 1.1, fuse: 'deep' }, p('M2 20l18-5h66l10 2v6l-10 2H20z') + p('M88 16l10-10h9v28h-9L88 24z') + line('M110 15h8M110 20h10M110 25h8')),
  B('cbu87', 'CBU-87', 'американская кассета, двести бомблет', 0, 65, { v: 205, model: 'jdam', scale: 1, cluster: { n: 62, r: 20, high: 80, v: 110 } }, fly({ h: 11, a: 4, b: 58, n: 12, f: [50, 5, 10] }) + Array.from({ length: 12 }, (_, i) => r(64 + (i * 23) % 48, 5 + (i * 11) % 30, 5, 3)).join('')),
  B('gbu12', 'GBU-12 Paveway II', 'лазерная, 227 кг', 87, 30, { v: 220, model: 'paveway', scale: 0.85, blast: rated(87) }, fly({ h: 9, a: 16, b: 98, n: 22, w: [26, 5, 8], f: [84, 13, 14] })),
  B('gbu28', 'GBU-28', 'бункербастер из орудийного ствола', 306, 60, { v: 330, eta: 4.8, model: 'paveway', scale: 1.6, fuse: 'deep', blast: rated(306) }, fly({ h: 9, a: 0, b: 110, n: 20, w: [16, 6, 8], f: [96, 12, 14] })),
  B('gbu53', 'GBU-53 StormBreaker', 'малая планирующая, 48 кг', 48, 25, { way: 'glide', v: 215, model: 'sdb', scale: 1.15, fuse: 'in', blast: rated(48) }, fly({ h: 7, a: 18, b: 100, n: 14, w: [46, 16, 10], f: [90, 7, 10] })),
  B('hammer', 'AASM Hammer', 'французская, с ракетным ускорителем', 89, 30, { way: 'flat', v: 290, eta: 4.2, motor: true, model: 'hammer', scale: 1, blast: rated(89) }, fly({ h: 9, a: 10, b: 104, n: 16, w: [22, 6, 9], f: [88, 13, 16] })),
  B('blu82', 'BLU-82 Daisy Cutter', '5,7 тонны, рвётся над самой землёй', 5715, 170, { v: 150, eta: 6, model: 'daisy', scale: 1, fuse: 'now', blast: rated(5715) }, p('M2 19h22v2H2z') + p('M24 20c0-9 5-16 14-16h48c12 0 18 7 18 16s-6 16-18 16H38c-9 0-14-7-14-16z')),
  B('tallboy', 'Tallboy', '5,4 тонны, разгоняется быстрее звука', 2900, 120, { v: 335, eta: 5, model: 'tallboy', scale: 1, fuse: 'deep', blast: rated(2900) }, p('M0 20c16-9 34-11 52-11 20 0 42 5 60 9v4c-18 4-40 9-60 9-18 0-36-2-52-11z') + p('M94 14l9-8h7v28h-7l-9-8z')),
  B('grandslam', 'Grand Slam', '10 тонн, самая тяжёлая бомба Второй мировой', 5200, 160, { v: 320, eta: 5.4, model: 'tallboy', scale: 1.24, fuse: 'deep', blast: rated(5200) }, p('M0 20C16 7 34 4 52 4c22 0 44 9 62 13v6c-18 4-40 13-62 13-18 0-36-3-52-16z') + p('M94 11L104 1h8v38h-8L94 29z')),
  B('mk77', 'Напалм MK 77', 'три бака, огненная полоса', 0, 60, { v: 190, model: 'daisy', scale: 0.34, line: { n: 3, gap: 12, lag: 0.3 }, cluster: { n: 20, r: 8, high: 26, v: 80, kind: 'star' } }, [[4, 4], [40, 15], [76, 26]].map(([x, y]) => p(`M${x} ${y + 5}c4-5 8-5 12-5h16c6 0 10 2 12 5-2 3-6 5-12 5H${x + 12}c-4 0-8 0-12-5z`)).join('') + p('M14 26c7 6 6 12 0 12s-6-6 0-12zM58 30c5 4 4 8 0 8s-4-4 0-8z')),
  B('avbpm', '«Папа всех бомб»', 'объёмный взрыв силой в 44 тонны', 44000, 260, { v: 160, eta: 6.4, model: 'father', scale: 1, size: 2.2, blast: rated(44000), fuse: 'air', mist: true }, fly({ h: 26, a: 6, b: 100, n: 16, f: [90, 5, 18] }) + r(0, 18, 8, 4)),

  // ---------------------------------------------------------------- ракеты и дроны
  R('x25', 'Х-25МЛ', 'лазерная, 86 кг, с Су-25', 86, 30, { way: 'flat', v: 340, eta: 3.6, motor: true, model: 'x25', fuse: 'now' }, fly({ h: 8, a: 6, b: 106, n: 14, w: [60, 12, 20], f: [14, 7, 9] })),
  R('x31', 'Х-31', 'втрое быстрее звука, по радарам', 87, 30, { way: 'flat', v: 1000, eta: 3.6, motor: true, model: 'x31', fuse: 'in' }, fly({ h: 9, a: 2, b: 108, n: 24, w: [66, 10, 20], f: [96, 9, 12] }) + r(54, 9, 40, 4) + r(54, 27, 40, 4)),
  R('x35', 'Х-35 «Уран»', 'стелется над землёй, 145 кг', 145, 40, { ...low, low: 50, v: 270, model: 'x35', fuse: 'in' }, fly({ h: 10, a: 8, b: 106, n: 12, w: [48, 11, 14], f: [94, 9, 12], under: 64 })),
  R('x38', 'Х-38М', 'новая, 250 кг, с Су-57', 250, 45, { way: 'flat', v: 700, eta: 3.6, motor: true, model: 'x25', scale: 1.3, fuse: 'in' }, fly({ h: 11, a: 4, b: 110, n: 20, w: [50, 9, 26], f: [96, 9, 14] })),
  R('x555', 'Х-555', 'стратегическая с Ту-160, 400 кг', 400, 58, { ...low, model: 'tomahawk', scale: 1.05 }, fly({ h: 9, a: 4, b: 112, n: 12, w: [52, 18, 9], f: [100, 8, 10] }) + r(86, 24, 12, 8)),
  R('x32', 'Х-32', 'падает из стратосферы, 500 кг', 500, 68, { ...hyper, v: 1500, model: 'x22', blast: rated(500, true) }, fly({ h: 13, a: 0, b: 112, n: 34, w: [48, 14, 36], f: [98, 10, 16] }) + line('M2 6l14 8')),
  R('maverick', 'AGM-65 Maverick', 'телевизионная, влетает в окно', 80, 30, { way: 'flat', v: 320, eta: 3.6, motor: true, model: 'maverick', fuse: 'in' }, p('M8 20c0-5 4-8 9-8h86v16H17c-5 0-9-3-9-8z') + p('M50 12L78 2h16v10zM50 28l28 10h16V28z')),
  R('harm', 'AGM-88 HARM', 'по радарам, тысяча осколков', 66, 30, { way: 'flat', v: 680, eta: 3.4, motor: true, model: 'harm', fuse: 'now' }, fly({ h: 7, a: 2, b: 110, n: 22, w: [44, 14, 12], f: [98, 8, 10] })),
  R('slam', 'AGM-84 SLAM-ER', 'крылатая, 360 кг титана и взрывчатки', 230, 45, { ...low, v: 250, model: 'x35', scale: 1.2, fuse: 'in' }, fly({ h: 11, a: 6, b: 108, n: 12, w: [46, 15, 14], f: [94, 9, 12], under: 62 })),
  R('taurus', 'Taurus KEPD 350', 'два заряда подряд, рвётся в подвале', 480, 62, { ...low, v: 275, model: 'taurus', fuse: 'deep' }, p('M2 20l8-8h94l10 4v8l-10 4H10z') + p('M42 12L70 0h12L62 12z') + p('M92 12l6-10h9v10zM92 28l6 9h9v-9z')),
  R('sapsan', '«Сапсан»', 'баллистическая, 480 кг', 480, 65, { ...hyper, v: 1700, model: 'atacms', scale: 1.7, blast: rated(480, true) }, fly({ h: 14, a: 2, b: 108, n: 40, f: [96, 10, 16] })),
  R('s300', 'С-300 по земле', 'зенитная, падает куда придётся', 133, 40, { ...hyper, v: 1200, model: 'atacms', scale: 1.5, blast: rated(133, true) }, fly({ h: 9, a: 0, b: 112, n: 30, f: [100, 9, 12] }) + line('M4 34h18M4 6h18')),
  R('geran3', '«Герань-3»', 'реактивная, втрое быстрее', 50, 45, { way: 'cruise', v: 160, eta: 7, low: 70, size: 0.48, buzz: 2.9, model: 'geran', blast: 'drone', fuse: 'in' }, p('M4 20L20 16 92 2h8v10h-6v16h6v10h-8L20 24z') + r(78, 15, 26, 10) + line('M108 16h10M108 20h12M108 24h10')),
  R('lyutyi', '«Лютий»', 'дальний дрон, 75 кг', 75, 45, { way: 'cruise', v: 52, eta: 9, low: 62, buzz: 1.35, model: 'lyutyi', blast: rated(75), fuse: 'in' }, r(20, 17, 46, 6) + p('M36 17L42 0h9l-3 17zM36 23l6 17h9l-3-17z') + r(64, 11, 40, 2.4) + r(64, 27, 40, 2.4) + r(98, 9, 7, 22)),
  R('s25', 'С-25-ОФМ', 'неуправляемая 340 мм, как бревно', 150, 42, { way: 'flat', v: 520, eta: 3.6, motor: true, model: 's25', fuse: 'in' }, p('M2 20c6-9 16-13 26-13h22l8 6h52v14H58l-8 6H28c-10 0-20-4-26-13z')),
  R('s24', 'С-24Б', 'залп четырёх ракет по 240 мм', 25, 40, { way: 'flat', v: 430, eta: 3.8, motor: true, model: 's25', scale: 0.72, blast: rated(25), fuse: 'set', line: { n: 4, gap: 4, lag: 0.3, keep: 1, side: 1 } }, [[6, 8], [0, 24]].map(([x, y]) => `<g transform="translate(${x} ${y - 6})">${p('M0 6c5-5 10-6 16-6h60v12H16C10 12 5 11 0 6z')}${p('M74 0l12-4h8v20h-8l-12-4z')}</g>`).join('')),

  // ---------------------------------------------------------------- удары целыми самолётами
  C('su34', 'Су-34, четыре ФАБ-500', 'с УМПК, веером вдоль дома', 75, 4, 15, 0.7, { kg: 200, way: 'glide', v: 200, eta: 4.8, model: 'fab', blast: 'b500', line: { keep: 1, side: 1 } }, su(0, 1) + su(9, 2)),
  C('b2', 'B-2, шестнадцать JDAM', 'по 227 кг, каждая в свою точку', 120, 16, 9, 0.22, { kg: 89, way: 'steep', v: 225, eta: 5.6, model: 'jdam', scale: 0.8, blast: rated(89), line: { wide: 26 } }, p('M4 20L96 0h6L84 14l12 6-12 6 18 14h-6z')),
  C('tu95', 'Ту-95, залп Х-101', 'пять крылатых ракет подряд', 130, 5, 14, 1.1, { kg: 450, ...low, eta: 7.5, model: 'x101', blast: rated(450), line: { keep: 1, side: 1 } }, p('M0 20c6-3 12-4 20-4h28L84 0h8L66 16h34l8-9h6l-4 13 4 13h-6l-8-9H66l26 16h-8L48 24H20c-8 0-14-1-20-4z')),
  C('swarm', 'Рой «Гераней»', 'восемь дронов один за другим', 80, 8, 7, 0.9, { kg: 50, way: 'cruise', v: 58, eta: 9, low: 62, size: 0.48, buzz: 1.68, model: 'geran', blast: 'drone', fuse: 'in', line: { keep: 1, side: 1, tall: 5 } }, [[2, 2], [34, 14], [66, 4], [72, 24]].map(([x, y]) => p(`M${x} ${y + 7}L${x + 36} ${y}v14z`)).join('')),
  { id: 'ac130', group: 'fly', name: 'AC-130 «Ганшип»', kind: 'кружит и бьёт из гаубицы 105 мм', hand: 'laser', far: 50, drop: { way: 'arty', eta: 4.6, arty: { kg: 2.3, cal: 0.33, v: 470, el: 0.7, max: 16, min: 0.3, n: 14, gap: 0.42, r: 5 } }, icon: p('M0 20c4-5 10-6 18-6h26L56 0h8l-4 14h40l10-10h8l-5 16 5 12h-8l-10-7H60l4 15h-8L44 26H18c-8 0-14-1-18-6z') + line('M34 27l-10 11M44 27l-8 11') },

  // ---------------------------------------------------------------- артиллерия
  A('katyusha', '«Катюша» БМ-13', 'залп шестнадцати ракет 132 мм', 60, 5, { kg: 4.9, cal: 0.34, v: 300, el: 0.66, max: 16, min: 0.08, jet: true, wide: 1.5 }, r(4, 26, 106, 6) + p('M4 26V12h18l6 14z') + [0, 6, 12].map((y) => line(`M34 ${18 - y * 0.4}l74-${8 - y * 0.2}`, 3)).join('') + '<circle cx="18" cy="34" r="6"/><circle cx="80" cy="34" r="6"/><circle cx="98" cy="34" r="6"/>'),
  A('pzh2000', 'PzH 2000', '155 мм, пять снарядов ложатся разом', 55, 5, { kg: 10.8, cal: 0.56, v: 320, el: 0.95, max: 40, min: 0.1, wide: 0.5 }, r(0, 7, 58, 4) + p('M50 2h48l6 10v8H52z') + p('M34 20h78l6 7-6 10H42l-10-10z')),
  A('iowa', 'Линкор «Айова», 406 мм', 'снаряд весом 862 килограмма', 100, 6, { kg: 69.7, cal: 0.98, v: 420, el: 0.75, max: 9, min: 0.5, wide: 1.1 }, p('M0 26h120l-10 12H14z') + p('M30 14h28l6 12H26z') + r(2, 15, 30, 3) + r(2, 20, 30, 3) + p('M66 26V6h12v6h10v14z') + r(70, 0, 3, 8) + r(94, 18, 20, 8)),
];
