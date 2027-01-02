// Машины 2020-х: кузов одной оболочкой по сечениям, стёкла и фары заподлицо. Стыки, фары, решётка и окна нарисованы на развёртке,
// поэтому вся машина — две отрисовки. Оси: x — вперёд, z — вбок, y — вверх от земли.

import * as THREE from 'three';
import { pocked } from '../render/pocks.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { lerp, hash, clamp } from '../core/math.js';

const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** Плавная кривая через точки [x, y] без перелётов: между соседними точками не бывает выше верхней и ниже нижней. */
function spline(pts) {
  const P = [...pts].sort((a, b) => a[0] - b[0]), n = P.length, d = [], m = [];
  for (let i = 0; i < n - 1; i++) d.push((P[i + 1][1] - P[i][1]) / (P[i + 1][0] - P[i][0]));
  for (let i = 0; i < n; i++) m.push(i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i]));
  return (x) => {
    if (x <= P[0][0]) return P[0][1]; if (x >= P[n - 1][0]) return P[n - 1][1]; let i = 0; while (x > P[i + 1][0]) i++;
    const h = P[i + 1][0] - P[i][0], t = (x - P[i][0]) / h, a = t * t, b = a * t; return (2 * b - 3 * a + 1) * P[i][1] + (b - 2 * a + t) * h * m[i] + (3 * a - 2 * b) * P[i + 1][1] + (b - a) * h * m[i + 1];
  };
}

/**
 * Чертежи. top — профиль по оси, belt — линия под окнами, sill — порог. cowl и roof — низ и верх лобового, back и deck — верх и низ заднего стекла.
 * doors — передний край передней двери, стойка, задний край задней. clad — чёрный пластик понизу и на арках. fo — от носа до оси, wb — база.
 */
const DRAFTS = {
  sedan: { L: 4.88, W: 1.84, H: 1.45, R: 0.335, fo: 0.95, wb: 2.82, sill: 0.20, mass: 1550, cowl: 0.98, roof: 0.18, back: -1.14, deck: -1.86, doors: [0.86, -0.22, -1.12], boot: [-1.96, 0.92], face: 'mesh', tail: 'wide', rim: 0,
    top: [[2.44, 0.70], [2.26, 0.83], [1.75, 0.935], [1.0, 1.01], [0.22, 1.35], [-0.05, 1.42], [-0.45, 1.45], [-1.0, 1.415], [-1.45, 1.28], [-1.92, 1.10], [-2.25, 1.07], [-2.44, 1.0]], belt: [[2.44, 0.64], [2.1, 0.77], [1.5, 0.865], [0.8, 0.915], [-0.6, 0.94], [-1.6, 0.975], [-2.2, 0.965], [-2.44, 0.90]] },
  hatch: { L: 4.06, W: 1.76, H: 1.47, R: 0.315, fo: 0.82, wb: 2.56, sill: 0.20, mass: 1180, cowl: 0.92, roof: 0.24, back: -1.63, deck: -1.85, doors: [0.80, -0.22, -1.02], boot: [-1.60, 0.62], face: 'slim', tail: 'block', rim: 1,
    top: [[2.03, 0.74], [1.86, 0.87], [1.45, 0.965], [0.93, 1.035], [0.26, 1.37], [0, 1.44], [-0.5, 1.47], [-1.2, 1.43], [-1.60, 1.36], [-1.85, 1.10], [-1.96, 0.96], [-2.03, 0.88]], belt: [[2.03, 0.68], [1.7, 0.80], [1.2, 0.90], [0.6, 0.94], [-0.6, 0.97], [-1.4, 1.01], [-1.85, 0.94], [-2.03, 0.80]] },
  cross: { L: 4.52, W: 1.87, H: 1.66, R: 0.365, fo: 0.88, wb: 2.68, sill: 0.29, mass: 1680, cowl: 1.02, roof: 0.38, back: -1.72, deck: -1.98, doors: [0.86, -0.24, -1.10], boot: [-1.68, 0.72], face: 'split', tail: 'bar', rim: 0, clad: true, rails: true,
    top: [[2.26, 0.86], [2.10, 1.0], [1.6, 1.085], [1.03, 1.145], [0.40, 1.50], [0.1, 1.60], [-0.4, 1.655], [-1.2, 1.62], [-1.70, 1.53], [-1.98, 1.22], [-2.14, 1.03], [-2.26, 0.92]], belt: [[2.26, 0.80], [1.95, 0.92], [1.3, 1.01], [0.6, 1.05], [-0.6, 1.08], [-1.5, 1.13], [-2.0, 1.07], [-2.26, 0.84]] },
  suv: { L: 4.92, W: 1.96, H: 1.88, R: 0.395, fo: 0.90, wb: 2.85, sill: 0.36, mass: 2350, cowl: 1.12, roof: 0.58, back: -2.13, deck: -2.29, doors: [0.98, -0.10, -1.02], boot: [-2.08, 0.84], face: 'bars', tail: 'block', rim: 2, clad: true, rails: true,
    top: [[2.46, 1.0], [2.34, 1.13], [1.8, 1.195], [1.13, 1.235], [0.60, 1.68], [0.32, 1.80], [-0.3, 1.865], [-1.6, 1.855], [-2.11, 1.79], [-2.29, 1.34], [-2.39, 1.12], [-2.46, 1.0]], belt: [[2.46, 0.95], [2.2, 1.07], [1.5, 1.13], [0.8, 1.15], [-1.0, 1.17], [-2.0, 1.19], [-2.3, 1.12], [-2.46, 0.92]] },
  ev: { L: 4.72, W: 1.86, H: 1.44, R: 0.345, fo: 0.84, wb: 2.88, sill: 0.18, mass: 1850, cowl: 1.16, roof: 0.30, back: -1.02, deck: -1.96, doors: [0.96, -0.16, -1.12], boot: [-2.0, 0.90], face: 'none', tail: 'thin', rim: 3, sky: true,
    top: [[2.36, 0.64], [2.18, 0.775], [1.7, 0.885], [1.18, 0.975], [0.33, 1.34], [0, 1.42], [-0.4, 1.44], [-1.0, 1.375], [-1.6, 1.20], [-2.0, 1.08], [-2.25, 1.045], [-2.36, 0.97]], belt: [[2.36, 0.58], [2.0, 0.72], [1.4, 0.84], [0.7, 0.89], [-0.6, 0.92], [-1.6, 0.955], [-2.15, 0.95], [-2.36, 0.87]] },
  van: { L: 4.94, W: 1.94, H: 1.95, R: 0.345, fo: 0.94, wb: 3.0, sill: 0.25, mass: 2100, cowl: 1.60, roof: 0.98, back: -2.27, deck: -2.37, doors: [1.24, 0.26, -1.0], boot: [-2.2, 0.66], face: 'wide', tail: 'post', rim: 1,
    top: [[2.47, 0.90], [2.32, 1.05], [1.95, 1.14], [1.61, 1.23], [1.0, 1.75], [0.75, 1.875], [0.2, 1.945], [-1.8, 1.945], [-2.25, 1.90], [-2.37, 1.42], [-2.43, 1.12], [-2.47, 1.0]], belt: [[2.47, 0.84], [2.1, 0.98], [1.6, 1.08], [0.9, 1.10], [-1.5, 1.12], [-2.2, 1.12], [-2.47, 0.92]] },
  mini: { L: 4.26, W: 1.80, H: 1.56, R: 0.355, fo: 0.80, wb: 2.76, sill: 0.21, mass: 1720, cowl: 1.20, roof: 0.38, back: -1.66, deck: -1.90, doors: [0.94, -0.20, -1.10], boot: [-1.62, 0.66], face: 'light', tail: 'thin', rim: 3, two: true,
    top: [[2.13, 0.80], [2.0, 0.93], [1.6, 1.025], [1.2, 1.095], [0.40, 1.46], [0.1, 1.53], [-0.4, 1.56], [-1.2, 1.52], [-1.64, 1.44], [-1.90, 1.17], [-2.05, 1.0], [-2.13, 0.90]], belt: [[2.13, 0.73], [1.8, 0.87], [1.2, 0.97], [0.5, 1.0], [-0.6, 1.03], [-1.4, 1.07], [-1.92, 1.01], [-2.13, 0.82]] },
};
export const MODELS = Object.keys(DRAFTS);
/** Сколько каких машин на улице и как они называются в меню. */
export const CAR_NAMES = { sedan: 'Седан', hatch: 'Хэтчбек', cross: 'Кроссовер', suv: 'Внедорожник', ev: 'Электроседан', van: 'Фургон', mini: 'Электрохэтчбек' };
export { KINDS as COMMON } from './maps/kit.js';

