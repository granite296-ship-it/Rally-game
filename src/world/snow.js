// Объёмный снег. Вокруг игрока лежит настоящая поверхность: сугробы на газонах, валы вдоль дорожек, тропы от ног и гусениц.
// Глубина хранится в карте «плитка за плиткой» и помнит всё, что с ней сделали: продавили, сдули, растопили.
// Вдали снег остаётся рисунком земли, а выжженные взрывом места видны и там — для них есть грубая карта на весь город.

import * as THREE from 'three';
import { MOOD } from '../render/mood.js';
import { SEARED, BURNS } from '../render/pocks.js';
import { SOLIDS } from './plan.js';
import { L, LAYERS } from './layers.js';
import { clamp, smoothstep, noise2 } from '../core/math.js';

const CELL = 0.1, CH = 64, SIDE = CH * CELL, FULL = 0.6, UNIT = 0.004, DEEP = 0.27, TH = 1024; // шаг карты, клеток в плитке, глубина при 255, шаг правок, глубина на газоне, сторона грубой карты
/** Сколько плиток в окне, радиус поверхности, шаг и размах ближней и дальней сеток. */
const LEVEL = [null, { n: 8, far: 20, a: [0.125, 14], b: [0.4, 40] }, { n: 16, far: 46, a: [0.125, 22], b: [0.5, 92] }];
const NEAR = SOLIDS.map(([x, z, hx, hz, a]) => ({ x, z, hx, hz, c: Math.cos(a), s: Math.sin(a), r: Math.hypot(hx, hz) + 2 }));

export class Snow {
  constructor({ scene, env, tex, span }) {
    Object.assign(this, { scene, env, tex, span }); this.level = 0; this.cuts = new Map(); this.jobs = []; this.eye = { value: new THREE.Vector3() }; this.thaw = new Uint8Array(TH * TH); this.at = { value: new THREE.Vector4() }; this.to = { value: 20 };
    const t = this.thawTex = new THREE.DataTexture(this.thaw, TH, TH, THREE.RedFormat); t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true; this.map = { value: null };
  }

  get on() { return this.level > 0 && MOOD.season === 2; }

  setLevel(k) {
    if (k === this.level) return; this.level = k; for (const m of this.mesh || []) { this.scene.remove(m); m.geometry.dispose(); } this.mesh = null; this.map.value?.dispose(); this.map.value = null; if (!k) return;
    const S = LEVEL[k], N = this.N = S.n * CH; this.n = S.n; this.data = new Uint8Array(N * N * 2); this.floor = new Uint8Array(N * N); this.slot = new Array(S.n * S.n).fill(null); this.stale = new Set(); this.to.value = S.far;
    const t = this.map.value = new THREE.DataTexture(this.data, N, N, THREE.RGFormat); t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.unpackAlignment = 2; this.mat ??= this.material(); this.win.value = N * CELL; t.needsUpdate = true;
    this.mesh = [this.patch(...S.a, 0), this.patch(...S.b, S.a[1] - 1.2)]; for (const m of this.mesh) { this.scene.add(m); this.env.mirror.hide.push(m); }
  }

  /** Квадратная сетка со стороной size; hole — сторона выреза под сетку помельче. */
  patch(step, size, hole) {
    const n = Math.round(size / step), P = new Float32Array((n + 1) * (n + 1) * 3), I = []; let p = 0; for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) { P[p++] = (i - n / 2) * step; P[p++] = 0; P[p++] = (j - n / 2) * step; }
    const h = hole / 2; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const x = (i - n / 2) * step, z = (j - n / 2) * step; if (hole && x >= -h && x + step <= h && z >= -h && z + step <= h) continue; const a = j * (n + 1) + i, b = a + n + 1; I.push(a, b, a + 1, a + 1, b, b + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(P.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); g.setIndex(I);
    const m = new THREE.Mesh(g, this.mat); m.frustumCulled = false; m.receiveShadow = true; m.renderOrder = -0.5; m.step = step; m.matrixAutoUpdate = false; return m; // раньше земли: она под снегом тогда не считается
  }

