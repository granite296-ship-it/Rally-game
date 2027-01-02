// Отрисовка здания и его обломков (BatchedMesh постранично) плюс остекление.

import * as THREE from 'three';
import { elementMesh, clusterMesh, boxesMesh, propMesh } from '../destruction/geometry.js';
import { LightVolume } from './LightVolume.js';
import { Batch, EYE, FINE } from './batch.js';
import { clamp } from '../core/math.js';
import { L } from '../world/layers.js';
import { SNOW, LAMP, BOUNCE, SHARE } from './mood.js';
import { DELVE, RELIEF, deepOf } from './relief.js';
import { BURNS, HITS, POCKS, SEARED, SHARD } from './pocks.js';
import { paneMaterial } from './glass.js';

const PARS = /* glsl */`
flat varying vec3 vTint; flat varying float vLayer; flat varying float vKind; flat varying float vChar;
varying float vEdge; varying vec2 vTuv; varying vec3 vRest; varying vec3 vHome; varying vec3 vHn; flat varying vec4 vSpot; varying vec3 vVisP; varying vec3 vWN; varying float vUp;
`;
const FPARS = /* glsl */`
uniform mat4 uHome; uniform highp sampler2DArray uAlbedo; uniform highp sampler2DArray uNormal; uniform vec2 uScale[20];
${DELVE}
vec3 even(vec3 c, vec3 p, float k){ float l=log2(float(textureSize(uAlbedo,0).x)); vec3 m=textureLod(uAlbedo,p,l-3.).rgb, g=textureLod(uAlbedo,vec3(.5,.5,p.z),l).rgb; return c*mix(vec3(1.), clamp(g*g/max(m*m,vec3(.004)),.45,2.2), k); } // снять пятна, по которым виден повтор плитки
uniform highp sampler3D uVis; uniform highp sampler3D uSoot; uniform vec3 uVolMin; uniform vec3 uVisInv; uniform vec3 uSootInv; uniform float uBrick, uRoom, uSnow, uLamp, uLit; uniform sampler2D uSw; uniform vec3 uBounce, uPad; 
vec3 gNrm; float gVis, gSunIn; float gPit; vec3 gGlow;
float h2(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float n2(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y); }
// сколы: отбитые пятна отделки и выбоины от осколков. >0 — внутри, величина растёт от кромки вглубь
${SHARD}
float chips(vec2 u, float a){ // отделка отстаёт крупными лоскутами, вокруг — сколы помельче
  float f=n2(u*1.5)*.55+n2(u*4.7+7.)*.27+n2(u*19.+3.)*.18;
  float q=a<.3?-1.:(a*1.22-.13-f)*.6, m=-1.; vec2 g=u*6.5, c0=floor(g), wp=vec2(0.); bool near=false;
  for(int i=-1;i<=1;i++) for(int j=-1;j<=1;j++){ vec2 c=c0+vec2(i,j); float k=h2(c+11.7); if(k>a*1.5) continue; if(!near){ near=true; wp=rough(g); }
    float r=.06+.26*pow(h2(c+2.7),3.), cr, e=shard(g-c-.2-.6*vec2(h2(c+1.3),h2(c+4.1))+wp*(.05+r*.5),c,r,h2(c+14.2),cr); m=max(m,(1.-e)*r); }
  return max(q, m*.42);
}
${POCKS}${SEARED}`;

const DARK = new THREE.DataTexture(new Uint8Array(1), 1, 1, THREE.RedFormat); DARK.needsUpdate = true;
export const SW = [80, 32]; // выключатели: комнаты по длине × две стороны дома, этажи

