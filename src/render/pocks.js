// Следы осколков на стенах. Ничего не хранится: выбоины рисует видеочип по списку последних бомб, поэтому посечённый квартал стоит столько же, сколько целый.
// Место выбоин привязано к стене, а не к миру: упавший кусок уносит свои с собой.

import * as THREE from 'three';

/** Взрывы, осколки которых видны на стенах: место в мире и сколько тяжёлых осколков. */
const MAX = 16;
export const HITS = { at: { value: Array.from({ length: MAX }, () => new THREE.Vector4()) }, n: { value: 0 },
  add(x, y, z, N) {
    const A = this.at.value, n = this.n.value; let best = -1, m = n < MAX ? 4 : 1e9; for (let i = 0; i < n; i++) { const d = Math.hypot(A[i].x - x, A[i].y - y, A[i].z - z); if (d < m) { m = d; best = i; } }
    if (best >= 0) A[best].w = Math.min(60000, A[best].w + N * (m < 4 ? 1 : 0.3)); else A[this.n.value++].set(x, y, z, N); // места кончились — новые следы прибавятся к ближайшим
  },
  clear() { this.n.value = 0; } };

/** Скол: рваный многоугольник из пяти граней, повёрнутый и вытянутый по-своему. d — точка от середины, c — номер скола, r — размер; 1 на краю, меньше внутри. */
export const SHARD = /* glsl */`
float pN(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3. - 2.*f); return mix(mix(h2(i), h2(i + vec2(1., 0.)), f.x), mix(h2(i + vec2(0., 1.)), h2(i + vec2(1., 1.)), f.x), f.y); }
vec2 rough(vec2 g){ vec2 w = vec2(pN(g*7.3), pN(g*7.3 + 19.)) - .5; return w + .55*(vec2(pN(g*19. + 5.), pN(g*19. + 41.)) - .5); } // край крошится, а не режется
float shard(vec2 d, vec2 c, float r, float kind, out float cr){ float t = h2(c + 8.9)*6.283, co = cos(t), si = sin(t), e = 0.; cr = 9.;
  vec2 q = vec2(co*d.x + si*d.y, co*d.y - si*d.x); q *= kind > .84 ? vec2(.55, 2.3) : vec2(1. - .25*kind, 1. + .5*kind); float l = length(q); // длинная царапина или лоскут
  for (int v = 0; v < 5; v++) { float f = float(v), w = (f + .75*h2(c + 20.3 + f*2.7))*1.2566; vec2 n = vec2(cos(w), sin(w)); e = max(e, dot(q, n)/(.62 + .55*h2(c + 50.1 + f*3.1))); if (v < 3 && dot(q, n) > 0.) cr = min(cr, abs(q.x*n.y - q.y*n.x) + .010*l/r); }
  return mix(e, l, kind < .3 ? .55 : .12)/r; }
`;

