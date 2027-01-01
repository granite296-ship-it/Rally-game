// Обрывки обоев: рваный контур, обугливание и тень закрытой комнаты. Один набор функций для полос на стене и клочьев на полу.

/** Шум, рваный край и огонь. burn 0 — целые, около 0.5 — бурые с чёрной каймой, 1 — от бумаги остаётся паутина. */
export const RAG = /* glsl */`
float rh(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float rn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(rh(i),rh(i+vec2(1,0)),f.x),mix(rh(i+vec2(0,1)),rh(i+vec2(1,1)),f.x),f.y); }
/* m — метры вдоль полосы, lean — насколько раньше горит это место */
float eaten(vec2 m, float seed, float burn, float lean){ return burn*1.30-.24+lean-(rn(m*vec2(5.5,4.)+seed*7.)*.62+rn(m*21.+seed*3.)*.38); }
vec3 charred(vec3 c, float q, float burn){
  c=mix(c,c*vec3(.62,.44,.27),smoothstep(-.62,-.22,q)*step(.01,burn)); c=mix(c,vec3(.030,.021,.016),smoothstep(-.27,-.06,q)*step(.01,burn));
  return mix(c,vec3(.022,.019,.017),.62*smoothstep(.25,.95,burn)); }
vec3 backing(vec2 m, float seed){ float g=rn(m*13.+seed), p=smoothstep(.52,.60,rn(m*6.+seed*5.)*.7+g*.3); return mix(vec3(.30,.255,.185)*(.75+.5*g),vec3(.43,.41,.37),p); } /* изнанка: клей и прилипшая штукатурка */
`;
/** Свет неба в комнате: та же поправка, что у стен, иначе бумага светится в темноте. v — имя переменной 0..1. */
export const shade = (src, v) => src.replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
  iblIrradiance *= ${v}; radiance *= ${v}*${v}; iblIrradiance += vec3(.055,.052,.048)*(1.-${v});`);
