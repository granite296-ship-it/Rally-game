// Небо: настоящие снимки (HDRI), ужатые в webp с логарифмической яркостью. Из одного снимка и фон, и рассеянный свет, и отражения.
// Нижней полусферы на снимке нет: что снизу, считает глобальное освещение.

import * as THREE from 'three';
import { MOOD, SUN_DIR, SUN_COLOR, FOG_COLOR, FOG_TO, FOG_OFF } from './mood.js';
export { SUN_DIR, SUN_COLOR, FOG_COLOR };

const LOW = (4 * Math.PI) / 180; // снимок заходит на четыре градуса ниже горизонта
const U = {
  tSky: { value: null }, uTint: { value: new THREE.Vector3(1, 1, 1) }, uAz: { value: 0 }, uLift: { value: new THREE.Vector2(1, 1) }, uSunD: { value: SUN_DIR }, uSunC: { value: new THREE.Vector3() }, uDisc: { value: 0 }, uFogC: { value: FOG_COLOR }, uTo: FOG_TO, uOff: FOG_OFF, uDim: { value: 1 }, uHaze: { value: 16 }, uEnv: { value: 0 },
};
const FRAG = /* glsl */`
precision highp float; varying vec3 vDir; uniform sampler2D tSky; uniform vec3 uTint, uSunD, uSunC, uFogC, uTo, uOff; uniform vec2 uLift; uniform float uHaze, uAz, uDisc, uDim, uEnv;
float h(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
vec3 open(vec2 u){ vec3 e=textureLod(tSky,u,0.).rgb; return (exp2(e*8.3966)-1.)/24.; }
void main(){
  vec3 d=normalize(vDir); float el=asin(clamp(d.y,-1.,1.));
  if(uEnv>.5&&d.y<0.){ gl_FragColor=vec4(0.,0.,0.,1.); return; }
  // солнце в игре стоит чуть не там, где на снимке: небо у горизонта сжимаем, чтобы они совпали
  float q=el<uLift.x?el*uLift.y/uLift.x:uLift.y+(el-uLift.x)*(1.5707963-uLift.y)/(1.5707963-uLift.x); vec2 u=vec2(fract(.5+(atan(d.z,d.x)-uAz)/6.2831853),clamp((1.5707963-q)/(1.5707963+${LOW.toFixed(5)}),.0005,.9995));
  if(uEnv<.5){ vec2 g=u*vec2(4096.,1070.)*.5; u+=(vec2(n(g),n(g+31.7))-.5)*vec2(1.5/4096.,1.5/1070.); } // края облаков рваные, а не размытые
  vec3 c=open(u)*uTint; float s=dot(d,uSunD);
  c+=uSunC*uDisc*(smoothstep(.99988,.99996,s)*34.+pow(max(s,0.),2600.)*3.); // сам диск снимок не сохранил
  float w=.5+.5*dot(normalize(d.xz+1e-5),normalize(uSunD.xz)); vec3 f=uFogC*mix(uOff,uTo,w*w*w);
  c=mix(c,f,d.y<0.?1.:exp(-d.y*uHaze)); gl_FragColor=vec4(c*uDim,1.);
}`;

let dome = null; const cache = new Map();
const material = () => new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, depthTest: true, depthFunc: THREE.LessEqualDepth, toneMapped: false, fog: false, uniforms: U, fragmentShader: FRAG,
  vertexShader: 'varying vec3 vDir; void main(){ vDir=position; vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.); gl_Position=p.xyww; }' });

/** Скачать снимок. Не скачался — останется прежнее небо. */
async function shot(name) {
  if (cache.has(name)) return cache.get(name);
  const r = await fetch(`./sky/${name}.webp`); if (!r.ok) throw new Error(`${name}: ${r.status}`);
  const im = await createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); cache.set(name, im); while (cache.size > 2) { const k = cache.keys().next().value; cache.delete(k); } return im;
}
function upload(im, small) {
  const k = small ? 0.5 : 1; let src = im; if (k < 1) { src = document.createElement('canvas'); src.width = im.width * k; src.height = Math.round(im.height * k); src.getContext('2d').drawImage(im, 0, 0, src.width, src.height); }
  const t = new THREE.Texture(src); t.flipY = false; t.colorSpace = THREE.NoColorSpace; t.generateMipmaps = false; t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping; t.needsUpdate = true; return t;
}

