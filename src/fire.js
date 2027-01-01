// Пожар: очаги сидят на мебели, рамах, дверях, занавесках, паркете и машинах, греют соседей и перекидываются.
// Пламя — процедурные языки, дым тянется к окнам, стены постепенно коптятся, прогоревшее рассыпается.

import * as THREE from 'three';
import { clamp, lerp, hash } from './core/math.js';
import { bounds } from './destruction/DestructionWorld.js';
import { L } from './world/layers.js';

const RATE = [0, 0.45, 1, 2.3], LIMIT = [0, 26, 64, 110], MAXQ = 760;
const DECOR = { cloth: 6, window: 20, door: 26 };
const R1 = Math.random, rr = (a, b) => a + (b - a) * R1();

export class Fire {
  constructor({ scene, fx, world, R }) {
    Object.assign(this, { fx, world });
    this.ray = new R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
    this.nodes = []; this.level = 2; this.t = 0; this.slowT = 0; this.power = 0;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    this.at = ['aP', 'aH'].map((n) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(MAXQ * 4), 4); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, a); return a; });
    const U = fx.uniforms; this.uT = { value: 0 };
    const mat = new THREE.ShaderMaterial({
      uniforms: { uT: this.uT, uDepth: U.uDepth, uNF: U.uNF, uRes: U.uRes }, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, premultipliedAlpha: true,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: /* glsl */`
        attribute vec4 aP, aH; varying vec2 q; varying vec3 h; varying float vZ;
        void main(){ q=position.xy; h=aH.yzw; vec3 r=normalize(vec3(viewMatrix[0].x,0.,viewMatrix[2].x)); vec3 up=normalize(vec3(0.,1.,0.)+vec3(viewMatrix[0].y,viewMatrix[1].y,viewMatrix[2].y)*.45);
          vec3 w=aP.xyz+r*q.x*aP.w+up*q.y*aH.x; vec4 mv=viewMatrix*vec4(w,1.); vZ=-mv.z; gl_Position=projectionMatrix*mv; }`,
      fragmentShader: /* glsl */`
        varying vec2 q; varying vec3 h; varying float vZ; uniform float uT; uniform sampler2D uDepth; uniform vec2 uNF, uRes;
        float hh(vec2 p){ vec3 a=fract(vec3(p.xyx)*.1031); a+=dot(a,a.yzx+33.33); return fract((a.x+a.y)*a.z); }
        float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hh(i),hh(i+vec2(1,0)),f.x),mix(hh(i+vec2(0,1)),hh(i+vec2(1,1)),f.x),f.y); }
        float fbm(vec2 p){ return n(p)*.5+n(p*2.07+3.)*.28+n(p*4.3+9.)*.15+n(p*8.9)*.07; }
        void main(){
          float z=texture2D(uDepth, gl_FragCoord.xy/uRes).x, sz=uNF.x*uNF.y/(uNF.y-z*(uNF.y-uNF.x));
          float soft=clamp((sz-vZ)/.22+.25,0.,1.)*smoothstep(.12,.7,vZ); if(soft<=0.) discard;
          float t=uT*(1.35+.5*fract(h.x*7.7)), s=h.x*61.;
          float big=fbm(vec2(q.x*1.15+s, q.y*1.5-t*1.25)), fine=fbm(vec2(q.x*3.1-s, q.y*3.0-t*2.6));
          float sway=(big-.5)*1.25*q.y+(fine-.5)*.42*sqrt(q.y)+sin(t*1.7+s)*.10*q.y;
          float x=q.x*1.12+sway, w=mix(.80,.10,pow(q.y,.9))*(.45+.95*big);
          float f=(1.-abs(x)/max(w,.02))*.75+(fine-.5)*1.9-q.y*.55+.20;           // тело языка с отрывающимися клочьями
          f*=smoothstep(1.,.72,abs(q.x))*smoothstep(1.,.80,q.y)*smoothstep(-.01,.05,q.y);
          float i=clamp(f*1.25,0.,1.); if(i<.02) discard; i*=soft;
          float heat=clamp(i*1.15-q.y*.38,0.,1.);
          vec3 c=mix(vec3(.85,.10,.010),vec3(1.,.33,.045),smoothstep(.05,.40,heat)); c=mix(c,vec3(1.,.66,.20),smoothstep(.38,.78,heat)); c=mix(c,vec3(1.,.86,.50),smoothstep(.86,1.05,heat));
          c*=(.50+2.1*heat*heat)*h.y*smoothstep(0.,.25,i);
          gl_FragColor=vec4(c*i, i*.55*h.y);
        }`,
    });
    this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 2; g.instanceCount = 0;
    fx.scene.add(this.mesh);
    // число ламп постоянное: иначе пришлось бы перекомпилировать все материалы
    this.lights = [0, 1, 2].map(() => { const l = new THREE.PointLight(0xff9350, 0, 8.5, 1.8); scene.add(l); return l; });
    this.glow = U.uFire.value;
  }

  /** Привязать к свежепостроенным домам. */
  bind({ D, views, cars }) {
    this.clear(); this.D = D; this.views = views; this.cars = cars;
  }
  /** Что в доме загорается на месте: рамы, двери, занавески. Список составляем, когда понадобится. */
  burnables(b) { if (b.burn) return b.burn; b.burn = []; for (const el of b.elements) for (const d of el.decor) if (DECOR[d.kind]) b.burn.push({ b, el, d }); return b.burn; }
  /** Дом переехал. */
  moved(b) { if (b.burn) for (const q of b.burn) q.w = null; }
  *frames(P, r) { for (const b of this.D.buildings) if (b.gap(P) < r) yield* this.burnables(b); }
  clear() { this.nodes.length = 0; for (const l of this.lights) l.intensity = 0; this.glow.forEach((g) => (g.w = 0)); this.mesh.geometry.instanceCount = 0; this.power = 0; }

  get rate() { return RATE[this.level]; }

  // ------------------------------------------------------------ поджиг
  add(host, o) {
    if (!this.level || host.ref.fire || this.nodes.length >= LIMIT[this.level]) return null;
    const n = { host, heat: 0.12, grow: 0.22, fuel: 15, x: 0, y: 0, z: 0, ex: 0.3, ey: 0.3, ez: 0.3, seed: R1(), smoke: R1(), t: 0, top: 1e9, out: null, next: R1(), ...o };
    n.max = n.fuel *= this.level === 3 ? 1.5 : 1;
    host.ref.fire = n;
    if (!this.track(n)) { host.ref.fire = null; return null; }
    this.probe(n); this.nodes.push(n);
    return n;
  }
  prop(p, heat = 0.12) { return p.fuel && p.alive ? this.add({ kind: 'prop', ref: p }, { fuel: p.fuel * rr(0.8, 1.3), heat }) : null; }
  frame(q, heat = 0.12) { return q.d.gone ? null : this.add({ kind: 'decor', ref: q.d, q }, { fuel: DECOR[q.d.kind] * rr(0.8, 1.3), heat, grow: q.d.kind === 'cloth' ? 1.2 : 0.22 }); }
  car(c, heat = 0.3) { return c.ash ? null : this.add({ kind: 'car', ref: c }, { fuel: rr(34, 50), heat, grow: 0.3 }); }
  /** Очаг на полу: лужа горючего, паркет, хлам. */
  spot(x, y, z, r = 0.5, fuel = 14, heat = 0.3) {
    const o = this.down(x, y, z, 3.2); if (!o) return null;
    return this.add({ kind: 'spot', ref: {} }, { x, y: o.y, z, ex: r, ey: 0.05, ez: r, fuel: fuel * rr(0.7, 1.3), heat });
  }

  down(x, y, z, d) {
    const r = this.ray; Object.assign(r.origin, { x, y: y + 0.15, z }); Object.assign(r.dir, { x: 0, y: -1, z: 0 });
    const h = this.world.castRay(r, d + 0.15, true); return h ? { y: y + 0.15 - h.timeOfImpact, obj: this.D.byCollider.get(h.collider.handle) } : null;
  }

  /** Залило водой. */
  quench(x, y, z, r) { for (const n of this.nodes) if (n.y < y && Math.hypot(n.x - x, n.z - z) < r) { n.fuel = Math.min(n.fuel, 0.4); n.heat *= 0.5; } }

  /** Взрыв поджигает всё горючее вокруг: чем ближе, тем вернее. */
  blast(P, r, chance) {
    if (!this.level) return;
    const k = chance * this.rate;
    const roll = (d, m = 1, w = P) => R1() < k * m * (1 - d / r) ** 0.7 * (d > 1.5 && this.D.blocked(P, w, d) ? 0.12 : 1); // за целой стеной загорается редко
    const dist = (x, y, z) => Math.hypot(x - P[0], y - P[1], z - P[2]);
    const later = (fn) => this.D.after(rr(0.05, 1.3), fn);
    for (const p of this.D.around(P, r)) { if (!p.fuel) continue; const t = p.body.translation(), d = dist(t.x, t.y + 0.4, t.z); if (d < r && roll(d, 1, [t.x, t.y + 0.5, t.z])) later(() => this.prop(p)); }
    for (const q of this.frames(P, r)) { if (q.d.gone) continue; const w = (q.d.host || q.b).toWorld(bounds(q.d).c), d = dist(...w); if (d < r && roll(d, q.d.kind === 'cloth' ? 1.3 : 0.8, w)) later(() => this.frame(q)); }
    for (const c of this.cars.list) { const t = c.rb.translation(), d = dist(t.x, t.y, t.z); if (d < r * 0.8 && roll(d)) later(() => this.car(c)); }
    for (let i = 0; i < 3 + k * 4; i++) if (R1() < k * 0.8) { const a = rr(0, 6.28), s = rr(0.3, r * 0.6); later(() => this.spot(P[0] + Math.cos(a) * s, P[1] + 0.3, P[2] + Math.sin(a) * s, rr(0.25, 0.6), rr(7, 18))); }
  }

  // ------------------------------------------------------------ жизнь очага
  /** Положение очага вслед за предметом. false — гореть больше нечему. */
  track(n) {
    const { host } = n, o = host.ref;
    if (host.kind === 'prop') {
      if (!o.alive) return false;
      const t = o.body.translation(), q = o.body.rotation(), [sx, sy, sz] = o.size, up = o.centered ? 0 : sy / 2;
      const ux = 2 * (q.x * q.y - q.z * q.w), uy = 1 - 2 * (q.x * q.x + q.z * q.z), uz = 2 * (q.y * q.z + q.x * q.w); // ось «вверх» предмета
      n.x = t.x + ux * up; n.y = t.y + uy * up; n.z = t.z + uz * up;
      const s = Math.abs(2 * (q.y * q.w + q.x * q.z)), lay = 1 - Math.abs(uy);
      n.ex = lerp(lerp(sx, sz, s), sy, lay * Math.abs(ux)) / 2; n.ez = lerp(lerp(sz, sx, s), sy, lay * Math.abs(uz)) / 2; n.ey = lerp(sy, Math.min(sx, sz), lay) / 2;
    } else if (host.kind === 'decor') {
      if (o.gone) return false;
      const B = bounds(o), { b } = host.q, w = (o.host || b).toWorld(B.c), s = Math.abs(Math.sin(b.yaw)) > 0.5;
      n.x = w[0]; n.y = w[1]; n.z = w[2]; n.ex = (s ? B.size[2] : B.size[0]) / 2; n.ez = (s ? B.size[0] : B.size[2]) / 2; n.ey = B.size[1] / 2;
    } else if (host.kind === 'car') {
      const t = o.rb.translation(); n.x = t.x; n.y = t.y + 0.25; n.z = t.z; n.ex = 0.95; n.ez = 0.95; n.ey = 0.3;
    }
    return true;
  }

  /** Потолок над огнём и сторона, куда тянет дым. */
  probe(n) {
    const r = this.ray; Object.assign(r.origin, { x: n.x, y: n.y + n.ey + 0.1, z: n.z }); Object.assign(r.dir, { x: 0, y: 1, z: 0 });
    const h = this.world.castRay(r, 4, n.host.kind === 'decor'); n.top = h ? n.y + n.ey + 0.1 + h.timeOfImpact : 1e9;
    n.out = null; n.view = null;
    for (const b of this.D.buildings) { if (b.gap([n.x, n.y, n.z]) > 4) continue; const v = this.views.get(b);
      const q = b.toRest([n.x, n.y, n.z]); if (q[0] < -3 || q[0] > b.size.len + 3 || Math.abs(q[2]) > b.size.depth + 4 || q[1] > b.size.height + 2) continue;
      n.view = v;
      if (q[0] > 0 && q[0] < b.size.len && Math.abs(q[2]) < b.size.depth) { const s = Math.sign(q[2]) || 1; n.out = [Math.sin(b.yaw) * s, Math.cos(b.yaw) * s]; }
    }
  }

  spread(n) {
    const k = this.rate * n.heat, { D } = this;
    const near = (x, y, z, ex, ez, ey) => { const dx = Math.max(0, Math.abs(x - n.x) - ex - n.ex), dz = Math.max(0, Math.abs(z - n.z) - ez - n.ez), dy = y - n.y, v = dy > 0 ? Math.max(0, dy - ey - n.ey) * 0.55 : Math.max(0, -dy - ey - n.ey) * 1.6; return Math.hypot(dx, dz, v); };
    const clear = (x, y, z) => !D.blocked([n.x, n.y + n.ey * 0.5, n.z], [x, y, z], Math.hypot(x - n.x, y - n.y - n.ey * 0.5, z - n.z));
    for (const p of D.around([n.x, n.y, n.z], 3.4)) {
      if (!p.fuel || p.fire) continue; const t = p.dormant ? p.at : p.body.translation(); if (Math.abs(t.x - n.x) > 3.4 || Math.abs(t.z - n.z) > 3.4 || Math.abs(t.y - n.y) > 3) continue;
      const d = near(t.x, t.y + p.size[1] / 2, t.z, p.size[0] / 2, p.size[2] / 2, p.size[1] / 2); if (d < 1.1 && R1() < 0.16 * k * (1.2 - d) && clear(t.x, t.y + p.size[1] / 2, t.z)) this.prop(p);
    }
    for (const q of this.frames([n.x, n.y, n.z], 3.5)) {
      const { d } = q; if (d.gone || d.fire) continue; const B = bounds(d), w = d.host ? d.host.toWorld(B.c) : (q.w ??= q.b.toWorld(B.c));
      if (Math.abs(w[0] - n.x) > 3 || Math.abs(w[2] - n.z) > 3) continue;
      const up = w[1] - n.y, e = near(w[0], w[1], w[2], 0.4, 0.4, B.size[1] / 2);
      if (e < 1 && R1() < (d.kind === 'cloth' ? 0.4 : 0.13) * k * (1.1 - e) && clear(...w)) this.frame(q);
      else if (n.host.kind === 'decor' && up > 1.5 && up < 3.3 && Math.hypot(w[0] - n.x, w[2] - n.z) < 0.9 && R1() < 0.035 * k) this.frame(q); // по фасаду на этаж выше
    }
    for (const c of this.cars.list) { const t = c.rb.translation(); if (!c.fire && Math.hypot(t.x - n.x, t.y - n.y, t.z - n.z) < 2.3 && R1() < 0.1 * k) this.car(c); }
    if (R1() < 0.10 * k && n.ey < 1.2) { // по паркету и хламу
      const a = rr(0, 6.28), x = n.x + Math.cos(a) * (n.ex + 0.5), z = n.z + Math.sin(a) * (n.ez + 0.5), o = this.down(x, n.y - n.ey + 0.3, z, 0.8);
      if (o?.obj && (o.obj.isProp || o.obj.el?.front === L.PARQUET)) this.spot(x, n.y - n.ey + 0.3, z, rr(0.25, 0.5), rr(8, 16), 0.1);
    }
  }

  /** Раз в ~0.3 с: топливо, копоть, стёкла, соседи. */
  think(n, dt) {
    const { D } = this, o = n.host.ref, burnt = 1 - n.fuel / n.max;
    if (n.host.kind === 'prop') { const v = this.views.get(o.building); if (!o.metal) v?.char(o, clamp(burnt * 1.1, 0.03, 0.97)); }
    if (n.host.kind === 'car') this.cars.scorch(o, dt, n);
    if (n.view) {
      const q = n.view.b.toRest([n.x, n.y + n.ey + 0.35, n.z]); const hide = n.host.kind !== 'car' && n.view.volume.within(q, 1.6); n.view.volume.burn(q, 0.8 + n.heat * 0.9 + n.ex * 0.4, 0.030 * n.heat * (dt / 0.3), 0, 0, 1, hide);
      if (R1() < 0.3) this.rubble?.scorch(n.x, n.y, n.z, 1 + n.ex, 0.3 * n.heat); if (n.heat > 0.5 && R1() < 0.05) this.onPeel?.([n.x, n.y + 1, n.z]); // жар отслаивает обои
      if (n.top < 50) { q[1] = Math.min(q[1] + 1.2, n.top - 0.05 - n.view.b.pos[1]); n.view.volume.burn(q, hide ? 1.9 : 1.3, 0.022 * n.heat * (dt / 0.3), 0, 0, 1, hide); }
      if (R1() < 0.10 * n.heat) { const p = n.view.b.toRest([n.x, n.y, n.z]); for (const el of n.view.b.elements) for (const g of el.glass) if (!g.broken && Math.hypot(g.c[0] - p[0], g.c[1] - p[1], g.c[2] - p[2]) < 1.5 && R1() < 0.5) D.breakGlass(n.view.b, g, g.decor.host); }
    }
    if (n.host.kind === 'spot' && !this.down(n.x, n.y, n.z, 0.6)) { n.fuel = 0; return; }
    if (n.heat > 0.35) this.spread(n);
    if (R1() < 0.2) this.probe(n);
  }

  /** Прогорело. */
  finish(n) {
    const { host } = n, o = host.ref; o.fire = null;
    if (host.kind === 'prop' && o.alive) { o.char = 1; this.D.removeProp(o, true, { power: 0.15, burnt: true }); }
    if (host.kind === 'decor' && !o.gone) { o.char = 1; this.D.breakDecor(host.q.b, host.q.el, o, null, 0.15); }
    if (host.kind === 'car') this.cars.burnout(o);
  }

  update(dt, cam) {
    this.t += dt; this.uT.value = this.t % 600;
    const fx = this.fx, N = this.nodes, [P, H] = this.at.map((a) => a.array), cp = cam.position;
    let m = 0, total = 0;
    for (const n of N) total += n.heat * (1 + n.ex + n.ez);
    const smokeK = fx.mult * Math.min(1, 15 / Math.max(1, total));
    this.power = 0; this.hurt = 0; let think = 2 + Math.ceil(N.length * dt * 4);
    for (let i = N.length - 1; i >= 0 && dt > 0; i--) {
      const n = N[i];
      n.t += dt; n.next -= dt;
      const alive = this.track(n);
      n.fuel -= dt * (0.35 + 0.65 * n.heat);
      const want = n.fuel > 0 ? 1 : 0, tail = clamp(n.fuel / (n.max * 0.3), 0, 1);
      n.heat = clamp(n.heat + (want ? n.grow * (0.25 + n.heat) : -0.6) * dt, 0, 0.25 + 0.75 * tail);
      if (!alive || n.fuel <= 0) { if (alive) this.finish(n); else n.host.ref.fire = null; N[i] = N[N.length - 1]; N.pop(); continue; }
      if (n.next <= 0 && think-- > 0) { const late = Math.min(0.9, 0.3 - n.next); n.next = rr(0.27, 0.33); this.think(n, late); } // думают по очереди: большой пожар не должен дёргать кадр
      const d = Math.hypot(n.x - cp.x, n.y - cp.y, n.z - cp.z), size = n.heat * (0.6 + n.ex + n.ez);
      this.power += size / (1 + d * d * 0.02);
      if (d < 1.3) this.hurt = Math.max(this.hurt, n.heat * (1.3 - d));
      // дым: в комнате ползёт под потолком к окну, снаружи встаёт столбом
      n.smoke += dt * smokeK * n.heat * (1.6 + 1.5 * (n.ex + n.ez));
      while (n.smoke > 1) {
        n.smoke--; const c = rr(0.022, 0.06), o = n.out, v = o ? rr(0.7, 1.7) : rr(-0.3, 0.3);
        fx.add(n.x + rr(-n.ex, n.ex) * 0.8, Math.min(n.y + n.ey + rr(0.3, 0.8) * (0.5 + n.heat), n.top - 0.25), n.z + rr(-n.ez, n.ez) * 0.8, o ? o[0] * v + rr(-0.3, 0.3) : v, rr(0.9, 1.9), o ? o[1] * v + rr(-0.3, 0.3) : rr(-0.3, 0.3),
          { life: rr(5, 9.5), s0: rr(0.18, 0.4) * (0.7 + n.heat), s1: rr(1.3, 2.9) * (0.6 + 0.5 * n.heat), c: [c * 1.06, c, c * 0.95], a: 0.34 + 0.24 * n.heat, t: 0.42 * n.heat, cool: 5, drag: 0.35, lift: o ? 0.15 : 0.35, vent: 0.9, top: n.top - 0.3 });
      }
      if (R1() < dt * 7 * n.heat) fx.add(n.x + rr(-n.ex, n.ex), n.y + n.ey * rr(0, 1), n.z + rr(-n.ez, n.ez), rr(-0.7, 0.7), rr(1.2, 3.4), rr(-0.7, 0.7), { life: rr(0.7, 2.4), s0: 0.011, s1: 0.005, c: [1, 1, 1], a: 1, t: rr(0.55, 0.85), cool: 0.7, drag: 0.6, lift: rr(0, 1.1), spark: 1 });
      // языки
      const q = clamp(Math.round((2 + 2.3 * (n.ex + n.ez) + (n.ey > 0.5 ? 2 : 0)) * (d > 40 ? 0.5 : 1)), 2, 8), hs = (0.55 + 0.75 * Math.sqrt(n.ex + n.ez));
      for (let j = 0; j < q && m < MAXQ; j++) {
        const a = hash(j, n.seed * 1e6, 1), b = hash(j, n.seed * 1e6, 2), c = hash(j, n.seed * 1e6, 3), fl = 0.82 + 0.18 * Math.sin(this.t * (7 + a * 5) + b * 30), k = n.heat * (0.55 + 0.45 * b) * fl, o = m++ * 4;
        P[o] = n.x + (a * 2 - 1) * n.ex * 0.85; P[o + 1] = n.y - n.ey * 0.95 + (n.ey > 0.25 ? n.ey * 1.8 * c * (0.35 + 0.65 * n.heat) : 0); P[o + 2] = n.z + (hash(j, n.seed * 1e6, 4) * 2 - 1) * n.ez * 0.85;
        const hgt = Math.min(hs * (0.7 + 0.8 * c) * (0.25 + 0.9 * k), n.top - P[o + 1] + (n.host.kind === 'decor' ? 0.1 : 0.5)); P[o + 3] = (0.24 + 0.46 * hs * (0.5 + b)) * (0.4 + 0.65 * k);
        H[o] = Math.max(0.1, hgt); H[o + 1] = a + b * 3; H[o + 2] = clamp(k * 1.5, 0, 1); H[o + 3] = 0;
      }
    }
    if (dt > 0) { for (const a of this.at) { a.clearUpdateRanges(); a.addUpdateRange(0, m * 4); a.needsUpdate = true; } this.mesh.geometry.instanceCount = m; }
    fx.visible ||= this.mesh.geometry.instanceCount > 0;
    this.shine(dt, cp);
  }

  /** Три лампы ходят за самыми заметными скоплениями огня. */
  shine(dt, cp) {
    this.slowT -= dt;
    if (this.slowT <= 0) {
      this.slowT = 0.25;
      const s = this.nodes.map((n) => ({ n, w: (n.heat * (0.5 + n.ex + n.ez)) / (1 + ((n.x - cp.x) ** 2 + (n.y - cp.y) ** 2 + (n.z - cp.z) ** 2) / 120) })).sort((a, b) => b.w - a.w), used = [];
      for (const { n } of s) { if (used.length === 3) break; if (used.every((u) => Math.hypot(u.n.x - n.x, (u.n.y - n.y) * 1.6, u.n.z - n.z) > 3.2)) used.push({ n, e: 0 }); }
      for (const q of this.nodes) for (const u of used) if (Math.hypot(u.n.x - q.x, (u.n.y - q.y) * 1.6, u.n.z - q.z) < 3.2) { u.e += q.heat * (0.4 + q.ex + q.ez); break; }
      this.want = used;
    }
    this.lights.forEach((l, i) => {
      const u = this.want?.[i], g = this.glow[i];
      if (!u || !this.nodes.length) l.intensity *= Math.exp(-dt * 4);
      else {
        const { n } = u, far = l.position.distanceToSquared(n) > 9; if (far && l.intensity > 2) { l.intensity *= Math.exp(-dt * 9); } else {
          if (far) l.position.set(n.x, n.y + n.ey + 0.5, n.z); else { const k = 1 - Math.exp(-dt * 5); l.position.x = lerp(l.position.x, n.x, k); l.position.y = lerp(l.position.y, n.y + n.ey * 0.6 + 0.55, k); l.position.z = lerp(l.position.z, n.z, k); }
          const f = 0.78 + 0.14 * Math.sin(this.t * 11 + i * 2) + 0.12 * Math.sin(this.t * 23.7 + i * 5) + 0.08 * Math.sin(this.t * 41 + i);
          l.intensity = lerp(l.intensity, Math.min(38, 10 * u.e) * f, 1 - Math.exp(-dt * 14));
        }
      }
      g.set(l.position.x, l.position.y, l.position.z, l.intensity * (l.userData.lamp ? 0.007 : 0.035)); // уличный фонарь подсвечивает дым слабо, пожар — сильно
    });
  }
}