/** Нужны varying vec3 vHome (точка стены в мире) и функция h2. Нормаль даёт вершина: из производных вблизи она дрожит. */
export const POCKS = /* glsl */`
uniform vec4 uHits[16]; uniform int uHitN;
// Сколько осколков пришлось на квадратный метр этой точки стены: крупных, средних, мелких.
// Они летят во все стороны шаром: вдвое дальше — вчетверо реже, вскользь — почти не цепляют. Крупные бывают только у бомб.
vec3 struck(vec3 n, float room){ vec3 a = vec3(0.);
  for (int i = 0; i < 16; i++) { if (i >= uHitN) break; vec3 d = uHits[i].xyz - vHome; float l = max(1., length(d)), N = uHits[i].w, k = N*max(0., dot(n, d)/l)/(12.57*l*l)*(1. - smoothstep(30., 70., l));
    a += k*vec3(.045*smoothstep(1500., 9000., N), .22, .9); }
  return a*room; }
// Выбоины трёх размеров: от ореха до таза. a — сколько их на квадратный метр. >0 — внутри, растёт вглубь.
float pocks(vec2 u, vec3 a){ float m = -1., pw = fwidth(u.x) + fwidth(u.y);
  for (int s = 0; s < 3; s++) { float z = s == 0 ? 1.25 : s == 1 ? 3.1 : 8.3, px = pw*z, k = min(s == 0 ? .38 : .5, a[s]/(z*z)); if (px > .9 || k < .0005) continue; vec2 g = u*z + float(s)*3.7, c0 = floor(g), wp = vec2(0.); bool near = false;
    for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) { vec2 c = c0 + vec2(i, j); float h = h2(c + 31.7 + float(s)*9.); if (h > k) continue;
      if (!near) { near = true; if (px < .2) wp = rough(g); }
      float kind = h2(c + 14.2), r = .09 + .27*pow(h2(c + 3.3), 2.), cr, e = shard(g - c - .2 - .6*vec2(h2(c + 1.9), h2(c + 6.3)) + wp*(.05 + r*.45), c, r, kind, cr);
      float pit = kind < .3 ? (1. - e)*(.75 + 1.1*smoothstep(.62, .2, e)) : kind < .62 ? min(1. - e, .22)*1.15 + .5*max(0., .42 - e) : (1. - e)*.8; // воронка, плоский скол с ямкой от самого осколка, обычная выбоина
      m = max(m, pit*r*(s == 0 ? .8 : s == 1 ? .32 : .12)); if (s < 2 && r > .2 && e > .9 && e < 1. + 1.3*h && cr < .016) m = max(m, .0012); } } // от крупных расходятся трещины
  return m; }
`;

/** Тот же рисунок на любом другом материале: ларьки, гаражи, машины, дома окраины. metal — 1: пробоины с блестящим краем. */
export function pocked(mat, metal = 0, own = true) { // own — у каждого из одинаковых предметов свой рисунок
  const old = mat.onBeforeCompile, key = mat.customProgramCacheKey();
  mat.onBeforeCompile = function (sh, r) {
    old?.call(this, sh, r); sh.uniforms.uHits = HITS.at; sh.uniforms.uHitN = HITS.n;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vHome, vOwn, vHn; flat varying float vNo;').replace('#include <project_vertex>', `#include <project_vertex>
      { vec4 hp = vec4(transformed, 1.); vec3 hn = normal; vNo = 0.;
      #ifdef USE_INSTANCING
        ${own ? 'vNo = mod(float(gl_InstanceID), 173.);' : ''}
        hp = instanceMatrix*hp; hn = mat3(instanceMatrix)*hn;
      #endif
      vHome = (modelMatrix*hp).xyz; vOwn = position; vHn = mat3(modelMatrix)*hn; }`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vHome, vOwn, vHn; flat varying float vNo;
      float hPk(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }${(SHARD + POCKS).replaceAll('h2(', 'hPk(')}`)
      .replace('#include <alphamap_fragment>', `#include <alphamap_fragment>
      if (uHitN > 0) { vec3 hurt = struck(normalize(vHn)*(gl_FrontFacing ? 1. : -1.), 1.); if (hurt.z > .02) {
        vec3 on = abs(cross(dFdx(vOwn), dFdy(vOwn))); vec2 pu = on.y > on.x && on.y > on.z ? vOwn.xz : on.x > on.z ? vOwn.zy : vOwn.xy; pu += vNo*vec2(7.3, 3.1) + (on.y > on.x && on.y > on.z ? 11. : on.x > on.z ? 37. : 0.);
        float q = pocks(pu, hurt), fq = fwidth(q) + 1e-5, in1 = smoothstep(-fq, fq, q), deep = smoothstep(.006, .03, q);
        diffuseColor.rgb = mix(diffuseColor.rgb, ${metal ? 'mix(vec3(.5,.49,.47), vec3(.02), deep)' : 'mix(diffuseColor.rgb*1.25 + .03, diffuseColor.rgb*.38, deep)'}, in1); } }`);
  };
  mat.customProgramCacheKey = () => `${key}|pock${metal}`;
  return mat;
}
