// Настройки: схема, пресеты графики, определение устройства, сохранение.

import { KIT } from './arsenal.js';

const KEY = 'khr.settings.2', OLD = 'khr.settings.1';
const store = {
  get() {
    try {
      const v = JSON.parse(localStorage.getItem(KEY)); if (v) return v;
      // уровни графики поменяли смысл, поэтому из прошлой версии берём всё, кроме них
      const o = JSON.parse(localStorage.getItem(OLD)); if (!o) return null;
      for (const k of [...PRESET_KEYS, 'preset', 'autoRes', 'round']) delete o[k]; return o;
    } catch { return null; }
  },
  set(v) { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* хранилище недоступно — живём без него */ } },
};

export const isTouch = matchMedia('(pointer: coarse)').matches && !matchMedia('(pointer: fine)').matches;
const dpr = Math.max(1, window.devicePixelRatio || 1);
export const RES_MAX = dpr < 1.6 ? 150 : 100;
/** Доля родного разрешения экрана, дающая нужное число точек на css-пиксель. */
const res = (px) => Math.min(RES_MAX, Math.max(25, Math.round((Math.min(px, dpr) / dpr) * 20) * 5));

// Что стоит за каждым уровнем
// every — раз в сколько кадров перерисовывать тени, пока что-то движется
export const SHADOW = [{ res: 1024, half: 32, every: 3 }, { res: 2048, half: 40, every: 2 }, { res: 2560, half: 44, every: 2 }, { res: 4096, half: 52, every: 1 }];
// res — во сколько раз дым рисуется мельче картинки
export const SMOKE = [{ limit: 900, mult: 0.55, puff: 512, res: 0.4, fill: 5 }, { limit: 1800, mult: 0.8, puff: 1024, res: 0.5, fill: 8 }, { limit: 3000, mult: 1, puff: 1024, res: 0.5, fill: 11 }, { limit: 5500, mult: 1.5, puff: 2048, res: 0.6, fill: 18 }];
export const DEBRIS = [{ live: 450, bodies: 240, awake: 90 }, { live: 800, bodies: 380, awake: 140 }, { live: 1200, bodies: 520, awake: 200 }, { live: 1800, bodies: 800, awake: 340 }];
// сколько мусора остаётся лежать: bits — мелочь, lumps — куски бетона
export const LITTER = [[3e3, 300, 500], [8e3, 700, 1200], [2e4, 1500, 2600], [4e4, 3000, 4500], [8e4, 6000, 7000], [Infinity, Infinity, Infinity]].map(([bits, lumps, glass]) => ({ bits, lumps, glass })); // glass — россыпей стекла, в каждой по семь десятков осколков
export const DUST = [0.06, 0.3, 0.7, 1.3];
export const TALLS = [0.3, 0.5, 0.75, 1, 1.5, 2, 3, 4]; // во сколько раз выше обычного поднимается дым
export const LINGER = [10, 20, 30, 60, 120, 180, 300, 600, 900, 1200, 1800, 2700, 3600]; // сколько секунд дымится место удара
/** Свой срок дыма и огня у оружия: null — по общей настройке. В настройках лежит строка «id:дым:огонь;…», числа — номера в этом списке. */
export const SPANS = [null, 0, 2, 5, 10, 20, 30, 60, 120, 300, 600, 1200, 1800, 3600];
export const eachOf = (str) => Object.fromEntries(String(str).split(';').map((q) => q.split(':')).filter((q) => q.length === 3 && SPANS[+q[1]] !== undefined && SPANS[+q[2]] !== undefined).map(([id, s, f]) => [id, [+s, +f]]));
export const VIEWS = [0.4, 0.6, 0.8, 1, 1.5, 2, 3, 5, Infinity]; // во сколько раз дальше обычного рисуется мир
export const GRASS = [0, 12000, 28000, 80000];
export const TEX = [256, 512, 1024];
export const REFLECT = [0, 0.35, 0.65];

