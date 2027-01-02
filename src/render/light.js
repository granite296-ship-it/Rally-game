// Глобальный свет района. Три запечённые вещи, общие для всех материалов:
//   дальние тени — карта глубины от солнца на весь район; движущиеся тени остаются только вокруг игрока;
//   объём света — сетка поверх района: сколько неба видно из каждой точки и с какой стороны, и сколько солнца туда отражают земля и стены;
//   карта фонарей — ночные пятна света под каждым столбом.
// Считает видеочип, понемногу за кадр. После разрушений перепекается только тронутое.

import * as THREE from 'three';
import { MAP } from '../world/plan.js';
import { MOOD, SUN_DIR, SUN_COLOR, FOG_TO, FOG_OFF, LAMP, SHARE, SNOW, GREEN } from './mood.js';
import { depthMap } from './sky.js';
import { Herd } from './herd.js';

const TALL = 56, ROOF = 95, DEEP = 8; // выше крыш света считать незачем; камера сверху висит на ROOF метрах и видит до −DEEP
const [HX, HZ] = MAP.half, EDGE = 46, BOX = [-HX - EDGE, -HZ - EDGE, (HX + EDGE) * 2, (HZ + EDGE) * 2]; // x0, z0, ширина, глубина
/** Качество: res — тексели дальних теней в ширину, cell — клетка объёма, м; ny — слоёв в высоту; rays — лучей из клетки. */
export const GLOW = [{ res: 1024, cell: 0, ny: 2, rays: 0 }, { res: 2048, cell: HX > 300 ? 7 : 4, ny: 10, rays: 28 }, { res: 3072, cell: HX > 300 ? 5 : 2.6, ny: 12, rays: 40 }, { res: 4096, cell: HX > 300 ? 4 : 2, ny: 14, rays: 56 }];
export const LIT = 3; // слой, который видит верхняя камера: дома и завалы, без деревьев и машин

const dot = (data, w, h, d) => { const t = d ? new THREE.Data3DTexture(data, w, h, d) : new THREE.DataTexture(data, w, h); t.format = d ? THREE.RGBAFormat : THREE.RedFormat; t.type = d ? THREE.HalfFloatType : THREE.UnsignedByteType; t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true; return t; };

/** Общие для всех материалов числа. */
export const GI = {
  uGI: { value: null }, uGIb: { value: new THREE.Vector4(BOX[0], BOX[1], 1 / BOX[2], 1 / BOX[3]) }, uGIn: { value: new THREE.Vector4(1 / TALL, 2, 1, 3) }, // 1/высота, слоёв, сила отражённого солнца, отступ от стены
  uSkyM: { value: new THREE.Vector3(0.5, 0.5, 0.5) }, uFar: { value: null }, uFarM: { value: new THREE.Matrix4() }, uFarK: { value: new THREE.Vector4(0, 0.3, 0.0004, 1.5) }, // включены ли, отступ по нормали, по глубине, размытие в текселях
  uFarT: { value: new THREE.Vector2(1, 1) }, uPool: { value: null }, uPoolC: { value: new THREE.Vector3() }, uFogTo: FOG_TO, uFogOff: FOG_OFF, uFogL: { value: SUN_DIR }, uFogH: { value: 70 },
  uSmk: { value: Array.from({ length: 12 }, () => new THREE.Vector4(0, -99, 0, 1)) }, uSmkK: { value: new Float32Array(12) }, uSmkN: { value: 0 }, uSmkL: { value: SUN_DIR }, uSmkT: { value: 0 }, // клубы дыма, от которых падает тень: центр, радиус, густота
};

