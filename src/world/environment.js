// Двор: земля со сплат-картой, трава, деревья, фонари, лавки, машины, дальние дома.

import * as THREE from 'three';
import { Terrain } from './terrain.js';
import { Birds } from './birds.js';
import { GUST, WAVE, DUSTY, gust } from '../render/gust.js';
import { MOOD, SNOW, GREEN, LAMP, SHARE, LIGHTS } from '../render/mood.js';
import { MAP, SPAWN, solid, free, HORIZON, ROADS, PATHS, TRAILS, PAVED, TILED, PLAYS, BEDS, SITES, SOLIDS, at, doors } from './plan.js';
import { Herd } from '../render/herd.js';
import { Quarter } from './quarter.js';
import { Weather } from './weather.js';
import { makeRng, lerp, hash, clamp } from '../core/math.js';
import { DEEP, LAYERS, L } from './layers.js';
import { DELVE, RELIEF } from '../render/relief.js';
import { BURNS, SEARED } from '../render/pocks.js';
import { Street } from './street.js';
import { Copse } from './copse.js';
import { KINDS, bush, makeMaterials } from './trees.js';
import { surge } from '../blast.js';
import { Vehicles } from './vehicles.js';

const TALL = Math.sqrt(MAP.band / 290); // полоса леса на горизонте тем выше, чем она дальше
const SPAN = MAP.span, [HX, HZ] = MAP.half, ROOMY = (HX * HZ) / 21500, LAWN = 76, CUT = 0.5; // размер карты города и сторона коврика травы вокруг игрока, м