export const PRESETS = {
  low: { res: isTouch ? res(0.95) : 75, shadow: 0, ao: 0, mirror: 0, vfx: 0, smoke: 0, shade: false, debris: 0, litter: 0, tex: 0, relief: 0, grass: 0, snow: 0, gi: 0, rays: 0, motes: false, bloom: true, smaa: false, film: true },
  mid: { res: res(1.25), shadow: 1, ao: 1, mirror: 0, vfx: 1, smoke: 1, shade: true, debris: 1, litter: 1, tex: 1, relief: 0, grass: 1, snow: 1, gi: 1, rays: 1, motes: true, bloom: true, smaa: true, film: true },
  high: { res: res(1.6), shadow: 2, ao: 1, mirror: 1, vfx: 1, smoke: 2, shade: true, debris: 2, litter: 3, tex: 2, relief: 1, grass: 2, snow: 1, gi: 2, rays: 2, motes: true, bloom: true, smaa: true, film: true },
  ultra: { res: res(2.3), shadow: 3, ao: 2, mirror: 2, vfx: 1, smoke: 3, shade: true, debris: 3, litter: 4, tex: 2, relief: 2, grass: 3, snow: 2, gi: 3, rays: 3, motes: true, bloom: true, smaa: true, film: true },
};
const PRESET_KEYS = Object.keys(PRESETS.low);

const LVL = ['Низко', 'Средне', 'Высоко', 'Ультра'].map((t, v) => ({ v, t }));
const pct = (v) => `${Math.round(v)} %`;

/** Артудар: эти же строки лежат в инвентаре над карточками пушек. */
export const ARTY = [
  { k: 'artS', label: 'Чем стреляет артиллерия', type: 'seg', wide: true, opts: [{ v: 0, t: 'Фугас' }, { v: 1, t: 'Кассета' }, { v: 2, t: 'Зажигат.' }, { v: 3, t: 'Дым' }] },
  { k: 'artN', label: 'Снарядов в залпе', hint: 'Тяжёлые системы дают меньше: «Пион» до 24, «Ураган» до 16, «Смерч» до 12', type: 'range', min: 1, max: 40, step: 1, fmt: (v) => `${v}` },
  { k: 'artR', label: 'Кучность', hint: 'В каком круге от метки ложатся снаряды', type: 'range', min: 0, max: 40, step: 1, fmt: (v) => (v ? `±${v} м` : 'в точку') },
  { k: 'artT', label: 'Пауза между снарядами', type: 'range', min: 0.1, max: 3, step: 0.1, fmt: (v) => `${v.toFixed(1).replace('.', ',')} с` },
];

