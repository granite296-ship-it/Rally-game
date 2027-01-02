// Модели техники: готовые файлы из tools/war, краска с камуфляжем, гусеницы по звеньям, подвеска.

import * as THREE from 'three';
import { dusty } from '../render/gust.js';
import { CAB } from './cab.js';

const M4 = new THREE.Matrix4(), A4 = new THREE.Matrix4(), P3 = new THREE.Vector3(), Q4 = new THREE.Quaternion(), S3 = new THREE.Vector3(1, 1, 1), ZERO = new THREE.Matrix4().makeScale(0, 0, 0), ZX = new THREE.Vector3(0, 0, 1), YX = new THREE.Vector3(0, 1, 0);
const cache = new Map();

/** Файл модели: заголовок и куски вершин. */
export function load(id, base = import.meta.env?.BASE_URL || './') {
  if (!cache.has(id)) cache.set(id, fetch(`${base}war/${id}.bin`).then((r) => { if (!r.ok) throw new Error(`модель ${id}: ${r.status}`); return r.arrayBuffer(); }).then(unpack).then((K) => { K.id = id; return K; }).catch((e) => { cache.delete(id); throw e; }));
  return cache.get(id);
}
function unpack(buf) {
  const D = new DataView(buf); if (D.getUint32(0, true) !== 0x31574d53) throw new Error('не тот файл модели'); const hl = D.getUint32(4, true), K = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, hl))), at = 8 + hl;
  for (const P of Object.values(K.parts)) P.geo = P.lods.map((L) => {
    const g = new THREE.BufferGeometry(), [p, n, c, m, i] = L.o, q = new Int16Array(buf, at + p, L.n * 4), pos = new Float32Array(L.n * 3); for (let k = 0; k < L.n; k++) for (let a = 0; a < 3; a++) pos[k * 3 + a] = (q[k * 4 + a] / 32767) * L.s + L.c[a];
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); const I = new THREE.InterleavedBuffer(new Int8Array(buf, at + n, L.n * 4), 4); g.setAttribute('normal', new THREE.InterleavedBufferAttribute(I, 3, 0, true)); g.setAttribute('aTall', new THREE.InterleavedBufferAttribute(I, 1, 3, true)); // высота над землёй, 1 — два с половиной метра
    g.setAttribute('aCol', new THREE.BufferAttribute(new Uint8Array(buf, at + c, L.n * 4), 4, true)); g.setAttribute('aMat', new THREE.BufferAttribute(new Uint8Array(buf, at + m, L.n * 4), 4, true)); g.setIndex(new THREE.BufferAttribute(L.big ? new Uint32Array(buf, at + i, L.i) : new Uint16Array(buf, at + i, L.i), 1));
    g.boundingBox = new THREE.Box3(new THREE.Vector3(...L.box[0]), new THREE.Vector3(...L.box[1])); g.boundingSphere = g.boundingBox.getBoundingSphere(new THREE.Sphere()); return g;
  });
  return K;
}

// ---------------------------------------------------------------- краска
const NOISE = /* glsl */`
float wh(vec3 p){ p = fract(p*vec3(.1031,.1030,.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y)*p.z); }
float wn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3. - 2.*f); return mix(mix(mix(wh(i), wh(i + vec3(1,0,0)), f.x), mix(wh(i + vec3(0,1,0)), wh(i + vec3(1,1,0)), f.x), f.y), mix(mix(wh(i + vec3(0,0,1)), wh(i + vec3(1,0,1)), f.x), mix(wh(i + vec3(0,1,1)), wh(i + vec3(1,1,1)), f.x), f.y), f.z); }`;
/**
 * state: { burn: {value}, hot: {value} } — обгорела, накалён ствол. cols — три цвета камуфляжа; style: 0 одним цветом, 1 пятнами.
 * По фаскам краска стёрта до металла, в углах лежит пыль, понизу грязь.
 */
