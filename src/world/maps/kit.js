// Общие мелочи для планов карт. Координаты в метрах, x — на восток, z — на юг.
export const PI = Math.PI, SEC = 15.4, BAY = 2.55; // длина одной секции (подъезда) и ширина места на парковке
/** Корпус дома: вид, середина, поворот, зерно чертежа, имя, секций, этажей. */
export const site = (type, x, z, yaw, seed, name, n = 2, floors = 9) => ({ type, seed, name, yaw, n, floors, c: [x, z], pos: [x - (n * SEC / 2) * Math.cos(yaw), 0, z + (n * SEC / 2) * Math.sin(yaw)] });
/** Точка у дома: u — вдоль фасада от середины, d — от оси дома в сторону подъездов. */
export const at = ({ c, yaw }, u, d) => [c[0] + u * Math.cos(yaw) + d * Math.sin(yaw), c[1] - u * Math.sin(yaw) + d * Math.cos(yaw)];
/** Где у дома подъезды: сдвиги вдоль фасада. */
export const doors = (s) => Array.from({ length: s.n }, (_, k) => (k - (s.n - 1) / 2) * SEC);
/** Повторимый случай. */
export const dice = (q) => () => ((q = (q * 16807) % 2147483647) / 2147483647);
/** Цвета машин: как на улице, чаще белые, серые и чёрные. */
export const COLORS = [0xe9eaea, 0xe9eaea, 0x141517, 0x141517, 0x6f7479, 0x6f7479, 0xa9adb0, 0x34383d, 0x1c2f52, 0x7a1318, 0x24402f, 0x5b6f80, 0xc4b79d, 0x0f3f6b, 0x8c3b16];
export const KINDS = ['cross', 'sedan', 'hatch', 'cross', 'ev', 'suv', 'hatch', 'van', 'mini', 'cross', 'sedan'];
/** Расставить машины: put([x, z], угол) складывает их в список. */
export const parking = (rnd) => { const cars = []; return { cars, put: ([x, z], a) => cars.push([x, z, a + (rnd() - 0.5) * 0.07, COLORS[Math.floor(rnd() * COLORS.length)], KINDS[Math.floor(rnd() * KINDS.length)]]) }; };
