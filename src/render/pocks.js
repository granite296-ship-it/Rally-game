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

/** Нужны varying vec3 vHome (точка стены в мире) и функция h2. Нормаль даёт вершина: из производных вблизи она дрожит. */
export const POCKS = /* glsl */`
uniform vec4 uHits[10]; uniform int uHitN;
// Сколько осколков пришлось на квадратный метр этой точки стены: крупных, средних, мелких.
// Они летят во все стороны шаром: вдвое дальше — вчетверо реже, вскользь — почти не цепляют. Крупные бывают только у бомб.
vec3 struck(vec3 n, float room){ vec3 a = vec3(0.);
  for (int i = 0; i < 16; i++) { if (i >= uHitN) break; vec3 d = uHits[i].xyz - vHome; float l = max(1., length(d)), N = uHits[i].w, k = N*max(0., dot(n, d)/l)/(12.57*l*l)*(1. - smoothstep(30., 70., l));
    a += k*vec3(.045*smoothstep(1500., 9000., N), .22, .9); }
  return a*room; }
// рваные выбоины трёх размеров: от ореха до таза. a — сколько их на квадратный метр. >0 — внутри, растёт вглубь
float pocks(vec2 u, vec3 a){ float m = -1., pw = fwidth(u.x) + fwidth(u.y);
  for (int s = 0; s < 3; s++) { float z = s == 0 ? 1.25 : s == 1 ? 3.1 : 8.3, px = pw*z, k = min(s == 0 ? .38 : .5, a[s]/(z*z)); if (px > .9 || k < .0005) continue; vec2 g = u*z + float(s)*3.7, c0 = floor(g);
    for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) { vec2 c = c0 + vec2(i, j); float h = h2(c + 31.7 + float(s)*9.); if (h > k) continue;
      vec2 d = g - c - .15 - .7*vec2(h2(c + 1.9), h2(c + 6.3)); float r = .10 + .32*pow(h2(c + 3.3), 2.2), t = h2(c + 8.9)*6.28, w = atan(d.y, d.x), e = length(d)/(r*(1. + .24*sin(w*3. + t) + .17*sin(w*5. + t*2.3) + .12*sin(w*11. + t*5.1)));
      m = max(m, (1. - e)*r*(s == 0 ? .8 : s == 1 ? .32 : .12)); } }
  return m; }
`;

/** Тот же рисунок на любом другом материале: ларьки, гаражи, машины, дома окраины. metal — 1: пробоины с блестящим краем. */
export function pocked(mat, metal = 0) {
  const old = mat.onBeforeCompile, key = mat.customProgramCacheKey();
  mat.onBeforeCompile = function (sh, r) {
    old?.call(this, sh, r); sh.uniforms.uHits = HITS.at; sh.uniforms.uHitN = HITS.n;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vHome, vOwn, vHn;').replace('#include <project_vertex>', `#include <project_vertex>
      { vec4 hp = vec4(transformed, 1.); vec3 hn = normal;
      #ifdef USE_INSTANCING
        hp = instanceMatrix*hp; hn = mat3(instanceMatrix)*hn;
      #endif
      vHome = (modelMatrix*hp).xyz; vOwn = position; vHn = mat3(modelMatrix)*hn; }`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vHome, vOwn, vHn;
      float hPk(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }${POCKS.replaceAll('h2(', 'hPk(')}`)
      .replace('#include <alphamap_fragment>', `#include <alphamap_fragment>
      if (uHitN > 0) { vec3 hurt = struck(normalize(vHn)*(gl_FrontFacing ? 1. : -1.), 1.); if (hurt.z > .02) {
        vec3 on = abs(cross(dFdx(vOwn), dFdy(vOwn))); vec2 pu = on.y > on.x && on.y > on.z ? vOwn.xz : on.x > on.z ? vOwn.zy : vOwn.xy;
        float q = pocks(pu, hurt), fq = fwidth(q) + 1e-5, in1 = smoothstep(-fq, fq, q), deep = smoothstep(.006, .03, q);
        diffuseColor.rgb = mix(diffuseColor.rgb, ${metal ? 'mix(vec3(.5,.49,.47), vec3(.02), deep)' : 'mix(diffuseColor.rgb*1.25 + .03, diffuseColor.rgb*.38, deep)'}, in1); } }`);
  };
  mat.customProgramCacheKey = () => `${key}|pock${metal}`;
  return mat;
}
