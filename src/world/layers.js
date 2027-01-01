// Слои массива текстур. tile — размер одного повтора в метрах [по u, по v].
export const LAYERS = [
  ['CONCRETE', 2.4, 2.4], ['CORE', 0.9, 0.9], ['MOSAIC', 1.2, 1.2], ['SILICATE', 1.04, 1.2],
  ['REDBRICK', 1.04, 1.2], ['WHITEWASH', 2.4, 2.4], ['WALLPAPER_A', 1.06, 1.06], ['WALLPAPER_B', 1.06, 1.06],
  ['PODEZD', 2.5, 2.5], ['PARQUET', 1.7, 1.7], ['ROOF', 3.0, 3.0], ['METAL', 1.5, 1.5],
  ['WOOD', 1.2, 1.2], ['ASPHALT', 3.0, 3.0], ['GRASS', 4.0, 4.0], ['CARPET', 1.0, 1.0],
  ['FABRIC', 0.5, 0.5], ['DIRT', 3.0, 3.0], ['SHEET', 1.0, 1.0], ['BRICKCORE', 0.9, 0.9],
  ['LEAVES', 3.0, 3.0], ['RUBBLE', 2.2, 2.2],
];
export const L = Object.fromEntries(LAYERS.map(([n], i) => [n, i]));

// Настоящая глубина рельефа в метрах и средняя высота рисунка: швы кирпича, щебень в бетоне, зерно асфальта.
// У остальных слоёв рельеф мельче пары миллиметров, ему хватает карты нормалей.
export const DEEP = { CORE: [0.016, 0.014], SILICATE: [0.012, 0], REDBRICK: [0.012, 0], ASPHALT: [0.008, 0], GRASS: [0.03, 0], DIRT: [0.035, 0], LEAVES: [0.03, 0], BRICKCORE: [0.022, 0.021], RUBBLE: [0.09, 0] };