// ---------------------------------------------------------------- развёртка
// Лист 1024 на 1024: сбоку и сверху по 200 точек на метр, спереди и сзади по 245. Машина симметричная, поэтому спереди, сзади и сверху хватает половины.
const SIZE = 1024, KS = 200, KF = 245, KT = 190, TOP = 1.98, FY = 374, TY = 834, BX = 250;
/** Точка листа для места на кузове. face: 0 сбоку, 1 спереди, 2 сзади, 3 сверху. */
const GLSL = /* glsl */`
vec2 leaf(vec3 p, vec3 n, out int face){ float z = abs(p.z), x = (p.x + uDim.x*.5 + .03)*${KS}.; bool end = abs(p.x) > uDim.x*.5 - 1.05; float w = abs(n.x);
  if (w > .60 && end) { face = n.x > 0. ? 1 : 2; return vec2((n.x > 0. ? 0. : ${BX}.) + z*${KF}., ${FY}. + (${TOP} - p.y)*${KF}.)/${SIZE}.; }
  if (n.y > .60) { face = 3; return vec2(x, ${TY}. + z*${KT}.)/${SIZE}.; }
  face = 0; return vec2(x, (${TOP} - p.y)*${KS}.)/${SIZE}.; }`;

const INK = { rubber: ['#0b0b0c', 0.86], gloss: ['#08090a', 0.10], seam: ['#050505', 0.9], chrome: ['#b9bdbf', 0.22], satin: ['#8e9294', 0.4], lens: ['#23262a', 0.06], white: ['#eef3f6', 0.12], red: ['#7e0a0c', 0.12], hot: ['#d8201c', 0.14], amber: ['#c8701a', 0.16], plate: ['#dfe0da', 0.5], glass: ['#0a0d0f', 0.03, true] };

