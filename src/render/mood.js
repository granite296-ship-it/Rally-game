// Сезон и время суток. Всё, что от них зависит, берёт числа отсюда: небо, солнце, туман, земля, листва, окна.
import * as THREE from 'three';
import { MAP } from '../world/plan.js';

export const SNOW = { value: 0 }, GREEN = { value: 0 }, LAMP = { value: 0 }, BOUNCE = { value: new THREE.Color() }; // снег, зелень, свет в окнах, отражённое солнце
export const SHARE = { value: 0.24 }; // в какой доле окон горит свет
export const SUN_DIR = new THREE.Vector3(-0.60, 0.44, 0.67).normalize(), SUN_COLOR = new THREE.Color(1.0, 0.80, 0.58), FOG_COLOR = new THREE.Color(0.60, 0.625, 0.64);

// Снимки неба (Poly Haven, CC0). Яркость каждого приведена к единице, поэтому цвета ниже — в долях средней:
// hor — у горизонта, toS и off — там же в сторону солнца и от него, mean — по всему небу. el — где на снимке солнце.
const SKY = {
  autumn: { el: 37.8, hor: [0.880, 0.944, 0.996], toS: [1.527, 1.692, 1.793], off: [0.674, 0.710, 0.769], mean: [0.922, 1.013, 1.142] },
  summer: { el: 47.9, hor: [1.019, 1.104, 1.354], toS: [1.754, 1.985, 2.449], off: [0.655, 0.697, 0.900], mean: [0.845, 1.004, 1.466] },
  winter: { el: 28.3, hor: [1.709, 2.235, 2.918], toS: [4.117, 5.144, 6.268], off: [0.817, 1.278, 2.063], mean: [0.681, 1.020, 1.767] },
  dusk: { el: 2.1, hor: [2.747, 1.767, 1.136], toS: [8.954, 5.668, 3.355], off: [0.285, 0.272, 0.356], mean: [1.103, 0.956, 1.143] },
  night: { el: 17, hor: [1.530, 1.817, 2.176], toS: [3.564, 4.061, 4.658], off: [0.842, 1.057, 1.385], mean: [0.816, 1.023, 1.350] },
  grey: { el: 60, hor: [0.625, 0.587, 0.550], toS: [0.697, 0.623, 0.554], off: [0.443, 0.452, 0.464], mean: [1.011, 1.004, 0.996] },
  morning: { el: 4.6, hor: [1.129, 0.978, 0.877], toS: [2.292, 1.551, 1.034], off: [1.056, 1.182, 1.245], mean: [0.866, 1.014, 1.257] },
  dark: { el: 30, hor: [0.90, 0.95, 1.05], toS: [1.0, 1.05, 1.15], off: [0.657, 0.642, 0.727], mean: [0.957, 1.013, 1.002] },
  mist: { el: 28.5, hor: [0.978, 0.970, 0.979], toS: [2.488, 2.415, 2.293], off: [0.552, 0.581, 0.650], mean: [0.992, 1.001, 1.047] },
};

// az — откуда светит солнце; el — его высота для теней (на закате чуть выше, чем на снимке, иначе тени длиной в квартал);
// k — сила солнца, lum — яркость неба, tint — его оттенок, disc — виден ли сам диск, mix — насколько дымка теплеет к солнцу
const DAY = [
  { sky: 'autumn', az: [-0.60, 0.67], el: 33, sun: [1, 0.89, 0.74], k: 6.4, lum: 0.60, tint: [1, 1, 1], disc: 1, expo: 1.3 },
  { sky: 'summer', az: [-0.55, 0.52], el: 48, sun: [1, 0.93, 0.82], k: 6.8, lum: 0.60, tint: [1.04, 1, 0.92], disc: 1, expo: 1.24 },
  { sky: 'winter', az: [-0.58, 0.72], el: 25, sun: [1, 0.87, 0.73], k: 5.4, lum: 0.50, tint: [1.22, 1, 0.78], disc: 1, mix: 0.45, expo: 1.12 },
];
const DUSK = { sky: 'dusk', az: [-0.56, 0.80], el: 9, sun: [1, 0.50, 0.20], k: 5.0, lum: 0.24, tint: [1, 1, 1], disc: 0.5, mix: 0.9, expo: 1.3, light: 0.7, lamp: 0.55 };
const NIGHT = { sky: 'night', az: [0.40, 0.60], el: 25, sun: [0.52, 0.66, 1], k: 0.55, lum: 0.030, tint: [0.80, 0.95, 1.1], disc: 0, mix: 0.4, expo: 2.1, light: 0.10, lamp: 1 };
// Сплошная облачность: тени почти нет, всё в мягком сером свете
const GREY = { sky: 'grey', az: [-0.42, 0.46], el: 52, sun: [0.90, 0.95, 1], k: 0.9, lum: 0.56, tint: [0.97, 1, 1.04], disc: 0, expo: 1.22, light: 0.82, lamp: 0.25, mist: 0.0062 };
// Раннее утро в тумане: низкое солнце пробивается сквозь молоко, дальние дома тают
const MIST = { sky: 'mist', az: [-0.66, 0.62], el: 20, sun: [1, 0.79, 0.57], k: 3.0, lum: 0.60, tint: [1.05, 0.99, 0.94], disc: 0.35, expo: 1.05, light: 0.92, lamp: 0.35, mist: 0.0165 };