/** Повесить небо под текущее настроение. small — половинный размер для слабых видеочипов. Повторно — и после потери контекста. */
export async function bakeSky(renderer, scene, small = false) {
  const want = MOOD.sky, turn = (bakeSky.turn = (bakeSky.turn || 0) + 1); let im = null;
  try { im = await shot(want); } catch (e) { console.warn('небо', e); }
  if (turn !== bakeSky.turn) return false; // пока качалось, попросили другое
  const was = U.tSky.value; if (im) U.tSky.value = upload(im, small); if (was && was !== U.tSky.value) was.dispose();
  U.uTint.value.set(...MOOD.tint).multiplyScalar(MOOD.lum); U.uAz.value = Math.atan2(SUN_DIR.z, SUN_DIR.x); if (MOOD.sky === 'dusk' || MOOD.sky === 'grey') U.uLift.value.set(1, 1); else U.uLift.value.set(Math.asin(SUN_DIR.y), (MOOD.high * Math.PI) / 180);
  U.uSunC.value.set(SUN_COLOR.r, SUN_COLOR.g, SUN_COLOR.b).multiplyScalar(MOOD.k / 5); U.uHaze.value = MOOD.time === 4 ? 4.5 : MOOD.time === 3 ? 9 : 15; U.uDisc.value = MOOD.sky === 'dusk' ? 0 : MOOD.disc;
  const s = new THREE.Scene(), mat = material(), box = new THREE.Mesh(new THREE.IcosahedronGeometry(10, 3), mat), rt = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); box.frustumCulled = false; s.add(box);
  U.uEnv.value = 1; U.uDim.value = 1; const disc = U.uDisc.value; U.uDisc.value = 0; new THREE.CubeCamera(0.1, 50, rt).update(renderer, s); U.uEnv.value = 0; U.uDisc.value = disc;
  const pm = new THREE.PMREMGenerator(renderer), env = pm.fromCubemap(rt.texture); rt.dispose(); pm.dispose(); mat.dispose(); box.geometry.dispose();
  scene.userData.env?.dispose(); scene.userData.env = env; scene.environment = env.texture; scene.environmentIntensity = 1;
  if (scene.fog) scene.fog.color.copy(FOG_COLOR); else scene.fog = new THREE.FogExp2(FOG_COLOR, MOOD.mist);
  return true;
}
/** Взвесь после тяжёлого взрыва приглушает и небо. */
export const dimSky = (k) => { U.uDim.value = k; };

export function createSky(scene) {
  dome = new THREE.Mesh(new THREE.IcosahedronGeometry(10, 3), material()); dome.name = 'sky'; dome.frustumCulled = false; dome.renderOrder = 1000; dome.matrixAutoUpdate = false; scene.add(dome); // последним из непрозрачных: за домами его не рисуем
  const sun = new THREE.DirectionalLight(SUN_COLOR, MOOD.k);
  sun.castShadow = true;
  sun.shadow.bias = -0.00025; sun.shadow.normalBias = 0.035;
  sun.shadow.radius = 2.2;
  scene.add(sun, sun.target);
  return { sun };
}

/** Держать теневую область вокруг игрока, с привязкой к сетке текселей (чтобы тени не мерцали). */
export function fitSun(sun, focus, half, res, renderer) {
  const cam = sun.shadow.camera;
  if (sun.shadow.mapSize.x !== res || cam.right !== half) {
    sun.shadow.mapSize.set(res, res);
    cam.left = cam.bottom = -half; cam.right = cam.top = half; cam.near = 1; cam.far = 260;
    cam.updateProjectionMatrix();
    sun.shadow.map?.dispose(); sun.shadow.map = depthMap(res, res, renderer, 'sun.shadowMap');
  }
  const step = (half * 2) / res * 64;
  const x = Math.round(focus.x / step) * step, z = Math.round(focus.z / step) * step;
  if (sun.target.position.x === x && sun.target.position.z === z && sun.userData.fit) return false;
  sun.userData.fit = true;
  sun.target.position.set(x, 4, z);
  sun.position.copy(sun.target.position).addScaledVector(SUN_DIR, 120);
  sun.updateMatrixWorld(); sun.target.updateMatrixWorld();
  return true;
}

/** Своя карта глубины: цвет не нужен, поэтому он однобайтный — втрое меньше памяти. plain — без сравнения, чтобы читать саму глубину. */
export function depthMap(w, h, renderer, name, short = false, plain = false) {
  const map = new THREE.WebGLRenderTarget(w, h, { format: THREE.RedFormat, type: THREE.UnsignedByteType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const d = map.depthTexture = new THREE.DepthTexture(w, h, short ? THREE.UnsignedShortType : THREE.UnsignedIntType);
  d.name = name; d.format = THREE.DepthFormat; d.compareFunction = plain ? null : THREE.LessEqualCompare; d.minFilter = d.magFilter = plain ? THREE.NearestFilter : THREE.LinearFilter;
  renderer.initRenderTarget(map); return map;
}