/** Общий материал здания: слой текстуры, трещины, сколы, копоть и затенение берутся из атрибутов и объёмов. */
export function makeBuildingMaterial(tex, volume, invMatrix, brick) {
  const mat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, shadowSide: THREE.FrontSide });
  const uni = { uAlbedo: { value: tex.albedo }, uNormal: { value: tex.normal }, uScale: { value: tex.scale }, uInvB: { value: invMatrix }, uBrick: { value: brick ? 1 : 0 }, uRoom: { value: 0.14 }, uPad: { value: new THREE.Vector3() }, uSnow: SNOW, uLamp: LAMP, uLit: SHARE, uSw: { value: DARK }, uBounce: BOUNCE, uRelief: RELIEF, uHits: HITS.at, uHitN: HITS.n, uBurns: BURNS.at, uBurnN: BURNS.n, uHome: { value: invMatrix.clone().invert() }, ...volume.uniforms() };
  mat.userData.uniforms = uni;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uni);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec4 aSurf; attribute vec2 aEdge; uniform mat4 uInvB, uHome;${PARS}`)
      .replace('#include <project_vertex>', /* glsl */`#include <project_vertex>
        vLayer = floor(aSurf.w*255.+.5); vEdge = aEdge.x*2.; vKind = aEdge.y*4.; vTuv = uv; vChar = 0.;
        vTint = aSurf.rgb*aSurf.rgb;
        vRest = position;
        #ifdef USE_BATCHING_COLOR
          vRest += vColor.rgb; vChar = 1. - vColor.a;
        #endif
        mat4 mm = modelMatrix;
        #ifdef USE_BATCHING
          mm = mm * batchingMatrix;
        #endif
        #ifdef USE_INSTANCING
          mm = mm * instanceMatrix;
        #endif
        vWN = mat3(mm) * normal; vUp = normal.y;
        #ifdef SHELL
          vVisP = position + normal*.3; vHome = (mm*vec4(position, 1.)).xyz; vHn = mat3(mm)*normal;
        #else
          vVisP = (uInvB * (mm * vec4(position,1.) + vec4(vWN*.3,0.))).xyz; vHome = vRest.x < -40. ? (mm*vec4(position, 1.)).xyz : (uHome*vec4(vRest, 1.)).xyz; vHn = vRest.x < -40. ? mat3(mm)*normal : mat3(uHome)*normal; // мебель помнит не место в доме, а где стоит сейчас
        #endif
        #ifdef SHELL
          vec3 hp0 = mm[3].xyz;
        #else
          vec3 hp0 = uHome[3].xyz;
        #endif
        { vec3 an = abs(normal); float ax = vRest.x < -40. ? 3. : an.y > an.x && an.y > an.z ? 1. : an.x > an.z ? 0. : 2.; vSpot = vec4(mod(floor(hp0.xz + .5), 61.)*2.3, ax, step(0., normal.x + normal.y + normal.z)); }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${PARS}${FPARS}`)
      .replace('#include <color_fragment>', '')
      .replace('#include <map_fragment>', /* glsl */`
        float lay = vLayer; int li = int(lay + .5); gPit = 0.; gGlow = vec3(0.);
        vec3 macro = texture(uAlbedo, vec3(vRest.xy*.083 + vRest.z*.061, 0.)).rgb;
        float mac = macro.g;                                        // крупная неоднородность ~0.55..0.8
        float fine = texture(uAlbedo, vec3(vTuv*1.7, 1.)).g;        // мелкий шум из текстуры скола
        vec2 dmg = vec2(texture(uSoot, (vRest + (normalize(vHn)*mat3(uHome))*.3 - uVolMin)*uSootInv).r, texture(uSoot, (vRest - uVolMin)*uSootInv).g); // копоть берём из воздуха перед стеной: сгоревшая комната не чернит фасад и соседей; сколы — с самой стены
        vec2 pu = (vSpot.z > 2.5 ? vTuv : vSpot.z > 1.5 ? vRest.xy : vSpot.z > .5 ? vRest.xz : vRest.zy) + vSpot.xy + vSpot.w*23.7; // место на самом доме, а не на панели: одинаковые панели бьёт по-разному
        vec3 tint = vTint; float lip = 1., raw = 0., grime = 0., wool = 0.;
        bool inner = li >= 5 && li <= 8, outer = li == 2 || li == 3 || li == 0, wood = li == 12 || li == 9, skin = li == ${L.SHEET} || li == ${L.METAL}, cloth = li == ${L.FABRIC} || li == ${L.CARPET};
        vec3 hurt = uHitN > 0 ? struck(normalize(vHn), inner || wood || cloth ? uRoom : 1.) : vec3(0.); dmg.g = max(dmg.g, .55*smoothstep(12., 90., hurt.z)); // совсем рядом отделка отлетает пластами
        vec2 fb = uBurnN > 0 ? seared(vHome, normalize(vHn)) : vec2(0.); if (fb.y > .01) { if (!outer && vKind < 2.5) fb *= smoothstep(.03, .2, texture(uVis, (vVisP - uVolMin)*uVisInv).r); dmg.r = max(dmg.r, fb.x*.72); } // целую закрытую комнату огонь не достал
        float web = vKind > 1.1 && vKind < 1.5 ? vEdge : vKind > 3.4 ? 1. : 0., webPx = fwidth(pu.x) + fwidth(pu.y); // насколько кладка растрескалась
        if (web > .3 && li != 3 && li != 4) dmg.g = max(dmg.g, .60*smoothstep(.35, 1., web)); // вокруг пролома отделка облетает лоскутами
        // у кромки излома отделка отбита — видно тело стены
        if (vKind > 3.4 && li != 3 && li != 4 && vEdge < .02 + .34*max(0., n2(pu*3.1)*.6 + n2(pu*11. + 3.)*.4 - .36)) { lay = 4.; li = 4; tint = vec3(.95,.88,.82); grime = 1.; } // под отбитой штукатуркой кладка
        else if (vKind > 2.5 && vKind < 3.4 && vEdge < .012 + .10*max(0., fine - .42)) { lay = 1.; li = 1; tint = vec3(1.); }
        else if (li == 10 && dmg.g > .02 && dmg.g + (n2(pu*.9 + 4.) - .5)*.34 + (n2(pu*4.7) - .5)*.13 + (n2(pu*23.) - .5)*.035 > .27) { // рубероид сорвало: голая стяжка, край рваный, кое-где остались клочья на мастике
          float q = dmg.g + (n2(pu*.9 + 4.) - .5)*.34 + (n2(pu*4.7) - .5)*.13 + (n2(pu*23.) - .5)*.035 - .27, pk = pocks(pu, hurt), tar = smoothstep(.60, .70, n2(pu*2.6 + 11.)*.7 + n2(pu*13.)*.3)*(1. - smoothstep(.1, .5, q));
          raw = .6; lay = pk > .004 ? 1. : 0.; li = int(lay); tint = mix(vec3(.84,.82,.78), vec3(.20,.19,.18), tar*.8); lip = mix(.45, 1., smoothstep(0., .035, q)); grime = .5; if (pk > 0.) gPit = -.02*smoothstep(0., .05, pk); }
        else if ((dmg.g > .015 || hurt.z > .02) && li != 1 && li != 19) {
          float q = skin || cloth || dmg.g < .015 ? -1. : chips(pu, inner ? min(dmg.g, .56) : dmg.g); float pk = pocks(pu, hurt + (skin || cloth ? dmg.g*vec3(0., 3., 22.) : vec3(0.))); q = max(q, pk); float fq = fwidth(q) + 1e-5;
          raw = smoothstep(-fq, fq, q);
          if (raw > .0) {
            lip = mix(1., mix(.50, 1., smoothstep(0., .035, q)), raw);
            gPit = -raw*.022*smoothstep(0., .05, q);
            if (raw > .5) {
              if (wood) tint *= vec3(1.9,1.7,1.4);
              else if (skin) { tint = q > .012 ? vec3(.07) : max(tint, vec3(.5))*1.5; raw = 0.; } // в металле рваная дыра с отогнутым блестящим краем
              else if (cloth) { tint *= q > .01 ? .12 : .4; raw = 0.; } // ткань прожжена
              else if (inner) { // под обоями штукатурка, под ней кирпич или бетон
                float thick = .115 + .17*(n2(pu*2.1 + 3.)-.35) + .05*(fine-.5), deep = step(thick, q); grime = deep > .5 ? 1. : .5;
                float rim = li == 8 || uPad.x < 1. ? 9. : vSpot.z > 1.5 && vSpot.z < 2.5 ? uPad.y - abs(vRest.z) : vSpot.z < .5 ? min(vRest.x, uPad.x - vRest.x) : 9.; // стена наружная: под штукатуркой по голому бетону идёт утеплитель, рваный край торчит из-под неё
                if (rim < uPad.z && deep > .5 && q < thick + .05 + .16*n2(pu*4.3 + 7.) + .05*n2(pu*31.)) wool = smoothstep(0., .03, q - thick)*.35 + .65;
                if (deep > .5) { bool mason = uBrick > .5 && abs(vUp) < .7; lay = mason ? 4. : 1.; tint = mason ? vec3(.95,.88,.82) : vec3(1.); } /* потолок и в кирпичном доме бетонный */ else { lay = 0.; tint = vec3(1.10,1.04,.93); }
                lip *= mix(.6, 1., smoothstep(.0, .012, abs(q - thick)));
              } else { lay = li == 3 || li == 4 ? 19. : li == 0 ? 1. : q < .06 ? 0. : 1.; tint = li == 3 || li == 4 ? mix(li == 3 ? vec3(2.3,2.1,1.9) : vec3(1.8,1.2,1.), vec3(.42,.38,.35), smoothstep(.006, .045, pk)) : vec3(1.); } // свежий излом кирпича светлый, в глубине тень
              li = int(lay);
            }
          } else lip = 1. + .28*(1. - smoothstep(0., .03, -q))*float(inner); // рваный светлый край обоев
        }
        float soot = smoothstep(.10, .85, dmg.r*1.15 + (fine - .5)*.55*step(.02, dmg.r)), singe = 0., ash = 1., bare = 0.;
        if (soot > .0 && (li == 6 || li == 7)) { // обои сгорают: голая закопчённая штукатурка, на ней обугленные клочья, вокруг бурый ожог
          float f = n2(pu*vec2(3.1, 1.2) + 9.)*.52 + n2(pu*vec2(11., 4.3) + 3.)*.30 + n2(pu*37.)*.18, q = min(soot*1.25, .88) - .20 - f, fq = fwidth(q) + 1e-5;
          bare = smoothstep(-fq, fq, q); gPit = -bare*.009*smoothstep(0., .025, q);
          if (bare > .5) { lay = 0.; li = 0; raw = 1.; tint = vec3(1.06,.99,.88); lip = mix(.45, 1., smoothstep(0., .05, q)); }
          else singe = smoothstep(-.34, -.01, q);
        }
        // швы, щебень и камни вблизи — настоящей глубины
        vec3 e0 = dFdx(-vViewPosition), e1 = dFdy(-vViewPosition); vec2 u0 = dFdx(vTuv), u1 = dFdy(vTuv), tp = vTuv; float away = length(vViewPosition), dm = uRelief > .5 && away < 9. ? ${deepOf(['CORE', 'SILICATE', 'REDBRICK', 'BRICKCORE'])} : 0.; bool near = dm > 0.;
        if (near) {
          vec3 Ng = normalize(vNormal)*(gl_FrontFacing ? 1. : -1.), Ve = vViewPosition/away, c1 = cross(e1, Ng), c0 = cross(Ng, e0); float dd = dot(e0, c1); dm *= (1. - smoothstep(4.5, 9., away))*smoothstep(.04, .2, dot(Ng, Ve));
          if (abs(dd) > 1e-12 && dm > .0003) { vec3 gu = (c1*u0.x + c0*u1.x)/dd, gv = (c1*u0.y + c0*u1.y)/dd; vec2 k = uScale[li]; float top, l = max(0., log2(max(length(u0*k), length(u1*k))*float(textureSize(uNormal, 0).x)) - .5);
            tp = delve(vTuv, slant(-vec2(dot(Ve, gu), dot(Ve, gv))/max(dot(Ng, Ve), .22)), k, lay, dm, l, top);
            #if NUM_DIR_LIGHTS > 0
              vec3 Ls = directionalLights[0].direction; float nl = dot(Ng, Ls); if (nl > .02) gSelf = mix(1., shade1(tp, slant(vec2(dot(Ls, gu), dot(Ls, gv))/max(nl, .2)), k, lay, dm, l, top), 1. - smoothstep(4.5, 9., away));
            #endif
          } }
        vec2 tuv = tp * uScale[li];
        vec4 ta, tn; if (near) { ta = textureGrad(uAlbedo, vec3(tuv, lay), u0*uScale[li], u1*uScale[li]); tn = textureGrad(uNormal, vec3(tuv, lay), u0*uScale[li], u1*uScale[li]); } else { ta = texture(uAlbedo, vec3(tuv, lay)); tn = texture(uNormal, vec3(tuv, lay)); }
        ta.rgb *= ta.rgb; float met = 0.;
        if (li == ${L.SHEET}) { float hue = max(tint.r, max(tint.g, tint.b)) - min(tint.r, min(tint.g, tint.b)), rust = smoothstep(.03, .12, ta.r - ta.b); met = .38*(1. - smoothstep(.05, .18, hue))*(1. - rust); ta.rgb *= 1. + .5*met; } // некрашеный профлист — старый, потускневший цинк
        if (li == 0 || li == ${L.MOSAIC} || li == ${L.SILICATE} || li == ${L.REDBRICK} || li == ${L.ROOF}) ta.rgb = even(ta.rgb, vec3(tuv, lay), .85);
        if (li == ${L.METAL}) ta.rgb = mix(vec3(.72,.71,.70), ta.rgb, .40 + .60*smoothstep(.66, .84, n2(vRest.xy*.9 + vRest.z*.7)*.8 + fine*.3)); // ржавчина пятнами кое-где, а не на каждом холодильнике
        vec3 col = ta.rgb; if (li != 1) col *= tint;
        if (grime > 0.) { // под отбитой штукатуркой грязно: кладка в старом растворе и серой пыли, черновой слой в потёках
          float mud = n2(pu*3.3 + 1.)*.55 + n2(pu*11. + 5.)*.3 + n2(pu*41.)*.15, smear = smoothstep(.40, .58, mud);
          col = grime > .75 ? mix(col*mix(.42, .7, mud), vec3(.27,.245,.215)*mix(.55, 1.15, n2(pu*23.)), .30 + .62*smear) : col*mix(.48, .92, smoothstep(.3, .7, mud))*vec3(1.,.96,.9); }
        if (wool > 0.) { vec2 wp = pu + (vec2(n2(pu*9.), n2(pu*9. + 7.)) - .5)*.09; float wa = 1. - abs(n2(vec2(wp.x*.88 + wp.y*.48, wp.y*.88 - wp.x*.48)*vec2(150., 9.))*2. - 1.), wb = 1. - abs(n2(vec2(wp.y*.99 - wp.x*.13, -wp.x*.99 - wp.y*.13)*vec2(150., 9.))*2. - 1.), wf = max(wa, wb)*.45 + (n2(wp*5.)*.6 + n2(wp*23.)*.4)*.62; col = mix(vec3(.40,.25,.05), vec3(.88,.68,.21), smoothstep(.15, .95, wf))*(.80 + .25*n2(pu*61.))*wool; gPit = .010*wf; } // стекловата
        else if (li == 1) { // в бетоне на изломе виден щебень: камешки 1–3 см разного цвета, часть выпала и оставила лунки
          vec2 gp = tp*38.; float gf = 1. - smoothstep(.25, .8, max(length(u0), length(u1))*38.);
          if (gf > 0.) { vec2 gi = floor(gp), gq = fract(gp); float d1 = 9., id = 0.; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 o = vec2(x, y), c = gi + o; float h = h2(c); vec2 r = o + vec2(h, h2(c + 7.3))*.8 + .1 - gq; float d = dot(r, r)/(.10 + .30*h2(c + 3.1)); if (d < d1) { d1 = d; id = h; } }
            float st = (1. - smoothstep(.45, .8, d1))*step(.30, id)*gf, hole = (1. - smoothstep(.4, .7, d1))*(1. - step(.16, id))*gf;
            vec3 gc = id < .5 ? vec3(.30,.285,.27) : id < .68 ? vec3(.42,.34,.285) : id < .86 ? vec3(.24,.25,.27) : vec3(.50,.48,.45);
            col = mix(col, gc*mix(.75, 1.15, fract(id*57.)), st*.85); col *= 1. - .55*hole; gPit += (st*.35 - hole*.6)*.012*max(0., 1. - d1); } }
        if (li == 10) { float du = smoothstep(.03, .34, dmg.g + (fine-.5)*.35 + (mac-.66)*.5)*step(.004, dmg.g); col = mix(col, vec3(.235,.225,.205)*mix(.55, 1.3, n2(vTuv*9.)), du*.72*(1.-raw)); }
        if (li == 2 && raw < .5) { // выпавшие плитки: случайные по всему фасаду, а не повтор текстуры
          vec2 tq = vTuv*20., tf = abs(fract(tq) - .5); float patchy = n2(vTuv*.9);
          float gone = step(.9975 - .03*smoothstep(.62, .9, patchy), h2(floor(tq) + 3.)) * step(max(tf.x, tf.y), .47) * (1. - smoothstep(.5, 1.1, max(fwidth(tq.x), fwidth(tq.y))));
          col = mix(col, vec3(.21,.20,.185)*mix(.8,1.2,fine), gone); }
        col *= lip;
        float rgh = mix(ta.a*(1. - .8*met), .95, raw*.7);
        col *= mix(.90, 1.10, smoothstep(.45, .61, mac));
        if (outer) { // потёки и грязь
          float s = texture(uAlbedo, vec3(vRest.x*.55 + vRest.z*.55, vRest.y*.035, 0.)).g;
          col *= mix(.87, 1.05, smoothstep(.45, .58, s));
          col *= mix(.62, 1., smoothstep(-.1, 1.5, vRest.y + s));
        }
        float fw = fwidth(vEdge) + 1e-5;
        if (vKind > 1.5 && vKind < 2.5) { // межпанельный шов, промазанный мастикой
          float w = .030 + .03*(fine - .4);
          float k = 1. - smoothstep(w, w + max(fw, .006), vEdge); k *= min(1., w/fw);
          col = mix(col, vec3(.085,.083,.08), k*.86); rgh = mix(rgh, .9, k);
        } else if (vKind > .02 && vKind <= 1.) { // трещина
          float w = .0015 + .0085*vKind*smoothstep(.35,.75,fine);
          float k = (1. - smoothstep(w, w + max(fw, .002), vEdge)) * min(1., (w + .003)/fw);
          col *= 1. - .88*k;
        }
        if (web > .04 && webPx < .25) { // трещины в кладке: рваная паутина от места удара, без оглядки на блоки, из которых стена собрана
          vec2 cu = pu + (vec2(n2(pu*2.3 + 3.), n2(pu*2.3 + 19.)) - .5)*.46 + (vec2(n2(pu*13.), n2(pu*13. + 7.)) - .5)*.055; float kk = 0.;
          for (int s = 0; s < 2; s++) { float z = s == 0 ? 1.3 : 3.7, vis = smoothstep(.30, .62, n2(pu*1.6 + float(s)*31.)*.55 + web*.72 - (s == 0 ? .10 : .34)); if (vis < .02) continue;
            vec2 g = cu*z + float(s)*9.1, c0 = floor(g), f = g - c0; float f1 = 9., f2 = 9.; for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) { vec2 o = vec2(i, j), c = c0 + o, r = o + vec2(h2(c + 2.7), h2(c + 9.4)) - f; float d = dot(r, r); if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d; }
            float e = (sqrt(f2) - sqrt(f1))*.5/z, w = (.0008 + .0042*web)*vis*(.35 + 1.3*n2(pu*29.)); kk = max(kk, (1. - smoothstep(w, w + max(webPx*.7, .0012), e))*min(1., (w + .0015)/webPx)*vis); }
          col *= 1. - .86*kk; }
        float ch = vChar*1.25 - (1. - vChar)*.35*fine*step(.01, vChar);
        if (inner) ash = .93 - .34*smoothstep(.42, .72, n2(pu*1.15 + 5.)*.65 + n2(pu*4.9)*.35); // копоть лежит пятнами, кое-где выгорела до светлого
        else ash = .93;
        col = mix(col, col*vec3(.58,.40,.24), smoothstep(0., .45, singe)); col = mix(col, vec3(.020,.016,.013), smoothstep(.55, .95, singe)); // ожог и чёрная кайма
        soot = max(soot*ash, clamp(ch, 0., 1.)*.93);
        col = mix(col, vec3(.185,.175,.16)*mix(.65, 1.2, mac), fb.y*.72); // бетонная пыль
        col = mix(col, vec3(.018,.016,.015), soot); rgh = mix(rgh, .97, soot);
        // тлеющие угли, пока вещь ещё горит
        if (vChar > .2 && vChar < .99) { float e = smoothstep(.60, .72, n2(vTuv*21.)*.6 + n2(vTuv*55.)*.4 + (vChar-.6)*.35); gGlow = vec3(1.,.20,.03)*e*3.2; }
        vec2 vg = texture(uVis, (vVisP - uVolMin)*uVisInv).rg; gVis = vg.r; gSunIn = vg.g*vg.g*.502;
        gVis *= mix(.72, 1., tn.b);
        if (uSnow > .5 && vUp > .5 && vKind < 2.5) { // снег лежит на крыше, козырьках и отливах, но не на изломах
          met *= .2; float sn = smoothstep(.55, .85, vUp)*smoothstep(.55, .9, gVis)*(1. - soot)*(1. - raw)*smoothstep(.25, .45, fine + gVis*.2); col = mix(col, vec3(.80,.84,.90), sn); rgh = mix(rgh, .8, sn); }
        if (inner || li == 9 || li >= 12 && li != 18) { // вечером в комнатах горит свет; профлист бывает только снаружи
          float s = mod(vRest.x, 15.4), rm = vRest.z > 0. ? (s < 6.2 ? 0. : s < 9.2 ? 2. : 3.) : (s < 3.4 ? 0. : s < 6.2 ? 1. : s < 9.2 ? 2. : s < 12. ? 3. : 4.), fl = floor((vRest.y - 1.05 + .1)/2.7), sec = floor(vRest.x/15.4), man = texelFetch(uSw, ivec2(int(clamp(rm + sec*5., 0., 39.)) + (vRest.z > 0. ? 40 : 0), int(clamp(fl, 0., 31.))), 0).r, lamp = man > .7 ? max(uLamp, .5) : uLamp; if (lamp > 0. && (man < .3 || man > .7)) {
          float on = li == 8 ? .8*step(.1, uLit) : step(1. - uLit, h2(vec2(rm + sec*5. + uBrick*50. + step(0., vRest.z)*17., fl*7. + 3.))); if (man > .7) on = 1.;
          float hc = fract((vRest.y - 1.05)/2.7); gGlow += col*mix(vec3(1.,.66,.34), vec3(.95,.85,.66), h2(vec2(rm, fl)))*on*lamp*(1. - soot)*(.35 + .65*hc)*.36; } }
        diffuseColor.rgb = col;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = rgh;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = met*(1. - soot);')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directDiffuse *= gSelf; reflectedLight.directSpecular *= gSelf;')
      .replace('#include <normal_fragment_maps>', /* glsl */`
        { vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition); vec2 s0 = dFdx(vTuv), s1 = dFdy(vTuv);
          vec3 q1p = cross(q1, normal), q0p = cross(normal, q0);
          if (raw > 0. || gPit != 0.) { // рельеф скола
            float hx = dFdx(gPit), hy = dFdy(gPit), dd = dot(q0, q1p); vec3 g = sign(dd)*(hx*q1p + hy*q0p)*faceDirection;
            normal = normalize(mix(normal, normalize(abs(dd)*normal - g), .8)); }
          vec3 T = q1p*s0.x + q0p*s1.x, B = q1p*s0.y + q0p*s1.y; float det = max(dot(T,T), dot(B,B)); float sc = det == 0. ? 0. : inversesqrt(det)*faceDirection;
          vec2 nn = (tn.xy*2. - 1.)*1.15; nn *= 1. - .75*soot;
          normal = normalize(T*sc*nn.x + B*sc*nn.y + normal*sqrt(max(.05, 1. - dot(nn,nn)))); }`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += gGlow;')
      .replace('#include <lights_fragment_maps>', /* glsl */`
        #define GI_ROOM gVis
        #include <lights_fragment_maps>
        radiance *= gVis*gVis;
        iblIrradiance += vec3(.055,.052,.048)*(1. - gVis) + uBounce*6.25*gSunIn*tn.b;`); // солнце, отражённое от пола и стен комнаты
  };
  return mat;
}

