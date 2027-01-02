// Всё, что стоит между домами: дома второго ряда на окраине, ларьки, рынок, площадки, заборы, столбы с проводами, бордюры.
// Дома окраины не рушатся, зато у них вылетают стёкла, гаснет свет и остаются следы попаданий. Остальное ломается.

import * as THREE from 'three';
import { pocked } from '../render/pocks.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { boxesMesh } from '../destruction/geometry.js';
import { toBufferGeometry } from '../render/batch.js';
import { dusty } from '../render/gust.js';
import { makeRng, clamp } from '../core/math.js';
import { LAYERS, L } from './layers.js';
import { MAP, FAR, ROADS, LOTS, BAY, PLAYS, RINKS, HUTS, KIOSKS, MARKET, FACTORY, COTTAGES, SHOPS, DOORS, LINES, SITES, ZEBRAS, SIGNS, ADS, at, toRoad, inLot, inApron, solid } from './plan.js';
import { Around } from './around.js';
import { furnishYards } from './yards.js';
import { ripple } from '../blast.js';
import { Herd } from '../render/herd.js';
import { LIT } from '../render/light.js';
import { SHARE } from '../render/mood.js';

const H = 2.7, BASE = 1.05, geo = (b) => toBufferGeometry(boxesMesh(b)), WOODY = 0xb98a58;
const rr = (a, b) => a + (b - a) * Math.random();

