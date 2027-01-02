// Мелочь: щебень, стекло, штукатурка, доски и щепа. Инстансы с баллистикой и отскоком по рейкасту.
// Полёт рисует видеочип: процессор раз в четверть секунды говорит куску, откуда, куда и как быстро он летит и когда ударится,
// а всё между этими точками считает шейдер. Поэтому тысячи крошек падают с настоящей скоростью, даже если кадр тяжёлый.
// Предметы (рамы, двери, мебель, лавки) рассыпаются на куски своих же досок и листов — shatter().

import * as THREE from 'three';
import { makeRng, clamp } from '../core/math.js';
import { L, LAYERS } from '../world/layers.js';
import { BURNS, SEARED } from './pocks.js';
import { RAG, WOOL, shade } from './rag.js';

const rgb = (hex) => [((hex >> 16) / 255) ** 2, (((hex >> 8) & 255) / 255) ** 2, ((hex & 255) / 255) ** 2];
// отбрасывает ли тень, сопротивление воздуха; flutter — порхает, grip — сколько скорости остаётся при ударе, life — сколько может лететь
const KINDS = {
  concrete: { shadow: true, drag: 0 }, brick: { shadow: true, drag: 0 }, block: { shadow: true, drag: 0 }, shard: { shadow: true, drag: 0 }, glass: { shadow: false, drag: 0.25 },
  piece: { shadow: true, drag: 0.15 }, flake: { shadow: false, drag: 0.5 }, paper: { shadow: false, drag: 2.6, flutter: 2.2, life: 26 },
  curl: { shadow: false, drag: 2.1, flutter: 1.6, grip: 0.4, life: 20 }, rod: { shadow: true, drag: 0.05 },
};
const ROCK = { concrete: [0.46, 0.445, 0.41], brick: [0.62, 0.53, 0.45] };
// Мелочь хранится страницами по 1024 куска. Страницы добавляются по мере надобности, поэтому старые кучи никуда не деваются,
// а улёгшиеся страницы отсекаются по видимости и прореживаются вдали.
const S = 10, PAGE = 1 << S, MASK = PAGE - 1, CELL = 2;
const R1 = Math.random;
const rr = (a, b) => a + (b - a) * R1();
const SOLID = { all: 9000, awake: 3500, groups: 0x10001f01 }; // сколько твёрдых тел держать и сколько из них может двигаться разом; сталкиваются с домом, землёй, техникой и друг с другом
const SPAN = 0.36, LATE = 0.9, G0 = 9.81, NOW = { value: 0 }; // сколько секунд полёта считаем наперёд, сколько ещё можно лететь, если процессор опоздал

/** Путь за t секунд с сопротивлением k: смещение или скорость по оси. g — ускорение по этой оси. */
const gone = (v, k, t, g) => (k > 0.01 ? ((v - g / k) * (1 - Math.exp(-k * t)) + g * t) / k : v * t + (g / 2) * t * t);
const fast = (v, k, t, g) => (k > 0.01 ? (v - g / k) * Math.exp(-k * t) + g / k : v + g * t);

/** Обломки возле взрыва серые от пыли, часть обуглена. */
function dusted(sh) {
  sh.uniforms.uBurns = BURNS.at; sh.uniforms.uBurnN = BURNS.n;
  sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\nflat varying vec2 vFb;${SEARED}`).replace('#include <project_vertex>', '#include <project_vertex>\nvFb = uBurnN > 0 ? seared(instanceMatrix[3].xyz, vec3(0.)) : vec2(0.); vFb.x *= step(.45, fract(float(gl_InstanceID)*.618));');
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nflat varying vec2 vFb;').replace('#include <roughnessmap_fragment>', 'diffuseColor.rgb = mix(mix(diffuseColor.rgb, vec3(.19,.18,.165)*(.55 + dot(diffuseColor.rgb, vec3(.9))), vFb.y*.62), vec3(.022,.019,.017), vFb.x*.8);\n#include <roughnessmap_fragment>');
}

/** Научить материал полёту. aFly — скорость и когда вылетел (меньше нуля — лежит), aSpin — вращение, сопротивление и сколько лететь. */
function airborne(mat) {
  const was = mat.onBeforeCompile, key = mat.customProgramCacheKey(); mat.customProgramCacheKey = () => `${key}|air`;
  mat.onBeforeCompile = (sh, r) => {
    was?.call(mat, sh, r); sh.uniforms.uNow = NOW;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
      attribute vec4 aFly, aSpin; uniform float uNow; vec3 gOff = vec3(0.); vec4 gTurn = vec4(0., 1., 0., 0.);
      vec3 whirl(vec3 v){ return v*cos(gTurn.w) + cross(gTurn.xyz, v)*sin(gTurn.w) + gTurn.xyz*dot(gTurn.xyz, v)*(1. - cos(gTurn.w)); }
      void course(){ /* aSpin.w — сопротивление в восьмых и время полёта одним числом; полёт с запасом длится до 2,1 с, поэтому шаг 8 */ if (aFly.w < 0.) return; float e = floor(aSpin.w*.125), k = e*.125, t = clamp(uNow - aFly.w, 0., aSpin.w - e*8.), l = length(aSpin.xyz); vec3 g = vec3(0., -${G0}, 0.);
        gOff = k > .01 ? ((aFly.xyz - g/k)*(1. - exp(-k*t)) + g*t)/k : aFly.xyz*t + .5*g*t*t; if (l > .01) gTurn = vec4(aSpin.xyz/l, l*t); }
      vec3 flown(vec3 p){ vec3 c = instanceMatrix[3].xyz; return c + gOff + whirl(p - c); }`)
      .replace('#include <defaultnormal_vertex>', 'course();\n#include <defaultnormal_vertex>\n#ifndef FLAT_SHADED\nif (gTurn.w > 0.) transformedNormal = mat3(viewMatrix)*whirl(transpose(mat3(viewMatrix))*transformedNormal);\n#endif')
      .replace('#include <project_vertex>', 'vec4 mvPosition = instanceMatrix*vec4(transformed, 1.); mvPosition = modelViewMatrix*vec4(flown(mvPosition.xyz), 1.); gl_Position = projectionMatrix*mvPosition;')
      .replace('#include <worldpos_vertex>', `#if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined ( USE_SHADOWMAP ) || defined ( USE_TRANSMISSION ) || NUM_SPOT_LIGHT_COORDS > 0
        vec4 worldPosition = modelMatrix*vec4(flown((instanceMatrix*vec4(transformed, 1.)).xyz), 1.);
      #endif`);
  };
  return mat;
}

