// Небо: градиент атмосферы + облака, один раз запекается в кубмапу (фон) и PMREM (рассеянный свет).

import * as THREE from 'three';

export const SUN_DIR = new THREE.Vector3(-0.60, 0.44, 0.67).normalize();
export const SUN_COLOR = new THREE.Color(1.0, 0.80, 0.58);
export const FOG_COLOR = new THREE.Color(0.60, 0.625, 0.64);

const FRAG = /* glsl */`
varying vec3 vDir; uniform vec3 uSun; uniform float uDisc;
float h(vec2 p){ vec3 p3=fract(vec3(p.xyx)*.1031); p3+=dot(p3,p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float s=0.,a=.5; mat2 m=mat2(1.6,1.2,-1.2,1.6); for(int i=0;i<7;i++){ s+=a*n(p); p=m*p; a*=.5; } return s; }
float dens(vec2 p){ vec2 w=vec2(fbm(p*.7+3.),fbm(p*.7+9.)); float d=fbm(p*1.1+w*1.4); return smoothstep(.44,.80,d); }
void main(){
  vec3 d=normalize(vDir); float y=max(d.y,0.); float s=max(dot(d,uSun),0.);
  vec3 zen=vec3(.115,.235,.47), hor=vec3(.66,.70,.74);
  vec3 c=mix(hor,zen,pow(1.-pow(1.-y,2.6),.75));
  c+=vec3(1.,.58,.28)*(pow(s,6.)*.28+pow(s,40.)*.5)*(1.-y*.5);
  c+=vec3(1.,.72,.45)*pow(max(1.-y*3.2,0.),3.)*pow(s*.5+.5,3.)*.35;
  if(d.y>0.){
    vec2 p=d.xz/(d.y+.14)*1.15; float a=dens(p); vec2 ld=normalize(uSun.xz)*.16;
    float sh=dens(p+ld)*.6+dens(p+ld*2.3)*.4; float lit=exp(-sh*1.9);
    vec3 cl=mix(vec3(.42,.45,.52),vec3(1.28,1.10,.92),lit)+vec3(1.,.7,.4)*pow(s,10.)*(1.-a)*1.4;
    cl=mix(cl,hor*1.02,smoothstep(.34,.03,d.y));
    c=mix(c,cl,a*smoothstep(.0,.16,d.y)*.94);
    c+=uDisc*(1.-a*.9)*vec3(1.,.83,.6)*(smoothstep(.99975,.9999,dot(d,uSun))*60.+pow(s,900.)*3.);
  } else c=mix(hor,vec3(.22,.21,.18),smoothstep(0.,-.12,d.y));
  gl_FragColor=vec4(c,1.);
}`;

/** Запечь небо. Повторно — после потери графического контекста. */
export function bakeSky(renderer, scene, size = 1024) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false, toneMapped: false,
    uniforms: { uSun: { value: SUN_DIR }, uDisc: { value: 0 } },
    vertexShader: 'varying vec3 vDir; void main(){ vDir=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: FRAG,
  });
  const box = new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), mat), s = new THREE.Scene();
  s.add(box);
  const shot = (px, mips) => {
    const rt = new THREE.WebGLCubeRenderTarget(px, { type: THREE.HalfFloatType, generateMipmaps: mips, minFilter: mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter });
    new THREE.CubeCamera(0.1, 50, rt).update(renderer, s);
    return rt;
  };
  const small = shot(256, true);
  const pm = new THREE.PMREMGenerator(renderer);
  const env = pm.fromCubemap(small.texture).texture;
  small.dispose(); pm.dispose();
  mat.uniforms.uDisc.value = 1;
  const big = shot(size, false);
  scene.background = big.texture;
  scene.environment = env;
  scene.environmentIntensity = 0.95;
  scene.fog = new THREE.FogExp2(FOG_COLOR, 0.0042);
  mat.dispose(); box.geometry.dispose();
}

export function createSky(renderer, scene, size) {
  bakeSky(renderer, scene, size);
  const sun = new THREE.DirectionalLight(SUN_COLOR, 5.2);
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
    sun.shadow.map?.dispose();
    // своя карта: цвет не нужен, поэтому он однобайтный — втрое меньше памяти
    const map = sun.shadow.map = new THREE.WebGLRenderTarget(res, res, { format: THREE.RedFormat, type: THREE.UnsignedByteType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    const d = map.depthTexture = new THREE.DepthTexture(res, res, THREE.UnsignedIntType);
    d.name = 'sun.shadowMap'; d.format = THREE.DepthFormat; d.compareFunction = THREE.LessEqualCompare; d.minFilter = d.magFilter = THREE.LinearFilter;
    renderer.initRenderTarget(map);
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
