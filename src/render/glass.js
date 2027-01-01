// Стекло. Окно бьётся рисунком: лучи и кольца от точки удара, одни куски выпали, другие держатся в раме.
// Выпавшее лежит россыпями: одна россыпь — семь десятков осколков одной записью. Где лежит каждый и как он летел, считает видеочип,
// процессор находит только место, куда упала вся горсть.

import * as THREE from 'three';
import { makeRng, clamp } from '../core/math.js';
import { softSun } from './sun.js';

const R1 = Math.random, rr = (a, b) => a + (b - a) * R1();

/** Нужны функции h2 и n2. p — точка стекла в метрах от угла, S — размер, s — зерно, a — сколько выбито. Вернёт: куска нет, трещина, наклон куска. */
export const SHATTER = /* glsl */`
vec4 shatter(vec2 p, vec2 S, float s, float a){
  vec2 c = S*(.22 + .56*vec2(h2(vec2(s*71., 1.7)), h2(vec2(s*53., 5.1)))), d = p - c; float r = length(d) + 1e-4, px = length(vec2(fwidth(p.x), fwidth(p.y)));
  float ang = atan(d.y, d.x)/6.28318 + .5 + (n2(p*7. + s*31.) - .5)*.022/(.25 + r), rg = log2(1. + r*8.)*1.55 + (n2(p*4.3 + s*17.) - .5)*.55, ring = floor(rg);
  float m = (8. + floor(h2(vec2(s*13., 9.))*5.))*(ring < 2. ? 1. : ring < 4. ? 2. : 3.), x = fract(ang)*m, i = floor(x);
  float j0 = .62*h2(vec2(i, ring*3.1 + s*9.)), jp = .62*h2(vec2(mod(i + 1., m), ring*3.1 + s*9.)), jm = .62*h2(vec2(mod(i - 1. + m, m), ring*3.1 + s*9.)), f = x - i;
  float id = f < j0 ? mod(i - 1. + m, m) : i, q = f < j0 ? min(j0 - f, f + 1. - jm) : min(f - j0, 1. + jp - f);
  float lr = min(fract(rg), 1. - fract(rg))*(1. + 8.*r)*.0556, l = min(q*6.28318*r/m, lr);
  float h = h2(vec2(id + 3., ring + s*57.)), t = (id + .8)/m*6.28318 - 3.14159, rc = (exp2((ring + .5)/1.55) - 1.)/8.; vec2 pc = c + rc*vec2(cos(t), sin(t)), e2 = min(pc, S - pc);
  float gone = step(h, a*smoothstep(-.05, .30*min(S.x, S.y), min(e2.x, e2.y)) + (ring < 1. ? a*9. : 0.)), line = (1. - smoothstep(.0003, .0008 + px*.65, l))*min(1., .0022/px);
  return vec4(gone, line, (vec2(h, fract(h*57.)) - .5)*.11);
}
`;
const NOISE = /* glsl */`float h2(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float n2(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y); }\n`;

/**
 * Оконное стекло. Отражение складывается со сценой (One), сама плёнка чуть глушит то, что за ней; ior завышен намеренно:
 * двойная рама отражает примерно вчетверо сильнее одной поверхности. Старое стекло волнистое и грязное по краям.
 */
