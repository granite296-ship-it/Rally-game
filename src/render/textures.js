// Процедурные PBR-текстуры. Каждый материал — функция высоты и цвета в GLSL; на старте они
// запекаются на GPU в два массива текстур: albedo+roughness и normal+ao+высота.

import * as THREE from 'three';
import { DEEP, LAYERS } from '../world/layers.js';
import { PHOTO, shot } from './photos.js';

const NOISE = /* glsl */`
float h11(float p){ p=fract(p*.1031); p*=p+33.33; p*=p+p; return fract(p); }
float h12(vec2 p){ vec3 p3=fract(vec3(p.xyx)*.1031); p3+=dot(p3,p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
vec2 h22(vec2 p){ vec3 p3=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); p3+=dot(p3,p3.yzx+33.33); return fract((p3.xx+p3.yz)*p3.zy); }
vec3 h32(vec2 p){ vec3 p3=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); p3+=dot(p3,p3.yxz+33.33); return fract((p3.xxy+p3.yzz)*p3.zyx); }
// периодический value-noise
float vn(vec2 p, vec2 per){ vec2 i=floor(p), f=fract(p); f=f*f*f*(f*(f*6.-15.)+10.);
  float a=h12(mod(i,per)), b=h12(mod(i+vec2(1,0),per)), c=h12(mod(i+vec2(0,1),per)), d=h12(mod(i+vec2(1,1),per));
  return mix(mix(a,b,f.x),mix(c,d,f.x),f.y); }
float fbm(vec2 p, vec2 per, int o){ float s=0.,a=.5,n=0.; for(int i=0;i<8;i++){ if(i>=o)break; s+=a*vn(p,per); n+=a; p=p*2.+per*3.; per*=2.; a*=.5; } return s/n; }
// периодический Вороной: x=F1, y=F2, zw=id
vec4 vor(vec2 p, vec2 per){ vec2 i=floor(p), f=fract(p); float a=9.,b=9.; vec2 id=vec2(0);
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec2 g=vec2(x,y); vec2 c=mod(i+g,per); vec2 o=h22(c); float d=length(g+o-f);
    if(d<a){b=a;a=d;id=c;}else if(d<b)b=d; } return vec4(a,b,id); }
float ln(float x,float w){ return 1.-smoothstep(0.,w,abs(x)); }
`;