const HITS = 12;
export function armorPaint(info, state, hits = null) {
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 1 }), cols = info.paint.map((c) => new THREE.Color(c)), U = { uPa: { value: cols[0] }, uPb: { value: cols[1] }, uPc: { value: cols[2] }, uStyle: { value: info.style || 0 }, uLow: { value: info.mud ?? 1.1 }, uBurn: state.burn, uBelly: { value: new THREE.Color(info.belly ?? 0) }, uBel: { value: info.belly ? 1 : 0 }, uDust: state.dust, uHit: { value: hits?.p || Array.from({ length: HITS }, () => new THREE.Vector4()) }, uHitD: { value: hits?.d || Array.from({ length: HITS }, () => new THREE.Vector4()) }, uHitN: hits?.n || { value: 0 }, uCab: hits ? state.cab : { value: 0 }, uCut: { value: info.cut || Array.from({ length: 8 }, () => new THREE.Vector3(9, 9, 9)) } };
  m.customProgramCacheKey = () => 'armor3';
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aCol, aMat; attribute float aTall; varying vec4 vCol, vMat; varying vec3 vOp, vOn; varying float vTall;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvCol=aCol; vMat=aMat; vOn=normal; vTall=aTall*2.54;\n#ifdef USE_INSTANCING\nvOp=(instanceMatrix*vec4(position,1.)).xyz;\n#else\nvOp=position;\n#endif');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec4 vCol, vMat; varying vec3 vOp, vOn; varying float vTall; uniform vec3 uPa, uPb, uPc, uBelly; uniform float uStyle, uLow, uBurn, uBel, uDust; uniform vec4 uHit[${HITS}], uHitD[${HITS}]; uniform int uHitN; uniform float uCab; uniform vec3 uCut[8]; float gR, gM, gAO, gBump, gF; ${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float px = length(fwidth(vOp)); if (uCab > .5) for (int i = 0; i < 8; i += 2) if (all(greaterThan(vOp, uCut[i])) && all(lessThan(vOp, uCut[i + 1]))) discard; // смотрим из кабины
        float near = 1. - smoothstep(.006, .02, px), kind = floor(vMat.w*6.375 + .5), camo = vMat.x; vec3 on = normalize(vOn);
        vec3 col = vCol.rgb*vCol.rgb*(.3*vCol.rgb + .7); gR = vMat.y; gM = vMat.z; gAO = vCol.a;
        float big = wn(vOp*.9 + 7.), mid = wn(vOp*3.7), fin = near > 0. ? wn(vOp*38.)*.6 + wn(vOp*95.)*.4 : .5;
        if (camo > .01) {
          vec3 w = vOp + (vec3(wn(vOp*1.7), wn(vOp*1.7 + 9.), wn(vOp*1.7 + 19.)) - .5)*.9, c = uPa; if (uStyle > .5) { float a = wn(w*.85 + 3.), b = wn(w*1.05 + 31.), e = .004 + px*1.5; c = mix(c, uPb, smoothstep(.56 - e, .56 + e, a)); c = mix(c, uPc, smoothstep(.64 - e, .64 + e, b)); }
          if (uBel > .5) c = mix(c, uBelly, smoothstep(.1, -.25, on.y + (vTall - 1.35)*.55));
          c *= .90 + .20*big + .10*(mid - .5); col = mix(col, c*(kind > 2.5 && kind < 3.5 ? .92 : 1.), camo); // выгоревшая краска
        }
        // фаски и рёбра: нормаль быстро меняется — краска стёрта
        float edge = length(fwidth(on))/max(px, 1e-4), wear = camo*near*smoothstep(22., 90., edge)*smoothstep(.46, .66, mid*.55 + fin*.45); if (kind < .5) { col = mix(col, vec3(.20,.19,.175), wear*.75); gM = mix(gM, .7, wear*.8); gR = mix(gR, .42, wear*.8); }
        // царапины и потёки на отвесных листах
        if (camo > .01 && near > 0.) { float s = wn(vec3(vOp.x*26., vOp.y*1.3, vOp.z*26.)); col *= 1. - .22*near*smoothstep(.62, .84, s)*(1. - abs(on.y)); }
        float dust = (kind > 1.5 && kind < 2.5 ? .25 : 1.)*clamp((1. - gAO)*1.1*(.5 + mid) + smoothstep(.55, .95, on.y)*.28*(.4 + big) , 0., .85), mud = clamp(smoothstep(uLow, uLow - .75, vTall + (mid - .5)*.5)*(.55 + .5*fin), 0., 1.);
        col = mix(col, vec3(.235,.205,.160), dust*.55); col = mix(col, vec3(.105,.082,.058)*(.75 + .5*fin), mud*.78); gR = mix(gR, .95, max(dust*.7, mud)); gM *= 1. - max(dust*.6, mud*.9);
        if (uDust > 0.) { float e = uDust*(.25 + .75*smoothstep(-.2, .8, on.y))*smoothstep(.1, .75, mid*.6 + fin*.5 + uDust*.35); col = mix(col, vec3(.34,.31,.27), e*.8); gR = mix(gR, .97, e); gM *= 1. - e; } // пыль от пробитых стен
        gBump = camo*near*(fin - .5)*.0016; gF = 0.;
        // попадания: копоть, содранная до металла краска, дыра с рваным краем
        for (int i = 0; i < ${HITS}; i++) { if (i >= uHitN) break; vec3 q = vOp - uHit[i].xyz, n = uHitD[i].xyz; float R = uHit[i].w, d = length(q - n*dot(q, n)*.5)/R; if (d > 1.) continue; float w = wn(q/R*3.1 + float(i)*7.)*.6 + wn(q/R*9.)*.4, e = d + (w - .5)*.55, hole = uHitD[i].w;
          col = mix(col, vec3(.018,.016,.015), smoothstep(1., .28, e)*.88); gR = mix(gR, .93, smoothstep(1., .3, e)); gM *= 1. - smoothstep(1., .4, e)*.9; float bare = smoothstep(.40, .30, e)*smoothstep(.02, .14, e)*(hole > .5 ? 1. : .55); col = mix(col, vec3(.27,.255,.235)*(.6 + .7*w), bare); gM = mix(gM, .85, bare); gR = mix(gR, .42, bare);
          if (hole > .5) { float h = smoothstep(.20, .13, d + (w - .5)*.13); col = mix(col, vec3(.002), h); gM *= 1. - h; gR = mix(gR, 1., h); } gF = max(gF, smoothstep(1.15, .5, d)); }
        if (uBurn > 0.) { float e = smoothstep(.1, .5, uBurn*1.3 - mid*.5); vec3 ash = mix(vec3(.022,.020,.018), mix(vec3(.16,.075,.035), vec3(.20,.185,.17), smoothstep(.45,.7,fin)), smoothstep(.45,.75,big)*.8); col = mix(col, ash, e); gR = mix(gR, .95, e); gM *= 1. - e; }
        diffuseColor.rgb = col*mix(.72, 1., gAO);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gR;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = gM;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (gF > 0.) { vec3 fl = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))); normal = normalize(mix(normal, fl, gF*.9)); } // мятый металл — гранями
        if (gBump != 0.) { vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx); float det = dot(sx, r1); if (abs(det) > 1e-9) normal = normalize(abs(det)*normal - sign(det)*(dFdx(gBump)*r1 + dFdy(gBump)*r2)); }`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= gAO*gAO; reflectedLight.indirectSpecular *= gAO*gAO;`);
  };
  return dusty(m);
}
/** Остекление кабин. */
export function canopy() {
  const m = new THREE.MeshPhysicalMaterial({ color: 0x1b2420, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.38, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.6 }); return m;
}