export class Rubble {
  constructor(scene, world, RAPIER, tex) {
    this.scene = scene; this.max = 20000; this.total = 0; this.flow = 0; this.fat = 1; this.cells = new Map(); this.cam = null;
    this.world = world; this.R = RAPIER; this.ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
    this.pools = {}; this.turn = 0; this.clock = 0; this.maxLive = 1600;
    const rng = makeRng(5);
    const rock = (k) => {
      const g = new THREE.IcosahedronGeometry(1, 0), p = g.attributes.position, m = new Map();
      for (let i = 0; i < p.count; i++) { const key = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => v.toFixed(3)).join(); let s = m.get(key); if (!s) m.set(key, s = 0.55 + rng() * 0.7); p.setXYZ(i, p.getX(i) * s, p.getY(i) * s * k, p.getZ(i) * s); }
      g.computeVertexNormals(); return g;
    };
    // неправильный многоугольник с толщиной: штукатурка, стекло, кафель
    const plate = (n, jag, flat) => {
      const a = Array.from({ length: n }, (_, i) => { const t = (i + (rng() - 0.5) * jag) / n * 6.283, r = 0.5 * (1 - rng() * jag); return [Math.cos(t) * r, Math.sin(t) * r]; }), pos = [];
      for (let i = 0; i < n; i++) {
        const p = a[i], q = a[(i + 1) % n];
        pos.push(0, 0.5, 0, q[0], 0.5, q[1], p[0], 0.5, p[1]);
        if (!flat) pos.push(p[0], 0.5, p[1], q[0], 0.5, q[1], q[0], -0.5, q[1], p[0], 0.5, p[1], q[0], -0.5, q[1], p[0], -0.5, p[1]);
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); return g;
    };
    const stone = new THREE.MeshStandardMaterial({ roughness: 0.95, flatShading: true });
    stone.onBeforeCompile = (sh) => { // та же фактура скола, что и у больших кусков
      sh.uniforms.uAlbedo = { value: tex.albedo };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vO; varying vec3 vN2;').replace('#include <begin_vertex>', `#include <begin_vertex>
        vO=position; vN2=normal; { float id=float(gl_InstanceID)*1.618+instanceColor.r*40.; vec3 n=normalize(position); // у каждого камня своя форма: сплющен, вытянут, сколот плоскостью
          transformed*=.82+.34*vec3(fract(id),fract(id*1.7+.3),fract(id*2.3+.6)); transformed+=n*.20*sin(n.yzx*3.1+id*vec3(5.,7.,9.)); vec3 cut=normalize(sin(id*vec3(12.9,78.2,37.7))); float over=dot(transformed,cut)-.34; if(over>0.) transformed-=cut*over; }`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vO; varying vec3 vN2; uniform highp sampler2DArray uAlbedo;')
        .replace('#include <color_fragment>', '#include <color_fragment>\nvec2 q=abs(vN2.y)>.6?vO.xz:abs(vN2.x)>.6?vO.zy:vO.xy; vec3 tt=texture(uAlbedo,vec3(q*.16,1.)).rgb; diffuseColor.rgb*=tt*tt*2.3; float pb=texture(uAlbedo,vec3(q*.9+.3,1.)).g; diffuseColor.rgb*=mix(.72,1.3,smoothstep(.50,.72,pb));');
      dusted(sh);
    };
    // доски, жесть, обои, кафель: слой общей текстуры в метрах, слой задан у каждого куска
    const skin = new THREE.MeshStandardMaterial({ roughness: 0.85, side: THREE.DoubleSide });
    skin.onBeforeCompile = (sh) => {
      sh.uniforms.uAlbedo = { value: tex.albedo }; sh.uniforms.uScale = { value: tex.scale };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aLayer; varying vec3 vO, vON; flat varying float vLay, vSky;').replace('#include <begin_vertex>', `#include <begin_vertex>
        vO=position*vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz))+float(gl_InstanceID%97)*.137; vON=normal; vLay=aLayer.x; vSky=aLayer.y;`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vO, vON; flat varying float vLay, vSky; uniform highp sampler2DArray uAlbedo; ${RAG} uniform vec2 uScale[${LAYERS.length}]; vec4 gT;`)
        .replace('#include <color_fragment>', '#include <color_fragment>\nvec3 an=abs(vON); vec2 cu=an.y>an.x&&an.y>an.z?vO.zx:an.x>an.z?vO.zy:vO.yx; float la=floor(vLay), bu=fract(vLay)/.9; gT=texture(uAlbedo,vec3(cu*uScale[int(la+.5)],la)); diffuseColor.rgb*=gT.rgb*gT.rgb; if(bu>.02) diffuseColor.rgb=charred(diffuseColor.rgb,eaten(cu,2.,bu,-.1),bu);')
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=gT.a;'); sh.fragmentShader = shade(sh.fragmentShader, 'vSky');
      dusted(sh);
    };
    // клок обоев: сетка, которую шейдер гнёт, мнёт и обрывает по-своему для каждого куска
    const rag = new THREE.MeshStandardMaterial({ roughness: 0.92, side: THREE.DoubleSide });
    rag.onBeforeCompile = (sh) => {
      sh.uniforms.uAlbedo = { value: tex.albedo }; sh.uniforms.uScale = { value: tex.scale };
      const B = `float id=fract(instanceColor.r*91.7+float(gl_InstanceID)*.6180), th=id*6.283, cv=.3+4.2*fract(id*7.3)*fract(id*7.3); vec2 bd=vec2(cos(th),sin(th)), pr=position.xz; float ba=dot(pr,bd), bc=sin(pr.x*8.+id*40.)*sin(pr.y*7.+id*23.);`;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aLayer; varying vec2 vQ; flat varying vec4 vS; flat varying float vSky, vLay;')
        .replace('#include <beginnormal_vertex>', `${B} vec3 objectNormal=normalize(vec3(-sin(ba*cv)*bd.x+.3*bc,cos(ba*cv),-sin(ba*cv)*bd.y-.3*bc));`)
        .replace('#include <begin_vertex>', `vec2 bq=pr-bd*ba+bd*sin(ba*cv)/cv; vec3 transformed=vec3(bq.x,(1.-cos(ba*cv))/cv+.05*bc,bq.y); vQ=pr; vS=vec4(length(instanceMatrix[0].xyz),length(instanceMatrix[2].xyz),id,fract(aLayer.x)/.9); vLay=floor(aLayer.x); vSky=aLayer.y;`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vQ; flat varying vec4 vS; flat varying float vSky, vLay; uniform highp sampler2DArray uAlbedo; uniform vec2 uScale[${LAYERS.length}]; ${RAG}`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec2 m=vQ*vS.xy; float sd=vS.z*53.; vec2 aq=abs(vQ)*vec2(1.+1.3*fract(vS.z*3.3),1.); float d=.49-mix(max(aq.x,aq.y),length(vQ),.35+.4*fract(vS.z*9.1))-.26*rn(vQ*4.2+sd)-.09*rn(vQ*17.+sd); if(d<0.) discard;
          bool wl=vLay>29.5; if(wl&&d<.07*rn(vQ*vec2(60.,19.)+sd)+.05*rn(vQ*44.+sd)) discard; vec3 gT=wl?vec3(1.):texture(uAlbedo,vec3((m+sd*.1)*uScale[min(int(vLay+.5),21)],vLay)).rgb; if(wl) diffuseColor.rgb*=woolly(m+sd*.1,vS.z)*(.6+.4*smoothstep(0.,.09,d)); else diffuseColor.rgb=gl_FrontFacing?mix(vec3(.50,.47,.40),diffuseColor.rgb*gT*gT,smoothstep(.006,.03,d)):backing(m,vS.z);
          if(vS.w>.01){ float q=eaten(m,vS.z,vS.w,.12-d*.7); if(q>0.) discard; diffuseColor.rgb=wl?molten(diffuseColor.rgb,q,vS.w):charred(diffuseColor.rgb,q,vS.w); }`);
      sh.fragmentShader = shade(sh.fragmentShader, 'vSky');
      dusted(sh);
    };
    const glass = new THREE.MeshStandardMaterial({ roughness: 0.04, metalness: 0.1, envMapIntensity: 2.4, transparent: true, opacity: 0.5, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false });
    const bar = () => new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[-0.5, 0, 0], [-0.2, 0.03, 0.02], [0.1, 0.0, -0.03], [0.34, 0.09, 0.02], [0.45, 0.24, 0.05]].map((v) => new THREE.Vector3(...v))), 9, 0.011, 5).toNonIndexed();
    // кирпич: брусок со сбитыми углами и неровными гранями
    const block = () => {
      const g = new THREE.BoxGeometry(1, 1, 1, 2, 1, 1), p = g.attributes.position, m = new Map();
      for (let i = 0; i < p.count; i++) { const key = [p.getX(i), p.getY(i), p.getZ(i)].join(); let s = m.get(key); if (!s) { const c = rng() < 0.35 ? 0.72 : 0.94; m.set(key, s = [c + rng() * 0.06, c + rng() * 0.06, c + rng() * 0.06]); } p.setXYZ(i, p.getX(i) * s[0], p.getY(i) * s[1], p.getZ(i) * s[2]); }
      const o = g.toNonIndexed(); o.deleteAttribute('uv'); o.computeVertexNormals(); return o;
    };
    const defs = { block: [block(), skin], shard: [plate(7, 0.55), skin], concrete: [rock(0.75), stone], brick: [rock(0.7), stone], glass: [plate(4, 0.75, true), glass], piece: [new THREE.BoxGeometry(1, 1, 1), skin], flake: [plate(6, 0.55), skin], paper: [new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), skin], curl: [new THREE.PlaneGeometry(1, 1, 5, 7).rotateX(-Math.PI / 2), rag], rod: [bar(), skin] };
    for (const m of [stone, skin, rag, glass]) airborne(m);
    for (const k in KINDS) {
      const d = KINDS[k], [geo, mat] = defs[k];
      const P = this.pools[k] = { k, geo, mat, shadow: d.shadow, lays: mat === skin || mat === rag, drag: Math.round(d.drag * 8) / 8, pages: [], calm: 0, nth: Object.keys(this.pools).length, items: [], flat: k === 'glass' || k === 'flake' || k === 'paper' || k === 'curl', flutter: d.flutter || 0, grip: d.grip ?? 0.62, life: d.life || 11 };
      this.page(P); // первая страница сразу, чтобы шейдер собрался до игры
    }
    this.m = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.dq = new THREE.Quaternion(); this.v = new THREE.Vector3(); this.s = new THREE.Vector3(); this.c = new THREE.Color(); this.e = new THREE.Euler();
    this.soot = () => 0; this.sky = () => 1; this.live = []; this.zones = []; this.touched = new Set(); this.floor = null; // floor(x, z) — высота земли: в воронке она ниже нуля
    this.owned = new Map(); this.solid = false; this.beat = 0; // «каждый кирпичик»: у крупной крошки свои твёрдые тела, owned — коллайдер → кусок
    this.cols = new Map(); this.lag = 0; this.scan = { k: 0, i: 0 }; this.skip = undefined; // skip — тело игрока: об него крошка не останавливается
  }

  page(P) {
    const g = new THREE.BufferGeometry(), fly = new THREE.InstancedInterleavedBuffer(new Float32Array(PAGE * 8).fill(-1), 8); fly.setUsage(THREE.DynamicDrawUsage);
    for (const n in P.geo.attributes) g.setAttribute(n, P.geo.attributes[n]); if (P.geo.index) g.setIndex(P.geo.index); if (P.lays) g.setAttribute('aLayer', new THREE.InstancedBufferAttribute(new Float32Array(PAGE * 2), 2));
    g.setAttribute('aFly', new THREE.InterleavedBufferAttribute(fly, 4, 0)); g.setAttribute('aSpin', new THREE.InterleavedBufferAttribute(fly, 4, 4));
    const im = new THREE.InstancedMesh(g, P.mat, PAGE); im.castShadow = P.shadow; im.receiveShadow = true; im.count = 0; if (P.k === 'glass') im.renderOrder = 1;
    if (P.k !== 'concrete' && P.k !== 'brick') im.layers.set(1); // слой 1 виден глазом, но не рисуется в отражениях луж
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.setColorAt(0, new THREE.Color(1, 1, 1)); im.frustumCulled = false; im.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4);
    this.scene.add(im); const G = { im, P, at: P.pages.length, n: 0, moved: 1, lay: g.attributes.aLayer, fly, id: this.ids = (this.ids || 0) + 1 }; im.userData.page = G; P.pages.push(G); return G;
  }

  /** n — сколько мелочи держать всего (Infinity — не убирать ничего), live — сколько считать в полёте каждый кадр. */
  setLimit(n, live) {
    if (live) this.maxLive = live; this.max = n; if (this.total <= n) return;
    for (const k in KINDS) { // урезали на ходу: оставляем самое свежее
      const P = this.pools[k], keep = Math.floor(P.items.length * n / this.total), items = keep ? P.items.slice(-keep) : [], cut = new Set(P.items); items.forEach((it) => cut.delete(it));
      for (const it of cut) { if (it.rb) this.free(it); if (it.rest) this.unfile(it); } this.live = this.live.filter((it) => !cut.has(it)); P.items = items; P.calm = items.filter((it) => it.rest).length;
      for (const G of P.pages) { G.n = 0; G.im.count = 0; } items.forEach((it, i) => { it.i = i; this.store(it); this.paint(it); });
    }
    this.total = Object.values(this.pools).reduce((a, P) => a + P.items.length, 0); this.prune();
  }
  /** Лишние пустые страницы отдаём обратно. */
  prune() { for (const k in KINDS) { const P = this.pools[k]; while (P.pages.length > 1 && !P.pages.at(-1).n) { const { im } = P.pages.pop(); this.scene.remove(im); for (const n in P.geo.attributes) im.geometry.deleteAttribute(n); im.geometry.setIndex(null); im.geometry.dispose(); im.dispose(); } } }

  store(it) {
    const G = it.P.pages[it.i >> S] || this.page(it.P), i = it.i & MASK; if (i >= G.n) { G.n = i + 1; G.im.count = G.n; }
    G.im.setMatrixAt(i, this.m.compose(this.v.set(it.p[0], it.p[1], it.p[2]), it.q, this.s.set(it.sx, it.sy, it.sz)));
    const A = G.fly.array, o = i * 8; if (it.rest) A[o + 3] = -1; else { A[o] = it.v[0]; A[o + 1] = it.v[1]; A[o + 2] = it.v[2]; A[o + 3] = it.at; A[o + 4] = it.w.x; A[o + 5] = it.w.y; A[o + 6] = it.w.z; A[o + 7] = Math.round(it.P.drag * 8) * 8 + it.end; }
    this.touched.add(G); G.moved = 1;
  }
  /** В начале списка лежит улёгшееся, в конце — летящее. Поэтому пока мелочь летит, видеочипу уходят только последние страницы, а старые кучи он не трогает. */
  swap(P, i, j) { if (i === j) return; const a = P.items[i], b = P.items[j]; P.items[i] = b; b.i = i; P.items[j] = a; a.i = j; this.store(a); this.store(b); this.paint(a); this.paint(b); }
  settle(it) { it.rest = true; this.file(it); this.swap(it.P, it.i, it.P.calm++); this.store(it); }
  paint(it) { const G = it.P.pages[it.i >> S], i = it.i & MASK; G.im.setColorAt(i, this.c.setRGB(it.c[0], it.c[1], it.c[2])); G.im.instanceColor.needsUpdate = true; if (G.lay) { G.lay.array[i * 2] = it.la + clamp(it.bu, 0, 1) * 0.9; G.lay.array[i * 2 + 1] = it.sky; G.lay.needsUpdate = true; } }

  // улёгшееся лежит в ячейках 2×2 м: при взрыве перебираем соседей, а не весь двор
  file(it) { const k = Math.floor(it.p[0] / CELL) * 4096 + Math.floor(it.p[2] / CELL); let c = this.cells.get(k); if (!c) this.cells.set(k, c = []); it.cell = c; it.ci = c.length; c.push(it); }
  unfile(it) { const c = it.cell; if (!c) return; const l = c.pop(); if (l !== it) { c[it.ci] = l; l.ci = it.ci; } it.cell = null; }
  near(x, z, r, fn) { for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++) for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++) { const c = this.cells.get(i * 4096 + j); if (c) for (let n = c.length - 1; n >= 0; n--) fn(c[n]); } }

  /**
   * Место кончилось: забираем кусок из самой плотной и далёкой кучи. Кучи редеют поровну, и ни одна не исчезает целиком.
   * За один кадр берём с одной страницы, чтобы не пересылать видеочипу все сразу.
   */
  spare(P) {
    const N = P.calm, c = this.cam; if (!N) return (R1() * P.items.length) | 0; let best = 0, top = -1;
    const look = (i) => { const it = P.items[i], d = c ? Math.hypot(it.p[0] - c.x, it.p[2] - c.z) : 0, q = (1 + (it.cell ? it.cell.length : 0)) * (1 + d / 30); if (q > top) { top = q; best = i; } };
    if (P.vicAt !== this.clock || P.vic >= N) { for (let k = 0; k < 6; k++) look((R1() * N) | 0); P.vicAt = this.clock; P.vic = best & ~MASK; top = -1; }
    const room = Math.min(PAGE, N - P.vic); for (let k = 0; k < 9; k++) look(P.vic + ((R1() * room) | 0)); return best;
  }

  /** Низкоуровневый выпуск: размеры sx,sy,sz, цвет [r,g,b] линейный, слой текстуры. */
  emit(kind, x, y, z, vx, vy, vz, sx, sy, sz, col, layer = 0, q = null, spin = 24, burn = 0) {
    const P = this.pools[kind], room = this.total < this.max || P.items.length < 64, i = room ? P.items.length : this.spare(P);
    let it = P.items[i]; if (it?.rb) this.free(it);
    if (!it) { it = P.items[i] = { P, i, p: [0, 0, 0], v: [0, 0, 0], c: [0, 0, 0], la: 0, q: new THREE.Quaternion(), w: new THREE.Vector3(), sx, sy, sz, rest: false, cell: null, ci: 0, at: 0, end: 0, due: 0 }; this.total++; this.live.push(it); }
    it.p[0] = x; it.p[1] = y; it.p[2] = z; it.v[0] = vx; it.v[1] = vy; it.v[2] = vz; it.c[0] = col[0]; it.c[1] = col[1]; it.c[2] = col[2]; it.la = layer; it.bu = burn; it.sky = P.lays ? this.sky(x, y, z) : 1;
    if (q) it.q.set(q.x, q.y, q.z, q.w); else it.q.set(R1() - 0.5, R1() - 0.5, R1() - 0.5, R1() - 0.5).normalize();
    it.w.set(R1() - 0.5, R1() - 0.5, R1() - 0.5).multiplyScalar(spin);
    it.sx = sx; it.sy = sy; it.sz = sz; it.r = kind === 'curl' ? 0.012 : Math.min(sx, sy, sz) * 0.5 + 0.004;
    if (it.rest) this.rouse(it); else this.launch(it); it.end = LATE; // полетел сразу, ещё до первой проверки пути
    this.store(it); this.paint(it);
    return it;
  }

  spawn(kind, x, y, z, vx, vy, vz, size) {
    if (kind === 'glass') { const k = 0.8 + R1() * 0.4; this.emit('glass', x, y, z, vx, vy, vz, size * rr(1, 3), 0.004, size * rr(0.8, 2), [0.5 * k, 0.62 * k, 0.60 * k]); return; }
    const t = ROCK[kind] || ROCK.concrete, k = 0.75 + R1() * 0.5;
    this.emit(ROCK[kind] ? kind : 'concrete', x, y, z, vx, vy, vz, size * 0.5 * rr(0.8, 1.3), size * 0.5, size * 0.5 * rr(0.8, 1.3), [t[0] * k, t[1] * k, t[2] * k]);
  }

  /**
   * Норма на высыпание. Один выстрел получает всё, что просил, а когда рушится целый подъезд, каждому куску достаётся
   * меньше крошки, зато она крупнее. Без этого одна бомба забивала весь лимит и вытесняла старые кучи.
   */
  ration(n) { if (this.solid && this.owned.size < SOLID.all) { this.fat = 1; return Math.floor(n + R1()); } const k = 1 / (1 + (this.flow / (this.maxLive * 0.9)) ** 1.6), q = Math.floor(n * k + R1()); this.flow += q; this.fat = Math.min(1.6, k ** -0.3); return q; }

  burst({ pos, vel = [0, 0, 0], spread = 0.3, count = 6, kind = 'concrete', size = 0.06, fan = 2.4 }) {
    count = this.ration(count); size *= kind === 'glass' ? 1 : this.fat;
    for (let i = 0; i < count; i++) {
      const a = (R1() - 0.5) * 2, b = (R1() - 0.5) * 2, c = (R1() - 0.5) * 2, k = 0.5 + R1();
      this.spawn(kind, pos[0] + a * spread, pos[1] + b * spread, pos[2] + c * spread, vel[0] * k + a * fan, vel[1] * k + b * fan, vel[2] * k + c * fan, size * (0.35 + R1() ** 2 * 1.1));
    }
  }

  /**
   * Блок кладки рассыпался: целые кирпичи, половинки и крошка раствора. vol — сколько было кладки в кубометрах,
   * kit — чем она сложена: силикатный кирпич белый, красный внутри стены.
   */
  bricks({ pos, vel = [0, 0, 0], vol, kit, spread = 0.16, fan = 1.5, q = null }) {
    const all = vol / 0.0023, n = this.ration(this.solid ? Math.min(160, Math.max(2, all * 0.9)) : Math.min(26, Math.max(2, all * 0.62))), E = this.e, face = rgb(kit.tint);
    for (let i = 0; i < n; i++) {
      const lay = kit.lays[Math.floor(R1() * kit.lays.length)], white = lay === L.SILICATE, k = rr(0.75, 1.12), part = R1() < 0.42 ? 1 : R1() < 0.6 ? 0.5 : 0.28, h = white ? 0.082 : 0.062, c = white ? [1.42 * k * face[0], 1.42 * k * face[1], 1.30 * k * face[2]] : [0.86 * k, 0.33 * k, 0.20 * k];
      const a = rr(-1, 1), b = rr(-1, 1), d = rr(-1, 1), s = rr(0.55, 1.25);
      if (q) this.q.set(q.x, q.y, q.z, q.w).multiply(this.dq.setFromEuler(E.set(rr(-0.4, 0.4), rr(-0.5, 0.5), rr(-0.4, 0.4))));
      this.emit('block', pos[0] + a * spread, pos[1] + b * spread, pos[2] + d * spread, vel[0] * s + a * fan, vel[1] * s + b * fan * 0.7 + 0.3, vel[2] * s + d * fan, 0.25 * part, h, 0.12, c, L.CONCRETE, q ? this.q : null, 9);
    }
    this.burst({ pos, vel: vel.map((v) => v * 0.8), spread, count: Math.ceil(n * 0.9), kind: 'brick', size: 0.045, fan: fan * 1.2 }); // раствор и крошка
  }

  /** Плоские ошмётки отделки: штукатурка, обои, кафель. */
  flakes({ pos, vel = [0, 0, 0], spread = 0.4, count = 10, layer = L.WHITEWASH, tint = 0xffffff, size = 0.07, fan = 2, thick = 0.16 }) {
    const c = rgb(tint), hot = this.soot(...pos); count = this.ration(count); size *= this.fat;
    for (let i = 0; i < count; i++) {
      const a = (R1() - 0.5) * 2, b = (R1() - 0.5) * 2, d = (R1() - 0.5) * 2, k = 0.4 + R1(), s = size * (0.3 + R1() ** 2 * 1.9), t = 0.75 + R1() * 0.4;
      this.emit('flake', pos[0] + a * spread, pos[1] + b * spread, pos[2] + d * spread, vel[0] * k + a * fan, vel[1] * k + b * fan, vel[2] * k + d * fan, s * rr(0.7, 1.5), clamp(s * thick, 0.003, 0.02), s * rr(0.7, 1.4), [c[0] * t, c[1] * t, c[2] * t], layer, null, 24, hot * rr(0.5, 1.2));
    }
  }

  /** Клочья жёлтого утеплителя: плоские рваные лоскуты, падают медленно. */
  wool(pos, count, vel = [0, 0.5, 0], { spread = 0.35, fan = 2.6, size = 0.16 } = {}) {
    const hot = this.soot(...pos); count = this.ration(count);
    for (let i = 0; i < count; i++) { const t = rr(0.8, 1.1), s = size * (0.4 + R1() ** 2 * 1.5), k = rr(0.4, 1.4); this.emit('curl', pos[0] + rr(-1, 1) * spread, pos[1] + rr(-1, 1) * spread, pos[2] + rr(-1, 1) * spread, vel[0] * k + rr(-1, 1) * fan, vel[1] * k + rr(-0.6, 1) * fan, vel[2] * k + rr(-1, 1) * fan, s, s * rr(0.7, 1.6), s * rr(0.7, 1.6), [t, t, t], WOOL, null, 7, hot * rr(0.5, 1.1)); }
  }
  /** Свернувшиеся клочья обоев; с layer ROOF — рубероид. */
  curls(pos, count, vel, layer, tint, size = 0.26, spread = 0.5, fan = 2.2) {
    const c = rgb(tint), hot = this.soot(...pos); count = this.ration(count);
    for (let i = 0; i < count; i++) { const s = size * rr(0.5, 2.1), k = rr(0.4, 1.3), t = rr(0.8, 1.05), l = s * rr(0.7, 1.5); this.emit('curl', pos[0] + rr(-1, 1) * spread, pos[1] + rr(-1, 1) * spread, pos[2] + rr(-1, 1) * spread, vel[0] * k + rr(-1, 1) * fan, vel[1] * k + rr(-0.4, 1) * fan, vel[2] * k + rr(-1, 1) * fan, s, l, l, [c[0] * t, c[1] * t, c[2] * t], layer, null, 9, hot * rr(0.55, 1.15)); }
  }
  /** Огонь или вспышка рядом: бумага и ткань на полу обугливаются. */
  scorch(x, y, z, r, k) {
    this.near(x, z, r, (it) => {
      if (!it.P.lays || Math.abs(it.p[1] - y) > r || it.la === L.METAL) return; const d = Math.hypot(it.p[0] - x, it.p[1] - y, it.p[2] - z); if (d > r) return;
      const b = Math.min(0.97, it.bu + k * (1 - d / r) * rr(0.6, 1.4)); if (b - it.bu > 0.02) { it.bu = b; this.paint(it); }
    });
  }
  /** Гнутые прутки арматуры. */
  rods(pos, count, vel, spread = 0.4) {
    count = this.ration(count);
    for (let i = 0; i < count; i++) { const s = rr(0.35, 1.1), k = rr(0.5, 1.3), t = rr(0.6, 1.3); this.emit('rod', pos[0] + rr(-1, 1) * spread, pos[1] + rr(-1, 1) * spread, pos[2] + rr(-1, 1) * spread, vel[0] * k + rr(-3, 3), vel[1] * k + rr(-1, 3), vel[2] * k + rr(-3, 3), s, s, s, [0.20 * t, 0.105 * t, 0.06 * t], L.WHITEWASH, null, 14).r = 0.02; }
  }
  /** Перо из подушек. */
  feathers(pos, count, vel = [0, 1, 0]) {
    for (let i = 0; i < count; i++) { const k = rr(0.75, 1), s = rr(0.02, 0.05); this.emit('paper', pos[0] + rr(-0.4, 0.4), pos[1] + rr(-0.2, 0.4), pos[2] + rr(-0.4, 0.4), vel[0] + rr(-4, 4), vel[1] + rr(0, 5), vel[2] + rr(-4, 4), s * 0.5, 1, s * 1.5, [k, k * 0.98, k * 0.93], L.WHITEWASH, null, 7); }
  }

  papers(pos, count, vel = [0, 1, 0]) {
    for (let i = 0; i < count; i++) { const k = rr(0.55, 0.95); this.emit('paper', pos[0] + rr(-0.3, 0.3), pos[1] + rr(-0.3, 0.4), pos[2] + rr(-0.3, 0.3), vel[0] + rr(-3, 3), vel[1] + rr(1, 5), vel[2] + rr(-3, 3), rr(0.12, 0.22), 1, rr(0.16, 0.30), [k, k * 0.97, k * 0.88], L.WHITEWASH, null, 9); }
  }

  /**
   * Разбить предмет из коробок на куски. at([x,y,z]) переводит точку в мир, q — поворот предмета,
   * from — центр взрыва, power — сила разлёта, char — обугленность.
   */
  shatter({ boxes, at, q, from = null, power = 1, vel = [0, 0, 0], char = 0, cut = 0.42, max = 70 }) {
    const list = [], w = [0, 0, 0], off = [0, 0, 0];
    for (const b of boxes) {
      const s = [b[3], b[4], b[5]], c = [b[0], b[1], b[2]];
      if (Math.min(...s) > 0.15) { // ящик — шесть стенок
        for (let a = 0; a < 3; a++) for (const g of [-1, 1]) { const d = [...s], e = [...c]; d[a] = 0.018; e[a] += (g * (s[a] - 0.018)) / 2; list.push([e, d, b[6], b[7]]); }
      } else list.push([c, s, b[6], b[7]]);
    }
    const cells = [];
    for (const [c, s, lay, tint] of list) {
      const wood = lay === L.WOOD, n = s.map((d, i) => { const o = [...s].sort((x, y) => y - x); return d < 0.3 ? 1 : d === o[0] ? Math.max(1, Math.round(d / (cut * rr(0.7, 1.3)))) : wood && d > 0.3 ? Math.max(1, Math.round(d / rr(0.10, 0.2))) : Math.max(1, Math.round(d / (cut * 1.1))); });
      for (let i = 0; i < n[0]; i++) for (let j = 0; j < n[1]; j++) for (let k = 0; k < n[2]; k++) {
        const g = [i, j, k], e = c.map((v, a) => v + ((g[a] + 0.5) / n[a] - 0.5) * s[a]), d = s.map((v, a) => (v / n[a]) * (n[a] > 1 ? rr(0.55, 1.15) : 1));
        cells.push([e, d, lay, tint]);
      }
    }
    const keep = this.ration(Math.min(max, cells.length)) / cells.length, t0 = (1 - char) ** 2;
    for (const [e, d, lay, tint] of cells) {
      if (R1() > keep) continue;
      const p = at(e, w), c = rgb(tint), k = rr(0.8, 1.1) * (0.06 + 0.94 * t0);
      let vx = vel[0] + rr(-1, 1), vy = vel[1] + rr(-0.5, 1.5), vz = vel[2] + rr(-1, 1);
      if (from) { off[0] = p[0] - from[0]; off[1] = p[1] - from[1]; off[2] = p[2] - from[2]; const l = Math.max(0.4, Math.hypot(...off)), s = (power * rr(3, 11)) / (0.5 + l); vx += (off[0] / l) * s; vy += (off[1] / l) * s + s * 0.3; vz += (off[2] / l) * s; }
      const cloth = lay === L.FABRIC || lay === L.CARPET;
      this.emit('piece', p[0], p[1], p[2], vx, vy, vz, Math.max(0.004, d[0]), Math.max(0.004, cloth ? Math.min(d[1], 0.3) : d[1]), Math.max(0.004, d[2]), [c[0] * k, c[1] * k, c[2] * k], lay, q, 14);
      if (lay === L.WOOD && R1() < 0.8) for (let i = 0; i < 2; i++) this.emit('piece', p[0], p[1], p[2], vx * rr(0.6, 1.5) + rr(-2, 2), vy + rr(0, 2), vz * rr(0.6, 1.5) + rr(-2, 2), rr(0.05, 0.2), rr(0.004, 0.012), rr(0.006, 0.02), [0.62 * t0 + 0.02, 0.44 * t0 + 0.02, 0.27 * t0 + 0.02], L.WOOD); // светлая щепа
    }
  }

  /**
   * Полёт мелочи. Кусок трогаем, только когда кончился рассчитанный отрезок пути: он ударился или пора смотреть дальше.
   * Страницы обходим по очереди, за три кадра, чтобы реже отправлять их видеочипу.
   * spent — сколько миллисекунд кадра уже ушло на физику.
   */
  update(dt, spent = 0) {
    const touched = this.touched, all = this.live;
    if (dt <= 0) return false; this.lod(); this.flow *= Math.exp(-dt * 0.8);
    this.recheck(dt); if (this.owned.size) this.follow();
    this.turn = (this.turn + 1) % 3; NOW.value = this.clock += dt; const now = this.clock, late = now - 0.07;
    const t0 = performance.now(), cap = Math.max(1.5, 3.5 - spent * 0.15); let n = this.from ?? 0, done = 0;
    for (let c = all.length; c > 0 && all.length; c--, n--) {
      if (n < 0 || n >= all.length) n = all.length - 1;
      const it = all[n]; if (it.due > now || (it.due > late && (it.P.nth + (it.i >> S)) % 3 !== this.turn)) continue;
      if ((++done & 15) === 0 && performance.now() - t0 > cap) break;
      this.lag += (Math.min(2, now - (it.due || it.at)) - this.lag) * 0.004; // насколько опаздываем с проверкой
      if (this.step(it)) { all[n] = all[all.length - 1]; all.pop(); this.settle(it); } else this.store(it);
    }
    this.from = n;
    if (this.cols.size > 9000) this.cols.clear(); const moved = touched.size > 0; for (const G of touched) { G.im.instanceMatrix.needsUpdate = true; G.fly.needsUpdate = true; } touched.clear();
    return moved;
  }

  /** Отрезок пути пройден: сдвинуть кусок в его конец, отбить от преграды и рассчитать следующий. true — улёгся. */
  step(it) {
    if (it.rb) { it.due = 1e9; return false; } if (this.solid && it.age === 0 && it.end === LATE && this.embody(it)) return false;
    const { p, v, w, P } = it, k = P.drag, t = Math.min(this.clock - it.at, it.end), g = [0, -G0, 0]; let stop = it.stuck;
    for (let a = 0; a < 3; a++) { p[a] += gone(v[a], k, t, g[a]); v[a] = fast(v[a], k, t, g[a]); } it.age += t;
    const wl = w.length(); if (wl > 0.01) it.q.premultiply(this.dq.setFromAxisAngle(this.v.copy(w).divideScalar(wl), wl * t));
    if (it.hit) {
      const d = v[0] * it.nx + v[1] * it.ny + v[2] * it.nz, e = 1.28, f = P.grip;
      v[0] = (v[0] - d * it.nx * e) * f; v[1] = (v[1] - d * it.ny * e) * (Math.abs(it.ny) > 0.5 ? 1 : f); v[2] = (v[2] - d * it.nz * e) * f; w.multiplyScalar(0.55);
      if (it.ground || (it.ny > 0.5 && Math.hypot(v[0], v[1], v[2]) < 0.8 + Math.min(4, this.lag * 8))) stop = true; // не успеваем — меньше прыгают
    }
    if (p[1] < it.r) { const q = this.floor ? this.floor(p[0], p[2]) : 0; if (p[1] < q + it.r) { p[1] = q + it.r; stop = true; } }
    if (it.age > P.life) stop = true;
    if (stop && it.lent && !it.ground && it.age <= P.life && !this.held(it)) { v[1] = Math.min(v[1], -0.3); stop = false; it.own = true; } // соседу там было на что лечь, а этому нет
    if (stop && it.stuck && !it.ground && (it.out = (it.out || 0) + 1) < 4 && this.pry(it)) { this.plan(it); return false; }
    if (stop) { this.lay(it); if (P.lays) { it.sky = this.sky(p[0], p[1] + 0.25, p[2]); this.paint(it); } return true; }
    if (P.flutter) { v[0] += rr(-0.6, 0.6) * P.flutter + 0.08; v[2] += rr(-0.6, 0.6) * P.flutter; }
    this.plan(it); return false;
  }

  /** Улёгшейся странице считаем границы: не видна — не рисуем, далеко — рисуем долю, вблизи — всё. */
  lod() {
    const c = this.cam; if (!c) return; this.lodAt = (this.lodAt || 0) + 1; let k = 0;
    for (const kind in KINDS) for (const G of this.pools[kind].pages) {
      if (!G.n || (k++ + this.lodAt) % 8) continue; const { im } = G, B = im.boundingSphere;
      const last = (G.at + 1) * PAGE > G.P.calm && G.at * PAGE < G.P.items.length && G.P.calm < G.P.items.length; if (last) G.moved ||= 1; if (G.moved) { G.moved = last ? 1 : ++G.moved > 6 ? 0 : G.moved; im.frustumCulled = false; im.count = G.n; im.castShadow = G.P.shadow; if (G.moved) continue; // ещё кто-то шевелится
        let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9; const A = im.instanceMatrix.array; for (let i = 0; i < G.n; i++) { const x = A[i * 16 + 12], y = A[i * 16 + 13], z = A[i * 16 + 14]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z; }
        B.center.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); B.radius = Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2 + 1; }
      im.frustumCulled = true; const d = B.center.distanceTo(c) - B.radius; im.count = Math.ceil(G.n * clamp(1.5 - d / 45, 0.2, 1)); im.castShadow = G.P.shadow && d < 30;
    }
  }

  /** Высота опоры под точкой. Столб воздуха общий на всех, кто падает рядом: один луч вместо десятков. null — точка внутри преграды. */
  under(x, y, z, it, own = false) {
    const key = ((Math.floor(x * 1.6) & 2047) * 2048 + (Math.floor(z * 1.6) & 2047)) * 64 + (Math.floor(y * 0.7) & 63), c = this.cols.get(key);
    if (!own && c && c.t > this.clock - 0.9 && c.y < y) { it.lent = true; return c.y; }
    const ray = this.ray, g = this.floor ? this.floor(x, z) : 0; ray.origin.x = x; ray.origin.y = y; ray.origin.z = z; ray.dir.x = ray.dir.z = 0; ray.dir.y = -1;
    const h = y > g ? this.world.castRay(ray, y - g, true, undefined, undefined, undefined, this.skip) : null; if (h && h.timeOfImpact <= 1e-4) return null;
    const top = h ? y - h.timeOfImpact : g; if (c) { c.t = this.clock; c.y = top; } else this.cols.set(key, { t: this.clock, y: top }); return top;
  }

  /**
   * Куда кусок долетит за следующий отрезок и не ударится ли раньше.
   * Быстрые и только что вылетевшие проверяют путь лучом, а кто просто падает — смотрит, что под ним, и считает падение сразу до конца.
   */
  plan(it) {
    const { p, v, r, P } = it, k = P.drag, fall = this.lag > 0.4 || (it.age > 0.3 && (this.lag > 0.2 || v[0] * v[0] + v[2] * v[2] < 16)), T = P.flutter ? (fall ? 0.3 : 0.16) : fall ? 1.2 : SPAN, ray = this.ray;
    it.hit = it.ground = it.lent = false; it.at = this.clock; it.end = T + LATE; it.due = it.at + T; let a = 0, b = T, away = null;
    if (fall) {
      let y = this.under(p[0], p[1], p[2], it, it.own); if (y === null) { it.stuck = it.age > 0.6; it.end = LATE; it.due = it.at + 0.05; return; }
      away = (q) => p[1] + gone(v[1], k, q, -G0) - r - y; if (away(T) > 0) return;
      if (it.lent && this.lag < 0.4) { it.lent = false; y = this.under(p[0], p[1], p[2], it, true) ?? y; if (away(T) > 0) return; } // опору увидел сосед: у него под ногами край пролома, а под нами может быть пусто
      for (let n = 0; n < 2; n++) { a = 0; b = T; for (let i = 0; i < 9; i++) { const m = (a + b) / 2; if (away(m) > 0) a = m; else b = m; } // под местом падения может быть не то, что под нами
        if (n) break; const x = p[0] + gone(v[0], k, a, 0), z = p[2] + gone(v[2], k, a, 0); if (Math.abs(x - p[0]) + Math.abs(z - p[2]) < 0.4) break; const y2 = this.under(x, Math.min(p[1], y + 1.2), z, it, it.own || this.lag < 0.4); if (y2 === null || Math.abs(y2 - y) < 0.05) break; y = y2; if (away(T) > 0) return; }
      it.hit = true; it.nx = it.nz = 0; it.ny = 1; it.end = a; it.due = it.at + a; return;
    }
    const x = gone(v[0], k, T, 0), y = gone(v[1], k, T, -G0), z = gone(v[2], k, T, 0), l = Math.hypot(x, y, z); if (l < 1e-5) return;
    ray.origin.x = p[0]; ray.origin.y = p[1]; ray.origin.z = p[2]; ray.dir.x = x / l; ray.dir.y = y / l; ray.dir.z = z / l;
    const hit = this.world.castRayAndGetNormal(ray, l + r, true, undefined, undefined, undefined, this.skip), low = p[1] + y - r;
    if (hit) {
      const t = hit.timeOfImpact; if (t <= 1e-4) { it.stuck = it.age > 0.6; it.end = LATE; it.due = it.at + 0.05; return; } // родились внутри коллайдера — просто пролетаем
      const n = hit.normal, o = (t * (x * n.x + y * n.y + z * n.z)) / l; it.nx = n.x; it.ny = n.y; it.nz = n.z; // когда путь подойдёт к плоскости удара на толщину куска
      away = (q) => gone(v[0], k, q, 0) * n.x + gone(v[1], k, q, -G0) * n.y + gone(v[2], k, q, 0) * n.z - o - Math.min(r, -o * 0.9);
    } else if (this.floor && low < 0.4 && low < this.floor(p[0] + x, p[2] + z)) { it.ground = true; it.nx = it.nz = 0; it.ny = 1; away = (q) => p[1] + gone(v[1], k, q, -G0) - r - this.floor(p[0] + gone(v[0], k, q, 0), p[2] + gone(v[2], k, q, 0)); }
    if (!away) return; for (let i = 0; i < 9; i++) { const m = (a + b) / 2; if (away(m) > 0) a = m; else b = m; }
    it.hit = true; it.end = a; it.due = it.at + a;
  }

  /** Застрял внутри стены: выносим к ближайшей поверхности, дальше падает сам. */
  pry(it) {
    const { p, v, r } = it, h = this.world.projectPoint({ x: p[0], y: p[1], z: p[2] }, false, undefined, undefined, undefined, this.skip); if (!h || !h.isInside) { it.stuck = false; return true; }
    const q = h.point, d = [q.x - p[0], q.y - p[1], q.z - p[2]], l = Math.hypot(...d) || 1e-3, s = (l + r + 0.03) / l; if (l > 0.6) return false;
    for (let a = 0; a < 3; a++) { p[a] += d[a] * s; v[a] = (d[a] / l) * rr(0.3, 1); } it.stuck = false; it.age = 0.31; return true;
  }

  /** Здесь исчезла или сдвинулась опора: мелочь поблизости надо проверить. */
  disturb(x, y, z, r) {
    for (const q of this.zones) if (Math.hypot(q.x - x, q.y - y, q.z - z) + r < q.r + 0.4) { q.r = Math.max(q.r, r); q.n = 3; return; }
    if (this.zones.length < 40) this.zones.push({ x, y, z, r: r + 0.3, t: 0.06, n: 3 });
  }

  rouse(it) { if (it.rb) { it.kick = true; if (!this.kicked) this.kicked = []; this.kicked.push(it); it.rb.wakeUp(); it.at = this.clock; } this.unfile(it); it.rest = false; this.live.push(it); this.launch(it); this.swap(it.P, it.i, --it.P.calm); }
  /** Отпустить кусок. Скорость и место могут задать сразу после этого, поэтому путь считаем в ближайшем обходе. */
  launch(it) { if (it.rb) return; it.hit = it.stuck = it.ground = it.own = false; it.out = 0; it.age = it.end = it.due = 0; it.at = this.clock; }

  /** Сразу положить кусок на место: q — как лежит. */
  rest(kind, x, y, z, sx, sy, sz, col, layer, q) { const it = this.emit(kind, x, y, z, 0, 0, 0, sx, sy, sz, col, layer, q, 0); if (this.live[this.live.length - 1] === it) { this.live.pop(); this.settle(it); } return it; }

  /**
   * Поверхность свежего завала: обломки плит торчат под углами, между ними камни, кирпичи и прутья.
   * amount — сколько кубометров высыпалось, top(x, z) — верх завала.
   */
  dress(x, z, r, amount, brick, top) {
    const n = Math.min(18, Math.floor(amount * 24 + R1())), E = this.e, Q = this.q;
    for (let i = 0; i < n; i++) {
      const t = R1() * 6.283, d = Math.sqrt(R1()) * r * 1.5, px = x + Math.cos(t) * d, pz = z + Math.sin(t) * d, y = top(px, pz), b = R1() < brick * 0.72, k = rr(0.7, 1.15), g = [0.50 * k, 0.485 * k, 0.45 * k], yaw = R1() * 6.283, p = R1();
      if (b) { const red = R1() < 0.6, c = red ? [0.86 * k, 0.33 * k, 0.20 * k] : [1.36 * k, 1.3 * k, 1.16 * k]; Q.setFromEuler(E.set(rr(-0.7, 0.7), yaw, rr(-0.7, 0.7), 'YXZ')); this.rest('block', px, y + 0.02, pz, R1() < 0.5 ? 0.25 : 0.13, red ? 0.065 : 0.085, 0.12, c, L.CONCRETE, Q); }
      else if (p < 0.44) { const s = rr(0.22, 0.6) * (R1() < 0.3 && amount > 0.08 ? rr(1.6, 2.6) : 1), h = rr(0.06, 0.13) + s * 0.05, a = rr(0.1, 0.75) * (R1() < 0.5 ? -1 : 1), pick = R1(), lay = pick < 0.62 ? L.CONCRETE : pick < 0.8 ? L.CORE : pick < 0.92 ? L.WHITEWASH : L.PODEZD; Q.setFromEuler(E.set(a, yaw, rr(-0.35, 0.35), 'YXZ')); this.rest('shard', px, y + Math.abs(Math.sin(a)) * s * 0.18, pz, s * rr(0.8, 1.5), h, s, lay === L.PODEZD ? [0.5 * k, 0.72 * k, 0.6 * k] : lay === L.WHITEWASH ? [0.85 * k, 0.83 * k, 0.76 * k] : [1.15 * g[0] * 1.7, 1.15 * g[1] * 1.7, 1.15 * g[2] * 1.7], lay, Q); }
      else if (p < 0.93) { const s = rr(0.05, 0.14) * (R1() < 0.3 ? 2 : 1); Q.setFromEuler(E.set(R1() * 6, yaw, R1() * 6)); this.rest('concrete', px, y + s * 0.3, pz, s * rr(0.8, 1.4), s, s * rr(0.8, 1.4), g, 0, Q); }
      else { const s = rr(0.5, 1.5), m = rr(0.6, 1.2); Q.setFromEuler(E.set(rr(-0.5, 0.5), yaw, rr(0.1, 0.9), 'YXZ')); this.rest('rod', px, y + 0.12 * s, pz, s, s, s, [0.20 * m, 0.105 * m, 0.06 * m], L.WHITEWASH, Q); }
    }
  }

  /** Завал под лежащими кусками вырос: выносим их на поверхность. */
  float(x, z, r, top) {
    const late = []; this.near(x, z, r, (it) => { const { p } = it; if (Math.abs(p[0] - x) > r || Math.abs(p[2] - z) > r || p[1] > 6) return; const y = top(p[0], p[2]); if (y > 0.05 && p[1] < y - 0.02 && p[1] > y - 2.5) { p[1] = y + Math.min(0.08, it.r); it.rb?.setTranslation({ x: p[0], y: p[1], z: p[2] }, true); late.push(it); } });
    for (const it of late) this.store(it);
  }

  held(it) {
    const { p, r } = it, ray = this.ray; if (p[1] < r + 0.03 && (!this.floor || p[1] < this.floor(p[0], p[2]) + r + 0.03)) return true;
    ray.origin.x = p[0]; ray.origin.y = p[1] + 0.02; ray.origin.z = p[2]; ray.dir.x = 0; ray.dir.y = -1; ray.dir.z = 0;
    return !!this.world.castRay(ray, r + 0.11, true, undefined, undefined, undefined, this.skip);
  }
  /** Лежит ли кусок на чём-нибудь. Если нет — падает дальше. */
  seat(it) {
    if (it.rb || this.held(it)) return true;
    this.rouse(it); it.v[0] = it.v[2] = 0; it.v[1] = -0.2; it.w.set(rr(-3, 3), rr(-3, 3), rr(-3, 3));
    return false;
  }

  /** Обход осевшей мелочи: сразу там, где пропала опора, и понемногу — везде. */
  recheck(dt) {
    const kinds = Object.keys(KINDS), hot = [];
    for (let i = this.zones.length - 1; i >= 0; i--) { const q = this.zones[i]; if ((q.t -= dt) > 0) continue; hot.push(q); q.t = 0.45; if (--q.n <= 0) this.zones.splice(i, 1); }
    let rays = 160; this.calm = hot.length ? 0 : (this.calm ?? 99) + dt;
    for (const q of hot) this.near(q.x, q.z, q.r, (it) => {
      if (rays <= 0 || it.p[1] < 0.06) return; const x = it.p[0] - q.x, y = it.p[1] - q.y, z = it.p[2] - q.z; if (x * x + y * y + z * z < q.r * q.r) { if (it.rb) it.rb.wakeUp(); else { rays--; this.seat(it); } }
    });
    for (let n = this.calm < 12 ? 60 : 12; n > 0; n--) {
      const P = this.pools[kinds[this.scan.k]], it = P.items[this.scan.i++];
      if (this.scan.i >= P.items.length) { this.scan.i = 0; this.scan.k = (this.scan.k + 1) % kinds.length; }
      if (it?.rest) this.seat(it);
    }
  }

  /** Уложить кусок плашмя самой широкой стороной, чуть вразнобой — так кучи не стоят ребром. */
  lay(it) {
    const { P, sx, sy, sz } = it, t = P.flat || P.k === 'piece' ? 0.22 : P.k === 'block' ? 0.1 : 0; if (!t) return;
    const yaw = R1() * 6.283, a = (R1() - 0.5) * t * 2, b = (R1() - 0.5) * t * 2;
    if (P.k === 'piece' && (sx < sy || sz < sy)) { // доска стояла — кладём тонкой осью вверх
      if (sx <= sz) { it.q.setFromEuler(this.e.set(0, yaw, Math.PI / 2 + a, 'YXZ')); } else it.q.setFromEuler(this.e.set(Math.PI / 2 + a, yaw, 0, 'YXZ'));
    } else it.q.setFromEuler(this.e.set(a, yaw, b, 'YXZ'));
  }

  /** Взрыв рядом: осевшую мелочь подбрасывает. */
  unsettle(x, y, z, r, kick = 3) {
    this.near(x, z, r, (it) => {
      const dx = it.p[0] - x, dy = it.p[1] - y, dz = it.p[2] - z, d = Math.hypot(dx, dy, dz) + 0.3; if (d > r) return;
      const s = kick * rr(0.4, 1.5) * (1 - d / r); if (s < 0.25) return;
      this.rouse(it); it.v[0] = (dx / d) * s; it.v[1] = s * 0.8; it.v[2] = (dz / d) * s; it.p[1] += 0.02; it.w.set(rr(-9, 9), rr(-9, 9), rr(-9, 9));
    });
  }

  // ---------------------------------------------------------------- каждый кирпичик
  /** Включить твёрдые тела для крошки. Выключили — все лежат как лежали, просто больше не считаются. */
  setSolid(on) { if (on === this.solid) return; this.solid = on; if (!on) for (const it of [...this.owned.values()]) { const live = !it.rest; this.free(it); if (live) this.launch(it); } }
  /** Дать куску тело. Плоские ошмётки, стекло и то, что мельче спичечного коробка, летают по-старому. */
  embody(it) {
    const { P, p, v, q, w } = it, round = P.k === 'concrete' || P.k === 'brick', f = round ? 0.68 : 0.47, x = it.sx * f, y = it.sy * f, z = it.sz * f, vol = x * y * z * 8;
    if (!(round || P.k === 'block' || P.k === 'piece' || P.k === 'shard') || vol < 3e-5 || this.owned.size >= SOLID.all && !this.retire() || this.awake > SOLID.awake) return false;
    const R = this.R, rb = this.world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(p[0], p[1], p[2]).setRotation(q).setLinvel(v[0], v[1], v[2]).setAngvel({ x: w.x, y: w.y, z: w.z }).setLinearDamping(0.06).setAngularDamping(0.5).setSoftCcdPrediction(0.3));
    const c = this.world.createCollider(R.ColliderDesc.cuboid(x, Math.max(y, 0.006), z).setDensity(P.k === 'piece' ? 600 : 1900).setFriction(0.75).setRestitution(0.06).setCollisionGroups(SOLID.groups), rb);
    it.rb = rb; it.lull = 0; it.hd = c.handle; it.beat = this.beat; it.due = 1e9; it.at = this.clock; this.owned.set(c.handle, it); this.bodies ??= new Map(); this.bodies.set(rb.handle, it); this.awake = (this.awake || 0) + 1; return true;
  }
  /** Отобрать тело: дальше кусок живёт как обычная крошка. */
  free(it) { this.owned.delete(it.hd); this.bodies.delete(it.rb.handle); this.world.removeRigidBody(it.rb); it.rb = null; it.kick = false; }
  /** Тел слишком много: самый далёкий из давно лежащих своё отдаёт, но остаётся на месте. */
  retire() { let best = null, top = -1, n = 24; const c = this.cam; for (const it of this.owned.values()) { if (!it.rest) continue; if (n-- <= 0) break; const d = c ? Math.hypot(it.p[0] - c.x, it.p[2] - c.z) : 0; if (d > top) { top = d; best = it; } } if (!best) return false; this.free(best); return true; }
  /** Движущиеся тела двигают свои куски. Уснуло — кусок улёгся. */
  follow() {
    if (this.kicked?.length) { for (const it of this.kicked) if (it.rb && it.kick) { it.kick = false; it.rb.setLinvel({ x: it.v[0], y: it.v[1], z: it.v[2] }, true); it.rb.setAngvel({ x: it.w.x, y: it.w.y, z: it.w.z }, true); } this.kicked.length = 0; }
    const beat = ++this.beat, now = [], lost = []; this.world.forEachActiveRigidBody((b) => {
      const it = this.bodies.get(b.handle); if (!it) return; it.beat = beat; now.push(it); const t = b.translation(), r = b.rotation(), { p } = it, d = Math.abs(t.x - p[0]) + Math.abs(t.y - p[1]) + Math.abs(t.z - p[2]); p[0] = t.x; p[1] = t.y; p[2] = t.z; it.q.set(r.x, r.y, r.z, r.w); it.v[0] = it.v[1] = it.v[2] = 0; it.w.set(0, 0, 0);
      if (d < 0.0035) { if (++it.lull > 24) { it.lull = 0; b.sleep(); } } else it.lull = 0; // дрожит на месте — хватит, улёгся
      if (t.y < 0 && this.floor && t.y < this.floor(t.x, t.z) - 0.25) lost.push(it); if (it.rest && d > 0.002) { this.unfile(it); it.rest = false; this.live.push(it); this.swap(it.P, it.i, --it.P.calm); } if (!it.rest) { it.at = this.clock; it.end = 0.01; it.due = 1e9; this.store(it); }
    });
    for (const it of lost) { const y = this.floor(it.p[0], it.p[2]) + it.r + 0.02; it.rb.setTranslation({ x: it.p[0], y, z: it.p[2] }, true); it.rb.setLinvel({ x: 0, y: 0, z: 0 }, true); } // провалился сквозь землю
    const done = new Set(); for (const it of this.was || []) if (it.rb && !it.rest && it.beat !== beat) done.add(it); if (done.size) { const A = this.live; let k = 0; for (let i = 0; i < A.length; i++) if (!done.has(A[i])) A[k++] = A[i]; A.length = k; for (const it of done) { if (it.P.lays) { it.sky = this.sky(it.p[0], it.p[1] + 0.25, it.p[2]); this.paint(it); } this.settle(it); } }
    this.was = now; this.awake = now.length;
  }

  get count() { return this.total; }
  clear() {
    for (const it of [...this.owned.values()]) this.free(it); this.was = null; this.awake = 0;
    this.live.length = this.zones.length = this.total = this.flow = 0; this.cells.clear(); this.scan.k = this.scan.i = 0;
    for (const k in KINDS) { const P = this.pools[k]; P.items.length = P.calm = 0; for (const G of P.pages) { G.n = 0; G.im.count = 0; G.moved = 1; } } this.prune();
  }
}
