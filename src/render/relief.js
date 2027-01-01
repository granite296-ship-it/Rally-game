// Рельеф вблизи: луч взгляда идёт по карте высот и упирается в настоящую точку поверхности (шов кирпича, камешек
// в бетоне), а второй короткий луч проверяет, не закрывает ли её от солнца соседний выступ. Дальше десятка метров
// этого не видно, там всё остаётся как было и ничего не стоит.
import { DEEP, L } from '../world/layers.js';

export const RELIEF = { value: 1 }; // 0 нет, 1 обычный, 2 глубокий

/** Выбор глубины по номеру слоя, для шейдера. */
export const deepOf = (names) => names.map((n) => `li==${L[n]}?${DEEP[n][0].toFixed(4)}:`).join('') + '0.';

/** Нужны uNormal (высота в .a) и uRelief. delve: p — точка в метрах, dir — сдвиг на метр глубины, D — глубина, k — повторов на метр. */
export const DELVE = /* glsl */`uniform float uRelief; float gSelf = 1.;
float hi(vec2 p, vec2 k, float id, float l){ return textureLod(uNormal, vec3(p*k, id), l).a; }
vec2 slant(vec2 d){ float l = length(d); return l < 5. ? d : l < 1e6 ? d*5./l : vec2(0.); } // на кромках производные врут
vec2 delve(vec2 p, vec2 dir, vec2 k, float id, float D, float l, out float top){
  float n = uRelief > 1.5 ? 16. : 9., s = 1./n, t = 0., h = hi(p, k, id, l), was = h; vec2 q = p;
  for (int i = 0; i < 16; i++) { if (1. - t <= h || float(i) >= n) break; t += s; was = h; q = p + dir*D*t; h = hi(q, k, id, l); }
  float a = h - (1. - t), b = (1. - t + s) - was; if (t > 0.) t -= s*clamp(a/max(a + b, 1e-4), 0., 1.);
  top = 1. - t; return p + dir*D*t; }
float shade1(vec2 p, vec2 sun, vec2 k, float id, float D, float l, float top){
  float m = 0.; for (int i = 1; i <= 4; i++) { float s = float(i)*.22*(1. - top + .12); m = max(m, (hi(p + sun*D*s, k, id, l) - top - s)/(.10 + .25*s)); }
  return 1. - .85*clamp(m, 0., 1.); }
`;