// ---------------------------------------------------------------- как этим светит любой материал
const C = THREE.ShaderChunk, put = (name, a, b) => { if (!C[name].includes(a)) throw new Error(`${name}: three сменил шейдер`); C[name] = C[name].replace(a, b); };
C.lights_pars_begin += /* glsl */`
#ifndef GI_PARS
#define GI_PARS
uniform highp sampler3D uGI; uniform vec4 uGIb, uGIn; uniform vec3 uSkyM, uPoolC; uniform sampler2D uPool;
/** b — сколько света несут окрестные стены и земля; s — видимое небо: доля и сторона. */
void giAt(vec3 p, out vec3 b, out vec4 s) {
  vec2 u = clamp((p.xz - uGIb.xy)*uGIb.zw, 0., 1.); float h = sqrt(clamp(p.y*uGIn.x, 0., 1.))*(uGIn.y - 1.) + .5;
  b = texture(uGI, vec3(u, h/(2.*uGIn.y))).rgb; s = texture(uGI, vec3(u, (h + uGIn.y)/(2.*uGIn.y)));
}
#endif
`;
// Мягкий край тени без зерна: пять постоянных проб вместо случайно повёрнутых — точки на экране телефона были видны
{
  const from = 'float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;', T = [[0, 0], [0.56, 0.22], [-0.22, 0.56], [-0.56, -0.22], [0.22, -0.56]]; put('shadowmap_pars_fragment', from, '');
  T.forEach(([x, y], i) => put('shadowmap_pars_fragment', `vogelDiskSample( ${i}, 5, phi )`, `vec2( ${x.toFixed(2)}, ${y.toFixed(2)} )`));
}
C.shadowmap_pars_fragment += /* glsl */`
uniform vec4 uSmk[12]; uniform float uSmkK[12], uSmkT; uniform vec3 uSmkL; uniform int uSmkN;
/** Тень дыма считается без карты теней: луч к солнцу проходит сквозь клубы, и чем толще слой, тем темнее. */
float smokeShade(vec3 p) {
  if (uSmkN == 0) return 1.; float tau = 0., w = .82 + .26*sin(p.x*.9 + p.y*.6 + uSmkT)*sin(p.z*.8 - p.y*.5 - uSmkT*.8) + .14*sin(p.x*2.3 - uSmkT*1.4 + p.y)*sin(p.z*2.1 + uSmkT);
  for (int i = 0; i < 12; i++) { if (i >= uSmkN) break; vec3 d = uSmk[i].xyz - p; float a = dot(d, uSmkL), q = (dot(d, d) - a*a)/(uSmk[i].w*uSmk[i].w)*w; if (q < 1. && a > -uSmk[i].w) { q = 1. - q; tau += uSmkK[i]*q*sqrt(q)*clamp(.5 + .5*a/uSmk[i].w, 0., 1.); } }
  return .13 + .87*exp(-tau);
}
#ifdef USE_SHADOWMAP
uniform highp sampler2DShadow uFar; uniform mat4 uFarM; uniform vec4 uFarK; uniform vec2 uFarT;
float sunFar(vec3 wp, vec3 wn) {
  vec3 c = (uFarM*vec4(wp + wn*uFarK.y, 1.)).xyz; c.z -= uFarK.z; if (any(lessThan(c.xy, vec2(0.))) || any(greaterThan(c.xy, vec2(1.))) || c.z > 1.) return 1.;
  vec2 r = uFarT*uFarK.w; return .25*(texture(uFar, vec3(c.xy + vec2(.38, .14)*r, c.z)) + texture(uFar, vec3(c.xy + vec2(-.14, .38)*r, c.z)) + texture(uFar, vec3(c.xy + vec2(-.38, -.14)*r, c.z)) + texture(uFar, vec3(c.xy + vec2(.14, -.38)*r, c.z)));
}
/** Вблизи живая тень, за её краем — запечённая. */
float sunBoth(float near, vec3 sc, vec3 wp, vec3 wn) { if (uFarK.x < .5) return near; vec2 e = abs(sc.xy - .5)*2.; float f = smoothstep(.84, .97, max(e.x, e.y)); return f > 0. ? mix(near, sunFar(wp, wn), f) : near; }
#endif
`;
put('lights_fragment_begin', 'directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;',
  'directLight.color *= ( directLight.visible && receiveShadow ) ? sunBoth( getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ), vDirectionalShadowCoord[ i ].xyz, cameraPosition - vViewPosition*mat3( viewMatrix ), geometryNormal*mat3( viewMatrix ) )*smokeShade( cameraPosition - vViewPosition*mat3( viewMatrix ) ) : 1.0;');