// uv в [0,1] на один повтор. Результат: цвет (линейный sRGB -> ниже), шероховатость, высота (м)
const MATS = /* glsl */`
struct M { vec3 c; float r; float h; };
vec3 S(float r,float g,float b){ return vec3(r,g,b); }

M concrete(vec2 u){ M m; float n=fbm(u*5.,vec2(5),6), g=fbm(u*60.,vec2(60),3), st=fbm(u*vec2(9,2),vec2(9,2),5);
  vec4 p=vor(u*46.,vec2(46)); float pore=smoothstep(.17,.06,p.x)*step(.72,h12(p.zw));
  m.c=mix(S(.50,.49,.465),S(.66,.645,.61),n)*mix(.9,1.06,g); m.c*=mix(1.,.84,smoothstep(.5,.75,st)); m.c*=1.-.45*pore;
  m.h=n*.004+g*.0012-pore*.003; m.r=.9-.1*n; return m; }

M core(vec2 u){ M m; vec2 w=u+.02*vec2(vn(u*14.,vec2(14)),vn(u*14.+7.,vec2(14)));
  vec4 a=vor(w*17.,vec2(17)), b=vor(w*39.+3.,vec2(39)); float g=fbm(u*90.,vec2(90),3), n=fbm(u*6.,vec2(6),5);
  vec3 id=h32(a.zw), jd=h32(b.zw+9.);
  float sa=smoothstep(.46,.36,a.x)*step(.3,id.x), sb=smoothstep(.42,.30,b.x)*step(.45,jd.x)*(1.-sa);
  vec3 cem=mix(S(.56,.545,.51),S(.72,.70,.66),n)*mix(.82,1.1,g);
  vec3 st=mix(S(.42,.41,.41),S(.70,.66,.60),id.y); st=mix(st,S(.56,.42,.36),step(.82,id.z));
  vec3 st2=mix(S(.36,.36,.37),S(.68,.62,.54),jd.y);
  m.c=mix(mix(cem,st2,sb),st,sa); float cav=smoothstep(.5,.2,n);
  m.h=n*.02+sa*(.45-a.x)*.035+sb*(.4-b.x)*.012+g*.003; m.c*=mix(1.,.72,cav); m.r=mix(.95,.72,sa); return m; }

M mosaic(vec2 u){ M m; float N=24.; vec2 p=u*N, i=floor(p), f=fract(p)-.5; vec3 id=h32(mod(i,N)); float n=fbm(u*4.,vec2(4),6);
  float e=max(abs(f.x),abs(f.y)), t=smoothstep(.465,.43,e); vec3 tile=mix(S(.80,.775,.71),S(.87,.85,.80),id.y); tile=mix(tile,S(.62,.70,.72),step(.9,id.z)*.75); tile=mix(tile,S(.74,.64,.50),step(.94,id.x)*.6);
  float g=vn(u*200.,vec2(200)); vec3 grout=mix(S(.42,.41,.39),S(.56,.54,.51),g);
  float dirt=smoothstep(.35,.8,fbm(u*vec2(7,3),vec2(7,3),6));
  m.c=mix(grout,tile,t)*mix(1.,.80,dirt); m.h=t*.0022*(.8+.4*id.y)+g*.0005; m.r=mix(.92,mix(.34,.55,dirt),t); return m; }

vec4 brickUV(vec2 u, vec2 N){ vec2 p=u*N; float row=floor(p.y); p.x+=mod(row,2.)*.5; vec2 i=vec2(mod(floor(p.x),N.x),mod(row,N.y)); return vec4(fract(p),i); }
M brick(vec2 u, vec3 a, vec3 b, float dark){ M m; vec2 N=vec2(4,16); vec4 q=brickUV(u,N); vec2 f=q.xy; vec3 id=h32(q.zw+3.);
  float g=fbm(u*70.,vec2(70),3), n=fbm(u*5.,vec2(5),6); vec2 d=min(f,1.-f)*vec2(.26,.075); float e=min(d.x,d.y)+(.5-g)*.004; float t=smoothstep(.004,.0075,e);
  vec3 c=mix(a,b,id.x)*mix(.86,1.1,g); c=mix(c,c*dark,step(.86,id.y)); float chip=step(.93,id.z)*smoothstep(.55,.62,fbm(u*26.,vec2(26),3)); c=mix(c,c*.72,chip);
  vec3 mor=mix(S(.50,.49,.46),S(.66,.64,.60),g); float dirt=smoothstep(.45,.85,n);
  m.c=mix(mor,c,t)*mix(1.,.82,dirt); m.h=t*.006+g*.002-chip*.004; m.r=mix(.95,.84,t); return m; }

M whitewash(vec2 u){ M m; float n=fbm(u*4.,vec2(4),6), g=fbm(u*80.,vec2(80),2); m.c=mix(S(.83,.82,.78),S(.93,.925,.90),n)*mix(.97,1.02,g);
  float st=smoothstep(.62,.8,fbm(u*2.+3.,vec2(2),6)); m.c=mix(m.c,S(.78,.70,.55),st*.35); m.h=g*.0006+n*.001; m.r=.93; return m; }

M paperA(vec2 u){ M m; float x=u.x*12., s=floor(x), f=fract(x)-.5; float g=vn(u*300.,vec2(300)), w=fbm(u*3.,vec2(3),5);
  vec3 a=S(.80,.73,.58), b=S(.74,.65,.48); m.c=mix(a,b,step(.5,mod(s,2.)*.5+.25)); m.c=mix(m.c,S(.60,.46,.30),ln(abs(f)-.46,.03)*.7);
  vec2 q=vec2(u.x*6.,u.y*8.); q.y+=mod(floor(q.x),2.)*.5; vec2 c=fract(q)-.5; c.x*=1.15; float an=atan(c.y,c.x), r=length(c);
  float fl=smoothstep(.02,-.02,r-.14-.07*cos(an*5.)), ce=smoothstep(.06,.04,r); float lf=smoothstep(.02,-.02,length((c-vec2(.18,-.2))*vec2(1.,2.2))-.11)+smoothstep(.02,-.02,length((c-vec2(-.17,.22))*vec2(1.,2.2))-.10);
  m.c=mix(m.c,S(.56,.60,.38),lf*.7); m.c=mix(m.c,S(.72,.36,.28),fl*.75); m.c=mix(m.c,S(.88,.74,.42),ce);
  m.c*=mix(.9,1.03,g)*mix(1.,.86,smoothstep(.5,.8,w)); m.h=(fl+lf)*.0003+g*.0002-ln(fract(u.x*2.)-.5+.5*0.-.0,.004)*.0004; m.r=.82; return m; }

M paperB(vec2 u){ M m; float g=vn(u*300.,vec2(300)), w=fbm(u*3.+1.,vec2(3),5); vec2 q=u*vec2(5,4); q.x+=mod(floor(q.y),2.)*.5; vec2 c=fract(q)-.5;
  float r=length(c*vec2(1.2,.85)); float an=atan(c.y,c.x); float d=sin(r*34.-cos(an*4.)*2.6); float mask=smoothstep(.46,.36,r+.05*cos(an*4.));
  m.c=mix(S(.66,.71,.66),S(.78,.80,.72),.5+.5*smoothstep(-.3,.3,d)*mask); m.c=mix(m.c,S(.56,.52,.36),ln(r-.45,.018)*.5);
  m.c*=mix(.92,1.03,g)*mix(1.,.86,smoothstep(.5,.8,w)); m.h=mask*smoothstep(-.2,.2,d)*.0003+g*.0002; m.r=.8; return m; }

M podezd(vec2 u){ M m; float e=.60+.0016*sin(u.x*50.26); float n=fbm(u*5.,vec2(5),6), g=fbm(u*60.,vec2(60),3); float low=smoothstep(e+.0015,e-.0015,u.y);
  float chip=smoothstep(.66,.69,fbm(u*9.+2.,vec2(9),6))*low; vec3 wh=mix(S(.82,.81,.77),S(.92,.91,.88),n); vec3 pt=mix(S(.72,.76,.74),S(.84,.88,.85),n);
  m.c=mix(wh,pt*.62,low); m.c=mix(m.c,S(.66,.63,.58)*mix(.8,1.1,g),chip); m.c=mix(m.c,S(.30,.33,.33),ln(u.y-e,.0035)); m.c*=mix(1.,.82,smoothstep(.16,.0,u.y)*.8);
  m.h=low*(1.-chip)*.0012+g*.0008+n*.002; m.r=mix(.92,mix(.38,.9,chip),low); return m; }

M parquet(vec2 u){ M m; float n=5., R=20.; vec2 p=u*R, i=floor(p), f=fract(p); float k=mod(i.x-i.y,2.*n); vec2 id; vec2 l;
  if(k<n){ id=vec2(i.x-k,i.y); l=vec2((k+f.x)/n,f.y);} else { float a=2.*n-1.-k; id=vec2(i.x,i.y-a)+.5; l=vec2((a+f.y)/n,f.x);} id=mod(id,R);
  vec3 h=h32(id*1.7+1.); float gr=fbm(vec2(l.x*6.+h.x*40.,l.y*9.+h.y*40.),vec2(400),4); float gr2=vn(vec2(l.x*3.+h.z*90.,l.y*26.+h.x*50.),vec2(900));
  m.c=mix(S(.50,.32,.17),S(.70,.49,.28),h.x*.7+gr*.3); m.c*=mix(.82,1.08,gr2); vec2 d=min(l,1.-l)*vec2(.25,.05); float e=smoothstep(.0,.0014,min(d.x,d.y));
  float wear=fbm(u*3.,vec2(3),5); m.c=mix(m.c*.32,m.c,e); m.c=mix(m.c,vec3(dot(m.c,vec3(.33)))*1.05,smoothstep(.5,.85,wear)*.45); m.h=e*.0012+gr2*.0003; m.r=mix(.36,.62,wear); return m; }

M roofm(vec2 u){ M m; float n=fbm(u*5.,vec2(5),6), g=fbm(u*160.,vec2(160),2); float row=u.y*3.; float s=fract(row); float seam=smoothstep(.0,.02,s)*smoothstep(.0,-.0,0.);
  m.c=mix(S(.20,.195,.19),S(.33,.32,.305),n)*mix(.7,1.25,g); m.c*=mix(.55,1.,smoothstep(.0,.018,min(s,1.-s))); float pd=smoothstep(.56,.66,fbm(u*3.+5.,vec2(3),5)); m.c=mix(m.c,m.c*.62,pd);
  m.h=(s<.5?.004:.0)+g*.003; m.r=mix(.95,.42,pd); return m; }

M metal(vec2 u){ M m; float n=fbm(u*5.,vec2(5),7), g=fbm(u*50.,vec2(50),3); float ru=smoothstep(.62,.70,n+g*.12); vec3 rust=mix(S(.30,.15,.08),S(.52,.29,.15),g);
  m.c=mix(vec3(mix(.88,1.,vn(u*9.,vec2(9)))),rust*1.3,ru); m.h=ru*.0015*g+n*.0006; m.r=mix(.42,.9,ru); return m; }

M wood(vec2 u){ M m; float a=fbm(vec2(u.x*40.,u.y*4.),vec2(40,4),5), b=fbm(vec2(u.x*120.,u.y*6.),vec2(120,6),3); float ch=smoothstep(.68,.74,fbm(u*vec2(22,9),vec2(22,9),5));
  m.c=vec3(mix(.80,1.,a)*mix(.9,1.04,b)); m.c=mix(m.c,S(.60,.52,.42),ch*.65); m.h=b*.0006-ch*.0008; m.r=mix(.5,.85,ch); return m; }

M asphalt(vec2 u){ M m; vec4 a=vor(u*110.,vec2(110)); vec3 id=h32(a.zw); float n=fbm(u*4.,vec2(4),6), g=fbm(u*200.,vec2(200),2);
  float st=smoothstep(.5,.25,a.x); m.c=mix(S(.20,.20,.205),S(.36,.355,.35),id.x*st*.75+.15*g); m.c*=mix(.82,1.12,n);
  vec2 w=u+.035*vec2(fbm(u*8.,vec2(8),4),fbm(u*8.+3.,vec2(8),4)); vec4 cr=vor(w*3.,vec2(3)); float c=smoothstep(.016,.004,cr.y-cr.x)*smoothstep(.4,.62,fbm(u*2.+1.,vec2(2),4)); m.c*=1.-.7*c;
  m.h=st*.0022*id.y+n*.004-c*.006; m.r=.9; return m; }

M grass(vec2 u){ M m; float n=fbm(u*6.,vec2(6),6), g=fbm(u*90.,vec2(90),3), f=vn(u*vec2(220,260),vec2(220,260)); float dry=smoothstep(.35,.7,fbm(u*4.+2.,vec2(4),6));
  vec3 gr=mix(S(.24,.27,.12),S(.40,.42,.20),g), st=mix(S(.48,.42,.26),S(.62,.55,.36),g), so=mix(S(.20,.155,.11),S(.32,.26,.19),g);
  m.c=mix(gr,st,dry*.8); m.c=mix(m.c,so,smoothstep(.56,.72,n+.16*(g-.5))); m.c*=mix(.62,1.18,f); m.h=g*.02+f*.012; m.r=.97; return m; }

M dirtm(vec2 u){ M m; vec4 a=vor(u*50.,vec2(50)); vec3 id=h32(a.zw); float n=fbm(u*5.,vec2(5),7), g=fbm(u*90.,vec2(90),3); float st=smoothstep(.34,.24,a.x)*step(.7,id.x);
  m.c=mix(S(.25,.20,.15),S(.42,.36,.28),n)*mix(.8,1.15,g); m.c=mix(m.c,mix(S(.45,.44,.42),S(.62,.60,.56),id.y),st); m.h=n*.02+st*.006+g*.004; m.r=.96; return m; }

M carpet(vec2 u){ M m; vec2 p=abs(u-.5)*2.; float e=max(p.x,p.y); vec3 red=S(.44,.07,.07), dk=S(.10,.07,.12), cr=S(.80,.68,.48), gn=S(.20,.27,.17);
  float an=atan(u.y-.5,(u.x-.5)*1.4), r=length((u-.5)*vec2(1.4,1.)); m.c=red;
  float med=.30+.035*cos(an*8.); m.c=mix(m.c,dk,step(r,med)); m.c=mix(m.c,cr,step(abs(r-med),.008)); float in2=.19+.03*cos(an*8.+3.14); m.c=mix(m.c,red*1.2,step(r,in2)); m.c=mix(m.c,cr,step(abs(r-in2),.006)); m.c=mix(m.c,cr*.9,step(r,.05+.02*cos(an*6.)));
  vec2 q=fract(u*vec2(14,10))-.5; float fl=step(length(q),.20+.08*cos(atan(q.y,q.x)*4.)); float bd=step(.76,e); m.c=mix(m.c,mix(dk,mix(cr,red,step(.5,fract(u.x*7.+u.y*5.))),fl),bd*step(e,.94)); m.c=mix(m.c,mix(gn,cr,.3)*fl+m.c*(1.-fl),(1.-bd)*step(med+.03,r)*.6);
  m.c=mix(m.c,cr,step(abs(e-.76),.008)+step(abs(e-.94),.008)); m.c=mix(m.c,red*.7,step(.955,e)); float w=vn(u*vec2(260,200),vec2(260,200)); m.c*=mix(.72,1.12,w); m.h=w*.003; m.r=.98; return m; }

M fabric(vec2 u){ M m; vec2 p=u*90.; float a=.5+.5*sin(p.x*6.2832), b=.5+.5*sin(p.y*6.2832); float w=mix(a,b,step(.5,fract((floor(p.x)+floor(p.y))*.5))); float n=fbm(u*6.,vec2(6),4);
  m.c=vec3(mix(.82,1.,w)*mix(.9,1.04,n)); m.h=w*.0008; m.r=.97; return m; }

M sheet(vec2 u){ M m; float s=.5+.5*sin(u.x*6.2832*8.); float n=fbm(u*5.,vec2(5),6), g=fbm(u*50.,vec2(50),3); m.c=vec3(mix(.80,1.,n)*mix(.94,1.03,g)); m.c*=mix(.8,1.,s); m.c=mix(m.c,S(.50,.44,.36),smoothstep(.62,.8,fbm(u*vec2(16,2),vec2(16,2),5))*.5); m.h=s*.016; m.r=.72; return m; }

M brickcore(vec2 u){ M m; M a=brick(u,S(.72,.68,.60),S(.80,.77,.70),.8); M k=core(u); float n=fbm(u*8.,vec2(8),5); m.c=mix(a.c,k.c*S(1.05,.98,.88),smoothstep(.4,.6,n)*.6); m.h=a.h*1.2+n*.022+k.h*.4; m.r=.95; return m; }

M eval(int L, vec2 u){
  if(L==0)return concrete(u); if(L==1)return core(u); if(L==2)return mosaic(u); if(L==3)return brick(u,S(.74,.72,.67),S(.84,.825,.78),.86); if(L==4)return brick(u,S(.50,.24,.16),S(.64,.34,.23),.66);
  if(L==5)return whitewash(u); if(L==6)return paperA(u); if(L==7)return paperB(u); if(L==8)return podezd(u); if(L==9)return parquet(u); if(L==10)return roofm(u); if(L==11)return metal(u);
  if(L==12)return wood(u); if(L==13)return asphalt(u); if(L==14)return grass(u); if(L==15)return carpet(u); if(L==16)return fabric(u); if(L==17)return dirtm(u); if(L==18)return sheet(u); if(L==20)return dirtm(u); return brickcore(u); }
`;

