// Двор: земля со сплат-картой, трава, деревья, фонари, лавки, машины, дальние дома.

import * as THREE from 'three';
import { pocked } from '../render/pocks.js';
import { Terrain } from './terrain.js';
import { Birds } from './birds.js';
import { GUST, WAVE, DUSTY, gust } from '../render/gust.js';
import { MOOD, SNOW, GREEN, LAMP } from '../render/mood.js';
import { MAP, SPAWN, solid, free, HORIZON, ROADS, PATHS, TRAILS, PAVED, TILED, PLAYS, BEDS, SITES, SOLIDS, at, doors } from './plan.js';
import { Herd, share } from '../render/herd.js';
import { Quarter } from './quarter.js';
import { Weather } from './weather.js';
import { makeRng, lerp, hash, clamp } from '../core/math.js';
import { DEEP, LAYERS, L } from './layers.js';
import { DELVE, RELIEF } from '../render/relief.js';
import { Street } from './street.js';
import { surge } from '../blast.js';
import { Vehicles } from './vehicles.js';

const TALL = Math.sqrt(MAP.band / 290); // полоса леса на горизонте тем выше, чем она дальше
const SPAN = MAP.span, [HX, HZ] = MAP.half, ROOMY = (HX * HZ) / 21500, LAWN = 76, CUT = 0.5; // размер карты города и сторона коврика травы вокруг игрока, м
// поваленное дерево: ветки ложатся на землю, а не протыкают её
const LIE = `#include <project_vertex>
  #ifndef USE_INSTANCING
  { vec4 wp=modelMatrix*vec4(transformed,1.); float side=length(position.xz); if (wp.y<.12 && side>.16) { float dp=.12-wp.y; wp.y=.03+.09*exp(-dp*1.4)+fract(side*7.3)*.05; wp.xz+=normalize(vec2(position.x,position.z)+.001)*min(dp,.8)*.25; mvPosition=viewMatrix*wp; gl_Position=projectionMatrix*mvPosition; } }
  #endif`;

export class Environment {
  constructor({ scene, tex, RAPIER, world, mirror }) {
    this.surf = []; // дела, которые ждут прихода взрывной волны
    this.mirror = mirror;
    this.scene = scene; this.R = RAPIER; this.world = world; this.tex = tex;
    this.rng = makeRng(77);
    this.street = new Street({ scene, world, RAPIER, tex }); this.cars = new Vehicles({ scene, world, RAPIER, tex }); this.cars.height = (x, z) => this.height(x, z);
    this.time = { value: 0 };
    this.paint();
    this.ground();
    this.trees();
    this.backdrop(); this.quarter = new Quarter({ scene, tex, world, RAPIER, street: this.street, env: this }); this.street.seal(); this.weather = new Weather(scene, this.time);
  }