/** Описание экрана настроек: из него строится меню. only: 'touch' | 'desktop' */
export const SCHEMA = [
  { id: 'rpg', title: 'Оружие', items: [
    { k: 'fuse', label: 'Взрыватель бомб', hint: 'С задержкой бомба пробивает перекрытия и рвётся внутри дома', type: 'seg', opts: [{ v: 0, t: 'Сразу' }, { v: 1, t: 'С задержкой' }] },
    ...ARTY,
    { k: 'power', label: 'Мощность взрыва', type: 'range', min: 50, max: 300, step: 10, fmt: pct },
    { k: 'salvo', label: 'Гранат за выстрел', type: 'seg', opts: [1, 3, 5].map((v) => ({ v, t: `${v}` })) },
    { k: 'reload', label: 'Перезарядка', type: 'range', min: 0, max: 4, step: 0.1, fmt: (v) => (v ? `${v.toFixed(1).replace('.', ',')} с` : 'нет') },
    { k: 'auto', label: 'Стрелять, пока держишь', type: 'switch' },
    { k: 'flames', label: 'Пожары', type: 'seg', opts: [{ v: 0, t: 'Нет' }, { v: 1, t: 'Редко' }, { v: 2, t: 'Обычно' }, { v: 3, t: 'Ад' }] },
    { k: 'creep', label: 'Огонь разрастается', type: 'seg', opts: [{ v: 0, t: 'Нет' }, { v: 1, t: 'Медленно' }, { v: 2, t: 'Обычно' }, { v: 3, t: 'Быстро' }] },
    { k: 'rspeed', label: 'Скорость гранаты', type: 'range', min: 30, max: 200, step: 10, fmt: pct },
    { k: 'spread', label: 'Разброс', type: 'range', min: 0, max: 300, step: 10, fmt: pct },
    { k: 'drop', label: 'Граната падает по дуге', type: 'switch' },
  ] },
  { id: 'world', title: 'Мир', items: [
    { k: 'season', label: 'Сезон', type: 'seg', wide: true, opts: [{ v: 0, t: 'Осень' }, { v: 1, t: 'Лето' }, { v: 2, t: 'Зима' }] },
    { k: 'time', label: 'Освещение', hint: 'Ночью светят окна, фонари и фонарик в руке', type: 'seg', wide: true, opts: [{ v: 5, t: 'Утро' }, { v: 0, t: 'Ясно' }, { v: 3, t: 'Пасмурно' }, { v: 4, t: 'Туман' }, { v: 1, t: 'Закат' }, { v: 2, t: 'Ночь' }, { v: 6, t: 'Тьма' }] },
    { k: 'lit', label: 'Свет в окнах и на улице', hint: 'Сколько окон и фонарей горит вечером и ночью; «Нет» — полный блэкаут', type: 'seg', wide: true, opts: [{ v: 0, t: 'Нет' }, { v: 1, t: 'Мало' }, { v: 2, t: 'Обычно' }, { v: 3, t: 'Много' }] },
    { k: 'fall', label: 'Снег, пух, листопад', type: 'switch' },
  ] },
  { id: 'gfx', title: 'Графика', items: [
    { k: 'preset', label: 'Качество', type: 'seg', wide: true, opts: [{ v: 'low', t: 'Низкое' }, { v: 'mid', t: 'Среднее' }, { v: 'high', t: 'Высокое' }, { v: 'ultra', t: 'Ультра' }] },
    { k: 'res', label: 'Разрешение', type: 'range', min: 25, max: RES_MAX, step: 5, note: 'px' },
    { k: 'autoRes', label: 'Держать частоту', hint: 'Если не хватает скорости, ненадолго упадёт чёткость или число обломков', type: 'seg', opts: [{ v: 0, t: 'Нет' }, { v: 30, t: '30' }, { v: 60, t: '60' }, { v: 120, t: '120' }] },
    { k: 'shadow', label: 'Тени', type: 'seg', opts: LVL },
    { k: 'gi', label: 'Глобальный свет', hint: 'Солнце отражается от земли и стен, во дворах темнее, тени видны до самого горизонта', type: 'seg', opts: LVL },
    { k: 'rays', label: 'Лучи света', hint: 'Солнце видно в самом воздухе: между деревьями, в окнах, в пыли после взрыва; ночью светятся конусы под фонарями', type: 'seg', opts: [{ v: 0, t: 'Нет' }, { v: 1, t: 'Лёгкие' }, { v: 2, t: 'Средние' }, { v: 3, t: 'Ультра' }] },
    { k: 'motes', label: 'Пыль в воздухе квартир', hint: 'В комнатах плавают пылинки и вспыхивают в солнечном луче', type: 'switch' },
    { k: 'ao', label: 'Затенение в углах', type: 'seg', opts: [{ v: 0, t: 'Нет' }, { v: 1, t: 'Лёгкое' }, { v: 2, t: 'Полное' }] },
    { k: 'mirror', label: 'Отражения в лужах', type: 'seg', opts: [{ v: 0, t: 'Небо' }, { v: 1, t: 'Двор' }, { v: 2, t: 'Двор, чётко' }] },
    { k: 'tex', label: 'Текстуры', type: 'seg', opts: [{ v: 0, t: 'Низко' }, { v: 1, t: 'Средне' }, { v: 2, t: 'Высоко' }] },
    { k: 'relief', label: 'Рельеф вблизи', hint: 'Швы кирпича, щебень и асфальт рядом с тобой становятся по-настоящему глубокими', type: 'seg', opts: [{ v: 0, t: 'Нет' }, { v: 1, t: 'Есть' }, { v: 2, t: 'Глубокий' }] },
    { k: 'vfx', label: 'Огонь, дым и взрывы', hint: '3D — объёмные, их можно обойти кругом. 2D — плоские клубы, как раньше: видеочипу в разы легче. Как огонь расползается, где горит и что чернеет, от этого не зависит', type: 'seg', opts: [{ v: 0, t: '2D' }, { v: 1, t: '3D' }] },
    { k: 'smoke', label: 'Качество дыма', type: 'seg', opts: LVL },
    { k: 'shade', label: 'Тени от дыма и взрывов', hint: 'Клубы дыма закрывают солнце: по земле и стенам ползёт мягкая тень', type: 'switch' },
    { k: 'dust', label: 'Пыль', hint: 'Сколько пыли поднимают обломки', type: 'seg', opts: [{ v: 0, t: 'Почти нет' }, { v: 1, t: 'Мало' }, { v: 2, t: 'Средне' }, { v: 3, t: 'Много' }] },
    { k: 'linger', label: 'Дым после прилёта', hint: 'Сколько дымится место удара. Бомбы, ракеты и снаряды дымят всё это время, РПГ и гранаты меньше', type: 'range', min: 0, max: LINGER.length - 1, step: 1, fmt: (v) => { const s = LINGER[v]; return s < 60 ? `${s} с` : s < 3600 ? `${s / 60} мин` : '1 час'; } },
    { k: 'tall', label: 'Высота дыма', hint: '×1 — по массе взрывчатки, как в жизни: ФАБ-250 метров на 260, ФАБ-3000 на километр. Чем выше, тем дольше дым набирает высоту', type: 'range', min: 0, max: TALLS.length - 1, step: 1, fmt: (v) => `×${String(TALLS[v]).replace('.', ',')}` },
    { k: 'debris', label: 'Обломки в движении', hint: 'Сколько кусков честно падает и сталкивается', type: 'seg', opts: LVL },
    { k: 'litter', label: 'Мусор на земле', hint: 'Сколько осколков остаётся навсегда. Когда место кончается, редеют самые плотные кучи', type: 'range', min: 0, max: 5, step: 1, fmt: (v) => ['3 тыс.', '8 тыс.', '20 тыс.', '40 тыс.', '80 тыс.', 'без лимита'][v] },
    { k: 'hail', label: 'Каждый осколок', hint: 'Для мощного ПК. Каждый осколок летит сам и оставляет на стене свой след: у гранаты сотни, у ФАБ-3000 двадцать шесть тысяч', type: 'switch', warn: 'После каждой бомбы считаются десятки тысяч осколков, и у каждого свой след на стене.' },
    { k: 'bits', label: 'Каждый кирпичик', hint: 'Для мощного ПК. Обломки и кирпичи стали твёрдыми телами: катятся, стукаются, ложатся друг на друга, по ним можно стрелять', type: 'switch', warn: 'Каждый кирпич и каждый обломок крупнее спичечного коробка считается как отдельное твёрдое тело, их будут тысячи.' },
    { k: 'view', label: 'Дальность отрисовки', hint: 'Как далеко видно дома, деревья, машины и мелочи. Без лимита дымки почти нет и видно до горизонта, но видеочипу в разы тяжелее', type: 'range', min: 0, max: VIEWS.length - 1, step: 1, fmt: (v) => (VIEWS[v] === Infinity ? 'без лимита' : `×${`${VIEWS[v]}`.replace('.', ',')}`) },
    { k: 'grass', label: 'Трава', type: 'seg', opts: [{ v: 0, t: 'Нет' }, { v: 1, t: 'Редкая' }, { v: 2, t: 'Густая' }, { v: 3, t: 'Ультра' }] },
    { k: 'snow', label: 'Объёмный снег', hint: 'Зимой: сугробы, следы ног и гусениц; снег сдувает взрывом, огонь его топит', type: 'seg', opts: [{ v: 0, t: 'Нет' }, { v: 1, t: 'Рядом' }, { v: 2, t: 'Далеко' }] },
    { k: 'smaa', label: 'Сглаживание', type: 'switch' },
    { k: 'bloom', label: 'Свечение огня и солнца', type: 'switch' },
    { k: 'film', label: 'Зерно и виньетка', type: 'switch' },
    { k: 'bright', label: 'Яркость', type: 'range', min: 60, max: 160, step: 5, fmt: pct },
    { k: 'mini', label: 'Миникарта', hint: 'Нажми на неё — откроется большая карта, нажми на карту — окажешься там', type: 'switch' },
    { k: 'perf', label: 'Счётчик кадров', type: 'switch' },
  ] },
  { id: 'cam', title: 'Камера', items: [
    { k: 'shake', label: 'Тряска от взрывов и обвалов', hint: 'На нуле камера не дёргается совсем, и взрывная волна не толкает', type: 'range', min: 0, max: 200, step: 10, fmt: (v) => (v ? pct(v) : 'выкл') },
    { k: 'recoil', label: 'Отдача оружия', type: 'range', min: 0, max: 200, step: 10, fmt: (v) => (v ? pct(v) : 'выкл') },
    { k: 'daze', label: 'Контузия от близкого взрыва', hint: 'Двоится в глазах, звенит в ушах', type: 'switch' },
    { k: 'fov', label: 'Угол обзора', type: 'range', min: 50, max: 90, step: 1, fmt: (v) => `${v}°` },
  ] },
  { id: 'ctl', title: 'Управление', items: [
    { k: 'sens', label: 'Чувствительность', type: 'range', min: 20, max: 300, step: 5, fmt: pct },
    { k: 'aimSens', label: 'Чувствительность в прицеле', type: 'range', min: 20, max: 300, step: 5, fmt: pct },
    { k: 'invert', label: 'Обратная вертикаль', type: 'switch' },
    { k: 'gyro', label: 'Наводка наклоном', hint: 'Поворачивай телефон, чтобы доводить прицел', type: 'seg', only: 'touch', opts: [{ v: 0, t: 'Нет' }, { v: 1, t: 'В прицеле' }, { v: 2, t: 'Всегда' }] },
    { k: 'gyroSens', label: 'Сила наклона', type: 'range', min: 20, max: 300, step: 10, fmt: pct, only: 'touch' },
    { k: 'btn', label: 'Размер кнопок', type: 'range', min: 70, max: 150, step: 5, fmt: pct, only: 'touch' },
    { k: 'btnA', label: 'Заметность кнопок', type: 'range', min: 20, max: 100, step: 5, fmt: pct, only: 'touch' },
    { k: 'fire2', label: 'Вторая кнопка огня слева', type: 'switch', only: 'touch' },
    { k: 'vibro', label: 'Вибрация', type: 'switch', only: 'touch' },
    { k: 'full', label: 'На весь экран при старте', type: 'switch', only: 'touch' },
  ] },
  { id: 'snd', title: 'Звук', items: [
    { k: 'vol', label: 'Громкость', type: 'range', min: 0, max: 100, step: 5, fmt: pct },
    { k: 'amb', label: 'Ветер', type: 'range', min: 0, max: 100, step: 5, fmt: pct },
    { k: 'siren', label: 'Сирена вдалеке', hint: 'После тяжёлой бомбы где-то за кварталом воет сирена', type: 'switch' },
    { k: 'crackle', label: 'Треск пожара', hint: 'Рядом с огнём слышно, как он горит', type: 'switch' },
  ] },
];