const FRAG = /* glsl */`
precision highp float; precision highp int;
uniform int uLayer; uniform int uPass; uniform vec2 uTile; uniform float uTexel;
in vec2 vUv; out vec4 o;
uniform sampler2D uPh, uPhN, uPhR; uniform vec2 uRough, uDeep; // итоговая шероховатость и размах; глубина рельефа в метрах и её середина
uniform vec4 uPhK; uniform vec3 uMean, uGoal; // x: 1 фото есть, y: вместо рисунка, z: сила
${NOISE}${MATS}
void main(){
  M m=eval(uLayer,vUv);
  vec3 ph=vec3(1.), pn=vec3(.5,.5,1.); vec2 pr=vec2(.5); if(uPhK.x>.5){ pr=texture(uPhR,vUv).rg; ph=texture(uPh,vUv).rgb/uMean; pn=texture(uPhN,vUv).rgb; float lu=dot(ph,vec3(.3,.6,.1)); m.c=uPhK.y>.5?uGoal*mix(vec3(1.),ph,uPhK.z):m.c*mix(1.,lu,uPhK.z); m.r=(uRough.x>.01?uRough.x:m.r)+(pr.r-.5)*uRough.y; if(uLayer==11||uLayer==18) m.r=mix(m.r,.9,smoothstep(.05,.6,ph.r-ph.g)); } // ржавчина матовая
  if(uPass==0){ o=vec4(pow(clamp(m.c,0.,1.),vec3(2.2)),clamp(m.r,0.04,1.)); o.rgb=sqrt(o.rgb); return; }
  float e=uTexel; M a=eval(uLayer,vUv+vec2(e,0)), b=eval(uLayer,vUv+vec2(0,e)), a2=eval(uLayer,vUv-vec2(e,0)), b2=eval(uLayer,vUv-vec2(0,e));
  vec2 g=vec2(a.h-a2.h,b.h-b2.h)/(2.*e*uTile); vec3 n=normalize(vec3(-g,1.));
  float cv=(a.h+a2.h+b.h+b2.h)*.25-m.h; float ao=clamp(1.-cv/(e*uTile.x)*1.6,.45,1.);
  if(uPhK.x>.5){ vec2 q=(pn.xy*2.-1.)*uPhK.z; n.xy=uPhK.y>.5?q:clamp(n.xy+q,-.95,.95); ao=uPhK.y>.5?pn.z:ao*mix(1.,pn.z,uPhK.z); }
  float hi=.5; if(uDeep.x>0.) hi=uPhK.x<.5?clamp(.5+(m.h-uDeep.y)/uDeep.x,0.,1.):uPhK.y>.5?pr.g:clamp(.5+(m.h-uDeep.y)/uDeep.x*.7+(pr.g-.5)*.5*uPhK.z,0.,1.); // высота: 1 — верх, 0 — дно шва
  o=vec4(n.xy*.5+.5,ao,hi);
}`;