  // ------------------------------------------------------------ карта покрытий: R асфальт, G плитка/бетон, B голая земля
  paint() {
    const N = MAP.paper, cv = document.createElement('canvas');
    cv.width = cv.height = N;
    const g = cv.getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#000'; g.fillRect(0, 0, N, N);
    const k = N / SPAN;
    g.setTransform(k, 0, 0, k, N / 2, N / 2); // дальше рисуем в метрах (x, z)
    g.globalCompositeOperation = 'lighter';
    const path = (c, w, pts) => { g.strokeStyle = c; g.lineWidth = w; g.lineJoin = g.lineCap = 'round'; g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p))); g.stroke(); };
    const soft = (pts) => { const o = [pts[0]]; for (let i = 1; i < pts.length - 1; i++) { const [a, b, c] = [pts[i - 1], pts[i], pts[i + 1]]; for (const t of [0.15, 0.5, 0.85]) o.push([0, 1].map((q) => { const u = (a[q] + b[q]) / 2, v = (b[q] + c[q]) / 2; return (1 - t) ** 2 * u + 2 * t * (1 - t) * b[q] + t * t * v; })); } o.push(pts.at(-1)); return o; }; // дорожки без острых углов
    const rect = (c, [x, z, hx, hz, a]) => { g.save(); g.translate(x, z); g.rotate(-a); g.fillStyle = c; g.fillRect(-hx, -hz, 2 * hx, 2 * hz); g.restore(); };
    for (const [w, pts] of PATHS) path('#0f0', w, soft(pts));
    for (const b of TILED) rect('#0f0', b);
    g.globalCompositeOperation = 'source-over'; for (const b of PAVED) rect('#f00', b); for (const q of ROADS) if (!q.dirt) path('#f00', q.w, q.line); g.globalCompositeOperation = 'lighter';
    for (const [w, pts] of TRAILS) path('rgba(0,0,255,.85)', w, soft(pts)); // натоптано
    const R = this.rng;
    for (const q of ROADS) if (q.dirt) path('rgba(0,0,255,.8)', q.w, q.line); // просёлок
    for (let i = 0; i < 340 * ROOMY; i++) { const x = R.range(-HX, HX), z = R.range(-HZ, HZ - 5), r = R.range(0.5, 2.6); const gr = g.createRadialGradient(x, z, 0, x, z, r); gr.addColorStop(0, 'rgba(0,0,255,.75)'); gr.addColorStop(1, 'rgba(0,0,255,0)'); g.fillStyle = gr; g.fillRect(x - r, z - r, r * 2, r * 2); }
    for (const [x, z, a] of PLAYS) { g.fillStyle = 'rgba(0,0,255,.8)'; g.beginPath(); g.ellipse(x, z, 6.8, 5.4, -a, 0, 7); g.fill(); }
    for (const [x, z, hx, hz] of BEDS) for (let i = -2; i < 3; i++) rect('rgba(0,0,255,1)', [x + i * hx * 0.4, z, hx * 0.14, hz, 0]); // грядки
    for (const [x, z, hx, hz, a] of SOLIDS) rect('#00f', [x, z, hx - 0.5, hz - 0.2, a]); // под домами трава не растёт
    this.splat = g.getImageData(0, 0, N, N).data; this.N = N;
    const t = this.splatTex = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.NoColorSpace; t.flipY = false; t.anisotropy = 4;
    // копоть (R) и бетонная пыль (G) — дорисовываются по ходу игры
    this.mN = MAP.marks; this.marks = new Uint8Array(this.mN * this.mN * 2);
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
    const a = Math.max(0, Math.floor(cz - R)), b = Math.min(N - 1, Math.ceil(cz + R)); this.markLo = Math.min(this.markLo ?? N, a); this.markHi = Math.max(this.markHi ?? 0, b); this.markDirty = true;
  }

  ground() {
    const mat = new THREE.MeshStandardMaterial({ roughness: 1 }); this.dug = new THREE.DataTexture(new Uint8Array(Terrain.AREA[4] * Terrain.AREA[5]), Terrain.AREA[4], Terrain.AREA[5], THREE.RedFormat); this.dug.unpackAlignment = 1; this.dug.needsUpdate = true;
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, { uAlbedo: { value: this.tex.albedo }, uNormal: { value: this.tex.normal }, uSplat: { value: this.splatTex }, uMarks: { value: this.markTex }, uT: this.time, uDug: { value: this.dug }, uDusty: DUSTY, uSnow: SNOW, uGreen: GREEN, uRelief: RELIEF, ...this.mirror.uniforms });
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aDirt; attribute vec2 aHeap; varying vec2 vH; varying vec2 vW; varying vec4 vG; varying float vY;').replace('#include <project_vertex>', '#include <project_vertex>\nvW=position.xz; vY=position.y; vG=vec4(normal,aDirt); vH=aHeap;');
      const sc = (n) => `${(1 / LAYERS[L[n]][1]).toFixed(4)}, ${L[n]}.`, deep = (n) => `gK=${(1 / LAYERS[L[n]][1]).toFixed(4)}; gId=${L[n]}.; D=${DEEP[n][0].toFixed(4)}`;
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec2 vW; varying vec2 vH; varying vec4 vG; varying float vY; uniform sampler2D uDug; uniform float uDusty, uSnow, uGreen; uniform highp sampler2DArray uAlbedo; uniform highp sampler2DArray uNormal; uniform sampler2D uSplat; uniform sampler2D uMarks; uniform sampler2D uMirror; uniform mat4 uMirrorM; uniform float uMirrorOn, uMirrorLod, uT;
          ${DELVE}
          vec4 gA, gN; float gWet; vec2 gP, gDx, gDy; bool gNear = false; int gSide = 0; const vec2 wetT = vec2(.475,.445);
          vec3 even(vec3 c, vec3 p, float k){ float l=log2(float(textureSize(uAlbedo,0).x)); vec3 m=textureLod(uAlbedo,p,l-3.).rgb, g=textureLod(uAlbedo,vec3(.5,.5,p.z),l).rgb; return c*mix(vec3(1.), clamp(g*g/max(m*m,vec3(.004)),.45,2.2), k); } // снять пятна, по которым виден повтор плитки
          void pick(out vec4 a, out vec4 n, float k, float id, float e){ vec3 p=vec3(gP*k,id); if (gNear) { a=textureGrad(uAlbedo,p,gDx*k,gDy*k); n=textureGrad(uNormal,p,gDx*k,gDy*k); } else { a=texture(uAlbedo,p); n=texture(uNormal,p); } a.rgb=even(a.rgb*a.rgb,p,e); }
          // стык двух покрытий идёт по рельефу: что выше, то и видно
          void lay(inout vec4 a, inout vec4 n, float k, float id, float w){ if (w<.003) return; vec4 q, m; pick(q,m,k,id,.8); w=clamp(w+(m.a-n.a)*2.4*w*(1.-w),0.,1.); a=mix(a,q,w); n=mix(n,m,w); }`)
        .replace('#include <map_fragment>', `
          if (vG.w < .0005) { vec2 du=(vW-vec2(${Terrain.AREA[0]}.,${Terrain.AREA[1]}.))/vec2(${Terrain.AREA[2]}.,${Terrain.AREA[3]}.); if (all(greaterThan(du,vec2(0.)))&&all(lessThan(du,vec2(1.)))&&texelFetch(uDug,ivec2(du*vec2(${Terrain.AREA[4]}.,${Terrain.AREA[5]}.)),0).r>.5) discard; } // этот квадрат перерыт, у него своя сетка
          vec2 su = vW/${SPAN}.+.5; float nz = texture(uAlbedo, vec3(vW*.31,1.)).g, mz = texture(uAlbedo, vec3(vW*.021,0.)).g, m2 = texture(uAlbedo, vec3(vW*.11+.3,0.)).g;
          vec3 sp = texture(uSplat, su + (vec2(nz, texture(uAlbedo, vec3(vW.yx*.31,1.)).g)-.6)*.006).rgb;
          if (abs(su.x-.5)>.497 || abs(su.y-.5)>.497) sp = vec3(0.);
          float leaf = smoothstep(.50,.66,m2 + (nz-.6)*.5)*.85*(1.-uGreen)*(1.-uSnow), eject = smoothstep(.30,.62,vG.w + (nz-.6)*.9 + (mz-.53)*.8); sp = mix(sp, vec3(0.,0.,1.), eject);
          float soil = smoothstep(.3,.7,sp.b + (nz-.55)*.9), as = smoothstep(.42,.58,sp.r + (nz-.6)*.25), pv = smoothstep(.42,.58,sp.g + (nz-.6)*.2);
          // рельеф под ногами: зерно асфальта, комья земли, трава и листва
          gP = vW; gDx = dFdx(vW); gDy = dFdy(vW); float yx = dFdx(vY), yy = dFdy(vY), away = length(vViewPosition); vec3 Nw = normalize(vG.xyz);
          float hp = smoothstep(.22,.62, vH.x + (nz-.6)*.9 + (m2-.54)*.8)*step(.004,vH.x); // завал: битый бетон и кирпич
          if (vG.w + vH.x > .01 && Nw.y < .72 + (nz-.6)*.6) { gNear = true; if (abs(Nw.x) > abs(Nw.z)) { gSide = 1; gP = vec2(vW.y,vY); gDx = vec2(gDx.y,yx); gDy = vec2(gDy.y,yy); } else { gSide = 2; gP = vec2(vW.x,vY); gDx = vec2(gDx.x,yx); gDy = vec2(gDy.x,yy); } } // крутая стенка ямы: рисунок ложится по ней, а не тянется сверху вниз
          if (uRelief > .5 && away < 11. && gSide == 0) { float gK, gId, D; if (hp > .5) { ${deep('RUBBLE')}*.5*smoothstep(.5,.8,hp); } else if (pv > .5) { ${deep('ASPHALT')}; D = 0.; } else if (as > .5) { ${deep('ASPHALT')}*smoothstep(.5,.8,as); } else if (soil > .5) { ${deep('DIRT')}*smoothstep(.5,.8,soil); } else if (leaf > .5) { ${deep('LEAVES')}; } else { ${deep('GRASS')}; }
            if (as <= .5 && soil <= .5 && hp <= .5) D *= 1. - smoothstep(.2,.5,max(max(as,soil),pv));
            D *= (1. - smoothstep(6.,11.,away))*(1. - .85*uSnow)*smoothstep(.6,.9,Nw.y); vec3 Vw = normalize(cameraPosition - vec3(vW.x,vY,vW.y)); float top;
            if (D > .0004 && Vw.y > .02) { gNear = true; float l = max(0., log2(max(length(gDx),length(gDy))*gK*float(textureSize(uNormal,0).x)) - .5); gP = delve(vW, -Vw.xz/max(Vw.y,.2), vec2(gK), gId, D, l, top);
              #if NUM_DIR_LIGHTS > 0
                vec3 Lw = (vec4(directionalLights[0].direction,0.)*viewMatrix).xyz; if (Lw.y > .02) gSelf = mix(1., shade1(gP, Lw.xz/max(Lw.y,.2), vec2(gK), gId, D, l, top), 1. - smoothstep(6.,11.,away));
              #endif
            } }
          pick(gA, gN, ${sc('GRASS')}, .85); { float lu=dot(gA.rgb,vec3(.3,.6,.1)); gA.rgb=mix(gA.rgb,vec3(.38,.86,.16)*lu*1.05,uGreen*.88); }
          lay(gA, gN, ${sc('LEAVES')}, leaf); // осенью листва лежит пятнами
          lay(gA, gN, ${sc('DIRT')}, soil); gA.rgb *= mix(vec3(1.), vec3(.50,.43,.36), eject);
          gA.rgb *= mix(.80, 1.35, smoothstep(.44,.62,mz)); 
          lay(gA, gN, ${sc('ASPHALT')}, as);
          lay(gA, gN, ${sc('CONCRETE')}, pv);
          if (hp > .003) { vec4 q, m; pick(q,m,${sc('RUBBLE')},.75); float lu = dot(q.rgb,vec3(.3,.6,.1)), part = texture(uAlbedo,vec3(gP*.4545,${L.RUBBLE}.),3.).g, br = clamp(vH.y*1.3-.1+(mz-.53),0.,1.); q.rgb = mix(vec3(lu), q.rgb, .45)*mix(.20,.92,smoothstep(.28,.66,m.a))*mix(.72,1.18,smoothstep(.42,.62,part))*mix(vec3(1.02,1.01,.97), vec3(1.10,.90,.77), br*.7)*mix(.7,1.08,smoothstep(.4,.66,m2)); // битый бетон серый, кирпичный бой теплее
            float w = clamp(hp+(m.a-gN.a)*2.4*hp*(1.-hp),0.,1.); gA = mix(gA,q,w); gN = mix(gN,m,w); pv *= 1.-hp; as *= 1.-hp; }
          vec2 tl = abs(fract(vW/1.0)-.5); float jt = smoothstep(.488,.497,max(tl.x,tl.y))*pv; gA.rgb *= 1.-.55*jt;
          float hard = max(as,pv); gA.rgb *= mix(1., mix(.72,1.12,smoothstep(.45,.61,m2)), hard);
          float pu = texture(uAlbedo, vec3(vW*.047+.13,0.)).g; // редкие лужи в просадках асфальта
          float pool = pu + (m2-.54)*.35 + (.5-gN.a)*.030; gWet = smoothstep(wetT.x, wetT.y, pool)*as; // вода стоит в низинах зерна, край лужи рваный
          float damp = smoothstep(wetT.x-.026, wetT.x, pool)*as*(1.-.9*uGreen)*(1.-uSnow); gA.rgb *= 1.-.24*damp; gA.a *= 1.-(.50-.30*gN.a)*damp; // вокруг лужи асфальт сырой и темнее
          gWet *= 1.-.75*uGreen; // летом сухо
          if (uSnow>.5) { // снег: на газоне целый, на дороге укатан и протаял, в свежих ямах его нет
            float cv=.80+(mz-.53)*1.5+(nz-.6)*.45+(m2-.54)*.8-as*.42-pv*.36-sp.b*.2, sn=smoothstep(.30,.52,cv)*(1.-smoothstep(.05,.35,eject))*(1.-hp);
            vec3 sc=mix(vec3(.58,.61,.67),vec3(.82,.86,.92),smoothstep(.45,.75,cv))*mix(.90,1.06,nz); gA.rgb=mix(gA.rgb*mix(1.,.7,as),sc,sn); gA.a=mix(gA.a,.72,sn); gN=mix(gN,vec4(.5+(gN.xy-.5)*.35,gN.zw),sn); gWet*=1.-sn; }
          vec2 mk = texture(uMarks, su).rg; float so = smoothstep(.08,.8,mk.r+(nz-.6)*.5*step(.02,mk.r)), du = smoothstep(.05,.9,mk.g+uDusty*.42+(nz-.6)*.6*step(.02,mk.g+uDusty));
          gA.rgb = mix(gA.rgb, vec3(.27,.258,.235)*mix(.6,1.15,nz), du*.55); gWet *= 1.-du; float mud = smoothstep(-.9,-2.,vY+(m2-.54)*1.2)*eject; gWet = max(gWet*(1.-eject), mud*.42); // на дне ямы сыро
          gA.rgb = mix(gA.rgb, vec3(.020,.018,.016), so*.9);
          gA.rgb *= mix(1.,.42,smoothstep(.0,.5,gWet));
          diffuseColor.rgb = gA.rgb;`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(gA.a, .06, smoothstep(.45,.9,gWet)); roughnessFactor = mix(roughnessFactor,.97,max(so,du));')
        .replace('#include <normal_fragment_maps>', `{ vec2 q=(gN.xy*2.-1.)*(1.-smoothstep(.3,.8,gWet))*1.2; vec3 w=normalize(normalize(vG.xyz)+(gSide==0?vec3(q.x,0.,q.y):gSide==1?vec3(0.,q.y,q.x):vec3(q.x,q.y,0.))*(1.+vG.w)); normal=normalize((viewMatrix*vec4(w,0.)).xyz); }`)
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directDiffuse *= gSelf; reflectedLight.directSpecular *= gSelf;')
        .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
          iblIrradiance *= mix(.85, 1., gN.b); radiance *= mix(.5, 1., gN.b); // щели темнее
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
    this.land = new Terrain({ scene: this.scene, world: this.world, R: this.R, material: mat, mask: this.dug, solids: SOLIDS });
  }

  // ------------------------------------------------------------ деревья без листвы (поздняя осень)
  trees() {
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 512;
    const g = cv.getContext('2d'), R = this.rng;
    g.fillStyle = '#d9d5cb'; g.fillRect(0, 0, 256, 512);
    for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(${40 + R.int(40)},${36 + R.int(36)},${34 + R.int(30)},${0.3 + R() * 0.6})`; const w = R.range(6, 60); g.fillRect(R() * 256, R() * 512, w, R.range(1, 5)); }
    for (let i = 0; i < 12; i++) { g.fillStyle = '#26221f'; g.beginPath(); g.ellipse(R() * 256, R() * 512, R.range(8, 24), R.range(5, 14), 0, 0, 7); g.fill(); }
    const [bark, barkN] = [['bark', '#9a8f7e', 1.7], ['bark_n', '#8080ff', 1]].map(([f, tint, k], i) => { // кора: сначала ровный цвет, фото подъедет позже
      const c = document.createElement('canvas'); c.width = c.height = 512; const q = c.getContext('2d'), t = new THREE.CanvasTexture(c), im = new Image(); q.fillStyle = tint; q.fillRect(0, 0, 512, 512); if (!i) t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
      im.onload = () => { q.filter = k > 1 ? `brightness(${k}) saturate(.8)` : 'none'; q.drawImage(im, 0, 0, 512, 512); t.needsUpdate = true; }; im.src = `./tex/${f}.webp`; return t; });
    const birch = new THREE.CanvasTexture(cv); birch.colorSpace = THREE.SRGBColorSpace; birch.wrapS = birch.wrapT = THREE.RepeatWrapping;
    const mats = [
      new THREE.MeshStandardMaterial({ map: birch, vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }),
      new THREE.MeshStandardMaterial({ map: bark, normalMap: barkN, vertexColors: true, roughness: 0.95, side: THREE.DoubleSide }),
    ];
    for (const mat of mats) mat.onBeforeCompile = (sh) => { // деревья дышат на ветру, гнутся от взрыва и теряют листья
      sh.uniforms.uT = this.time; sh.uniforms.uWave = WAVE; sh.uniforms.uSnow = SNOW; sh.uniforms.uGreen = GREEN;
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vTop; uniform float uSnow;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb=mix(diffuseColor.rgb,vec3(.82,.86,.92),uSnow*smoothstep(.25,.7,vTop));');
      sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\nattribute float aBare; varying float vTop; uniform float uT, uSnow, uGreen; ${GUST}`).replace('#include <project_vertex>', LIE).replace('#include <begin_vertex>', `#include <begin_vertex>
        vTop=normal.y; if (color.b<.104 && uSnow+uGreen>.5) transformed=vec3(0.);
        #ifdef USE_INSTANCING
        { vec3 ip=instanceMatrix[3].xyz; float h=position.y, b=h*h*.0016; vec2 g=gust(ip.xz)*b*1.7+vec2(sin(uT*1.1+ip.x),cos(uT*.9+ip.z))*b*.12+vec2(sin(uT*3.1+position.x*2.+h),cos(uT*2.7+position.z*2.))*length(position.xz)*.006;
          vec3 gx=vec3(g.x,-.35*length(g),g.y); transformed.x+=dot(gx,instanceMatrix[0].xyz)/max(.01,length(instanceMatrix[0].xyz)); transformed.z+=dot(gx,instanceMatrix[2].xyz)/max(.01,length(instanceMatrix[2].xyz)); transformed.y+=gx.y;
          if (color.b<.104 && (color.r-.55)/.3<aBare) transformed=vec3(0.,-3.,0.); }
        #endif`);
    };
    for (const mat of mats) pocked(mat); // ствол у взрыва посечён
    // породы: две берёзы, клён, липа, тополь, ель. Вблизи ветви подробные, дальше 20 м без тонких прутиков, издали — ствол, крупные сучья и редкие карточки
    const KIND = [[1, true], [2, true], [3, false], [4, false], [6, false], [8, false, true]], spots = this.forest(R), m = new THREE.Matrix4();
    this.leafMat = this.foliage(0); this.firMat = this.foliage(1); this.copses = [];
    KIND.forEach(([seed, birch, fir], k) => {
      const list = spots.filter((s) => s[2] === k), n = list.length; if (!n) return;
      const geo = fir ? new THREE.CylinderGeometry(0.03, 0.17, 9, 7).translate(0, 4.5, 0) : this.treeGeo(seed, birch, 4); if (fir) geo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count * 3).fill(0.19), 3));
      const wood = mats[birch ? 0 : 1], leaf = fir ? this.firMat : this.leafMat, D = leaf.userData.depth, T = geo.userData.tips, crown = fir ? this.firGeo() : this.crownGeo(T, k, 400), far = fir ? this.firGeo(1.05) : this.crownGeo(T, k + 20, 84, 1, 2.3);
      const herd = new Herd(this.scene, n, [...(fir ? [] : [{ to: 20, parts: [[geo, wood], [crown, leaf, D]] }]), { to: 46, parts: [[fir ? geo : share(geo, geo.userData.mid), wood], [fir ? crown : share(crown), leaf, D]] }, { to: 190, parts: [[fir ? geo : share(geo, geo.userData.bare), wood], [far, leaf, D]] }, ...(ROOMY > 2 ? [{ to: 430, parts: [[fir ? this.firGeo(2.1) : this.crownGeo(T, k + 40, 30, 1, 3.7), leaf]], cast: false }] : [])], { r: 4.5, extra: 'aBare' }); this.copses.push(herd);
      list.forEach(([x, z, , tall], i) => {
        const s = R.range(0.82, 1.2), yaw = R() * 6.28, scale = new THREE.Vector3(s * (tall ? 0.62 : 1), s * (tall ? 1.35 : R.range(0.92, 1.1)), s * (tall ? 0.62 : 1)); herd.set(i, m.makeRotationY(yaw).scale(scale).setPosition(x, 0, z));
        this.street.tree({ herd, i, parts: [[geo, wood], [crown, leaf, D]], x, z, scale, fir, m4: m.clone(), q0: { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) } });
      });
    });
    this.bushes(R); const [bx, bz] = MAP.birds || [SPAWN[0], SPAWN[2]];
    this.birds = new Birds(this.scene, spots.filter((s) => s[2] < 2 && Math.hypot(s[0] - bx, s[1] - bz) < 45)); this.mirror.hide.push(this.birds.im);
  }

  /** Где растут деревья: [x, z, порода, узкая крона]. Не на дорогах, не вплотную к домам и не слишком тесно. */
  forest(R) {
    const out = [], G = new Map(), Q = 8, tight = (x, z, gap) => { const i = Math.floor(x / Q), j = Math.floor(z / Q); for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) { const q = G.get(a * 4096 + b); if (q) for (const t of q) if (Math.hypot(t[0] - x, t[1] - z) < gap) return true; } return false; }, ok = (x, z, gap, m) => { if (!free(x, z, m) || tight(x, z, gap)) return false; for (const [a, b] of [[0, 0], [0.8, 0], [-0.8, 0], [0, 0.8], [0, -0.8]]) if (this.surface(x + a, z + b)[1] > 60) return false; return true; };
    const put = (x, z, gap, m, k, tall) => { if (!ok(x, z, gap, m)) return; const t = [x, z, k, tall], c = Math.floor(x / Q) * 4096 + Math.floor(z / Q); out.push(t); G.has(c) ? G.get(c).push(t) : G.set(c, [t]); }, kind = () => { const q = R(); return q < 0.52 ? R.int(4) : q < 0.8 ? 4 : 5; };
    for (const s of SITES) for (const d of [17.4, -10.5]) for (const u of s.n > 1 ? [-13.5, -6, 2.4, 13] : [-5.6, 5.2]) { const [x, z] = at(s, u + R.range(-0.8, 0.8), d + R.range(-0.4, 0.4)); put(x, z, 4.4, 0.6, R.int(4)); } // ряды вдоль домов
    const [most, any] = MAP.grove(put, R); for (let i = 0; i < Math.max(5200, most * 9) && out.length < most; i++) { const [x, z] = any(); put(x, z, 5.2, 1.1, kind(), R() < 0.3); }
    return out;
  }

  /** Кусты под окнами и вдоль дорожек. */
  bushes(R) {
    const tips = Array.from({ length: 46 }, () => { const a = R() * 6.28, r = Math.sqrt(R()) * 0.62; return new THREE.Vector3(Math.cos(a) * r, 0.25 + R() * 0.85 * (1 - r * 0.5), Math.sin(a) * r); }), g = this.crownGeo(tips, 77, 46, 0.7), P = [];
    for (const s of SITES) for (const d of [1, -1]) for (let u = -s.n * 7.75; u < s.n * 8; u += R.range(1, 2.6)) { if (d > 0 && doors(s).some((q) => Math.abs(u - q) < 1.9)) continue; const [x, z] = at(s, u, d * R.range(8.1, 9.1)); P.push([x, z]); }
    for (let i = 0; i < 3000 * ROOMY && P.length < 620 * ROOMY; i++) { const x = R.range(7 - HX, HX - 7), z = R.range(15 - HZ, HZ - 15); if (free(x, z, 0.8) && this.surface(x, z)[1] < 60) P.push([x, z]); }
    const D = this.leafMat.userData.depth, q = this.bush = new Herd(this.scene, P.length, [{ to: 30, parts: [[g, this.leafMat, D]] }, { to: 85, parts: [[this.crownGeo(tips, 78, 14, 0.7, 1.8), this.leafMat, D]], cast: false }], { r: 1, extra: 'aBare' }), m = new THREE.Matrix4(), v = new THREE.Vector3();
    P.forEach(([x, z], i) => { const k = R.range(0.7, 1.25); q.set(i, m.makeRotationY(R() * 6.28).scale(v.set(k * R.range(0.9, 1.3), k, k)).setPosition(x, 0, z)); }); this.bushAt = P; this.bushM = q.array.slice();
  }

  /** Ель: ярусы опущенных лап. */
  firGeo(step = 0.42) {
    const R = makeRng(31), tips = [], P = [], N = [], U = [], C = [], K = [], I = []; void tips;
    for (let y = 0.9; y < 9.3; y += step) { const L0 = (9.6 - y) * 0.27 + 0.16, n = Math.max(4, Math.round((5 + L0 * 2.2) * (step > 1 ? 0.7 : 1))), off = R() * 6; for (let i = 0; i < n; i++) {
      const a = off + (i / n) * 6.283 + R.range(-0.2, 0.2), l = L0 * R.range(0.8, 1.15), c = Math.cos(a), s = Math.sin(a), w = l * (step > 1 ? 0.85 : 0.52), d = l * R.range(0.28, 0.45), b = P.length / 3, k = R.range(0.75, 1.1), q = R();
      for (const [u, v] of [[0, -1], [1, -1], [1, 1], [0, 1]]) { P.push(c * l * u - s * w * v, y - d * u + (v ? -0.10 * l : 0), s * l * u + c * w * v); N.push(c * 0.5, 0.85, s * 0.5); U.push(0.5 + 0.5 * v, u); C.push(k, k, k); K.push(0, y, 0, q); } I.push(b, b + 1, b + 2, b, b + 2, b + 3); } }
    const g = new THREE.BufferGeometry(); for (const [a, b, z] of [['position', P, 3], ['normal', N, 3], ['uv', U, 2], ['color', C, 3], ['aCard', K, 4]]) g.setAttribute(a, new THREE.Float32BufferAttribute(b, z)); g.setIndex(I); return g;
  }

  /** Картинка ветки: fir — еловая лапа, иначе по сезону листва, голые прутья или прутья в инее. */
  sprig(fir, season) {
    this.sprigs ??= {}; const key = fir ? 'fir' : season; if (this.sprigs[key]) return this.sprigs[key];
    const cv = document.createElement('canvas'); cv.width = cv.height = 256; const g = cv.getContext('2d'), R = makeRng(12); g.lineCap = 'round';
    const line = (c, w, ...p) => { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.moveTo(p[0], p[1]); g.quadraticCurveTo(p[2], p[3], p[4], p[5]); g.stroke(); };
    if (fir) { // v=0 у ствола, v=1 на конце; у карточки верх картинки — конец ветки
      for (let i = 0; i < 26; i++) { const y = 250 - i * 9.4, w = 118 * Math.sin(Math.min(1, (i + 3) / 12) * 1.57) * (1 - i / 30), c = 46 + R() * 30; for (const s of [-1, 1]) { line(`rgb(${c * 0.55},${c},${c * 0.62})`, 9, 128, y, 128 + s * w * 0.5, y - 12, 128 + s * w, y + 4 + R() * 16); for (let n = 0; n < 9; n++) { const t = (n + R()) / 9, k = 40 + R() * 46; line(`rgb(${k * 0.5},${k},${k * 0.6})`, 3, 128 + s * w * t, y - 8 * t, 128 + s * w * t, y, 128 + s * w * t + R.range(-5, 8) * s, y + R.range(8, 18)); } } } line('#4a3626', 5, 128, 256, 128, 120, 128, 8);
    } else if (season === 1) for (let i = 0; i < 120; i++) {
      const a = R() * 6.28, r = 112 * Math.sqrt(R()) * (0.75 + 0.25 * Math.sin(a * 3)), x = 128 + Math.cos(a) * r, y = 128 + Math.sin(a) * r, s = R.range(8, 15), k = R.range(0.5, 1); g.save(); g.translate(x, y); g.rotate(R() * 6.28); g.scale(s, s);
      const q = g.createLinearGradient(-0.6, 0, 0.6, 0); q.addColorStop(0, `rgb(${62 * k},${108 * k},${32 * k})`); q.addColorStop(0.5, `rgb(${100 * k},${146 * k},${52 * k})`); q.addColorStop(1, `rgb(${74 * k},${122 * k},${38 * k})`); g.fillStyle = q; g.beginPath(); g.moveTo(0, -1); g.bezierCurveTo(0.75, -0.45, 0.62, 0.5, 0, 1); g.bezierCurveTo(-0.62, 0.5, -0.75, -0.45, 0, -1); g.fill(); g.restore();
    } else {
      const twig = (x, y, a, l, w) => { const nx = x + Math.cos(a) * l, ny = y + Math.sin(a) * l, k = season === 2 ? 168 + R() * 50 : 52 + R() * 26; line(season === 2 ? `rgb(${k * 0.96},${k * 0.99},${k * 1.05})` : `rgb(${k},${k * 0.84},${k * 0.7})`, w, x, y, (x + nx) / 2 + R.range(-5, 5), (y + ny) / 2 + R.range(-5, 5), nx, ny); if (l > 15) for (let n = 0; n < 2 + R.int(2); n++) twig(x + (nx - x) * R.range(0.35, 1), y + (ny - y) * R.range(0.35, 1), a + R.range(-0.8, 0.8), l * R.range(0.5, 0.75), Math.max(2.1, w * 0.7)); };
      for (let i = 0; i < (season ? 5 : 3); i++) twig(128 + R.range(-20, 20), 250, -1.57 + R.range(-0.6, 0.6), R.range(66, 104), season ? 4.5 : 3.6);
      if (!season) for (let i = 0; i < 62; i++) { const k = R.range(0.72, 1.08), c = [[206, 156, 44], [188, 122, 34], [220, 182, 66], [150, 140, 52], [172, 88, 30]][R.int(5)]; g.fillStyle = `rgb(${c.map((v) => v * k)})`; const a = R() * 6.28, r = 108 * Math.sqrt(R()); g.beginPath(); g.ellipse(128 + Math.cos(a) * r, 122 + Math.sin(a) * r, R.range(5, 8), R.range(8, 12), R() * 3, 0, 7); g.fill(); }
    }
    const d = g.getImageData(0, 0, 256, 256), p = d.data, base = fir ? [26, 44, 28] : season === 1 ? [70, 112, 38] : season ? [176, 182, 192] : [150, 106, 42]; for (let i = 0; i < p.length; i += 4) if (p[i + 3] < 8) { p[i] = base[0]; p[i + 1] = base[1]; p[i + 2] = base[2]; } g.putImageData(d, 0, 0); // без тёмной каймы вокруг листьев
    const t = this.sprigs[key] = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
  }

  /** Листва — ветки-карточки с вырезанными листьями. */
  foliage(fir) {
    const map = this.sprig(fir, MOOD.season);
    const hook = (sh) => {
      sh.uniforms.uT = this.time; sh.uniforms.uWave = WAVE; sh.uniforms.uSnow = SNOW; sh.uniforms.uGreen = GREEN;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\nattribute float aBare; attribute vec4 aCard; varying float vSn; uniform float uT; ${GUST}`).replace('#include <begin_vertex>', '#include <begin_vertex>\nvSn=aCard.w;').replace('#include <project_vertex>', LIE).replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
        { vec3 ip=instanceMatrix[3].xyz; float h=position.y, b=h*h*.0016; vec2 g=gust(ip.xz)*b*1.7+vec2(sin(uT*1.1+ip.x),cos(uT*.9+ip.z))*b*.12+vec2(sin(uT*2.3+aCard.w*40.),cos(uT*1.9+aCard.w*60.))*.035;
          vec3 gx=vec3(g.x,-.35*length(g),g.y); transformed.x+=dot(gx,instanceMatrix[0].xyz)/max(.01,length(instanceMatrix[0].xyz)); transformed.z+=dot(gx,instanceMatrix[2].xyz)/max(.01,length(instanceMatrix[2].xyz)); transformed.y+=gx.y;
          if (aCard.w<aBare) transformed=aCard.xyz; }
        #endif`);
    };
    const m = new THREE.MeshStandardMaterial({ map, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.75, vertexColors: true, envMapIntensity: 1.1 }), depth = new THREE.MeshDepthMaterial({ map, alphaTest: 0.42, side: THREE.DoubleSide }); m.onBeforeCompile = hook; depth.onBeforeCompile = hook;
    const was = m.onBeforeCompile; m.onBeforeCompile = (sh) => { was(sh); sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vSn; uniform float uSnow, uGreen;').replace('#include <color_fragment>', `#include <color_fragment>${fir ? '\ndiffuseColor.rgb=mix(diffuseColor.rgb,vec3(.80,.84,.90),uSnow*step(.35,vSn)*smoothstep(.30,.62,fract(sin(dot(floor(vMapUv*34.),vec2(12.9,78.2)))*43758.5)*.5+vSn*.5));' : ''}`).replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal=normalize(vNormal);').replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directDiffuse+=diffuseColor.rgb*vec3(.55,.62,.16)*reflectedLight.directDiffuse*1.6*uGreen;'); }; // лист просвечивает
    m.customProgramCacheKey = () => `leaf${fir ? 1 : 0}`; depth.customProgramCacheKey = () => 'leafd';
    m.userData.depth = depth; return m;
  }

  crownGeo(tips, seed, cap = 330, size = 1, fat = 1) {
    const R = makeRng(seed + 400), P = [], N = [], U = [], C = [], K = [], I = [], n = Math.min(tips.length, cap), c = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3(), o = new THREE.Vector3(0, size < 1 ? 0 : 6.2, 0);
    for (let i = 0; i < n; i++) {
      const p = tips[Math.floor((i / n) * tips.length)], s = R.range(0.34, 0.62) * size * fat, base = P.length / 3, w = R(), k = R.range(0.72, 1.1); u.set(R() - 0.5, (R() - 0.5) * 0.7, R() - 0.5).normalize(); v.set(R() - 0.5, R() - 0.5, R() - 0.5).cross(u).normalize(); c.subVectors(p, o).normalize(); c.y += 0.35; c.normalize();
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { P.push(p.x + (u.x * a + v.x * b) * s, p.y + (u.y * a + v.y * b) * s, p.z + (u.z * a + v.z * b) * s); N.push(c.x, c.y, c.z); U.push((a + 1) / 2, (b + 1) / 2); C.push(k * (0.9 + w * 0.25), k, k * 0.9); K.push(p.x, p.y, p.z, w); }
      I.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    const g = new THREE.BufferGeometry(); for (const [a, b, z] of [['position', P, 3], ['normal', N, 3], ['uv', U, 2], ['color', C, 3], ['aCard', K, 4]]) g.setAttribute(a, new THREE.Float32BufferAttribute(b, z)); g.setIndex(I); return g;
  }

  /** Сменить сезон и время суток: листва, трава, даль, осадки. */
  setMood(fall) {
    for (const m of [this.leafMat, this.leafMat.userData.depth]) m.map = this.sprig(0, MOOD.season); this.band.material.map = this.bandTex(MOOD.season); this.band.material.color.setScalar(Math.max(0.05, MOOD.light * (MOOD.time === 1 ? 0.75 : 1)));
    this.weather.set(MOOD.season, MOOD, fall); this.quarter.lines.visible = MOOD.season !== 2; if (this.grassCount !== undefined) this.setGrass(this.grassCount); this.power(); this.street.glow(MOOD.lamp);
  }
  /** Свет в квартале: k — напряжение в сети от 0 до 1. */
  power(k = this.volt ?? 1) { this.volt = k; LAMP.value = MOOD.lamp * k; this.lights.emissiveIntensity = (0.6 + 1.6 * MOOD.lamp) * k; this.quarter.light(k, MOOD.lamp); this.street.glow(MOOD.lamp * k); }

  treeGeo(seed, birch, top = 5) {
    const tips = [], R = makeRng(seed * 991), pos = [], nor = [], uv = [], col = [], idx = [], bare = [], mid = [];
    const up = new THREE.Vector3(0, 1, 0), d = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    const tube = (p0, p1, r0, r1, sides, lvl, v0) => {
      d.subVectors(p1, p0).normalize(); a.crossVectors(d, Math.abs(d.y) > 0.9 ? c.set(1, 0, 0) : up).normalize(); b.crossVectors(d, a);
      const base = pos.length / 3, L0 = p0.distanceTo(p1);
      const tone = birch ? (lvl === 0 ? 0.95 : lvl === 1 ? 0.55 : 0.16) : 0.50 + R() * 0.14;
      for (let e = 0; e < 2; e++) for (let i = 0; i <= sides; i++) {
        const t = (i / sides) * Math.PI * 2, cs = Math.cos(t), sn = Math.sin(t), r = e ? r1 : r0, q = e ? p1 : p0;
        const nx = a.x * cs + b.x * sn, ny = a.y * cs + b.y * sn, nz = a.z * cs + b.z * sn;
        pos.push(q.x + nx * r, q.y + ny * r, q.z + nz * r); nor.push(nx, ny, nz);
        uv.push(i / sides, v0 + (e * L0) / 2.2); col.push(tone, tone * (birch ? 0.97 : 0.86), tone * (birch ? 0.93 : 0.74));
      }
      for (let i = 0; i < sides; i++) { const s = base + i, t = s + sides + 1; idx.push(s, t, s + 1, s + 1, t, t + 1); if (lvl < 2 && (lvl < 1 || i % 2 === 0 || sides < 5)) bare.push(s, t, s + 1, s + 1, t, t + 1); if (lvl < 3) mid.push(s, t, s + 1, s + 1, t, t + 1); }
    };
    const leaf = (p) => {
      const s = R.range(0.016, 0.032), n = new THREE.Vector3(R() - 0.5, R() - 0.2, R() - 0.5).normalize(), base = pos.length / 3;
      a.crossVectors(n, up).normalize().multiplyScalar(s); b.crossVectors(n, a).normalize().multiplyScalar(s * 1.4);
      const k = R(), cr = lerp(0.55, 0.85, k), cg = lerp(0.30, 0.55, k);
      for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { pos.push(p.x + a.x * i + b.x * j, p.y + a.y * i + b.y * j, p.z + a.z * i + b.z * j); nor.push(n.x, n.y, n.z); uv.push(0.02, 0.02); col.push(cr, cg, 0.10); }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    };
    const grow = (p, dir, len, r, lvl) => {
      const seg = lvl === 0 ? 7 : lvl === 1 ? 4 : 3, q = p.clone(), v = dir.clone(), max = top;
      for (let i = 0; i < seg; i++) {
        const n = q.clone().addScaledVector(v, len / seg), r1 = r * (1 - (lvl === 0 ? 0.11 : 0.24));
        tube(q, n, r, r1, top < 4 ? [6, 4, 3][lvl] : lvl === 0 ? 9 : lvl === 1 ? 6 : lvl === 2 ? 4 : 3, lvl, i * 0.4);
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
        if (lvl >= 2 && (i || lvl > 2) || top < 4 && lvl === 1 && i > 1) tips.push(n.clone());
        if (lvl >= 3 && R() < (birch ? 0.35 : 0.12)) leaf(n);
        q.copy(n); r = r1;
        v.x += (R() - 0.5) * (lvl ? 0.35 : 0.1); v.z += (R() - 0.5) * (lvl ? 0.35 : 0.1); v.y += lvl && !birch ? 0.08 : lvl > 2 ? -0.12 : 0; v.normalize();
      }
    };
    grow(new THREE.Vector3(0, -0.1, 0), new THREE.Vector3(0.03, 1, 0.02).normalize(), birch ? 11 : 9.5, birch ? 0.15 : 0.19, 0);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.userData.bare = new THREE.Uint32BufferAttribute(bare, 1); g.userData.mid = new THREE.Uint32BufferAttribute(mid, 1); for (let i = tips.length - 1; i > 0; i--) { const j = R.int(i + 1);[tips[i], tips[j]] = [tips[j], tips[i]]; } g.userData.tips = tips;
    return g;
  }

  setGrass(count) {
    this.lawnMap(); const H = this.mirror.hide;
    if (this.grassMesh) { H.splice(H.indexOf(this.grassMesh), 1); this.scene.remove(this.grassMesh); this.grassMesh.geometry.dispose(); this.grassMesh.material.dispose(); this.grassMesh.dispose(); this.grassMesh = null; }
    this.grassCount = count; if (!count) return; const sea = MOOD.season; if (sea === 2) count = Math.round(count * 0.4);
    const blades = [], R = makeRng(41), tall = [1, 1.55, 0.85][sea];
    for (let i = 0; i < 9; i++) {
      const h = R.range(0.05, 0.19) * tall, w = sea === 1 ? 0.0085 : 0.0055, a = R() * 6.28, lx = (R() - 0.5) * 0.12, lz = (R() - 0.5) * 0.12, ox = (R() - 0.5) * 0.14, oz = (R() - 0.5) * 0.14, cx = Math.cos(a) * w, cz = Math.sin(a) * w;
      blades.push(ox - cx, 0, oz - cz, ox + cx, 0, oz + cz, ox + lx, h, oz + lz);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(blades, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(blades.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uT = this.time; sh.uniforms.uWave = WAVE; sh.uniforms.uDusty = DUSTY; sh.uniforms.uLawn = this.lawn; sh.uniforms.uSplat = { value: this.splatTex }; sh.uniforms.uCut = { value: this.cutTex };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\nuniform float uT; uniform vec2 uLawn; uniform sampler2D uSplat; uniform highp sampler2D uCut; varying float vH; ${GUST}`).replace('#include <project_vertex>', '#include <project_vertex>\nif (gone > .5) gl_Position=vec4(0.,0.,-2.,1.);')
        .replace('#include <begin_vertex>', `#include <begin_vertex>\n vH=position.y/.2; vec3 ip=instanceMatrix[3].xyz; vec2 hop=floor((uLawn-ip.xz)/${LAWN}.+.5)*${LAWN}.; ip.xz+=hop; vec3 on=textureLod(uSplat,ip.xz/${SPAN}.+.5,0.).rgb; float edge=length(ip.xz-uLawn)/${LAWN / 2}.; float gone=step(.24,on.r)+step(.24,on.g)+step(.36,on.b)+step(1.,edge)+step(instanceMatrix[1].y,0.); transformed*=1.-smoothstep(.72,1.,edge); transformed.xz+=vec2(dot(hop,instanceMatrix[0].xz)/max(1e-4,dot(instanceMatrix[0].xz,instanceMatrix[0].xz)),dot(hop,instanceMatrix[2].xz)/max(1e-4,dot(instanceMatrix[2].xz,instanceMatrix[2].xz))); transformed.x+=sin(uT*1.9+ip.x*.6+ip.z*.4)*.035*vH; transformed.z+=cos(uT*1.5+ip.z*.7)*.025*vH; vec2 gw=gust(ip.xz); gw*=vH*.06/(1.+length(gw)*.35); vec3 gx=vec3(gw.x,0.,gw.y); transformed.x+=dot(gx,instanceMatrix[0].xyz); transformed.z+=dot(gx,instanceMatrix[2].xyz); transformed.y*=1.-min(.75,length(gw)*5.); { ivec2 cu=ivec2(floor((ip.xz-vec2(${Terrain.AREA[0]}.,${Terrain.AREA[1]}.))/${CUT})); ivec2 cs=textureSize(uCut,0); if(cu.x>=0&&cu.y>=0&&cu.x<cs.x*4&&cu.y<cs.y){ float cv=floor(texelFetch(uCut,ivec2(cu.x>>2,cu.y),0)[cu.x&3]*255.+.5); if(cv>254.) gone=1.; else if(cv>0.) transformed.y+=((cv-1.)/253.*6.-4.5)/max(.1,instanceMatrix[1].y); } }`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vH; uniform float uDusty;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb=mix(diffuseColor.rgb*mix(.35,1.15,vH),vec3(.26,.24,.20)*mix(.5,1.1,vH),uDusty*.7);');
    };
    const im = new THREE.InstancedMesh(g, mat, count), m = new THREE.Matrix4(), c = new THREE.Color(), s = new THREE.Vector3(); this.lawn ??= { value: new THREE.Vector2() };
    let n = 0;
    for (; n < count;) { // коврик повторяется по всему городу: шейдер подставляет ближайший к игроку повтор
      const x = R() * LAWN, z = R() * LAWN;
      const k = R.range(0.7, 1.5);
      im.setMatrixAt(n, m.makeRotationY(R() * 6.28).scale(s.set(k, k * R.range(0.7, 1.2), k)).setPosition(x, 0, z));
      const q = R(); if (sea === 1) { if (R() < 0.02) c.setRGB(0.95, 0.68, 0.02); else c.setRGB(lerp(0.05, 0.17, q), lerp(0.16, 0.34, q), lerp(0.015, 0.06, q)); } else if (sea === 2) c.setRGB(lerp(0.30, 0.55, q), lerp(0.27, 0.48, q), lerp(0.17, 0.36, q)); else c.setRGB(lerp(0.13, 0.36, q), lerp(0.15, 0.30, q), lerp(0.05, 0.12, q)); im.setColorAt(n, c);
      n++;
    }
    im.count = n; im.receiveShadow = true;
    im.frustumCulled = false;
    this.scene.add(im); this.grassMesh = im; H.push(im);
  }

  inHouse(x, z) { return solid(x, z); }

  /** Раз в кадр до отрисовки: трава и пачки предметов следуют за камерой. */
  follow(cam, half) { this.lawn?.value.set(cam.matrixWorld.elements[12], cam.matrixWorld.elements[14]); return Herd.update(cam, half); }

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
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), [wall, wall, top, top, wall, wall], HORIZON.length), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    this.lights = wall; const list = HORIZON;
    list.forEach(([x, z, len, h, a], i) => im.setMatrixAt(i, m.compose(new THREE.Vector3(x, h / 2, z), q.setFromEuler(e.set(0, a, 0)), new THREE.Vector3(len, h, 12))));
    im.frustumCulled = false; if (list.length) this.scene.add(im);
    function std2(c) { return new THREE.MeshStandardMaterial({ color: c, roughness: 0.95 }); }
    const band = this.band = new THREE.Mesh(new THREE.CylinderGeometry(MAP.band, MAP.band, 17 * TALL, 64, 1, true), new THREE.MeshBasicMaterial({ transparent: true, side: THREE.BackSide, depthWrite: false }));
    band.position.y = 7.6 * TALL; band.renderOrder = -1; this.scene.add(band); band.material.map = this.bandTex(0);
  }

  /** Полоса деревьев у горизонта. */
  bandTex(season) {
    this.bands ??= []; if (this.bands[season]) return this.bands[season]; const R = makeRng(season + 60);
    const tc = document.createElement('canvas'); tc.width = 1024; tc.height = 128;
    const h = tc.getContext('2d');
    for (let i = 0; i < 900; i++) { const x = R() * 1024, hh = R.range(30, 110); h.strokeStyle = `rgba(${64 + R.int(26)},${58 + R.int(22)},${48 + R.int(18)},${0.25 + R() * 0.5})`; h.lineWidth = R.range(0.6, 2); h.beginPath(); h.moveTo(x, 128); h.quadraticCurveTo(x + R.range(-8, 8), 128 - hh * 0.6, x + R.range(-16, 16), 128 - hh); h.stroke(); }
    if (season === 1) for (let i = 0; i < 520; i++) { const x = R() * 1024, y = R.range(20, 110), r = R.range(8, 26), k = R.range(0.6, 1); h.fillStyle = `rgba(${96 * k},${124 * k},${72 * k},.8)`; h.beginPath(); h.ellipse(x, y + 18, r, r * 0.8, 0, 0, 7); h.fill(); }
    if (season === 2) for (let i = 0; i < 700; i++) { const x = R() * 1024; h.strokeStyle = `rgba(206,214,224,${0.2 + R() * 0.4})`; h.lineWidth = R.range(0.6, 1.8); h.beginPath(); h.moveTo(x, 128); h.lineTo(x + R.range(-12, 12), R.range(25, 90)); h.stroke(); }
    const bt = this.bands[season] = new THREE.CanvasTexture(tc); bt.colorSpace = THREE.SRGBColorSpace; bt.wrapS = THREE.RepeatWrapping; bt.repeat.x = Math.round((13 * MAP.band) / 290 / TALL); return bt;
  }

  height(x, z) { return this.land.height(x, z); }

  /** Вырыть воронку. Под домами земля не проваливается: там фундамент. */
  crater(x, z, r, depth = 0.5) { if (this.inHouse(x, z)) return false; this.land.dig(x, z, r, depth); this.mow(x, z, r); this.quarter.rip(x, z, r); return true; }
  /** Вмятина от обломка. На асфальте мельче, чем на газоне. */
  dent(x, z, J) {
    if (this.inHouse(x, z)) return; const [a, c] = this.surface(x, z), k = clamp(Math.sqrt(J / 90000), 0, 1.2) * (a > 90 || c > 90 ? 0.45 : 1); if (k < 0.16) return;
    const r = 0.45 + 0.6 * k; this.land.dent(x, z, r, 0.05 + 0.24 * k); this.mow(x, z, r * 0.6);
  }
  /** Карта покоса: четыре клетки в точке, в каждой 0 — не тронуто, 255 — срезано, между ними — новая высота земли. */
  lawnMap() {
    if (this.cutTex) return; const [, , w, h] = Terrain.AREA, W = Math.ceil(w / CUT / 4), H = Math.ceil(h / CUT); this.cuts = new Uint8Array(W * 4 * H);
    const t = this.cutTex = new THREE.DataTexture(this.cuts, W, H); t.onUpdate = () => { t.sent = true; }; t.needsUpdate = true;
  }
  /** Траву в яме срезает, вокруг — садит на новую высоту. Место запоминается в карте, поэтому трава не вернётся со сменой погоды. */
  mow(x, z, r) {
    if (!this.cutTex) return; const [X, Z] = Terrain.AREA, T = this.cutTex, { width: w, height: H } = T.image, W = w * 4, R2 = r * 2.1, A = this.cuts, c = (v, o) => Math.floor((v - o) / CUT); this.mown = true;
    for (let j = Math.max(0, c(z - R2, Z)); j <= Math.min(H - 1, c(z + R2, Z)); j++) {
      let a = W, b = -1; for (let i = Math.max(0, c(x - R2, X)); i <= Math.min(W - 1, c(x + R2, X)); i++) {
        const px = X + (i + 0.5) * CUT, pz = Z + (j + 0.5) * CUT, d = Math.hypot(px - x, pz - z), o = j * W + i; if (d > R2 || A[o] === 255) continue;
        const y = this.land.height(px, pz), v = d < r * 1.3 || Math.abs(y) > 0.3 ? 255 : Math.abs(y) < 0.015 && !A[o] ? 0 : Math.round(((y - 0.01 + 4.5) / 6) * 253) + 1; if (v !== A[o]) { A[o] = v; if (i < a) a = i; if (i > b) b = i; }
      }
      if (b >= a) { if (T.sent) { a &= ~3; T.addUpdateRange(j * W + a, (b | 3) + 1 - a); } T.needsUpdate = true; }
    }
  }

  /** Ударная волна по двору. k — масштаб боеприпаса. */
  blast(p, k, skip) {
    const when = (t, run) => (t < 0.01 ? run() : this.surf.push({ t, run })); p = { x: p.x, y: p.y, z: p.z };
    this.cars.blast(p, k, skip, when); this.street.blast(p, k, when); gust(p, k > 2 ? Math.min(8, 1.7 * k) : 1.3 * k); this.birds.scare(p, 30 + 40 * k);
    const r = 5 + 6 * k; for (const o of this.street.items) { // листья сдувает
      if (o.kind !== 'tree' || o.state) continue; const d = Math.hypot(o.x - p.x, o.z - p.z); if (d > r) continue;
      when(surge(d) + 0.05, () => { if (o.state) return; const A = o.herd.extra, was = A[o.i], now = Math.min(1, was + clamp(1.25 - d / r, 0.15, 1)); if (now - was > 0.05) { A[o.i] = now; o.herd.touch(); this.onLeaves?.(o, p, Math.round((now - was) * 70)); } });
    }
  }
  /** Тяжёлая бомба: в квартале моргает и гаснет свет, на всё вокруг садится пыль. */
  cut() { if (this.grid === undefined) this.grid = 0; }
  havoc(k, p) { this.cut(); this.silt = Math.min(0.85, (this.silt || 0) + 0.34 * k); }
  /** На что-то во дворе упал обломок. */
  struck(handle, J, p) { return this.cars.struck(handle, J, p) || this.street.struck(handle, J, p); }
  reset() { this.surf.length = 0; this.silt = DUSTY.value = 0; this.grid = undefined; this.power(1); this.quarter.reset(); this.birds.reset(); for (const h of this.copses) { h.extra.fill(0); h.touch(); }
    this.land.clear(); if (this.mown) { this.mown = false; this.cuts.fill(0); this.cutTex.clearUpdateRanges(); this.cutTex.needsUpdate = true; } this.marks.fill(0); this.markDirty = true; this.cars.reset(); this.street.reset(); }
  sync() { const a = this.cars.sync(), b = this.street.sync(); return a || b; }

  update(dt) {
    for (let i = this.surf.length - 1; i >= 0; i--) { const q = this.surf[i]; if ((q.t -= dt) <= 0) { this.surf.splice(i, 1); q.run(); } } // до кого дошла волна
    this.quarter.around?.spread(dt); this.time.value += dt; this.cars.update(dt); WAVE.value.z += dt; this.birds.update(dt);
    DUSTY.value += ((this.silt || 0) - DUSTY.value) * Math.min(1, dt * 0.07);
    if (this.grid < 3) { this.grid += dt; this.power(this.grid > 1.6 ? 0 : Math.sin(this.grid * 31) + Math.sin(this.grid * 47) > 0.2 ? 1 : 0.1); }
    if (this.markDirty) { this.markDirty = false; const T = this.markTex, N = this.mN, a = this.markLo ?? 0, b = this.markHi ?? N - 1; T.clearUpdateRanges(); if (this.markLo !== undefined && a <= b) T.addUpdateRange(a * N * 2, (b - a + 1) * N * 2); T.needsUpdate = true; this.markLo = this.markHi = undefined; } // заливаем только тронутые строки
  }
}
