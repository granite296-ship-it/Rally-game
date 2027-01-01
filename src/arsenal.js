// Всё вооружение: одна запись — одна карточка в инвентаре. Порядок здесь — порядок в инвентаре.
//   hand  чем наводим: laser — целеуказатель, charge — бросаем рукой, пусто — гранатомёт
//   drop  как прилетает (см. strike.js): way, v скорость м/с, eta от отметки до удара, size мощность, model, blast строка BLAST,
//         fuse: set — взрыватель из настроек, now — сразу, in — внутри дома, deep — в подвале
//   far   сколько метров советуем отойти

export const GROUPS = [['rpg', 'Гранатомёт РПГ-7'], ['bomb', 'Бомбы'], ['fly', 'Ракеты и авиация'], ['hand', 'Заряды']];

// Силуэты 120 на 40, нос слева.
const at = (s, d, y = 20) => `<g transform="translate(60 ${y}) scale(${s}) translate(-60 -20)">${d}</g>`;
const p = (d) => `<path d="${d}"/>`, line = (d) => `<path d="${d}" fill="none" stroke="currentColor" stroke-width="2.200" stroke-linecap="round"/>`;
const TAIL = 'M94 15l8-7h6v24h-6l-8-7z';
const BODY = 'M8 20c5-5 13-7 24-7h48l16 4v6l-16 4H32c-11 0-19-2-24-7z';
const FAB = p(BODY) + p(TAIL) + p('M44 13L62 1h9L62 13zM44 27L62 39h9L62 27z'); // вид сверху: раскрытые крылья УМПК
const KAB = p('M6 20l5-4h6v8h-6zM19 15h8c4-2 8-2 12-2h44l12 3v8l-12 3H39c-4 0-8 0-12-2h-8z') + p('M30 13l5-6h5l-1 6zM30 27l5 6h5l-1-6zM82 13l10-10h12l-5 14v6l5 14H92L82 27z');
const ISK = p('M4 20c12-4 28-7 46-8h50l10 3v10l-10 3H50C32 27 16 24 4 20z') + p('M94 12l10-7h8l-2 10zM94 28l10 7h8l-2-10z');
const dots = (x0, x1, n) => Array.from({ length: n }, (_, i) => { const q = (i * 0.618) % 1, x = x0 + (x1 - x0) * ((i + 0.5) / n), y = 6 + q * 28; return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.400"/>`; }).join('');

export const ARSENAL = [
  { id: 'frag', group: 'rpg', name: 'ОГ-7В', kind: 'ломает стены', v0: 120, vmax: 265, icon: at(1, p('M2 20l6-4h8l4-2.500h36L62 16h37l14-6h5l-5 10 5 10h-5L99 24H62l-6 2.500H20L16 24H8z')) },
  { id: 'heat', group: 'rpg', name: 'ПГ-7ВЛ', kind: 'прошивает насквозь, жжёт машины', v0: 112, vmax: 295, icon: at(1, p('M2 20l9-3h6l20-7h15l12 6h35l14-6h5l-5 10 5 10h-5L99 24H64l-12 6H37L17 23h-6z')) },
  { id: 'tbg', group: 'rpg', name: 'ТБГ-7В', kind: 'объёмный взрыв внутри комнаты', v0: 90, vmax: 205, icon: at(1, p('M2 20l8-3h5l9-6.500h42L74 16h25l14-6h5l-5 10 5 10h-5L99 24H74l-8 5.500H24L15 23h-5z')) },

  { id: 'fab250', group: 'bomb', name: 'ФАБ-250', kind: 'с УМПК, выбивает секцию', hand: 'laser', far: 30, drop: { way: 'glide', v: 200, eta: 4.4, size: 0.8, model: 'fab', scale: 0.8, blast: 'kab', fuse: 'set' }, icon: at(0.72, FAB) },
  { id: 'fab500', group: 'bomb', name: 'ФАБ-500', kind: 'с УМПК, складывает подъезд', hand: 'laser', far: 40, drop: { way: 'glide', v: 200, eta: 4.6, size: 1.02, model: 'fab', scale: 1, blast: 'kab', fuse: 'set' }, icon: at(0.86, FAB) },
  { id: 'fab1500', group: 'bomb', name: 'ФАБ-1500', kind: 'с УМПК, сносит полдома', hand: 'laser', far: 60, drop: { way: 'glide', v: 195, eta: 4.8, size: 1.4, model: 'fab', scale: 1.4, blast: 'kab', fuse: 'set' }, icon: at(1, FAB) },
  { id: 'fab3000', group: 'bomb', name: 'ФАБ-3000', kind: 'с УМПК, самая тяжёлая', hand: 'laser', far: 90, drop: { way: 'glide', v: 190, eta: 5.2, size: 1.7, model: 'fab', scale: 1.75, blast: 'kab', fuse: 'set' }, icon: at(1, p('M4 20c5-8 14-11 26-11h50l16 5v12l-16 5H30C18 31 9 28 4 20z') + p('M94 13l8-9h8v32h-8l-8-9z') + p('M44 9L60 0h10L62 9zM44 31L60 40h10L62 31z')) },
  { id: 'kab500', group: 'bomb', name: 'КАБ-500', kind: 'лазерная, точно в точку', hand: 'laser', far: 40, drop: { way: 'steep', v: 215, eta: 4.6, size: 1, model: 'kab', scale: 1, blast: 'kab', fuse: 'set' }, icon: at(0.86, KAB) },
  { id: 'kab1500', group: 'bomb', name: 'КАБ-1500', kind: 'лазерная, тяжёлая', hand: 'laser', far: 60, drop: { way: 'steep', v: 215, eta: 4.8, size: 1.4, model: 'kab', scale: 1.4, blast: 'kab', fuse: 'set' }, icon: at(1, KAB) },
  { id: 'betab', group: 'bomb', name: 'БетАБ-500', kind: 'пробивает дом до подвала', hand: 'laser', far: 45, drop: { way: 'steep', v: 290, eta: 4.4, size: 1, model: 'betab', scale: 1, blast: 'deep', fuse: 'deep' }, icon: at(0.94, p('M3 20l16-5h66l10 2v6l-10 2H19z') + p('M30 13h4v14h-4z') + p('M90 16l9-10h9v28h-9l-9-10z')) },
  { id: 'odab', group: 'bomb', name: 'ОДАБ-500', kind: 'объёмный взрыв, выдувает этажи', hand: 'laser', far: 60, drop: { way: 'steep', v: 190, eta: 4.6, size: 1, model: 'odab', scale: 1, blast: 'odab', fuse: 'air' }, icon: at(0.94, p('M2 19h12v2H2z') + p('M14 13c4-3 8-4 12-4h54l14 4v14l-14 4H26c-4 0-8-1-12-4z') + p('M92 12l8-7h8v30h-8l-8-7z')) },
  { id: 'rbk', group: 'bomb', name: 'РБК-500', kind: 'кассета, накрывает двор', hand: 'laser', far: 50, drop: { way: 'steep', v: 210, eta: 4.6, model: 'rbk', scale: 1, cluster: { n: 34, r: 15, high: 62, v: 120 } }, icon: p('M6 14c4-3 9-4 14-4h26l8 2v8l-8 2H20c-5 0-10-1-14-4z') + dots(60, 114, 9) },

  { id: 'iskf', group: 'fly', name: '«Искандер»', kind: 'фугас, падает почти отвесно', hand: 'laser', far: 60, drop: { way: 'ballistic', v: 620, eta: 6.2, size: 1.3, model: 'iskander', scale: 1, blast: 'kab', fuse: 'set' }, icon: ISK },
  { id: 'iskk', group: 'fly', name: '«Искандер»', kind: 'кассета, накрывает квартал', hand: 'laser', far: 80, drop: { way: 'ballistic', v: 620, eta: 6.2, model: 'iskander', scale: 1, cluster: { n: 54, r: 27, high: 120, v: 170 } }, icon: at(0.62, ISK).replace('translate(60 20)', 'translate(40 20)') + dots(80, 116, 7) },
  { id: 'x29', group: 'fly', name: 'Х-29', kind: 'влетает в стену и рвётся внутри', hand: 'laser', far: 40, drop: { way: 'flat', v: 300, eta: 3.6, size: 0.9, model: 'x29', scale: 1, blast: 'kab', fuse: 'in', motor: true }, icon: p('M3 20c4-4 9-5 15-5h84v10H18c-6 0-11-1-15-5z') + p('M22 15l6-7h5l-2 7zM22 25l6 7h5l-2-7zM66 15L90 2h16v13zM66 25l24 13h16V25z') },
  { id: 's8', group: 'fly', name: 'С-8', kind: 'залп двадцати ракет с Су-25', hand: 'laser', far: 30, drop: { way: 'plane', eta: 4.2, salvo: { kind: 's8', n: 20, gap: 0.075, v: 520, r: 4.2 } }, icon: [[10, 7], [2, 20], [14, 33]].map(([x, y]) => `<g transform="translate(${x} ${y - 5})">${p('M0 5l9-3h66v6H9z')}${p('M72 2l8-4h5v14h-5l-8-4z')}</g>${line(`M${x + 90} ${y}h10`)}`).join('') },
  { id: 'gsh', group: 'fly', name: 'ГШ-30', kind: 'очередь из пушки вдоль фасада', hand: 'laser', far: 20, drop: { way: 'plane', eta: 4.2, salvo: { kind: 'gsh', n: 46, gap: 0.024, v: 820, r: 0.9, line: 15 } }, icon: p('M14 15h54v4H14zM14 21h54v4H14zM64 10h32l10 5v10l-10 5H64z') + line('M2 17h6M2 23h6') },

  { id: 'charge', group: 'hand', name: 'Заряд', kind: 'прилипает, рвётся по кнопке', hand: 'charge', icon: p('M26 15h10v16H26zM40 15h40v16H40zM84 15h10v16H84zM54 9h12v4H54z') + line('M70 11l5-8') },
];
export const INDEX = Object.fromEntries(ARSENAL.map((a, i) => [a.id, i]));
export const SLOTS = 4, KIT = 'frag,tbg,fab500,iskf';
/** Строка из настроек — в список из четырёх разных id; битое заменяем набором по умолчанию. */
export function slots(s) {
  const out = []; for (const id of [...String(s).split(','), ...KIT.split(','), ...ARSENAL.map((a) => a.id)]) if (out.length < SLOTS && id in INDEX && !out.includes(id)) out.push(id);
  return out;
}