const COMMON = {
  autoRes: 60, bright: 100, fov: isTouch ? 62 : 70, shake: 100, perf: false,
  sens: 100, aimSens: 100, invert: false, gyro: 0, gyroSens: 100, btn: 100, btnA: 75, fire2: false, vibro: true, full: true,
  vol: 85, amb: 60, siren: false, crackle: false, dust: 1, hail: false, bits: false, linger: 1, tall: 3, view: 3, mini: true,
  artS: 0, artN: 8, artR: 9, artT: 0.5,
  slots: KIT, each: '', slot: 0, fuse: 1, daze: true, season: 0, time: 0, lit: 2, fall: true,
  power: 100, salvo: 1, reload: 2, auto: isTouch, flames: 2, creep: 2, rspeed: 100, spread: 100, drop: true, recoil: 100,
};

/** Какой пресет потянет устройство. gl нужен, чтобы узнать видеочип. */
export function detectPreset(gl) {
  let gpu = '';
  try { const e = gl.getExtension('WEBGL_debug_renderer_info'); gpu = String(gl.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : gl.RENDERER)); } catch { /* скрыто */ }
  if (/swiftshader|llvmpipe|software|basic render/i.test(gpu)) return 'low';
  if (isTouch) {
    const ad = /adreno\D*(\d{3})/i.exec(gpu);
    if (ad) return +ad[1] >= 740 ? 'high' : +ad[1] >= 650 ? 'mid' : 'low';
    if (/immortalis|xclipse 9|apple gpu/i.test(gpu)) return 'high';
    return 'mid';
  }
  if (/RTX|RX (6|7|9)\d{3}|Apple M|Arc/i.test(gpu)) return 'ultra';
  if (/Intel/i.test(gpu)) return 'mid';
  return 'high';
}

