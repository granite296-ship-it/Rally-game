// Сезон и время суток. Всё, что от них зависит, берёт числа отсюда: небо, солнце, туман, земля, листва, окна.
import * as THREE from 'three';
import { MAP } from '../world/plan.js';

export const SNOW = { value: 0 }, GREEN = { value: 0 }, LAMP = { value: 0 }, BOUNCE = { value: new THREE.Color() }; // снег, зелень, свет в окнах, отражённое солнце
export const SUN_DIR = new THREE.Vector3(-0.60, 0.44, 0.67).normalize(), SUN_COLOR = new THREE.Color(1.0, 0.80, 0.58), FOG_COLOR = new THREE.Color(0.60, 0.625, 0.64);

// zen, hor — небо над головой и у горизонта; glow — ореол солнца; c0, c1 — тень и свет облаков; cov — облачность
const DAY = [
  { dir: [-0.60, 0.44, 0.67], sun: [1, 0.84, 0.65], k: 5.0, zen: [0.115, 0.235, 0.47], hor: [0.66, 0.70, 0.74], glow: [1, 0.66, 0.38], c0: [0.42, 0.45, 0.52], c1: [1.28, 1.12, 0.96], cov: 0, fog: [0.60, 0.625, 0.64] },
  { dir: [-0.55, 0.80, 0.52], sun: [1, 0.91, 0.76], k: 5.8, zen: [0.075, 0.21, 0.56], hor: [0.60, 0.73, 0.84], glow: [1, 0.78, 0.52], c0: [0.50, 0.55, 0.64], c1: [1.45, 1.38, 1.28], cov: 0.07, fog: [0.60, 0.70, 0.78] },
  { dir: [-0.58, 0.36, 0.72], sun: [1, 0.86, 0.72], k: 4.0, zen: [0.24, 0.33, 0.47], hor: [0.76, 0.79, 0.83], glow: [1, 0.80, 0.60], c0: [0.54, 0.57, 0.63], c1: [1.12, 1.08, 1.05], cov: -0.09, fog: [0.72, 0.75, 0.79] },
];
const DUSK = { dir: [-0.56, 0.155, 0.80], sun: [1, 0.50, 0.20], k: 4.4, zen: [0.10, 0.145, 0.30], hor: [0.80, 0.50, 0.34], glow: [1.5, 0.55, 0.18], c0: [0.22, 0.17, 0.24], c1: [1.5, 0.66, 0.36], cov: 0.02, fog: [0.52, 0.39, 0.34], expo: 1.25, light: 0.7, lamp: 0.55 };
const NIGHT = { dir: [0.40, 0.58, 0.60], sun: [0.52, 0.66, 1], k: 0.55, zen: [0.010, 0.017, 0.042], hor: [0.046, 0.056, 0.088], glow: [0.10, 0.13, 0.20], c0: [0.018, 0.022, 0.034], c1: [0.10, 0.12, 0.17], cov: 0.04, fog: [0.030, 0.038, 0.060], expo: 2.1, light: 0.10, lamp: 1, star: 1 };

// Сплошная облачность: тени почти нет, всё в мягком сером свете
const GREY = { dir: [-0.42, 0.78, 0.46], sun: [0.90, 0.95, 1], k: 1.15, zen: [0.40, 0.44, 0.50], hor: [0.62, 0.655, 0.69], glow: [0.10, 0.10, 0.10], c0: [0.28, 0.31, 0.36], c1: [0.66, 0.69, 0.73], cov: -0.40, fog: [0.55, 0.585, 0.62], expo: 1.22, light: 0.82, lamp: 0.25, mist: 0.0062 };
// Раннее утро в тумане: низкое солнце пробивается сквозь молоко, дальние дома тают
const MIST = { dir: [-0.66, 0.25, 0.62], sun: [1, 0.79, 0.57], k: 2.5, zen: [0.40, 0.47, 0.57], hor: [0.80, 0.755, 0.70], glow: [1.0, 0.66, 0.40], c0: [0.52, 0.53, 0.57], c1: [0.98, 0.90, 0.82], cov: -0.10, fog: [0.735, 0.715, 0.69], expo: 1.08, light: 0.92, lamp: 0.35, mist: 0.0165 };

/** Состояние мира. season: 0 осень, 1 лето, 2 зима. time: 0 ясно, 1 закат, 2 ночь, 3 пасмурно, 4 туман. */
export const MOOD = { season: 0, time: 0, expo: 1, light: 1, lamp: 0, star: 0, mist: 0.0034 }; // mist — густота воздуха

export function setMood(season, time) {
  const m = { expo: 1, light: 1, lamp: 0, star: 0, mist: 0.0034, ...[DAY[season], DUSK, NIGHT, GREY, MIST][time], season, time };
  if ((time === 1 || time === 2) && season === 2) { m.light *= 1.3; if (time === 1) { m.hor = [0.74, 0.52, 0.46]; m.zen = [0.16, 0.19, 0.32]; } }
  if (time !== 4) m.mist *= MAP.haze || 1; // на большой карте воздух прозрачнее, иначе дальних домов не видно
  Object.assign(MOOD, m); SUN_DIR.set(...m.dir).normalize(); SUN_COLOR.setRGB(...m.sun); FOG_COLOR.setRGB(...m.fog);
  SNOW.value = season === 2 ? 1 : 0; GREEN.value = season === 1 ? 1 : 0; LAMP.value = m.lamp; BOUNCE.value.copy(SUN_COLOR).multiplyScalar(m.k * 0.16);
  return MOOD;
}
setMood(0, 0);