export class BuildingView {
  /** lazy — собирать порциями: прокручивать raising, пока не кончится. */
  constructor(building, tex, scene, lazy = false) {
    this.b = building;
    this.volume = new LightVolume(building);
    this.matrix = new THREE.Matrix4().makeRotationY(building.yaw).setPosition(...building.pos);
    this.material = makeBuildingMaterial(tex, this.volume, this.matrix.clone().invert(), building.brick); if (building.small) this.material.userData.uniforms.uRoom.value = 0.85; /* в магазине перегородок почти нет */ else this.material.userData.uniforms.uPad.value.set(building.size.len, building.size.depth, (building.size.TE || 0.38) + 0.1);
    // отсеки: по шесть метров в длину, по два этажа, фасады отдельно от середины. Стены одного отсека лежат в буфере рядом и рисуются одним вызовом
    const S = building.size, sec = (el) => { const p = el.pos, z = p[2] > S.depth - 0.7 ? 2 : p[2] < 0.7 - S.depth ? 0 : 1; return (Math.max(0, Math.floor(p[1] / 5.4)) * 16 + clamp(Math.floor(p[0] / 6.2), 0, 15)) * 3 + z; };
    for (const el of building.elements) el.sec = sec(el) * 2; this.secOf = (p) => sec(p) * 2 + 1; // мебель отсека — отдельным отрезком: издали и в тени её не рисуем
    this.sw = new Uint8Array(SW[0] * SW[1]); this.swTex = new THREE.DataTexture(this.sw, SW[0], SW[1], THREE.RedFormat); this.swTex.unpackAlignment = 1; this.swTex.needsUpdate = true; this.material.userData.uniforms.uSw.value = this.swTex; // что переключили руками: 0 — как само, 128 — темно, 255 — горит
    this.m4 = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.v = new THREE.Vector3(); this.one = new THREE.Vector3(1, 1, 1);
    this.elIds = new Map(); this.bodyIds = new Map(); this.loose = new Set(); this.crude = new Map(); /* crude — что построено только облегчённой моделью */ // loose — то, что может двигаться
    this.raising = this.raise(scene); if (!lazy) for (const _ of this.raising);
  }