// Ясное раннее утро: солнце с другой стороны квартала, свет золотой, тени длинные и холодные
const MORNING = { sky: 'morning', az: [0.70, 0.58], el: 13, sun: [1, 0.72, 0.47], k: 5.2, lum: 0.38, tint: [1.02, 1, 1], disc: 0.7, mix: 0.8, expo: 1.22, light: 0.86, lamp: 0.3, mist: 0.0052 };
// Глухая ночь без луны: одни звёзды, без фонарика не видно ничего
const DARK = { sky: 'dark', az: [0.40, 0.60], el: 40, sun: [0.6, 0.72, 1], k: 0.012, lum: 0.0042, tint: [0.82, 0.92, 1.18], disc: 0, mix: 0.3, expo: 2.1, light: 0.02, lamp: 1 };

/** Состояние мира. season: 0 осень, 1 лето, 2 зима. time: 0 ясно, 1 закат, 2 ночь, 3 пасмурно, 4 туман, 5 утро, 6 глухая ночь. */
/** Дальность отрисовки сдвигает и дымку: далёкое или видно, или уже растаяло в воздухе. */
export const VIEW = { fog: 1 };
export const MOOD = { season: 0, time: 0, expo: 1, light: 1, lamp: 0, mist: 0.0034, air: 1 }; // mist — густота воздуха, air — то же без поправки на размер карты
/** Дымка теплеет к солнцу: во сколько раз она ярче в его сторону и от него. */
export const FOG_TO = { value: new THREE.Vector3(1, 1, 1) }, FOG_OFF = { value: new THREE.Vector3(1, 1, 1) };

export function setMood(season, time) {
  const m = { expo: 1, light: 1, lamp: 0, mist: 0.0029, mix: 0.6, ...[DAY[season], DUSK, NIGHT, GREY, MIST, MORNING, DARK][time], season, time }, S = SKY[m.sky], a = (m.el * Math.PI) / 180, l = Math.hypot(...m.az);
  if ((time === 1 || time === 2) && season === 2) { m.light *= 1.3; m.lum *= 1.15; }
  m.air = m.mist; if (time !== 4) m.mist *= MAP.haze || 1; m.mist0 = m.mist; m.mist *= VIEW.fog; // на большой карте воздух прозрачнее, иначе дальних домов не видно
  const at = (c) => c.map((v, i) => v * m.tint[i] * m.lum), lo = at(S.hor);
  Object.assign(MOOD, m, { mean: at(S.mean), high: S.el }); SUN_DIR.set((m.az[0] / l) * Math.cos(a), Math.sin(a), (m.az[1] / l) * Math.cos(a)); SUN_COLOR.setRGB(...m.sun); FOG_COLOR.setRGB(...lo);
  FOG_TO.value.set(...S.toS.map((v, i) => 1 + (v / S.hor[i] - 1) * m.mix)); FOG_OFF.value.set(...S.off.map((v, i) => 1 + (v / S.hor[i] - 1) * m.mix));
  SNOW.value = season === 2 ? 1 : 0; GREEN.value = season === 1 ? 1 : 0; LAMP.value = m.lamp; BOUNCE.value.copy(SUN_COLOR).multiplyScalar(m.k * 0.16);
  return MOOD;
}
/** Сколько света в квартале: [доля окон, горит каждый N-й фонарь]. */
export const LIGHTS = [[0, 0], [0.045, 5], [0.24, 1], [0.58, 1]];
setMood(0, 0);