const press = (size) => {
  const mat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false,
    uniforms: { uLayer: { value: 0 }, uPass: { value: 0 }, uTile: { value: new THREE.Vector2() }, uTexel: { value: 1 / size }, uPh: { value: null }, uPhN: { value: null }, uPhR: { value: null }, uRough: { value: new THREE.Vector2() }, uDeep: { value: new THREE.Vector2() }, uPhK: { value: new THREE.Vector4() }, uMean: { value: new THREE.Vector3(1, 1, 1) }, uGoal: { value: new THREE.Vector3(1, 1, 1) } },
    vertexShader: 'in vec3 position; in vec2 uv; out vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }',
    fragmentShader: FRAG,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat), scene = new THREE.Scene(), cam = new THREE.Camera();
  quad.frustumCulled = false; scene.add(quad); return { mat, scene, cam, quad };
};

/** Проявить фото поверх уже запечённых слоёв, по одному за кадр. tex.turn отменяет прошлую проявку. */
export async function developPhotos(renderer, tex, size) {
  const turn = tex.turn = (tex.turn || 0) + 1, { mat, scene, cam, quad } = press(size), U = mat.uniforms; let done = 0, pair = null;
  const load = (bmp) => { const t = new THREE.Texture(bmp); t.flipY = false; t.colorSpace = THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; t.needsUpdate = true; return t; };
  const drop = () => { if (pair) for (const t of pair.t) { t.image.close?.(); t.dispose(); } pair = null; };
  const files = [...new Set(PHOTO.map((p) => p.file))], got = new Map(); let next = 0; // качаем по четыре, чтобы не держать всё в памяти
  const pull = () => { while (next < files.length && got.size < 4) { const f = files[next++]; got.set(f, shot(f).catch((e) => { console.warn('фото', e.message); return null; })); } }; pull();
  for (const p of PHOTO) {
    if (pair?.file !== p.file) { drop(); const b = await got.get(p.file); got.delete(p.file); pull(); if (tex.turn !== turn) { b?.forEach((x) => x.close?.()); break; } if (!b) { pair = { file: p.file, t: [] }; continue; } pair = { file: p.file, t: b.map(load) }; }
    if (!pair.t.length) continue;
    U.uLayer.value = p.layer; U.uPh.value = pair.t[0]; U.uPhN.value = pair.t[1]; U.uPhR.value = pair.t[2]; U.uRough.value.set(p.rough, p.span); U.uDeep.value.fromArray(DEEP[LAYERS[p.layer][0]] || [0, 0]); U.uPhK.value.set(1, p.own, p.k, 0); U.uMean.value.fromArray(p.mean); U.uGoal.value.fromArray(p.goal); U.uTile.value.set(LAYERS[p.layer][1], LAYERS[p.layer][2]);
    const old = renderer.getRenderTarget();
    tex.rt.forEach((rt, pass) => { U.uPass.value = pass; rt.texture.generateMipmaps = false; renderer.setRenderTarget(rt, p.layer); renderer.render(scene, cam); });
    renderer.setRenderTarget(old); done++;
    await new Promise((r) => setTimeout(r, 0));
  }
  drop(); for (const b of got.values()) b.then((x) => x?.forEach((q) => q.close?.()));
  if (done && tex.turn === turn) { const old = renderer.getRenderTarget(), v = quad.visible; quad.visible = false; const clear = renderer.autoClear; renderer.autoClear = false; for (const rt of tex.rt) { rt.texture.generateMipmaps = true; renderer.setRenderTarget(rt, 0); renderer.render(scene, cam); } renderer.autoClear = clear; quad.visible = v; renderer.setRenderTarget(old); }
  mat.dispose(); quad.geometry.dispose(); return done;
}