export class Environment {
  constructor({ scene, tex, RAPIER, world, mirror }) {
    this.lit = 2; this.surf = []; // дела, которые ждут прихода взрывной волны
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
      Object.assign(sh.uniforms, { uAlbedo: { value: this.tex.albedo }, uNormal: { value: this.tex.normal }, uSplat: { value: this.splatTex }, uMarks: { value: this.markTex }, uT: this.time, uDug: { value: this.dug }, uDusty: DUSTY, uSnow: SNOW, uGreen: GREEN, uRelief: RELIEF, uBurns: BURNS.at, uBurnN: BURNS.n, ...this.mirror.uniforms });
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aDirt; attribute vec3 aHeap; varying vec3 vH; varying vec2 vW; varying vec4 vG; varying float vY;').replace('#include <project_vertex>', '#include <project_vertex>\nvW=position.xz; vY=position.y; vG=vec4(normal,aDirt); vH=aHeap;');
      const sc = (n) => `${(1 / LAYERS[L[n]][1]).toFixed(4)}, ${L[n]}.`, deep = (n) => `gK=${(1 / LAYERS[L[n]][1]).toFixed(4)}; gId=${L[n]}.; D=${DEEP[n][0].toFixed(4)}`;
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec2 vW; varying vec3 vH; varying vec4 vG; varying float vY; uniform sampler2D uDug; uniform float uDusty, uSnow, uGreen; uniform highp sampler2DArray uAlbedo; uniform highp sampler2DArray uNormal; uniform sampler2D uSplat; uniform sampler2D uMarks; uniform sampler2D uMirror; uniform mat4 uMirrorM; uniform float uMirrorOn, uMirrorLod, uT;
          ${DELVE}${SEARED}
          vec4 gA, gN; float gWet; vec2 gP, gDx, gDy; bool gNear = false; int gSide = 0; const vec2 wetT = vec2(.475,.445);
          vec3 even(vec3 c, vec3 p, float k){ float l=log2(float(textureSize(uAlbedo,0).x)); vec3 m=textureLod(uAlbedo,p,l-3.).rgb, g=textureLod(uAlbedo,vec3(.5,.5,p.z),l).rgb; return c*mix(vec3(1.), clamp(g*g/max(m*m,vec3(.004)),.45,2.2), k); } // снять пятна, по которым виден повтор плитки
          void pick(out vec4 a, out vec4 n, float k, float id, float e){ vec3 p=vec3(gP*k,id); if (gNear) { a=textureGrad(uAlbedo,p,gDx*k,gDy*k); n=textureGrad(uNormal,p,gDx*k,gDy*k); } else { a=texture(uAlbedo,p); n=texture(uNormal,p); } a.rgb=even(a.rgb*a.rgb,p,e); }
          // камни: xy — наклон грани, z — номер, w — расстояние до щели
          vec3 hs(vec2 p){ vec3 q = fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q += dot(q,q.yxz+33.33); return fract((q.xxy+q.yzz)*q.zyx); }
          vec4 stones(vec2 p, float px){ if (px > 1.6) return vec4(.5,.5,.5,1.); vec2 i = floor(p), f = p-i; float a = 9., b = 9.; vec3 w = vec3(.5); for (int y=-1;y<=1;y++) for (int x=-1;x<=1;x++) { vec2 g = vec2(x,y); vec3 h = hs(i+g); vec2 d = g+.12+h.xy*.76-f; float ang = h.z*6.283, c = cos(ang), s = sin(ang); d = vec2(d.x*c-d.y*s, (d.x*s+d.y*c)*1.35); float l = max(abs(d.x)+abs(d.y)*.45, abs(d.y)+abs(d.x)*.35); if (l<a) { b = a; a = l; w = h; } else if (l<b) b = l; } return vec4(w, b-a); }
          // стык двух покрытий идёт по рельефу: что выше, то и видно
          void lay(inout vec4 a, inout vec4 n, float k, float id, float w){ if (w<.003) return; vec4 q, m; pick(q,m,k,id,.8); w=clamp(w+(m.a-n.a)*2.4*w*(1.-w),0.,1.); a=mix(a,q,w); n=mix(n,m,w); }`)
        .replace('#include <map_fragment>', `
          if (vG.w < .0005) { vec2 du=(vW-vec2(${Terrain.AREA[0]}.,${Terrain.AREA[1]}.))/vec2(${Terrain.AREA[2]}.,${Terrain.AREA[3]}.); if (all(greaterThan(du,vec2(0.)))&&all(lessThan(du,vec2(1.)))&&texelFetch(uDug,ivec2(du*vec2(${Terrain.AREA[4]}.,${Terrain.AREA[5]}.)),0).r>.5) discard; } // этот квадрат перерыт, у него своя сетка
          vec2 su = vW/${SPAN}.+.5; float nz = texture(uAlbedo, vec3(vW*.31,1.)).g, mz = texture(uAlbedo, vec3(vW*.021,0.)).g, m2 = texture(uAlbedo, vec3(vW*.11+.3,0.)).g;
          vec3 sp = texture(uSplat, su + (vec2(nz, texture(uAlbedo, vec3(vW.yx*.31,1.)).g)-.6)*.006).rgb;
          if (abs(su.x-.5)>.497 || abs(su.y-.5)>.497) sp = vec3(0.);
          float leaf = smoothstep(.34,.50,m2 + (nz-.6)*.5)*.96*(1.-uGreen)*(1.-uSnow), eject = smoothstep(.30,.62,vG.w + (nz-.6)*.9 + (mz-.53)*.8); sp = mix(sp, vec3(0.,0.,1.), eject);
          float soil = smoothstep(.3,.7,sp.b + (nz-.55)*.9), as = smoothstep(.42,.58,sp.r + (nz-.6)*.25), pv = smoothstep(.42,.58,sp.g + (nz-.6)*.2);
          // рельеф под ногами: зерно асфальта, комья земли, трава и листва
          gP = vW; gDx = dFdx(vW); gDy = dFdy(vW); float yx = dFdx(vY), yy = dFdy(vY), away = length(vViewPosition); vec3 Nw = normalize(vG.xyz);
          float hp = smoothstep(.22,.62, vH.x + (nz-.6)*.9 + (m2-.54)*.8)*step(.004,vH.x), home = smoothstep(.5,.75,vH.z);
          if (home > .5 && vH.x > .004) { hp = 1.; if (vH.x < .16 + (nz-.6)*1.3 + (m2-.54)*.5) discard; } // в комнате из-под боя виден пол, а не трава с асфальтом: край рваный, как у рассыпанного мусора
          // завал: битый бетон и кирпич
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
          if (hp > .003) { vec4 q, m; pick(q,m,${sc('RUBBLE')}*1.6,.6); // завал: камни двух размеров, у каждого свой цвет и свой наклон, между ними тёмные щели
            float br = clamp(vH.y*1.25-.1+(mz-.53),0.,1.), px = length(gNear ? gDx : dFdx(vW)) + length(gNear ? gDy : dFdy(vW)), tone = mix(.62,1.25,clamp(dot(q.rgb,vec3(.3,.6,.1))*1.7,0.,1.)); vec2 gw = gP+(q.rg-.3)*.05; vec4 S = stones(gw*7.4, px*7.4), s2 = stones(gw*23.+7.3, px*23.); float big = step(.58, S.z);
            vec4 T = mix(s2, S, big); float lid = T.z, kind = fract(lid*7.31+T.x*3.7), v = fract(lid*13.7+T.y*5.1); vec3 st = kind < br*.62 ? mix(vec3(.17,.068,.045), vec3(.30,.13,.085), v) : kind > .9 ? vec3(.44,.42,.38)*mix(.8,1.,v) : mix(vec3(.115,.108,.098), vec3(.30,.285,.255), v);
            float gap = smoothstep(.0,.22,T.w), far = smoothstep(.02,.09,px), grit = clamp(smoothstep(.50,.66,texture(uAlbedo,vec3(gP.yx*.83+.4,${L.RUBBLE}.),2.).g+(nz-.6)*.5)+.25,0.,1.)*(big>.5 ? .55 : .9); st = mix(st, mix(vec3(.25,.235,.21),vec3(.24,.16,.125),br*.55)*mix(.7,1.2,nz), grit); gap = mix(gap, 1., grit*.6); // мелочь и пыль засыпали половину камней
            q.rgb = mix(st*mix(.26,1.,gap), mix(vec3(.19,.178,.16),vec3(.21,.11,.078),br*.6), far)*tone*mix(.8,1.06,smoothstep(.4,.66,m2)); m.xy = mix(m.xy, .5+(T.xy-.5)*.62, .62*(1.-far)*gap*(1.-grit*.5)); m.a = mix(.25,.75,gap);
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
          vec2 fb = uBurnN > 0 ? seared(vec3(vW.x, vY, vW.y), vec3(0.)) : vec2(0.); gA.rgb = mix(gA.rgb, vec3(.20,.19,.175)*mix(.5,1.2,nz), fb.y*mix(.38,.6,hp)); so = max(so, fb.x*mix(.55,.8,smoothstep(.45,.7,m2+(nz-.6)*.4)));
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
          radiance = uMirrorOn > .5 ? radiance*(1.+.9*smoothstep(.45,.9,gWet)) : min(radiance, uSkyM*1.3)*.7; // грязная плёнка на воде блестит сильнее чистой; без отражения двора лужа не должна белеть, как снег`);
    };
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1600, 1600, 1, 1).rotateX(-Math.PI / 2), mat);
    m.receiveShadow = true; this.groundMesh = m; this.mirror.hide.push(m);
    this.scene.add(m);
    this.land = new Terrain({ scene: this.scene, world: this.world, R: this.R, material: mat, mask: this.dug, solids: SOLIDS });
  }

  // ------------------------------------------------------------ деревья
  trees() {
    const R = this.rng, mats = this.treeMat = makeMaterials(this.time), spots = this.forest(R); this.copse = new Copse({ scene: this.scene, world: this.world, RAPIER: this.R, mats, height: (x, z) => this.height(x, z), far: ROOMY > 2 });
    KINDS.forEach((_, k) => this.copse.plant(k, spots.filter((s) => s[2] === k).map(([x, z, , big]) => [x, z, big]), R)); this.copse.season(MOOD.season);
    this.bushes(R); const [bx, bz] = MAP.birds || [SPAWN[0], SPAWN[2]];
    this.birds = new Birds(this.scene, spots.filter((s) => s[2] < 2 && Math.hypot(s[0] - bx, s[1] - bz) < 45)); this.mirror.hide.push(this.birds.im);
  }

  /** Где растут деревья: [x, z, порода (KINDS), во сколько раз крупнее]. Не на дорогах, не вплотную к домам и не слишком тесно. */
  forest(R) {
    const out = [], G = new Map(), Q = 8, tight = (x, z, gap) => { const i = Math.floor(x / Q), j = Math.floor(z / Q); for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) { const q = G.get(a * 4096 + b); if (q) for (const t of q) if (Math.hypot(t[0] - x, t[1] - z) < gap) return true; } return false; }, ok = (x, z, gap, m) => { if (!free(x, z, m) || tight(x, z, gap)) return false; for (const [a, b] of [[0, 0], [0.8, 0], [-0.8, 0], [0, 0.8], [0, -0.8]]) if (this.surface(x + a, z + b)[1] > 60) return false; return true; };
    const put = (x, z, gap, m, k, big = 1) => { if (!ok(x, z, gap, m)) return; const t = [x, z, k, big], c = Math.floor(x / Q) * 4096 + Math.floor(z / Q); out.push(t); G.has(c) ? G.get(c).push(t) : G.set(c, [t]); }, kind = () => { const q = R(); return q < 0.24 ? R.int(2) : q < 0.42 ? 2 : q < 0.6 ? 3 : q < 0.72 ? 7 : q < 0.82 ? 4 : q < 0.91 ? 5 : 6; };
    for (const s of SITES) for (const d of [17.4, -10.5]) for (const u of s.n > 1 ? [-13.5, -6, 2.4, 13] : [-5.6, 5.2]) { const [x, z] = at(s, u + R.range(-0.8, 0.8), d + R.range(-0.4, 0.4)); put(x, z, 4.4, 0.6, [0, 1, 2, 3, 7][R.int(5)], R.range(0.7, 0.95)); } // ряды вдоль домов
    const [most, any] = MAP.grove(put, R); for (let i = 0; i < Math.max(5200, most * 9) && out.length < most; i++) { const [x, z] = any(); put(x, z, 4.6, 1.1, kind(), R.range(0.75, 1.1)); }
    return out;
  }

  /** Кусты под окнами и вдоль дорожек. */
  bushes(R) {
    const P = [], { leaf, leafD } = this.treeMat;
    for (const s of SITES) for (const d of [1, -1]) for (let u = -s.n * 7.75; u < s.n * 8; u += R.range(1, 2.6)) { if (d > 0 && doors(s).some((q) => Math.abs(u - q) < 1.9)) continue; const [x, z] = at(s, u, d * R.range(8.1, 9.1)); P.push([x, z]); }
    for (let i = 0; i < 3000 * ROOMY && P.length < 620 * ROOMY; i++) { const x = R.range(7 - HX, HX - 7), z = R.range(15 - HZ, HZ - 15); if (free(x, z, 0.8) && this.surface(x, z)[1] < 60) P.push([x, z]); }
    const q = this.bush = new Herd(this.scene, P.length, [{ to: 26, parts: [[bush(26, 1, 1), leaf, leafD]] }, { to: 85, parts: [[bush(9, 1.5, 2), leaf, leafD]], cast: false }], { r: 1, extra: 'aCut', wide: 4 }), m = new THREE.Matrix4(), v = new THREE.Vector3(); for (let i = 0; i < P.length; i++) q.extra.set([-9, 99, 0, R.range(0, 0.35)], i * 4);
    P.forEach(([x, z], i) => { const k = R.range(0.7, 1.25); q.set(i, m.makeRotationY(R() * 6.28).scale(v.set(k * R.range(0.9, 1.3), k, k)).setPosition(x, 0, z)); }); this.bushAt = P; this.bushM = q.array.slice();
  }

  /** Сменить сезон и время суток: листва, трава, даль, осадки. */
  setMood(fall) {
    this.treeMat.season(MOOD.season); this.copse.season(MOOD.season); this.band.material.map = this.bandTex(MOOD.season); this.band.material.color.setScalar(Math.max(0.05, MOOD.light * (MOOD.time === 1 ? 0.75 : 1)));
    this.weather.set(MOOD.season, MOOD, fall); this.quarter.lines.visible = MOOD.season !== 2; if (this.grassCount !== undefined) this.setGrass(this.grassCount); this.power();
  }
  /** Свет в квартале: k — напряжение в сети от 0 до 1. */
  power(k = this.volt ?? 1) {
    const v = this.volt; this.volt = k; const [share, pole] = LIGHTS[this.lit]; SHARE.value = share; if (!share) k = 0;
    LAMP.value = MOOD.lamp * k; this.lights.emissiveIntensity = (0.6 + 1.6 * MOOD.lamp) * k * Math.min(1.6, share / 0.24); this.quarter.light(k, MOOD.lamp); this.street.every = pole; this.street.glow(MOOD.lamp * k); if (v !== this.volt) this.onPower?.();
  }

  setGrass(count) {
    this.lawnMap(); const H = this.mirror.hide;
    for (const im of this.carpets ?? []) { H.splice(H.indexOf(im), 1); this.scene.remove(im); im.geometry.dispose(); im.material.dispose(); im.dispose(); } this.carpets = []; this.grassMesh = null;
    this.grassCount = count; if (!count) return; const sea = MOOD.season; if (sea === 2) count = Math.round(count * 0.4);
    const blades = [], R = makeRng(41), tall = [1, 1.55, 0.85][sea];
    for (let i = 0; i < 9; i++) {
      const h = R.range(0.05, 0.19) * tall, w = sea === 1 ? 0.0085 : 0.0055, a = R() * 6.28, lx = (R() - 0.5) * 0.12, lz = (R() - 0.5) * 0.12, ox = (R() - 0.5) * 0.14, oz = (R() - 0.5) * 0.14, cx = Math.cos(a) * w, cz = Math.sin(a) * w;
      blades.push(ox - cx, 0, oz - cz, ox + cx, 0, oz + cz, ox + lx, h, oz + lz);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(blades, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(blades.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    this.grassMesh = this.carpet(g, count, R, sea, false); if (sea === 0) this.carpet(this.fallen(R), Math.round(count * 0.62), R, sea, true);
  }
  /** Горсть опавших листьев: каждый — загнутая по жилке пластинка со своим цветом и наклоном. */
  fallen(R) {
    const P = [], N = [], C = [], c = new THREE.Color(), HUE = [0xd9a21c, 0xc98414, 0xb85e12, 0x9c3a12, 0x7a4a1e, 0x5f4224, 0xa08a2a, 0xe0b840], v = new THREE.Vector3(), q = new THREE.Quaternion(), e = new THREE.Euler();
    for (let i = 0; i < 7; i++) {
      const s = R.range(0.032, 0.062), x = R.range(-0.17, 0.17), z = R.range(-0.17, 0.17), curl = R.range(0.15, 0.75), lobes = R() < 0.5 ? [1, 0.62, 0.95, 0.55, 0.8] : [1.25, 0.72, 0.6, 0.5, 0.4]; q.setFromEuler(e.set(R.range(-0.45, 0.45), R() * 6.28, R.range(-0.45, 0.45), 'YXZ')); c.setHex(HUE[R.int(HUE.length)]).multiplyScalar(R.range(0.55, 1.05));
      const at = (a, r) => { const w = Math.sin(a) * r; return [w * s, Math.abs(w) * curl * s, Math.cos(a) * r * s]; }, rim = [[0, lobes[0]], [0.55, lobes[1]], [1.15, lobes[2]], [1.9, lobes[3]], [3.14, lobes[4]], [-1.9, lobes[3]], [-1.15, lobes[2]], [-0.55, lobes[1]]].map(([a, r]) => at(a, r)), y = 0.006 + 0.004 * i + s * 0.35;
      for (let j = 0; j < 8; j++) for (const p of [[0, 0, 0], rim[j], rim[(j + 1) % 8]]) { v.set(...p).applyQuaternion(q); P.push(v.x + x, v.y + y, v.z + z); N.push(0, 1, 0); const k = p === rim[j] || p === rim[(j + 1) % 8] ? 0.78 : 1.12; C.push(c.r * k, c.g * k, c.b * k); }
    }
    const g = new THREE.BufferGeometry(); for (const [n, a] of [['position', P], ['normal', N], ['color', C]]) g.setAttribute(n, new THREE.Float32BufferAttribute(a, 3)); return g;
  }
  carpet(g, count, R, sea, dry) { // dry — опавшая листва: лежит и на асфальте, но редко
    const mat = new THREE.MeshStandardMaterial({ roughness: dry ? 0.72 : 0.9, side: THREE.DoubleSide, vertexColors: dry });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uT = this.time; sh.uniforms.uWave = WAVE; sh.uniforms.uDusty = DUSTY; sh.uniforms.uLawn = this.lawn; sh.uniforms.uSplat = { value: this.splatTex }; sh.uniforms.uCut = { value: this.cutTex };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\nuniform float uT; uniform vec2 uLawn; uniform sampler2D uSplat; uniform highp sampler2D uCut; varying float vH; ${GUST}`).replace('#include <project_vertex>', '#include <project_vertex>\nif (gone > .5) gl_Position=vec4(0.,0.,-2.,1.);')
        .replace('#include <begin_vertex>', `#include <begin_vertex>\n vH=position.y/.2; vec3 ip=instanceMatrix[3].xyz; vec2 hop=floor((uLawn-ip.xz)/${LAWN}.+.5)*${LAWN}.; ip.xz+=hop; vec3 on=textureLod(uSplat,ip.xz/${SPAN}.+.5,0.).rgb; float edge=length(ip.xz-uLawn)/${LAWN / 2}.; float gone=${dry ? 'step(.24,max(on.r,on.g))*step(.10,fract(instanceMatrix[3].x*7.31))' : 'step(.24,on.r)+step(.24,on.g)'}+step(.36,on.b)+step(1.,edge)+step(instanceMatrix[1].y,0.); transformed*=1.-smoothstep(.72,1.,edge); transformed.xz+=vec2(dot(hop,instanceMatrix[0].xz)/max(1e-4,dot(instanceMatrix[0].xz,instanceMatrix[0].xz)),dot(hop,instanceMatrix[2].xz)/max(1e-4,dot(instanceMatrix[2].xz,instanceMatrix[2].xz))); transformed.x+=sin(uT*1.9+ip.x*.6+ip.z*.4)*.035*vH; transformed.z+=cos(uT*1.5+ip.z*.7)*.025*vH; vec2 gw=gust(ip.xz); gw*=vH*.06/(1.+length(gw)*.35); vec3 gx=vec3(gw.x,0.,gw.y); transformed.x+=dot(gx,instanceMatrix[0].xyz); transformed.z+=dot(gx,instanceMatrix[2].xyz); transformed.y*=1.-min(.75,length(gw)*5.); { ivec2 cu=ivec2(floor((ip.xz-vec2(${Terrain.AREA[0]}.,${Terrain.AREA[1]}.))/${CUT})); ivec2 cs=textureSize(uCut,0); if(cu.x>=0&&cu.y>=0&&cu.x<cs.x*4&&cu.y<cs.y){ float cv=floor(texelFetch(uCut,ivec2(cu.x>>2,cu.y),0)[cu.x&3]*255.+.5); if(cv>254.) gone=1.; else if(cv>0.) transformed.y+=((cv-1.)/253.*6.-4.5)/max(.1,instanceMatrix[1].y); } }`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vH; uniform float uDusty;').replace('#include <color_fragment>', dry ? '#include <color_fragment>\ndiffuseColor.rgb=mix(diffuseColor.rgb,vec3(.26,.24,.20),uDusty*.5);' : '#include <color_fragment>\ndiffuseColor.rgb=mix(diffuseColor.rgb*mix(.35,1.15,vH),vec3(.26,.24,.20)*mix(.5,1.1,vH),uDusty*.7);').replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal); nonPerturbedNormal = normal;'); // травинка светлая с обеих сторон
    };
    const im = new THREE.InstancedMesh(g, mat, count), m = new THREE.Matrix4(), c = new THREE.Color(), s = new THREE.Vector3(); this.lawn ??= { value: new THREE.Vector2() };
    let n = 0;
    for (; n < count;) { // коврик повторяется по всему городу: шейдер подставляет ближайший к игроку повтор
      const x = R() * LAWN, z = R() * LAWN;
      const k = R.range(0.7, 1.5);
      im.setMatrixAt(n, m.makeRotationY(R() * 6.28).scale(s.set(k, k * R.range(0.7, 1.2), k)).setPosition(x, 0, z));
      const q = R(); if (dry) { const k = lerp(0.7, 1.15, q); c.setRGB(k, k * R.range(0.86, 1), k); } else if (sea === 1) { if (R() < 0.02) c.setRGB(0.95, 0.68, 0.02); else c.setRGB(lerp(0.05, 0.17, q), lerp(0.16, 0.34, q), lerp(0.015, 0.06, q)); } else if (sea === 2) c.setRGB(lerp(0.30, 0.55, q), lerp(0.27, 0.48, q), lerp(0.17, 0.36, q)); else c.setRGB(lerp(0.13, 0.36, q), lerp(0.15, 0.30, q), lerp(0.05, 0.12, q)); im.setColorAt(n, c);
      n++;
    }
    im.count = n; im.receiveShadow = true;
    im.frustumCulled = false;
    this.scene.add(im); this.carpets.push(im); this.mirror.hide.push(im); return im;
  }

  inHouse(x, z) { return solid(x, z); }
  /** Лежит ли здесь сухая листва: осень, газон, не выкошено и не выжжено. */
  litter(x, z) { if (MOOD.season !== 0 || solid(x, z)) return false; const [a, c, d] = this.surface(x, z); if (a > 90 || c > 90 || d > 110) return false; const [X, Z] = Terrain.AREA, i = Math.floor((x - X) / CUT), j = Math.floor((z - Z) / CUT), T = this.cutTex; return !T || i < 0 || j < 0 || i >= T.image.width * 4 || j >= T.image.height || this.cuts[j * T.image.width * 4 + i] !== 255; }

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
    this.copse.blast(p, k, when);
  }
  /** Тяжёлая бомба: в квартале моргает и гаснет свет, на всё вокруг садится пыль. */
  cut() { if (this.grid === undefined) this.grid = 0; }
  havoc(k, p) { this.cut(); this.silt = Math.min(0.85, (this.silt || 0) + 0.34 * k); }
  /** На что-то во дворе упал обломок. */
  struck(handle, J, p) { return this.cars.struck(handle, J, p) || this.street.struck(handle, J, p) || this.copse.struck(handle, J, p); }
  reset() { this.surf.length = 0; this.silt = DUSTY.value = 0; this.grid = undefined; this.power(1); this.quarter.reset(); this.birds.reset(); this.copse.reset();
    this.land.clear(); if (this.mown) { this.mown = false; this.cuts.fill(0); this.cutTex.clearUpdateRanges(); this.cutTex.needsUpdate = true; } this.marks.fill(0); this.markDirty = true; this.cars.reset(); this.street.reset(); }
  sync(dt) { const a = this.cars.sync(), b = this.street.sync(), c = this.copse.sync(dt); return a || b || c; }

  update(dt) {
    for (let i = this.surf.length - 1; i >= 0; i--) { const q = this.surf[i]; if ((q.t -= dt) <= 0) { this.surf.splice(i, 1); q.run(); } } // до кого дошла волна
    this.quarter.around?.spread(dt); this.time.value += dt; this.cars.update(dt); WAVE.value.z += dt; this.birds.update(dt);
    DUSTY.value += ((this.silt || 0) - DUSTY.value) * Math.min(1, dt * 0.07);
    if (this.grid < 3) { this.grid += dt; this.power(this.grid > 1.6 ? 0 : Math.sin(this.grid * 31) + Math.sin(this.grid * 47) > 0.2 ? 1 : 0.1); }
    if (this.markDirty) { this.markDirty = false; const T = this.markTex, N = this.mN, a = this.markLo ?? 0, b = this.markHi ?? N - 1; T.clearUpdateRanges(); if (this.markLo !== undefined && a <= b) T.addUpdateRange(a * N * 2, (b - a + 1) * N * 2); T.needsUpdate = true; this.markLo = this.markHi = undefined; } // заливаем только тронутые строки
  }
}