// выключенный огонь и фонарик не считаем вовсе: раньше каждая погашенная лампа стоила как горящая
C.lights_fragment_begin = C.lights_fragment_begin.split('#if ( NUM_DIR_LIGHTS > 0 )').map((s, i) => (i ? s : s.replaceAll('RE_Direct( directLight,', 'if ( directLight.visible ) RE_Direct( directLight,'))).join('#if ( NUM_DIR_LIGHTS > 0 )');
// пятно фонарика: яркая середина, тусклый край и кольцо от отражателя
put('lights_pars_begin', 'float spotAttenuation = getSpotAttenuation( spotLight.coneCos, spotLight.penumbraCos, angleCos );', 'float spotAttenuation = getSpotAttenuation( spotLight.coneCos, spotLight.penumbraCos, angleCos ), spotQ = clamp( ( 1. - angleCos )/( 1. - spotLight.coneCos ), 0., 1. ); spotAttenuation *= .30 + 1.1*exp( -spotQ*9. ) + .16*exp( -pow( ( spotQ - .62 )*9., 2. ) );');
// GI_ROOM — сколько неба доходит в эту точку дома: внутри небо видно только через окна, поэтому свет там другой
C.lights_fragment_maps += /* glsl */`
#if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_PMREM ) && defined( RE_IndirectDiffuse )
{
  mat3 giV = mat3(viewMatrix); vec3 giP = cameraPosition - vViewPosition*giV, giN = normalize(geometryNormal*giV), giB; vec4 giS; giAt(giP + giN*uGIn.w, giB, giS); giB *= uGIn.z;
  float sky = clamp(giS.x + .667*dot(giS.yzw, giN), 0., 1.), up = .5 + .5*giN.y;
  vec3 E = iblIrradiance*clamp(sky/max(up, .06), 0., 1.15) + PI*giB*(1. - sky);
  E += uPoolC*texture(uPool, (giP.xz - uGIb.xy)*uGIb.zw).r*exp(-max(giP.y, 0.)*.28)*(.35 + .65*max(giN.y, 0.));
  #ifdef GI_ROOM
    float giI = 1. - smoothstep(.70, .96, GI_ROOM); E = mix(E*min(1., GI_ROOM*1.08), GI_ROOM*PI*(.45*giB + .55*uSkyM*min(1., 2.*giS.x))*(1. + .12*giN.y), giI);
  #endif
  iblIrradiance = E;
  #ifdef RE_IndirectSpecular
    vec3 giR = reflect(-geometryViewDir, geometryNormal)*giV; float vr = smoothstep(.22, .72, giS.x + dot(giS.yzw, giR)); radiance = mix(giB, radiance, vr);
    #ifdef USE_CLEARCOAT
      clearcoatRadiance = mix(giB, clearcoatRadiance, vr);
    #endif
  #endif
}
#endif
`;
// дымка: светлее и теплее к солнцу, реже с высотой
C.fog_pars_vertex = '#ifdef USE_FOG\n varying vec3 vFogP;\n#endif'; C.fog_vertex = '#ifdef USE_FOG\n vFogP = mvPosition.xyz;\n#endif';
C.fog_pars_fragment = '#ifdef USE_FOG\n uniform vec3 fogColor, uFogTo, uFogOff, uFogL; varying vec3 vFogP; uniform float fogDensity, uFogH;\n#endif';
C.fog_fragment = /* glsl */`
#ifdef USE_FOG
{
  vec3 fd = vFogP*mat3(viewMatrix); float fl = length(fd); float fh = exp(-max(0., cameraPosition.y + fd.y*.5)/uFogH), fg = 1. - exp(-fogDensity*fogDensity*fl*fl*fh);
  float fw = .5 + .5*dot(normalize(fd.xz + 1e-5), normalize(uFogL.xz)); gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor*mix(uFogOff, uFogTo, fw*fw*fw), fg);
}
#endif
`;
// Числа попадают в каждый материал сами: через общее свойство класса, а не правкой каждого места, где материал создают
{
  const base = function (sh) { Object.assign(sh.uniforms, GI); }, M = THREE.Material.prototype, noop = M.onBeforeCompile;
  Object.defineProperty(M, 'onBeforeCompile', { configurable: true, get() { return this._wrap || base; }, set(f) { const own = f === noop || f === base ? null : f; this._own = own; this._wrap = own && ((sh, r) => { Object.assign(sh.uniforms, GI); own.call(this, sh, r); }); } });
  M.customProgramCacheKey = function () { return (this._own || noop).toString(); };
}