/** Нарисовать развёртку: лист цвета и лист свойств (покрыто ли, гладкость, стекло ли). */
function draw(K) {
  const { D, top, belt, rail, width } = K, [A, B] = [0, 1].map(() => { const c = document.createElement('canvas'); c.width = c.height = SIZE; const g = c.getContext('2d', { willReadFrequently: false }); g.fillStyle = '#000'; g.fillRect(0, 0, SIZE, SIZE); return g; });
  A.fillStyle = '#101011'; A.fillRect(0, 0, SIZE, SIZE);
  const X0 = (D.L / 2 + 0.03) * KS, VIEW = { side: [KS, 0, 0, -KS, X0, TOP * KS], front: [KF, 0, 0, -KF, 0, FY + TOP * KF], rear: [KF, 0, 0, -KF, BX, FY + TOP * KF], top: [KS, 0, 0, KT, X0, TY] }, CLIP = { side: [0, 0, SIZE, FY - 2], front: [0, FY, BX - 4, TY - FY - 2], rear: [BX, FY, BX - 4, TY - FY - 2], top: [0, TY, SIZE, SIZE - TY] };
  const on = (view, ink, path, line = 0) => { const [c, r, pane] = INK[ink]; for (const g of [A, B]) { g.save(); g.beginPath(); g.rect(...CLIP[view]); g.clip(); g.setTransform(...VIEW[view]); g.beginPath(); path(g); const s = g === A ? c : `rgb(255,${Math.round(r * 255)},${pane ? 255 : 0})`; if (line) { g.lineWidth = line; g.lineJoin = g.lineCap = 'round'; g.strokeStyle = s; g.stroke(); } else { g.fillStyle = s; g.fill(); } g.restore(); } };
  const poly = (P, shut = true) => (g) => { P.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); if (shut) g.closePath(); }, rr = (x0, y0, x1, y1, r) => (g) => g.roundRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0), r), disc = (x, y, r, a = 0, b = 6.2832) => (g) => g.arc(x, y, r, a, b);
  const run = (a, b, n, f) => Array.from({ length: n + 1 }, (_, i) => f(lerp(a, b, i / n))), nose = top(D.L / 2), tail = top(-D.L / 2), HW = D.W / 2, [d0, d1, d2] = D.doors, xf = D.L / 2 - D.fo, xr = xf - D.wb, arch = D.R + 0.05;

  // сбоку: стёкла, стойки, двери, ручки, лючок, пластик понизу
  const roofLine = (x) => Math.min(rail(x)[1] - 0.035, top(x) - 0.075), low = (x) => belt(x) + 0.03, xa = (() => { let x = D.cowl; while (x > 0 && roofLine(x) - low(x) < 0.045) x -= 0.01; return x; })(), xb = (() => { let x = D.deck - 0.05; while (x < 0 && roofLine(x) - low(x) < (D.back < -1.5 ? 0.16 : 0.07)) x += 0.01; return x + (D.back < -1.5 ? 0.10 : 0.02); })();
  const pane = [...run(xa, xb, 40, (x) => [x, roofLine(x)]), ...run(xb, xa, 20, (x) => [x, low(x)])]; on('side', 'gloss', poly(pane), 0.045); on('side', 'glass', poly(pane)); on('side', D.clad || D.sky ? 'gloss' : 'chrome', poly(run(xa + 0.06, xb, 20, (x) => [x, low(x) - 0.02]), false), 0.016);
  for (const [x, w, l] of [[d1, 0.10, 0.03], [d2 + 0.02, 0.06, 0.10], [d0 - 0.14, 0.035, 0]]) if (x > xb) on('side', 'gloss', poly([[x - w / 2, low(x) - 0.02], [x + w / 2, low(x) - 0.02], [x + w / 2 - l, 1.9], [x - w / 2 - l, 1.9]])); // чёрные стойки
  const door = (x0, x1, back) => (g) => { const y0 = D.sill + 0.10, y1 = belt((x0 + x1) / 2) + 0.01; g.moveTo(x0, y1); g.lineTo(x0 + 0.01, y0 + 0.06); g.quadraticCurveTo(x0, y0, x0 - 0.06, y0); if (back) { const c = [xr, D.R], a = arch + 0.05; g.lineTo(Math.max(x1 + 0.05, c[0] + a + 0.02), y0); if (x1 < c[0] + a) for (let t = 0.12; t < 1.45; t += 0.12) { const q = [c[0] + Math.cos(t) * a, c[1] + Math.sin(t) * a]; if (q[0] > x1) g.lineTo(...q); } g.lineTo(x1, y1); } else { g.lineTo(x1, y0); g.lineTo(x1, y1); } };
  on('side', 'seam', door(d0, d1, false), 0.007); on('side', 'seam', door(d1, d2, true), 0.007); on('side', 'seam', poly([[d1, low(d1)], [d1 - 0.03, roofLine(d1) + 0.03]], false), 0.007);
  for (const x of [d1 + 0.13, d2 + 0.14]) { const y = belt(x) - 0.095; on('side', 'seam', rr(x - 0.10, y - 0.022, x + 0.10, y + 0.022, 0.02)); on('side', D.sky || D.two ? 'satin' : 'chrome', rr(x - 0.095, y - 0.006, x + 0.095, y + 0.016, 0.01)); }
  if (D.face !== 'none') on('side', 'seam', rr(xr - 0.30, belt(xr) - 0.25, xr - 0.14, belt(xr) - 0.09, 0.03), 0.005); if (d2 < -1.15 || D.L > 4.9) on('side', 'seam', poly([[d1 - 0.05, belt(d1) - 0.17], [-D.L / 2 + 0.3, belt(-1.5) - 0.17]], false), D.face === 'wide' ? 0.012 : 0.002);
  on('side', 'seam', poly([[D.L / 2 - 0.34, top(D.L / 2 - 0.34) + 0.02], [D.L / 2 - 0.40, 0.62], [D.L / 2 - 0.52, D.R + 0.32]], false), 0.006); on('side', 'seam', poly([[-D.L / 2 + 0.20, belt(-D.L / 2 + 0.2)], [-D.L / 2 + 0.24, 0.66], [-D.L / 2 + 0.42, D.R + 0.28]], false), 0.006);
  if (D.clad) { on('side', 'rubber', (g) => g.rect(-3, 0, 6, D.sill + 0.14)); for (const x of [xf, xr]) on('side', 'rubber', disc(x, D.R, arch + 0.035), 0.085); on('side', 'satin', poly([[xr + arch + 0.12, D.sill + 0.125], [xf - arch - 0.12, D.sill + 0.125]], false), 0.012); } else on('side', 'rubber', (g) => g.rect(-3, 0, 6, D.sill + 0.045));

  // стёкла сверху и спереди
  const shield = (a, b, w) => [...run(a, b, 16, (x) => [x, Math.max(0.1, rail(x)[0] - w)])], ws = shield(D.cowl - 0.03, D.roof + 0.02, 0.055), rg = shield(D.back - 0.03, D.deck + 0.03, 0.075);
  const over = (S, ink, grow) => { on('top', ink, poly([[S[0][0], 0], ...S, [S.at(-1)[0], 0]]), grow); for (const v of ['front', 'rear']) on(v, ink, poly([[0, top(S[0][0])], ...S.map(([x, z]) => [z, top(x) - 0.05 * (z / rail(x)[0]) ** 2]), [0, top(S.at(-1)[0])]]), grow); };
  const cut = (v, f) => { const was = CLIP[v === 'front' ? 'rear' : 'front']; CLIP[v === 'front' ? 'rear' : 'front'] = [0, 0, 0, 0]; f(); CLIP[v === 'front' ? 'rear' : 'front'] = was; }; // лобовое рисуем только спереди, заднее — только сзади
  if (D.sky) on('top', 'glass', poly([[D.roof - 0.06, 0], ...run(D.roof - 0.06, D.back + 0.06, 12, (x) => [x, rail(x)[0] - 0.09]), [D.back + 0.06, 0]])); // стеклянная крыша
  cut('front', () => { over(ws, 'gloss', 0.05); over(ws, 'glass'); }); cut('rear', () => { over(rg, 'gloss', 0.05); over(rg, 'glass'); if (D.face === 'wide') on('rear', 'seam', (g) => g.rect(0, 0.5, 0.008, 1.4)); });
  // капот, крышка багажника
  on('top', 'seam', poly([...run(D.cowl + 0.02, D.L / 2 - 0.22, 10, (x) => [x, width(x) * 0.84]), [D.L / 2 - 0.12, width(D.L / 2 - 0.12) * 0.6], [D.L / 2 - 0.10, 0]], false), 0.008); on('top', 'rubber', (g) => g.rect(D.cowl, 0, 0.055, 0.66));
  if (D.back > -1.4) { on('top', 'seam', poly([[D.deck - 0.06, 0], [D.deck - 0.06, width(D.deck) * 0.72], [-D.L / 2 + 0.05, width(D.deck) * 0.74]], false), 0.007); on('rear', 'seam', poly([[0, 0.68], [0.56, 0.68], [0.60, tail + 0.1]], false), 0.007); } else on('rear', 'seam', poly([[0, 0.58], [HW * 0.80, 0.58], [HW * 0.84, belt(-D.L / 2 + 0.1)], [HW * 0.80, top(D.back)]], false), 0.008);

  // лицо
  const yl = nose - 0.085, z1 = HW * 0.96, lamp = (a, b, h, drop) => [[a, yl - h * 0.5], [a + 0.05, yl + h * 0.42], [b, yl + h * 0.62 + drop], [b, yl - h * 0.3 + drop]];
  const wrap = (len, h, drop, ink) => on('side', ink, poly([[D.L / 2 + 0.05, yl - h * 0.35 + drop * 0.5], [D.L / 2 + 0.05, yl + h * 0.5 + drop * 0.6], [D.L / 2 - len, yl + h * 0.62 + drop + 0.05], [D.L / 2 - len * 0.8, yl - h * 0.1 + drop]]));
  const low1 = D.sill + 0.03, mid = D.sill + 0.24, grid = (a, b, c, d, n, ink = 'seam') => { for (let i = 1; i < n; i++) on('front', ink, poly([[a, lerp(c, d, i / n)], [b, lerp(c, d, i / n)]], false), 0.007); };
  const S = D.face; if (S === 'mesh') { on('front', 'gloss', poly([[0, 0.32], [0.62, 0.32], [0.56, 0.52], [0.40, yl - 0.02], [0, yl - 0.02]])); for (let y = 0.35; y < yl - 0.04; y += 0.028) on('front', 'satin', poly([[0, y], [lerp(0.60, 0.42, clamp((y - 0.32) / 0.3, 0, 1)), y]], false), 0.004); on('front', 'chrome', poly([[0, yl - 0.02], [0.40, yl - 0.02], [0.52, 0.56]], false), 0.012); on('front', 'gloss', rr(0.64, 0.30, 0.82, 0.44, 0.03)); }
  if (S === 'slim') { on('front', 'gloss', poly([[0, yl - 0.05], [0.46, yl - 0.05], [0.44, yl + 0.02], [0, yl + 0.03]])); on('front', 'gloss', poly([[0, low1], [0.70, low1], [0.60, mid + 0.06], [0, mid + 0.06]])); grid(0, 0.62, low1, mid + 0.06, 5, 'satin'); on('front', 'chrome', poly([[0, yl - 0.06], [0.50, yl - 0.06]], false), 0.01); }
  if (S === 'split') { on('front', 'gloss', poly([[0, 0.50], [0.52, 0.50], [0.66, yl - 0.12], [0.58, yl + 0.03], [0, yl + 0.04]])); for (let y = 0.52; y < yl; y += 0.05) for (let z = 0.02; z < 0.56; z += 0.06) on('front', 'satin', disc(z + ((y * 20) & 1) * 0.03, y, 0.011)); on('front', 'rubber', (g) => g.rect(0, 0, 1, 0.47)); on('front', 'satin', rr(-0.1, 0.33, 0.44, 0.375, 0.01)); on('front', 'lens', rr(0.64, 0.56, 0.86, 0.74, 0.03)); on('front', 'white', rr(0.68, 0.60, 0.82, 0.69, 0.02)); }
  if (S === 'bars') { on('front', 'gloss', rr(-0.2, 0.66, 0.50, yl + 0.02, 0.05)); for (let z = 0.04; z < 0.48; z += 0.085) on('front', 'chrome', rr(z, 0.69, z + 0.035, yl - 0.01, 0.01)); on('front', 'chrome', rr(-0.2, 0.655, 0.505, yl + 0.025, 0.05), 0.016); on('front', 'rubber', (g) => g.rect(0, 0, 1.1, 0.50)); on('front', 'satin', rr(-0.2, 0.36, 0.46, 0.45, 0.02)); on('front', 'white', disc(0.72, 0.47, 0.045)); }
  if (S === 'none') { on('front', 'gloss', poly([[0, low1], [0.66, low1], [0.58, low1 + 0.12], [0, low1 + 0.12]])); on('front', 'seam', poly([[0, 0.43], [0.72, 0.45], [0.80, 0.36]], false), 0.006); }
  if (S === 'wide') { on('front', 'gloss', poly([[0, yl - 0.04], [0.54, yl - 0.03], [0.54, yl + 0.06], [0, yl + 0.06]])); on('front', 'chrome', poly([[0, yl + 0.01], [0.54, yl + 0.015]], false), 0.008); on('front', 'rubber', poly([[0, low1], [0.80, low1], [0.74, mid + 0.14], [0, mid + 0.14]])); grid(0, 0.72, low1 + 0.06, mid + 0.14, 5, 'satin'); }
  if (S === 'light') { on('front', 'gloss', poly([[0, low1], [0.68, low1], [0.60, low1 + 0.16], [0, low1 + 0.16]])); on('front', 'gloss', rr(-0.2, yl - 0.07, 0.9, yl + 0.05, 0.02)); on('front', 'white', rr(-0.2, yl + 0.005, 0.50, yl + 0.016, 0.004)); }
  const slit = { split: [0.56, 0.055, 0.02], mesh: [0.44, 0.12, 0.035], slim: [0.47, 0.13, 0.05], bars: [0.56, 0.17, 0.01], none: [0.52, 0.11, 0.05], wide: [0.57, 0.15, 0.05], light: [0.50, 0.14, 0.03] }[S], [a, h, dr] = slit;
  on('front', 'lens', poly(lamp(a, z1 + 0.1, h, dr))); wrap(S === 'split' ? 0.28 : 0.46, h, dr, 'lens');
  if (h > 0.08) for (const z of [0.3, 0.62]) { const x = lerp(a + 0.06, z1, z), y = yl + dr * z; on('front', 'satin', disc(x, y, h * 0.30)); on('front', 'white', disc(x, y, h * 0.20)); } // линзы
  on('front', 'white', poly([[a + 0.05, yl + h * 0.36], [z1 + 0.05, yl + h * 0.52 + dr]], false), 0.013); if (S === 'mesh' || S === 'wide') on('front', 'white', poly([[a + 0.04, yl - h * 0.36], [z1 * 0.9, yl - h * 0.2 + dr]], false), 0.010); on('side', 'white', poly([[D.L / 2, yl + h * 0.45 + dr * 0.6], [D.L / 2 - 0.30, yl + h * 0.54 + dr + 0.04]], false), 0.012); // ходовые огни
  on('front', 'rubber', (g) => g.rect(0, 0, 1.1, D.sill + 0.035)); on('front', 'chrome', disc(0, yl - (S === 'none' || S === 'light' ? -0.02 : 0.0), 0.045)); on('front', 'satin', disc(0, yl - (S === 'none' || S === 'light' ? -0.02 : 0.0), 0.032));
  const py = S === 'bars' ? 0.56 : S === 'split' ? 0.40 : D.sill + 0.17; on('front', 'plate', rr(-0.1, py, 0.26, py + 0.112, 0.006)); on('front', 'seam', rr(-0.1, py, 0.26, py + 0.112, 0.006), 0.006); digits('front', py);

  // корма
  const yt = belt(-D.L / 2 + 0.15) - 0.07, T = D.tail, edge = HW * 1.02; on('rear', 'rubber', (g) => g.rect(0, 0, 1.1, D.sill + (D.clad ? 0.26 : 0.12)));
  if (T === 'bar') { on('rear', 'gloss', rr(-0.2, yt - 0.045, edge, yt + 0.045, 0.02)); on('rear', 'red', rr(-0.2, yt - 0.016, edge, yt + 0.016, 0.01)); on('rear', 'hot', poly([[0.52, yt + 0.045], [0.60, yt - 0.10], [edge, yt - 0.12], [edge, yt + 0.06]])); on('rear', 'seam', poly([[0.66, yt + 0.04], [0.70, yt - 0.10]], false), 0.014); }
  if (T === 'wide') { on('rear', 'red', poly([[0.44, yt + 0.05], [0.50, yt - 0.06], [edge, yt - 0.09], [edge, yt + 0.07]])); on('rear', 'hot', poly([[0.47, yt + 0.02], [edge, yt + 0.03]], false), 0.018); on('rear', 'chrome', poly([[0, yt + 0.01], [0.44, yt + 0.01]], false), 0.014); }
  if (T === 'block') { const q = S === 'bars' ? 0.15 : 0.10; on('rear', 'red', rr(0.62, yt - q, edge + 0.1, yt + q * 0.8, 0.02)); on('rear', 'hot', rr(0.66, yt + q * 0.2, edge + 0.1, yt + q * 0.6, 0.01)); on('rear', 'white', rr(0.66, yt - q * 0.75, 0.80, yt - q * 0.35, 0.01)); on('rear', 'amber', rr(0.81, yt - q * 0.75, edge, yt - q * 0.35, 0.01)); }
  if (T === 'thin') { on('rear', 'gloss', rr(-0.2, yt - 0.05, edge, yt + 0.06, 0.02)); on('rear', 'hot', rr(-0.2, yt + 0.02, edge, yt + 0.036, 0.008)); on('rear', 'red', poly([[0.56, yt + 0.02], [0.62, yt - 0.045], [edge, yt - 0.045], [edge, yt + 0.02]])); }
  if (T === 'post') { on('rear', 'red', rr(HW * 0.88, 0.86, edge + 0.1, 1.34, 0.02)); on('rear', 'hot', rr(HW * 0.90, 1.14, edge, 1.30, 0.01)); on('rear', 'white', rr(HW * 0.90, 0.99, edge, 1.07, 0.01)); on('side', 'red', rr(-D.L / 2 - 0.1, 0.86, -D.L / 2 + 0.10, 1.34, 0.02)); } else on('side', 'red', poly([[-D.L / 2 - 0.05, yt - 0.07], [-D.L / 2 - 0.05, yt + 0.05], [-D.L / 2 + 0.34, yt + 0.055], [-D.L / 2 + 0.22, yt - 0.05]]));
  const ry = D.back > -1.4 && S !== 'none' ? 0.44 : 0.74; if (ry > 0.7) on('rear', 'seam', rr(-0.1, ry - 0.03, 0.31, ry + 0.155, 0.02)); on('rear', 'plate', rr(-0.1, ry, 0.26, ry + 0.112, 0.006)); digits('rear', ry); on('rear', 'chrome', disc(0, yt + (T === 'bar' || T === 'thin' ? 0.10 : 0.01), 0.04)); on('rear', 'red', rr(HW * 0.72, D.sill + 0.16, HW * 0.92, D.sill + 0.195, 0.008)); on('rear', 'satin', poly([[0, D.sill + 0.06], [0.60, D.sill + 0.06], [0.72, D.sill + 0.13]], false), 0.016);
  if (D.back < -1.4) on('rear', 'hot', rr(-0.1, top(D.back + 0.02) - 0.045, 0.20, top(D.back + 0.02) - 0.03, 0.006)); // верхний стоп-сигнал
  function digits(v, y) { for (let z = 0.03; z < 0.24; z += 0.052) on(v, 'seam', rr(z, y + 0.026, z + 0.032, y + 0.086, 0.006), 0.011); }
  const tex = (g, c) => { const t = new THREE.CanvasTexture(g.canvas); t.flipY = false; t.anisotropy = 4; if (c) t.colorSpace = THREE.SRGBColorSpace; return t; }; return [tex(A, true), tex(B, false)];
}

