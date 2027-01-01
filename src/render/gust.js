// Порыв от взрыва: волна бежит по двору, кладёт траву, гнёт деревья и рвёт шторы из окон. Один uniform на все шейдеры.
import * as THREE from 'three';
import { SNOW } from './mood.js';

export const WAVE = { value: new THREE.Vector4(0, 0, 99, 0) }; // x, z центра, секунд с взрыва, сила
export const DUSTY = { value: 0 }; // сколько пыли осело на всём вокруг, 0..1

export const GUST = /* glsl */`uniform vec4 uWave;
  vec2 gust(vec2 p){ vec2 d=p-uWave.xy; float l=length(d)+.01, a=uWave.z-l/95.; return a>0.&&a<5. ? d/l*uWave.w*exp(-a*1.7)*cos(a*(6.+fract(l*.37)*3.))/(1.+l*.05) : vec2(0.); }`;

export function gust(p, k) { const w = WAVE.value, rest = w.w * Math.exp(-w.z * 1.7); if (k > rest) w.set(p.x, p.z, 0, k); }

/** Пыль ложится на верхние грани. Добавляется к любому стандартному материалу. */
export function dusty(mat) {
  const was = mat.onBeforeCompile, key = mat.customProgramCacheKey(); mat.customProgramCacheKey = () => `${key}|dusty`;
  mat.onBeforeCompile = (sh, r) => {
    was?.call(mat, sh, r); sh.uniforms.uDusty = DUSTY; sh.uniforms.uSnow = SNOW;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vUpN, vDp; varying float vOy;').replace('#include <project_vertex>', '#include <project_vertex>\nvUpN=mat3(modelMatrix)*normal; vDp=position; vOy=normal.y;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vUpN, vDp; varying float vOy; uniform float uDusty, uSnow; float gDust;')
      .replace('#include <color_fragment>', '#include <color_fragment>\n{ float q=sin(vDp.x*9.+sin(vDp.z*7.))*sin(vDp.z*11.+vDp.y*5.); gDust=uDusty*(.25+.75*smoothstep(-.1,.8,normalize(vUpN).y))*(.85+.15*q); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.30,.27,.225),gDust*.9); float sn=uSnow*(1.-gDust)*smoothstep(.45,.8,normalize(vUpN).y+q*.12)*step(.35,vOy); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.80,.84,.90),sn); gDust=max(gDust,sn*.9); }')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,.96,gDust); ')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat*=1.-gDust;\n#endif');
  };
  return mat;
}