  *raise(scene) {
    const { b } = this, first = []; let n = 0; yield* this.volume.fill();
    for (const el of [...b.elements].sort((p, q) => p.sec - q.sec)) { first.push([el, elementMesh(el)]); if (++n % 24 === 0) yield; }
    let want = first.reduce((s, [, d]) => s + d.count, 0); for (const p of b.props) { p.mesh = boxesMesh(p.boxes); want += p.mesh.count; if (++n % 60 === 0) yield; } // модели мебели готовим заранее: так известно точное место, и весь дом ложится в одну-две страницы
    this.batch = new Batch(scene, this.material, Math.round(want * 1.01) + 2000, b.small ? 24000 : undefined, first.length + b.props.length); this.batch.show(this.on); yield;
    for (const [el, d] of first) { this.element(el, d); if (++n % 24 === 0) yield; }
    this.volume.dirty.clear(); this.buildGlass(scene);
  }

  on = true;
  show(on) { this.on = on; this.batch?.show(on); if (this.glass) this.glass.visible = on && this.glass.count > 0; }

  /** Дом переехал: всё, что посчитано в координатах мира, — заново. */
  move() {
    const { b } = this, V = this.volume; V.cs = V.sn2 = undefined; V.relight(); this.matrix.makeRotationY(b.yaw).setPosition(...b.pos); this.material.userData.uniforms.uInvB.value.copy(this.matrix).invert(); this.material.userData.uniforms.uHome.value.copy(this.matrix);
    for (const h of this.elIds.values()) this.batch.matrix(h, this.matrix); for (const m of this.batch.pages) m.stale = true;
    for (const [o, h] of this.bodyIds) this.place(o, h);
    for (let i = 0; i < this.glass.count; i++) this.glass.setMatrixAt(i, this.m4.fromArray(this.rest, i * 16).premultiply(this.matrix)); this.glass.instanceMatrix.needsUpdate = true; this.glass.computeBoundingSphere();
  }
  /** Тень: своя или, пока дом цел и далеко, от оболочки. */
  shade(on) { if (on === this.casts) return false; this.casts = on; for (const m of this.batch.pages) m.castShadow = on; return true; }
  casts = true;