// ---------------------------------------------------------------- форма
const strip = (g) => { const q = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(q.attributes)) if (k !== 'position' && k !== 'normal') q.deleteAttribute(k); return q; };
const box = (w, h, d, x, y, z, r = 0) => (r ? new RoundedBoxGeometry(w, h, d, 2, r) : new THREE.BoxGeometry(w, h, d)).translate(x, y, z);
const sides = (f) => [1, -1].flatMap(f);
/** Деталь без рисунка: rest.y говорит шейдеру, из чего она. */
const PLAIN = { black: -9, metal: -8, body: -7 };

/** Кузов: сечения с шагом step, у торцов чаще. */
function shell(K, step) {
  const { D, top, belt, width, rail } = K, E = D.L / 2, xs = [], HW = D.W / 2, xf = E - D.fo, xr = xf - D.wb, arch = D.R + 0.05;
  for (let x = -E; x < E - 1e-6;) { xs.push(x); const near = Math.min(E - Math.abs(x), 9), steep = Math.abs(top(x + 0.03) - top(x)) / 0.03; x += clamp(Math.min(step, near < 0.3 ? step * 0.55 : step, step * 1.1 / (0.55 + steep * 0.8)), 0.03, E - x > 0.03 ? E - x : 0.03); } xs.push(E);
  const fine = step < 0.2, U = fine ? [0.33, 0.66, 1] : [1], NZ = [0.965, 0.90, 0.72, 0.40, 0], half = (x) => {
    const w = width(x), b = belt(x), t = top(x), [zr, yr] = rail(x), l = D.sill, mid = (l + b) / 2, side = [[w * 0.93, l], [w * 0.975, l + 0.05], [w * 0.985, l + 0.13], [w * 0.972, lerp(l, b, 0.42)], [w * 0.985, lerp(l, b, 0.66)], [w, b - 0.13], [w * 0.992, b - 0.085], [w * 0.985, b - 0.03], [w * 0.965, b]];
    for (const q of side) for (const a of [xf, xr]) { const d = Math.hypot(x - a, (q[1] - D.R) * 0.95); q[0] += 0.022 * smooth(arch + 0.17, arch + 0.02, d) + 0.018 * Math.exp(-(((x - a) / 0.5) ** 2)) * smooth(l, b, q[1]); } // арки и плечи над колёсами
    const S = side.at(-1), up = U.map((k) => [lerp(S[0] - 0.02, zr, k), lerp(b + 0.006, yr, k)]), crown = t - yr; for (const k of NZ) up.push([zr * k, t - crown * k ** 5]); return { side, up, mid };
  };
  const pos = [], idx = [], rest = [], bend = (x, y, z) => { const e = smooth(E - 0.6, E, Math.abs(x)), w = Math.abs(z) / HW; return x - Math.sign(x) * e * ((x > 0 ? 0.17 : 0.10) * w ** 2.6 + (x > 0 ? 0.07 : 0.05) * clamp((y - 0.48) / 0.4, -0.5, 1.6) ** 2); };
  const put = (x, y, z) => { pos.push(bend(x, y, z), y, z); return pos.length / 3 - 1; }, rows = xs.map((x) => { const { side, up } = half(x), h = [...side, ...up], r = h.map(([z, y]) => put(x, y, z)); for (let i = h.length - 2; i >= 0; i--) r.push(put(x, h[i][1], -h[i][0])); return { r, side, up, x }; }), n = rows[0].r.length;
  for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < n - 1; j++) { const a = rows[i].r[j], b = rows[i + 1].r[j], c = rows[i].r[j + 1], d = rows[i + 1].r[j + 1]; idx.push(a, b, c, c, b, d); }
  for (const [row, s] of [[rows.at(-1), 1], [rows[0], -1]]) { // торец: сетка между бортами, верхний ряд — кромка капота или крышки
    const { side, up, x, r } = row, m = side.length, full = [side.at(-1), ...up], cols = full.map(([z]) => z / full[0][0]), C = [...cols, ...cols.slice(0, -1).reverse().map((v) => -v)], Y = [...full, ...full.slice(0, -1).reverse()].map(([, y]) => y), N = C.length, G = [];
    for (let i = 0; i < m; i++) G.push(C.map((c, k) => (k === 0 ? r[i] : k === N - 1 ? r[n - 1 - i] : i === m - 1 ? r[m - 1 + k] : put(x + s * 0.025 * (1 - Math.abs(c) ** 3), side[i][1] + (Y[k] - side.at(-1)[1]) * (i / (m - 1)) ** 2, side[i][0] * c))));
    for (let i = 0; i < m - 1; i++) for (let k = 0; k < N - 1; k++) { const [a, b, c, d] = [G[i][k], G[i][k + 1], G[i + 1][k], G[i + 1][k + 1]]; s > 0 ? idx.push(a, b, c, b, d, c) : idx.push(a, c, b, b, c, d); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); const q = g.toNonIndexed(); q.setAttribute('rest', q.attributes.position.clone()); q.setAttribute('restN', q.attributes.normal.clone()); return q;
}
/** Деталь одного материала к кузову. */
const plain = (g, kind) => { const q = strip(g), n = q.attributes.position.count, r = new Float32Array(n * 3); for (let i = 0; i < n; i++) r[i * 3 + 1] = PLAIN[kind]; q.setAttribute('rest', new THREE.BufferAttribute(r, 3)); q.setAttribute('restN', q.attributes.normal.clone()); return q; };
const join = (list) => { const g = mergeGeometries(list); g.computeBoundingSphere(); return g; };

