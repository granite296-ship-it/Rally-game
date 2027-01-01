// Фотоповерхности Poly Haven (CC0). Процедурная текстура даёт рисунок (плитка, обои, полоса в подъезде),
// фото — настоящую фактуру. Слои проявляются по одному, уже после запуска; не скачалось — остаётся как было.

import { L } from '../world/layers.js';

// [файл, средний цвет фото, способ, сила, итоговый средний цвет]
//   способ 1 — фото вместо рисунка, 0 — фактура фото поверх рисунка
const P = {
  CONCRETE: ['concrete', [0.543, 0.510, 0.431], 0, 1.0], CORE: ['core', [0.583, 0.558, 0.517], 0, 0.75], MOSAIC: ['plaster', [0.670, 0.637, 0.626], 0, 1.0],
  SILICATE: ['silicate', [0.528, 0.425, 0.338], 1, 1, [0.690, 0.672, 0.628]], REDBRICK: ['redbrick', [0.557, 0.403, 0.316], 1, 1, [0.500, 0.300, 0.228]],
  WHITEWASH: ['plaster', [0.670, 0.637, 0.626], 1, 1, [0.877, 0.865, 0.827]], WALLPAPER_A: ['cloth', [0.474, 0.460, 0.443], 0, 0.30], WALLPAPER_B: ['cloth', [0.474, 0.460, 0.443], 0, 0.30],
  PODEZD: ['peel', [0.588, 0.425, 0.365], 0, 0.9], PARQUET: ['parquet', [0.576, 0.439, 0.303], 1, 1, [0.520, 0.380, 0.250]], ROOF: ['roof', [0.230, 0.213, 0.205], 1, 1, [0.250, 0.242, 0.235]],
  METAL: ['metal', [0.247, 0.301, 0.204], 1, 1, [0.840, 0.830, 0.815]], WOOD: ['wood', [0.259, 0.189, 0.129], 1, 0.5, [0.840, 0.820, 0.800]], ASPHALT: ['asphalt', [0.355, 0.353, 0.332], 1, 1, [0.262, 0.258, 0.255]],
  GRASS: ['grass', [0.592, 0.515, 0.350], 1, 1, [0.400, 0.372, 0.220]], CARPET: ['cloth', [0.474, 0.460, 0.443], 0, 0.6], FABRIC: ['cloth', [0.474, 0.460, 0.443], 1, 1, [0.880, 0.880, 0.880]],
  DIRT: ['dirt', [0.326, 0.289, 0.232], 1, 1, [0.355, 0.304, 0.240]], SHEET: ['metal', [0.247, 0.301, 0.204], 0, 0.7], BRICKCORE: ['rubble', [0.626, 0.569, 0.527], 0, 0.9],
  LEAVES: ['leaves', [0.557, 0.441, 0.230], 1, 1, [0.520, 0.400, 0.200]], RUBBLE: ['rubble', [0.626, 0.569, 0.527], 1, 1, [0.555, 0.535, 0.500]],
};
// Шероховатость: размах записи в файле _r (там она растянута вокруг середины, чтобы пережить сжатие) и итоговое среднее слоя.
// Без итогового среднего фото лишь добавляет пятна к шероховатости рисунка. Третье число усиливает разброс.
const SPAN = { concrete: 0.25, core: 0.25, silicate: 1.22, redbrick: 0.25, plaster: 0.25, peel: 0.25, parquet: 0.25, roof: 0.25, metal: 0.25, wood: 0.25, asphalt: 0.602, grass: 0.25, dirt: 0.671, cloth: 0.446, rubble: 0.25, leaves: 0.376 };
const ROUGH = { SILICATE: [0.84, 0.8], REDBRICK: [0.92, 1], WHITEWASH: [0.90, 1], PARQUET: [0.40, 2.5], ROOF: [0.92, 1], METAL: [0.44, 2], WOOD: [0.66, 2], ASPHALT: [0.87, 1], GRASS: [0.88, 1], FABRIC: [0.90, 1], DIRT: [0.82, 1], LEAVES: [0.84, 1], RUBBLE: [0.92, 1] };
export const PHOTO = Object.entries(P).map(([k, [file, mean, own, k2, goal]]) => { const [rough, more] = ROUGH[k] || [0, 1]; return { layer: L[k], file, mean, own, k: k2, goal: goal || mean, rough, span: SPAN[file] * more }; }).sort((a, b) => a.file.localeCompare(b.file));

const pic = async (name) => {
  const r = await fetch(`./tex/${name}.webp`); if (!r.ok) throw new Error(`${name}: ${r.status}`);
  return createImageBitmap(await r.blob(), { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
};
/** Три картинки: цвет; нормали и затенение щелей; шероховатость и высота. Держать их в памяти незачем, повторно отдаст кэш браузера. */
export const shot = (file) => Promise.all([pic(file), pic(`${file}_n`), pic(`${file}_r`)]);