  upload(data, prev, origin, char, chunk, see) {
    if (prev != null) this.batch.drop(prev);
    return data.count ? this.batch.add(data, origin, char, chunk, see) : null;
  }

  /** Битое — в двух моделях: подробная для взгляда вблизи, лёгкая издали, для тени и для отражений. */
  pair(data, lite, origin, chunk) {
    if (!data?.count) return null; const two = this.batch.sealed && data.count > 420, h = this.batch.add(data, origin, 0, chunk, 1e9, two ? 1 : 0);
    if (two) h.mate = this.batch.add(lite(), origin, 0, chunk, 1e9, 2); return h;
  }
  /** Издали подробную модель битого не строим вовсе: её всё равно не видно. Подойдёт игрок — достроим, см. refine(). */
  afar(w, r) { return Math.hypot(w[0] - EYE.x, w[1] - EYE.y, w[2] - EYE.z) * EYE.zoom - r > FINE + 7; }
  refine(ms = 1.5) {
    if (!this.crude.size) return; const t0 = performance.now();
    for (const [o, h] of this.crude) {
      const B = h.m.ball, i = h.id * 4; if (Math.hypot(B[i] - EYE.x, B[i + 1] - EYE.y, B[i + 2] - EYE.z) * EYE.zoom - h.r > FINE + 4) continue;
      this.crude.delete(o); if (o.cells && !o.kind) this.cluster(o); else this.element(o); if (performance.now() - t0 > ms) return;
    }
  }
  element(el, data) {
    if (!el.pristine && !el._seen) { el._seen = true; const c = Math.floor(el.sec / 6); for (let f = -16; f <= 16; f += 16) for (let x = -1; x <= 1; x++) for (let z = 0; z < 3; z++) this.batch.unveil(((c + f + x) * 3 + z) * 2 + 1); }
    const old = this.elIds.get(el); if (old) this.batch.drop(old); const far = !el.pristine && this.batch.sealed && this.afar(this.b.toWorld(el.toRest(el.w / 2, el.h / 2, 0)), Math.hypot(el.w, el.h) / 2);
    const h = el.pristine ? this.upload(data || elementMesh(el), null, [0, 0, 0], 0, el.sec) : far ? this.upload(elementMesh(el, true), null, [0, 0, 0], 0, el.sec) : this.pair(data || elementMesh(el), () => elementMesh(el, true), [0, 0, 0], el.sec); if (far && h) this.crude.set(el, h); else this.crude.delete(el);
    if (h) { this.batch.matrix(h, this.matrix); this.elIds.set(el, h); } else this.elIds.delete(el);
    this.volume.changed(el);
  }