// ---------------------------------------------------------------- гусеница
/** Лента вокруг катков: замкнутый путь по касательным. C — круги [x, y, r] по ходу ленты: низом назад, верхом вперёд. Возвращает точки [x, y, nx, ny] через равный шаг. */
function belt(C, pitch, sag) {
  const n = C.length, T = C.map((a, i) => { const b = C[(i + 1) % n], dx = b[0] - a[0], dy = b[1] - a[1], D = Math.hypot(dx, dy), u = [dx / D, dy / D], s = (a[2] - b[2]) / D, c = Math.sqrt(Math.max(0, 1 - s * s)), N = [u[0] * s - u[1] * c, u[1] * s + u[0] * c]; return { N, a: [a[0] + N[0] * a[2], a[1] + N[1] * a[2]], b: [b[0] + N[0] * b[2], b[1] + N[1] * b[2]] }; }), P = [];
  for (let i = 0; i < n; i++) {
    const p = T[(i + n - 1) % n].N, t = T[i], c = C[i]; let a0 = Math.atan2(p[1], p[0]), a1 = Math.atan2(t.N[1], t.N[0]), d = a0 - a1; while (d < -0.6) d += 6.2831853; while (d > 5.7) d -= 6.2831853;
    if (d > 0.02) { const m = Math.max(1, Math.ceil(d / 0.16)); for (let k = 0; k <= m; k++) { const a = a0 - (d * k) / m; P.push([c[0] + Math.cos(a) * c[2], c[1] + Math.sin(a) * c[2]]); } } else P.push(t.a);
    const top = t.N[1] > 0.6, l = Math.hypot(t.b[0] - t.a[0], t.b[1] - t.a[1]); if (top && l > 0.5 && sag) for (let k = 1; k < 6; k++) { const q = k / 6; P.push([t.a[0] + (t.b[0] - t.a[0]) * q, t.a[1] + (t.b[1] - t.a[1]) * q - sag * l * 4 * q * (1 - q)]); } P.push(t.b);
  }
  const S = [0]; for (let i = 1; i <= P.length; i++) { const a = P[i - 1], b = P[i % P.length]; S.push(S[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
  const L = S.at(-1); return { P, S, L, N: Math.max(3, Math.round(L / pitch)) };
}

/** Один экземпляр техники в сцене. Координаты частей — от центра корпуса на земле. */
export class Model {
  constructor(scene, K, { shadow = true } = {}) {
    if (K.id && CAB[K.id]) K.info.cut ??= CAB[K.id].cut.flatMap(([a, b]) => [new THREE.Vector3(...a), new THREE.Vector3(...b)]); Object.assign(this, { scene, K, info: K.info }); this.state = { burn: { value: 0 }, dust: { value: 0 }, cab: { value: 0 } }; this.mat = armorPaint(K.info, this.state); this.hits = {}; this.skins = {}; for (const n of ['hull', 'turret']) if (K.parts[n]) { const V4 = () => Array.from({ length: HITS }, () => new THREE.Vector4()), h = this.hits[n] = { p: V4(), d: V4(), n: { value: 0 }, at: 0 }; this.skins[n] = armorPaint(K.info, this.state, h); } this.root = new THREE.Group(); this.body = new THREE.Group(); this.root.add(this.body); this.mesh = {}; this.inst = {}; this.lod = 0; this.roll = [0, 0]; this.slip = [0, 0]; this.spin = {};
    for (const [name, P] of Object.entries(K.parts)) {
      if (name === 'link') continue;
      if (P.seats) { const im = new THREE.InstancedMesh(P.geo[0], this.mat, P.seats.length); im.frustumCulled = false; im.castShadow = im.receiveShadow = shadow; im.P = P; this.inst[name] = im; this.body.add(im); im.seats = P.seats.map((s) => [...s]); im.seats.forEach((s, i) => im.setMatrixAt(i, M4.makeTranslation(...s))); continue; }
      const m = new THREE.Mesh(P.geo[0], P.glass ? (this.pane = canopy()) : this.skins[name] || this.mat); m.P = P; m.castShadow = shadow && !P.glass; m.receiveShadow = !P.glass; m.position.set(...P.at); this.mesh[name] = m; if (P.glass) m.renderOrder = 3; this.body.add(m);
    }
    // пушка и пулемёт сидят на башне
    const { mesh } = this; if (mesh.turret) for (const n of ['gun', 'rws']) if (mesh[n]) { mesh[n].position.sub(mesh.turret.position); mesh.turret.add(mesh[n]); }
    for (const m of Object.values(mesh)) m.rotation.order = 'YZX';
    if (K.parts.link) { const t = this.info.track, w = this.info.wheels; this.C = [...w.map(([x, y]) => [x, y, this.info.wr + t.t / 2]), [this.info.sprocket[0], this.info.sprocket[1], this.info.sprocket[2] - 0.01], ...[...this.info.rollers].reverse().map(([x, y]) => [x, y, this.info.rr + t.t / 2]), [this.info.idler[0], this.info.idler[1], this.info.idler[2] + t.t / 2]]; const n = belt(this.C, t.pitch, 0.012).N; this.links = new THREE.InstancedMesh(K.parts.link.geo[0], this.mat, n * 2 + 8); this.links.frustumCulled = false; this.links.castShadow = this.links.receiveShadow = shadow; this.body.add(this.links); }
    this.sag = [0, 1].map(() => this.info.wheels?.map(() => 0)); this.dirty = true; scene.add(this.root); this.gear();
  }
  /** Расставить катки и звенья: sag — насколько каждый каток поджат, roll — сколько прокатилась каждая гусеница, м. */
  gear() {
    const { info, inst } = this; if (!info.wheels) return;
    for (const [name, im] of Object.entries(inst)) { const geoR = { wheel: info.wr, idler: info.idler?.[2], sprocket: info.sprocket?.[2], roller: info.rr }[name] || 1; im.seats.forEach(([x, y, z], i) => { const s = z > 0 ? 0 : 1, a = -this.roll[s] / geoR; if (name === 'wheel') y += this.sag[s][i >> 1]; Q4.setFromAxisAngle(ZX, a); if (z < 0) Q4.multiply(new THREE.Quaternion().setFromAxisAngle(YX, Math.PI)); im.setMatrixAt(i, M4.compose(P3.set(x, y, z), Q4, S3)); }); im.instanceMatrix.needsUpdate = true; }
    if (!this.links) return; const t = info.track, nw = info.wheels.length; let k = 0;
    for (const s of [0, 1]) {
      const C = this.C.map((c, i) => (i < nw ? [c[0], c[1] + this.sag[s][i], c[2]] : c)), B = belt(C, t.pitch, 0.012), step = B.L / B.N, z = s ? -t.z : t.z; let j = 0, at = ((this.roll[s] % step) + step) % step;
      for (let i = 0; i < B.N && k < this.links.instanceMatrix.count; i++, at += step) { const q = at % B.L, off = this.slack?.[s]; if (off && (q > B.L * 0.5)) break; while (j < B.P.length - 1 && B.S[j + 1] < q) j++; const a = B.P[j], b = B.P[(j + 1) % B.P.length], l = B.S[j + 1] - B.S[j] || 1, f = (q - B.S[j]) / l, tx = (b[0] - a[0]) / l, ty = (b[1] - a[1]) / l; M4.set(tx, ty, 0, a[0] + (b[0] - a[0]) * f, ty, -tx, 0, a[1] + (b[1] - a[1]) * f, 0, 0, -1, z, 0, 0, 0, 1); this.links.setMatrixAt(k++, M4); }
    }
    this.links.count = k; this.links.instanceMatrix.needsUpdate = true;
  }
  setLod(l) { if (l === this.lod) return; this.lod = l; for (const m of [...Object.values(this.mesh), ...Object.values(this.inst), ...(this.links ? [this.links] : [])]) { const P = m.P || this.K.parts.link, own = m.isInstancedMesh ? null : this.own && Object.entries(this.own).find(([n]) => this.mesh[n] === m)?.[1]; m.geometry = (own || P.geo)[Math.min(l, P.geo.length - 1)]; } }
  /** Корпус разорван: видно изнанку обшивки. */
  open() { const m = this.skins.hull; if (m.side !== THREE.DoubleSide) { m.side = THREE.DoubleSide; m.needsUpdate = true; } }
  /** Тёмное нутро на месте отлома: рваные листы и шпангоут. */
  cap([x, y, z], [w, h]) { const n = 14, P = [], I = []; P.push(0.25, 0, 0); for (let i = 0; i < n; i++) { const a = (i / n) * 6.2832, k = 0.82 + 0.3 * Math.random(); P.push((Math.random() - 0.7) * 0.28, Math.sin(a) * h * k, Math.cos(a) * w * k); I.push(0, i + 1, ((i + 1) % n) + 1); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); const q = g.toNonIndexed(); q.computeVertexNormals(); const m = new THREE.Mesh(q, this.gut ??= new THREE.MeshStandardMaterial({ color: 0x14130f, roughness: 0.8, metalness: 0.4, side: THREE.DoubleSide })); m.position.set(x, y, z); this.body.add(m); (this.caps ??= []).push(q); }
  dispose() { this.scene.remove(this.root); this.mat.dispose(); for (const m of Object.values(this.skins)) m.dispose(); for (const L of Object.values(this.own || {})) for (const g of L) g.dispose(); for (const g of this.caps || []) g.dispose(); this.gut?.dispose(); this.boneMat?.dispose(); this.pane?.dispose(); for (const m of Object.values(this.inst)) m.dispose(); this.links?.dispose(); }
}
void A4; void ZERO; export { THREE };