// ---------------------------------------------------------------- счёт объёма
const VERT = 'in vec3 position; out vec2 vU; void main(){ vU=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }';
const MARCH = /* glsl */`
precision highp float; precision highp sampler3D; precision highp sampler2DShadow; in vec2 vU; out vec4 o;
uniform sampler2D uTop, uPool; uniform sampler2DShadow uFar; uniform sampler3D uGI; uniform mat4 uFarM; uniform vec4 uGIb, uGIn; uniform vec3 uSkyM, uSunE, uSunL, uGnd, uWall, uLid, uPoolC, uWin; uniform vec2 uCell; uniform float uY, uPart, uTurn; uniform int uRays;
float H(vec2 p){ vec2 u=(p-uGIb.xy)*uGIb.zw; if(any(lessThan(u,vec2(0.)))||any(greaterThan(u,vec2(1.)))) return -1.; return ${ROOF.toFixed(1)}-texture(uTop,vec2(u.x,1.-u.y)).r*${(ROOF + DEEP).toFixed(1)}; }
float sun(vec3 p){ vec3 c=(uFarM*vec4(p,1.)).xyz; if(any(lessThan(c,vec3(0.)))||any(greaterThan(c,vec3(1.)))) return 1.; return texture(uFar,vec3(c.xy,c.z-.0006)); }
void was(vec3 p, out vec3 b, out vec4 s){ vec2 u=clamp((p.xz-uGIb.xy)*uGIb.zw,0.,1.); float h=sqrt(clamp(p.y*uGIn.x,0.,1.))*(uGIn.y-1.)+.5; b=texture(uGI,vec3(u,h/(2.*uGIn.y))).rgb; s=texture(uGI,vec3(u,(h+uGIn.y)/(2.*uGIn.y))); }
void main(){
  vec3 p=vec3(uGIb.xy+vU/uGIb.zw,uY).xzy;
  if(H(p.xz)>p.y-.1){ // клетка внутри дома: берём свет ближайшей точки снаружи, чтобы стены не темнели от соседства с пустотой
    bool ok=false; for(int r=1;r<4&&!ok;r++) for(int i=0;i<8;i++){ float a=float(i)*.7854+float(r)*.4; vec2 q=p.xz+vec2(cos(a),sin(a))*uCell*.75*float(r); if(H(q)<p.y-.1){ p.xz=q; ok=true; break; } } if(!ok) p.y=H(p.xz)+.6; }
  float vis=0., hit=0.; vec3 dir=vec3(0.), sum=vec3(0.);
  for(int i=0;i<uRays;i++){
    float y=1.-2.*(float(i)+.5)/float(uRays), a=float(i)*2.39996+uTurn, r=sqrt(1.-y*y); vec3 d=vec3(cos(a)*r,y,sin(a)*r), q; float tg=d.y<0.?max(0.,p.y)/-d.y:1e5, t=.9, top=-9.; bool wall=false;
    for(int k=0;k<15;k++){ if(t>min(tg,130.)) break; q=p+d*t; if(q.y>${TALL.toFixed(1)}) break; top=H(q.xz); if(top>q.y){ wall=true; break; } t*=1.36; }
    if(!wall&&d.y>=0.){ vis+=1.; dir+=d; continue; }
    vec3 n, al, e; if(wall){ bool lid=q.y>top-1.2; n=lid?vec3(0.,1.,0.):normalize(vec3(-d.x,0.,-d.z)); al=lid?uLid:uWall; q-=d*min(t*.28,1.6); } else { q=p+d*min(tg,150.); q.y=.05; n=vec3(0.,1.,0.); al=uGnd; }
    vec3 b; vec4 s; was(q+n*1.5,b,s); float sk=clamp(s.x+.667*dot(s.yzw,n),0.,1.);
    e=uSunE*max(0.,dot(n,uSunL))*sun(q+n*.6)+3.14159*(uSkyM*sk+b*(1.-sk)); if(!wall) e+=uPoolC*texture(uPool,(q.xz-uGIb.xy)*uGIb.zw).r;
    sum+=al*e*.31831+(wall?uWin:vec3(0.)); hit+=1.;
  }
  float N=float(uRays); o=uPart<.5?vec4(sum/max(1.,hit),sun(p)):vec4(vis/N,dir*3./N);
}`;

