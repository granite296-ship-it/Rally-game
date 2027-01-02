// Обрывки обоев: рваный контур, обугливание и тень закрытой комнаты. Один набор функций для полос на стене и клочьев на полу.

/** Шум, рваный край и огонь. burn 0 — целые, около 0.5 — бурые с чёрной каймой, 1 — от бумаги остаётся паутина. */
/** Слой «утеплитель»: в общих текстурах его нет, жёлтые волокна рисует шейдер. */
export const WOOL = 30;
export const RAG = /* glsl */`
float rh(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float rn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(rh(i),rh(i+vec2(1,0)),f.x),mix(rh(i+vec2(0,1)),rh(i+vec2(1,1)),f.x),f.y); }
/* m — метры вдоль полосы, lean — насколько раньше горит это место */
float eaten(vec2 m, float seed, float burn, float lean){ return burn*1.30-.24+lean-(rn(m*vec2(5.5,4.)+seed*7.)*.62+rn(m*21.+seed*3.)*.38); }
vec3 charred(vec3 c, float q, float burn){
  c=mix(c,c*vec3(.62,.44,.27),smoothstep(-.62,-.22,q)*step(.01,burn)); c=mix(c,vec3(.030,.021,.016),smoothstep(-.27,-.06,q)*step(.01,burn));
  return mix(c,vec3(.022,.019,.017),.62*smoothstep(.25,.95,burn)); }
vec3 backing(vec2 m, float seed){ float g=rn(m*13.+seed), p=smoothstep(.52,.60,rn(m*6.+seed*5.)*.7+g*.3); return mix(vec3(.30,.255,.185)*(.75+.5*g),vec3(.43,.41,.37),p); } /* изнанка: клей и прилипшая штукатурка */
/* стекловата: жёлтые спутанные волокна, слоями, местами темнее от клея и пыли */
float strand(vec2 m, float a, float s){ vec2 q=vec2(cos(a)*m.x+sin(a)*m.y,cos(a)*m.y-sin(a)*m.x); return 1.-abs(rn(q*vec2(150.,9.)+s)*2.-1.); }
vec3 woolly(vec2 m, float seed){ m+=(vec2(rn(m*9.+seed),rn(m*9.+seed+7.))-.5)*.09; float f=max(strand(m,.5,seed*9.),max(strand(m,1.7,seed*5.),strand(m,2.8,seed*3.))), c=rn(m*5.+seed*11.)*.6+rn(m*23.+seed)*.4; return mix(vec3(.40,.25,.05),vec3(.88,.68,.21),smoothstep(.15,.95,f*.45+c*.62))*(.80+.25*rn(m*61.+seed)); }
/* от жара не горит, а съёживается: буреет, темнеет и блестит */
vec3 molten(vec3 c, float q, float burn){ c=mix(c,c*vec3(.60,.38,.20),smoothstep(-.70,-.30,q)*step(.01,burn)); return mix(c,vec3(.040,.026,.016),smoothstep(-.34,-.04,q)*step(.01,burn)); }
`;
/** Свет неба в комнате: та же поправка, что у стен, иначе бумага светится в темноте. v — имя переменной 0..1. */
export const shade = (src, v) => src.replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
  iblIrradiance *= ${v}; radiance *= ${v}*${v}; iblIrradiance += vec3(.055,.052,.048)*(1.-${v});`);
