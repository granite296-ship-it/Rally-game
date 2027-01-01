// Квартал вокруг двора: дома второго ряда, гаражи, подстанция, магазин, остановка, детская площадка, столбы с проводами.
// Дома здесь не рушатся, зато у них вылетают стёкла, гаснет свет и остаются следы попаданий. Остальное ломается.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { boxesMesh } from '../destruction/geometry.js';
import { toBufferGeometry } from '../render/batch.js';
import { dusty } from '../render/gust.js';
import { makeRng, clamp } from '../core/math.js';
import { LAYERS, L } from './layers.js';
import { FAR, ROADS, LOTS, BAY, PLAY, RINK, GARAGES, HUTS, DOORS, LINES, SITES, at, toRoad, inLot, inApron } from './plan.js';

const H = 2.7, BASE = 1.05, geo = (b) => toBufferGeometry(boxesMesh(b)), WOODY = 0xb98a58, RUST = 0x8a5a3c;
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
  return dusty(m);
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
      const K = kinds[`${len}${floors}${kind}`] ??= house(len, floors, len + floors + kind, kind), me = new THREE.Mesh(K.g, mat); me.position.set(x, 0, z); me.rotation.y = a; me.receiveShadow = true; me.updateMatrixWorld(); scene.add(me);
      q.setFromAxisAngle(up, a); world.createCollider(R.ColliderDesc.cuboid(len / 2, K.h / 2, 6).setTranslation(x, K.h / 2, z).setRotation(q)); this.list.push({ x, z, a, len, h: K.h });
      for (const w of K.win) W.push(pm.copy(me.matrixWorld).multiply(m.makeRotationY(w[5] > 0 ? 0 : Math.PI).scale(new THREE.Vector3(w[3], w[4], 1)).setPosition(w[0], w[1], w[2])).clone());
    }
    // стёкла всех домов — одна отрисовка
    const g = new THREE.PlaneGeometry(1, 1), aG = this.aG = new THREE.InstancedBufferAttribute(new Float32Array(W.length * 2), 2); g.setAttribute('aG', aG); this.uV = { value: new THREE.Vector2(1, 0) };
    const gm = new THREE.MeshStandardMaterial({ color: 0x0d1318, roughness: 0.07, envMapIntensity: 1.25 });
    gm.onBeforeCompile = (sh) => {
      sh.uniforms.uV = this.uV; sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aG; flat varying vec2 vG; varying vec2 vQ;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvG=aG; vQ=uv;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nflat varying vec2 vG; varying vec2 vQ; uniform vec2 uV;')
        .replace('#include <color_fragment>', 'float cur=step(.35,fract(vG.x*7.))*step(abs(vQ.x-.5),.5-.28*fract(vG.x*13.)); diffuseColor.rgb=mix(mix(vec3(.20,.18,.15),vec3(.012,.016,.02),cur),vec3(.006),vG.y);')
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(roughness,.9,vG.y);')
        .replace('#include <emissivemap_fragment>', 'float on=step(mix(.90,.46,uV.y),vG.x)*uV.x; totalEmissiveRadiance+=mix(vec3(1.,.62,.28),vec3(.9,.86,.72),fract(vG.x*31.))*on*(.22+1.5*uV.y)*(.55+.45*vQ.y)*mix(1.,.45,cur);');
    };
    const im = this.glass = new THREE.InstancedMesh(g, gm, W.length); W.forEach((w, i) => { im.setMatrixAt(i, w); aG.setX(i, Math.random()); }); im.frustumCulled = false; scene.add(im); this.win = W.map((w) => [w.elements[12], w.elements[14]]);
    this.decals(); this.yard(); this.wires(); this.curbs();
  }

  light(k, lamp) { this.uV.value.set(k, lamp); }
  /** Дальняя бомба выбивает стёкла и здесь. */
  shake(k) { const A = this.aG; this.win.forEach(([x, z], i) => { if (!A.getY(i) && Math.random() < clamp(1.25 - Math.hypot(x, z) / (82 * Math.sqrt(k)), 0, 0.85)) A.setY(i, 1); }); A.needsUpdate = true; }
  reset() { const A = this.aG; for (let i = 0; i < A.count; i++) A.setY(i, 0); A.needsUpdate = true; this.nd = 0; this.dec.count = 0; this.mend(); for (const l of this.span) for (const w of l) w.visible = true; }

  // ---------------------------------------------------------------- след попадания на доме, который не рушится
  decals() {
    const cv = document.createElement('canvas'); cv.width = cv.height = 256; const g = cv.getContext('2d'), R = makeRng(4);
    for (let i = 0; i < 260; i++) { const a = R() * 6.28, r = 40 + 86 * R() ** 2; g.strokeStyle = `rgba(14,12,10,${0.10 + R() * 0.25})`; g.lineWidth = 1 + R() * 5; g.beginPath(); g.moveTo(128, 128); g.lineTo(128 + Math.cos(a) * r, 128 + Math.sin(a) * r); g.stroke(); }
    for (let i = 0; i < 120; i++) { const a = R() * 6.28, r = R() ** 0.6 * 60; g.fillStyle = `rgb(${120 + R() * 60},${112 + R() * 55},${100 + R() * 50})`; g.beginPath(); g.ellipse(128 + Math.cos(a) * r, 128 + Math.sin(a) * r, 2 + R() * 11, 2 + R() * 9, R() * 3, 0, 7); g.fill(); }
    for (let i = 0; i < 46; i++) { const a = R() * 6.28, r = R() * 30; g.fillStyle = `rgba(${8 + R() * 20},${7 + R() * 18},${6 + R() * 16},.9)`; g.beginPath(); g.ellipse(128 + Math.cos(a) * r, 128 + Math.sin(a) * r, 5 + R() * 15, 5 + R() * 12, R() * 3, 0, 7); g.fill(); }
    const map = new THREE.CanvasTexture(cv); map.colorSpace = THREE.SRGBColorSpace; const im = this.dec = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({ map, transparent: true, roughness: 0.97, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), 60); im.count = 0; im.frustumCulled = false; this.nd = 0; this.scene.add(im);
  }
  /** Взрыв радиуса r у стены дальнего дома. Возвращает точку и нормаль, если задело. */
  scar(p, r) {
    for (const h of this.list) {
      const c = Math.cos(h.a), s = Math.sin(h.a), dx = p.x - h.x, dz = p.z - h.z, x = dx * c - dz * s, z = dx * s + dz * c, ox = Math.abs(x) - h.len / 2, oz = Math.abs(z) - 6, end = ox > oz; if (Math.max(ox, oz) > r * 0.6 || p.y > h.h + 1) continue;
      const lx = end ? Math.sign(x) * (h.len / 2 + 0.03) : clamp(x, -h.len / 2 + 1, h.len / 2 - 1), lz = end ? clamp(z, -5, 5) : Math.sign(z) * 6.09, yaw = h.a + (end ? Math.sign(x) * Math.PI / 2 : z > 0 ? 0 : Math.PI), y = clamp(p.y, r * 0.4, h.h - 0.3), P = [h.x + lx * c + lz * s, y, h.z - lx * s + lz * c];
      const i = this.nd++ % 60, k = r * rr(1.5, 1.9); this.dec.setMatrixAt(i, new THREE.Matrix4().makeRotationY(yaw).multiply(new THREE.Matrix4().makeRotationZ(rr(0, 6.28))).scale(new THREE.Vector3(k, k, 1)).setPosition(...P)); this.dec.count = Math.min(60, this.nd); this.dec.instanceMatrix.needsUpdate = true;
      const A = this.aG; this.win.forEach(([wx, wz], n) => { if (Math.hypot(wx - p.x, wz - p.z) < r * 4) A.setY(n, 1); }); A.needsUpdate = true; return { p: P, n: [Math.sin(yaw), 0, Math.cos(yaw)] };
    }
    return null;
  }

  // ---------------------------------------------------------------- двор: всё это можно разнести
  yard() {
    const S = this.street, { mat } = this, put = (kind, x, z, a, boxes, o = {}, extra = []) => S.item({ kind, x, z, a, h: o.h || 2, mesh: [[mergeGeometries([geo(boxes), ...extra]), mat]], boxes: [...boxes, ...(o.more || [])], box: o.box, cy: o.cy ?? o.box[1], m: o.m || 200, near: o.near || 2.5, far: o.far ?? 5, tough: o.tough, big: o.big });
    const tilt = (b, rz, x, y, z = 0) => geo(b).applyMatrix4(new THREE.Matrix4().makeRotationZ(rz).setPosition(x, y, z));
    const bar = (x, y, z, sx, sy, sz, c) => [x, y, z, sx, sy, sz, L.METAL, c];
    // гаражи
    const doors = [0x5f7f5a, 0x8c4a34, 0x6b7f95, 0x9a8a5a, 0x5f7f5a, 0x7a3f33];
    for (let i = 0; i < GARAGES.n; i++) put('shed', ...at(GARAGES, (i - 2.5) * 3.1, 0), GARAGES.yaw, [[-1.44, 1.2, 0, 0.14, 2.4, 6, L.SILICATE, 0xe0d6c6], [1.44, 1.2, 0, 0.14, 2.4, 6, L.SILICATE, 0xe0d6c6], [0, 1.2, -2.93, 2.8, 2.4, 0.14, L.SILICATE, 0xe0d6c6], [0, 2.46, 0, 3.1, 0.14, 6.2, L.ROOF, 0xffffff], [-0.68, 1.12, 2.92, 1.32, 2.2, 0.06, L.METAL, doors[i]], [0.68, 1.12, 2.92, 1.32, 2.2, 0.06, L.METAL, doors[i]], [0, 2.32, 2.94, 2.9, 0.16, 0.1, L.CONCRETE, 0x9b978d], [0.1, 1.1, 2.98, 0.1, 0.22, 0.06, L.METAL, 0x333333]], { box: [1.5, 1.25, 3.05], near: 3.4, far: 3.4, tough: 3e4, h: 2.5, big: 1 });
    // трансформаторная подстанция: разнёс — квартал без света
    put('tp', ...HUTS.tp, [[0, 1.5, 0, 3.2, 3, 3.2, L.SILICATE, 0xd8cdbc], [0, 3.08, 0, 3.6, 0.16, 3.6, L.CONCRETE, 0xa39f95], [0, 1.1, 1.63, 1.5, 2.1, 0.06, L.METAL, 0x6f7f74], [0, 1.45, 1.68, 0.36, 0.36, 0.02, L.METAL, 0xe8c020], [1.2, 2.3, 1.62, 0.5, 0.4, 0.05, L.METAL, 0x55595a], [-1.2, 2.3, 1.62, 0.5, 0.4, 0.05, L.METAL, 0x55595a]], { box: [1.6, 1.55, 1.6], near: 3.2, far: 3.2, tough: 3e4, h: 3, big: 1 });
    // магазин
    const sign = this.sign('ПРОДУКТЫ', '#b02318');
    put('shop', ...HUTS.shop, [[-2.94, 1.5, 0, 0.12, 2.9, 3, L.SHEET, 0xd9d4c4], [2.94, 1.5, 0, 0.12, 2.9, 3, L.SHEET, 0xd9d4c4], [0, 1.5, -1.45, 5.9, 2.9, 0.12, L.SHEET, 0xd9d4c4], [0, 3.02, 0.1, 6.3, 0.16, 3.6, L.METAL, 0x8f9a9c], [0, 0.1, 0, 5.9, 0.2, 3, L.CONCRETE, 0x9b978d], [-0.9, 0.55, 1.45, 3.9, 0.9, 0.08, L.SHEET, 0x4f7f95], [-2.8, 1.6, 1.45, 0.1, 2.8, 0.1, L.METAL, 0xe8e8e4], [-0.9, 1.75, 1.45, 0.07, 1.5, 0.07, L.METAL, 0xe8e8e4], [1.1, 1.5, 1.45, 0.12, 2.9, 0.1, L.METAL, 0xe8e8e4], [1.95, 1.15, 1.45, 1.4, 2.1, 0.06, L.METAL, 0x6a5040], [-0.9, 1.1, 0.5, 3.6, 1.0, 0.5, L.WOOD, WOODY], [-0.9, 2.0, -1.2, 4, 0.05, 0.4, L.WOOD, WOODY], [-0.9, 1.4, -1.2, 4, 0.05, 0.4, L.WOOD, WOODY], ...Array.from({ length: 16 }, (_, i) => [-2.7 + (i % 8) * 0.5, i < 8 ? 2.17 : 1.56, -1.2, 0.22, 0.28, 0.2, L.FABRIC, [0xc04030, 0xe0c040, 0x4080b0, 0x60a050][i % 4]])], { box: [3, 1.55, 1.55], near: 3.6, far: 3.6, tough: 3e4, h: 3, big: 1 });
    const it = S.items.at(-1), sm = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 0.62), sign); sm.position.set(-0.3, 2.68, 1.58); it.grp.add(sm);
    // остановка
    put('shop', ...HUTS.stop, [[0, 1.25, -0.9, 4, 2.5, 0.12, L.CONCRETE, 0x9fb0b4], [-1.95, 1.25, -0.2, 0.12, 2.5, 1.5, L.CONCRETE, 0xb8b2a4], [1.95, 1.25, -0.2, 0.12, 2.5, 1.5, L.CONCRETE, 0xb8b2a4], [0, 2.56, 0, 4.5, 0.14, 2.4, L.CONCRETE, 0xa8a49a], [0, 0.48, -0.5, 3.2, 0.06, 0.42, L.WOOD, WOODY], [-1.2, 0.22, -0.5, 0.1, 0.45, 0.35, L.CONCRETE, 0x999999], [1.2, 0.22, -0.5, 0.1, 0.45, 0.35, L.CONCRETE, 0x999999]], { box: [2.05, 1.3, 0.95], near: 2.8, far: 2.8, tough: 2.5e4, h: 2.6, big: 1 });
    // детская площадка
    const B = 0x3f74a8, Y = 0xd8a826, Rd = 0xb8392c, G = 0x4f8a4a;
    put('play', PLAY[0] - 5.2, PLAY[1] - 0.9, 0.4, [bar(-1.2, 1.5, 0.35, 0.05, 2.9, 0.05, B), bar(-1.2, 1.5, -0.35, 0.05, 2.9, 0.05, B), bar(-0.5, 1.2, 0.35, 0.05, 2.4, 0.05, B), bar(-0.5, 1.2, -0.35, 0.05, 2.4, 0.05, B), bar(-0.85, 1.55, 0, 0.75, 0.05, 0.75, Y), bar(-0.85, 2.95, 0, 0.9, 0.05, 0.9, Rd), ...[0.35, 0.7, 1.05, 1.4].map((y) => bar(-1.2, y, 0, 0.05, 0.05, 0.7, Rd))], { box: [1.3, 1.1, 0.4], m: 120, near: 2, far: 6, more: [[0.8, 0.9, 0, 2.6, 0.04, 0.6, L.METAL, 0xb8bcc0]] }, [tilt([bar(0, 0, 0, 2.7, 0.03, 0.6, 0xc4c8cc), bar(0, 0.12, 0.31, 2.7, 0.22, 0.03, Rd), bar(0, 0.12, -0.31, 2.7, 0.22, 0.03, Rd)], -0.58, 0.62, 0.85)]);
    put('play', PLAY[0] - 1.2, PLAY[1] + 4, -0.2, [bar(0, 2.3, 0, 3.4, 0.07, 0.07, Rd), ...[-0.8, 0.8].flatMap((x) => [bar(x - 0.22, 1.42, 0, 0.018, 1.75, 0.018, 0x666666), bar(x + 0.22, 1.42, 0, 0.018, 1.75, 0.018, 0x666666), [x, 0.55, 0, 0.5, 0.04, 0.22, L.WOOD, G]])], { box: [1.75, 1.15, 0.5], m: 90, near: 2, far: 6 }, [-1.65, 1.65].flatMap((x) => [0.3, -0.3].map((r) => geo([bar(0, 0, 0, 0.07, 2.42, 0.07, B)]).applyMatrix4(new THREE.Matrix4().makeRotationX(r).setPosition(x, 1.15, -r * 1.2)))));
    put('play', PLAY[0] - 0.6, PLAY[1] - 1.2, 0.15, [[0, 0.14, 1.2, 2.6, 0.28, 0.12, L.WOOD, Rd], [0, 0.14, -1.2, 2.6, 0.28, 0.12, L.WOOD, Rd], [1.24, 0.14, 0, 0.12, 0.28, 2.3, L.WOOD, Y], [-1.24, 0.14, 0, 0.12, 0.28, 2.3, L.WOOD, Y], [0, 0.07, 0, 2.3, 0.14, 2.3, L.DIRT, 0xf5dfae]], { box: [1.3, 0.14, 1.25], m: 160, near: 1.8, far: 4 });
    const ring = new Array(8).fill(0).map((_, i) => geo([bar(0.72, 0.5, 0, 0.5, 0.05, 0.3, i % 2 ? Y : G), bar(0.5, 0.75, 0, 0.04, 0.5, 0.04, B)]).applyMatrix4(new THREE.Matrix4().makeRotationY(i * 0.785))); put('play', PLAY[0] + 4.1, PLAY[1] + 2.4, 0, [bar(0, 0.35, 0, 0.16, 0.7, 0.16, B), bar(0, 0.3, 0, 1.3, 0.05, 1.3, Rd)], { box: [0.95, 0.4, 0.95], m: 140, near: 1.8, far: 5, more: [[0.7, 0.5, 0, 0.5, 0.05, 0.3, L.METAL, Y], [-0.7, 0.5, 0, 0.5, 0.05, 0.3, L.METAL, G]] }, ring);
    const rk = []; for (let i = 0; i < 8; i++) for (let y = 0; y < 5; y++) { const r = [0.85, 0.85, 0.85, 0.6, 0.3], a = i * 0.785; rk.push(geo([bar(0, 0, 0, 0.045, 1.02, 0.045, y % 2 ? Rd : 0xd8d8d4)]).applyMatrix4(new THREE.Matrix4().makeRotationY(-a).multiply(new THREE.Matrix4().makeRotationZ(y > 1 ? (r[y] - (r[y + 1] ?? 0.02)) * 0.95 : 0)).setPosition(Math.cos(a) * (r[y] + (r[y + 1] ?? 0.02)) / 2, 0.55 + y, Math.sin(a) * (r[y] + (r[y + 1] ?? 0.02)) / 2)), geo([bar(0, 0, 0, 0.035, 0.035, r[y] * 0.79, B)]).applyMatrix4(new THREE.Matrix4().makeRotationY(-a - 0.39).setPosition(Math.cos(a + 0.39) * r[y] * 0.93, 0.1 + y, Math.sin(a + 0.39) * r[y] * 0.93))); }
    put('play', PLAY[0] + 4.3, PLAY[1] - 2.9, 0, [bar(0, 0.05, 0, 1.2, 0.05, 1.2, B)], { box: [0.8, 2.4, 0.8], m: 190, near: 2.2, far: 6, h: 5, more: Array.from({ length: 14 }, (_, i) => bar(Math.cos(i) * 0.7, 0.5 + (i % 5), Math.sin(i) * 0.7, 0.05, 1, 0.05, i % 2 ? Rd : B)) }, rk);
    // палисадники под окнами
    const same = (kind, list, boxes, o, extra = []) => { const g = mergeGeometries([geo(boxes), ...extra]); for (const [x, z, a] of list) S.item({ kind, x, z, a, h: o.h || 1, mesh: [[g, mat]], boxes, box: o.box, cy: o.cy ?? o.box[1], m: o.m, near: o.near, far: o.far, tough: o.tough }); };
    const beds = []; for (const s of SITES) for (const u of [-14.3, -11.9, -3.5, -1.1, 1.3, 3.7, 11.9, 14.3]) beds.push([...at(s, u, 9.5), s.yaw]);
    same('play', beds, [bar(0, 0.62, 0, 2.3, 0.04, 0.03, G), bar(0, 0.2, 0, 2.3, 0.04, 0.03, G), ...Array.from({ length: 12 }, (_, i) => bar(-1.1 + i * 0.2, 0.38, 0, 0.022, 0.66, 0.022, G)), bar(-1.15, 0.4, 0, 0.06, 0.8, 0.06, G)], { box: [1.15, 0.38, 0.04], m: 28, near: 1.5, far: 6 });
    // хоккейная коробка
    const side = [], { hx, hz } = RINK; for (let i = 0; i < 8; i++) for (const s of [-1, 1]) side.push([...at(RINK, -hx + 1.19 + i * 2.375, s * hz), RINK.yaw]); for (let i = 0; i < 4; i++) for (const s of [-1, 1]) if (i !== 1 || s < 0) side.push([...at(RINK, s * hx, -hz + 1.23 + i * 2.45), RINK.yaw + Math.PI / 2]);
    same('play', side, [[0, 0.3, 0, 2.36, 0.34, 0.035, L.WOOD, 0x4f86a8], [0, 0.66, 0, 2.36, 0.34, 0.035, L.WOOD, 0xe6e2d6], [0, 1.02, 0, 2.36, 0.34, 0.035, L.WOOD, 0x4f86a8], [0, 1.22, 0, 2.38, 0.05, 0.07, L.WOOD, 0xb03428], ...[-1.1, 0, 1.1].map((x) => [x, 0.6, 0.06, 0.07, 1.2, 0.07, L.WOOD, 0x8a7a62])], { box: [1.18, 0.62, 0.06], m: 55, near: 2, far: 5.5 });
    same('play', [-1, 1].map((s) => [...at(RINK, s * (hx - 1.4), 0), RINK.yaw + (s * Math.PI) / 2]), [bar(-0.9, 0.62, 0, 0.06, 1.24, 0.06, Rd), bar(0.9, 0.62, 0, 0.06, 1.24, 0.06, Rd), bar(0, 1.24, 0, 1.86, 0.06, 0.06, Rd), bar(0, 0.03, 0.7, 1.8, 0.04, 0.04, 0xcccccc), bar(-0.9, 0.4, 0.45, 0.03, 0.8, 0.5, 0xcccccc), bar(0.9, 0.4, 0.45, 0.03, 0.8, 0.5, 0xcccccc)], { box: [0.95, 0.63, 0.35], m: 45, near: 2, far: 6 });
    // вкопанные крашеные покрышки
    const tires = []; for (let i = 0; i < 15; i++) { const a = (i / 15) * 5.1 + 0.9; tires.push([PLAY[0] + Math.cos(a) * 7.3, PLAY[1] + Math.sin(a) * 5.9, -a + 1.57]); } for (const { s, u } of DOORS.slice(0, 6)) for (const q of [-3.1, 3.1]) tires.push([...at(s, u + q, 10.0), s.yaw]);
    const tg = geo([[0, 0, 0, 0.01, 0.01, 0.01, L.METAL, 0xffffff]]), ring2 = new THREE.TorusGeometry(0.27, 0.1, 8, 18).translate(0, 0.08, 0); void tg;
    const tm = dusty(new THREE.MeshStandardMaterial({ roughness: 0.85, vertexColors: true })), cA = new Float32Array(ring2.attributes.position.count * 3), cp = [[0.55, 0.16, 0.10], [0.62, 0.52, 0.12], [0.16, 0.34, 0.5], [0.72, 0.71, 0.68]]; for (let i = 0; i < ring2.attributes.position.count; i++) { const c = ring2.attributes.position.getX(i) > 0 ? cp[3] : cp[2]; cA.set(c, i * 3); } ring2.setAttribute('color', new THREE.BufferAttribute(cA, 3));
    for (const [x, z, a] of tires) S.item({ kind: 'play', x, z, a, h: 0.5, mesh: [[ring2, tm]], boxes: [[0, 0.2, 0, 0.6, 0.35, 0.12, L.ROOF, 0x555555]], box: [0.33, 0.2, 0.09], cy: 0.2, m: 14, near: 1.2, far: 7 });
    // сушилка с бельём
    put('play', ...[-20.4, 2.2], 1.35, [bar(-2, 1, 0, 0.07, 2, 0.07, B), bar(2, 1, 0, 0.07, 2, 0.07, B), bar(-2, 1.98, 0, 0.05, 0.05, 1.1, B), bar(2, 1.98, 0, 0.05, 0.05, 1.1, B), ...[-0.5, 0, 0.5].map((z) => bar(0, 1.97, z, 4, 0.012, 0.012, 0x888888)), [-1.1, 1.35, 0.5, 1.3, 1.2, 0.015, L.FABRIC, 0xf2f2ee], [0.5, 1.5, 0.5, 1.0, 0.9, 0.015, L.FABRIC, 0xa9c4dc], [-0.9, 1.55, 0, 0.5, 0.8, 0.015, L.FABRIC, 0xc86a5a], [-0.1, 1.6, 0, 0.5, 0.7, 0.015, L.FABRIC, 0xf0e2b8], [1.1, 1.3, -0.5, 1.2, 1.3, 0.015, L.FABRIC, 0xe8dcd8]], { box: [2.05, 1, 0.5], m: 50, near: 1.8, far: 6 });
    // доска объявлений у магазина, дорожные знаки
    const post = (c, shape) => { const m = new THREE.Mesh(shape, new THREE.MeshStandardMaterial({ map: c, roughness: 0.5, side: THREE.DoubleSide, transparent: true, alphaTest: 0.5 })); m.castShadow = true; return m; };
    for (const [x, z, a, k] of [[-27.2, 60.4, 2.2, 0], [-20.2, 62.6, 1.57, 1], [37.5, 26.6, 1.57, 2], [22.5, 33.9, -1.57, 2]]) { put('play', x, z, a, [bar(0, 1.25, 0, 0.05, 2.5, 0.05, 0xb8b8b4)], { box: [0.05, 1.25, 0.05], m: 16, near: 1.2, far: 6, h: 2.5 }); const q = post(this.badge(k), new THREE.PlaneGeometry(0.66, 0.66)); q.position.set(0, 2.25, 0.04); S.items.at(-1).grp.add(q); }
  }

  /** Знаки: 0 — уступи дорогу, 1 — переход, 2 — парковка. */
  badge(k) {
    const cv = document.createElement('canvas'); cv.width = cv.height = 128; const g = cv.getContext('2d'), tri = (c, r) => { g.fillStyle = c; g.beginPath(); g.moveTo(64, 64 + r); g.lineTo(64 - r * 0.98, 64 - r * 0.7); g.lineTo(64 + r * 0.98, 64 - r * 0.7); g.fill(); };
    if (!k) { tri('#b3261c', 60); tri('#ece8dc', 38); } else { g.fillStyle = '#1f4f9a'; g.fillRect(4, 4, 120, 120); g.fillStyle = '#ece8dc'; if (k === 1) { g.beginPath(); g.moveTo(64, 14); g.lineTo(116, 112); g.lineTo(12, 112); g.fill(); g.fillStyle = '#16181c'; g.beginPath(); g.arc(66, 44, 8, 0, 7); g.fill(); g.lineWidth = 9; g.lineCap = 'round'; g.beginPath(); g.moveTo(64, 56); g.lineTo(62, 78); g.lineTo(48, 100); g.moveTo(62, 78); g.lineTo(78, 100); g.moveTo(48, 72); g.lineTo(64, 58); g.lineTo(80, 72); g.stroke(); } else { g.font = '700 104px "PT Sans Narrow", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('P', 66, 70); } }
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
  }

  sign(text, bg) { const cv = document.createElement('canvas'); cv.width = 512; cv.height = 72; const g = cv.getContext('2d'); g.fillStyle = bg; g.fillRect(0, 0, 512, 72); g.fillStyle = '#f6efe0'; g.font = '700 54px "PT Sans Narrow", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 256, 38); const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return new THREE.MeshStandardMaterial({ map: t, roughness: 0.5, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.12 }); }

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
    const P = [], M = [], H = [], env = this.env, path = (x, z) => env.surface(x, z)[1] > 90, near = (x, z) => Math.abs(x) < 88 && Math.abs(z) < 88;
    for (const r of ROADS) {
      const l = r.line; let run = 0; for (let i = 0; i + 1 < l.length; i++) {
        const [ax, az] = l[i], [bx, bz] = l[i + 1], d = Math.hypot(bx - ax, bz - az) || 1, tx = (bx - ax) / d, tz = (bz - az) / d, a = Math.atan2(-tz, tx), mx = (ax + bx) / 2, mz = (az + bz) / 2;
        for (const s of [-1, 1]) { const o = r.w / 2 + 0.06, x = mx - tz * s * o, z = mz + tx * s * o; if (!near(x, z) || toRoad(x, z, r) < 0.1 || inLot(x, z, 0.9) || inApron(x, z, 0.6) || path(x, z)) continue; P.push([x, z, a, d * (1 + 0.5 * s * 0)]); }
        run += d; if (r.main && run % 7 < 3.2 && near(mx, mz) && toRoad(mx, mz, r) > 0.5) M.push([mx, mz, a, d * 1.02, 0.14]);
      }
    }
    for (const q of LOTS) for (let i = 0; i <= q.n; i++) M.push([...at(q, (i - q.n / 2) * BAY, 0), q.yaw + Math.PI / 2, 4.9, 0.1]);
    for (let i = 0; i < 11; i++) { const l = ROADS[5].line, c = l.find((p) => p[0] > -19), o = -4 + i * 0.8; M.push([c[0], c[1] + o, 0.02, 3.4, 0.42]); } // «зебра» у остановки
    for (const o of [-RINK.hx * 0.33, 0, RINK.hx * 0.33]) M.push([...at(RINK, o, 0), RINK.yaw + Math.PI / 2, 9.4, o ? 0.1 : 0.16]);
    for (const [r, t] of [[0, 9], [0, 31], [0, 58], [0, 88], [1, 14], [4, 20], [5, 72], [5, 104], [6, 80]]) { const p = ROADS[r].line[t]; if (p) H.push([p[0] + 0.7, p[1] + 0.5]); }
    const m = new THREE.Matrix4(), v = new THREE.Vector3(), make = (g, mat, n) => { const im = new THREE.InstancedMesh(g, mat, n); im.receiveShadow = true; im.frustumCulled = false; this.scene.add(im); return im; };
    const im = make(new THREE.BoxGeometry(1, 0.3, 0.14), this.street.clad('CONCRETE', 0xb0aca2, 1), P.length); P.forEach(([x, z, a, d], i) => im.setMatrixAt(i, m.makeRotationY(a + rr(-0.012, 0.012)).scale(v.set(d * 0.985, 1, 1)).setPosition(x, rr(-0.055, -0.03), z)));
    const pm = new THREE.MeshStandardMaterial({ color: 0xb9b6ac, roughness: 0.8, transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, depthWrite: false }); // краска вытерта колёсами
    pm.onBeforeCompile = (sh) => { sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vP3;').replace('#include <project_vertex>', '#include <project_vertex>\nvP3=(modelMatrix*instanceMatrix*vec4(transformed,1.)).xyz;'); sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vP3; float hp(vec2 p){ p=fract(p*vec2(.1031,.103)); p+=dot(p,p.yx+33.33); return fract((p.x+p.y)*p.x*7.); } float np(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hp(i),hp(i+vec2(1,0)),f.x),mix(hp(i+vec2(0,1)),hp(i+vec2(1,1)),f.x),f.y); }').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a*=.85*smoothstep(.25,.6,np(vP3.xz*3.)*.55+np(vP3.xz*17.)*.45);'); };
    const lines = this.lines = make(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), pm, M.length); lines.renderOrder = 1; M.forEach(([x, z, a, l, w], i) => lines.setMatrixAt(i, m.makeRotationY(a).scale(v.set(l, 1, w)).setPosition(x, 0.006, z)));
    const hm = make(mergeGeometries([new THREE.CylinderGeometry(0.31, 0.31, 0.03, 24), ...[-0.15, 0, 0.15].map((x) => new THREE.BoxGeometry(0.05, 0.012, 0.45).translate(x, 0.02, 0)), new THREE.TorusGeometry(0.35, 0.035, 4, 24).rotateX(Math.PI / 2)]), this.street.clad('METAL', 0x4a4744, 1, 0.6), H.length); H.forEach(([x, z], i) => hm.setMatrixAt(i, m.makeRotationY(i).setPosition(x, 0.002, z)));
    this.rips = [[im, P], [lines, M], [hm, H]].map(([q, pts]) => ({ q, pts, copy: q.instanceMatrix.array.slice() }));
  }
  /** Воронка выворачивает бордюр, разметку и люки. Возвращает, сколько камней вылетело. */
  rip(x, z, r) { let n = 0; for (const { q, pts } of [...this.rips, { q: this.env.bush, pts: this.env.bushAt }]) { let hit = 0; pts.forEach((p, i) => { if (Math.hypot(p[0] - x, p[1] - z) < r * 1.2) { q.instanceMatrix.array.fill(0, i * 16, i * 16 + 15); hit++; } }); if (hit) { q.instanceMatrix.needsUpdate = true; this.ripped = true; if (q === this.rips[0].q) n = hit; } } return n; }
  mend() { if (!this.ripped) return; this.ripped = false; for (const { q, copy } of [...this.rips, { q: this.env.bush, copy: this.env.bushM }]) { q.instanceMatrix.array.set(copy); q.instanceMatrix.needsUpdate = true; } }
}