export class Glow {
  constructor(g) {
    this.g = g; this.r = g.renderer; this.level = -1; this.todo = []; this.rect = null; this.wait = 0; this.step = null; this.taken = new Set();
    const L = this.light = new THREE.DirectionalLight(0xffffff, 1); L.castShadow = true; L.shadow.camera.layers.mask = 0b11; L.shadow.autoUpdate = true;
    const T = this.over = new THREE.DirectionalLight(0xffffff, 1); T.castShadow = true; T.shadow.camera.layers.mask = 1 << LIT; T.shadow.camera.up.set(0, 0, -1);
    // three рисует тени только посреди кадра, поэтому заводим крошечную сцену, и карты печём из неё
    this.stage = new THREE.Scene(); this.lens = new THREE.Camera(); this.hook = new THREE.Mesh(new THREE.PlaneGeometry(0, 0), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })); this.hook.frustumCulled = false; this.stage.add(this.hook); this.nil = new THREE.WebGLRenderTarget(1, 1);
    this.P = 1024; this.pool = new Uint8Array(this.P * this.P); GI.uPool.value = dot(this.pool, this.P, this.P);
    this.mat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: MARCH, depthTest: false, depthWrite: false, blending: THREE.NoBlending, uniforms: { uTop: { value: null }, uPool: GI.uPool, uFar: GI.uFar, uGI: { value: null }, uFarM: GI.uFarM, uGIb: GI.uGIb, uGIn: GI.uGIn, uSkyM: GI.uSkyM, uSunE: { value: new THREE.Vector3() }, uSunL: { value: SUN_DIR }, uGnd: { value: new THREE.Vector3() }, uWall: { value: new THREE.Vector3() }, uLid: { value: new THREE.Vector3() }, uPoolC: GI.uPoolC, uWin: { value: new THREE.Vector3() }, uCell: { value: new THREE.Vector2() }, uY: { value: 0 }, uPart: { value: 0 }, uTurn: { value: 0 }, uRays: { value: 32 } } });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat); this.quad.frustumCulled = false; this.flat = new THREE.Scene(); this.flat.add(this.quad); this.blank();
  }

  /** Пока объём не посчитан: открытое поле. Свет верный, но без соседних домов. */
  blank() {
    const v = new Float32Array(32), h = new Uint16Array(32); for (let i = 0; i < 4; i++) { v.set([0.1, 0.1, 0.1, 1], i * 4); v.set([0.5, 0, 0.75, 0], 16 + i * 4); } for (let i = 0; i < 32; i++) h[i] = THREE.DataUtils.toHalfFloat(v[i]);
    this.none ??= (() => { const t = dot(h, 1, 2, 4); t.wrapR = THREE.ClampToEdgeWrapping; return t; })(); this.noneData = h; if (!this.vol) { GI.uGI.value = this.none; GI.uGIn.value.y = 2; }
  }

  /** level — строка GLOW. Звать при смене качества и после потери контекста. */
  setLevel(level, fresh = false) {
    if (this.level === level && !fresh) return; this.level = level; const q = this.q = GLOW[level], { r } = this;
    for (const t of this.vols || []) t.dispose(); this.vols = null; this.vol = null; GI.uGI.value = this.none; GI.uGIn.value.y = 2; this.todo.length = 0; this.step = null;
    this.topMap ??= 0; if (!this.topMap || fresh) { this.topMap = depthMap(BOX[2] > 500 ? 1024 : 768, BOX[3] > 500 ? 1024 : 768, r, 'top', false, true); this.over.shadow.map = this.topMap; this.over.shadow.mapSize.set(this.topMap.width, this.topMap.height); this.mat.uniforms.uTop.value = this.topMap.depthTexture; }
    if (q.cell) {
      const nx = Math.round(BOX[2] / q.cell / 4) * 4, nz = Math.round(BOX[3] / q.cell / 4) * 4; this.n = [nx, nz, q.ny];
      this.vols = [0, 1].map(() => { const t = new THREE.WebGL3DRenderTarget(nx, nz, q.ny * 2, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }); t.texture.wrapR = THREE.ClampToEdgeWrapping; t.texture.generateMipmaps = false; return t; });
      this.mat.uniforms.uRays.value = q.rays; this.mat.uniforms.uCell.value.set(BOX[2] / nx, BOX[3] / nz);
    }
    GI.uGIn.value.w = q.cell ? Math.min(3, q.cell * 0.7) : 0; this.farKey = null;
  }

  // ------------------------------------------------------------ карты глубины
  /** Нарисовать карту теней light всей сценой. rect — только кусок [u0, v0, u1, v1]. */
  shoot(light, full, rect) {
    const { r, g } = this, S = light.shadow, cam = S.camera, sm = r.shadowMap, was = sm.needsUpdate, map = S.map, [l, rt, t, b] = full, vp = S._viewports[0];
    if (rect) { const [u0, v0, u1, v1] = rect, w = map.width, h = map.height; cam.left = l + (rt - l) * u0; cam.right = l + (rt - l) * u1; cam.bottom = b + (t - b) * v0; cam.top = b + (t - b) * v1; vp.set(u0, v0, u1 - u0, v1 - v0); map.scissorTest = true; map.scissor.set(u0 * w, v0 * h, (u1 - u0) * w, (v1 - v0) * h); }
    else { cam.left = l; cam.right = rt; cam.top = t; cam.bottom = b; vp.set(0, 0, 1, 1); map.scissorTest = false; }
    cam.updateProjectionMatrix(); this.hook.onBeforeRender = () => { sm.needsUpdate = true; sm.render([light], g.scene, g.camera); }; const old = r.getRenderTarget(), auto = r.autoClear; r.autoClear = false; r.setRenderTarget(this.nil); r.render(this.stage, this.lens); r.setRenderTarget(old); r.autoClear = auto; this.hook.onBeforeRender = () => {}; sm.needsUpdate = was;
  }

  /** Камера солнца на весь район. Меняется только вместе с временем суток. */
  aim() {
    const key = `${MOOD.season}${MOOD.time}${this.level}`; if (key === this.farKey) return; this.farKey = key; const L = this.light, S = L.shadow, cam = S.camera, cx = BOX[0] + BOX[2] / 2, cz = BOX[1] + BOX[3] / 2, D = 700;
    L.target.position.set(cx, 0, cz); L.position.copy(L.target.position).addScaledVector(SUN_DIR, D); L.updateMatrixWorld(); L.target.updateMatrixWorld(); cam.position.copy(L.position); cam.lookAt(L.target.position); cam.updateMatrixWorld(); cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
    const v = new THREE.Vector3(), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const x of [0, 1]) for (const z of [0, 1]) for (const y of [-3, TALL]) { v.set(BOX[0] + x * BOX[2], y, BOX[1] + z * BOX[3]).applyMatrix4(cam.matrixWorldInverse); v.toArray().forEach((q, i) => { lo[i] = Math.min(lo[i], q); hi[i] = Math.max(hi[i], q); }); }
    this.full = [lo[0], hi[0], hi[1], lo[1]]; cam.near = Math.max(1, -hi[2] - 120); cam.far = -lo[2] + 5; const W = this.q.res, H = Math.min(4096, Math.max(256, Math.round((W * (hi[1] - lo[1])) / (hi[0] - lo[0]) / 64) * 64));
    if (!S.map || S.map.width !== W || S.map.height !== H) { S.map?.dispose(); S.map = depthMap(W, H, this.r, 'far', true); S.mapSize.set(W, H); GI.uFar.value = S.map.depthTexture; }
    const px = (hi[0] - lo[0]) / W; GI.uFarT.value.set(1 / W, 1 / H); GI.uFarK.value.set(1, 0.12 + px * 1.1, (0.10 + px * 0.5) / (cam.far - cam.near), 1.1);
    cam.left = lo[0]; cam.right = hi[0]; cam.top = hi[1]; cam.bottom = lo[1]; cam.updateProjectionMatrix(); GI.uFarM.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
    const T = this.over, tc = T.shadow.camera; T.position.set(cx, ROOF, cz); T.target.position.set(cx, 0, cz); T.updateMatrixWorld(); T.target.updateMatrixWorld(); tc.near = 0; tc.far = ROOF + DEEP; this.lid = [-BOX[2] / 2, BOX[2] / 2, BOX[3] / 2, -BOX[3] / 2];
  }

  /** Перепечь тени. area — [x0, z0, x1, z1] тронутого места; без него весь район. */
  bake(area) {
    this.aim(); const { city } = this.g, keep = []; for (const q of city?.sites || []) if (q.stand) { keep.push(q.stand.dark, q.stand.dark.visible); q.stand.dark.visible = q.stand.own; }
    Herd.freeze(area); let rect = null, top = null;
    if (area) {
      const v = new THREE.Vector3(), a = [1, 1, 0, 0]; for (const x of [area[0], area[2]]) for (const z of [area[1], area[3]]) for (const y of [-2, TALL]) { v.set(x, y, z).applyMatrix4(GI.uFarM.value); a[0] = Math.min(a[0], v.x); a[1] = Math.min(a[1], v.y); a[2] = Math.max(a[2], v.x); a[3] = Math.max(a[3], v.y); }
      const snap = (q, m) => { const s = [Math.floor(q[0] * m.width), Math.floor(q[1] * m.height), Math.ceil(q[2] * m.width), Math.ceil(q[3] * m.height)]; return [Math.max(0, s[0]) / m.width, Math.max(0, s[1]) / m.height, Math.min(m.width, s[2]) / m.width, Math.min(m.height, s[3]) / m.height]; };
      rect = snap(a, this.light.shadow.map); const u = (x) => (x - BOX[0]) / BOX[2], w = (z) => 1 - (z - BOX[1]) / BOX[3]; top = snap([u(area[0]), w(area[3]), u(area[2]), w(area[1])], this.topMap); if (rect[2] <= rect[0] || rect[3] <= rect[1]) rect = top = undefined;
    }
    if (rect !== undefined) { this.shoot(this.light, this.full, rect); if (top && (top[2] <= top[0] || top[3] <= top[1])) top = undefined; if (top !== undefined) this.shoot(this.over, this.lid, top); }
    for (let i = 0; i < keep.length; i += 2) keep[i].visible = keep[i + 1];
  }

  // ------------------------------------------------------------ фонари
  /** Пятна света на земле. skip — фонари, которые сейчас светят по-настоящему. */
  lamps(list) {
    const { P, pool: A } = this; A.fill(0); const kx = P / BOX[2], kz = P / BOX[3], R = 21;
    for (const [x, y, z] of list) { const cx = (x - BOX[0]) * kx, cz = (z - BOX[1]) * kz, rx = R * kx, rz = R * kz, h = y - 0.3;
      for (let j = Math.max(0, Math.floor(cz - rz)); j <= Math.min(P - 1, cz + rz); j++) for (let i = Math.max(0, Math.floor(cx - rx)); i <= Math.min(P - 1, cx + rx); i++) { const dx = (i + 0.5 - cx) / kx, dz = (j + 0.5 - cz) / kz, d2 = dx * dx + dz * dz; if (d2 > R * R) continue; const l2 = d2 + h * h, w = Math.max(0, 1 - d2 / (R * R)), e = (h / Math.sqrt(l2)) * (h * h / l2) * w * w, o = j * P + i; A[o] = Math.min(255, A[o] + e * 215); } }
    GI.uPool.value.needsUpdate = true;
  }

  // ------------------------------------------------------------ очередь
  /** Сцена сменила свет: всё заново. now — досчитать сразу, за экраном загрузки. */
  refresh(now = false) {
    const M = MOOD, m = this.mat.uniforms, sn = SNOW.value, gr = GREEN.value, k = M.k * (1 - sn * 0.12); this.aim();
    GI.uSkyM.value.set(...M.mean); m.uSunE.value.set(SUN_COLOR.r, SUN_COLOR.g, SUN_COLOR.b).multiplyScalar(k); m.uGnd.value.set(0.17 + 0.52 * sn - 0.05 * gr, 0.155 + 0.55 * sn + 0.01 * gr, 0.125 + 0.61 * sn - 0.065 * gr); m.uWall.value.set(0.40, 0.375, 0.335); m.uLid.value.set(0.14 + 0.6 * sn, 0.14 + 0.62 * sn, 0.135 + 0.66 * sn);
    this.glint();
    const B = this.noneData, sky = M.mean, E = k * SUN_DIR.y; for (let i = 0; i < 2; i++) for (let c = 0; c < 3; c++) B[i * 4 + c] = THREE.DataUtils.toHalfFloat(m.uGnd.value.getComponent(c) * ((E * [SUN_COLOR.r, SUN_COLOR.g, SUN_COLOR.b][c]) / Math.PI + sky[c])); this.none.needsUpdate = true;
    this.bake(); this.march(2, now);
  }
  /** Здесь что-то рухнуло: как уляжется — перепечём этот кусок. */
  /** Сила фонарей и окон. */
  glint() { GI.uPoolC.value.set(1, 0.72, 0.40).multiplyScalar(3.4 * LAMP.value); this.mat.uniforms.uWin.value.set(1, 0.72, 0.42).multiplyScalar(0.05 * LAMP.value * SHARE.value); }
  touch(x, z, r) { const a = this.rect ??= [1e9, 1e9, -1e9, -1e9]; a[0] = Math.min(a[0], x - r); a[1] = Math.min(a[1], z - r); a[2] = Math.max(a[2], x + r); a[3] = Math.max(a[3], z + r); this.wait = 1.1; }
  /** Посчитать объём n раз подряд: каждый следующий проход добавляет ещё одно отражение. */
  march(n, now) { if (!this.vols) return; this.step = { k: 0, n }; if (now) while (this.step) this.layer(); }

  layer() {
    const s = this.step, [, , ny] = this.n, { r } = this, m = this.mat.uniforms, dst = this.vols[this.vol === this.vols[0] ? 1 : 0], k = s.k % ny, part = s.k >= ny ? 1 : 0; m.uGI.value = GI.uGI.value; m.uTurn.value = 0;
    m.uY.value = Math.max(0.35, TALL * (k / (ny - 1)) ** 2); m.uPart.value = part; const old = r.getRenderTarget(); r.setRenderTarget(dst, s.k); r.render(this.flat, this.lens); r.setRenderTarget(old);
    if (++s.k < ny * 2) return; this.vol = dst; GI.uGI.value = dst.texture; GI.uGIn.value.y = ny; s.k = 0; if (--s.n <= 0) this.step = null;
  }

  /** Раз в кадр, до отрисовки. dt — секунды; calm — ничего крупного сейчас не падает. */
  update(dt, calm) {
    GI.uGIn.value.z = this.g.sun.intensity / MOOD.k; if (this.rect && (this.wait -= dt * (calm ? 1 : 0.25)) <= 0) { const a = this.rect; this.rect = null; this.bake(a); this.march(1); }
    if (this.step) { this.layer(); if (this.step) this.layer(); }
  }
}