export function paneMaterial() {
  const mat = new THREE.MeshPhysicalMaterial({ color: 0x0d1412, roughness: 0.03, metalness: 0, ior: 2.1, transparent: true, envMapIntensity: 1.1, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false, // иначе каждое стекло рисуется дважды
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aBreak; flat varying vec4 vPane; varying vec2 vP; flat varying vec3 vT, vBt;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vPane = vec4(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), fract(float(gl_InstanceID)*.61803 + .11), aBreak); vP = (position.xy + .5)*vPane.xy;
        vT = normalize(mat3(modelViewMatrix)*mat3(instanceMatrix)*vec3(1., 0., 0.)); vBt = normalize(mat3(modelViewMatrix)*mat3(instanceMatrix)*vec3(0., 1., 0.));`);
    sh.fragmentShader = softSun(sh.fragmentShader).replace('#include <common>', `#include <common>\nflat varying vec4 vPane; varying vec2 vP; flat varying vec3 vT, vBt;\n${NOISE}${SHATTER}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec4 bk = vec4(0.); if (vPane.w > 0.) { bk = shatter(vP, vPane.xy, vPane.z, vPane.w); if (bk.x > .5) discard; }
        float rim = min(min(vP.x, vPane.x - vP.x), min(vP.y, vPane.y - vP.y)), dirt = smoothstep(.09, 0., rim)*(.25 + .75*n2(vP*17. + vPane.z*40.)) + .30*smoothstep(.50, .85, n2(vP*2.7 + vPane.z*23.)*.7 + n2(vP*23.)*.3);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.34,.32,.28), dirt*.55); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.62,.72,.68), bk.y);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { vec2 w = (vec2(n2(vP*vec2(3.1, 1.3) + vPane.z*40.), n2(vP*vec2(3.1, 1.3) + vPane.z*40. + 19.)) - .5)*.030 + bk.zw; normal = normalize(normal + vT*w.x + vBt*w.y); }`)
      .replace('#include <opaque_fragment>', `
        float fr = pow(1. - abs(dot(normal, normalize(vViewPosition))), 3.);
        diffuseColor.a = max(mix(.28, .95, fr), max(dirt*.42, bk.y*.8));
        #include <opaque_fragment>`);
  };
  return mat;
}

const EACH = 72, CELL = 14, FAR = 75, G = 9.81;

/** Осколки россыпи: острые треугольники и кривые четырёхугольники. В rim — место внутри куска, по нему шейдер находит кромку. Где лежит каждый, решает он же. */
function litter() {
  const rng = makeRng(77), pos = [], id = [], rim = [], index = [];
  for (let k = 0; k < EACH; k++) {
    const four = rng() < 0.45, n = four ? 4 : 3, w = 0.3 + rng() * 0.7, a0 = rng() * 6.28, o = pos.length / 3;
    for (let i = 0; i < n; i++) { const a = a0 + ((i + 0.6 * rng()) / n) * 6.283, r = 0.75 + 0.5 * rng(); pos.push(Math.cos(a) * r, Math.sin(a) * r * w, 0); id.push(k); rim.push(...(four ? [i === 1 || i === 2 ? 1 : 0, i > 1 ? 1 : 0, 2] : [i === 0 ? 1 : 0, i === 1 ? 1 : 0, i === 2 ? 1 : 0])); }
    index.push(o, o + 1, o + 2); if (four) index.push(o, o + 2, o + 3);
  }
  return { pos: new THREE.Float32BufferAttribute(pos, 3), id: new THREE.Float32BufferAttribute(id, 1), rim: new THREE.Float32BufferAttribute(rim, 3), index: new THREE.Uint16BufferAttribute(index, 1) };
}

