// Соседняя застройка: сотни настоящих контуров вокруг района. Она стоит фоном и не рушится, поэтому стены — простые плоскости,
// а окна, швы панелей и балконы рисует видеочип. Дома собраны в куски по 300 м: что не в кадре, то не рисуется.

import * as THREE from 'three';
import { pocked } from '../render/pocks.js';
import { makeRng } from '../core/math.js';
import { SNOW } from '../render/mood.js';
import { LIT } from '../render/light.js';

const Q = 300, SOLID = 620; // сторона куска; дальше этого соударения не нужны
const PANEL = [0xc9c4b6, 0xbfc2bd, 0xd2c8b0, 0xb9b6ac, 0xc8bca6], BRICK = [0xb98f74, 0xc9b08c, 0xd8cdb8, 0xa87e66], LOW = [0xd8cdb8, 0xc2b8a4, 0xb0a898, 0xc8b898, 0xd6d2c6], ROOF = [0x6a4a40, 0x54585c, 0x4c5a4c, 0x7a5a48], FLAT = [0x45434a, 0x4a4845, 0x504c46];

// Волны взрывов [x, z, докуда достала]: окна дальних домов гаснут по ним прямо в шейдере
const WAVES = { value: Array.from({ length: 6 }, () => new THREE.Vector3()) };