/** Все размеры и модели одной машины. */
export function carModel(id) {
  const D = DRAFTS[id], K = { id, D, L: D.L, W: D.W, H: D.H, R: D.R, mass: D.mass }, E = D.L / 2, HW = D.W / 2, xf = E - D.fo, xr = xf - D.wb; K.top = spline(D.top); K.belt = spline(D.belt);
  const bluff = D.back < -1.5; K.width = spline([[E, HW * 0.84], [E - 0.18, HW * 0.925], [E - 0.6, HW * 0.98], [0, HW], [-E + 0.7, HW * 0.985], [-E + 0.16, HW * (bluff ? 0.95 : 0.925)], [-E, HW * (bluff ? 0.90 : 0.86)]]);
  K.rail = (x) => { const w = K.width(x), b = K.belt(x), t = K.top(x), h = t - b, crown = Math.min(0.065, h * 0.55); return [w * 0.955 - 0.02 - Math.max(0, h - 0.09) * (D.H > 1.8 ? 0.20 : 0.36), t - crown]; };
  const track = HW - 0.135, tw = D.H > 1.6 ? 0.235 : 0.21; K.wheels = [[xf, D.R, track], [xf, D.R, -track], [xr, D.R, track], [xr, D.R, -track]];
  const side = (x, y) => K.width(x) * 0.985 + 0.022, [d0, d1, d2] = D.doors, yb = K.belt(d1), ys = (D.sill + yb) / 2, hs = yb - D.sill - 0.1, my = K.belt(d0) + 0.08, mx = d0 - 0.10, mz = K.width(mx) + 0.10;
  const torus = (x, s) => { const g = new THREE.TorusGeometry(D.R + 0.052, D.clad ? 0.018 : 0.011, 5, 26, 3.5).rotateZ(-0.18).translate(x, D.R, s * (HW - 0.006)), p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) - s * (HW - side(p.getX(i)) + 0.012)); return g; };
  const under = [plain(box(D.L - 0.5, 0.05, D.W - 0.42, 0, D.sill + 0.035, 0), 'black'), ...sides((s) => [xf, xr].map((x) => plain(box(D.R * 2 + 0.24, D.R * 1.5, 0.03, x, D.R + 0.16, s * (HW - 0.36)), 'black'))), ...sides((s) => [xf, xr].map((x) => plain(torus(x, s), D.clad ? 'black' : 'body'))), ...[xf, xr].map((x) => plain(box(D.R * 2 + 0.3, 0.03, D.W - 0.16, x, Math.min(K.belt(x) - 0.07, D.R * 2 + 0.17), 0), 'black'))];
  const mirror = sides((s) => [plain(box(0.13, 0.145, 0.19, mx, my + 0.045, s * mz, 0.045), 'body'), plain(box(0.01, 0.11, 0.155, mx - 0.063, my + 0.047, s * mz), 'metal'), plain(box(0.07, 0.035, 0.12, mx + 0.01, my - 0.015, s * (mz - 0.11)), 'black')]);
  const extra = [...[0.24, -0.34].map((z) => { const g = box(0.014, 0.014, 0.56, 0, 0, 0), x = D.cowl - 0.05; return plain(g.rotateY(0.10).translate(x, K.top(x) + 0.018, z), 'black'); }), plain(new THREE.ConeGeometry(0.035, 0.13, 6).scale(2.2, 1, 0.5).rotateZ(0.5).translate(Math.max(D.back + 0.14, -1.9), K.top(Math.max(D.back + 0.14, -1.9)) + 0.045, 0), 'body')];
  if (D.rails) extra.push(...sides((s) => plain(box(D.roof - D.back - 0.30, 0.028, 0.03, (D.roof + D.back) / 2 - 0.05, D.H + 0.005, s * (K.rail(-0.4)[0] - 0.06), 0.012), 'metal'))); if (D.back < -1.5) extra.push(plain(box(0.20, 0.03, K.rail(D.back)[0] * 1.86, D.back - 0.03, K.top(D.back + 0.08) - 0.008, 0, 0.012), 'body')); // козырёк над задним стеклом
  if (!D.sky && !D.two) extra.push(...(D.face === 'bars' || D.face === 'split' ? sides((s) => plain(new THREE.CylinderGeometry(0.035, 0.035, 0.12, 12).rotateZ(Math.PI / 2).translate(-E + 0.12, D.sill + 0.07, s * 0.52), 'metal')) : [plain(new THREE.CylinderGeometry(0.03, 0.03, 0.12, 10).rotateZ(Math.PI / 2).translate(-E + 0.13, D.sill + 0.05, 0.5), 'metal')]));
  K.paint = join([shell(K, 0.115), ...under, ...mirror, ...extra]); const tyre = (x, z) => plain(new THREE.CylinderGeometry(D.R, D.R, tw, 14).rotateX(Math.PI / 2).translate(x, D.R, z), 'black'), disk = (x, z) => plain(new THREE.CircleGeometry(D.R * 0.68, 12).rotateY(z < 0 ? Math.PI : 0).translate(x, D.R, z + Math.sign(z) * (tw / 2 + 0.006)), 'metal');
  K.far = join([shell(K, 0.42), ...K.wheels.flatMap(([x, , z]) => [tyre(x, z), disk(x, z)]), ...sides((s) => plain(box(0.12, 0.13, 0.18, mx, my + 0.045, s * mz), 'body'))]); K.wheel = wheel(D.R, tw, D.rim); K.cabin = cabin(K);
  K.skin = draw(K); const hood = [D.cowl + 0.05, E - 0.16, K.width(E - 0.5) * 0.84, K.top(D.cowl) + 0.06], boot = [D.back > -1.4 ? D.deck - 0.06 : D.back - 0.02, D.back > -1.4 ? 0.68 : 0.58, HW * (D.back > -1.4 ? 0.72 : 0.83), 0];
  K.uni = { uAxle: { value: new THREE.Vector4(xf, xr, D.R, D.R + 0.05) }, uDim: { value: new THREE.Vector4(D.L, D.W, D.H, D.sill) }, uDoor: { value: new THREE.Vector4(d0, d1, d2, yb + 0.008) }, uHood: { value: new THREE.Vector4(...hood) }, uBoot: { value: new THREE.Vector4(...boot) }, uInk: { value: K.skin[0] }, uKind: { value: K.skin[1] } };
  const bt = D.back > -1.4, bx = bt ? (-E + D.deck) / 2 : -E + 0.14, by = bt ? K.top(-E + 0.3) : (0.6 + K.top(D.back)) / 2;
  K.panels = [null, ...[[d0, d1], [d1, d2]].flatMap(([a, b]) => [1, -1].map((s) => ({ c: [(a + b) / 2, ys, s * (HW - 0.05)], s: [Math.abs(a - b), hs, 0.07], out: [0, 0.3, s] }))), { c: [(hood[0] + hood[1]) / 2, K.top((hood[0] + hood[1]) / 2) - 0.02, 0], s: [hood[1] - hood[0], 0.05, hood[2] * 2], out: [-0.3, 1, 0] }, { c: [bx, by, 0], s: bt ? [0.5, 0.06, HW * 1.44] : [0.12, K.top(D.back) - 0.66, HW * 1.6], out: bt ? [0.3, 1, 0] : [-1, 0.4, 0] }];
  K.dims = { belt: yb, top: D.H, sill: D.sill, cab: [(D.cowl - 0.35 + D.back + 0.1) / 2, (D.cowl - 0.35 - D.back - 0.1) / 2, K.rail(-0.3)[0] - 0.04] }; return K;
}