  material() {
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.82 }); this.win = { value: 51.2 };
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, { uSnowT: this.map, uWin: this.win, uEye: this.eye, uTo: this.to, uAlbedo: { value: this.tex.albedo }, uNormal: { value: this.tex.normal }, uMarks: { value: this.env.markTex }, uBurns: BURNS.at, uBurnN: BURNS.n });
      const head = `uniform sampler2D uSnowT; uniform float uWin, uTo; uniform vec3 uEye; varying vec3 vSn;`;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\n${head}`).replace('#include <begin_vertex>', `vec3 transformed=position+vec3(modelMatrix[3].x,0.,modelMatrix[3].z); vec2 st=textureLod(uSnowT,transformed.xz/uWin,0.).rg;
        float fd=1.-smoothstep(uTo*.72,uTo*.97,distance(transformed.xz,uEye.xz)); transformed.y=(st.g*255.-128.)*.01+st.r*${FULL}*fd-.012; vSn=transformed; transformed.xz=position.xz;`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\n${head} uniform highp sampler2DArray uAlbedo, uNormal; uniform sampler2D uMarks; ${SEARED}
        float hAt(vec2 p){ vec2 q=textureLod(uSnowT,p/uWin,0.).rg; return q.r*${FULL}+(q.g*255.-128.)*.01; }`)
        .replace('#include <map_fragment>', `vec2 w=vSn.xz; float dep=textureLod(uSnowT,w/uWin,0.).r*${FULL}; float nz=texture(uAlbedo,vec3(w*.31,1.)).g, mz=texture(uAlbedo,vec3(w*.021,0.)).g, m2=texture(uAlbedo,vec3(w*.11+.3,0.)).g;
          if (dep < .016+.05*max(0.,nz-.55)) discard;
          const float e=.11; float h0=hAt(w), hx=hAt(w+vec2(e,0.)), hX=hAt(w-vec2(e,0.)), hz=hAt(w+vec2(0.,e)), hZ=hAt(w-vec2(0.,e)); vec2 slope=vec2(hX-hx,hZ-hz)/(2.*e); float pit=(hx+hX+hz+hZ)*.25-h0; // pit — насколько точка ниже соседей
          float cv=.80+(mz-.53)*1.5+(nz-.6)*.45+(m2-.54)*.8; vec3 sc=mix(vec3(.58,.61,.67),vec3(.82,.86,.92),smoothstep(.45,.75,cv))*mix(.90,1.06,nz); sc*=mix(vec3(1.),vec3(.66,.76,.90),clamp(pit*16.,0.,1.)); // в следах тень голубая
          sc=mix(sc*vec3(.80,.80,.79),sc,smoothstep(.015,.07,dep)); // тонкий снег сыреет и темнеет
          vec2 mk=texture(uMarks,w/${this.span}.+.5).rg; float so=smoothstep(.08,.8,mk.r+(nz-.6)*.5*step(.02,mk.r)), du=smoothstep(.05,.9,mk.g+(nz-.6)*.6*step(.02,mk.g)); sc=mix(sc,vec3(.34,.325,.30)*mix(.7,1.1,nz),du*.5);
          vec2 fb=uBurnN>0?seared(vSn,vec3(0.)):vec2(0.); so=max(so,fb.x*.7); sc=mix(sc,vec3(.05,.047,.043),so*.82); diffuseColor.rgb=sc;`)
        .replace('#include <normal_fragment_maps>', `{ float k=${(1 / LAYERS[L.DIRT][1]).toFixed(4)}; vec2 q=(texture(uNormal,vec3(w*k*.6,${L.DIRT}.)).xy*2.-1.)*.22*(1.-smoothstep(4.,18.,length(vViewPosition))); normal=normalize((viewMatrix*vec4(normalize(vec3(slope.x+q.x,1.,slope.y+q.y)),0.)).xyz); }`);
    };
    return mat;
  }

  // ---------------------------------------------------------------- глубина
  /** Плитка покрытия в точке: 0 — газон, 1 — асфальт или дорожка. */
  hard(x, z) {
    const E = this.env, N = E.N, u = (x / this.span + 0.5) * N - 0.5, v = (z / this.span + 0.5) * N - 0.5, i = Math.floor(u), j = Math.floor(v); if (i < 0 || j < 0 || i >= N - 1 || j >= N - 1) return 0; const a = u - i, b = v - j, S = E.splat, o = (j * N + i) * 4, q = o + N * 4, m = (k) => (S[k] > S[k + 1] ? S[k] : S[k + 1]);
    return ((m(o) * (1 - a) + m(o + 4) * a) * (1 - b) + (m(q) * (1 - a) + m(q + 4) * a) * b) / 255;
  }
  /** Сколько снега намело здесь за зиму, м. near — дома поблизости. */
  base(x, z, near) {
    const h = this.hard(x, z); if (h > 0.6) return 0; let d = DEEP * (0.72 + 0.55 * noise2(x * 0.16, z * 0.16, 5) + 0.22 * noise2(x * 0.7, z * 0.7, 9));
    for (const q of near) { const dx = x - q.x, dz = z - q.z, a = Math.abs(dx * q.c - dz * q.s) - q.hx, b = Math.abs(dx * q.s + dz * q.c) - q.hz, o = Math.max(a, b); if (o < 0.12) return 0; if (o < 1.6) d += 0.13 * (1 - o / 1.6) ** 2; } // у стен наметает
    const s = Math.max(h, this.hard(x + 0.8, z), this.hard(x - 0.8, z), this.hard(x, z + 0.8), this.hard(x, z - 0.8)); d += 0.15 * s * (1 - h) * (0.55 + 0.9 * noise2(x * 0.9, z * 0.9, 21)); // дворник сгрёб с дорожки
    return Math.min(FULL, d * (1 - smoothstep(0.08, 0.55, h)));
  }
  around(x, z, r) { return NEAR.filter((q) => Math.hypot(q.x - x, q.z - z) < q.r + r); }

  key(cx, cz) { return (cz + 4096) * 8192 + cx + 4096; }
  /** Заново посчитать плитку окна: снег, правки, высота земли. */
  lay(cx, cz) {
    const { N, n } = this, sx = ((cx % n) + n) % n, sz = ((cz % n) + n) % n, D = this.cuts.get(this.key(cx, cz)), land = this.env.land, dug = land.touched, near = this.around((cx + 0.5) * SIDE, (cz + 0.5) * SIDE, SIDE * 0.75);
    for (let j = 0; j < CH; j++) for (let i = 0; i < CH; i++) {
      const x = (cx * CH + i + 0.5) * CELL, z = (cz * CH + j + 0.5) * CELL, o = (sz * CH + j) * N + sx * CH + i; let b = this.base(x, z, near), y = 0;
      if (dug && b) { y = land.height(x, z); b *= 1 - smoothstep(0.08, 0.4, land.sample(land.dirt, x, z)); if (b && y - land.sample(land.h, x, z) > 0.03) b = 0; }
      this.floor[o] = clamp(Math.round((b / FULL) * 255), 0, 255); const d = b ? b + (D ? D[j * CH + i] * UNIT : 0) : 0; this.data[o * 2] = clamp((d / FULL) * 255 + Math.random(), 0, 255); this.data[o * 2 + 1] = clamp(128 + y * 100, 0, 255); // дробная часть подмешана шумом: иначе пологие склоны идут ступенями
    }
    this.slot[sz * n + sx] = this.key(cx, cz); this.fresh = true;
  }

  /** Поменять снег в круге. fn(сколько лежит, сколько было, расстояние, x, z) → сколько останется. part — только эта плитка. */
  edit(x, z, r, fn, part = null) {
    if (!this.on) return; const c0 = part ? part[0] : Math.floor((x - r) / SIDE), c1 = part ? part[0] : Math.floor((x + r) / SIDE), d0 = part ? part[1] : Math.floor((z - r) / SIDE), d1 = part ? part[1] : Math.floor((z + r) / SIDE), { N, n } = this;
    for (let cz = d0; cz <= d1; cz++) for (let cx = c0; cx <= c1; cx++) {
      const k = this.key(cx, cz), sx = ((cx % n) + n) % n, sz = ((cz % n) + n) % n, live = this.slot[sz * n + sx] === k, near = live ? null : this.around((cx + 0.5) * SIDE, (cz + 0.5) * SIDE, SIDE * 0.75); let D = this.cuts.get(k);
      const i0 = Math.max(0, Math.floor((x - r) / CELL) - cx * CH), i1 = Math.min(CH - 1, Math.ceil((x + r) / CELL) - cx * CH), j0 = Math.max(0, Math.floor((z - r) / CELL) - cz * CH), j1 = Math.min(CH - 1, Math.ceil((z + r) / CELL) - cz * CH);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const px = (cx * CH + i + 0.5) * CELL, pz = (cz * CH + j + 0.5) * CELL, d = Math.hypot(px - x, pz - z); if (d > r) continue; const o = (sz * CH + j) * N + sx * CH + i, b = live ? (this.floor[o] / 255) * FULL : this.base(px, pz, near); if (!b) continue;
        const q = j * CH + i, was = Math.max(0, b + (D ? D[q] * UNIT : 0)), now = fn(was, b, d, px, pz); if (Math.abs(now - was) < UNIT) continue; if (!D) this.cuts.set(k, D = new Int8Array(CH * CH)); D[q] = clamp(Math.round((now - b) / UNIT), -127, 127); if (live) { this.data[o * 2] = clamp((Math.max(0, now) / FULL) * 255 + Math.random(), 0, 255); this.fresh = true; }
      }
    }
  }

  // ---------------------------------------------------------------- что с ним делают
  /** Продавить: в середине остаётся keep метров, по краю выжимает валик. */
  press(x, z, r, keep = 0.05, lip = 0.03) { this.edit(x, z, r * 1.7, (h, b, d) => { const u = d / r; return u < 1 ? Math.min(h, keep + 0.02 * u * u) : h > b * 0.7 ? Math.min(FULL, Math.max(h, b + lip * (1 - Math.abs(u - 1.3) / 0.4))) : h; }); }
  /** Взрыв kg тротила на высоте y: сдуло до земли, дальше — лучами, по краю лёг вал. */
  blast(x, z, kg, y = 0) {
    if (!this.on) return; const R = Math.min(30, 1.7 * kg ** 0.36), rc = Math.sqrt(Math.max(0, R * R - y * y)); if (rc < 0.35) return; const s = Math.random() * 6.28, far = rc * 2.3; this.scorch(x, z, rc * 1.25);
    const ray = (a) => 1 + 0.16 * Math.sin(a * 5 + s) + 0.13 * Math.sin(a * 11 + s * 2.1) + 0.1 * Math.sin(a * 23 + s * 3.7), fn = (h, b, d, px, pz) => { const u = d / (rc * ray(Math.atan2(pz - z, px - x))); return u < 0.85 ? 0 : h * smoothstep(0.85, 1.9, u + (noise2(px * 1.9, pz * 1.9, 7) - 0.5) * 0.3) + 0.07 * Math.exp(-(((u - 1.35) / 0.25) ** 2)) * (b / DEEP); };
    const c = (v) => Math.floor(v / SIDE), L0 = []; for (let j = c(z - far); j <= c(z + far); j++) for (let i = c(x - far); i <= c(x + far); i++) { const d = Math.hypot(clamp(x, i * SIDE, (i + 1) * SIDE) - x, clamp(z, j * SIDE, (j + 1) * SIDE) - z); if (d < far) L0.push([d, i, j]); }
    for (const [, i, j] of L0.sort((a, b) => a[0] - b[0])) this.jobs.push(() => this.edit(x, z, far, fn, [i, j]));
  }
  /** Грубая карта: снег сошёл до земли, вода и копоть. */
  scorch(x, z, r, k = 1) {
    const s = TH / this.span, cx = (x + this.span / 2) * s, cz = (z + this.span / 2) * s, R = Math.max(1, r * s * 1.25); for (let j = Math.max(0, Math.floor(cz - R)); j <= Math.min(TH - 1, cz + R); j++) for (let i = Math.max(0, Math.floor(cx - R)); i <= Math.min(TH - 1, cx + R); i++) { const d = Math.hypot(i - cx, j - cz) / R; if (d < 1) this.thaw[j * TH + i] = Math.max(this.thaw[j * TH + i], 255 * k * Math.min(1, (1 - d) * 2.2)); } this.wet = true;
  }
  /** Огонь рядом: снег оседает и тает. heat — сантиметров в секунду у самого пламени. */
  melt(x, z, r, k) { let bare = 0, all = 0; this.edit(x, z, r, (h, b, d) => { const n = Math.max(0, h - k * (1 - (d / r) ** 2) - Math.random() * 0.002); all++; if (n < 0.02) bare++; return n; }); if (bare > all * 0.2) this.scorch(x, z, r * Math.sqrt(bare / all), 0.9); }
  /** Поток от винтов: рыхлый верх уносит, плотный низ остаётся. */
  blow(x, z, r, k) { this.edit(x, z, r, (h, b, d, px, pz) => Math.max(Math.min(h, b * (0.3 + 0.25 * noise2(px * 2.3, pz * 2.3, 3))), h - k * Math.min(1, (1 - d / r) * 2))); }

  /** Земля перестроена: плитки окна над ней — под пересчёт. */
  shift(x0, z0, x1, z1) { if (!this.level) return; for (let j = Math.floor(z0 / SIDE); j <= Math.floor(z1 / SIDE); j++) for (let i = Math.floor(x0 / SIDE); i <= Math.floor(x1 / SIDE); i++) this.stale.add(this.key(i, j)); }
  depth(x, z) { if (!this.on) return 0; const { n, N } = this, cx = Math.floor(x / SIDE), cz = Math.floor(z / SIDE), sx = ((cx % n) + n) % n, sz = ((cz % n) + n) % n; if (this.slot[sz * n + sx] !== this.key(cx, cz)) return 0; return (this.data[((sz * CH + Math.floor(z / CELL - cz * CH)) * N + sx * CH + Math.floor(x / CELL - cx * CH)) * 2] / 255) * FULL; }

  reset() { this.cuts.clear(); this.jobs.length = 0; this.slot?.fill(null); this.thaw.fill(0); this.wet = true; }

  update(dt, eye, fires) {
    const on = this.on && eye.y < 60; for (const m of this.mesh || []) m.visible = on; if (this.wet) { this.wet = false; this.thawTex.needsUpdate = true; } if (!this.on) return;
    for (const t = performance.now(); this.jobs.length && performance.now() - t < 1.6;) this.jobs.shift()();
    if ((this.tick = (this.tick || 0) - dt) < 0 && fires) { this.tick = 0.4; for (const f of fires) { if (f.heat < 0.35 || Math.hypot(f.x - eye.x, f.z - eye.z) > 70) continue; const y = f.y - this.env.height(f.x, f.z); if (y < 2.2) this.melt(f.x, f.z, 0.9 + 1.1 * f.heat + (f.ex + f.ez) * 0.5, 0.016 * f.heat); } } // костёр топит вокруг себя круг за полминуты
    if (!on) return; this.eye.value.copy(eye); for (const m of this.mesh) { const x = Math.round(eye.x / m.step) * m.step, z = Math.round(eye.z / m.step) * m.step, e = m.matrix.elements; if (e[12] !== x || e[14] !== z) { e[12] = x; e[14] = z; m.matrixWorld.copy(m.matrix); } }
    // ближние недостающие плитки — первыми; пока дом рушится, высота земли под снегом меняется часто, её пересчёт ждёт очереди
    const { n } = this, c = [Math.round(eye.x / SIDE - n / 2), Math.round(eye.z / SIDE - n / 2)], want = []; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const cx = c[0] + i, cz = c[1] + j, k = this.key(cx, cz), sx = ((cx % n) + n) % n, sz = ((cz % n) + n) % n, lost = this.slot[sz * n + sx] !== k; if (lost || this.stale.has(k)) want.push([Math.hypot(cx + 0.5 - eye.x / SIDE, cz + 0.5 - eye.z / SIDE) + (lost ? 0 : 4), cx, cz, k]); }
    if (want.length) { want.sort((a, b) => a[0] - b[0]); const t = performance.now(); let q = 0; for (const [, cx, cz, k] of want) { if (q++ && performance.now() - t > (want.length > n * n * 0.6 ? 9 : 1.5)) break; this.lay(cx, cz); this.stale.delete(k); } }
    if (this.stale.size > 400) this.stale.clear(); if (this.fresh && (this.skip = !this.skip)) { this.fresh = false; this.map.value.needsUpdate = true; }
  }
}