/** Материал для коробок со слоем и оттенком в атрибутах: одна отрисовка на предмет любой пестроты. */
export function surf(tex) {
  const m = new THREE.MeshStandardMaterial();
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uAlbedo: { value: tex.albedo }, uNormal: { value: tex.normal }, uScale: { value: tex.scale } });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aSurf; flat varying vec4 vS; varying vec2 vTuv; varying vec3 vO;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvS=aSurf; vTuv=uv; vO=position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nflat varying vec4 vS; varying vec2 vTuv; varying vec3 vO; uniform highp sampler2DArray uAlbedo; uniform highp sampler2DArray uNormal; uniform vec2 uScale[20]; vec4 gT, gTN;')
      .replace('#include <map_fragment>', `int li=int(vS.w*255.+.5); vec3 tc=vec3(vTuv*uScale[li],float(li)); gT=texture(uAlbedo,tc); if(li==${L.METAL}) gT.rgb=mix(vec3(.86,.85,.84),gT.rgb,.16+.5*smoothstep(.56,.70,texture(uAlbedo,vec3(vO.xy*.43+vO.z*.31,0.)).g)*step(vO.y,1.1)); gTN=texture(uNormal,tc); float mc=texture(uAlbedo,vec3(vO.xy*.071+vO.z*.05,0.)).g, st=texture(uAlbedo,vec3(vO.x*.4+vO.z*.4,vO.y*.03,0.)).g;
        diffuseColor.rgb=gT.rgb*gT.rgb*vS.rgb*vS.rgb*mix(.78,1.18,smoothstep(.44,.62,mc))*mix(.80,1.05,smoothstep(.45,.58,st))*gTN.b;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=gT.a;')
      .replace('#include <normal_fragment_maps>', '{ vec3 q0=dFdx(-vViewPosition), q1=dFdy(-vViewPosition); vec2 s0=dFdx(tc.xy), s1=dFdy(tc.xy); vec3 a=cross(q1,normal), b=cross(normal,q0); vec3 T=a*s0.x+b*s1.x, B=a*s0.y+b*s1.y; float dt=max(dot(T,T),dot(B,B)); float sc=dt==0.?0.:inversesqrt(dt); vec2 nn=gTN.xy*2.-1.; normal=normalize(T*sc*nn.x+B*sc*nn.y+normal*max(.3,1.-dot(nn,nn)*.5)); }');
  };
  m.customProgramCacheKey = () => 'surf';
  return pocked(dusty(m));
}

/** Дом второго ряда: [коробки, окна [x, y, z, w, h, сторона]]. */
function house(len, floors, seed, kind) {
  const R = makeRng(seed), b = [], win = [], h = BASE + floors * H, N = Math.round(len / 3.08), w = len / N, brick = kind === 1 || kind === 3, school = kind === 4, wall = brick ? L.SILICATE : school ? L.REDBRICK : L.MOSAIC, tone = [0xf3ead6, 0xf2ece0, 0xdfe6e6, 0xe9d9c4, 0xe8d2c0][kind], pal = [[0x7d9aa8, 0x8fa487, 0xb0a070, 0xa56a52, 0xd8d4c8], [0xa56a52, 0xb88a5a, 0xd8d4c8], [0x7d9aa8, 0x6b8698, 0xd8d4c8], [0x9a5a44, 0xd8d4c8], [0xffffff]][kind];
  b.push([0, h / 2, 0, len, h, 12, wall, tone], [0, 0.5, 0, len + 0.08, 1, 12.08, L.CONCRETE, 0x8d8981], [0, h + 0.03, 0, len - 0.1, 0.06, 11.9, L.ROOF, 0xffffff]);
  for (const s of [-1, 1]) b.push([0, h + 0.2, s * 5.95, len + 0.1, 0.5, 0.2, L.CONCRETE, 0xb4b0a6], [s * len / 2, h + 0.2, 0, 0.2, 0.5, 12.1, L.CONCRETE, 0xb4b0a6]);
  for (let x = -len / 2 + 5; x < len / 2; x += 7.7) b.push([x, h + 0.7, rrs(R, -2, 2), 1.3, 1.3, 0.7, L.SILICATE, 0xd8cbb8]);
  b.push([len * 0.2, h + 1.1, 2.5, 3.4, 2.1, 3, L.SILICATE, 0xd8cbb8]);
  for (const s of [-1, 1]) {
    for (let i = 0; i <= N; i++) b.push([-len / 2 + i * w, h / 2 + 0.5, s * 6, 0.035, h - 1, 0.03, L.CONCRETE, 0x4f4c47]);
    for (let f = 0; f <= floors; f++) b.push([0, BASE + f * H, s * 6, len, 0.035, 0.03, L.CONCRETE, 0x4f4c47]);
    for (let i = 0; i < N; i++) {
      const x = -len / 2 + (i + 0.5) * w, k = i % 5, stair = s > 0 && (school ? i === N >> 1 : k === 2);
      if (stair) b.push([x, 1.15, 6.03, 1.5, 2.2, 0.08, L.WOOD, 0x5a4636], [x, 2.55, 6.7, 2.6, 0.14, 1.5, L.CONCRETE, 0xa39f95]);
      for (let f = stair ? 1 : 0; f < floors; f++) {
        const y = BASE + f * H + (stair ? 0.1 : 1.5), ww = stair ? 1.0 : school ? 2.2 : k % 2 ? 1.45 : 1.7, wh = stair ? 0.9 : 1.45, fr = R() < 0.3 ? 0xf2f2ee : 0xcfc4ac;
        b.push([x, y, s * 6.0, ww + 0.14, wh + 0.14, 0.07, L.WOOD, fr], [x, y - wh / 2 - 0.1, s * 6.06, ww + 0.3, 0.04, 0.22, L.METAL, 0xa8aaa8]);
        for (const q of [-1, 1]) win.push([x + (q * ww) / 4, y, s * 6.045, ww / 2 - 0.07, wh - 0.02, s]);
        if (!stair && !school && f > 0 && (k === 1 || k === 3) && (s > 0 || floors < 6)) {
          const c = pal[R.int(pal.length)], yb = BASE + f * H + 0.08, z = s * 6.5; b.push([x, yb - 0.06, z, w - 0.2, 0.13, 1.05, L.CONCRETE, 0xaaa69c], [x, yb + 0.5, s * 7.0, w - 0.2, 0.92, 0.04, L.SHEET, c]);
          for (const q of [-1, 1]) b.push([x + q * (w / 2 - 0.12), yb + 0.5, z, 0.04, 0.92, 1, L.SHEET, c]);
          if (R() < 0.45) { for (const q of [-1, -0.33, 0.33, 1]) b.push([x + q * (w / 2 - 0.14), yb + 1.55, s * 7.0, 0.07, 1.25, 0.07, L.WOOD, fr]); b.push([x, yb + 2.2, s * 6.5, w - 0.2, 0.06, 1.1, L.METAL, 0x9a9c98]); win.push([x, yb + 1.56, s * 7.0, w - 0.34, 1.2, s]); }
        }
      }
    }
  }
  return { g: geo(b), win, h };
}
const rrs = (R, a, b) => a + (b - a) * R();

export class Quarter {
  constructor({ scene, tex, world, RAPIER: R, street, env }) {
    Object.assign(this, { scene, street, env }); const mat = this.mat = surf(tex), kinds = {}, W = []; this.list = [];
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), pm = new THREE.Matrix4();
    for (const [x, z, len, floors, a, kind] of FAR) {
      const K = kinds[`${len}${floors}${kind}`] ??= house(len, floors, len + floors + kind, kind), me = new THREE.Mesh(K.g, mat); me.position.set(x, 0, z); me.rotation.y = a; me.receiveShadow = me.castShadow = true; me.layers.enable(LIT); me.updateMatrixWorld(); scene.add(me);
      q.setFromAxisAngle(up, a); world.createCollider(R.ColliderDesc.cuboid(len / 2, K.h / 2, 6).setTranslation(x, K.h / 2, z).setRotation(q)); this.list.push({ x, z, a, len, h: K.h });
      for (const w of K.win) W.push(pm.copy(me.matrixWorld).multiply(m.makeRotationY(w[5] > 0 ? 0 : Math.PI).scale(new THREE.Vector3(w[3], w[4], 1)).setPosition(w[0], w[1], w[2])).clone());
    }
    // стёкла всех домов — одна отрисовка
    const g = new THREE.PlaneGeometry(1, 1), aG = this.aG = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, W.length) * 2), 2); g.setAttribute('aG', aG); this.uV = { value: new THREE.Vector3(1, 0, 0.24) };
    const gm = new THREE.MeshStandardMaterial({ color: 0x0d1318, roughness: 0.07, envMapIntensity: 1.25 });
    gm.onBeforeCompile = (sh) => {
      sh.uniforms.uV = this.uV; sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aG; flat varying vec2 vG; varying vec2 vQ;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvG=aG; vQ=uv;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nflat varying vec2 vG; varying vec2 vQ; uniform vec3 uV;')
        .replace('#include <color_fragment>', 'float cur=step(.35,fract(vG.x*7.))*step(abs(vQ.x-.5),.5-.28*fract(vG.x*13.)); diffuseColor.rgb=mix(mix(vec3(.20,.18,.15),vec3(.012,.016,.02),cur),vec3(.006),vG.y);')
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(roughness,.9,vG.y);')
        .replace('#include <emissivemap_fragment>', 'float on=step(1.-uV.z*mix(.35,1.,uV.y),vG.x)*uV.x; totalEmissiveRadiance+=mix(vec3(1.,.62,.28),vec3(.9,.86,.72),fract(vG.x*31.))*on*(.22+1.5*uV.y)*(.55+.45*vQ.y)*mix(1.,.45,cur);');
    };
    const im = this.glass = new THREE.InstancedMesh(g, gm, Math.max(1, W.length)); im.count = W.length; W.forEach((w, i) => { im.setMatrixAt(i, w); aG.setX(i, Math.random()); }); im.frustumCulled = false; scene.add(im); this.win = W.map((w) => [w.elements[12], w.elements[14]]);
    if (MAP.around) this.around = new Around({ scene, world, RAPIER: R, tex, list: MAP.around.list, uV: this.uV });
    this.signs(); this.decals(); this.yard(); this.wires(); this.curbs();
  }

  light(k, lamp) { this.uV.value.set(k, lamp, SHARE.value); this.signMat.emissiveIntensity = k * (0.1 + 1.25 * lamp); }
  /** Волна выбивает стёкла и здесь: чем дальше, тем реже. */
  shake(r, p, when) { const A = this.aG, rows = new Map(); this.win.forEach(([x, z], i) => { const d = Math.hypot(x - p.x, z - p.z); if (d < r && !A.getY(i) && Math.random() > (d / r) ** 1.6) { const k = Math.floor(d / 8), a = rows.get(k); if (a) a.push(i); else rows.set(k, [i]); } }); for (const [k, a] of rows) when(ripple(k * 8), () => { for (const i of a) A.setY(i, 1); A.needsUpdate = true; }); if (r > 60) this.around?.gust(p, r); }
  reset() { const A = this.aG; for (let i = 0; i < A.count; i++) A.setY(i, 0); A.needsUpdate = true; this.around?.mend(); this.nd = 0; this.dec.count = 0; this.mend(); for (const l of this.span) for (const w of l) w.visible = true; }

  // ---------------------------------------------------------------- след попадания на доме, который не рушится
  decals() {
    const cv = document.createElement('canvas'); cv.width = cv.height = 256; const g = cv.getContext('2d'), R = makeRng(4);
    for (let i = 0; i < 260; i++) { const a = R() * 6.28, r = 40 + 86 * R() ** 2; g.strokeStyle = `rgba(14,12,10,${0.10 + R() * 0.25})`; g.lineWidth = 1 + R() * 5; g.beginPath(); g.moveTo(128, 128); g.lineTo(128 + Math.cos(a) * r, 128 + Math.sin(a) * r); g.stroke(); }
    for (let i = 0; i < 260; i++) { const a = R() * 6.28, r = R() ** 0.6 * 84, q = 92 + R() * 74; g.fillStyle = `rgb(${q},${q * 0.96},${q * 0.9})`; g.beginPath(); g.ellipse(128 + Math.cos(a) * r, 128 + Math.sin(a) * r, 2 + R() * 11, 2 + R() * 9, R() * 3, 0, 7); g.fill(); }
    for (let i = 0; i < 60; i++) { const a = R() * 6.28, r = R() * 40, q = 14 + R() * 34; g.fillStyle = `rgba(${q},${q * 0.94},${q * 0.86},.85)`; g.beginPath(); g.ellipse(128 + Math.cos(a) * r, 128 + Math.sin(a) * r, 5 + R() * 15, 5 + R() * 12, R() * 3, 0, 7); g.fill(); }
    const map = new THREE.CanvasTexture(cv); map.colorSpace = THREE.SRGBColorSpace; const im = this.dec = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({ map, transparent: true, roughness: 0.97, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), 60); im.count = 0; im.frustumCulled = false; this.nd = 0; this.scene.add(im);
  }
  stamp(P, yaw, r) { const i = this.nd++ % 60, k = r * rr(1.9, 2.4); this.dec.setMatrixAt(i, new THREE.Matrix4().makeRotationY(yaw).multiply(new THREE.Matrix4().makeRotationZ(rr(0, 6.28))).scale(new THREE.Vector3(k, k, 1)).setPosition(...P)); this.dec.count = Math.min(60, this.nd); this.dec.instanceMatrix.needsUpdate = true; }
  /** Взрыв радиуса r у стены дальнего дома. Возвращает точку и нормаль, если задело. */
  scar(p, r) {
    const far = this.around?.hit(p, r * 0.6); if (far) { this.stamp(far.p, far.yaw, r); return { p: far.p, n: [Math.sin(far.yaw), 0, Math.cos(far.yaw)] }; }
    for (const h of this.list) {
      const c = Math.cos(h.a), s = Math.sin(h.a), dx = p.x - h.x, dz = p.z - h.z, x = dx * c - dz * s, z = dx * s + dz * c, ox = Math.abs(x) - h.len / 2, oz = Math.abs(z) - 6, end = ox > oz; if (Math.max(ox, oz) > r * 0.6 || p.y > h.h + 1) continue;
      const lx = end ? Math.sign(x) * (h.len / 2 + 0.03) : clamp(x, -h.len / 2 + 1, h.len / 2 - 1), lz = end ? clamp(z, -5, 5) : Math.sign(z) * 6.09, yaw = h.a + (end ? Math.sign(x) * Math.PI / 2 : z > 0 ? 0 : Math.PI), y = clamp(p.y, r * 0.4, h.h - 0.3), P = [h.x + lx * c + lz * s, y, h.z - lx * s + lz * c];
      this.stamp(P, yaw, r);
      const A = this.aG; this.win.forEach(([wx, wz], n) => { if (Math.hypot(wx - p.x, wz - p.z) < r * 4) A.setY(n, 1); }); A.needsUpdate = true; return { p: P, n: [Math.sin(yaw), 0, Math.cos(yaw)] };
    }
    return null;
  }

  // ---------------------------------------------------------------- улица: всё это можно разнести
  /** Поставить одинаковые предметы: list — [x, z, угол], boxes — коробки со слоем и цветом, extra — готовые куски геометрии. */
  same(kind, list, boxes, o, extra = []) {
    const g = boxes.length || extra.length ? mergeGeometries([...(boxes.length ? [geo(boxes)] : []), ...extra]) : null;
    return list.map(([x, z, a]) => this.street.item({ kind, key: o.key, x, z, a, h: o.h || 2 * o.box[1], mesh: [[g, o.mat || this.mat], ...(o.also || [])], boxes: [...boxes, ...(o.more || [])], box: o.box, cy: o.cy ?? o.box[1], m: o.m || 200, near: o.near ?? 2, far: o.far ?? 5, tough: o.tough, big: o.big, see: o.see }));
  }

  yard() {
    const S = this.street, bar = (x, y, z, sx, sy, sz, c) => [x, y, z, sx, sy, sz, L.METAL, c], B = 0x3f74a8, Y = 0xd8a826, Rd = 0xb8392c, G = 0x4f8a4a, W = 0xe4e2da, CON = 0xa8a49a;
    const M4 = THREE.Matrix4, turn = (b, m) => geo(b).applyMatrix4(m), Rx = (a, x, y, z) => new M4().makeRotationX(a).setPosition(x, y, z), Ry = (a, x = 0, y = 0, z = 0) => new M4().makeRotationY(a).setPosition(x, y, z), Rz = (a, x, y, z = 0) => new M4().makeRotationZ(a).setPosition(x, y, z);
    const by = ([x, z, a], u, v, b = 0) => [x + u * Math.cos(a) + v * Math.sin(a), z - u * Math.sin(a) + v * Math.cos(a), a + b], grid = (n, f) => Array.from({ length: n }, (_, i) => f(i));

    // трансформаторные подстанции: разнёс — квартал без света
    this.same('tp', HUTS.tp, [[0, 1.5, 0, 3.2, 3, 3.2, L.SILICATE, 0xd8cdbc], [0, 3.08, 0, 3.6, 0.16, 3.6, L.CONCRETE, 0xa39f95], [0, 1.1, 1.63, 1.5, 2.1, 0.06, L.METAL, 0x6f7f74], [0, 1.45, 1.68, 0.36, 0.36, 0.02, L.METAL, 0xe8c020], [1.2, 2.3, 1.62, 0.5, 0.4, 0.05, L.METAL, 0x55595a], [-1.2, 2.3, 1.62, 0.5, 0.4, 0.05, L.METAL, 0x55595a]], { key: 'tp', box: [1.6, 1.55, 1.6], near: 3.2, far: 3.2, tough: 3e4, h: 3, big: 1 });
    // остановки
    this.same('shop', HUTS.stop, [[0, 1.25, -0.9, 4, 2.5, 0.12, L.CONCRETE, 0x9fb0b4], [-1.95, 1.25, -0.2, 0.12, 2.5, 1.5, L.CONCRETE, 0xb8b2a4], [1.95, 1.25, -0.2, 0.12, 2.5, 1.5, L.CONCRETE, 0xb8b2a4], [0, 2.56, 0, 4.5, 0.14, 2.4, L.CONCRETE, CON], [0, 0.48, -0.5, 3.2, 0.06, 0.42, L.WOOD, WOODY], [-1.2, 0.22, -0.5, 0.1, 0.45, 0.35, L.CONCRETE, 0x999999], [1.2, 0.22, -0.5, 0.1, 0.45, 0.35, L.CONCRETE, 0x999999]], { key: 'stop', box: [2.05, 1.3, 0.95], near: 2.8, far: 2.8, tough: 2.5e4, h: 2.6, big: 1 });

    // ларьки с прилавком и товаром за стеклом
    const goods = (n, x0, y, z, step, pal) => grid(n, (i) => [x0 + i * step, y, z, step * 0.62, 0.26, 0.2, L.WHITEWASH, pal[i % pal.length]]), pal = [0xc04030, 0xe0c040, 0x4080b0, 0x60a050, 0xe8e4d8];
    [0xd9d4c4, 0xb9c8cc, 0xd8c8a0].forEach((skin, n) => {
      const list = KIOSKS.filter((_, i) => i % 3 === n), c = [0x2f7a8a, 0xa03a2a, 0x4f7a3a][n], it = this.same('shop', list, [[-2.94, 1.5, 0, 0.12, 2.9, 3, L.SHEET, skin], [2.94, 1.5, 0, 0.12, 2.9, 3, L.SHEET, skin], [0, 1.5, -1.45, 5.9, 2.9, 0.12, L.SHEET, skin], [0, 3.02, 0.1, 6.3, 0.16, 3.6, L.METAL, 0x8f9a9c], [0, 0.1, 0, 5.9, 0.2, 3, L.CONCRETE, 0x9b978d], [-0.9, 0.55, 1.45, 3.9, 0.9, 0.08, L.SHEET, c], [-2.8, 1.6, 1.45, 0.1, 2.8, 0.1, L.METAL, 0xe8e8e4], [-0.9, 1.75, 1.45, 0.07, 1.5, 0.07, L.METAL, 0xe8e8e4], [1.1, 1.5, 1.45, 0.12, 2.9, 0.1, L.METAL, 0xe8e8e4], [1.95, 1.15, 1.45, 1.4, 2.1, 0.06, L.METAL, 0x6a5040], [-0.9, 1.1, 0.5, 3.6, 1.0, 0.5, L.WOOD, WOODY], [-0.9, 2.0, -1.2, 4, 0.05, 0.4, L.WOOD, WOODY], [-0.9, 1.4, -1.2, 4, 0.05, 0.4, L.WOOD, WOODY], ...goods(8, -2.7, 2.17, -1.2, 0.5, pal), ...goods(8, -2.6, 1.56, -1.2, 0.5, pal.slice(1)), ...goods(5, -2.3, 1.74, 0.55, 0.6, pal.slice(2))], { key: 'kiosk', box: [3, 1.55, 1.55], near: 3.6, far: 3.6, tough: 3e4, h: 3, big: 1 }, [turn([bar(0, 0, 0, 4.1, 0.04, 1.3, c)], Rx(0.3, -0.9, 2.42, 2.05))]);
      it.forEach((o, i) => { o.extras = [[this.plate(list[i][3], list[i][4], 4.4, 0.62), this.signMat, new M4().makeTranslation(-0.3, 2.68, 1.58)]]; });
    });

    // рынок: ряды прилавков под полосатыми навесами
    const Mk = MARKET || { nx: 0, nz: 0 }, rows = []; for (let i = 0; i < Mk.nx; i++) for (let j = 0; j < Mk.nz; j++) rows.push([...at(Mk, (i - (Mk.nx - 1) / 2) * Mk.dx, (j - (Mk.nz - 1) / 2) * Mk.dz), j % 2 ? Math.PI : 0]);
    [[0xc23a2c, 0], [0x2f6fa8, 1], [0x3f8a4a, 2]].forEach(([c, n]) => {
      const fruit = [[0xd06a20, 0xc02a20, 0x8ab03a], [0xe0c030, 0x5a8a30, 0x7a2a4a], [0xb8763a, 0xd8d0b8, 0xc02a20]][n], roof = []; for (let i = 0; i < 6; i++) for (const s of [-1, 1]) roof.push(turn([[0, 0, 0, 0.6, 0.02, 1.3, L.FABRIC, i % 2 ? 0xe8e4d8 : c]], Rx(s * 0.32, -1.5 + i * 0.6, 2.42, s * 0.6)));
      this.same('play', rows.filter((_, i) => i % 3 === n), [...[-1.75, 1.75].flatMap((x) => [-1.1, 1.1].map((z) => bar(x, 1.1, z, 0.05, 2.2, 0.05, 0xb0b4b4))), bar(0, 2.62, 0, 3.6, 0.05, 0.05, 0xb0b4b4), bar(0, 2.2, 1.1, 3.6, 0.04, 0.04, 0xb0b4b4), bar(0, 2.2, -1.1, 3.6, 0.04, 0.04, 0xb0b4b4), [0, 0.8, 0.5, 3.4, 0.05, 0.9, L.WOOD, WOODY], [0, 0.42, 0.9, 3.4, 0.72, 0.03, L.FABRIC, c], ...grid(5, (i) => [-1.36 + i * 0.68, 0.94, 0.5, 0.58, 0.2, 0.78, L.WOOD, 0xa88858]), ...grid(5, (i) => [-1.36 + i * 0.68, 1.05, 0.5, 0.5, 0.06, 0.7, L.WHITEWASH, fruit[i % 3]]), [1.2, 0.25, -0.7, 0.6, 0.5, 0.5, L.WOOD, 0x9a7a50], [0.4, 0.2, -0.8, 0.5, 0.4, 0.4, L.WOOD, 0xb08a58]], { key: 'stall', box: [1.8, 1.25, 1.15], m: 130, near: 2.4, far: 6, h: 2.5, see: 130 }, roof);
    });

    // детские площадки
    const P = PLAYS, few = (k, r) => P.filter((_, i) => i % k === r), put = (list, u, v, b) => list.map((p) => by(p, u, v, b));
    this.same('play', put(P, -5.2, -0.9, 0.4), [bar(-1.2, 1.5, 0.35, 0.05, 2.9, 0.05, B), bar(-1.2, 1.5, -0.35, 0.05, 2.9, 0.05, B), bar(-0.5, 1.2, 0.35, 0.05, 2.4, 0.05, B), bar(-0.5, 1.2, -0.35, 0.05, 2.4, 0.05, B), bar(-0.85, 1.55, 0, 0.75, 0.05, 0.75, Y), bar(-0.85, 2.95, 0, 0.9, 0.05, 0.9, Rd), ...[0.35, 0.7, 1.05, 1.4].map((y) => bar(-1.2, y, 0, 0.05, 0.05, 0.7, Rd))], { key: 'slide', box: [1.3, 1.1, 0.4], m: 120, near: 2, far: 6, see: 90, more: [[0.8, 0.9, 0, 2.6, 0.04, 0.6, L.METAL, 0xb8bcc0]] }, [turn([bar(0, 0, 0, 2.7, 0.03, 0.6, 0xc4c8cc), bar(0, 0.12, 0.31, 2.7, 0.22, 0.03, Rd), bar(0, 0.12, -0.31, 2.7, 0.22, 0.03, Rd)], Rz(-0.58, 0.62, 0.85))]);
    this.same('play', put(P, -1.2, 4, -0.2), [bar(0, 2.3, 0, 3.4, 0.07, 0.07, Rd), ...[-0.8, 0.8].flatMap((x) => [bar(x - 0.22, 1.42, 0, 0.018, 1.75, 0.018, 0x666666), bar(x + 0.22, 1.42, 0, 0.018, 1.75, 0.018, 0x666666), [x, 0.55, 0, 0.5, 0.04, 0.22, L.WOOD, G]])], { key: 'swing', box: [1.75, 1.15, 0.5], m: 90, near: 2, far: 6, see: 90 }, [-1.65, 1.65].flatMap((x) => [0.3, -0.3].map((r) => turn([bar(0, 0, 0, 0.07, 2.42, 0.07, B)], Rx(r, x, 1.15, -r * 1.2)))));
    this.same('play', put(P, -0.6, -1.2, 0.15), [[0, 0.14, 1.2, 2.6, 0.28, 0.12, L.WOOD, Rd], [0, 0.14, -1.2, 2.6, 0.28, 0.12, L.WOOD, Rd], [1.24, 0.14, 0, 0.12, 0.28, 2.3, L.WOOD, Y], [-1.24, 0.14, 0, 0.12, 0.28, 2.3, L.WOOD, Y], [0, 0.07, 0, 2.3, 0.14, 2.3, L.DIRT, 0xf5dfae]], { key: 'sand', box: [1.3, 0.14, 1.25], m: 160, near: 1.8, far: 4 });
    this.same('play', put([...few(3, 0), ...few(3, 1)], 4.1, 2.4), [bar(0, 0.35, 0, 0.16, 0.7, 0.16, B), bar(0, 0.3, 0, 1.3, 0.05, 1.3, Rd)], { key: 'merry', box: [0.95, 0.4, 0.95], m: 140, near: 1.8, far: 5, more: [[0.7, 0.5, 0, 0.5, 0.05, 0.3, L.METAL, Y], [-0.7, 0.5, 0, 0.5, 0.05, 0.3, L.METAL, G]] }, grid(8, (i) => turn([bar(0.72, 0.5, 0, 0.5, 0.05, 0.3, i % 2 ? Y : G), bar(0.5, 0.75, 0, 0.04, 0.5, 0.04, B)], Ry(i * 0.785))));
    const rk = []; for (let i = 0; i < 8; i++) for (let y = 0; y < 5; y++) { const r = [0.85, 0.85, 0.85, 0.6, 0.3], a = i * 0.785, q = r[y + 1] ?? 0.02; rk.push(turn([bar(0, 0, 0, 0.045, 1.02, 0.045, y % 2 ? Rd : 0xd8d8d4)], Ry(-a).multiply(new M4().makeRotationZ(y > 1 ? (r[y] - q) * 0.95 : 0)).setPosition((Math.cos(a) * (r[y] + q)) / 2, 0.55 + y, (Math.sin(a) * (r[y] + q)) / 2)), turn([bar(0, 0, 0, 0.035, 0.035, r[y] * 0.79, B)], Ry(-a - 0.39, Math.cos(a + 0.39) * r[y] * 0.93, 0.1 + y, Math.sin(a + 0.39) * r[y] * 0.93))); }
    this.same('play', put(few(3, 0), 4.3, -2.9), [bar(0, 0.05, 0, 1.2, 0.05, 1.2, B)], { key: 'rocket', box: [0.8, 2.4, 0.8], m: 190, near: 2.2, far: 6, h: 5, more: grid(14, (i) => bar(Math.cos(i) * 0.7, 0.5 + (i % 5), Math.sin(i) * 0.7, 0.05, 1, 0.05, i % 2 ? Rd : B)) }, rk); // ракета-лазалка
    this.same('play', put([...few(3, 1), ...few(3, 2)], 4.2, -2.6, 0.5), [bar(0, 0.28, 0, 0.12, 0.56, 0.12, B), [-1.5, 0.98, 0, 0.34, 0.04, 0.26, L.WOOD, Rd], [1.5, 0.3, 0, 0.34, 0.04, 0.26, L.WOOD, Y]], { key: 'seesaw', box: [1.5, 0.4, 0.15], m: 60, near: 1.8, far: 6, more: [[0, 0.6, 0, 3.2, 0.07, 0.12, L.WOOD, G]] }, [turn([[0, 0, 0, 3.4, 0.07, 0.14, L.WOOD, G]], Rz(-0.22, 0, 0.6))]); // качели-балансир
    this.same('play', put(few(3, 2), 4.4, 2.6, 1.4), [...[-1.6, 1.6].flatMap((x) => [bar(x, 1.1, -0.4, 0.06, 2.2, 0.06, B), bar(x, 1.1, 0.4, 0.06, 2.2, 0.06, B)]), bar(0, 2.2, -0.4, 3.3, 0.05, 0.05, Y), bar(0, 2.2, 0.4, 3.3, 0.05, 0.05, Y), ...grid(9, (i) => bar(-1.4 + i * 0.35, 2.2, 0, 0.035, 0.035, 0.8, Rd)), ...[0.5, 1, 1.5].map((y) => bar(-1.6, y, 0, 0.04, 0.04, 0.8, Rd))], { key: 'monkey', box: [1.65, 1.1, 0.42], m: 90, near: 1.9, far: 6 }); // рукоход
    // вкопанные крашеные покрышки
    const tires = []; for (const p of P) for (let i = 0; i < 11; i++) { const a = (i / 11) * 4.6 + 1.1; tires.push(by(p, Math.cos(a) * 7.3, Math.sin(a) * 5.9, -a + 1.57)); } for (const { s, u } of DOORS) for (const q of [-3.1, 3.1]) tires.push([...at(s, u + q, 10), s.yaw]);
    const ring = new THREE.TorusGeometry(0.27, 0.1, 7, 14).translate(0, 0.08, 0), cA = new Float32Array(ring.attributes.position.count * 3); for (let i = 0; i < ring.attributes.position.count; i++) cA.set(ring.attributes.position.getX(i) > 0 ? [0.72, 0.71, 0.68] : [0.16, 0.34, 0.5], i * 3); ring.setAttribute('color', new THREE.BufferAttribute(cA, 3));
    this.same('play', tires.filter(([x, z]) => !this.env.surface(x, z)[1] || true), [], { mat: dusty(new THREE.MeshStandardMaterial({ roughness: 0.85, vertexColors: true })), box: [0.33, 0.2, 0.09], cy: 0.2, h: 0.5, m: 14, near: 1.2, far: 7, more: [[0, 0.2, 0, 0.6, 0.35, 0.12, L.ROOF, 0x555555]] }, [ring]);

    // палисадники под окнами
    const beds = []; for (const s of SITES) for (const u of s.n > 1 ? [-14.3, -11.9, -3.5, -1.1, 1.3, 3.7, 11.9, 14.3] : [-6.6, -4.2, 4.2, 6.6]) beds.push([...at(s, u, 9.5), s.yaw]);
    this.same('play', beds, [bar(0, 0.62, 0, 2.3, 0.04, 0.03, G), bar(0, 0.2, 0, 2.3, 0.04, 0.03, G), ...grid(12, (i) => bar(-1.1 + i * 0.2, 0.38, 0, 0.022, 0.66, 0.022, G)), bar(-1.15, 0.4, 0, 0.06, 0.8, 0.06, G)], { box: [1.15, 0.38, 0.04], m: 28, near: 1.5, far: 6, h: 1 });
    // хоккейные коробки
    const side = [], goals = []; for (const r of RINKS) { const { hx, hz } = r; for (let i = 0; i < 8; i++) for (const s of [-1, 1]) side.push([...at(r, -hx + 1.19 + i * 2.375, s * hz), r.yaw]); for (let i = 0; i < 4; i++) for (const s of [-1, 1]) if (i !== 1 || s < 0) side.push([...at(r, s * hx, -hz + 1.23 + i * 2.45), r.yaw + Math.PI / 2]); for (const s of [-1, 1]) goals.push([...at(r, s * (hx - 1.4), 0), r.yaw + (s * Math.PI) / 2]); }
    this.same('play', side, [[0, 0.3, 0, 2.36, 0.34, 0.035, L.WOOD, 0x4f86a8], [0, 0.66, 0, 2.36, 0.34, 0.035, L.WOOD, 0xe6e2d6], [0, 1.02, 0, 2.36, 0.34, 0.035, L.WOOD, 0x4f86a8], [0, 1.22, 0, 2.38, 0.05, 0.07, L.WOOD, 0xb03428], ...[-1.1, 0, 1.1].map((x) => [x, 0.6, 0.06, 0.07, 1.2, 0.07, L.WOOD, 0x8a7a62])], { box: [1.18, 0.62, 0.06], m: 55, near: 2, far: 5.5, see: 130 });
    this.same('play', goals, [bar(-0.9, 0.62, 0, 0.06, 1.24, 0.06, Rd), bar(0.9, 0.62, 0, 0.06, 1.24, 0.06, Rd), bar(0, 1.24, 0, 1.86, 0.06, 0.06, Rd), bar(0, 0.03, 0.7, 1.8, 0.04, 0.04, 0xcccccc), bar(-0.9, 0.4, 0.45, 0.03, 0.8, 0.5, 0xcccccc), bar(0.9, 0.4, 0.45, 0.03, 0.8, 0.5, 0xcccccc)], { key: 'goal', box: [0.95, 0.63, 0.35], m: 45, near: 2, far: 6 });
    // сушилки с бельём за домами
    this.same('play', SITES.filter((_, i) => i % 2 === 0).map((s, i) => [...at(s, (i % 2 ? 4.5 : -4.5) * s.n, -15), s.yaw + 0.2]).filter(([x, z]) => toRoad(x, z) > 2.4 && !inLot(x, z, 2) && !solid(x, z, 1.5)), [bar(-2, 1, 0, 0.07, 2, 0.07, B), bar(2, 1, 0, 0.07, 2, 0.07, B), bar(-2, 1.98, 0, 0.05, 0.05, 1.1, B), bar(2, 1.98, 0, 0.05, 0.05, 1.1, B), ...[-0.5, 0, 0.5].map((z) => bar(0, 1.97, z, 4, 0.012, 0.012, 0x888888)), [-1.1, 1.35, 0.5, 1.3, 1.2, 0.015, L.FABRIC, 0xf2f2ee], [0.5, 1.5, 0.5, 1.0, 0.9, 0.015, L.FABRIC, 0xa9c4dc], [-0.9, 1.55, 0, 0.5, 0.8, 0.015, L.FABRIC, 0xc86a5a], [-0.1, 1.6, 0, 0.5, 0.7, 0.015, L.FABRIC, 0xf0e2b8], [1.1, 1.3, -0.5, 1.2, 1.3, 0.015, L.FABRIC, 0xe8dcd8]], { box: [2.05, 1, 0.5], m: 50, near: 1.8, far: 6 });

    // частный сектор: штакетник с калитками, сараи, теплицы, поленницы
    const pick = [], gate = [], shed = [], glassH = [], logs = [], xs = [9.4, 26, 48.5, 71, 92.6];
    if (FACTORY) for (const n of [1, -1]) { // ряд домов к северу и к югу от просёлка
      const z0 = -73 - n * 3.3, z1 = n > 0 ? -95.6 : -49.2, len = Math.abs(z1 - z0), nz = Math.round(len / 2.4);
      for (const x of xs) for (let i = 0; i < nz; i++) pick.push([x, z0 + Math.sign(z1 - z0) * (i + 0.5) * (len / nz), Math.PI / 2, len / nz]);
      for (let k = 0; k < 4; k++) { const a = xs[k], b = xs[k + 1], nx = Math.round((b - a) / 2.4), d = (b - a) / nx, cx = COTTAGES[n > 0 ? k : k + 4][0] + 1.9; let best = 0; for (let i = 0; i < nx; i++) if (Math.abs(a + (i + 0.5) * d - cx) < Math.abs(a + (best + 0.5) * d - cx)) best = i; for (let i = 0; i < nx; i++) { const x = a + (i + 0.5) * d; (i === best ? gate : pick).push([x, z0, n > 0 ? 0 : Math.PI]); pick.push([x, z1, 0]); }
        shed.push([b - 2.6, z1 + n * 2.4, n > 0 ? 0 : Math.PI]); glassH.push([a + 2.4, z0 - n * 5.6, 0]); logs.push([a + 1.4, z0 - n * 12, Math.PI / 2]); }
    }
    if (!FACTORY) for (const [x, z, a] of COTTAGES) { // участок вокруг дома: где забор упирается в дорогу или соседа, там его нет
      const c = { c: [x, z], yaw: a }, ok = (q) => toRoad(...q) > 1 && !solid(...q, 0.3) && !inLot(...q, 0.5), side = (list, u, v, b) => { const p = at(c, u, v); if (ok(p)) list.push([...p, a + b]); };
      for (let i = 0; i < 7; i++) { const u = (i - 3) * 2.42; side(i === 4 ? gate : pick, u, 9.6, 0); side(pick, u, -9.6, 0); } for (let i = 0; i < 8; i++) for (const s of [-1, 1]) side(pick, s * 8.5, (i - 3.5) * 2.4, Math.PI / 2); side(shed, -6, -7.6, 0); side(logs, 6.6, -4, Math.PI / 2);
    }
    this.same('play', pick, [[0, 0.36, 0, 2.42, 0.08, 0.05, L.WOOD, 0x8a7a62], [0, 0.98, 0, 2.42, 0.08, 0.05, L.WOOD, 0x8a7a62], [-1.16, 0.65, -0.05, 0.1, 1.3, 0.1, L.WOOD, 0x6f6250], ...grid(15, (i) => [-1.12 + i * 0.16, 0.68 + (i % 2) * 0.02, 0.04, 0.1, 1.2, 0.02, L.WOOD, [0x8fa88c, 0x86a084, 0x98b094][i % 3]])], { key: 'fence', box: [1.2, 0.65, 0.06], m: 32, near: 1.7, far: 6, see: 130 });
    this.same('play', gate, [[-1.1, 0.9, 0, 0.14, 1.8, 0.14, L.WOOD, 0x6f6250], [0.1, 0.9, 0, 0.14, 1.8, 0.14, L.WOOD, 0x6f6250], [0.66, 0.68, 0.02, 1, 1.25, 0.04, L.WOOD, 0x8fa88c]], { box: [0.08, 0.9, 0.08], m: 30, near: 1.7, far: 6, see: 130 });
    this.same('shed', shed, [[0, 1.05, 0, 3.2, 2.1, 2.4, L.WOOD, 0x9a8468], [0.6, 0.95, 1.22, 0.9, 1.8, 0.05, L.WOOD, 0x6a5440], [-0.8, 1.35, 1.22, 0.5, 0.45, 0.04, L.METAL, 0x1c2428]], { key: 'shed', box: [1.6, 1.1, 1.2], m: 420, near: 2.8, far: 3.2, tough: 9000, big: 1 }, [turn([[0, 0, 0, 3.7, 0.07, 3, L.SHEET, 0x8c8f8e]], Rx(-0.16, 0, 2.28, 0))]);
    this.same('play', glassH, [...grid(5, (i) => [[-1.15, 0.85, -2 + i, 0.04, 1.7, 0.04], [1.15, 0.85, -2 + i, 0.04, 1.7, 0.04]]).flat().map((q) => [...q, L.METAL, W]), bar(0, 2.2, 0, 0.05, 0.05, 4.1, W), bar(-1.15, 1.7, 0, 0.04, 0.04, 4.1, W), bar(1.15, 1.7, 0, 0.04, 0.04, 4.1, W), [-1.15, 0.85, 0, 0.012, 1.6, 4, L.WHITEWASH, 0xc8dcd8], [1.15, 0.85, 0, 0.012, 1.6, 4, L.WHITEWASH, 0xc8dcd8], [0, 0.12, 0, 2, 0.24, 3.8, L.DIRT, 0xd8c8a8]], { key: 'green', box: [1.2, 1.1, 2.05], m: 110, near: 2.4, far: 5, see: 130 }, [-1, 1].map((s) => turn([[0, 0, 0, 1.26, 0.012, 4.1, L.WHITEWASH, 0xc8dcd8]], Rz(s * 0.41 * -1, s * 0.57, 1.95))));
    this.same('play', logs, grid(24, (i) => [-1.05 + (i % 8) * 0.3, 0.16 + Math.floor(i / 8) * 0.28, 0, 0.26, 0.25, 0.5 + (i % 3) * 0.04, L.WOOD, [0xb08a5a, 0x9a7448, 0xc09a68][i % 3]]), { key: 'logs', box: [1.2, 0.45, 0.28], m: 260, near: 1.6, far: 5 });

    // завод: бетонный забор, ворота, цистерны, штабеля плит и колец
    if (FACTORY) { const [x0, z0, x1, z1] = FACTORY.box, [gx, gz, gw] = FACTORY.gate, wall = [], strip = (a, b, fix, alongX) => { const n = Math.round((b - a) / 4), d = (b - a) / n; for (let i = 0; i < n; i++) { const t = a + (i + 0.5) * d; wall.push(alongX ? [t, fix, 0] : [fix, t, Math.PI / 2]); } };
    strip(z0, gz - gw / 2, x0, false); strip(gz + gw / 2, z1, x0, false); strip(z0, z1, x1, false); strip(x0, x1, z0, true); strip(x0, x1, z1, true);
    this.same('shed', wall, [[0, 1.3, 0, 3.96, 2.3, 0.1, L.CONCRETE, 0xc4c0b4], [0, 0.22, 0, 4, 0.44, 0.34, L.CONCRETE, 0x9a968c], [-1.96, 1.3, 0, 0.12, 2.5, 0.18, L.CONCRETE, 0xa8a498], ...grid(3, (i) => grid(4, (j) => [-1.35 + j * 0.9, 0.85 + i * 0.66, 0, 0.5, 0.3, 0.2, L.CONCRETE, 0xbab6aa])).flat(), bar(0, 2.68, 0, 4, 0.02, 0.02, 0x6a6a66), bar(0, 2.84, 0, 4, 0.02, 0.02, 0x6a6a66)], { key: 'wall', box: [2, 1.25, 0.12], m: 1900, near: 2.6, far: 3.4, tough: 2e4, h: 2.6, big: 1, see: 260 });
    this.same('pole', [[gx, gz - gw / 2, 0], [gx, gz + gw / 2, 0]], [[0, 1.6, 0, 0.5, 3.2, 0.5, L.REDBRICK, 0xffffff], [0, 3.25, 0, 0.6, 0.12, 0.6, L.CONCRETE, CON]], { box: [0.25, 1.6, 0.25], m: 900, near: 1.6, far: 2.4, h: 3 });
    this.same('play', [[gx - 0.3, gz - gw / 2 - 2.2, -Math.PI / 2]], [bar(0, 1.3, 0, 3.9, 2.4, 0.06, 0x4f7a6a), bar(0, 2.5, 0, 4, 0.1, 0.1, 0x3a5a50)], { box: [1.95, 1.25, 0.05], m: 140, near: 2, far: 5 });
    const tank = mergeGeometries([new THREE.CylinderGeometry(3.3, 3.3, 6.4, 28, 1).translate(0, 3.4, 0), new THREE.ConeGeometry(3.4, 0.7, 28).translate(0, 6.95, 0), new THREE.CylinderGeometry(3.6, 3.6, 0.2, 28).translate(0, 0.1, 0), ...[1.7, 3.4, 5.1].map((y) => new THREE.TorusGeometry(3.31, 0.045, 5, 28).rotateX(Math.PI / 2).translate(0, y, 0)), ...grid(15, (i) => new THREE.BoxGeometry(0.5, 0.03, 0.03).translate(0, 0.5 + i * 0.44, 3.5)), ...[-0.25, 0.25].map((x) => new THREE.BoxGeometry(0.04, 6.6, 0.04).translate(x, 3.5, 3.5))].map((g) => g.index ? g : g));
    this.same('tank', FACTORY.tanks.map(([x, z]) => [x, z, Math.PI / 2]), [], { mat: S.clad('METAL', 0xc8ccca, 0.6, 0.15, true), key: 'tank', box: [3, 3.4, 3], h: 6.8, m: 9000, near: 4.6, far: 4.6, tough: 6e4, big: 1, see: 300, more: grid(26, (i) => [Math.cos(i * 0.9) * 3, 0.9 + (i % 4) * 1.6, Math.sin(i * 0.9) * 3, 1.4, 1.5, 0.05, L.METAL, 0xc8ccca]) }, [tank]);
    const Hc = FACTORY.hall.c, Sc = FACTORY.shed.c;
    this.same('stack', [[118, -12, 0.05], [118, -20, -0.04], [152, -32, 0.02], [152.5, -24, 1.6], [150, 0, 0.1], [113, 44, 0.03], [113, 50, -0.02], [155, 46, 1.5]], [...grid(5, (i) => [0, 0.26 + i * 0.3, 0, 5.6, 0.2, 1.5, L.CONCRETE, [0xb8b4a8, 0xaca89c, 0xc0bcb0][i % 3]]), ...grid(5, (i) => [[-2, 0.1 + i * 0.3, 0, 0.1, 0.1, 1.4], [2, 0.1 + i * 0.3, 0, 0.1, 0.1, 1.4]]).flat().map((q) => [...q, L.WOOD, 0x8a7a62])], { key: 'slabs', box: [2.8, 0.78, 0.75], m: 7000, near: 2.6, far: 2.6, tough: 5e4, big: 1, see: 160 });
    const pipe = new THREE.CylinderGeometry(0.8, 0.8, 0.95, 20, 1, true), inner = new THREE.CylinderGeometry(0.7, 0.7, 0.95, 20, 1, true).scale(-1, 1, 1), lip = new THREE.RingGeometry(0.7, 0.8, 20).rotateX(-Math.PI / 2).translate(0, 0.475, 0), full = mergeGeometries([pipe, inner, lip]);
    this.same('stack', [[150.5, 6, 0], [152.6, 7, 0], [151, 9, 0], [Sc[0] - 20, Sc[1] + 14, 0], [Sc[0] - 18, Sc[1] + 15.5, 0], [124, -52, 0], [126, -51.4, 0], [125, -49.6, 0]], [], { mat: S.clad('CONCRETE', 0xb4b0a4, 1.4), key: 'rings', box: [0.7, 0.95, 0.7], h: 1.9, m: 1400, near: 2, far: 4, big: 1, more: grid(8, (i) => [Math.cos(i * 0.785) * 0.72, 0.95, Math.sin(i * 0.785) * 0.72, 0.5, 1.8, 0.1, L.CONCRETE, 0xb4b0a4]) }, [full.clone().translate(0, 0.475, 0), full.clone().translate(0, 1.43, 0)]); void Hc; }

    // знаки, рекламные щиты, клумбы
    const signs = SIGNS || [[-29.6, 91.8, 0, 0], [8.4, 91.9, 0, 0], [-25, 92.6, 1.57, 1], [-23, 104.2, -1.57, 1], [13, 92.6, 1.57, 1], [15, 104.2, -1.57, 1], [-41.5, -13.2, 1.57, 2], [-77, 13, 1.57, 2], [40.6, -12.6, 1.57, 2], [103, 92.6, 0, 0], [7.6, -11, 0, 3], [7.4, 19, 0, 3], [-39.3, 21, Math.PI, 3]];
    for (let k = 0; k < 4; k++) this.same('play', signs.filter((q) => q[3] === k), [bar(0, 1.25, 0, 0.05, 2.5, 0.05, 0xb8b8b4)], { box: [0.05, 1.25, 0.05], m: 16, near: 1.2, far: 6, h: 2.5, see: 120, also: [[new THREE.PlaneGeometry(0.66, 0.66).translate(0, 2.25, 0.04), new THREE.MeshStandardMaterial({ map: this.badge(k), roughness: 0.5, side: THREE.DoubleSide, transparent: true, alphaTest: 0.5 })]] });
    const ads = ADS || [[-74, 91.6, 0.25, 'ЗАВОД ЖБИ', 'Плиты, кольца, забор', '#1f4f7a'], [60, 91, -0.2, 'ОКНА · ДВЕРИ', 'Ставим за один день', '#a8441c'], [-27.5, -52, 1.2, 'НОВЫЙ РАЙОН', 'Дома, которые стоят', '#2f6a3a']], boards = this.same('play', ads, [bar(0, 1.7, -0.1, 0.24, 3.4, 0.24, 0x5a6266), bar(0, 4.3, -0.06, 5.2, 2.7, 0.14, 0x6a7276), bar(0, 2.92, 0.1, 5.2, 0.06, 0.4, 0x4a5256)], { box: [0.3, 2.6, 0.15], m: 480, near: 2.4, far: 3.6, h: 5.6, big: 1, see: 200 });
    boards.forEach((o, i) => { o.extras = [[new THREE.PlaneGeometry(5, 2.5), this.board(...ads[i].slice(3)), new M4().makeTranslation(0, 4.3, 0.02)]]; });
    furnishYards(this, MAP.YARD);
    const pots = SHOPS.flatMap(([x, z, a, n]) => grid(n + 1, (i) => [x + (i - n / 2) * 4.6, z + 8.1, a])); this.same('play', pots, [[0, 0.24, 0, 1.3, 0.48, 0.6, L.CONCRETE, 0xb0aca0], [0, 0.46, 0, 1.14, 0.08, 0.44, L.DIRT, 0xffffff], ...grid(9, (i) => [-0.48 + i * 0.12, 0.6 + (i % 2) * 0.05, (i % 3) * 0.13 - 0.13, 0.1, 0.16, 0.1, L.LEAVES, [0xd04a5a, 0xe8c040, 0xe8e4e0, 0x7a9a4a][i % 4]])], { box: [0.65, 0.3, 0.3], m: 260, near: 1.4, far: 4 });
  }

  /** Знаки: 0 — уступи дорогу, 1 — переход, 2 — парковка, 3 — не больше 20. */
  badge(k) {
    const cv = document.createElement('canvas'); cv.width = cv.height = 128; const g = cv.getContext('2d'), tri = (c, r) => { g.fillStyle = c; g.beginPath(); g.moveTo(64, 64 + r); g.lineTo(64 - r * 0.98, 64 - r * 0.7); g.lineTo(64 + r * 0.98, 64 - r * 0.7); g.fill(); }, disc = (c, r) => { g.fillStyle = c; g.beginPath(); g.arc(64, 64, r, 0, 7); g.fill(); }, word = (t, c, s) => { g.fillStyle = c; g.font = `700 ${s}px "PT Sans Narrow", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, 64, 70); };
    if (!k) { tri('#b3261c', 60); tri('#ece8dc', 38); } else if (k === 3) { disc('#b3261c', 62); disc('#ece8dc', 47); word('20', '#16181c', 66); } else { g.fillStyle = '#1f4f9a'; g.fillRect(4, 4, 120, 120); g.fillStyle = '#ece8dc'; if (k === 1) { g.beginPath(); g.moveTo(64, 14); g.lineTo(116, 112); g.lineTo(12, 112); g.fill(); g.fillStyle = '#16181c'; g.beginPath(); g.arc(66, 44, 8, 0, 7); g.fill(); g.lineWidth = 9; g.lineCap = 'round'; g.beginPath(); g.moveTo(64, 56); g.lineTo(62, 78); g.lineTo(48, 100); g.moveTo(62, 78); g.lineTo(78, 100); g.moveTo(48, 72); g.lineTo(64, 58); g.lineTo(80, 72); g.stroke(); } else word('P', '#ece8dc', 104); }
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
  }

  // ---------------------------------------------------------------- вывески: все на одной картинке, ночью светятся
  signs() {
    const cv = this.signCv = document.createElement('canvas'); cv.width = 1024; cv.height = 1024; this.slots = 0; const t = this.signTex = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    this.signMat = new THREE.MeshStandardMaterial({ map: t, roughness: 0.5, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.12 });
  }
  /** Плоскость с надписью w на h метров. */
  plate(text, bg, w, h) {
    const key = `${text}${bg}${w}${h}`, old = (this.plates ??= new Map()).get(key); if (old) return old; this.signTex.needsUpdate = true;
    const n = this.slots++, x = (n % 2) * 512, y = (n >> 1) * 80, g = this.signCv.getContext('2d'); g.save(); g.translate(x, y); g.fillStyle = bg; g.fillRect(0, 0, 512, 80); g.strokeStyle = 'rgba(255,255,255,.28)'; g.lineWidth = 3; g.strokeRect(5, 5, 502, 70); g.fillStyle = '#f8f1e2'; g.font = '700 56px "PT Sans Narrow", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.translate(256, 43); g.scale(((512 / 80) * h) / w, 1); g.fillText(text, 0, 0, 480 * (w / h) / 6.4); g.restore(); this.signTex.needsUpdate = true;
    const q = new THREE.PlaneGeometry(w, h), U = q.attributes.uv; for (let i = 0; i < 4; i++) U.setXY(i, (x + 2 + U.getX(i) * 508) / 1024, 1 - (y + 2 + (1 - U.getY(i)) * 76) / 1024); this.plates.set(key, q); return q;
  }
  board(a, b, bg) { const cv = document.createElement('canvas'); cv.width = 512; cv.height = 256; const g = cv.getContext('2d'), q = g.createLinearGradient(0, 0, 512, 256); q.addColorStop(0, bg); q.addColorStop(1, '#14181c'); g.fillStyle = q; g.fillRect(0, 0, 512, 256); g.fillStyle = 'rgba(255,255,255,.08)'; for (let i = 0; i < 6; i++) g.fillRect(300 + i * 36, 250 - i * 34, 30, 200); g.fillStyle = '#f6efe0'; g.textAlign = 'left'; g.font = '700 76px "PT Sans Narrow", sans-serif'; g.fillText(a, 28, 120, 460); g.font = '400 40px "PT Sans Narrow", sans-serif'; g.fillStyle = '#e8c86a'; g.fillText(b, 30, 184, 460); const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return new THREE.MeshStandardMaterial({ map: t, roughness: 0.6 }); }

  /** Воздушные линии: повалишь столб — провода падают, искрят, и света нет. */
  wires() {
    const S = this.street, pole = mergeGeometries([new THREE.CylinderGeometry(0.09, 0.15, 8.4, 8, 5).translate(0, 4.2, 0), new THREE.BoxGeometry(0.1, 0.12, 1.9).translate(0, 7.9, 0), new THREE.BoxGeometry(0.1, 0.1, 1.2).translate(0, 7.3, 0)]), pm = S.clad('CONCRETE', 0xa9a79f, 1.1), wm = new THREE.MeshStandardMaterial({ color: 0x15151a, roughness: 0.7 }); this.span = LINES.map(() => []);
    LINES.forEach((P, n) => P.forEach(([x, z], i) => {
      const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], yaw = Math.atan2(-(b[1] - a[1]), b[0] - a[0]);
      S.item({ kind: 'pole', x, z, a: yaw, h: 8.4, mesh: [[pole, pm]], boxes: [], box: [0.12, 4.2, 0.12], cy: 4.2, m: 520, near: 0, far: 2.8, span: [n, i], yaw }); if (!i) return;
      const p = P[i - 1], ya = S.items.at(-2).yaw, V = (q, y, w, o, h) => new THREE.Vector3(q[0] + Math.sin(w) * o, h, q[1] + Math.cos(w) * o);
      const t = [[-0.85, 8], [0, 8], [0.85, 8], [0.5, 7.38]].map(([o, y]) => { const A = V(p, y, ya, o, y), B = V([x, z], y, yaw, o, y); return new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(A, A.clone().lerp(B, 0.5).setY(y - 1.2), B), 12, 0.014, 4); }), w = new THREE.Mesh(mergeGeometries(t), wm); this.scene.add(w); this.span[n].push(w);
    }));
    S.onFall = (o) => { if (!o.span) return; const [n, i] = o.span, P = LINES[n]; for (const k of [i - 1, i]) { const w = this.span[n][k]; if (!w?.visible) continue; w.visible = false; for (let q = 0; q < 7; q++) { const t = (q + 0.5) / 7; S.hooks.sparks([P[k][0] + (P[k + 1][0] - P[k][0]) * t, rr(4, 7), P[k][1] + (P[k + 1][1] - P[k][1]) * t], 10); } } this.env.cut(); };
  }

  /** Бордюры, разметка, люки: всё по плану дорог. */
  curbs() {
    const P = [], M = [], H = [], env = this.env, path = (x, z) => env.surface(x, z)[1] > 90, near = (x, z) => Math.abs(x) < MAP.near[0] && Math.abs(z) < MAP.near[1];
    for (const r of ROADS) {
      if (r.dirt) continue; const l = r.line; let run = 0; for (let i = 0; i + 1 < l.length; i++) {
        const [ax, az] = l[i], [bx, bz] = l[i + 1], d = Math.hypot(bx - ax, bz - az) || 1, tx = (bx - ax) / d, tz = (bz - az) / d, a = Math.atan2(-tz, tx), mx = (ax + bx) / 2, mz = (az + bz) / 2;
        for (const s of [-1, 1]) { const o = r.w / 2 + 0.06, x = mx - tz * s * o, z = mz + tx * s * o; if (!near(x, z) || toRoad(x, z, r) < 0.1 || inLot(x, z, 0.9) || inApron(x, z, 0.6) || solid(x, z, 0.2) || path(x, z)) continue; P.push([x, z, a, d]); }
        run += d; if (r.w >= 6 && run % 7 < 3.2 && near(mx, mz) && toRoad(mx, mz, r) > 0.5) M.push([mx, mz, a, d * 1.02, 0.14]);
      }
    }
    for (const q of LOTS) for (let i = 0; i <= q.n; i++) M.push([...at(q, (i - q.n / 2) * BAY, 0), q.yaw + Math.PI / 2, 4.9, 0.1]);
    if (ZEBRAS) for (const [x, z, a, w] of ZEBRAS) { const m = Math.floor((w - 0.6) / 0.8); for (let i = 0; i < m; i++) { const o = (i - (m - 1) / 2) * 0.8; M.push([x + Math.sin(a) * o, z + Math.cos(a) * o, a, 3.4, 0.42]); } }
    else for (const [n, x, z] of [[0, -24, 0], [0, 14, 0], [0, 62, 0], [0, -98, 0], [1, -24, 0], [1, 14, 0], [3, 0, 24], [3, 0, -24], [4, 0, 8], [5, 0, 10], [5, 0, -12]]) { // «зебры»
      const r = ROADS[n], alongX = n < 2, c = r.line.reduce((a, b) => (Math.abs(alongX ? b[0] - x : b[1] - z) < Math.abs(alongX ? a[0] - x : a[1] - z) ? b : a)), m = Math.floor((r.w - 0.6) / 0.8); for (let i = 0; i < m; i++) { const o = (i - (m - 1) / 2) * 0.8; M.push(alongX ? [c[0], c[1] + o, 0, 3.4, 0.42] : [c[0] + o, c[1], Math.PI / 2, 3.4, 0.42]); }
    }
    for (const r of RINKS) for (const o of [-r.hx * 0.33, 0, r.hx * 0.33]) M.push([...at(r, o, 0), r.yaw + Math.PI / 2, 9.4, o ? 0.1 : 0.16]);
    for (const r of ROADS) if (!r.dirt) for (let t = 17; t < r.line.length - 5; t += 41) { const p = r.line[t]; if (near(...p)) H.push([p[0] + 0.7, p[1] + 0.5]); }
    const m = new THREE.Matrix4(), v = new THREE.Vector3(), make = (g, mat, pts, to, f, order = 0) => { const q = new Herd(this.scene, pts.length, [{ to, parts: [[g, mat]], cast: false }], { r: 2.5, order }); pts.forEach((p, i) => q.set(i, f(p))); return q; };
    const im = make(new THREE.BoxGeometry(1, 0.3, 0.14), this.street.clad('CONCRETE', 0xb0aca2, 1), P, 105, ([x, z, a, d]) => m.makeRotationY(a + rr(-0.012, 0.012)).scale(v.set(d * 0.985, 1, 1)).setPosition(x, rr(-0.055, -0.03), z));
    const pm = new THREE.MeshStandardMaterial({ color: 0xb9b6ac, roughness: 0.8, transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, depthWrite: false }); // краска вытерта колёсами
    pm.onBeforeCompile = (sh) => { sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vP3;').replace('#include <project_vertex>', '#include <project_vertex>\nvP3=(modelMatrix*instanceMatrix*vec4(transformed,1.)).xyz;'); sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vP3; float hp(vec2 p){ p=fract(p*vec2(.1031,.103)); p+=dot(p,p.yx+33.33); return fract((p.x+p.y)*p.x*7.); } float np(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hp(i),hp(i+vec2(1,0)),f.x),mix(hp(i+vec2(0,1)),hp(i+vec2(1,1)),f.x),f.y); }').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a*=.85*smoothstep(.25,.6,np(vP3.xz*3.)*.55+np(vP3.xz*17.)*.45);'); };
    const lines = this.lines = make(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), pm, M, 130, ([x, z, a, l, w]) => m.makeRotationY(a).scale(v.set(l, 1, w)).setPosition(x, 0.006, z), 1);
    const hm = make(mergeGeometries([new THREE.CylinderGeometry(0.31, 0.31, 0.03, 24), ...[-0.15, 0, 0.15].map((x) => new THREE.BoxGeometry(0.05, 0.012, 0.45).translate(x, 0.02, 0)), new THREE.TorusGeometry(0.35, 0.035, 4, 24).rotateX(Math.PI / 2)]), this.street.clad('METAL', 0x4a4744, 1, 0.6), H, 45, ([x, z]) => m.makeRotationY(x).setPosition(x, 0.002, z));
    this.rips = [[im, P], [lines, M], [hm, H], [env.bush, env.bushAt]].map(([q, pts]) => ({ q, pts, copy: q.array.slice() }));
  }
  /** Воронка выворачивает бордюр, разметку, люки и кусты. Возвращает, сколько камней вылетело. */
  rip(x, z, r) { let n = 0; for (const { q, pts } of this.rips) { let hit = 0; for (let i = 0; i < pts.length; i++) if (Math.abs(pts[i][0] - x) < r * 1.2 && Math.hypot(pts[i][0] - x, pts[i][1] - z) < r * 1.2) { q.hide(i); hit++; } if (hit) this.ripped = true; if (q === this.rips[0].q) n = hit; } return n; }
  mend() { if (!this.ripped) return; this.ripped = false; for (const { q, copy } of this.rips) { q.array.set(copy); q.touch(); } }
}