/** Покрасить набор деталей вершинным цветом и слить в один меш. */
const tinted = (parts) => mergeGeometries(parts.map(([q, hex]) => { const e = strip(q), n = e.attributes.position.count, c = new THREE.Color(hex), a = new Float32Array(n * 3); for (let i = 0; i < n; i++) c.toArray(a, i * 3); e.setAttribute('color', new THREE.BufferAttribute(a, 3)); return e; }));
const lathe = (pts, n) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), n);

/** Салон и мотор: видны, когда вылетят стёкла, двери и капот. */
function cabin(K) {
  const { D } = K, f = D.sill + 0.12, [d0, d1, d2] = D.doors, hw = D.W / 2 - 0.16, seat = D.H > 1.8 ? 0x3a2f28 : D.sky ? 0xb9b7b2 : 0x232426, dark = 0x131416, top = D.H - f - 0.16, tube = (r, t, x, y, z, rx = 0, ry = 0) => new THREE.TorusGeometry(r, t, 6, 20).rotateX(rx).rotateY(ry).translate(x, y, z);
  const chair = (x, z, w = 0.50) => [[box(0.50, 0.15, w, x, f + 0.27, z, 0.05), seat], [box(0.14, 0.60, w - 0.02, x - 0.27, f + 0.60, z, 0.05), seat], [box(0.09, 0.18, w > 1 ? w * 0.9 : 0.24, x - 0.30, f + Math.min(1.0, top), z, 0.04), seat], [box(0.42, 0.2, w * 0.85, x, f + 0.1, z), 0x2b2d30]];
  const P = [[box(d0 - d2 + 0.7, 0.03, hw * 2, (d0 + d2) / 2, f, 0), 0x1d1c1b], ...sides((s) => chair((d0 + d1) / 2 - 0.08, s * hw * 0.52)), ...chair(d2 + 0.42, 0, hw * 1.7), [box(0.36, 0.22, hw * 1.9, d0 - 0.06, K.belt(d0) - 0.13, 0, 0.05), dark], [box(0.02, 0.15, 0.62, d0 - 0.26, K.belt(d0) + 0.02, 0.2, 0.01), 0x05070a], [tube(0.18, 0.015, d0 - 0.38, K.belt(d0) - 0.02, hw * 0.52, 0, Math.PI / 2 - 0.35), dark], [box(0.8, 0.22, 0.20, d1 + 0.45, f + 0.12, 0, 0.04), dark]];
  const hx = (D.cowl + D.L / 2) / 2 - 0.05, hy = K.top(hx); if (D.sky || D.two) P.push([box(0.7, 0.24, 0.9, hx, hy - 0.24, 0, 0.05), 0x2c2f33]); else P.push([box(0.55, 0.30, 0.56, hx, hy - 0.34, 0.02), 0x54575a], [box(0.50, 0.07, 0.46, hx, hy - 0.15, 0.02, 0.03), 0x16181a], [box(0.24, 0.20, 0.18, hx - 0.15, hy - 0.22, -0.48), 0x101113], [tube(0.05, 0.035, hx + 0.1, hy - 0.2, 0.42, 1.2), 0x1b1d20]);
  P.push([box(0.05, 0.42, D.W * 0.36 * 2, D.L / 2 - 0.3, hy - 0.42, 0), 0x17191b]); if (D.back < -1.4) P.push([box(0.66, 0.03, hw * 1.7, D.back + 0.30, K.belt(D.back) - 0.28, 0), 0x1b1b1c]); return tinted(P);
}