  cluster(k) {
    const old = this.bodyIds.get(k); if (old) this.batch.drop(old); const t = k.body.translation(), far = this.batch.sealed && this.afar([t.x, t.y, t.z], 1.5), h = far ? this.upload(clusterMesh(k, true), null, k.origin) : this.pair(clusterMesh(k), () => clusterMesh(k, true), k.origin); if (far && h) this.crude.set(k, h); else this.crude.delete(k);
    k._still = false; if (h) { this.bodyIds.set(k, h); this.loose.add(k); this.place(k, h); } else this.bodyIds.delete(k);
  }

  prop(p) {
    const d = p.mesh || propMesh(p); p.mesh = null; const h = this.upload(d, this.bodyIds.get(p), [-50, 0, 0], p.char || 0, p.dormant ? this.secOf(p) : -1, p.dormant ? 42 + Math.cbrt(p.size[0] * p.size[1] * p.size[2]) * 26 : 1e9); // мебель в целой квартире издали всё равно не разглядеть
    this.bodyIds.set(p, h); if (!p.dormant) this.loose.add(p);
    this.place(p, h);
  }

  /** Дверь качнулась. */
  swing(p) { const h = this.bodyIds.get(p); if (!h) return; if (!p._moves) { p._moves = true; this.batch.stir(h); } this.place(p, h); }
  calm(p) { const h = this.bodyIds.get(p); p._moves = false; if (h) { this.place(p, h); this.batch.still(h); } }