export class Shards {
  /** floor(x, z) — высота земли, sky(x, y, z) — сколько неба видно оттуда. */
  constructor({ scene, world, R, floor, sky, time }) {
    Object.assign(this, { scene, world, floor, sky, time }); this.cells = new Map(); this.total = 0; this.max = 5000; this.zones = []; this.todo = []; this.born = null; this.ray = new R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 }); this.skip = undefined; this.turn = 0; this.firm = R.QueryFilterFlags.EXCLUDE_DYNAMIC; this.at = [0, 0]; // на падающие и шаткие обломки стекло не ложится: они уедут, а оно повиснет
    this.base = litter(); this.mat = this.paint(); this.page('warm', 0, 0).mesh.frustumCulled = false; // шейдер собирается до игры
  }

  paint() {
    const m = new THREE.MeshPhysicalMaterial({ color: 0x10181a, roughness: 0.05, metalness: 0, ior: 2.0, transparent: true, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false, envMapIntensity: 1.2, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uT = this.time;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
        attribute float aId; attribute vec4 iAt, iFrom, iTo; attribute vec3 iN; attribute vec3 aRim; uniform float uT; varying vec3 vRim; flat varying vec2 vSz; flat varying float vSky;
        float hs(float a, float b){ vec3 q = fract(vec3(a, b, a)*vec3(.1031,.1030,.0973)); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y)*q.z); }
        vec3 turn(vec3 v, vec3 k, float a){ return v*cos(a) + cross(k, v)*sin(a) + k*dot(k, v)*(1. - cos(a)); }`)
        .replace('#include <beginnormal_vertex>', `
          float sd = iTo.w*977., h0 = hs(aId, sd), h1 = hs(aId + 41., sd), h3 = hs(aId + 83., sd), h4 = hs(aId + 127., sd), h5 = hs(aId + 167., sd);
          float rad = pow(h0, .62)*iTo.x, an = h1*6.28318, sz = iN.z*mix(.009, .10, h3*h3*h3)*(h4 > .94 ? 1.6 : 1.);
          vec3 up = vec3(iN.x, sqrt(max(.1, 1. - iN.x*iN.x - iN.y*iN.y)), iN.y), rest = vec3(cos(an)*rad, 0., sin(an)*rad); rest.y = -dot(up.xz, rest.xz)/up.y + .005 + .012*h5;
          float T = iAt.w*(.86 + .24*h4), u = T > 0. ? clamp((uT - iFrom.w)/T, 0., 1.) : 1., lean = h5 > .9 ? .8 : .2; // каждый десятый лежит на другом и торчит
          vec3 ax = normalize(vec3(h1 - .5, h3 - .4, h5 - .5)), nn = normalize(up + vec3(h3 - .5, 0., h4 - .5)*lean), tx = normalize(cross(nn, vec3(cos(h4*6.3), .01, sin(h4*6.3)))), ty = cross(nn, tx);
          vec3 loc = (tx*position.x + ty*position.y)*sz; float spin = (1. - u)*T*(7. + 16.*h0); if (spin > 0.) { loc = turn(loc, ax, spin); nn = turn(nn, ax, spin); }
          vec2 side = normalize(vec2(-iFrom.z, iFrom.x) + 1e-4); vec3 start = iFrom.xyz + vec3(side.x*(h0 - .5), h1 - .5, side.y*(h0 - .5))*iTo.y;
          vec3 at = mix(start, rest, u); at.y += ${(G / 2).toFixed(3)}*T*T*u*(1. - u); vec3 objectNormal = nn;`)
        .replace('#include <begin_vertex>', 'vec3 transformed = iAt.xyz + at + loc; vRim = aRim; vSz = vec2(sz, h3); vSky = iTo.z;');
      sh.fragmentShader = softSun(sh.fragmentShader, 'vec3(14., 13., 11.5)').replace('#include <common>', '#include <common>\nvarying vec3 vRim; flat varying vec2 vSz; flat varying float vSky;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          float wd = clamp(.0045/vSz.x, .06, .6), in1 = vRim.z > 1.5 ? 2.*min(min(vRim.x, 1. - vRim.x), min(vRim.y, 1. - vRim.y)) : 3.*min(vRim.x, min(vRim.y, vRim.z)), fw = fwidth(in1) + 1e-4, edge = 1. - smoothstep(wd*.5, wd + fw, in1); diffuseColor.rgb = mix(vec3(.13,.16,.15), vec3(.78,.95,.88), edge);`)
        .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\niblIrradiance *= vSky; radiance *= vSky;')
        .replace('#include <opaque_fragment>', `
          float fr = pow(1. - abs(dot(normal, normalize(vViewPosition))), 3.); diffuseColor.a = max(mix(.26, .9, fr), edge*.9);
          #include <opaque_fragment>`);
    };
    return m;
  }

  page(key, x, z) {
    const mesh = new THREE.Mesh(undefined, this.mat), c = { key, mesh, n: 0, cap: 0, a: null, lo: 1e9, hi: -1e9, B: new THREE.Sphere(new THREE.Vector3(x, 0, z), 30) };
    mesh.name = 'shards'; mesh.layers.set(1); mesh.renderOrder = 1; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; this.grow(c, 24); this.cells.set(key, c); this.scene.add(mesh); return c;
  }
  grow(c, cap) {
    const g = new THREE.InstancedBufferGeometry(), b = this.base, I = new THREE.InstancedInterleavedBuffer(new Float32Array(cap * 15), 15); I.setUsage(THREE.DynamicDrawUsage); if (c.a) { I.array.set(c.a.array); this.scrap(c); }
    c.a = I; c.cap = cap; g.setAttribute('position', b.pos); g.setAttribute('normal', b.pos); g.setAttribute('aId', b.id); g.setAttribute('aRim', b.rim); g.setIndex(b.index);
    for (const [n, k, o] of [['iAt', 4, 0], ['iFrom', 4, 4], ['iTo', 4, 8], ['iN', 3, 12]]) g.setAttribute(n, new THREE.InterleavedBufferAttribute(I, k, o)); g.instanceCount = c.n; g.boundingSphere = c.B; c.mesh.geometry = g;
  }
  /** Общие для всех страниц буферы не трогаем, остальное отдаём. */
  scrap(c) { const g = c.mesh.geometry; for (const n of ['position', 'normal', 'aId', 'aRim']) g.deleteAttribute(n); g.setIndex(null); g.dispose(); }
  cellOf(x, z) { const i = Math.floor(x / CELL), j = Math.floor(z / CELL), k = i * 8192 + j; return this.cells.get(k) || this.page(k, (i + 0.5) * CELL, (j + 0.5) * CELL); }

  /** Положить россыпь: at — где лежит, from — откуда летела, T — сколько летела, r — как широко, n — наклон пола. */
  put(at, from, T, r, pane, n, size, sky = null) {
    if (this.total >= this.max) this.spare(); const c = this.cellOf(at[0], at[2]); if (c.n >= c.cap) this.grow(c, c.cap * 2);
    c.a.array.set([at[0], at[1], at[2], T, from[0] - at[0], from[1] - at[1], from[2] - at[2], this.born ?? this.time.value, r, pane, sky ?? this.sky(at[0], at[1] + 0.3, at[2]), R1(), n[0], n[2], size], c.n * 15);
    c.n++; this.total++; this.touch(c, at[1]); this.touch(c, from[1]);
  }
  touch(c, y) { c.a.needsUpdate = true; c.lo = Math.min(c.lo, y); c.hi = Math.max(c.hi, y); const { B } = c; B.center.y = (c.lo + c.hi) / 2; B.radius = Math.hypot(CELL, (c.hi - c.lo) / 2) + 3; c.mesh.geometry.instanceCount = c.n; }
  drop(c, i) { const A = c.a.array; if (i !== --c.n) A.copyWithin(i * 15, c.n * 15, c.n * 15 + 15); c.a.needsUpdate = true; c.mesh.geometry.instanceCount = c.n; this.total--; }
  /** Место кончилось: убираем одну россыпь там, где их много и далеко. */
  spare() { let best = null, top = -1; for (const c of this.cells.values()) { const q = c.n * (1 + (c.d || 0) / 30); if (c.n && q > top) { top = q; best = c; } } if (best) this.drop(best, (R1() * best.n) | 0); }

  cast(x, y, z, dx, dy, dz, l) { const r = this.ray; r.origin.x = x; r.origin.y = y; r.origin.z = z; r.dir.x = dx; r.dir.y = dy; r.dir.z = dz; return this.world.castRayAndGetNormal(r, l, true, this.firm, undefined, undefined, this.skip); }

  /** Горсть полетела из точки w со скоростью v: находим, где и когда она ляжет. false — улетела за карту. */
  throw(w, v, { pane = 1, size = 1, r = 0 } = {}) {
    let [x, y, z] = w, [vx, vy, vz] = v, t = 0; const dt = 0.13;
    for (let i = 0; i < 34; i++) {
      const dx = vx * dt, dy = vy * dt - (G / 2) * dt * dt, dz = vz * dt, l = Math.hypot(dx, dy, dz) || 1e-6, h = this.cast(x, y, z, dx / l, dy / l, dz / l, l), g = this.floor(x + dx, z + dz);
      if (h && h.timeOfImpact > 1e-4) {
        const k = h.timeOfImpact / l, n = h.normal; x += dx * k; y += dy * k; z += dz * k; t += dt * k;
        if (n.y > 0.82) return this.land([x, y + 0.004, z], w, t, r || clamp(0.3 + t * 0.55, 0.4, 1.3), pane, [n.x, n.y, n.z], size);
        if (n.y > 0.3) { x += n.x * 0.05; y += 0.03; z += n.z * 0.05; vx = vx * 0.3 + n.x * 1.6; vz = vz * 0.3 + n.z * 1.6; vy = -0.4; continue; } // с наклонного съезжает
        const q = vx * n.x + vy * n.y + vz * n.z; vx = (vx - 1.25 * q * n.x) * 0.45; vy = Math.min(0, vy) * 0.6; vz = (vz - 1.25 * q * n.z) * 0.45; x += n.x * 0.04; z += n.z * 0.04; continue;
      }
      x += dx; y += dy; z += dz; t += dt; vy -= G * dt; vx *= 0.985; vz *= 0.985;
      if (y < g + 0.02) return this.land([x, g + 0.012, z], w, t, r || clamp(0.35 + t * 0.5, 0.45, 1.5), pane, [0, 1, 0], size);
    }
    return false;
  }
  /** Легла на узкое — подоконник, балкон, край плиты: сгребаем в кучку, чтобы осколки не повисли в воздухе. */
  land(p, w, t, r, pane, n, size) {
    if (p[1] > this.floor(p[0], p[2]) + 0.1) r = this.seat(p, r);
    this.put(p, w, t, r, pane, n, size); return true;
  }
  /** Насколько широко россыпь может лежать здесь: щупаем края, пока под ними не окажется опора на той же высоте. */
  seat(p, r) {
    for (let m = 0; m < 5 && r > 0.1; m++) { let ok = true; for (let i = 0; i < 4 && ok; i++) { const a = i * 1.5708 + 0.4 + m * 0.5, h = this.cast(p[0] + Math.cos(a) * r, p[1] + 0.2, p[2] + Math.sin(a) * r, 0, -1, 0, 0.32); ok = !!h && h.timeOfImpact > 0.02; } if (ok) break; r *= 0.66; }
    return Math.max(0.07, r);
  }
  /** Обход: что бы ни случилось с опорой, через пару секунд стекло это заметит и упадёт или соберётся в кучку. */
  patrol(k) {
    const K = this.rota && this.rota.size === this.cells.size ? this.rota : (this.rota = { size: this.cells.size, list: [...this.cells.values()] }); if (!K.list.length) return;
    for (let m = 90; k > 0 && m > 0; m--) { // k — сколько раз можно пощупать, m — сколько просмотреть
      const c = K.list[this.at[0] % K.list.length]; if (c.key === 'warm' || (c.d ?? 0) > 60 || this.at[1] >= c.n) { this.at[0] = (this.at[0] + 1) % K.list.length; this.at[1] = 0; continue; }
      const i = this.at[1]++, A = c.a.array, o = i * 15, x = A[o], y = A[o + 1], z = A[o + 2], r = A[o + 8]; if (this.time.value - A[o + 7] < A[o + 3] + 0.1 || y < this.floor(x, z) + 0.1) continue;
      k--; const h = this.cast(x, y + 0.12, z, 0, -1, 0, 0.3); if (!h) { this.again(c, i, [0, 0, 0]); this.at[1]--; continue; }
      if (r > 0.1) { const a = R1() * 6.28, e = this.cast(x + Math.cos(a) * r * 0.9, y + 0.2, z + Math.sin(a) * r * 0.9, 0, -1, 0, 0.34); if (!e) { A[o + 8] = this.seat([x, y, z], r * 0.8); c.a.needsUpdate = true; } }
    }
  }

  /** Окно вылетело: w — середина, v — куда толкнуло, k — доля от обычного (когда окон летит сразу много). Большая часть по ходу волны, остальное осыпается назад. */
  burst(w, wide, tall, v, k = 1) { this.todo.push([w, wide, tall, v, k, this.time.value]); }
  spread(w, wide, tall, v, k) {
    const A = wide * tall, n = A * 4 * k, go = Math.floor(n * 0.62 + R1()), back = Math.floor(n * 0.5 + R1()), pane = Math.sqrt(A);
    for (let i = 0; i < Math.min(6, go); i++) { const s = rr(0.2, 1.5); this.throw(w, [v[0] * s + rr(-0.9, 0.9), v[1] * s + rr(-0.2, 0.8), v[2] * s + rr(-0.9, 0.9)], { pane }); }
    for (let i = 0; i < Math.min(4, back); i++) { const s = rr(0.08, 0.4); this.throw(w, [-v[0] * s + rr(-0.5, 0.5), rr(-0.2, 0.4), -v[2] * s + rr(-0.5, 0.5)], { pane }); }
  }
  /** Далёкое окно: без расчёта полёта, сразу под стену. n — наружу. */
  under(w, n, wide, tall) { const s = rr(0.4, 2.6), x = w[0] + n[0] * s + rr(-0.5, 0.5), z = w[2] + n[2] * s + rr(-0.5, 0.5), y = this.floor(x, z); this.put([x, y + 0.012, z], w, Math.sqrt((2 * Math.max(0.1, w[1] - y)) / G), rr(0.5, 1.3), Math.sqrt(wide * tall), [0, 1, 0], 1, 1); }

  near(x, y, z, r, fn) {
    for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++) for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++) {
      const c = this.cells.get(i * 8192 + j); if (c) for (let k = c.n - 1; k >= 0; k--) { const A = c.a.array, o = k * 15, d = Math.hypot(A[o] - x, A[o + 1] - y, A[o + 2] - z); if (d < r) fn(c, k, d); }
    }
  }
  /** Поднять россыпь и бросить заново. */
  again(c, k, v) { const A = c.a.array, o = k * 15, w = [A[o], A[o + 1] + 0.06, A[o + 2]], opt = { pane: A[o + 9], size: A[o + 14] }; this.drop(c, k); this.throw(w, v, opt); }
  /** Взрыв разметает то, что уже лежит рядом. */
  blow(P, r) { const L = []; this.near(P[0], P[1], P[2], r, (c, k, d) => { if (L.length < 40) L.push([c, k, d]); }); L.sort((a, b) => b[1] - a[1]); for (const [c, k, d] of L) { const A = c.a.array, o = k * 15, l = Math.max(0.3, d), s = 9 * (1 - d / r) + 2; this.again(c, k, [((A[o] - P[0]) / l) * s, rr(1, 3.5), ((A[o + 2] - P[2]) / l) * s]); } }
  /** Здесь пропала опора: проверим, на чём теперь лежит стекло. */
  disturb(x, y, z, r) { for (const q of this.zones) if (q.t > 0.05 && Math.hypot(q.x - x, q.y - y, q.z - z) < 1) { q.r = Math.max(q.r, r); return; } if (this.zones.length < 60) this.zones.push({ x, y, z, r: r + 0.6, t: 0.2, n: 2 }); }

  /** Раскладка идёт очередью: окна бьются сразу, а куда упало стекло, досчитываем по миллисекунде за кадр. */
  update(dt, cam) {
    const t0 = performance.now(); while (this.todo.length && performance.now() - t0 < 1) { const [w, a, b, v, k, t] = this.todo.shift(); this.born = t; this.spread(w, a, b, v, k); } this.born = null;
    this.patrol(8); let left = 14;
    for (let i = this.zones.length - 1; i >= 0; i--) {
      const q = this.zones[i]; if ((q.t -= dt) > 0 || left <= 0) continue; const L = [];
      this.near(q.x, q.y, q.z, q.r, (c, k) => { if (left-- > 0) { const A = c.a.array, o = k * 15, h = this.cast(A[o], A[o + 1] + 0.12, A[o + 2], 0, -1, 0, 0.4); if (!h && A[o + 1] > this.floor(A[o], A[o + 2]) + 0.15) L.push([c, k]); } });
      for (const [c, k] of L) this.again(c, k, [0, 0, 0]); if (--q.n <= 0) this.zones.splice(i, 1); else q.t = 1.1;
    }
    if (++this.turn % 6) return;
    for (const c of this.cells.values()) { // вдали рисуем не все осколки, за полсотни метров их уже не видно
      if (c.key === 'warm') { c.mesh.visible = false; continue; } const { B } = c, d = (c.d = Math.max(0, B.center.distanceTo(cam) - B.radius)); c.mesh.visible = c.n > 0 && d < FAR;
      c.mesh.geometry.setDrawRange(0, Math.ceil((this.base.index.count / 3) * clamp(1.35 - d / 45, 0.25, 1)) * 3);
    }
  }
  setLimit(n) { this.max = n; while (this.total > n) this.spare(); }
  clear() { for (const [k, c] of this.cells) { if (k === 'warm') continue; this.scene.remove(c.mesh); this.scrap(c); this.cells.delete(k); } this.total = this.zones.length = this.todo.length = 0; }
}