/** Колесо вокруг начала координат, ось — z, лицом к +z: шина, литой диск, тормозной диск. style — рисунок диска. */
function wheel(R, w, style) {
  const h = w / 2, r = R * 0.70, al = [0x9da1a4, 0x8b9093, 0x3b3e41, 0xa7abad][style], n = [5, 7, 6, 10][style], P = [
    [lathe([[r - 0.012, -h * 0.86], [r + 0.01, -h], [R - 0.045, -h * 1.02], [R - 0.012, -h * 0.84], [R, -h * 0.55], [R, h * 0.55], [R - 0.012, h * 0.84], [R - 0.045, h * 1.02], [r + 0.01, h], [r - 0.012, h * 0.86]], 32).rotateX(Math.PI / 2), 0x121214],
    [lathe([[r - 0.035, h * 0.15], [r - 0.028, h * 0.72], [r - 0.006, h * 0.93], [r + 0.006, h * 0.97]], 32).rotateX(Math.PI / 2), al], [lathe([[0, -h * 0.1], [r - 0.035, -h * 0.1], [r - 0.035, h * 0.2]], 20).rotateX(Math.PI / 2), 0x0d0d0e],
    [new THREE.CylinderGeometry(R * 0.44, R * 0.44, 0.02, 24).rotateX(Math.PI / 2).translate(0, 0, h * 0.12), 0x77797a], [box(R * 0.16, R * 0.36, 0.06, R * 0.36, 0, h * 0.14, 0.015), 0x8a1512],
    [lathe([[0, h * 0.74], [R * 0.10, h * 0.72], [R * 0.17, h * 0.58], [R * 0.17, h * 0.3]], 16).rotateX(Math.PI / 2), al], [new THREE.CylinderGeometry(R * 0.075, R * 0.075, 0.01, 12).rotateX(Math.PI / 2).translate(0, 0, h * 0.77), 0x1a1c1e]];
  const spoke = (a, w0, w1, twist) => { const g = new THREE.BoxGeometry(r - R * 0.10, 1, 0.032, 3, 1, 1), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const t = clamp(p.getX(i) / (r - R * 0.10) + 0.5, 0, 1); p.setXYZ(i, R * 0.10 + t * (r - R * 0.10) - 0.012, p.getY(i) * lerp(w0, w1, t) + twist * t * t, p.getZ(i) + h * lerp(0.58, 0.80, t ** 0.7)); } g.computeVertexNormals(); return g.rotateZ(a); };
  for (let i = 0; i < n; i++) { const a = (i / n) * 6.2832; if (style === 0) for (const s of [1, -1]) P.push([spoke(a + s * 0.17, 0.030, 0.026, s * 0.018), al]); else P.push([spoke(a, style === 2 ? 0.055 : 0.032, style === 2 ? 0.085 : style === 3 ? 0.075 : 0.045, style === 3 ? 0.045 : 0), al]); } return tinted(P);
}

