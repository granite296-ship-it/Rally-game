// Настройки: схема, пресеты графики, определение устройства, сохранение.

const KEY = 'khr.settings.1';
const store = {
  get() { try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch { return null; } },
  set(v) { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* хранилище недоступно — живём без него */ } },
};

export const isTouch = matchMedia('(pointer: coarse)').matches && !matchMedia('(pointer: fine)').matches;
const dpr = Math.max(1, window.devicePixelRatio || 1);
export const RES_MAX = dpr < 1.6 ? 150 : 100;
/** Доля родного разрешения экрана, дающая нужное число точек на css-пиксель. */
const res = (px) => Math.min(RES_MAX, Math.max(25, Math.round((Math.min(px, dpr) / dpr) * 20) * 5));

// Что стоит за каждым уровнем
export const SHADOW = [{ res: 1024, half: 34 }, { res: 2048, half: 42 }, { res: 4096, half: 52 }, { res: 6144, half: 62 }];
export const SMOKE = [{ limit: 800, mult: 0.6, puff: 512 }, { limit: 2000, mult: 1, puff: 1024 }, { limit: 3600, mult: 1.35, puff: 2048 }, { limit: 6000, mult: 1.8, puff: 2048 }];
export const DEBRIS = [{ rubble: 700, bodies: 260, awake: 150 }, { rubble: 1600, bodies: 420, awake: 240 }, { rubble: 3000, bodies: 600, awake: 320 }, { rubble: 5000, bodies: 900, awake: 420 }];
export const GRASS = [0, 16000, 42000, 90000];
export const TEX = [256, 512, 1024];
export const REFLECT = [0, 0.35, 0.65];

export const PRESETS = {
  low: { res: isTouch ? res(1) : 75, shadow: 0, ao: 0, mirror: 0, smoke: 0, debris: 0, tex: 0, grass: 0, bloom: true, smaa: false, film: true },
  mid: { res: res(1.35), shadow: 1, ao: 1, mirror: 0, smoke: 1, debris: 1, tex: 1, grass: 1, bloom: true, smaa: true, film: true },
  high: { res: res(1.9), shadow: 2, ao: 1, mirror: 1, smoke: 2, debris: 2, tex: 2, grass: 2, bloom: true, smaa: true, film: true },
  ultra: { res: res(2.6), shadow: 3, ao: 2, mirror: 2, smoke: 3, debris: 3, tex: 2, grass: 3, bloom: true, smaa: true, film: true },
};
const PRESET_KEYS = Object.keys(PRESETS.low);

const LVL = ['Низко', 'Средне', 'Высоко', 'Ультра'].map((t, v) => ({ v, t }));
const pct = (v) => `${Math.round(v)} %`;

/** Описание экрана настроек: из него строится меню. only: 'touch' | 'desktop' */
export const SCHEMA = [
  { id: 'gfx', title: 'Графика', items: [
    { k: 'preset', label: 'Качество', type: 'seg', wide: true, opts: [{ v: 'low', t: 'Низкое' }, { v: 'mid', t: 'Среднее' }, { v: 'high', t: 'Высокое' }, { v: 'ultra', t: 'Ультра' }] },
    { k: 'res', label: 'Разрешение', type: 'range', min: 25, max: RES_MAX, step: 5, note: 'px' },
    { k: 'autoRes', label: 'Держать частоту', hint: 'Если кадров меньше, чёткость ненадолго снизится', type: 'seg', opts: [{ v: 0, t: 'Нет' }, { v: 30, t: '30' }, { v: 45, t: '45' }, { v: 60, t: '60' }] },
    { k: 'shadow', label: 'Тени', type: 'seg', opts: LVL },
    { k: 'ao', label: 'Затенение в углах', type: 'seg', opts: [{ v: 0, t: 'Нет' }, { v: 1, t: 'Лёгкое' }, { v: 2, t: 'Полное' }] },
    { k: 'mirror', label: 'Отражения в лужах', type: 'seg', opts: [{ v: 0, t: 'Небо' }, { v: 1, t: 'Двор' }, { v: 2, t: 'Двор, чётко' }] },
    { k: 'tex', label: 'Текстуры', type: 'seg', opts: [{ v: 0, t: 'Низко' }, { v: 1, t: 'Средне' }, { v: 2, t: 'Высоко' }] },
    { k: 'smoke', label: 'Дым и пыль', type: 'seg', opts: LVL },
    { k: 'debris', label: 'Обломки', hint: 'Сколько кусков остаётся лежать и двигаться', type: 'seg', opts: LVL },
    { k: 'grass', label: 'Трава', type: 'seg', opts: [{ v: 0, t: 'Нет' }, { v: 1, t: 'Редкая' }, { v: 2, t: 'Густая' }, { v: 3, t: 'Ультра' }] },
    { k: 'smaa', label: 'Сглаживание', type: 'switch' },
    { k: 'bloom', label: 'Свечение огня и солнца', type: 'switch' },
    { k: 'film', label: 'Зерно и виньетка', type: 'switch' },
    { k: 'bright', label: 'Яркость', type: 'range', min: 60, max: 160, step: 5, fmt: pct },
    { k: 'fov', label: 'Угол обзора', type: 'range', min: 50, max: 90, step: 1, fmt: (v) => `${v}°` },
    { k: 'shake', label: 'Тряска камеры', type: 'range', min: 0, max: 150, step: 10, fmt: pct },
    { k: 'perf', label: 'Счётчик кадров', type: 'switch' },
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
  ] },
];

const COMMON = {
  autoRes: isTouch ? 45 : 60, bright: 100, fov: isTouch ? 62 : 70, shake: 100, perf: false,
  sens: 100, aimSens: 100, invert: false, gyro: 0, gyroSens: 100, btn: 100, btnA: 75, fire2: false, vibro: true, full: true,
  vol: 85, amb: 60,
};

/** Какой пресет потянет устройство. gl нужен, чтобы узнать видеочип. */
export function detectPreset(gl) {
  let gpu = '';
  try { const e = gl.getExtension('WEBGL_debug_renderer_info'); gpu = String(gl.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : gl.RENDERER)); } catch { /* скрыто */ }
  if (/swiftshader|llvmpipe|software|basic render/i.test(gpu)) return 'low';
  if (isTouch) {
    const ad = /adreno\D*(\d{3})/i.exec(gpu);
    if (ad) return +ad[1] >= 740 ? 'ultra' : +ad[1] >= 660 ? 'high' : +ad[1] >= 630 ? 'mid' : 'low';
    if (/immortalis|xclipse 9|apple gpu/i.test(gpu)) return 'high';
    return (navigator.deviceMemory || 4) >= 8 ? 'high' : 'mid';
  }
  if (/RTX|RX (6|7|9)\d{3}|Apple M|Arc/i.test(gpu)) return 'ultra';
  if (/Intel/i.test(gpu)) return 'mid';
  return 'high';
}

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
  reset() {
    Object.assign(this.v, COMMON, PRESETS[this.auto], { preset: this.auto });
    store.set(this.v);
    const all = new Set(Object.keys(this.v));
    for (const f of this.subs) f(all);
  }
}