  /** Обуглить предмет: 0 — цел, 0..1 — горит и тлеет, 1 — потух. */
  char(p, k) { const h = this.bodyIds.get(p); p.char = k; if (h) this.batch.char(h, k); }

  place(obj, h) {
    const t = obj.body.translation(), q = obj.body.rotation();
    this.m4.compose(this.v.set(t.x, t.y, t.z), this.q.set(q.x, q.y, q.z, q.w), this.one);
    this.batch.matrix(h, this.m4);
  }

  remove(obj) {
    const h = this.bodyIds.get(obj);
    this.crude.delete(obj); if (h) { this.batch.drop(h); this.bodyIds.delete(obj); this.loose.delete(obj); }
  }

  /** Отдать модель стены или предмета тому, кто будет двигать её сам (falls.js): { h, m — где она сейчас }. */
  take(o) {
    const own = this.elIds.has(o), ids = own ? this.elIds : this.bodyIds, h = ids.get(o); if (!h) { if (own || o.cells) this.volume.changed(o); return null; }
    ids.delete(o); this.crude.delete(o); this.loose.delete(o); if (own) this.volume.changed(o); this.batch.reach(h, 1e9); this.batch.stir(h); const m = own ? this.matrix : new THREE.Matrix4(); if (!own) { const t = o.body.translation(), q = o.body.rotation(); m.compose(this.v.set(t.x, t.y, t.z), this.q.set(q.x, q.y, q.z, q.w), this.one); }
    return { h, m };
  }