/** Запечь все слои. Возвращает { albedo, normal, scale } — массивы текстур и масштабы повтора. */
export function bakeTextures(renderer, size, into) {
  const n = LAYERS.length;
  const make = () => {
    const rt = new THREE.WebGLArrayRenderTarget(size, size, n, { depthBuffer: false, type: THREE.UnsignedByteType, format: THREE.RGBAFormat, generateMipmaps: false, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
    rt.texture.wrapS = rt.texture.wrapT = THREE.RepeatWrapping;
    rt.texture.anisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy());
    rt.texture.colorSpace = THREE.NoColorSpace;
    return rt;
  };
  const albedo = into ? into.rt[0] : make(), normal = into ? into.rt[1] : make();
  if (into) { albedo.setSize(size, size, n); normal.setSize(size, size, n); }
  const { mat, scene, cam, quad } = press(size);
  if (into) into.turn = (into.turn || 0) + 1;
  const old = renderer.getRenderTarget();
  for (const [pass, rt] of [[0, albedo], [1, normal]]) for (let i = 0; i < n; i++) {
    mat.uniforms.uLayer.value = i; mat.uniforms.uPass.value = pass;
    mat.uniforms.uTile.value.set(LAYERS[i][1], LAYERS[i][2]); mat.uniforms.uDeep.value.fromArray(DEEP[LAYERS[i][0]] || [0, 0]);
    rt.texture.generateMipmaps = i === n - 1;   // мипы один раз, после последнего слоя
    renderer.setRenderTarget(rt, i);
    renderer.render(scene, cam);
  }
  renderer.setRenderTarget(old);
  mat.dispose(); quad.geometry.dispose();
  if (into) return into;
  return { rt: [albedo, normal], albedo: albedo.texture, normal: normal.texture, scale: LAYERS.map(([, u, v]) => new THREE.Vector2(1 / u, 1 / v)) };
}
