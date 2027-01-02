// Всё вооружение: одна запись — одна карточка в инвентаре. Порядок здесь — порядок в инвентаре.
//   hand  что в руках: laser — целеуказатель, charge — заряд на липучке, toss — граната, gun — оружие с магазином, fpv — пульт дрона,
//         пусто — РПГ-7. hold — имя модели в руках (см. player/arms.js), если она своя
//   gun   rpm темп, auto очередь, mag магазин, reload перезарядка с, spread разброс от бедра рад, dmg сила пули, pierce сколько стен пробивает,
//         shot — вместо пули снаряд: модель из munitions.js, v0 и vmax скорость, guide наведение, k сила взрыва
//   drop  как прилетает (см. strike.js): way, v скорость м/с, eta от отметки до удара, size мощность, model, blast строка BLAST,
//         fuse: set — взрыватель из настроек, now — сразу, in — внутри дома, deep — в подвале
//   far   сколько метров советуем отойти

import { MORE } from './armory.js';
import { DEPOT, ROUNDS7 } from './depot.js';

export const GROUPS = [['gun', 'Стрелковое'], ['pg', 'Выстрелы к РПГ-7'], ['rpg', 'Гранатомёты и ПТРК'], ['hand', 'Гранаты и заряды'], ['art', 'Артиллерия и РСЗО'], ['bomb', 'Бомбы'], ['fly', 'Ракеты, дроны и авиация'], ['tool', 'Инструменты']];
// Чем можно стрелять из пушек и установок
export const SHELLS = ['фугас', 'кассета', 'зажигат.', 'дым'];