  /** Обновить матрицы движущихся тел. Возвращает true, если что-то сдвинулось. */
  sync() {
    let moved = false;
    for (const o of this.loose) {
      const h = this.bodyIds.get(o); if (!h) { this.loose.delete(o); continue; }
      if (o.ghost || o.frozen || o.body.isSleeping()) { if (o._still) { if (o.resting || o.ghost) this.loose.delete(o); continue; } o._still = true; } else { if (o._still !== false) { if (o.isProp) this.batch.reach(h, 1e9); this.batch.stir(h); } o._still = false; }
      this.place(o, h); if (o._still) this.batch.still(h);
      moved = true;
    }
    return moved;
  }

  buildGlass(scene) {
    const panes = [];
    for (const el of this.b.elements) for (const g of el.glass) panes.push(g);
    const mesh = this.glass = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), paneMaterial(), Math.max(1, panes.length)); mesh.geometry.setAttribute('aBreak', this.cracks = new THREE.InstancedBufferAttribute(new Float32Array(mesh.count), 1));
    this.rest = new Float32Array(panes.length * 16);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    panes.forEach((g, i) => {
      g.index = i;
      // стёкла старых рам чуть перекошены — отражения живее
      e.set((Math.random() - 0.5) * 0.02, (g.axis === 'x' ? Math.PI / 2 : 0) + (Math.random() - 0.5) * 0.03, 0);
      m.compose(new THREE.Vector3(...g.c), q.setFromEuler(e), new THREE.Vector3(g.w, g.h, 1));
      m.toArray(this.rest, i * 16); mesh.setMatrixAt(i, m.premultiply(this.matrix));
    });
    mesh.visible = this.on && panes.length > 0; if (panes.length) mesh.computeBoundingSphere(); mesh.frustumCulled = panes.length > 0; mesh.renderOrder = 2; scene.add(mesh);
  }

  /** Разбить стекло. left — сколько выбито: чуть больше нуля — одни трещины, около единицы — зубья по краям, 0 — в раме ничего не осталось. */
  breakGlass(g, left) { if (!left) return this.dropTeeth(g); this.cracks.setX(g.index, left); this.cracks.needsUpdate = true; }
  /** Вставить все стёкла заново: дом цел, пострадали только окна. */
  mendGlass() {
    const C = this.cracks, M = this.glass; for (const el of this.b.elements) for (const g of el.glass) { if (!g.broken && !g.cracked) continue; g.broken = g.cracked = false; g.jag = undefined; C.setX(g.index, 0); M.setMatrixAt(g.index, this.m4.fromArray(this.rest, g.index * 16).premultiply(this.matrix)); }
    C.needsUpdate = M.instanceMatrix.needsUpdate = true; this.b.draughty = false;
  }
  dropTeeth(g) { const M = this.glass; M.setMatrixAt(g.index, this.m4.makeScale(0, 0, 0)); M.instanceMatrix.needsUpdate = true; }

  dispose(scene) {
    this.gone = true;     this.batch.dispose(); this.material.dispose(); for (const m of this.signs || []) scene.remove(m);
    scene.remove(this.glass); this.glass.geometry.dispose(); this.glass.dispose();
    this.glass.material.dispose();
    this.volume.tex.dispose(); this.volume.sootTex.dispose(); this.swTex.dispose();
  }
}