/** Флажок «идёт игра»: остался поднятым — значит, страница умерла, а не закрылась. */
export const alive = {
  get dead() { try { const t = +localStorage.getItem('khr.run'); return t > 0 && Date.now() - t < 36e5; } catch { return false; } },
  set(on) { try { if (on) localStorage.setItem('khr.run', Date.now()); else localStorage.removeItem('khr.run'); } catch { /* без хранилища */ } },
};

/** Телефон или слабый компьютер: перед тяжёлой настройкой предупредим. */
export const frail = (S) => isTouch || S.auto === 'low' || S.auto === 'mid' || (navigator.deviceMemory || 8) < 8 || (navigator.hardwareConcurrency || 8) < 6;

export class Settings {
  constructor(gl, forced) {
    const auto = detectPreset(gl), saved = store.get();
    this.auto = auto;
    this.v = { ...COMMON, ...PRESETS[auto], preset: auto };
    if (saved) for (const k of Object.keys(this.v)) if (typeof saved[k] === typeof this.v[k]) this.v[k] = saved[k];
    if (PRESETS[forced]) Object.assign(this.v, PRESETS[forced], { preset: forced });
    this.v.res = Math.min(RES_MAX, Math.max(25, this.v.res));
    this.subs = [];
  }
  onChange(fn) { this.subs.push(fn); }
  set(k, val) {
    const ch = new Set([k]);
    this.v[k] = val;
    if (k === 'preset') { Object.assign(this.v, PRESETS[val]); PRESET_KEYS.forEach((q) => ch.add(q)); }
    else if (PRESET_KEYS.includes(k)) {
      this.v.preset = Object.keys(PRESETS).find((p) => PRESET_KEYS.every((q) => PRESETS[p][q] === this.v[q])) || 'custom';
      ch.add('preset');
    }
    store.set(this.v);
    for (const f of this.subs) f(ch);
  }
  /** Прошлый запуск оборвался посреди игры (телефону не хватило памяти): сбавить то, что ест больше всего. */
  lighten() {
    const v = this.v, was = `${v.shadow}${v.tex}${v.smoke}${v.debris}${v.mirror}`;
    v.shadow = Math.max(0, v.shadow - 1); v.tex = Math.max(0, v.tex - 1); v.smoke = Math.max(0, v.smoke - 1); v.debris = Math.max(0, v.debris - 1); v.mirror = Math.max(0, v.mirror - 1);
    v.preset = Object.keys(PRESETS).find((p) => PRESET_KEYS.every((q) => PRESETS[p][q] === v[q])) || 'custom'; store.set(v);
    return was !== `${v.shadow}${v.tex}${v.smoke}${v.debris}${v.mirror}`;
  }
  reset() {
    Object.assign(this.v, COMMON, PRESETS[this.auto], { preset: this.auto });
    store.set(this.v);
    const all = new Set(Object.keys(this.v));
    for (const f of this.subs) f(all);
  }
}
