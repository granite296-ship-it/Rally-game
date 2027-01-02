// Пожар: очаги сидят на мебели, рамах, дверях, занавесках, паркете и машинах, греют соседей и перекидываются.
// Пламя объёмное (render/volumes.js), дым ползёт под потолком к ближайшему выбитому окну, стены коптятся, прогоревшее рассыпается.

import * as THREE from 'three';
import { clamp, lerp, hash } from './core/math.js';
import { bounds } from './destruction/DestructionWorld.js';
import { L } from './world/layers.js';
import { GREEN, SNOW } from './render/mood.js';

const RATE = [0, 0.45, 1, 2.3], CREEP = [0, 0.4, 1, 2.6], LIMIT = [0, 34, 96, 170];
const DECOR = { cloth: 6, window: 20, door: 26 };
const R1 = Math.random, rr = (a, b) => a + (b - a) * R1();

export class Fire {
  constructor({ scene, fx, vol, world, R }) {
    Object.assign(this, { fx, vol, world });
    this.ray = new R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
    this.nodes = []; this.level = this.creep = 2; this.t = 0; this.slowT = 0; this.power = 0;
    // число ламп постоянное: иначе пришлось бы перекомпилировать все материалы
    this.lights = [0, 1, 2].map(() => { const l = new THREE.PointLight(0xff9350, 0, 8.5, 1.8); scene.add(l); return l; });
    this.glow = fx.uniforms.uFire.value;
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
  clear() { this.nodes.length = this.calm = 0; for (const l of this.lights) l.intensity = 0; this.glow.forEach((g) => (g.w = 0)); this.power = 0; this.tongues = []; }

  /** Потушить всё сразу. Вещи остаются обугленными, а не рассыпаются; то, что собиралось вспыхнуть, уже не вспыхнет. */
  douse() {
    const n = this.nodes.length; this.calm = this.t + 7; let s = 0;
    for (const q of this.nodes) { q.out3 = true; q.fuel = Math.min(q.fuel, rr(0.1, 0.9)); if (s++ < 40) for (let i = 0; i < 2; i++) { const c = rr(0.55, 0.75); this.fx.add(q.x + rr(-q.ex, q.ex), q.y + q.ey, q.z + rr(-q.ez, q.ez), rr(-0.4, 0.4), rr(0.8, 1.8), rr(-0.4, 0.4), { wait: rr(0, 0.8), life: rr(2, 4.5), s0: 0.25, s1: rr(0.9, 1.7), c: [c, c, c], a: rr(0.18, 0.34), drag: 0.8, lift: 0.5, top: q.top - 0.1, way: q.way }); } }
    return n;
  }
  get rate() { return RATE[this.level]; }

  // ------------------------------------------------------------ поджиг
  add(host, o) {
    if (!this.level || this.t < (this.calm ?? 0) || host.ref.fire || this.nodes.length >= LIMIT[this.level]) return null; const own = this.span != null && this.t < this.until; if (own && !this.span) return null;
    const n = { host, heat: 0.08, grow: 0.032, fuel: 15, x: 0, y: 0, z: 0, ex: 0.3, ey: 0.3, ez: 0.3, seed: R1(), smoke: R1(), t: 0, top: 1e9, out: null, next: R1(), ...o };
    if (own) n.fuel = this.span * rr(0.8, 1.15), n.heat = Math.max(n.heat, Math.min(0.6, 2 / this.span)); else n.fuel *= this.level === 3 ? 1.5 : 1; n.max = n.fuel;
    host.ref.fire = n;
    if (!this.track(n)) { host.ref.fire = null; return null; }
    this.probe(n); this.nodes.push(n);
    return n;
  }
  prop(p, heat = 0.08) { return p.fuel && p.alive ? this.add({ kind: 'prop', ref: p }, { fuel: p.fuel * rr(2.4, 4), heat }) : null; }
  frame(q, heat = 0.08) { return q.d.gone ? null : this.add({ kind: 'decor', ref: q.d, q }, { fuel: DECOR[q.d.kind] * rr(1.2, 2), heat, grow: q.d.kind === 'cloth' ? 0.13 : 0.028 }); }
  car(c, heat = 0.3) { return c.ash ? null : this.add({ kind: 'car', ref: c }, { fuel: rr(60, 110), heat, grow: 0.07 }); }
  /** Очаг на полу: лужа горючего, паркет, хлам. */
  spot(x, y, z, r = 0.5, fuel = 14, heat = 0.3, oil = false) { // oil — разлито горючее; на голой земле без него горит пару секунд
    const o = this.down(x, y, z, 3.2); if (!o) return null;
    const wood = this.tinder(o.obj), dry = !o.obj && GREEN.value < 0.5 && SNOW.value < 0.3 && this.litter?.(x, z); if (!wood && !oil && !dry) return null;
    return this.add({ kind: 'spot', ref: {} }, { lies: wood, low: !wood, x, y: o.y, z, ex: r, ey: 0.05, ez: r, fuel: fuel * rr(0.7, 1.3) * (wood || oil ? 1 : 0.8), heat });
  }

  /** Есть ли чему гореть: вещь, паркет, дощатый пол. Кирпич, бетон, зелёная трава и снег не горят. */
  tinder(o) { return !!o && (!!(o.isProp && o.fuel) || (o.el?.kind === 'slab' && o.el.front === L.PARQUET)); }
  down(x, y, z, d) {
    const r = this.ray; Object.assign(r.origin, { x, y: y + 0.15, z }); Object.assign(r.dir, { x: 0, y: -1, z: 0 });
    const h = this.world.castRay(r, d + 0.15, true); return h ? { y: y + 0.15 - h.timeOfImpact, obj: this.D.byCollider.get(h.collider.handle) } : null;
  }

  /** Залило водой. */
  /** Порошок из огнетушителя: в шаре радиуса r пламя слабеет, k — сколько за один пшик. Сбитое не возвращается сразу. */
  chill(x, y, z, r, k) { for (const n of this.nodes) if (Math.abs(n.y + n.ey - y) < r + 0.8 && Math.hypot(n.x - x, n.z - z) < r + Math.max(n.ex, n.ez)) { n.heat *= 1 - k; n.fuel *= 1 - k * 0.55; if (n.heat < 0.16) { n.fuel = Math.min(n.fuel, 0.15); n.out3 = true; } } }
  /** Сколько секунд горит то, что подожгло вот это оружие: null — как обычно, 0 — совсем не горит. Действует на всё, что вспыхнет в ближайшие полторы секунды. */
  rule(sec) { this.span = sec; this.until = this.t + 1.5; }
  quench(x, y, z, r) { for (const n of this.nodes) if (n.y < y && Math.hypot(n.x - x, n.z - z) < r) { n.fuel = Math.min(n.fuel, 0.4); n.heat *= 0.5; } }

  /** Взрыв поджигает всё горючее вокруг: чем ближе, тем вернее. */
  /** lot — сколько вещей вправе зажечь один выстрел: граната не превращает комнату в печь, с неё начинается один огонёк. */
  blast(P, r, chance, lot = { n: 99 }) {
    if (!this.level) return;
    const k = chance * this.rate;
    const roll = (d, m = 1, w = P) => R1() < k * m * (1 - d / r) ** 0.7 * (d > 1.5 && this.D.blocked(P, w, d) ? 0.12 : 1); // за целой стеной загорается редко
    const dist = (x, y, z) => Math.hypot(x - P[0], y - P[1], z - P[2]);
    const later = (fn) => { if (lot.n-- > 0) this.D.after(rr(0.05, 1.3), fn); };
    for (const p of this.D.around(P, r)) { if (!p.fuel) continue; const t = p.body.translation(), d = dist(t.x, t.y + 0.4, t.z); if (d < r && roll(d, 1, [t.x, t.y + 0.5, t.z])) later(() => this.prop(p)); }
    for (const q of this.frames(P, r)) { if (q.d.gone) continue; const w = (q.d.host || q.b).toWorld(bounds(q.d).c), d = dist(...w); if (d < r && roll(d, q.d.kind === 'cloth' ? 1.3 : 0.8, w)) later(() => this.frame(q)); }
    for (const c of this.cars.list) { const t = c.rb.translation(), d = dist(t.x, t.y, t.z); if (d < r * 0.8 && roll(d)) later(() => this.car(c)); }
    if (lot.n > 0) for (let i = 0; i < 3 + k * 4; i++) if (R1() < k * 0.8) { const a = rr(0, 6.28), s = rr(0.3, r * 0.6); later(() => this.spot(P[0] + Math.cos(a) * s, P[1] + 0.3, P[2] + Math.sin(a) * s, rr(0.25, 0.6), rr(7, 18))); }
  }

  /** Тяжёлый удар: обломки и то, что под ними, занимаются через несколько секунд и горят долго. */
  embers(P, r, n) {
    if (!this.level) return; n = Math.round(n * this.rate ** 0.5);
    for (let i = 0; i < n; i++) this.D.after(rr(1.2, 6), () => {
      for (let j = 0; j < 6; j++) { const a = rr(0, 6.28), s = r * Math.sqrt(R1()), x = P[0] + Math.cos(a) * s, z = P[2] + Math.sin(a) * s, o = this.down(x, P[1] + 9, z, P[1] + 12); if (!o?.obj || o.y > P[1] + 3 && !o.obj.cluster) continue; if (o.obj.isProp && o.obj.fuel) this.prop(o.obj, 0.4); else if (!this.tinder(o.obj) && (!o.obj.cluster || o.obj.el?.kind === 'wall' || R1() < 0.5)) continue; else this.add({ kind: 'spot', ref: {} }, { lies: true, x, y: o.y, z, ex: rr(0.35, 0.8), ey: 0.08, ez: rr(0.35, 0.8), fuel: rr(45, 120), heat: 0.3 }); return; }
    });
  }
  /** Снаряд влетел в квартиру: внутри загорается то, что ближе к пробоине, и хлам на полу. */
  lodge(P, d, k, most = 5) {
    if (!this.level) return; const m = Math.min(Math.round(most * this.rate * rr(0.3, 1)), Math.round(k * this.rate * rr(1.2, 2.6))); let hit = 0;
    for (let i = 0; i < m * 3 && hit < m; i++) { const s = rr(0.8, 3.2), w = rr(-1.3, 1.3), x = P[0] + d[0] * s - d[2] * w, z = P[2] + d[2] * s + d[0] * w, o = this.down(x, P[1] + d[1] * s * 0.5 + 0.2, z, 3); if (!o?.obj) continue; hit++; if (o.obj.isProp && o.obj.fuel) this.prop(o.obj, 0.15); else if (!this.tinder(o.obj)) hit--; else this.add({ kind: 'spot', ref: {} }, { lies: true, x, y: o.y, z, ex: rr(0.3, 0.65), ey: 0.06, ez: rr(0.3, 0.65), fuel: rr(40, 80), heat: 0.15, grow: 0.045 }); }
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
    n.out = null; n.view = null; n.way = null; n.cut = null;
    for (const b of this.D.buildings) { if (b.gap([n.x, n.y, n.z]) > 4) continue; const v = this.views.get(b);
      const q = b.toRest([n.x, n.y, n.z]); if (q[0] < -3 || q[0] > b.size.len + 3 || Math.abs(q[2]) > b.size.depth + 4 || q[1] > b.size.height + 2) continue;
      n.view = v;
      if (q[0] > 0 && q[0] < b.size.len && Math.abs(q[2]) < b.size.depth) { const s = Math.sign(q[2]) || 1; n.out = [Math.sin(b.yaw) * s, Math.cos(b.yaw) * s]; n.cut = this.hem(n, b, q); if (n.top < 50) { n.way = this.route(n.x, n.y - n.ey, n.z, n.top, b); } }
    }
  }

  /**
   * Дорога дыма из комнаты наружу: лучи на высоте дверного проёма ищут выбитое окно или пролом, сначала напрямую, потом через соседнюю комнату.
   * Возвращает { pts: точки пути, out: куда смотрит проём, y: верх проёма, top: потолок } или null, если всё закрыто.
   */
  route(x, fl, z, top, b) {
    const d = this.down(x, fl + 0.4, z, 1.6), y = (d ? d.y : fl) + 1.72, r = this.ray, L = b.size.len, Z = b.size.depth, R0 = R1() * 0.5; let best = null; const far = [];
    const cast = (ox, oz, n, ph, near, via) => { for (let i = 0; i < n; i++) {
      const a = ph + (i / n) * 6.2832, dx = Math.cos(a), dz = Math.sin(a); Object.assign(r.origin, { x: ox, y, z: oz }); Object.assign(r.dir, { x: dx, y: 0, z: dz });
      const h = this.world.castRay(r, 11, true), t = h ? h.timeOfImpact : 11, e = b.toRest([ox + dx * t, y, oz + dz * t]), s = b.toRest([ox, y, oz]), lx = e[0] - s[0], lz = e[2] - s[2];
      let k = 9; if (lz) k = Math.min(k, (Math.sign(lz) * (Z + 0.15) - s[2]) / lz); if (lx) k = Math.min(k, ((lx > 0 ? L + 0.15 : -0.15) - s[0]) / lx); // где луч пересекает наружную стену
      if (k > 0 && k < 1) { const w = near + k * t; if (!best || w < best.w) { const c = [s[0] + lx * k, y, s[2] + lz * k], side = Math.abs(Math.abs(c[2]) - Z) < 0.3; if (!this.shut(b, c)) best = { w, p: [ox + dx * t * k, oz + dz * t * k], o: side ? [0, Math.sign(c[2])] : [c[0] > L / 2 ? 1 : -1, 0], via }; } }
      else if (!via && t > 1.6) far.push([t, ox + dx * (t - 0.45), oz + dz * (t - 0.45)]);
    } };
    cast(x, z, 16, R0, 0, null); if (!best) { far.sort((p, q) => q[0] - p[0]); for (const [t, fx, fz] of far.slice(0, 4)) cast(fx, fz, 10, R1(), t, [fx, fz]); }
    if (!best) return null; const c = Math.cos(b.yaw), s = Math.sin(b.yaw), [ox, oz] = best.o;
    return { pts: best.via ? [best.via, best.p] : [best.p], out: [ox * c + oz * s, -ox * s + oz * c], y: y + 0.24, top, len: best.w, b };
  }
  /** Ближайшая целая наружная стена: за её внутреннюю грань пламя не рисуем. [nx, nz, d] — плоскость. */
  hem(n, b, q) {
    const L = b.size.len, Z = b.size.depth, c = [[Z - Math.abs(q[2]), 0, Math.sign(q[2]) || 1], [q[0], -1, 0], [L - q[0], 1, 0]].sort((u, v) => u[0] - v[0])[0]; if (c[0] > 1.6 || n.host.kind === 'decor') return null;
    const cs = Math.cos(b.yaw), sn = Math.sin(b.yaw), nx = c[1] * cs + c[2] * sn, nz = -c[1] * sn + c[2] * cs, r = this.ray; Object.assign(r.origin, { x: n.x, y: n.y - n.ey + 0.3, z: n.z }); Object.assign(r.dir, { x: nx, y: 0, z: nz });
    const h = this.world.castRay(r, c[0] + 0.5, true, 4); return h ? [nx, nz, n.x * nx + n.z * nz + Math.max(0.05, c[0] - 0.02)] : null;
  }
  /** Закрыт ли проём целым стеклом. */
  shut(b, c) { b.panes ??= b.elements.flatMap((el) => el.glass); for (const g of b.panes) if (!g.broken && Math.abs(g.c[1] - c[1]) < 1 && Math.abs(g.c[0] - c[0]) < 0.6 && Math.abs(g.c[2] - c[2]) < 0.6) return true; return false; }
  /** Выбитые окна и проломы, через которые комната с точкой P сообщается с улицей. */
  exits(P, m = 5) {
    const b = this.D.buildings.find((b) => { const q = b.toRest(P); return q[0] > 0 && q[0] < b.size.len && Math.abs(q[2]) < b.size.depth && q[1] < b.size.height; }); if (!b) return null;
    const r = this.ray; Object.assign(r.origin, { x: P[0], y: P[1] + 0.2, z: P[2] }); Object.assign(r.dir, { x: 0, y: 1, z: 0 }); const h = this.world.castRay(r, 4, true, 4), top = h ? P[1] + 0.2 + h.timeOfImpact : P[1] + 1.6, fl = this.down(...P, 3.5)?.y ?? P[1] - 1, ways = [];
    for (let i = 0; i < m; i++) { const a = i * 2.4 + R1(), d = i ? rr(1, 3.5) : 0; Object.assign(r.origin, { x: P[0], y: P[1] + 0.1, z: P[2] }); Object.assign(r.dir, { x: Math.cos(a), y: 0, z: Math.sin(a) }); const g = d ? this.world.castRay(r, d + 0.4, true, 4) : null, e = g ? Math.max(0, g.timeOfImpact - 0.4) : d, w = this.route(P[0] + Math.cos(a) * e, fl, P[2] + Math.sin(a) * e, top, b); if (w && !ways.some((q) => Math.hypot(q.pts.at(-1)[0] - w.pts.at(-1)[0], q.pts.at(-1)[1] - w.pts.at(-1)[1]) < 1)) ways.push(w); }
    return ways.length ? { ways: ways.sort((p, q) => p.len - q.len), top, fl } : null;
  }
  /** Рвануло внутри: из проёмов на улицу бьют пламя, дым и пыль. hot — сколько в них огня. */
  spurt(P, k, hot) {
    const E = this.exits(P); if (!E) return; const S = clamp(k, 0.6, 2.2);
    E.ways.forEach((w, i) => {
      const p = w.pts.at(-1), [ox, oz] = w.out, near = clamp(1.25 - w.len / 11, 0.25, 1), y = w.y - 0.75, c = rr(0.13, 0.2); if (i < 3 && this.vol.room > 3) { const R = (0.9 + 0.55 * S) * (0.6 + 0.4 * near);
        if (hot > 0.25) this.vol.ball(p[0] + ox * 0.5, y, p[1] + oz * 0.5, { R, life: 1 + 0.5 * S, rise: 2, vx: ox * (5 + 4 * S) * near, vz: oz * (5 + 4 * S) * near, hot: 0.5 + 0.8 * hot * near, cool: 2.6, grow: 9, roll: 1.1, lag: 0.3, c: [0.04, 0.036, 0.033], fine: 2.3 });
        this.vol.ball(p[0] + ox * 0.9, y + 0.1, p[1] + oz * 0.9, { wait: 0.04, R: R * 1.45, life: 3.2 + 1.4 * S, rise: 1.1, vx: ox * (4 + 3 * S) * near, vz: oz * (4 + 3 * S) * near, hot: 0.2 * hot, cool: 5, grow: 4.5, roll: 0.9, lag: 0.08, c: [c, c * 0.95, c * 0.87], dens: 0.75, fine: 2.4 }); }
      for (let j = Math.round(16 * S * near * this.fx.mult); j > 0; j--) { const v = rr(3, 9 + 7 * S) * near, q = rr(0.16, 0.3); this.fx.add(p[0] + rr(-0.4, 0.4) * oz, y + rr(-0.6, 0.6), p[1] + rr(-0.4, 0.4) * ox, ox * v + rr(-1.6, 1.6), rr(-0.8, 1.8), oz * v + rr(-1.6, 1.6), { life: rr(2.5, 6), s0: 0.35, s1: rr(1.5, 3), c: [q, q * 0.95, q * 0.86], a: rr(0.35, 0.65), t: hot > 0.5 && j % 4 === 0 ? 0.6 : 0, cool: 7, drag: 2.4, lift: 0.25, jet: 0.6 }); }
    });
  }
  /** После взрыва в комнате дым ещё долго ползёт под потолком и тянется из окон и проломов. */
  seep(P, k) {
    const E = this.exits(P); if (!E) return; const { ways, top } = E, n = Math.round(clamp(26 * k, 16, 64) * this.fx.mult);
    for (let i = 0; i < n; i++) { const w = ways[(i * i) % ways.length], a = rr(0, 6.28), d = rr(0, 1.6), c = rr(0.05, 0.13); this.fx.add(P[0] + Math.cos(a) * d, lerp(P[1], top, rr(0.2, 0.9)), P[2] + Math.sin(a) * d, Math.cos(a) * rr(0, 1.5), rr(0.2, 1), Math.sin(a) * rr(0, 1.5), { wait: (i / n) ** 1.3 * clamp(5 + 4 * k, 6, 20), life: rr(9, 18), s0: rr(0.5, 0.9), s1: rr(1.5, 2.6), c: [c * 1.04, c, c * 0.94], a: rr(0.5, 0.8), drag: 0.9, lift: 0.55, top: top - 0.1, way: w }); }
    let m = k > 1.2 ? 2 : k > 0.45 ? 1 : 0; for (const w of ways) { if (!m || w.len > 9) break; m--; const p = w.pts.at(-1); this.vol.column(p[0] + w.out[0] * 0.5, w.y - 0.5, p[1] + w.out[1] * 0.5, 0.7, 13 + 6 * k, 0.6, [0.075, 0.07, 0.064], 0.85, 0.15, false); }
  }
  /** Сколько очагов вокруг уже разгорелось: вместе они греют комнату, и дальше вспыхивает всё разом. */
  crowd(n) { let c = 0; for (const q of this.nodes) if (q !== n && q.heat > 0.5 && Math.abs(q.y - n.y) < 1.8 && Math.abs(q.x - n.x) < 3.2 && Math.abs(q.z - n.z) < 3.2) c += 0.5 + Math.min(1, q.ex + q.ez); return Math.min(6, c); }

  /**
   * Прогреть соседа: v — доля нужного тепла в секунду. Греет самый жаркий из очагов рядом, остальные к нему не прибавляются:
   * иначе десяток мелких огоньков поджигал бы комнату за секунду. Отвернулся огонь — вещь остывает.
   */
  bake(o, v) { const gap = this.t - (o.bakeT ?? this.t - 0.1); if (gap > 2) { o.warm = (o.warm || 0) * Math.exp((2 - gap) / 25); o.bakeV = 0; } o.bakeV = Math.max((o.bakeV || 0) * Math.exp(-gap * 1.5), v * (o.slow ??= rr(0.6, 1.5))); o.warm = (o.warm || 0) + o.bakeV * Math.min(gap, 0.5); o.bakeT = this.t; if (o.warm < 1) return false; o.warm = 0; return true; }
  spread(n) {
    if (!this.creep) return; const hot = this.crowd(n), k = CREEP[this.creep] * n.heat * (1 + 0.10 * hot), reach = 1.1 + 0.06 * hot, { D } = this;
    const near = (x, y, z, ex, ez, ey) => { const dx = Math.max(0, Math.abs(x - n.x) - ex - n.ex), dz = Math.max(0, Math.abs(z - n.z) - ez - n.ez), dy = y - n.y, v = dy > 0 ? Math.max(0, dy - ey - n.ey) * 0.55 : Math.max(0, -dy - ey - n.ey) * 1.6; return Math.hypot(dx, dz, v); };
    const clear = (x, y, z) => !D.blocked([n.x, n.y + n.ey * 0.5, n.z], [x, y, z], Math.hypot(x - n.x, y - n.y - n.ey * 0.5, z - n.z));
    for (const p of D.around([n.x, n.y, n.z], 3.4)) {
      if (!p.fuel || p.fire) continue; const t = p.dormant ? p.at : p.body.translation(); if (Math.abs(t.x - n.x) > 3.4 || Math.abs(t.z - n.z) > 3.4 || Math.abs(t.y - n.y) > 3) continue;
      const d = near(t.x, t.y + p.size[1] / 2, t.z, p.size[0] / 2, p.size[2] / 2, p.size[1] / 2); if (d < reach && clear(t.x, t.y + p.size[1] / 2, t.z) && this.bake(p, 0.036 * k * (reach + 0.1 - d) / reach)) this.prop(p);
    }
    for (const q of this.frames([n.x, n.y, n.z], 3.5)) {
      const { d } = q; if (d.gone || d.fire) continue; const B = bounds(d), w = d.host ? d.host.toWorld(B.c) : (q.w ??= q.b.toWorld(B.c));
      if (Math.abs(w[0] - n.x) > 3 || Math.abs(w[2] - n.z) > 3) continue;
      const up = w[1] - n.y, e = near(w[0], w[1], w[2], 0.4, 0.4, B.size[1] / 2);
      if (e < reach - 0.1 && clear(...w)) { if (this.bake(d, (d.kind === 'cloth' ? 0.07 : 0.028) * k * (reach - e) / reach)) this.frame(q); }
      else if (n.host.kind === 'decor' && up > 1.5 && up < 3.3 && Math.hypot(w[0] - n.x, w[2] - n.z) < 0.9 && this.bake(d, 0.0045 * k)) this.frame(q); // по фасаду на этаж выше
    }
    for (const c of this.cars.list) { const t = c.rb.translation(); if (!c.fire && Math.hypot(t.x - n.x, t.y - n.y, t.z - n.z) < 2.3 && this.bake(c, 0.05 * k)) this.car(c); }
    if (n.host.kind === 'spot' && n.lies) { const g = 0.007 * k, w = n.ex + n.ez; if (w < 2.6) { n.ex += g; n.ez += g * rr(0.6, 1.2); n.fuel += g * 26; n.max = Math.max(n.max, n.fuel); } } // по полу огонь расползается лужей
    if (R1() < 0.006 * k && n.ey < 1.2) { // по паркету и хламу
      const a = rr(0, 6.28), x = n.x + Math.cos(a) * (n.ex + 0.5), z = n.z + Math.sin(a) * (n.ez + 0.5), o = this.down(x, n.y - n.ey + 0.3, z, 0.8);
      if (this.tinder(o?.obj) || (n.low && o && !o.obj)) { const m = this.nodes.find((q) => q !== n && q.host.kind === 'spot' && Math.abs(q.y - n.y) < 0.6 && Math.abs(q.x - x) < q.ex + 0.2 && Math.abs(q.z - z) < q.ez + 0.2); if (!m) this.spot(x, n.y - n.ey + 0.3, z, rr(0.25, 0.5), rr(14, 28), 0.1); }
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
      if (n.out && !n.way && n.host.kind !== 'car') this.blacken(n.x, n.y + n.ey + rr(0.2, 1.5) * n.heat, n.z, 0.55 + 0.3 * n.heat + 0.25 * n.ex, 0.05 * n.heat); // горит снаружи: стена над пламенем чернеет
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
    if (n.low) this.onAsh?.(n); // выгоревшая листва: чёрное пятно
  }

  update(dt, cam) {
    if (dt <= 0) { this.shine(0, cam.position); return; }
    this.t += dt;
    const { fx, vol } = this, N = this.nodes, cp = cam.position; let total = 0; vol.begin();
    for (const n of N) total += n.heat * (1 + n.ex + n.ez);
    const smokeK = fx.mult * Math.min(1, 15 / Math.max(1, total));
    this.power = 0; this.hurt = 0; let think = 2 + Math.ceil(N.length * dt * 4);
    for (let i = N.length - 1; i >= 0; i--) {
      const n = N[i];
      n.t += dt; n.next -= dt;
      const alive = this.track(n);
      n.fuel -= dt * (0.35 + 0.65 * n.heat);
      const want = n.fuel > 0 ? 1 : 0, tail = clamp(n.fuel / (n.max * 0.3), 0, 1);
      n.heat = clamp(n.heat + (want ? n.grow * (0.25 + n.heat) : -0.6) * dt, 0, 0.25 + 0.75 * tail);
      if (!alive || n.fuel <= 0) { if (alive && !n.out3) this.finish(n); else n.host.ref.fire = null; N[i] = N[N.length - 1]; N.pop(); continue; }
      if (n.next <= 0 && think-- > 0) { const late = Math.min(0.9, 0.3 - n.next); n.next = rr(0.27, 0.33); this.think(n, late); } // думают по очереди: большой пожар не должен дёргать кадр
      const d = Math.hypot(n.x - cp.x, n.y - cp.y, n.z - cp.z), size = n.heat * (0.6 + n.ex + n.ez);
      this.power += size / (1 + d * d * 0.02);
      if (d < 1.3) this.hurt = Math.max(this.hurt, n.heat * (1.3 - d));
      if (n.top > 50 && !n.low) { n.stack = !vol.flat && n.heat > 0.3 && d < 260 && vol.plume(n, n.x, n.y + n.ey + 0.35 + 0.5 * n.heat, n.z, 0.30 + 0.42 * (n.ex + n.ez), clamp(n.heat * 1.1, 0, 1) * (0.55 + 0.25 * (n.ex + n.ez)), n.heat, 10 + 11 * (n.ex + n.ez)); }
      // дым: в комнате стелется под потолком, выходит через окно и уже снаружи встаёт столбом
      n.smoke += dt * smokeK * n.heat * (n.low ? 0.25 : 1) * (1.6 + 1.5 * (n.ex + n.ez)) * (n.stack && n.top > 50 ? 0.25 : 1);
      while (n.smoke > 1) {
        n.smoke--; const c = rr(0.018, 0.05), o = n.out, v = o ? rr(0.5, 1.2) : rr(-0.3, 0.3), a = rr(0, 6.28), room = n.top < 50, sz = 0.7 + n.heat;
        fx.add(n.x + rr(-n.ex, n.ex) * 0.8, Math.min(n.y + n.ey + rr(0.4, 1.1) * (0.5 + n.heat), n.top - 0.2), n.z + rr(-n.ez, n.ez) * 0.8, room ? Math.cos(a) * v : v, rr(1.1, 2.3), room ? Math.sin(a) * v : rr(-0.3, 0.3),
          { life: n.way ? rr(8, 15) : rr(6, 12), s0: rr(0.18, 0.4) * sz, s1: room ? rr(0.7, 1.35) : rr(2.2, 4.6) * (0.5 + 0.6 * n.heat), c: [c * 1.06, c, c * 0.95], a: 0.40 + 0.30 * n.heat, t: 0.30 * n.heat, cool: 6, drag: room ? 0.9 : 0.35, lift: room ? 1.1 : 0.55, vent: 0.9, top: n.top - 0.12 - (n.way ? 0 : Math.min(1.1, n.t * 0.02) * R1()), way: n.way });
      }
      if (R1() < dt * 7 * n.heat) fx.add(n.x + rr(-n.ex, n.ex), n.y + n.ey * rr(0, 1), n.z + rr(-n.ez, n.ez), rr(-0.7, 0.7), rr(1.2, 3.4), rr(-0.7, 0.7), { life: rr(0.7, 2.4), s0: 0.011, s1: 0.005, c: [1, 1, 1], a: 1, t: rr(0.55, 0.85), cool: 0.7, drag: 0.6, lift: rr(0, 1.1), spark: 1 });
      // пламя: сначала занимается угол вещи, потом огонь облизывает её со всех сторон, сверху встаёт факел
      const part = n.host.kind === 'car' || n.low ? 1 : clamp(0.16 + n.heat * 1.15, 0.2, 1), EX = n.ex, EY = n.ey, EZ = n.ez, NX = n.x, NZ = n.z; if (part < 1) { n.ex *= part; n.ez *= part; n.ey *= 0.45 + 0.55 * part; n.x += (Math.sin(n.seed * 91) > 0 ? 1 : -1) * (EX - n.ex) * 0.8; n.z += (Math.cos(n.seed * 57) > 0 ? 1 : -1) * (EZ - n.ez) * 0.8; n.y += n.ey - EY; }
      const fl = 0.92 + 0.06 * Math.sin(this.t * (0.9 + n.seed * 0.7) + n.seed * 20) + 0.03 * Math.sin(this.t * (2.1 + n.seed) + n.seed * 9), w = n.ex + n.ez, base = n.y - n.ey * 0.96, up = (0.45 + 1.25 * Math.sqrt(w)) * (0.3 + 0.9 * n.heat) * fl, hot = clamp(n.heat * 1.7, 0, 1);
      const o = n.out && !n.way ? 0 : n.way ? 0.35 : 0, wx = n.way ? n.way.out[0] * o : fx.wind.x * 0.45, wz = n.way ? n.way.out[1] * o : fx.wind.z * 0.45, lid = n.top + 0.05;
      if (n.low) { if (d < 90) this.carpet(n, d, vol.tongues); }
      else if (vol.flat) { if (d < 160) this.sprites(n, d, vol.tongues); }
      else if (n.host.kind === 'car' && d < 160) {
const q = n.host.ref.rb.rotation(), axis = [1 - 2 * (q.y * q.y + q.z * q.z), 2 * (q.x * q.z - q.w * q.y)]; // машина вытянута по своей оси x
        for (const [k, r, h, e] of [[0, 0.62, 2.1, 0], [1.35, 0.55, 1.5, 1.7], [-1.35, 0.5, 1.2, 4.1]]) { const g = clamp(n.heat * 1.6 - Math.abs(k) * 0.35, 0, 1); if (g > 0.05) vol.flame(n.x + axis[0] * k, n.y + (k ? 0 : 0.15), n.z + axis[1] * k, r, h * (0.35 + 0.75 * g) * fl, r, g, n.seed + e, wx, wz); }
      } else if (d < 130) {
        if (n.host.kind === 'decor') vol.flame(n.x, n.y - n.ey * 0.8, n.z, n.ex * 0.82 + 0.02, Math.min(n.ey * 1.8 * (0.5 + 0.5 * n.heat) + up * 0.35, n.ey * 1.8 + 0.5), n.ez * 0.82 + 0.02, hot, n.seed, wx * 0.5, wz * 0.5, 0.95);
        else if (n.ey > 0.42) { const h = Math.min(n.ey * 2 * (0.45 + 0.6 * n.heat) + 0.35, lid - base); vol.flame(n.x, base, n.z, n.ex + 0.10 + 0.10 * n.heat, h, n.ez + 0.10 + 0.10 * n.heat, hot, n.seed, 0, 0, 0.9, 1, n.cut); const y = base + n.ey * 2 * clamp(n.heat * 1.15, 0.2, 0.92); vol.flame(n.x, y, n.z, n.ex * 0.9 + 0.05, Math.min(up, lid - y), n.ez * 0.9 + 0.05, hot, n.seed + 3, wx, wz, 1, 1, n.cut); }
        else { const y = base + n.ey * 0.5; vol.flame(n.x, y, n.z, n.ex + 0.06, Math.min(up + n.ey * 1.5, lid - y), n.ez + 0.06, hot, n.seed, wx, wz, 1, 1, n.cut); }
      }
      if (part < 1) { n.ex = EX; n.ey = EY; n.ez = EZ; n.x = NX; n.z = NZ; n.y += EY - EY * (0.45 + 0.55 * part); }
      if (n.way && n.heat > 0.55 && n.way.len < 5.5) this.lick(n, d);
    }
    this.flare(dt, vol); vol.end(cam);
    this.shine(dt, cp);
  }

  /** Горит сама земля — листва или разлитый бензин: низкая россыпь язычков в ладонь высотой, а не костёр. */
  carpet(n, d, T) {
    const q = clamp(Math.round(34 * n.ex * n.ez * (d > 25 ? 0.4 : 1) * (0.4 + n.heat)), 3, 16), h = (k, j) => { const v = Math.sin(j * 12.9898 + n.seed * 78.233 + k * 37.719) * 43758.5453; return v - Math.floor(v); };
    for (let j = 0; j < q; j++) { const a = h(1, j) * 6.283, r = Math.sqrt(h(2, j)), c = h(3, j), x = n.x + Math.cos(a) * r * n.ex * 1.1, z = n.z + Math.sin(a) * r * n.ez * 1.1, f = 0.75 + 0.25 * Math.sin(this.t * (2 + c * 2) + j * 1.7); T.put(x, n.y - 0.02, z, 0.05 + 0.05 * c, (0.05 + 0.06 * c) * f * (0.5 + 0.6 * n.heat) + 0.02, c + j, 0.5 + 0.6 * n.heat); }
  }
  /** Плоский стиль: язычки пламени, рассаженные по предмету. */
  sprites(n, d, T) {
    const q = clamp(Math.round((2 + 2.3 * (n.ex + n.ez) + (n.ey > 0.5 ? 2 : 0)) * (d > 40 ? 0.5 : 1)), 2, 8), hs = 0.55 + 0.75 * Math.sqrt(n.ex + n.ez), h = (k, j) => { const v = Math.sin(j * 12.9898 + n.seed * 78.233 + k * 37.719) * 43758.5453; return v - Math.floor(v); };
    for (let j = 0; j < q; j++) {
      const a = h(1, j), b = h(2, j), c = h(3, j), k = n.heat * (0.55 + 0.45 * b) * (0.88 + 0.12 * Math.sin(this.t * (1.3 + a * 1.4) + b * 30)), y = n.y - n.ey * 0.95 + (n.ey > 0.25 ? n.ey * 1.8 * c * (0.35 + 0.65 * n.heat) : 0);
      T.put(n.x + (a * 2 - 1) * n.ex * 0.85, y, n.z + (h(4, j) * 2 - 1) * n.ez * 0.85, (0.24 + 0.46 * hs * (0.5 + b)) * (0.4 + 0.65 * k), Math.max(0.1, Math.min(hs * (0.7 + 0.8 * c) * (0.25 + 0.9 * k), n.top - y + (n.host.kind === 'decor' ? 0.1 : 0.5))), a + b * 3, k * 1.5);
    }
  }
  /** Комната разгорелась: языки вырываются в окно и загибаются вверх по фасаду. Соседние очаги кормят один факел. */
  lick(n, d) {
    const w = n.way, p = w.pts.at(-1); if (d > 150 || !(w.len < 3.2)) return; // до проёма пламя ещё должно дотянуться
    let q = this.tongues.find((q) => Math.hypot(q.x - p[0], q.z - p[1]) < 0.9 && Math.abs(q.y - w.y) < 1);
    if (!q) { if (this.tongues.length > 16) return; this.tongues.push(q = { x: p[0], y: w.y, z: p[1], out: w.out, k: 0, want: 0, seed: R1() * 5 }); this.sill(q); }
    q.want += (n.heat - 0.45) * (1 - w.len / 6.5) * (0.5 + n.ex + n.ez);
  }
  /** Откуда растёт язык: от подоконника, а если стену под окном выбило — от пола. Висеть в пустом проёме пламя не должно. */
  sill(q) { const o = this.down(q.x - q.out[0] * 0.28, q.y - 0.2, q.z - q.out[1] * 0.28, 2.3); q.low = o ? o.y + 0.02 : null; q.look = rr(0.4, 0.7); }
  /** Гарь ложится туда, куда бьёт пламя: на стену над окном, на балкон и окно выше. */
  blacken(x, y, z, r, k) { const P = [x, y, z]; for (const b of this.D.buildings) if (b.gap(P) < 1.2) this.views.get(b)?.volume.burn(b.toRest(P), r, k, 0); }
  /** Языки лижут окно этажом выше: лопаются стёкла, занимаются рама и занавески. */
  climb(q) {
    const P = [q.x, q.y + 1.9, q.z], k = 0.0045 * CREEP[this.creep] * q.k; for (const b of this.D.buildings) { if (b.gap(P) > 1.5) continue; const p = b.toRest(P);
      for (const o of this.burnables(b)) { const { d } = o; if (d.gone || d.fire || d.host) continue; const c = bounds(d).c; if (Math.abs(c[1] - p[1]) > 1.6 || Math.hypot(c[0] - p[0], c[2] - p[2]) > 1.3) continue; for (const g of o.el.glass) if (!g.broken && g.decor === d && R1() < 0.014 * CREEP[this.creep]) this.D.breakGlass(b, g, null); if (this.bake(d, k * (d.kind === 'cloth' ? 1.6 : 1))) this.frame(o); } }
  }
  flare(dt, vol) {
    const T = this.tongues ??= []; for (let i = T.length - 1; i >= 0; i--) { const q = T[i], k = Math.min(1.25, q.want * 0.8); q.k += (k - q.k) * (1 - Math.exp(-dt * 1.2)); q.want = 0; if ((q.look -= dt) < 0) this.sill(q); if (q.low === null) { q.k = 0; if (!k) T.splice(i, 1); continue; } if (q.k > 0.45 && i < 5) vol.plume(q, q.x + q.out[0] * 0.5, q.y - 0.1, q.z + q.out[1] * 0.5, 0.55, 0.55 + 0.5 * q.k, 0.5, 22, 0.022); if (q.k < 0.04 && !k) { T.splice(i, 1); continue; } if (q.k > 0.2 && (q.tar = (q.tar ?? 0.4) - dt) < 0) { q.tar = 0.4; const h = 0.5 + 2.1 * q.k, t = R1(), w = rr(-0.3, 0.3) * (1 + t); this.blacken(q.x + q.out[0] * 0.3 + q.out[1] * w, q.y - 0.3 + h * t, q.z + q.out[1] * 0.3 + q.out[0] * w, 0.75 + 0.35 * t, 0.10 * q.k * (1.25 - 0.7 * t)); } if (q.k > 0.5 && (q.climb = (q.climb ?? 2) - dt) < 0) { q.climb = 1; this.climb(q); } if (q.k < 0.12) continue;
      const [ox, oz] = q.out, f = q.k * (0.92 + 0.08 * Math.sin(this.t * 1.2 + q.seed * 9)), rx = 0.14 + 0.34 * Math.abs(oz), rz = 0.14 + 0.34 * Math.abs(ox), low = q.low, tall = Math.max(0, q.y - 0.72 - low) * 0.8; if (vol.flat) { for (const s of [0, 1, 2]) vol.tongues.put(q.x + ox * (0.15 + 0.22 * s) + oz * (s - 1) * 0.28, low + 0.18 * s, q.z + oz * (0.15 + 0.22 * s) + ox * (s - 1) * 0.28, 0.42 + 0.16 * f, (0.9 + 1.5 * f + tall) * (1 - 0.14 * s), q.seed + s * 1.3, 0.55 + 0.5 * f); continue; } vol.flame(q.x - ox * 0.2, low, q.z - oz * 0.2, rx, 0.8 + 1.9 * f + tall, rz, Math.min(1, 0.4 + f), q.seed, ox * (0.5 + 0.55 * f), oz * (0.5 + 0.55 * f), 1, 1.25); }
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
          const f = 0.86 + 0.09 * Math.sin(this.t * 2.3 + i * 2) + 0.06 * Math.sin(this.t * 5.1 + i * 5) + 0.03 * Math.sin(this.t * 9 + i);
          l.intensity = lerp(l.intensity, Math.min(17, 5.5 * u.e) * f, 1 - Math.exp(-dt * 14));
        }
      }
      g.set(l.position.x, l.position.y, l.position.z, l.intensity * (l.userData.lamp ? 0.007 : 0.035)); // уличный фонарь подсвечивает дым слабо, пожар — сильно
    });
  }
}