// Силуэты 120 на 40, нос слева.
const at = (s, d, y = 20) => `<g transform="translate(60 ${y}) scale(${s}) translate(-60 -20)">${d}</g>`;
const p = (d) => `<path d="${d}"/>`, line = (d) => `<path d="${d}" fill="none" stroke="currentColor" stroke-width="2.200" stroke-linecap="round"/>`;
const TAIL = 'M94 15l8-7h6v24h-6l-8-7z';
const BODY = 'M8 20c5-5 13-7 24-7h48l16 4v6l-16 4H32c-11 0-19-2-24-7z';
const FAB = p(BODY) + p(TAIL) + p('M44 13L62 1h9L62 13zM44 27L62 39h9L62 27z'); // вид сверху: раскрытые крылья УМПК
const KAB = p('M6 20l5-4h6v8h-6zM19 15h8c4-2 8-2 12-2h44l12 3v8l-12 3H39c-4 0-8 0-12-2h-8z') + p('M30 13l5-6h5l-1 6zM30 27l5 6h5l-1-6zM82 13l10-10h12l-5 14v6l5 14H92L82 27z');
const ISK = p('M4 20c12-4 28-7 46-8h50l10 3v10l-10 3H50C32 27 16 24 4 20z') + p('M94 12l10-7h8l-2 10zM94 28l10 7h8l-2-10z');
const dots = (x0, x1, n) => Array.from({ length: n }, (_, i) => { const q = (i * 0.618) % 1, x = x0 + (x1 - x0) * ((i + 0.5) / n), y = 6 + q * 28; return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.400"/>`; }).join('');

const BASE = [
  { id: 'ak74', group: 'gun', name: 'АК-74М', kind: 'автомат, очередь 30 патронов', hand: 'gun', hold: 'ak74', gun: { rpm: 650, auto: true, mag: 30, reload: 2.3, spread: 0.010, dmg: 1, kick: 0.010, snd: 'rifle', zoom: 40 }, icon: at(1, p('M2 18h18v-2h6v2h6l3-4h34l6 2h4l2 3 33-4v13l-30-5-4 1-3 8h-8l3-9h-8l-5 14-9-3 4-12H32l-3-2H20v-1H2z')) },
  { id: 'pkm', group: 'gun', name: 'ПКМ', kind: 'пулемёт, лента на 100, грызёт кирпич', hand: 'gun', hold: 'pkm', gun: { rpm: 720, auto: true, mag: 100, reload: 4.6, spread: 0.014, dmg: 1.9, kick: 0.009, snd: 'mg', rate: 0.86, zoom: 42 }, icon: at(1, p('M1 17h24v-2h22l3-3h28l5 4h8l26-3v13h-6l-8-6-14 1-3 9h-7l3-9H68v10H48V21H25v-1H1z') + line('M14 20l-5 14M17 20l6 14')) },
  { id: 'svd', group: 'gun', name: 'СВД', kind: 'снайперская, оптика ПСО-1', hand: 'gun', hold: 'svd', gun: { rpm: 210, mag: 10, reload: 2.5, spread: 0.008, dmg: 3, pierce: 2, kick: 0.030, snd: 'sniper', zoom: 9, sight: 'pso' }, icon: at(1, p('M1 18h32v-2h34l5-1h9l3 3 32-3v14l-9 1-4-8-13 1-6 5-4-1 2-5h-9l-2 9h-9l2-9H33v-2H1z') + p('M54 8h26v5H54zM62 13h4v3h-4z')) },
  { id: 'osv', group: 'gun', name: 'ОСВ-96', kind: '12,7 мм, бьёт сквозь бетон', hand: 'gun', hold: 'osv', gun: { rpm: 75, mag: 5, reload: 3.4, spread: 0.012, dmg: 16, pierce: 4, kick: 0.060, snd: 'sniper', rate: 0.72, loud: 1.5, zoom: 6.5, sight: 'pso' }, icon: at(1, p('M0 15h10v2h32v-3h40l4 3h32v12h-8l-4-6H84l-3 9h-8l3-9H62v9H52v-9H42v-3H10v2H0z') + p('M50 5h28v6H50zM60 11h5v3h-5z') + line('M34 21l-8 13M38 21l5 13')) },
  { id: 'saiga', group: 'gun', name: 'Сайга-12', kind: 'картечь, выносит двери и мебель', hand: 'gun', hold: 'saiga', gun: { rpm: 260, mag: 8, reload: 2.4, spread: 0.012, pellets: 9, fan: 0.034, dmg: 0.9, kick: 0.038, snd: 'shotgun', zoom: 45 }, icon: at(1, p('M4 17h26l3-3h36l6 2h4l2 3 33-4v13l-30-5-4 1-3 8h-8l3-9h-7v13H52V23H33l-3-2H4z')) },

  { id: 'frag', group: 'pg', name: 'ОГ-7В', kind: 'ломает стены', v0: 120, vmax: 265, icon: at(1, p('M2 20l6-4h8l4-2.500h36L62 16h37l14-6h5l-5 10 5 10h-5L99 24H62l-6 2.500H20L16 24H8z')) },
  { id: 'heat', group: 'pg', name: 'ПГ-7ВЛ', kind: 'прошивает насквозь, жжёт машины', v0: 112, vmax: 295, icon: at(1, p('M2 20l9-3h6l20-7h15l12 6h35l14-6h5l-5 10 5 10h-5L99 24H64l-12 6H37L17 23h-6z')) },
  { id: 'tbg', group: 'pg', name: 'ТБГ-7В', kind: 'объёмный взрыв внутри комнаты', v0: 90, vmax: 205, icon: at(1, p('M2 20l8-3h5l9-6.500h42L74 16h25l14-6h5l-5 10 5 10h-5L99 24H74l-8 5.500H24L15 23h-5z')) },
  { id: 'tandem', group: 'pg', name: 'ПГ-7ВР', kind: 'тандем: пробил и рванул внутри', v0: 100, vmax: 200, icon: at(1, p('M2 20l7-2h7l2-3h10l16-8h16l12 7h27l14-6h5l-5 10 5 10h-5L99 26H72l-12 7H44l-16-8H18l-2-3H9z')) },
  { id: 'rg6', group: 'rpg', name: 'РГ-6', kind: 'револьвер на шесть гранат 40 мм', hand: 'gun', hold: 'rg6', gun: { rpm: 170, mag: 6, reload: 3.8, spread: 0.006, kick: 0.035, snd: 'thump', zoom: 40, shot: 'vog', v0: 76, k: 1 }, icon: at(1, p('M4 14h28v-4h30v4h8v3l36-3v4l6-3v14h-6l-36-7-3 10h-8l3-10H32v-4H4z') + p('M14 20h6l2 11h-7z')) },
  { id: 'shmel', group: 'rpg', name: 'РПО-А «Шмель»', kind: 'реактивный огнемёт, выжигает этаж', hand: 'gun', hold: 'shmel', gun: { rpm: 60, mag: 1, reload: 2.8, spread: 0.005, kick: 0.05, snd: 'launch', zoom: 32, shot: 'shmel', v0: 125, k: 1.35 }, icon: at(1, p('M4 13h3v14H4zM9 14h102v12H9zM113 13h3v14h-3z') + p('M38 26h6l2 10h-7zM54 26h6l2 10h-7z')) },
  { id: 'metis', group: 'rpg', name: '«Метис-М»', kind: 'летит туда, куда смотришь', hand: 'gun', hold: 'metis', gun: { rpm: 60, mag: 1, reload: 3.2, spread: 0, kick: 0.04, snd: 'launch', zoom: 14, sight: 'pgo', shot: 'metis', v0: 70, vmax: 170, guide: 'look', k: 1.5 }, icon: at(1, p('M4 10h5v14H4zM10 11h94v12H10zM105 10h5v14h-5z') + p('M52 23h22v8H52z') + line('M56 31L44 39M70 31l12 8M63 31v8')) },
  { id: 'jav', group: 'rpg', name: '«Джавелин»', kind: 'захват цели, удар сверху', hand: 'gun', hold: 'jav', gun: { rpm: 60, mag: 1, reload: 3.4, spread: 0, kick: 0.04, snd: 'launch', zoom: 14, sight: 'pgo', shot: 'jav', v0: 45, vmax: 190, guide: 'top', k: 1.45 }, icon: at(1, p('M6 12h6v14H6zM13 13h88v12H13zM102 10h10v18h-10z') + p('M34 4h26v9H34zM38 25h24v11H38z')) },

  // Артиллерия: cal — сила одного снаряда, v скорость на подлёте, el угол падения, max предел залпа, min самая малая пауза; всё остальное игрок задаёт сам
  { id: 'm120', group: 'art', name: 'Миномёт 120 мм', kind: '«Сани», падает почти отвесно', hand: 'laser', far: 40, drop: { way: 'arty', eta: 4.5, arty: { kg: 2.7, cal: 0.30, v: 190, el: 1.32, max: 40, min: 0.1 } }, icon: at(1, p('M26 36L74 4l5 7-48 32z') + line('M60 20l22 18M60 20l4 18M20 38h72')) },
  { id: 'd30', group: 'art', name: 'Д-30 122 мм', kind: 'гаубица, частый огонь', hand: 'laser', far: 45, drop: { way: 'arty', eta: 5, arty: { kg: 3.5, cal: 0.38, v: 290, el: 0.9, max: 40, min: 0.1 } }, icon: at(1, p('M2 6l4-3 56 19 8-3 10 9-6 8H52l-4-10z') + line('M74 34l38 2M60 34l-22 4') + '<circle cx="66" cy="31" r="7"/>') },
  { id: 'msta', group: 'art', name: '«Мста-С» 152 мм', kind: 'самоходка, складывает углы', hand: 'laser', far: 55, drop: { way: 'arty', eta: 5, arty: { kg: 7.8, cal: 0.52, v: 300, el: 0.9, max: 40, min: 0.14 } }, icon: at(1, p('M0 7h10l44 5 6-4h32l8 8v6h14l4 5-6 9H38l-6-8 8-6h12v-6L10 11H0z')) },
  { id: 'pion', group: 'art', name: '«Пион» 203 мм', kind: 'самый тяжёлый снаряд', hand: 'laser', far: 70, drop: { way: 'arty', eta: 5.5, arty: { kg: 17.8, cal: 0.74, v: 310, el: 0.95, max: 24, min: 0.3 } }, icon: at(1, p('M0 2l4-2 70 18h12l6 6h22l3 5-5 8H42l-6-7 6-5h20l-4-5z')) },
  { id: 'grad', group: 'art', name: '«Град» 122 мм', kind: 'залп реактивных снарядов', hand: 'laser', far: 60, drop: { way: 'arty', eta: 5, arty: { kg: 6.4, cal: 0.36, v: 330, el: 0.72, max: 40, min: 0.05, jet: true, wide: 1.3 } }, icon: at(1, p('M4 20h16l4-10h12v16H4zM38 24h78v6H38z') + p('M44 2l62 10-2 11L42 13z') + '<circle cx="18" cy="31" r="6"/><circle cx="62" cy="33" r="6"/><circle cx="78" cy="33" r="6"/><circle cx="98" cy="33" r="6"/>') },
  { id: 'uragan', group: 'art', name: '«Ураган» 220 мм', kind: 'тяжёлые ракеты, выбивают секции', hand: 'laser', far: 75, drop: { way: 'arty', eta: 5.5, arty: { kg: 51.7, cal: 0.6, v: 340, el: 0.78, max: 16, min: 0.2, jet: true, wide: 1.25 } }, icon: at(1, p('M2 18h20l4 4h90v8H2z') + p('M36 0l62 8-2 13-62-8z') + '<circle cx="18" cy="32" r="7"/><circle cx="40" cy="32" r="7"/><circle cx="80" cy="32" r="7"/><circle cx="102" cy="32" r="7"/>') },
  { id: 'smerch', group: 'art', name: '«Смерч» 300 мм', kind: 'двенадцать труб, сносит двор', hand: 'laser', far: 90, drop: { way: 'arty', eta: 6, arty: { kg: 95, cal: 0.84, v: 350, el: 0.85, max: 12, min: 0.4, jet: true, wide: 1.2 } }, icon: at(1, p('M2 20h18l4 4h92v8H2z') + p('M22 0l88 10-2 5L21 5zM20 8l88 10-1 4L19 13z') + '<circle cx="16" cy="33" r="6"/><circle cx="32" cy="33" r="6"/><circle cx="82" cy="33" r="6"/><circle cx="98" cy="33" r="6"/>') },
  { id: 'tos', group: 'art', name: 'ТОС-1А', kind: '«Солнцепёк», всегда термобар', hand: 'laser', far: 80, drop: { way: 'arty', eta: 5, arty: { kg: 45, cal: 0.62, v: 300, el: 0.62, max: 24, min: 0.25, jet: true, wide: 1, only: 'tos' } }, icon: at(1, p('M30 2h56l6 6v11H30z') + p('M10 21h98l8 6-8 9H18l-10-9z')) },

  { id: 'fab250', group: 'bomb', name: 'ФАБ-250', kind: 'с УМПК, проламывает пару этажей', hand: 'laser', far: 30, drop: { kg: 100, way: 'glide', v: 200, eta: 4.4, size: 0.8, model: 'fab', scale: 0.8, blast: 'b250', fuse: 'set' }, icon: at(0.72, FAB) },
  { id: 'fab500', group: 'bomb', name: 'ФАБ-500', kind: 'с УМПК, складывает подъезд', hand: 'laser', far: 40, drop: { kg: 200, way: 'glide', v: 200, eta: 4.6, size: 1.02, model: 'fab', scale: 1, blast: 'b500', fuse: 'set' }, icon: at(0.86, FAB) },
  { id: 'fab1500', group: 'bomb', name: 'ФАБ-1500', kind: 'с УМПК, сносит полдома', hand: 'laser', far: 60, drop: { kg: 676, way: 'glide', v: 195, eta: 4.8, size: 1.4, model: 'fab', scale: 1.4, blast: 'b1500', fuse: 'set' }, icon: at(1, FAB) },
  { id: 'fab3000', group: 'bomb', name: 'ФАБ-3000', kind: 'с УМПК, сносит четыре подъезда', hand: 'laser', far: 90, drop: { kg: 1400, way: 'glide', v: 190, eta: 5.2, size: 1, model: 'fab', scale: 1.75, blast: 'b3000', fuse: 'set' }, icon: at(1, p('M4 20c5-8 14-11 26-11h50l16 5v12l-16 5H30C18 31 9 28 4 20z') + p('M94 13l8-9h8v32h-8l-8-9z') + p('M44 9L60 0h10L62 9zM44 31L60 40h10L62 31z')) },
  { id: 'kab500', group: 'bomb', name: 'КАБ-500', kind: 'лазерная, точно в точку', hand: 'laser', far: 40, drop: { kg: 195, way: 'steep', v: 215, eta: 4.6, size: 1, model: 'kab', scale: 1, blast: 'b500', fuse: 'set' }, icon: at(0.86, KAB) },
  { id: 'kab1500', group: 'bomb', name: 'КАБ-1500', kind: 'лазерная, тяжёлая', hand: 'laser', far: 60, drop: { kg: 440, way: 'steep', v: 215, eta: 4.8, size: 1.4, model: 'kab', scale: 1.4, blast: 'b1000', fuse: 'set' }, icon: at(1, KAB) },
  { id: 'betab', group: 'bomb', name: 'БетАБ-500', kind: 'пробивает дом до подвала', hand: 'laser', far: 45, drop: { kg: 76, way: 'steep', v: 290, eta: 4.4, size: 1, model: 'betab', scale: 1, blast: 'deep', fuse: 'deep' }, icon: at(0.94, p('M3 20l16-5h66l10 2v6l-10 2H19z') + p('M30 13h4v14h-4z') + p('M90 16l9-10h9v28h-9l-9-10z')) },
  { id: 'odab', group: 'bomb', name: 'ОДАБ-500', kind: 'объёмный взрыв, выдувает этажи', hand: 'laser', far: 60, drop: { kg: 480, way: 'steep', v: 190, eta: 4.6, size: 1, model: 'odab', scale: 1, blast: 'odab', fuse: 'air' }, icon: at(0.94, p('M2 19h12v2H2z') + p('M14 13c4-3 8-4 12-4h54l14 4v14l-14 4H26c-4 0-8-1-12-4z') + p('M92 12l8-7h8v30h-8l-8-7z')) },
  { id: 'rbk', group: 'bomb', name: 'РБК-500', kind: 'кассета, накрывает двор', hand: 'laser', far: 50, drop: { way: 'steep', v: 210, eta: 4.6, model: 'rbk', scale: 1, cluster: { n: 34, r: 15, high: 62, v: 120 } }, icon: p('M6 14c4-3 9-4 14-4h26l8 2v8l-8 2H20c-5 0-10-1-14-4z') + dots(60, 114, 9) },

  { id: 'iskf', group: 'fly', name: '«Искандер»', kind: 'фугас, падает почти отвесно', hand: 'laser', far: 60, drop: { kg: 480, way: 'ballistic', v: 1250, eta: 4.2, size: 1.3, model: 'iskander', scale: 1, blast: 'isk', fuse: 'set' }, icon: ISK },
  { id: 'iskk', group: 'fly', name: '«Искандер»', kind: 'кассета, накрывает квартал', hand: 'laser', far: 80, drop: { way: 'ballistic', v: 1250, eta: 4.2, model: 'iskander', scale: 1, cluster: { n: 54, r: 27, high: 120, v: 170 } }, icon: at(0.62, ISK).replace('translate(60 20)', 'translate(40 20)') + dots(80, 116, 7) },
  { id: 'x29', group: 'fly', name: 'Х-29', kind: 'влетает в стену и рвётся внутри', hand: 'laser', far: 40, drop: { kg: 116, way: 'flat', v: 300, eta: 3.6, size: 0.9, model: 'x29', scale: 1, blast: 'kab', fuse: 'in', motor: true }, icon: p('M3 20c4-4 9-5 15-5h84v10H18c-6 0-11-1-15-5z') + p('M22 15l6-7h5l-2 7zM22 25l6 7h5l-2-7zM66 15L90 2h16v13zM66 25l24 13h16V25z') },
  { id: 's8', group: 'fly', name: 'С-8', kind: 'залп двадцати ракет с Су-25', hand: 'laser', far: 30, drop: { way: 'plane', eta: 4.2, salvo: { kind: 's8', n: 20, gap: 0.075, v: 520, r: 4.2 } }, icon: [[10, 7], [2, 20], [14, 33]].map(([x, y]) => `<g transform="translate(${x} ${y - 5})">${p('M0 5l9-3h66v6H9z')}${p('M72 2l8-4h5v14h-5l-8-4z')}</g>${line(`M${x + 90} ${y}h10`)}`).join('') },
  { id: 'gsh', group: 'fly', name: 'ГШ-30', kind: 'очередь из пушки вдоль фасада', hand: 'laser', far: 20, drop: { way: 'plane', eta: 4.2, salvo: { kind: 'gsh', n: 46, gap: 0.024, v: 820, r: 0.9, line: 15 } }, icon: p('M14 15h54v4H14zM14 21h54v4H14zM64 10h32l10 5v10l-10 5H64z') + line('M2 17h6M2 23h6') },
  { id: 'carpet', group: 'fly', name: 'Ковровый удар', kind: 'шесть ФАБ-250 в линию', hand: 'laser', far: 70, drop: { kg: 100, way: 'steep', v: 200, eta: 5, size: 0.62, model: 'fab', scale: 0.8, blast: 'b250', fuse: 'set', line: { n: 6, gap: 11, lag: 0.24 } }, icon: [[6, 8], [38, 20], [70, 32]].map(([x, y]) => `<g transform="translate(${x} ${y - 20}) scale(.42)">${FAB}</g>`).join('') },
  { id: 'kalibr', group: 'fly', name: '«Калибр»', kind: 'крылатая, идёт над крышами', hand: 'laser', far: 60, drop: { kg: 450, way: 'cruise', v: 235, eta: 7, size: 1.15, model: 'kalibr', scale: 1, blast: 'b1000', fuse: 'set', motor: true, low: 90 }, icon: at(1, p('M2 20c4-4 9-5 14-5h88l6 2v6l-6 2H16c-5 0-10-1-14-5z') + p('M46 15L62 2h6l-6 13zM46 25l16 13h6l-6-13zM98 15l6-9h6v28h-6l-6-9z')) },
  { id: 'geran', group: 'fly', name: '«Герань-2»', kind: '50 кг взрывчатки, слышно издалека', hand: 'laser', far: 45, drop: { kg: 50, way: 'cruise', v: 58, eta: 9, size: 0.48, model: 'geran', scale: 1, blast: 'drone', fuse: 'in', low: 62, buzz: 1.68 }, icon: at(1, p('M4 20L20 16 92 2h8v10h-6v16h6v10h-8L20 24z')) },
  { id: 'fpv', group: 'fly', name: 'FPV-дрон', kind: 'управляешь сам и врезаешься в цель', hand: 'fpv', hold: 'pult', icon: at(1, p('M44 15h32v10H44z') + p('M14 8h34v3H14zM72 8h34v3H72zM14 29h34v3H14zM72 29h34v3H72z') + line('M31 10l17 8M89 10l-17 8M31 30l17-7M89 30l-17-7')) },
  { id: 'oresh', group: 'fly', name: '«Орешник»', kind: 'раскалённые блоки из космоса', hand: 'laser', far: 90, drop: { way: 'rods', eta: 5.5, rods: { groups: 6, n: 4, r: 15, gap: 0.42 } }, icon: [[20, 0], [44, 6], [68, 2], [92, 8]].map(([x, y]) => p(`M${x} ${y}l3 24-3 8-3-8z`)).join('') },

  { id: 'f1', group: 'hand', name: 'Ф-1', kind: 'осколочная, 3,5 секунды', hand: 'toss', hold: 'f1', icon: at(1, p('M48 12c8-6 18-6 24 0 8 6 8 16 0 22-6 6-18 6-24 0-8-6-8-16 0-22z') + p('M54 1h12v8H54z') + line('M66 4c10 0 14 6 12 16')) },
  { id: 'molotov', group: 'hand', name: 'Бутылка с огнём', kind: 'поджигает всё, куда разольётся', hand: 'toss', hold: 'molotov', icon: at(1, p('M36 12h34c5 0 7 3 10 5h16v7H80c-3 2-5 5-10 5H36c-3 0-4-2-4-4v-9c0-2 1-4 4-4z') + line('M97 20c6-6 9 4 14-4')) },
  { id: 'charge', group: 'hand', name: 'Заряд', kind: 'прилипает, рвётся по кнопке', hand: 'charge', icon: p('M26 15h10v16H26zM40 15h40v16H40zM84 15h10v16H84zM54 9h12v4H54z') + line('M70 11l5-8') },
];
export const ARSENAL = [...BASE, ...ROUNDS7, ...MORE, ...DEPOT];
export const INDEX = Object.fromEntries(ARSENAL.map((a, i) => [a.id, i]));
export const SLOTS = 4, KIT = 'ak74,frag,msta,fab500';
/** Строка из настроек — в список из четырёх разных id; битое заменяем набором по умолчанию. */
export function slots(s) {
  const out = []; for (const id of [...String(s).split(','), ...KIT.split(','), ...ARSENAL.map((a) => a.id)]) if (out.length < SLOTS && id in INDEX && !out.includes(id)) out.push(id);
  return out;
}