// ---------------------------------------------------------------- вмятины
/** Вмятина: вершины в радиусе r уходят вдоль dir, грани получают ломаные нормали. */
export function dent(g, c, dir, r, depth) {
  const p = g.attributes.position, n = g.attributes.normal, hit = new Uint8Array(p.count); let any = false;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), d = Math.hypot(x - c[0], y - c[1], z - c[2]) / r; if (d >= 1) continue;
    const q = (k) => hash(Math.round(x * 90) + k, Math.round(y * 90), Math.round(z * 90)) - 0.5; // одинаково для слипшихся вершин
    const k = (1 - d * d) ** 2 * depth, j = k * 0.55;
    p.setXYZ(i, x + dir[0] * k + q(1) * j, Math.max(0.15, y + dir[1] * k + q(2) * j), z + dir[2] * k + q(3) * j); hit[i] = 1; any = true;
  }
  if (any) refacet(p, n, hit);
}

/** Перекосить весь кузов складками: k — сила, seed — рисунок. */
export function warp(g, k, seed) {
  const p = g.attributes.position, n = g.attributes.normal, hit = new Uint8Array(p.count).fill(1), S = Math.sin;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), w = k * clamp((y - 0.25) * 1.6, 0.15, 1); p.setXYZ(i, x + w * 0.5 * S(y * 5.1 + z * 3.3 + seed), Math.max(0.15, y + w * 0.8 * S(x * 3.7 + z * 2.9 + seed * 1.7) + w * 0.35 * S(x * 11 + seed)), z + w * 0.7 * S(x * 4.3 + y * 6.1 + seed * 2.3)); }
  refacet(p, n, hit);
}

/** Смять крышу: всё выше пояса belt оседает. */
export function crush(g, k, belt = 0.95) {
  const p = g.attributes.position, n = g.attributes.normal, hit = new Uint8Array(p.count);
  for (let i = 0; i < p.count; i++) { const y = p.getY(i); if (y < belt) continue; const x = p.getX(i), z = p.getZ(i), q = hash(Math.round(x * 30), Math.round(z * 30)) - 0.5; p.setY(i, belt + (y - belt) * (1 - k) + q * 0.12 * k); hit[i] = 1; }
  refacet(p, n, hit);
}
function refacet(p, n, hit) {
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    if (!hit[i] && !hit[i + 1] && !hit[i + 2]) continue;
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1).sub(a); c.fromBufferAttribute(p, i + 2).sub(a); b.cross(c).normalize();
    for (let k = 0; k < 3; k++) n.setXYZ(i + k, lerp(n.getX(i + k), b.x, 0.75), lerp(n.getY(i + k), b.y, 0.75), lerp(n.getZ(i + k), b.z, 0.75));
  }
  p.needsUpdate = n.needsUpdate = true;
}

/** Эмаль под лаком и всё, что на развёртке. state: gone — какие панели оторваны, burn — насколько сгорела, bust — выбиты ли стёкла; only — рисовать одну панель. */
export function carPaint(K, color, tex, seed, state, only = 0) {
  const m = new THREE.MeshPhysicalMaterial({ color, roughness: 0.36, metalness: 0.12, clearcoat: 1, clearcoatRoughness: 0.05, side: THREE.DoubleSide });
  m.customProgramCacheKey = () => 'car27';
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, K.uni, { uAlbedo: { value: tex.albedo }, uSeed: { value: seed }, uGone: state.gone, uBurn: state.burn, uBust: state.bust, uOnly: { value: only } });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 rest, restN; varying vec3 vO, vRN;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvO=rest; vRN=restN;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 vO, vRN; uniform highp sampler2DArray uAlbedo; uniform sampler2D uInk, uKind; uniform vec4 uAxle, uDim, uDoor, uHood, uBoot; uniform float uSeed, uBurn; uniform int uGone, uOnly, uBust; float gDirt, gRough = -1.;
        ${GLSL}
        int part(vec3 p, vec3 n){ float az = abs(p.z); if (az > uDim.y*.5 - .14 && p.y > uDim.w + .1 && p.y < uDoor.w) { if (p.x < uDoor.x && p.x > uDoor.y) return p.z > 0. ? 1 : 2; if (p.x < uDoor.y && p.x > uDoor.z && length(p.xy - uAxle.yz) > uAxle.w + .05) return p.z > 0. ? 3 : 4; }
          if (n.y > .5 && p.x > uHood.x && p.x < uHood.y && az < uHood.z && p.y < uHood.w) return 5; if (p.x < uBoot.x && p.y > uBoot.y && az < uBoot.z) return 6; return 0; }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 q = (abs(vO.z) > .55 ? vO.xy : vO.xz) + uSeed; float n1 = texture(uAlbedo, vec3(q*.9, 0.)).g, n2 = texture(uAlbedo, vec3(q*3.1, 1.)).g;
        if (vO.y < -6.5) { if (uOnly > 0) discard; if (vO.y < -8.5) { diffuseColor.rgb = vec3(.012); gRough = .82; } else if (vO.y < -7.5) { diffuseColor.rgb = vec3(.42,.43,.44); gRough = .3; } gDirt = .12; }
        else {
          vec3 rn = normalize(vRN); int face, pt = part(vO, rn); if (uOnly > 0) { if (pt != uOnly) discard; } else if (pt > 0 && ((uGone >> pt) & 1) == 1) discard;
          float arch = min(length(vO.xy - uAxle.xz), length(vO.xy - uAxle.yz)); if (abs(vO.z) > uDim.y*.5 - .34 && arch < uAxle.w && vO.y < uAxle.z*2. + .2) discard;
          vec2 uv = leaf(vO, rn, face); vec3 k = texture(uKind, uv).rgb; if (k.b > .5 && uBust > 0) discard;
          diffuseColor.rgb = mix(diffuseColor.rgb, texture(uInk, uv).rgb, k.r); gRough = k.r > .5 ? k.g : -1.;
          gDirt = clamp(smoothstep(uDim.w + .42, uDim.w - .02, vO.y)*(.25 + 1.3*(n1 - .38)) + smoothstep(uAxle.w + .09, uAxle.w, arch)*.28 + .05*n2, 0., .8)*(1. - .6*k.r*step(k.g, .2));
        }
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.19,.165,.13), gDirt*.62);
        if (uBurn > 0.) { float e = smoothstep(0., .35, uBurn*1.35 - n1*.55); vec3 ash = mix(vec3(.030,.027,.025), mix(vec3(.17,.085,.045), vec3(.25,.235,.22), smoothstep(.50,.66,n2)), smoothstep(.36,.62,n1)*smoothstep(.5,1.,uBurn)); diffuseColor.rgb = mix(diffuseColor.rgb, ash, e); gDirt = max(gDirt, e); gRough = mix(gRough, -1., step(.5, e)); }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif (gRough >= 0.) roughnessFactor = gRough; roughnessFactor = mix(roughnessFactor, .95, gDirt);')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat *= (1. - gDirt*.9)*(gRough > .5 ? 0. : 1.); material.clearcoatRoughness = mix(material.clearcoatRoughness, .6, gDirt*.5);');
  };
  return pocked(m, 1);
}
