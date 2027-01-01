// Двор: земля со сплат-картой, трава, деревья, фонари, лавки, машины, дальние дома.

import * as THREE from 'three';
import { Terrain } from './terrain.js';
import { Birds } from './birds.js';
import { GUST, WAVE, DUSTY, gust } from '../render/gust.js';
import { makeRng, lerp, hash, clamp } from '../core/math.js';
import { LAYERS, L } from './layers.js';
import { Street } from './street.js';
import { Vehicles } from './vehicles.js';

const SPAN = 180; // размер карты двора, м

export class Environment {
  constructor({ scene, tex, RAPIER, world, mirror }) {
    this.mirror = mirror;
    this.scene = scene; this.R = RAPIER; this.world = world; this.tex = tex;
    this.rng = makeRng(77);
    this.street = new Street({ scene, world, RAPIER, tex }); this.cars = new Vehicles({ scene, world, RAPIER, tex });
    this.time = { value: 0 };
    this.paint();
    this.ground();
    this.trees();
    this.backdrop();
  }

  // ------------------------------------------------------------ карта покрытий: R асфальт, G плитка/бетон, B голая земля
  paint() {
    const N = 1024, cv = document.createElement('canvas');
    cv.width = cv.height = N;
    const g = cv.getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#000'; g.fillRect(0, 0, N, N);
    const k = N / SPAN;
    g.setTransform(k, 0, 0, k, N / 2, N / 2); // дальше рисуем в метрах (x, z)
    g.globalCompositeOperation = 'lighter';
    const box = (c, x0, z0, x1, z1) => { g.fillStyle = c; g.fillRect(x0, z0, x1 - x0, z1 - z0); };
    const path = (c, w, pts) => { g.strokeStyle = c; g.lineWidth = w; g.lineJoin = g.lineCap = 'round'; g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p))); g.stroke(); };
    const A = '#f00', C = '#0f0', D = '#00f';
    // проезды вдоль домов
    box(A, -60, -7.2, 16.4, -2.4); box(A, 12, -7.2, 16.8, 45); box(A, -60, 30, 90, 37);
    box(A, -24, -7.2, -19, 34);
    // отмостки и дорожки к подъездам
    box(C, -19, -11.8, 15, -10.6); box(C, 20.0, -16, 21.2, 20);
    for (const x of [-7.9, 7.5]) box(C, x - 1.2, -11, x + 1.2, -7.1);
    for (const z of [-5.6, 9.8]) box(C, 16.7, z - 1.2, 20.6, z + 1.2);
    path(C, 1.5, [[-18, 12], [-4, 10], [11, 14]]);
    // натоптано и пятна земли
    path(D, 0.9, [[-18, 24], [-6, 15], [2, 4], [6, -2]]); path(D, 0.7, [[-6, 15], [10, 24]]);
    const R = this.rng;
    for (let i = 0; i < 46; i++) { const x = R.range(-60, 60), z = R.range(-45, 60), r = R.range(0.5, 2.6); const gr = g.createRadialGradient(x, z, 0, x, z, r); gr.addColorStop(0, 'rgba(0,0,255,.75)'); gr.addColorStop(1, 'rgba(0,0,255,0)'); g.fillStyle = gr; g.fillRect(x - r, z - r, r * 2, r * 2); }
    g.fillStyle = 'rgba(0,0,255,.8)'; g.beginPath(); g.ellipse(-4, 17.5, 6, 3.8, 0, 0, 7); g.fill();
    this.splat = g.getImageData(0, 0, N, N).data; this.N = N;
    const t = this.splatTex = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.NoColorSpace; t.flipY = false; t.anisotropy = 4;
    // копоть (R) и бетонная пыль (G) — дорисовываются по ходу игры
    this.mN = 512; this.marks = new Uint8Array(this.mN * this.mN * 2);
    this.markTex = new THREE.DataTexture(this.marks, this.mN, this.mN, THREE.RGFormat, THREE.UnsignedByteType);
    this.markTex.minFilter = this.markTex.magFilter = THREE.LinearFilter; this.markTex.unpackAlignment = 2; this.markTex.needsUpdate = true;
  }

  surface(x, z) {
    const i = Math.floor((x / SPAN + 0.5) * this.N), j = Math.floor((z / SPAN + 0.5) * this.N);
    if (i < 0 || j < 0 || i >= this.N || j >= this.N) return [0, 0, 0];
    const o = (j * this.N + i) * 4;
    return [this.splat[o], this.splat[o + 1], this.splat[o + 2]];
  }

  /** ch: 0 — копоть, 1 — пыль */
  mark(x, z, r, ch, amount) {
    const N = this.mN, s = N / SPAN, cx = (x + SPAN / 2) * s, cz = (z + SPAN / 2) * s, R = r * s;
    for (let j = Math.max(0, Math.floor(cz - R)); j <= Math.min(N - 1, cz + R); j++) for (let i = Math.max(0, Math.floor(cx - R)); i <= Math.min(N - 1, cx + R); i++) {
      const d = Math.hypot(i - cx, j - cz) / R;
      if (d >= 1) continue;
      const o = (j * N + i) * 2 + ch;
      this.marks[o] = Math.min(255, this.marks[o] + 255 * amount * (1 - d) ** 1.3 * (0.6 + 0.6 * hash(i, j)));
    }
    this.markDirty = true;
  }

  ground() {
    const mat = new THREE.MeshStandardMaterial({ roughness: 1 }); this.dug = new THREE.DataTexture(new Uint8Array(Terrain.AREA[4] * Terrain.AREA[5]), Terrain.AREA[4], Terrain.AREA[5], THREE.RedFormat); this.dug.unpackAlignment = 1; this.dug.needsUpdate = true;
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, { uAlbedo: { value: this.tex.albedo }, uNormal: { value: this.tex.normal }, uSplat: { value: this.splatTex }, uMarks: { value: this.markTex }, uT: this.time, uDug: { value: this.dug }, uDusty: DUSTY, ...this.mirror.uniforms });
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aDirt; varying vec2 vW; varying vec4 vG; varying float vY;').replace('#include <project_vertex>', '#include <project_vertex>\nvW=position.xz; vY=position.y; vG=vec4(normal,aDirt);');
      const sc = (n) => { const l = LAYERS[L[n]]; return `vec3(vW*${(1 / l[1]).toFixed(4)}, ${L[n]}.)`; };
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec2 vW; varying vec4 vG; varying float vY; uniform sampler2D uDug; uniform float uDusty; uniform highp sampler2DArray uAlbedo; uniform highp sampler2DArray uNormal; uniform sampler2D uSplat; uniform sampler2D uMarks; uniform sampler2D uMirror; uniform mat4 uMirrorM; uniform float uMirrorOn, uMirrorLod, uT;
          vec4 gA, gN; float gWet; const vec2 wetT = vec2(.475,.445);
          void lay(inout vec4 a, inout vec4 n, vec3 p, float w){ vec4 q=texture(uAlbedo,p); q.rgb*=q.rgb; a=mix(a,q,w); n=mix(n,texture(uNormal,p),w); }`)
        .replace('#include <map_fragment>', `
          if (vG.w < .0005) { vec2 du=(vW-vec2(${Terrain.AREA[0]}.,${Terrain.AREA[1]}.))/vec2(${Terrain.AREA[2]}.,${Terrain.AREA[3]}.); if (all(greaterThan(du,vec2(0.)))&&all(lessThan(du,vec2(1.)))&&texelFetch(uDug,ivec2(du*vec2(${Terrain.AREA[4]}.,${Terrain.AREA[5]}.)),0).r>.5) discard; } // этот квадрат перерыт, у него своя сетка
          vec2 su = vW/${SPAN}.+.5; float nz = texture(uAlbedo, vec3(vW*.31,1.)).g, mz = texture(uAlbedo, vec3(vW*.021,0.)).g, m2 = texture(uAlbedo, vec3(vW*.11+.3,0.)).g;
          vec3 sp = texture(uSplat, su + (vec2(nz, texture(uAlbedo, vec3(vW.yx*.31,1.)).g)-.6)*.006).rgb;
          if (abs(su.x-.5)>.497 || abs(su.y-.5)>.497) sp = vec3(0.);
          gA = texture(uAlbedo, ${sc('GRASS')}); gA.rgb*=gA.rgb; gN = texture(uNormal, ${sc('GRASS')});
          float eject = smoothstep(.30,.62,vG.w + (nz-.6)*.9 + (mz-.53)*.8); sp = mix(sp, vec3(0.,0.,1.), eject);
          lay(gA, gN, ${sc('DIRT')}, smoothstep(.3,.7,sp.b + (nz-.55)*.9)); gA.rgb *= mix(vec3(1.), vec3(.50,.43,.36), eject);
          gA.rgb *= mix(.80, 1.35, smoothstep(.44,.62,mz)); 
          float as = smoothstep(.42,.58,sp.r + (nz-.6)*.25); lay(gA, gN, ${sc('ASPHALT')}, as);
          float pv = smoothstep(.42,.58,sp.g + (nz-.6)*.2); lay(gA, gN, vec3(vW/2.4,0.), pv);
          vec2 tl = abs(fract(vW/1.0)-.5); float jt = smoothstep(.488,.497,max(tl.x,tl.y))*pv; gA.rgb *= 1.-.55*jt;
          float hard = max(as,pv); gA.rgb *= mix(1., mix(.72,1.12,smoothstep(.45,.61,m2)), hard);
          float pu = texture(uAlbedo, vec3(vW*.047+.13,0.)).g; // редкие лужи в просадках асфальта
          gWet = smoothstep(wetT.x, wetT.y, pu + (m2-.54)*.35)*as;
          vec2 mk = texture(uMarks, su).rg; float so = smoothstep(.08,.8,mk.r+(nz-.6)*.5*step(.02,mk.r)), du = smoothstep(.05,.9,mk.g+uDusty*.42+(nz-.6)*.6*step(.02,mk.g+uDusty));
          gA.rgb = mix(gA.rgb, vec3(.27,.258,.235)*mix(.6,1.15,nz), du*.55); gWet *= 1.-du; float mud = smoothstep(-.9,-2.,vY+(m2-.54)*1.2)*eject; gWet = max(gWet*(1.-eject), mud*.42); // на дне ямы сыро
          gA.rgb = mix(gA.rgb, vec3(.020,.018,.016), so*.9);
          gA.rgb *= mix(1.,.42,smoothstep(.0,.5,gWet));
          diffuseColor.rgb = gA.rgb;`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(gA.a, .06, smoothstep(.45,.9,gWet)); roughnessFactor = mix(roughnessFactor,.97,max(so,du));')
        .replace('#include <normal_fragment_maps>', `{ vec2 q=(gN.xy*2.-1.)*(1.-smoothstep(.3,.8,gWet))*1.2; vec3 w=normalize(normalize(vG.xyz)+vec3(q.x,0.,q.y)*(1.+vG.w)); normal=normalize((viewMatrix*vec4(w,0.)).xyz); }`)
        .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
          if (uMirrorOn > .5 && material.roughness < .85 && vY > -.1) { // отражение двора: в луже чёткое, на сыром асфальте размытое
            vec4 mq = uMirrorM*vec4(vW.x, 0., vW.y, 1.); vec2 mu = mq.xy/mq.w;
            vec2 rp = texture(uNormal, vec3(vW*.23 + vec2(uT*.021, uT*.013), 0.)).xy + texture(uNormal, vec3(vW.yx*.31 - vec2(uT*.017, uT*.008), 0.)).xy - 1.;
            mu += (rp*.030 + (gN.xy*2.-1.)*.05*(1.-smoothstep(.3,.8,gWet)))*clamp(3.5/max(vViewPosition.z,.5), .06, 1.);
            vec3 mr = min(textureLod(uMirror, mu, clamp((material.roughness-.08)*1.5,0.,1.)*uMirrorLod).rgb, vec3(16.));
            radiance = mix(radiance, mr, 1.-smoothstep(.55,.85,material.roughness)); }
          radiance *= 1.+.9*smoothstep(.45,.9,gWet); // грязная плёнка на воде блестит сильнее чистой`);
    };
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1600, 1600, 1, 1).rotateX(-Math.PI / 2), mat);
    m.receiveShadow = true; this.groundMesh = m; this.mirror.hide.push(m);
    this.scene.add(m);
    this.land = new Terrain({ scene: this.scene, world: this.world, R: this.R, material: mat, mask: this.dug, solid: (x, z) => this.inHouse(x, z) });
  }

  // ------------------------------------------------------------ деревья без листвы (поздняя осень)
  trees() {
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 512;
    const g = cv.getContext('2d'), R = this.rng;
    g.fillStyle = '#d9d5cb'; g.fillRect(0, 0, 256, 512);
    for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(${40 + R.int(40)},${36 + R.int(36)},${34 + R.int(30)},${0.3 + R() * 0.6})`; const w = R.range(6, 60); g.fillRect(R() * 256, R() * 512, w, R.range(1, 5)); }
    for (let i = 0; i < 12; i++) { g.fillStyle = '#26221f'; g.beginPath(); g.ellipse(R() * 256, R() * 512, R.range(8, 24), R.range(5, 14), 0, 0, 7); g.fill(); }
    const birch = new THREE.CanvasTexture(cv); birch.colorSpace = THREE.SRGBColorSpace; birch.wrapS = birch.wrapT = THREE.RepeatWrapping;
    const mats = [
      new THREE.MeshStandardMaterial({ map: birch, vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide }),
    ];
    for (const mat of mats) mat.onBeforeCompile = (sh) => { // деревья дышат на ветру, гнутся от взрыва и теряют листья
      sh.uniforms.uT = this.time; sh.uniforms.uWave = WAVE;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\nattribute float aBare; uniform float uT; ${GUST}`).replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
        { vec3 ip=instanceMatrix[3].xyz; float h=position.y, b=h*h*.0016; vec2 g=gust(ip.xz)*b*1.7+vec2(sin(uT*1.1+ip.x),cos(uT*.9+ip.z))*b*.12+vec2(sin(uT*3.1+position.x*2.+h),cos(uT*2.7+position.z*2.))*length(position.xz)*.006;
          vec3 gx=vec3(g.x,-.35*length(g),g.y); transformed.x+=dot(gx,instanceMatrix[0].xyz)/max(.01,length(instanceMatrix[0].xyz)); transformed.z+=dot(gx,instanceMatrix[2].xyz)/max(.01,length(instanceMatrix[2].xyz)); transformed.y+=gx.y;
          if (color.b<.104 && (color.r-.55)/.3<aBare) transformed=vec3(0.,-3.,0.); }
        #endif`);
    };
    const kinds = [this.treeGeo(1, true), this.treeGeo(2, true), this.treeGeo(3, false), this.treeGeo(4, false)];
    const spots = [[-13, 4, 0], [-9, 7.5, 1], [-1.5, 2.2, 0], [4, 7, 2], [8.5, 3, 1], [7, 18, 3], [-14, 20, 2], [-10.5, 26, 0], [2, 24, 1], [9, 26, 0],
      [-30, 8, 3], [-34, -14, 2], [-31, 22, 1], [-28, -2, 0], [24, 24, 2], [30, 27, 0], [-12, -27, 3], [2, -28, 2], [12, -26, 1], [37, -6, 2], [38, 10, 3], [36, 2, 0], [-40, 40, 2], [-22, 44, 3], [0, 42, 2], [22, 42, 3], [45, 40, 2], [55, 10, 3], [52, -20, 2]];
    kinds.forEach((geo, k) => {
      const at = spots.filter((s) => s[2] === k);
      const im = new THREE.InstancedMesh(geo, mats[k < 2 ? 0 : 1], at.length);
      const m = new THREE.Matrix4();
      at.forEach(([x, z], i) => {
        const s = R.range(0.85, 1.2);
        const yaw = R() * 6.28, scale = new THREE.Vector3(s, s * R.range(0.92, 1.1), s);
        im.setMatrixAt(i, m.makeRotationY(yaw).scale(scale).setPosition(x, 0, z));
        this.street.tree({ im, i, x, z, scale, m4: m.clone(), q0: { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) } });
      });
      geo.setAttribute('aBare', new THREE.InstancedBufferAttribute(new Float32Array(at.length), 1));
      im.castShadow = im.receiveShadow = true;
      this.scene.add(im);
    });
    this.birds = new Birds(this.scene, spots.filter((s) => Math.hypot(s[0], s[1]) < 30)); this.mirror.hide.push(this.birds.im);
  }

  treeGeo(seed, birch) {
    const R = makeRng(seed * 991), pos = [], nor = [], uv = [], col = [], idx = [];
    const up = new THREE.Vector3(0, 1, 0), d = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    const tube = (p0, p1, r0, r1, sides, lvl, v0) => {
      d.subVectors(p1, p0).normalize(); a.crossVectors(d, Math.abs(d.y) > 0.9 ? c.set(1, 0, 0) : up).normalize(); b.crossVectors(d, a);
      const base = pos.length / 3, L0 = p0.distanceTo(p1);
      const tone = birch ? (lvl === 0 ? 0.95 : lvl === 1 ? 0.55 : 0.16) : 0.17 + R() * 0.05;
      for (let e = 0; e < 2; e++) for (let i = 0; i <= sides; i++) {
        const t = (i / sides) * Math.PI * 2, cs = Math.cos(t), sn = Math.sin(t), r = e ? r1 : r0, q = e ? p1 : p0;
        const nx = a.x * cs + b.x * sn, ny = a.y * cs + b.y * sn, nz = a.z * cs + b.z * sn;
        pos.push(q.x + nx * r, q.y + ny * r, q.z + nz * r); nor.push(nx, ny, nz);
        uv.push(i / sides, v0 + (e * L0) / 2.2); col.push(tone, tone * (birch ? 0.97 : 0.86), tone * (birch ? 0.93 : 0.74));
      }
      for (let i = 0; i < sides; i++) { const s = base + i, t = s + sides + 1; idx.push(s, t, s + 1, s + 1, t, t + 1); }
    };
    const leaf = (p) => {
      const s = R.range(0.016, 0.032), n = new THREE.Vector3(R() - 0.5, R() - 0.2, R() - 0.5).normalize(), base = pos.length / 3;
      a.crossVectors(n, up).normalize().multiplyScalar(s); b.crossVectors(n, a).normalize().multiplyScalar(s * 1.4);
      const k = R(), cr = lerp(0.55, 0.85, k), cg = lerp(0.30, 0.55, k);
      for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { pos.push(p.x + a.x * i + b.x * j, p.y + a.y * i + b.y * j, p.z + a.z * i + b.z * j); nor.push(n.x, n.y, n.z); uv.push(0.02, 0.02); col.push(cr, cg, 0.10); }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    };
    const grow = (p, dir, len, r, lvl) => {
      const seg = lvl === 0 ? 7 : lvl === 1 ? 4 : 3, q = p.clone(), v = dir.clone(), max = 5;
      for (let i = 0; i < seg; i++) {
        const n = q.clone().addScaledVector(v, len / seg), r1 = r * (1 - (lvl === 0 ? 0.11 : 0.24));
        tube(q, n, r, r1, lvl === 0 ? 9 : lvl === 1 ? 6 : lvl === 2 ? 4 : 3, lvl, i * 0.4);
        if (lvl < max - 1 && (lvl > 0 || i >= 2)) {
          const k = lvl === 0 ? 2 + R.int(2) : lvl < 3 ? 1 + R.int(2) : 1;
          for (let j = 0; j < k; j++) {
            const t = R() * 6.283, tilt = lvl === 0 ? R.range(0.55, 1.0) : R.range(0.4, 0.95);
            a.crossVectors(v, Math.abs(v.y) > 0.9 ? c.set(1, 0, 0) : up).normalize(); b.crossVectors(v, a);
            const nd = v.clone().multiplyScalar(Math.cos(tilt)).addScaledVector(a, Math.sin(tilt) * Math.cos(t)).addScaledVector(b, Math.sin(tilt) * Math.sin(t));
            nd.y += birch && lvl > 1 ? -0.25 : 0.22; nd.normalize();
            grow(n.clone().lerp(q, R() * 0.5), nd, len * (lvl === 0 ? R.range(0.28, 0.42) * (1.25 - (i / seg) * 0.6) : R.range(0.45, 0.66)), r1 * (lvl === 0 ? 0.42 : 0.55), lvl + 1);
          }
        }
        if (lvl >= 3 && R() < (birch ? 0.35 : 0.12)) leaf(n);
        q.copy(n); r = r1;
        v.x += (R() - 0.5) * (lvl ? 0.35 : 0.1); v.z += (R() - 0.5) * (lvl ? 0.35 : 0.1); v.y += lvl && !birch ? 0.08 : lvl > 2 ? -0.12 : 0; v.normalize();
      }
    };
    grow(new THREE.Vector3(0, -0.1, 0), new THREE.Vector3(0.03, 1, 0.02).normalize(), birch ? 11 : 9.5, birch ? 0.15 : 0.19, 0);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx);
    return g;
  }

  setGrass(count) {
    this.mown = false; const H = this.mirror.hide;
    if (this.grassMesh) { H.splice(H.indexOf(this.grassMesh), 1); this.scene.remove(this.grassMesh); this.grassMesh.geometry.dispose(); this.grassMesh.material.dispose(); this.grassMesh.dispose(); this.grassMesh = null; }
    this.grassCount = count; if (!count) return;
    const blades = [], R = makeRng(41);
    for (let i = 0; i < 9; i++) {
      const h = R.range(0.05, 0.19), w = 0.0055, a = R() * 6.28, lx = (R() - 0.5) * 0.12, lz = (R() - 0.5) * 0.12, ox = (R() - 0.5) * 0.14, oz = (R() - 0.5) * 0.14, cx = Math.cos(a) * w, cz = Math.sin(a) * w;
      blades.push(ox - cx, 0, oz - cz, ox + cx, 0, oz + cz, ox + lx, h, oz + lz);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(blades, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(blades.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uT = this.time; sh.uniforms.uWave = WAVE; sh.uniforms.uDusty = DUSTY;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\nuniform float uT; varying float vH; ${GUST}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\n vH=position.y/.2; vec3 ip=instanceMatrix[3].xyz; transformed.x+=sin(uT*1.9+ip.x*.6+ip.z*.4)*.035*vH; transformed.z+=cos(uT*1.5+ip.z*.7)*.025*vH; vec2 gw=gust(ip.xz); gw*=vH*.06/(1.+length(gw)*.35); vec3 gx=vec3(gw.x,0.,gw.y); transformed.x+=dot(gx,instanceMatrix[0].xyz); transformed.z+=dot(gx,instanceMatrix[2].xyz); transformed.y*=1.-min(.75,length(gw)*5.);`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vH; uniform float uDusty;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb=mix(diffuseColor.rgb*mix(.35,1.15,vH),vec3(.26,.24,.20)*mix(.5,1.1,vH),uDusty*.7);');
    };
    const im = new THREE.InstancedMesh(g, mat, count), m = new THREE.Matrix4(), c = new THREE.Color(), s = new THREE.Vector3();
    let n = 0;
    for (let tries = 0; n < count && tries < count * 6; tries++) {
      const r = 50 * R() ** 0.62, t = R() * 6.28, x = Math.cos(t) * r - 2, z = Math.sin(t) * r + 8;
      const [a, b, d] = this.surface(x, z);
      if (a > 60 || b > 60 || d > 90 || this.inHouse(x, z)) continue;
      const k = R.range(0.7, 1.5);
      im.setMatrixAt(n, m.makeRotationY(R() * 6.28).scale(s.set(k, k * R.range(0.7, 1.2), k)).setPosition(x, 0, z));
      const q = R(); im.setColorAt(n, c.setRGB(lerp(0.13, 0.36, q), lerp(0.15, 0.30, q), lerp(0.05, 0.12, q)));
      n++;
    }
    im.count = n; im.receiveShadow = true; this.blades = new Map(); // трава по квадратам 4 м, чтобы быстро находить её у ямы
    for (let i = 0; i < n; i++) { const k = Math.floor(im.instanceMatrix.array[i * 16 + 12] / 4) * 1000 + Math.floor(im.instanceMatrix.array[i * 16 + 14] / 4); let q = this.blades.get(k); if (!q) this.blades.set(k, q = []); q.push(i); }
    im.frustumCulled = false;
    this.scene.add(im); this.grassMesh = im; H.push(im);
  }

  inHouse(x, z) { return (x > -17 && x < 16 && z > -25 && z < -10.5) || (x > 20 && x < 34 && z > -18 && z < 20); }

  backdrop() {
    const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 512;
    const g = cv.getContext('2d'), R = this.rng;
    const lc = document.createElement('canvas'); lc.width = 1024; lc.height = 512; const lg = lc.getContext('2d'); lg.fillStyle = '#000'; lg.fillRect(0, 0, 1024, 512); let lit; // горящие окна отдельно: свет может погаснуть
    g.fillStyle = '#b3ada0'; g.fillRect(0, 0, 1024, 512);
    for (let i = 0; i < 12; i++) for (let f = 0; f < 5; f++) {
      const x = i * 85.3, y = 30 + f * 92;
      g.fillStyle = `rgba(0,0,0,${0.02 + R() * 0.07})`; g.fillRect(x, y - 30, 85, 92);
      g.strokeStyle = '#6f6b63'; g.lineWidth = 2; g.strokeRect(x, y - 30, 85.3, 92);
      g.fillStyle = '#d8d5cb'; g.fillRect(x + 20, y, 45, 42); g.fillStyle = (lit = R() < 0.1) ? '#3a3226' : `rgb(${30 + R.int(30)},${36 + R.int(30)},${42 + R.int(30)})`; g.fillRect(x + 23, y + 3, 17, 36); g.fillRect(x + 43, y + 3, 19, 36); if (lit) { lg.fillStyle = ['#ffd98a', '#ffc46a', '#f2e6c8'][R.int(3)]; lg.fillRect(x + 23, y + 3, 17, 36); lg.fillRect(x + 43, y + 3, 19, 36); }
      if (f > 0 && (i % 4 === 1)) { g.fillStyle = ['#7d919c', '#8b9a86', '#a39a80'][R.int(3)]; g.fillRect(x + 4, y + 30, 77, 28); }
    }
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    const wall = new THREE.MeshStandardMaterial({ map: t, roughness: 0.9, emissive: 0xffffff, emissiveIntensity: 0.6, emissiveMap: Object.assign(new THREE.CanvasTexture(lc), { colorSpace: THREE.SRGBColorSpace }) }), top = std2(0x4a4845);
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), [wall, wall, top, top, wall, wall], 16), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    this.lights = wall; const list = [[-70, -50, 46, 15, 0.1], [-5, -68, 60, 15, 0], [62, -62, 46, 15, -0.15], [92, -8, 50, 15, 1.57], [88, 60, 60, 15, 1.5], [-80, 12, 60, 15, 1.62], [-72, 80, 46, 15, 0.9], [0, 84, 60, 15, 0.02], [60, 100, 46, 27, 0.1],
      [-130, -60, 40, 27, 0.4], [-30, -140, 30, 27, 0], [50, -150, 60, 15, 0.1], [140, -60, 30, 27, 0.2], [150, 60, 60, 27, 1.5], [-150, 60, 60, 15, 1.3], [-40, 160, 40, 27, 0.1]];
    list.forEach(([x, z, len, h, a], i) => im.setMatrixAt(i, m.compose(new THREE.Vector3(x, h / 2, z), q.setFromEuler(e.set(0, a, 0)), new THREE.Vector3(len, h, 12))));
    im.frustumCulled = false; this.scene.add(im);
    function std2(c) { return new THREE.MeshStandardMaterial({ color: c, roughness: 0.95 }); }
    // дальняя полоса деревьев
    const tc = document.createElement('canvas'); tc.width = 1024; tc.height = 128;
    const h = tc.getContext('2d');
    for (let i = 0; i < 900; i++) { const x = R() * 1024, hh = R.range(30, 110); h.strokeStyle = `rgba(${64 + R.int(26)},${58 + R.int(22)},${48 + R.int(18)},${0.25 + R() * 0.5})`; h.lineWidth = R.range(0.6, 2); h.beginPath(); h.moveTo(x, 128); h.quadraticCurveTo(x + R.range(-8, 8), 128 - hh * 0.6, x + R.range(-16, 16), 128 - hh); h.stroke(); }
    const bt = new THREE.CanvasTexture(tc); bt.colorSpace = THREE.SRGBColorSpace; bt.wrapS = THREE.RepeatWrapping; bt.repeat.x = 9;
    const band = new THREE.Mesh(new THREE.CylinderGeometry(210, 210, 13, 48, 1, true), new THREE.MeshBasicMaterial({ map: bt, transparent: true, side: THREE.BackSide, depthWrite: false }));
    band.position.y = 6; band.renderOrder = -1; this.scene.add(band);
  }

  height(x, z) { return this.land.height(x, z); }

  /** Вырыть воронку. Под домами земля не проваливается: там фундамент. */
  crater(x, z, r, depth = 0.5) { if (this.inHouse(x, z)) return false; this.land.dig(x, z, r, depth); this.mow(x, z, r); return true; }
  /** Вмятина от обломка. На асфальте мельче, чем на газоне. */
  dent(x, z, J) {
    if (this.inHouse(x, z)) return; const [a, c] = this.surface(x, z), k = clamp(Math.sqrt(J / 90000), 0, 1.2) * (a > 90 || c > 90 ? 0.45 : 1); if (k < 0.16) return;
    const r = 0.45 + 0.6 * k; this.land.dent(x, z, r, 0.05 + 0.24 * k); this.mow(x, z, r * 0.6);
  }
  /** Траву в яме срезает, вокруг — садит на новую высоту. */
  mow(x, z, r) {
    const g = this.grassMesh; if (!g) return; const A = g.instanceMatrix.array, G = this.blades; this.mown = true;
    for (let i = Math.floor((x - r * 2.1) / 4); i <= Math.floor((x + r * 2.1) / 4); i++) for (let j = Math.floor((z - r * 2.1) / 4); j <= Math.floor((z + r * 2.1) / 4); j++) for (const n of G.get(i * 1000 + j) || []) {
      const o = n * 16, d = Math.hypot(A[o + 12] - x, A[o + 14] - z); if (d < r * 1.3) { A[o] = A[o + 2] = A[o + 5] = A[o + 8] = A[o + 10] = 0; } else if (d < r * 2.1) A[o + 13] = this.land.height(A[o + 12], A[o + 14]) - 0.01;
    }
    g.instanceMatrix.needsUpdate = true;
  }

  /** Ударная волна по двору. k — масштаб боеприпаса. */
  blast(p, k, skip) {
    this.cars.blast(p, k, skip); this.street.blast(p, k); gust(p, k > 2 ? Math.min(8, 1.7 * k) : 1.3 * k); if (this.birds.scare(p, 30 + 40 * k)) this.onBirds?.();
    const r = 5 + 6 * k; for (const o of this.street.items) { // листья сдувает
      if (o.kind !== 'tree' || o.state) continue; const d = Math.hypot(o.x - p.x, o.z - p.z); if (d > r) continue;
      const A = o.im.geometry.attributes.aBare, was = A.getX(o.i), now = Math.min(1, was + clamp(1.25 - d / r, 0.15, 1)); if (now - was > 0.05) { A.setX(o.i, now); A.needsUpdate = true; this.onLeaves?.(o, p, Math.round((now - was) * 70)); }
    }
  }
  /** Тяжёлая бомба: в квартале моргает и гаснет свет, на всё вокруг садится пыль. */
  havoc(k) { if (this.grid === undefined) this.grid = 0; this.silt = Math.min(0.85, (this.silt || 0) + 0.34 * k); }
  /** На что-то во дворе упал обломок. */
  struck(handle, J, p) { return this.cars.struck(handle, J, p) || this.street.struck(handle, J, p); }
  reset() { this.silt = DUSTY.value = 0; this.grid = undefined; this.lights.emissiveIntensity = 0.6; this.birds.reset(); for (const o of this.street.items) if (o.kind === 'tree') { const A = o.im.geometry.attributes.aBare; A.array.fill(0); A.needsUpdate = true; }
    this.land.clear(); if (this.mown) this.setGrass(this.grassCount); this.marks.fill(0); this.markDirty = true; this.cars.reset(); this.street.reset(); }
  sync() { const a = this.cars.sync(), b = this.street.sync(); return a || b; }

  update(dt) {
    this.time.value += dt; this.cars.update(dt); WAVE.value.z += dt; this.birds.update(dt);
    DUSTY.value += ((this.silt || 0) - DUSTY.value) * Math.min(1, dt * 0.07);
    if (this.grid < 3) { this.grid += dt; this.lights.emissiveIntensity = this.grid > 1.6 ? 0 : 0.6 * (Math.sin(this.grid * 31) + Math.sin(this.grid * 47) > 0.2 ? 1 : 0.1); }
    if (this.markDirty) { this.markDirty = false; this.markTex.needsUpdate = true; }
  }
}