export class Around {
  constructor({ scene, world, RAPIER: R, tex, list, uV }) {
    this.list = list; const rng = makeRng(417), parts = new Map(), C = new THREE.Color();
    for (const h of list) {
      const [cx, cz, hx, hz, a] = h.box, key = `${Math.round(cx / Q)},${Math.round(cz / Q)}`; let B = parts.get(key); if (!B) parts.set(key, B = { p: [], n: [], c: [], w: [], k: [] });
      const area = Math.abs(h.pts.reduce((s, p, i) => { const q = h.pts[(i + 1) % h.pts.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2, house = h.floors <= 2 && area < 230, shed = h.floors <= 1 && area < 60;
      h.h = shed ? 2.5 : house ? 2.9 * h.floors + 0.4 : h.floors * (h.floors < 5 ? 3.3 : 2.8) + 0.9; const seed = rng(), type = shed ? 3 : house ? 2 : h.floors > 4 ? (rng() < 0.55 ? 0 : 1) : 1, col = C.set((type === 0 ? PANEL : type === 1 && h.floors > 4 ? BRICK : LOW)[rng.int(type === 1 && h.floors > 4 ? 4 : 5)]).clone().multiplyScalar(0.86 + rng() * 0.2);
      const pts = THREE.ShapeUtils.isClockWise(h.pts.map(([x, z]) => new THREE.Vector2(x, z))) ? [...h.pts].reverse() : h.pts; // обход один для всех: наружу смотрит (dz, −dx)
      const v = (x, y, z, nx, ny, nz, u, len, t, q = col) => { B.p.push(x, y, z); B.n.push(nx, ny, nz); B.c.push(q.r, q.g, q.b); B.w.push(u, y, len, h.h); B.k.push(seed, t); };
      h.walls = pts.map(([x, z], i) => { const [X, Z] = pts[(i + 1) % pts.length], l = Math.hypot(X - x, Z - z) || 1, nx = (Z - z) / l, nz = -(X - x) / l, V = [[x, 0, z, 0], [x, h.h, z, 0], [X, h.h, Z, l], [X, 0, Z, l]]; for (const k of [0, 1, 2, 0, 2, 3]) v(V[k][0], V[k][1], V[k][2], nx, 0, nz, V[k][3], l, type); return [x, z, X, Z, l, nx, nz]; });
      const c = Math.cos(a), s = Math.sin(a), at = (q, w) => [cx + q * c + w * s, cz - q * s + w * c];
      if (house && area / (4 * hx * hz) > 0.72) { // вальмовая крыша со свесом
        const q = C.set(ROOF[rng.int(4)]).clone(), e = shed ? 0.2 : 0.45, H = Math.min(hx, hz) * (shed ? 0.35 : 0.72), r = Math.max(0, Math.abs(hx - hz)), X = hx + e, Z = hz + e, y = h.h - 0.05, ridge = hx > hz ? [at(-r, 0), at(r, 0)] : [at(0, -r), at(0, r)], K = [at(-X, -Z), at(X, -Z), at(X, Z), at(-X, Z)], P = (p, d) => [p[0], y + d, p[1]];
        const tri = (A, D, E) => { const ux = D[0] - A[0], uy = D[1] - A[1], uz = D[2] - A[2], wx = E[0] - A[0], wy = E[1] - A[1], wz = E[2] - A[2]; let n = [uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx]; const f = n[1] < 0, m = (f ? -1 : 1) / (Math.hypot(...n) || 1); n = n.map((t) => t * m); for (const [x, yy, z] of f ? [A, E, D] : [A, D, E]) v(x, yy, z, ...n, 0, 0, 5, q); };
        const [r0, r1] = ridge.map((p) => P(p, H)), k = K.map((p) => P(p, 0)); if (hx > hz) { tri(k[0], k[1], r1); tri(k[0], r1, r0); tri(k[2], k[3], r0); tri(k[2], r0, r1); tri(k[3], k[0], r0); tri(k[1], k[2], r1); } else { tri(k[1], k[2], r1); tri(k[1], r1, r0); tri(k[3], k[0], r0); tri(k[3], r0, r1); tri(k[0], k[1], r0); tri(k[2], k[3], r1); }
      } else { const q = C.set(FLAT[rng.int(3)]).clone(), f = THREE.ShapeUtils.triangulateShape(pts.map(([x, z]) => new THREE.Vector2(x, z)), []); h.roof = f; for (const t of f) { const [A, D, E] = t.map((i) => pts[i]), up = (D[0] - A[0]) * (E[1] - A[1]) - (D[1] - A[1]) * (E[0] - A[0]) < 0; for (const p of up ? [A, D, E] : [A, E, D]) v(p[0], h.h - (house ? 0 : 0.7), p[1], 0, 1, 0, 0, 0, 4, q); }
        if (!house) for (const [x, z, X, Z, l, nx, nz] of h.walls) { const V = [[x, h.h, z], [x, h.h - 0.7, z], [X, h.h - 0.7, Z], [X, h.h, Z]]; for (const k of [0, 1, 2, 0, 2, 3]) v(...V[k], -nx, 0, -nz, 0, l, 4, col); } } // парапет изнутри
      if (Math.abs(cx) > SOLID || Math.abs(cz) > SOLID) continue;
      if (area / (4 * hx * hz) > 0.84) world.createCollider(R.ColliderDesc.cuboid(hx, h.h / 2, hz).setTranslation(cx, h.h / 2, cz).setRotation({ x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) }));
      else for (const t of h.roof || THREE.ShapeUtils.triangulateShape(pts.map(([x, z]) => new THREE.Vector2(x, z)), [])) { const d = R.ColliderDesc.convexHull(new Float32Array(t.flatMap((i) => [pts[i][0], 0, pts[i][1], pts[i][0], h.h, pts[i][1]]))); if (d) world.createCollider(d); }
    }
    const mat = this.mat = this.paint(tex, uV); this.parts = [...parts.values()].map((B) => {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(B.p, 3)); g.setAttribute('normal', new THREE.Int8BufferAttribute(B.n.map((q) => Math.round(q * 127)), 3, true)); g.setAttribute('color', new THREE.Uint8BufferAttribute(B.c.map((q) => Math.round(Math.min(1, q) * 255)), 3, true)); g.setAttribute('aW', new THREE.Float32BufferAttribute(B.w, 4)); g.setAttribute('aK', new THREE.Float32BufferAttribute(B.k, 2)); g.computeBoundingSphere();
      const me = new THREE.Mesh(g, mat); me.matrixAutoUpdate = false; me.receiveShadow = true; me.castShadow = true; me.layers.enable(LIT); scene.add(me); return me;
    });
  }

  /** Тип: 0 панельный, 1 кирпичный и общественный, 2 частный, 3 сарай, 4 плоская крыша, 5 скат. */
  paint(tex, uV) {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, envMapIntensity: 0.9 });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uV = uV; sh.uniforms.uB = WAVES; sh.uniforms.uSnow = SNOW; sh.uniforms.uAlb = { value: tex.albedo }; sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aW; attribute vec2 aK; varying vec4 vW4; flat varying vec2 vK; varying vec2 vXZ;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW4=aW; vK=aK; vXZ=position.xz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        varying vec4 vW4; flat varying vec2 vK; varying vec2 vXZ; uniform vec3 uV; uniform vec3 uB[6]; uniform float uSnow; uniform highp sampler2DArray uAlb; float gWin=0., gOn=0., gHue=0.;
        float h21(vec2 p){ p=fract(p*vec2(.1031,.1030)); p+=dot(p,p.yx+33.33); return fract((p.x+p.y)*p.x); }
        float slot(float x, float a, float b, float w){ return smoothstep(a-w,a+w,x)*(1.-smoothstep(b-w,b+w,x)); }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
        { float t=vK.y, s=vK.x*97.; vec2 uv=vW4.xy; float dirt=texture(uAlb,vec3((t<3.5?uv:vXZ)*.13,0.)).g;
          diffuseColor.rgb*=mix(.72,1.18,dirt);
          if (t<3.5) {
            float fh=t<.5||vW4.w>14.?2.8:t<1.5?3.3:2.9, pitch=t<.5?3.2:t<1.5?3.:2.6, bays=max(1.,floor(vW4.z/pitch)), base=t<1.5?.9:.5, fl=(uv.y-base)/fh, w=vW4.z/bays;
            vec2 cell=vec2(floor(uv.x/w),floor(fl)), f=vec2(fract(uv.x/w),fract(fl)), px=max(fwidth(uv)/vec2(w,fh),1e-4); float rnd=h21(cell+s), top=step(uv.y,vW4.w-.9)*step(0.,fl), soft=1.-smoothstep(.25,.8,max(px.x,px.y));
            float ww=t<1.5?.27:.19, sill=t<1.5?.27:.3, win=slot(f.x,.5-ww,.5+ww,px.x)*slot(f.y,sill,.8,px.y)*top*step(2.2,vW4.z)*(t>2.5?0.:1.);
            if (t<.5) { float q=min(min(f.x,1.-f.x)*w,min(f.y,1.-f.y)*fh), e=max(px.x*w,px.y*fh); diffuseColor.rgb*=1.-.28*(1.-smoothstep(.02,.03+e,q))*soft*top; }
            float col=mod(cell.x+floor(s),4.), balc=(t<1.5&&vW4.w>13.&&vW4.z>16.&&col<1.)?1.:0., bar=balc*slot(f.y,.0,.38,px.y)*slot(f.x,.06,.94,px.x)*top*step(1.,cell.y); // лоджии
            vec3 skin=mix(vec3(.42,.47,.50),mix(vec3(.55,.50,.40),vec3(.36,.42,.36),step(.5,rnd)),step(.35,rnd));
            if (balc>.5) { win=max(win,slot(f.x,.06,.94,px.x)*slot(f.y,.40,.92,px.y)*top*step(1.,cell.y)*step(.3,rnd)); diffuseColor.rgb*=1.-.45*slot(f.x,.05,.95,px.x)*slot(f.y,.38,.95,px.y)*top*step(1.,cell.y); }
            float frame=slot(f.x,.5-ww-.025,.5+ww+.025,px.x)*slot(f.y,sill-.02,.82,px.y)*top*step(2.2,vW4.z)*(t>2.5?0.:1.)*(1.-balc); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.62,.62,.58),frame*.8);
            win*=1.-.8*(1.-smoothstep(.008,.012+px.x,abs(f.x-.5)))*soft; diffuseColor.rgb=mix(diffuseColor.rgb,skin*mix(.8,1.1,dirt),bar);
            vec3 pane=mix(vec3(.02,.028,.036),vec3(.20,.18,.15),step(.55,h21(cell+s+9.))*step(f.x,.42+.3*rnd)); diffuseColor.rgb=mix(diffuseColor.rgb,pane,win); gWin=win; gHue=rnd; gOn=step(1.-uV.z*mix(.2,.8,uV.y),h21(cell*1.7+s+3.))*uV.x;
            for (int i=0;i<6;i++) if (uB[i].z>1. && h21(cell*2.3+s+float(i)*5.)>pow(distance(vXZ,uB[i].xy)/uB[i].z,1.6)) { diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.006),win); gWin=0.; } // здесь волна выбила стёкла
            diffuseColor.rgb*=mix(1.,.62,(1.-smoothstep(0.,.5,uv.y)))*mix(.82,1.,smoothstep(0.,3.,uv.y));
          } else if (t<4.5) diffuseColor.rgb*=.8+.35*texture(uAlb,vec3(vXZ*.05,0.)).r; else diffuseColor.rgb*=mix(.82,1.12,step(.5,fract(vW4.y*3.6))*(1.-smoothstep(.2,.6,fwidth(vW4.y)*3.6))+.4*dirt);
          if (t>3.5) diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.80,.84,.90),uSnow*smoothstep(.35,.6,dirt*.5+.45));
        }`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(roughness,.16,gWin);')
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=mix(vec3(1.,.62,.28),vec3(.9,.86,.72),fract(gHue*31.))*gWin*gOn*(.22+1.35*uV.y);');
    };
    return pocked(m);
  }

  /** Запомнить волну: шейдер гасит окна, до которых она достала. Помнит шесть самых сильных. */
  gust(p, r) { const B = WAVES.value, G = this.goal ??= [0, 0, 0, 0, 0, 0]; let k = 0; for (let i = 0; i < 6; i++) { if (Math.hypot(B[i].x - p.x, B[i].y - p.z) < 12 && G[i] > 1) { G[i] = Math.max(G[i], r); return; } if (G[i] < G[k]) k = i; } if (r > G[k]) { G[k] = r; B[k].set(p.x, p.z, 0.5); } }
  /** Волна бежит по дальним домам: стёкла гаснут рядами. */
  spread(dt) { if (this.goal) WAVES.value.forEach((b, i) => { if (b.z < this.goal[i]) b.z = Math.min(this.goal[i], b.z + 120 * dt); }); }
  mend() { this.goal = null; for (const b of WAVES.value) b.z = 0; }

  /** Ближайшая стена не дальше r от точки: { p, yaw } или null. */
  hit(p, r) {
    let best = null, m = r; for (const h of this.list) {
      if (Math.abs(h.box[0] - p.x) > h.box[2] + h.box[3] + r || Math.abs(h.box[1] - p.z) > h.box[2] + h.box[3] + r || p.y > h.h + 1) continue;
      for (const [x, z, X, Z, l, nx, nz] of h.walls) { const t = Math.max(0.5, Math.min(l - 0.5, ((p.x - x) * (X - x) + (p.z - z) * (Z - z)) / l)), a = x + ((X - x) * t) / l, b = z + ((Z - z) * t) / l, d = Math.hypot(a - p.x, b - p.z); if (d < m && l > 1.5) { m = d; best = { p: [a + nx * 0.04, Math.max(r * 0.4, Math.min(h.h - 0.3, p.y)), b + nz * 0.04], yaw: Math.atan2(nx, nz) }; } }
    }
    return best;
  }
}
