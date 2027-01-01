// Связывает здания с физикой: взрывы, откалывание кусков, падение, удары обломков, обрушение.

import { Building, exposedSpans } from './Structure.js';
import { StressSolver } from './StressSolver.js';
import { quatRotate, clamp, makeRng, smoothstep, rigidAt } from '../core/math.js';

export const LIMITS = { bodies: 420, awake: 240, clusterEls: 12, ghosts: 1500, props: 1100, hangs: 30 };
const tmp = [0, 0, 0];
const V = (a) => ({ x: a[0], y: a[1], z: a[2] });
const conj = (q) => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w });

// Группы столкновений: 1 — мир и крупные куски, 2 — мелочь. Мелочь не толкает мелочь: иначе завал кипит.
const BIG = 0x0001ffff, SMALL = 0x00020001, TINY = 0.012;

/**
 * Завалы не должны «кипеть». Пересечения выталкиваются мягко: lengthUnit масштабирует предельную скорость
 * выталкивания (10 м/с по умолчанию), допуск и дальность контактов возвращаем к обычным метрам.
 */
export function tunePhysics(world) {
  const I = world.integrationParameters, u = 0.08;
  I.lengthUnit = u; I.normalizedAllowedLinearError = 0.004 / u; I.normalizedPredictionDistance = 0.02 / u;
}

/** Оторвавшаяся часть здания — одно твёрдое тело. */
/** Место, где остался кусок, которого в физике уже нет. */
class Still {
  constructor(t, q) { this.t = t; this.q = q; }
  translation() { return this.t; } rotation() { return this.q; } linvel() { return { x: 0, y: 0, z: 0 }; } angvel() { return { x: 0, y: 0, z: 0 }; } mass() { return 1; }
  isSleeping() { return true; } isValid() { return false; }
  applyImpulse() {} applyImpulseAtPoint() {} applyTorqueImpulse() {} setLinvel() {} setAngvel() {} setTranslation() {} setRotation() {} setLinearDamping() {} setAngularDamping() {} wakeUp() {} sleep() {}
}

export class Cluster {
  constructor(building) {
    this.building = building;
    this.cells = new Set();
    this.decor = new Set();
    this.origin = [0, 0, 0];
    this.body = null;
    this.mass = 0; this.vol = 0;
    this.prev = { x: 0, y: 0, z: 0 };
    this.cool = 0; this.born = 0; this.slow = 0; this.damped = false; this.frozen = false; this.ghost = false;
  }
  toWorld(p, out = [0, 0, 0]) {
    const t = this.body.translation(), q = this.body.rotation(), o = this.origin;
    quatRotate(q, p[0] - o[0], p[1] - o[1], p[2] - o[2], out);
    out[0] += t.x; out[1] += t.y; out[2] += t.z;
    return out;
  }
  toRest(w, out = [0, 0, 0]) {
    const t = this.body.translation(), q = conj(this.body.rotation()), o = this.origin;
    quatRotate(q, w[0] - t.x, w[1] - t.y, w[2] - t.z, out);
    out[0] += o[0]; out[1] += o[1]; out[2] += o[2];
    return out;
  }
}

export class DestructionWorld {
  constructor(RAPIER, world, hooks = {}) {
    this.R = RAPIER; this.world = world;
    tunePhysics(world);
    this.hooks = new Proxy(hooks, { get: (t, k) => t[k] || (() => {}) });
    this.buildings = [];
    this.clusters = new Set();
    this.hangs = [];               // куски, повисшие на арматуре
    this.ghosts = [];              // улёгшаяся мелочь: видна, но из физики уже убрана
    this.ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
    this.props = new Set();
    this.byCollider = new Map();   // handle коллайдера -> Cell | prop
    this.queue = [];               // отложенные операции (взрывы/удары), чтобы не ронять кадр
    this.timers = [];
    this.dirtyEls = new Set();
    this.time = 0;
    this.rng = makeRng(1234);
    this.stats = { awake: 0, solve: 0 };
  }

  // ---------------------------------------------------------------- здания
  addBuilding(b) {
    const { R, world } = this;
    b.body = world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(...b.pos).setRotation(b.quat));
    b.solver = new StressSolver();
    b.solving = null; b.dirty = false; b.needSolve = false; b.nextSolve = 0;
    b.toWorld = (p, out = [0, 0, 0]) => { quatRotate(b.quat, p[0], p[1], p[2], out); out[0] += b.pos[0]; out[1] += b.pos[1]; out[2] += b.pos[2]; return out; };
    b.toRest = (w, out = [0, 0, 0]) => quatRotate(conj(b.quat), w[0] - b.pos[0], w[1] - b.pos[1], w[2] - b.pos[2], out);
    for (const el of b.elements) { for (const c of el.cells) this.addCollider(c, b.body, [0, 0, 0], 0); el.hidden = false; }
    for (const p of b.props) this.addProp(b, p);
    this.buildings.push(b);
  }

  cellDesc(c, origin, shrink) {
    const { R } = this, el = c.el, hz = el.t / 2 - shrink;
    let d, px = c.cx, py = c.cy;
    if (c.rect) {
      const p = c.poly;
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      for (let i = 0; i < 8; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]); }
      px = (x0 + x1) / 2; py = (y0 + y1) / 2;
      d = R.ColliderDesc.cuboid((x1 - x0) / 2 - shrink, (y1 - y0) / 2 - shrink, hz);
    } else {
      const n = c.poly.length / 2, pts = new Float32Array(n * 6), k = shrink ? 1 - shrink / Math.max(0.05, c.rad) : 1;
      for (let i = 0; i < n; i++) {
        const x = (c.poly[i * 2] - px) * k, y = (c.poly[i * 2 + 1] - py) * k;
        pts[i * 6] = x; pts[i * 6 + 1] = y; pts[i * 6 + 2] = -hz; pts[i * 6 + 3] = x; pts[i * 6 + 4] = y; pts[i * 6 + 5] = hz;
      }
      d = R.ColliderDesc.convexHull(pts) || R.ColliderDesc.cuboid(c.rad * 0.6, c.rad * 0.6, hz);
    }
    const w = el.toRest(px, py);
    return d.setTranslation(w[0] - origin[0], w[1] - origin[1], w[2] - origin[2]).setRotation(el.q).setFriction(0.85).setRestitution(0.02).setDensity(el.dens);
  }

  addCollider(c, body, origin, shrink, small = false) {
    c.collider = this.world.createCollider(this.cellDesc(c, origin, shrink).setCollisionGroups(small ? SMALL : BIG), body);
    this.byCollider.set(c.collider.handle, c);
  }

  dropCollider(c) {
    if (!c.collider) return;
    this.byCollider.delete(c.collider.handle);
    this.world.removeCollider(c.collider, true);
    c.collider = null;
  }

  // ---------------------------------------------------------------- предметы (мебель, рамы, перила)
  addProp(b, def, { vel, ang, dynamic = false, rot = null, world = false } = {}) {
    const { R } = this;
    const p = { ...def, building: b, alive: true, dormant: !dynamic, prev: { x: 0, y: 0, z: 0 }, isProp: true };
    const q = rot || mulQuat(b.quat, { x: 0, y: Math.sin((def.yaw || 0) / 2), z: 0, w: Math.cos((def.yaw || 0) / 2) });
    const w = world ? def.pos : b.toWorld(def.pos);
    const desc = (dynamic ? R.RigidBodyDesc.dynamic() : R.RigidBodyDesc.fixed()).setTranslation(w[0], w[1], w[2]).setRotation(q).setLinearDamping(0.1).setAngularDamping(0.3);
    if (vel) desc.setLinvel(...vel);
    if (ang) desc.setAngvel(V(ang));
    p.body = this.world.createRigidBody(desc);
    const [sx, sy, sz] = p.size, cy = p.centered ? 0 : sy / 2;
    const col = this.world.createCollider(R.ColliderDesc.cuboid(Math.max(0.012, sx / 2), Math.max(0.012, sy / 2), Math.max(0.012, sz / 2)).setTranslation(0, cy, 0).setMass(p.m).setFriction(0.7), p.body);
    p.collider = col;
    this.byCollider.set(col.handle, p);
    this.props.add(p);
    this.hooks.propAdded(p);
    return p;
  }

  /** Убрать предмет; shatter — разлететься на доски. o: { from, power, vel } */
  removeProp(p, shatter, o = {}) {
    if (!p.alive) return;
    p.alive = false;
    const t = p.body.translation(), q = p.body.rotation();
    if (shatter) {
      const v = p.dormant ? { x: 0, y: 0, z: 0 } : p.body.linvel(), at = rigidAt(t, q);
      this.hooks.shatter({ boxes: p.boxes, at, q, vel: o.vel || [v.x * 0.6, v.y * 0.3, v.z * 0.6], from: o.from, power: o.power ?? 1, char: p.char || 0 });
      this.hooks.propBroken(p, at([0, p.centered ? 0 : p.size[1] / 2, 0], [0, 0, 0]), o);
    }
    this.byCollider.delete(p.collider.handle);
    this.world.removeRigidBody(p.body);
    this.props.delete(p);
    this.hooks.propRemoved(p);
  }

  wakeProps(b, rest, r) {
    for (const p of this.props) {
      if (!p.dormant || p.building !== b) continue;
      const dx = p.pos[0] - rest[0], dy = p.pos[1] - rest[1], dz = p.pos[2] - rest[2];
      if (dx * dx + dz * dz < r * r && dy > -3.2 && dy < 3.5) {
        p.dormant = false;
        p.body.setBodyType(this.R.RigidBodyType.Dynamic, true);
      }
    }
  }

  /** Разморозить осевшие куски рядом с точкой мира. */
  thaw(w, r) {
    for (const k of this.clusters) {
      if (!k.frozen) continue;
      const t = k.body.translation(), dx = t.x - w[0], dz = t.z - w[2];
      if (dx * dx + dz * dz > r * r || t.y < w[1] - r || t.y > w[1] + 9) continue;
      this.wake(k);
    }
  }

  wake(k) { k.frozen = false; k.slow = 0; k.prev = { x: 0, y: 0, z: 0 }; k.body.setBodyType(this.R.RigidBodyType.Dynamic, true); }

  /** Остановить улёгшийся кусок и запомнить, на чём он лежит: пропадёт опора — упадёт. */
  freeze(k) {
    k.sup = this.supports([...k.cells].map((c) => c.collider), k.body.translation().y, (o) => o?.cluster === k);
    k.frozen = true; k.slow = 0; k.body.setBodyType(this.R.RigidBodyType.Fixed, false);
  }

  /** Чем подпёрты коллайдеры: [{ h, o, x, y, z }] — только то, что ниже середины тела. */
  supports(cols, y0, own) {
    const out = [], seen = new Set();
    for (const c of cols) {
      if (!c || out.length > 7) continue;
      this.world.contactPairsWith(c, (o) => {
        if (seen.has(o.handle)) return;
        const obj = this.byCollider.get(o.handle) || null; if (own(obj)) return;
        let low = false;
        this.world.contactPair(c, o, (m) => { if (m.numSolverContacts() && m.solverContactPoint(0)?.y < y0 + 0.05) low = true; });
        if (!low) return;
        seen.add(o.handle); const t = o.translation(); out.push({ h: o.handle, o: obj, x: t.x, y: t.y, z: t.z });
      });
    }
    return out;
  }

  /** Держит ли ещё запомненная опора: на месте ли она и не уехала ли. */
  holds({ h, o, x, y, z }) {
    if (o?.cluster?.ghost) return !o.cluster.gone;
    const c = this.world.getCollider(h); if (!c || (o && this.byCollider.get(h) !== o)) return false;
    const t = c.translation(); return Math.abs(t.x - x) + Math.abs(t.y - y) + Math.abs(t.z - z) < 0.09;
  }

  /** Четыре раза в секунду: у всего, что замерло, должна быть опора — иначе пусть падает. */
  checkSupport() {
    if (this.time < (this.nextCheck || 0)) return;
    this.nextCheck = this.time + 0.25;
    let n = 0;
    for (const k of this.clusters) {
      if (!k.frozen || !k.sup || n > 80) continue;
      if (k.sup.length ? k.sup.some((q) => !this.holds(q)) : !this.ground(k.body.translation(), Math.cbrt(k.vol) + 0.6, k.body)) { this.wake(k); n++; }
    }
    this.ghosts = this.ghosts.filter((k) => !k.sup || k.sup.every((q) => this.holds(q)) || this.crumble(k));
    // мебель стоит, пока под ней есть пол
    const all = [...this.props]; let m = Math.min(all.length, 160);
    for (this.propAt = (this.propAt || 0) % Math.max(1, all.length); m-- > 0; this.propAt = (this.propAt + 1) % all.length) {
      const p = all[this.propAt]; if (!p.dormant) continue;
      const t = p.body.translation(); if (!this.ground(t, 0.14, p.body, 0.08)) { p.dormant = false; p.body.setBodyType(this.R.RigidBodyType.Dynamic, true); }
    }
  }

  ground(t, d, self, up = 0) {
    const r = this.ray; Object.assign(r.origin, { x: t.x, y: t.y + up, z: t.z }); Object.assign(r.dir, { x: 0, y: -1, z: 0 });
    return !!this.world.castRay(r, d + up, true, undefined, undefined, undefined, self);
  }

  /** Лежавшая на виду мелочь осталась без опоры и осыпается. */
  crumble(k) {
    k.gone = true; this.hooks.shards({ pos: k.gp, vel: [0, -0.5, 0], spread: 0.15, count: 7, kind: 'concrete', size: clamp(Math.cbrt(k.vol) * 0.5, 0.05, 0.13) }); this.hooks.clusterRemoved(k);
    return false;
  }

  // ---------------------------------------------------------------- обломки
  /** Оторвать набор ячеек в одно динамическое тело. from — тело-источник (или null, если от здания). */
  spawnCluster(b, cells, from, { dv = null, spin = 0, fly = false } = {}) {
    const { R, world, rng } = this;
    const k = new Cluster(b);
    let m = 0, vol = 0;
    const o = [0, 0, 0];
    for (const c of cells) { m += c.mass; vol += c.vol; for (let i = 0; i < 3; i++) o[i] += c.pos[i] * c.mass; }
    o[0] /= m; o[1] /= m; o[2] /= m;
    k.origin = o; k.mass = m; k.vol = vol; k.born = this.time;
    const pos = (from || b).toWorld(o), rot = from ? from.body.rotation() : b.quat;
    const lv = [0, 0, 0];
    let av = { x: 0, y: 0, z: 0 };
    if (from) {
      const v = from.body.linvel(), t = from.body.translation();
      av = from.body.angvel();
      const rx = pos[0] - t.x, ry = pos[1] - t.y, rz = pos[2] - t.z;
      lv[0] = v.x + av.y * rz - av.z * ry; lv[1] = v.y + av.z * rx - av.x * rz; lv[2] = v.z + av.x * ry - av.y * rx;
    }
    if (dv) { lv[0] += dv[0]; lv[1] += dv[1]; lv[2] += dv[2]; }
    const s = spin;
    k.body = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(...pos).setRotation(rot)
      .setLinvel(...lv).setAngvel({ x: av.x + (rng() - 0.5) * s, y: av.y + (rng() - 0.5) * s, z: av.z + (rng() - 0.5) * s })
      .setLinearDamping(0.02).setAngularDamping(vol < 0.05 ? 0.6 : 0.12).setSoftCcdPrediction(vol > 0.1 ? 0.4 : 0));
    k.prev = { x: lv[0], y: lv[1], z: lv[2] }; if (fly) k.hit = this.time;
    for (const c of cells) {
      this.dropCollider(c);
      if (c.cluster) c.cluster.cells.delete(c);
      else this.dirtyEls.add(c.el);
      c.cluster = k;
      k.cells.add(c);
      this.addCollider(c, k.body, o, vol > 0.3 ? 0.012 : 0.008, vol < TINY);
    }
    this.clusters.add(k);
    k.dirtyMesh = true;
    this.hooks.vacated(pos, 0.5 + Math.cbrt(vol) * 1.2);
    return k;
  }

  // ---------------------------------------------------------------- куски на арматуре
  /** За что куску c зацепиться: край, по которому он граничит с уцелевшей частью панели. */
  catchAt(el, c, gone) {
    if (!el.reinf || this.hangs.length >= LIMITS.hangs || c.vol < 0.012 || c.vol > 0.7 || this.rng() > 0.5) return null;
    let best = null;
    for (const w of c.nb) { const o = w.a === c ? w.b : w.a; if (o.cluster || o.dead || gone.has(o) || w.len < 0.16) continue; const p = el.toRest(w.x, w.y); if (!best || p[1] > best.p[1]) best = { p, stay: o }; }
    if (!best || best.p[1] < c.pos[1] - 0.06) return null;
    return best;
  }

  /** Подвесить кусок k: шарнир в точке p дома b. Держится, пока цел сосед stay и пока не перетрётся. */
  hang(b, k, { p, stay }, life) {
    const a = k.origin, d = p.map((v, i) => v - a[i]), l = Math.hypot(...d) || 1, dir = d.map((v) => v / l), h = Math.hypot(dir[0], dir[2]), along = h > 0.3 ? [-dir[2] / h, 0, dir[0] / h] : Math.abs(stay.el.n[0]) > 0.5 ? [0, 0, 1] : [1, 0, 0];
    const J = this.world.createImpulseJoint(this.R.JointData.spherical({ x: p[0], y: p[1], z: p[2] }, { x: d[0], y: d[1], z: d[2] }), b.body, k.body, true); J.setContactsEnabled(false);
    k.hung = { J, k, b, p, stay, dir, along, own: [...k.cells][0], t: this.time + life }; k.body.setAngularDamping(0.9); k.body.setLinearDamping(0.15); this.hangs.push(k.hung);
  }

  checkHangs() {
    for (let i = this.hangs.length - 1; i >= 0; i--) {
      const h = this.hangs[i], here = this.clusters.has(h.k); if (here && !h.stay.cluster && !h.stay.dead && h.b.cellAlive(h.stay) && h.own.cluster === h.k && this.time < h.t) continue;
      this.hangs.splice(i, 1); h.k.hung = null; if (!here) continue;
      this.world.removeImpulseJoint(h.J, true); h.k.body.setLinearDamping(0.02); h.k.body.setAngularDamping(0.12); h.k.body.wakeUp(); const w = h.b.toWorld(h.p); this.hooks.crack({ pos: w, area: 0.5 }); this.hooks.shards({ pos: w, vel: [0, -0.5, 0], spread: 0.15, count: 8, kind: 'concrete', size: 0.05, fan: 0.8 });
    }
  }

  /** Усталость: у повреждённого места сдаёт ещё один шов. Дальше считает обычная прочность. */
  weaken(P, r) {
    for (let n = 0; n < 40; n++) {
      const b = this.rng.pick(this.buildings), el = this.rng.pick(b.elements), p = b.toRest(P); if (!el || Math.hypot(el.pos[0] - p[0], el.pos[1] - p[1], el.pos[2] - p[2]) > r) continue;
      const J = el.joints.filter((j) => j.pts.some((w) => w.ok && !w.ca.cluster)); if (!J.length || (el.pristine && n < 25 && el.joints.every((j) => j.pts.every((w) => w.ok)))) continue;
      const j = this.rng.pick(J), pos = b.toWorld(j.pts[0].p); for (const w of j.pts) if (this.rng() < 0.75) w.ok = false; b.dirty = true; b.nextSolve = Math.max(b.nextSolve, this.time + 0.1); this.hooks.crack({ pos, area: 1.2 }); this.hooks.seam(pos, el); return pos;
    }
    return null;
  }

  /** Тело убрано из физики. Отложенная работа может ещё спросить, где оно было: вместо него остаётся снимок. */
  bury(k) { const t = k.body.translation(), q = k.body.rotation(), body = k.body; k.body = new Still(t, q); this.world.removeRigidBody(body); }

  removeCluster(k) {
    if (!this.clusters.delete(k)) return;
    for (const c of k.cells) if (c.collider) this.byCollider.delete(c.collider.handle);
    for (const d of k.decor) if (d.host === k) { d.gone = true; d.host = null; } // рама погибла вместе с куском
    this.bury(k); this.hooks.clusterRemoved(k);
  }

  /** Превратить ячейки в щебень и пыль. */
  pulverize(b, cells, from, vel) {
    for (const c of cells) {
      const w = (from || b).toWorld(c.pos);
      this.hooks.shards({ pos: w, vel, spread: c.rad * 0.7, count: clamp(Math.round(c.vol * 420), 3, 18), kind: c.el.reinf ? 'concrete' : 'brick', size: clamp(Math.cbrt(c.vol) * 0.42, 0.03, 0.24) });
      this.hooks.vacated(w, c.rad + 0.35);
      this.dropCollider(c);
      if (c.cluster) { c.cluster.cells.delete(c); c.cluster.dirtyMesh = true; } else this.dirtyEls.add(c.el);
    }
    b.destroy(cells);
  }

  /** После дробления: поставить коллайдеры новым ячейкам на место старых. */
  swapColliders(b, hit, fresh, cluster) {
    for (const c of hit) { this.dropCollider(c); if (cluster) cluster.cells.delete(c); }
    for (const c of fresh) {
      if (cluster) { cluster.cells.add(c); this.addCollider(c, cluster.body, cluster.origin, 0.008); }
      else this.addCollider(c, b.body, [0, 0, 0], 0);
    }
    if (cluster) cluster.dirtyMesh = true;
  }

  /** Разделить тело на связные части, если оно распалось. */
  resplit(k, opt = {}) {
    if (!this.clusters.has(k)) return;
    if (!k.cells.size) { this.removeCluster(k); return; }
    const comps = k.building.components(k.cells, false);
    if (comps.length < 2) return;
    for (const g of comps) {
      if (g.cells.reduce((s, c) => s + c.vol, 0) < 0.004) {
        const v = k.body.linvel();
        this.pulverize(k.building, g.cells, k, [v.x, v.y, v.z]);
      } else this.spawnCluster(k.building, g.cells, k, { spin: 0.8, ...opt });
    }
    this.fixDecor(new Set(comps.flatMap((g) => g.cells.map((c) => c.el))));
    this.removeCluster(k);
  }

  /** Проверить, держится ли ещё декор (окна, перила) после изменений. */
  fixDecor(els) {
    for (const el of els) {
      const b = el.building;
      for (const d of el.decor) {
        if (d.gone) continue;
        const votes = new Map();
        for (const c of d.cells) if (c) votes.set(c.cluster, (votes.get(c.cluster) || 0) + 1);
        let host, best = 0;
        for (const [h, n] of votes) if (n > best) { best = n; host = h; }
        const old = d.host || null;
        if (best >= Math.min(d.need, d.cells.length)) {
          if (host !== old) {
            if (old) old.decor.delete(d); else this.dirtyEls.add(el);
            d.host = host;
            if (host) { host.decor.add(d); host.dirtyMesh = true; }
          }
        } else {
          if (old) { old.decor.delete(d); old.dirtyMesh = true; } else this.dirtyEls.add(el);
          d.gone = true; d.host = null;
          if (d.kind !== 'cloth') this.releaseDecor(b, el, d, old);
          else { const src = old && this.clusters.has(old) ? old : b; this.hooks.shatter({ boxes: d.boxes, at: placeOf(src), q: src === b ? b.quat : src.body.rotation(), power: 0.3, char: d.char || 0 }); }
        }
      }
      for (const g of el.glass) if (g.decor.gone || g.decor.host) { if (g.broken) this.hooks.glassGone(g, b); else this.breakGlass(b, g, g.decor.host); }
    }
  }

  /** Крепление потеряно: рама или дверь падает целиком либо сразу рассыпается. */
  releaseDecor(b, el, d, from) {
    const { c, size } = bounds(d);
    const src = from && from.body && this.clusters.has(from) ? from : b;
    const w = src.toWorld(c), blast = this.lastBlast, rot = src === b ? b.quat : src.body.rotation();
    const near = blast && this.time - blast.t < 0.4 ? Math.hypot(w[0] - blast.p[0], w[1] - blast.p[1], w[2] - blast.p[2]) : 99;
    const metal = d.kind === 'rail' || d.kind === 'box';
    if (near < 2.4 || this.props.size > LIMITS.props || (d.kind === 'window' && this.rng() < 0.3)) {
      this.hooks.shatter({ boxes: d.boxes, at: placeOf(src), q: rot, from: near < 9 ? blast.p : null, power: 1 });
      this.hooks.decorBroken(d, w);
      return;
    }
    const dv = near < 6 ? blast.p.map((q, i) => ((w[i] - q) / near) * (7 - near)) : [0, 0, 0];
    this.addProp(b, { boxes: d.boxes.map((q) => [q[0] - c[0], q[1] - c[1], q[2] - c[2], ...q.slice(3)]), size, pos: w, m: metal ? 30 : 18, centered: true, metal, name: d.kind, fuel: metal ? 0 : 14 },
      { dynamic: true, world: true, rot, vel: dv, ang: [this.rng() * 2 - 1, this.rng() * 2 - 1, this.rng() * 2 - 1] });
  }

  /** Раму, дверь или занавеску разносит в щепки. */
  breakDecor(b, el, d, P, power = 1) {
    if (d.gone) return;
    const src = d.host || b, q = d.host ? d.host.body.rotation() : b.quat, w = src.toWorld(bounds(d).c), at = placeOf(src);
    d.gone = true;
    if (d.host) { d.host.decor.delete(d); d.host.dirtyMesh = true; d.host = null; } else this.dirtyEls.add(el);
    this.hooks.shatter({ boxes: d.boxes, at, q, from: P, power, char: d.char || 0 });
    this.hooks.decorBroken(d, w);
    for (const g of el.glass) if (g.decor === d) { if (g.broken) this.hooks.glassGone(g, b); else this.breakGlass(b, g, src === b ? null : src, P); }
  }

  /** Подальше от взрыва: часть брусьев выбита, остальные обломаны, но рама ещё висит. */
  tearDecor(b, el, d, P) {
    const { rng } = this, keep = [], out = [], src = d.host || b;
    for (const q of d.boxes) {
      if (rng() < 0.45) { out.push(q); continue; }
      const r = [...q], a = [3, 4, 5].reduce((m, i) => (q[i] > q[m] ? i : m), 3);
      if (q[a] > 0.5 && rng() < 0.55) { const f = rng.range(0.25, 0.8), s = rng() < 0.5 ? -1 : 1; r[a] = q[a] * f; r[a - 3] += s * q[a] * (1 - f) / 2; const o = [...q]; o[a] = q[a] * (1 - f); o[a - 3] -= s * q[a] * f / 2; out.push(o); }
      keep.push(r);
    }
    if (keep.length < 2) { this.breakDecor(b, el, d, P); return; }
    d.boxes = keep; d._b = null;
    if (d.host) d.host.dirtyMesh = true; else this.dirtyEls.add(el);
    this.hooks.shatter({ boxes: out, at: placeOf(src), q: d.host ? d.host.body.rotation() : b.quat, from: P, power: 0.7 });
  }

  /** Стоит ли между точками уцелевшая стена. */
  blocked(a, w, d) {
    const r = this.ray; if (d < 0.6) return false;
    Object.assign(r.origin, { x: a[0], y: a[1], z: a[2] }); Object.assign(r.dir, { x: (w[0] - a[0]) / d, y: (w[1] - a[1]) / d, z: (w[2] - a[2]) / d });
    const h = this.world.castRay(r, d - 0.45, false), o = h && this.byCollider.get(h.collider.handle);
    return !!(o && o.el && !o.cluster);
  }

  /** Ударная волна по рамам, дверям, перилам и занавескам. */
  smashDecor(P, dir, k, only = null) {
    const from = [P[0] - dir[0] * 0.3, P[1] - dir[1] * 0.3, P[2] - dir[2] * 0.3];
    for (const b of only ? [only.building] : this.buildings) for (const el of only ? [only] : b.elements) for (const d of el.decor) {
      if (d.gone) continue;
      const w = (d.host || b).toWorld(bounds(d).c), full = Math.hypot(w[0] - P[0], w[1] - P[1], w[2] - P[2]);
      if (full > 6.5 * k) continue;
      const r = (full * (this.blocked(from, w, full) ? 1.6 : 1)) / k;
      if (r < (BREAK[d.kind] ?? 2)) this.breakDecor(b, el, d, P, clamp(1.5 - r * 0.25, 0.5, 1.4));
      else if (r < 5.4 && d.kind !== 'box' && this.rng() < 0.8) this.tearDecor(b, el, d, P);
    }
  }

  breakGlass(b, g, from, P) {
    g.broken = true;
    const w = (from && this.clusters.has(from) ? from : b).toWorld(g.c), d = g.decor;
    this.hooks.glass(g, b, w, !d.gone && !d.host && this.rng() < 0.85, P);
  }

  // ---------------------------------------------------------------- взрыв
  /**
   * P — точка в мире, dir — направление полёта. o: R — радиус пробоины в бетоне, jet — насколько эпицентр утоплен вперёд,
   * glass — радиус выбитых стёкол, decor — масштаб для рам и дверей, props — радиус, где мебель в щепки,
   * push — сила толчка, bias — сколько обломков летит по ходу гранаты, panels — радиус, где вышибает швы панелей.
   */
  explode(P, dir, o = {}) {
    const { R = 1.55, jet = 0.25, glass = 11, decor = 1, push = 1, bias = 1.3, props = 2.1, panels = 0 } = o;
    this.lastBlast = { p: P, t: this.time, panels };
    this.thaw(P, 8);
    const ops = [];
    for (const b of this.buildings) {
      const p = b.toRest(P), d = quatRotate(conj(b.quat), ...dir, [0, 0, 0]);
      const q = [p[0] + d[0] * jet, p[1] + d[1] * jet, p[2] + d[2] * jet];
      if (p[0] < -glass - 3 || p[0] > b.size.len + glass + 3 || Math.abs(p[2]) > b.size.depth + glass + 3) continue;
      for (const el of b.elements) {
        const dd = boxDist(el.lo, el.hi, q);
        if (dd < R) ops.push({ dist: dd, run: () => this.blastElement(b, el, null, q, P, dir, R, { bias, push }) });
        if (dd < panels && el.kind === 'wall') ops.push({ dist: R + 0.5, run: () => this.popPanel(b, el, p, panels) });
        // ударная волна бьёт стёкла
        for (const g of el.glass) {
          if (g.broken) continue;
          const r = Math.hypot(g.c[0] - p[0], g.c[1] - p[1], g.c[2] - p[2]);
          if (r < glass && this.rng() > (r / glass) ** 1.6) this.after(r / 340 + this.rng() * 0.03, () => { if (!g.broken) this.breakGlass(b, g, g.decor.host, P); });
        }
      }
      this.wakeProps(b, p, 3.6 * Math.max(1, decor));
    }
    for (const k of [...this.clusters]) {
      const t = k.body.translation(), far = Math.hypot(t.x - P[0], t.y - P[1], t.z - P[2]);
      if (far > 12) continue;
      const q = k.toRest(P), els = new Set([...k.cells].map((c) => c.el));
      for (const el of els) {
        let near = 1e9;
        for (const c of k.cells) if (c.el === el) near = Math.min(near, Math.hypot(c.pos[0] - q[0], c.pos[1] - q[1], c.pos[2] - q[2]) - c.rad);
        if (near < R) ops.push({ dist: near + 0.5, run: () => this.clusters.has(k) && this.blastElement(k.building, el, k, q, P, dir, R * 0.9, { bias, push }) });
      }
    }
    ops.push({ dist: R + 1, run: () => this.smashDecor(P, dir, decor) });
    ops.sort((x, y) => x.dist - y.dist);
    this.queue.unshift(...ops);
    // улёгшаяся мелочь рядом разлетается щебнем
    this.ghosts = this.ghosts.filter((k) => {
      const d = Math.hypot(k.gp[0] - P[0], k.gp[1] - P[1], k.gp[2] - P[2]); if (d > R + 1.2) return true;
      return this.crumble(k);
    });
    // импульс по всему подвижному
    const reach = 8 * Math.max(1, push ** 0.5);
    const shove = (body, m, size) => {
      const t = body.translation(), dx = t.x - P[0], dy = t.y - P[1], dz = t.z - P[2], d = Math.max(0.6, Math.hypot(dx, dy, dz));
      if (d > reach) return;
      const j = 2600 * push * size * (1 - d / reach) ** 2, v = Math.min(j / m, 16);
      body.applyImpulse({ x: (dx / d) * v * m, y: (dy / d + 0.35) * v * m, z: (dz / d) * v * m }, true);
      body.applyTorqueImpulse({ x: (this.rng() - 0.5) * v * m * 0.15, y: (this.rng() - 0.5) * v * m * 0.15, z: (this.rng() - 0.5) * v * m * 0.15 }, true);
    };
    for (const k of this.clusters) { k.hit = this.time; shove(k.body, k.mass, Math.cbrt(k.vol) ** 2); }
    for (const p of [...this.props]) {
      const t = p.body.translation(), d = Math.hypot(t.x - P[0], t.y - P[1], t.z - P[2]);
      if (d > reach) continue;
      if (d < props || (d < props * 1.7 && !this.blocked(P, [t.x, t.y + 0.4, t.z], d))) this.removeProp(p, true, { from: P, power: clamp(1.5 - d * 0.2, 0.5, 1.4) });
      else if (!p.dormant) { p.hit = this.time; shove(p.body, p.m, 0.25); }
    }
  }

  /**
   * Авиабомба. Внутри core перекрытия и стены уносит целиком, до R — рвёт дырами, до panels — давление вышибает швы панелей.
   * Работа большая, поэтому вся идёт через очередь: от центра наружу, по нескольку миллисекунд за кадр.
   */
  bomb(P, dir, { core = 3.4, R = 5, panels = 9, glass = 60, decor = 3, props = 7, push = 5 } = {}) {
    this.lastBlast = { p: P, t: this.time, panels, heavy: true }; this.rush = 14; this.thaw(P, panels);
    const ops = [];
    for (const b of this.buildings) {
      const p = b.toRest(P), touch = boxDist([0, 0, -b.size.depth], [b.size.len, b.size.height, b.size.depth], p); if (touch > glass) continue;
      for (const el of b.elements) {
        const dd = boxDist(el.lo, el.hi, p);
        if (dd < R) ops.push({ dist: dd, run: () => this.blowElement(b, el, p, P, dir, { core, R, push }) });
        if (dd < panels && el.kind !== 'flight') ops.push({ dist: R + 0.2 + dd * 0.1, run: () => this.popPanel(b, el, p, panels) });
        if (el.decor.length && dd < 6.5 * decor) ops.push({ dist: R + 1.5 + dd * 0.1, run: () => this.smashDecor(P, dir, decor, el) });
        for (const g of el.glass) {
          if (g.broken) continue; const r = Math.hypot(g.c[0] - p[0], g.c[1] - p[1], g.c[2] - p[2]);
          if (r < glass && this.rng() > (r / glass) ** 2.2) this.after(r / 300 + this.rng() * 0.08, () => { if (!g.broken) this.breakGlass(b, g, g.decor.host, P); });
        }
      }
      if (touch < panels) this.wakeProps(b, p, panels);
    }
    const reach = 4 * push ** 0.5 + panels;
    for (const k of [...this.clusters]) {
      const t = k.body.translation(), d = Math.hypot(t.x - P[0], t.y - P[1], t.z - P[2]); k.hit = this.time;
      if (d < core) { ops.push({ dist: d, run: () => { if (this.clusters.has(k)) { this.pulverize(k.building, [...k.cells], k, [0, 6, 0]); this.removeCluster(k); } } }); continue; }
      if (d < reach) this.shove(k.body, k.mass, P, clamp(1400 * push * (1 - d / reach) ** 2 * Math.cbrt(k.vol) ** 2 / k.mass, 0, 20));
    }
    this.ghosts = this.ghosts.filter((k) => Math.hypot(k.gp[0] - P[0], k.gp[1] - P[1], k.gp[2] - P[2]) > R + 2 || this.crumble(k));
    for (const p of this.props) {
      const t = p.body.translation(), d = Math.hypot(t.x - P[0], t.y - P[1], t.z - P[2]); if (d > reach) continue;
      if (d < props) ops.push({ dist: R + d * 0.1, run: () => this.removeProp(p, true, { from: P, power: clamp(2.2 - d * 0.15, 0.6, 2) }) });
      else if (!p.dormant) { p.hit = this.time; this.shove(p.body, p.m, P, 10 * (1 - d / reach)); }
    }
    this.queue.unshift(...ops.sort((x, y) => x.dist - y.dist));
  }

  shove(body, m, P, v) {
    const t = body.translation(), dx = t.x - P[0], dy = t.y - P[1], dz = t.z - P[2], d = Math.max(0.6, Math.hypot(dx, dy, dz)), j = v * m, r = () => (this.rng() - 0.5) * j * 0.15;
    body.applyImpulse({ x: (dx / d) * j, y: (dy / d + 0.35) * j, z: (dz / d) * j }, true); body.applyTorqueImpulse({ x: r(), y: r(), z: r() }, true);
  }

  /** Элемент рядом с бомбой: вплотную — в щебень, чуть дальше — крупными кусками в разлёт, на краю — рваная дыра. */
  blowElement(b, el, p, P, dir, { core, R, push }) {
    const cells = [...el.cells].filter((c) => !c.cluster); if (!cells.length) return;
    const c0 = el.pos, area = cells.reduce((s, c) => s + c.area, 0), d = Math.hypot(c0[0] - p[0], c0[1] - p[1], c0[2] - p[2]), w = b.toWorld(c0), l = Math.max(0.5, Math.hypot(w[0] - P[0], w[1] - P[1], w[2] - P[2]));
    if (d > core) { this.blastElement(b, el, null, p, P, dir, R, { bias: 0.15, push: push * 0.5, fine: 0.42 }); return; }
    const out = (at, k) => at.map((v, i) => ((v - P[i]) / l) * k + (i === 1 ? k * 0.35 : 0)), v = (4 + 2.2 * push) * (1.25 - d / (core * 1.4));
    this.hooks.hole({ el, b, pos: w, r: Math.min(1.6, Math.sqrt(area) * 0.4), n: quatRotate(mulQuat(b.quat, el.q), 0, 0, 1, [0, 0, 0]), dir, cluster: null, P, heavy: true });
    const roomy = this.clusters.size < LIMITS.bodies * 0.9, far = Math.max(el.hi[0] - el.lo[0], el.hi[1] - el.lo[1], el.hi[2] - el.lo[2]) > 2;
    let list = cells;
    if ((d > core * 0.3 || far) && roomy) { // разорвать на глыбы
      const q = el.toLocal(p), res = b.fracture(el, cells, q[0], q[1], { hole: 0, reach: 9, fine: 0.8, coarse: 1.3 });
      if (res.fresh.length) { this.swapColliders(b, res.hit, res.fresh, null); list = [...el.cells].filter((c) => !c.cluster); }
    }
    // край пролома рваный: что дальше от центра взрыва, остаётся торчать или повисает на прутьях
    const dust = [], gone = new Set(), near = (c) => Math.hypot(c.pos[0] - p[0], c.pos[1] - p[1], c.pos[2] - p[2]), edge = list.length > 3 ? core * (0.66 + this.rng() * 0.2) : 1e9;
    for (const c of list) if (near(c) < edge * (0.86 + this.rng() * 0.28)) gone.add(c);
    for (const c of gone) {
      const at = b.toWorld(c.pos), q = near(c), grip = q > core * 0.5 && el.reinf ? this.catchAt(el, c, gone) : null;
      if (grip) { this.hang(b, this.spawnCluster(b, [c], null, { dv: out(at, v * 0.15), spin: 2, fly: true }), grip, 20 + this.rng() * 90); continue; }
      if (q > core * 0.24 && this.clusters.size < LIMITS.bodies && c.vol > 0.008 && this.rng() < 0.84) this.spawnCluster(b, [c], null, { dv: out(at, v * (0.6 + this.rng() * 0.8)), spin: 7, fly: true }); else dust.push(c);
    }
    if (dust.length) this.pulverize(b, dust, null, out(w, v));
    this.dirtyEls.add(el); b.dirty = true; b.nextSolve = Math.max(b.nextSolve, this.time + 0.15); this.fixDecor([el]);
  }

  /** Давление изнутри вышибает панель: часть швов рвётся. */
  popPanel(b, el, p, r) {
    let cut = false;
    for (const J of el.joints) for (const w of J.pts) {
      if (!w.ok) continue;
      const d = Math.hypot(w.p[0] - p[0], w.p[1] - p[1], w.p[2] - p[2]);
      if (d < r && this.rng() < (J.b?.kind === 'wall' && J.a.kind === 'wall' ? 0.95 : 0.6) * (1.15 - d / r)) { w.ok = false; cut = true; }
    }
    if (cut && this.rng() < 0.6) { const J = el.joints[this.rng.int(el.joints.length)], w = J.pts[this.rng.int(J.pts.length)]; if (w) this.hooks.seam(b.toWorld(w.p), el); } // из шва летит утеплитель
    if (cut) { b.dirty = true; b.nextSolve = Math.max(b.nextSolve, this.time + 0.12); }
  }

  /**
   * Кумулятивная струя: узкий канал через стены и предметы по прямой. Возвращает путь [{ p, n, d, obj, handle }].
   */
  pierce(P, dir, { R = 0.4, reach = 12, layers = 6 } = {}) {
    const r = this.ray, o = P.map((v, i) => v - dir[i] * 0.15), seen = new Set(), path = [];
    Object.assign(r.origin, { x: o[0], y: o[1], z: o[2] }); Object.assign(r.dir, { x: dir[0], y: dir[1], z: dir[2] });
    let last = null;
    for (let i = 0; i < 20 && path.length < layers; i++) {
      const h = this.world.castRayAndGetNormal(r, reach, true, undefined, undefined, undefined, undefined, (c) => !seen.has(c.handle) && !c.parent()?.isKinematic());
      if (!h) break;
      seen.add(h.collider.handle);
      const d = h.timeOfImpact, obj = this.byCollider.get(h.collider.handle) || null, p = o.map((v, k) => v + dir[k] * d);
      if (obj?.el && last === obj.el) continue;
      last = obj?.el || null;
      path.push({ p, n: [h.normal.x, h.normal.y, h.normal.z], d, obj, handle: h.collider.handle });
      if (!obj && p[1] < 0.05) break; // ушла в землю
    }
    let n = 0;
    for (const q of path) {
      const { obj } = q;
      if (obj?.isProp) this.after(q.d / 900, () => this.removeProp(obj, true, { from: q.p, power: 0.8, vel: dir.map((v) => v * 5) }));
      else if (obj?.el) {
        const el = obj.el, k = obj.cluster, b = el.building, rad = R * 0.9 ** n++;
        this.after(q.d / 900, () => {
          if (k && !this.clusters.has(k)) return;
          const mid = q.p.map((v, i) => v + dir[i] * el.t * 0.5), rest = k ? k.toRest(mid) : b.toRest(mid);
          this.lastBlast = { p: q.p, t: this.time, panels: 0 };
          this.blastElement(b, el, k, rest, q.p, dir, rad, { bias: 2.6, push: 1.5, fine: 0.14 });
        });
      }
    }
    return path;
  }

  blastElement(b, el, cluster, q, P, dir, R, { bias = 1.3, push = 1, fine = 0 } = {}) {
    const l = el.toLocal(q), off = Math.max(0, Math.abs(l[2]) - el.t / 2);
    if (off >= R) return;
    const thick = clamp(0.2 / el.t, 0.65, 1.1);
    const r = Math.sqrt(R * R - off * off) * (el.kind === 'flight' ? 0.8 : thick);
    if (r < 0.22) return;
    const cells = [...el.cells].filter((c) => c.cluster === cluster);
    const res = b.fracture(el, cells, l[0], l[1], { hole: r, reach: r * 1.75 + 0.25, fine: fine || clamp(r * 0.27, 0.2, 0.36), coarse: 1.35 });
    if (!res.fresh.length) return;
    this.swapColliders(b, res.hit, res.fresh, cluster);
    const src = cluster || b, dust = [], solo = [];
    for (const c of res.hole) {
      const d = Math.hypot(c.cx - l[0], c.cy - l[1]) / r;
      const roomy = this.clusters.size < LIMITS.bodies && this.stats.awake < LIMITS.awake * 1.3;
      if (c.vol > 0.0045 && roomy && this.rng() < (d < 0.45 ? 0.25 : 0.7)) solo.push(c); else dust.push(c);
    }
    const kick = (c) => {
      const w = src.toWorld(c.pos), dx = w[0] - P[0], dy = w[1] - P[1], dz = w[2] - P[2], d = Math.max(0.3, Math.hypot(dx, dy, dz));
      const s = (6.5 * push * (0.4 + this.rng())) / (0.6 + d), back = this.rng() < 0.3 ? -0.55 : 1;
      return [(dx / d) * s + dir[0] * s * bias * back + (this.rng() - 0.5) * 2, (dy / d) * s + 1.2 * this.rng() + dir[1] * s * back, (dz / d) * s + dir[2] * s * bias * back + (this.rng() - 0.5) * 2];
    };
    const gone = new Set(res.hole);
    for (const c of solo) {
      const grip = cluster ? null : this.catchAt(el, c, gone), k = this.spawnCluster(b, [c], cluster, { dv: grip ? kick(c).map((v) => v * 0.25) : kick(c), spin: grip ? 2 : 9, fly: true });
      if (grip) this.hang(b, k, grip, 5 + this.rng() * 55);
    }
    for (const c of dust) this.pulverize(b, [c], cluster, kick(c));
    const w = src.toWorld(el.toRest(l[0], l[1]));
    this.hooks.dust({ pos: w, amount: r * (el.t / 0.2), vel: [dir[0] * 2, 0.4, dir[2] * 2], kind: el.reinf ? 'concrete' : 'brick', burst: true });
    this.hooks.hole({ el, b, pos: w, r, n: quatRotate(cluster ? mulQuat(cluster.body.rotation(), el.q) : mulQuat(b.quat, el.q), 0, 0, 1, [0, 0, 0]), dir, cluster, P });
    if (!cluster) { this.dirtyEls.add(el); b.dirty = true; b.nextSolve = Math.max(b.nextSolve, this.time + 0.12); }
    else this.resplit(cluster, { spin: 3 });
    this.fixDecor([el]);
  }

  // ---------------------------------------------------------------- удары
  /** Вызывать после каждого шага физики: резкое изменение скорости = удар. */
  afterStep(dt, gravity = 9.81) {
    this.time += dt;
    let awake = 0; const crowd = clamp(this.stats.awake / LIMITS.awake - 0.8, 0, 1); // чем теснее, тем раньше мелочь укладывается спать
    for (const k of this.clusters) {
      if (k.frozen || k.body.isSleeping()) continue;
      awake++;
      let v = k.body.linvel(); const p = k.prev;
      const dx = v.x - p.x, dy = v.y - p.y + gravity * dt, dz = v.z - p.z;
      const dv = Math.hypot(dx, dy, dz);
      if (this.time - (k.hit ?? -9) > 0.15) v = this.tame(k, v, p);
      k.prev = v;
      const w = k.body.angvel(), sv = Math.hypot(v.x, v.y, v.z), sw = Math.hypot(w.x, w.y, w.z), small = k.vol < 0.12;
      if (k.hung) continue; // качается на прутьях
      // Куча засыпает сама: Rapier держит весь остров бодрым из-за одного дрожащего куска, поэтому
      // улёгшееся превращаем в неподвижное. Разбудит взрыв, обвал рядом или тяжёлый удар — см. thaw().
      if (small ? sv < 1.2 + crowd * 0.9 && sw < 5 + crowd * 4 : sv < 0.45 + crowd * 0.25 && sw < 0.6 + crowd * 0.4) {
        k.slow += dt;
        if (k.slow > (small ? 1.0 - crowd * 0.65 : 1.6 - crowd * 0.8)) { this.freeze(k); continue; }
        if (!k.damped && k.slow > 0.4) { k.damped = true; k.body.setLinearDamping(1.2); k.body.setAngularDamping(5); }
      } else {
        k.slow = Math.max(0, k.slow - dt * 2);
        if (k.damped && sv > 2) { k.damped = false; k.slow = 0; k.body.setLinearDamping(0.02); k.body.setAngularDamping(0.12); }
      }
      if (v.y < -60 || k.body.translation().y < -20) { k.lost = true; continue; }
      // удар — это потеря скорости; дрожь лежащего куска ударом не считается
      const was = Math.hypot(p.x, p.y, p.z), need = k.vol > 0.3 ? 1.9 : 3.2;
      if (dv > need && was > need * 0.8 && this.time > k.cool && this.time - k.born > 0.2) {
        k.cool = this.time + 0.25;
        this.onImpact(k, dv);
      }
    }
    for (const k of [...this.clusters]) if (k.lost) this.removeCluster(k);
    const broken = [];
    for (const p of this.props) {
      if (p.dormant || p.body.isSleeping()) continue;
      const v = p.body.linvel(), q = p.prev, dv = Math.hypot(v.x - q.x, v.y - q.y + gravity * dt, v.z - q.z);
      p.prev = this.time - (p.hit ?? -9) > 0.15 ? this.tame(p, v, q) : v;
      if (p.body.translation().y < -20) broken.push([p, false]);
      else if (!p.flat && dv > (p.m > 40 ? 4.6 : 3.8) && this.time - (p.hit ?? -9) > 0.12) broken.push([p, true]); // грохнулось об пол — в щепки
    }
    for (const [p, s] of broken) this.removeProp(p, s, { power: 0.5 });
    this.stats.awake = awake;
    for (let i = this.timers.length - 1; i >= 0; i--) if (this.timers[i].t <= this.time) this.timers.splice(i, 1)[0].fn();
  }

  /**
   * Сам по себе кусок бетона подпрыгнуть не может: отскока почти нет, толкать вверх некому. Если скорость выросла
   * без взрыва — это выталкивание из пересечения, и лишнюю энергию гасим.
   */
  tame(k, v, p) {
    const up = p.y > 0.5 ? p.y + 0.03 : Math.max(p.y, 0) + 0.35, h0 = Math.hypot(p.x, p.z), h1 = Math.hypot(v.x, v.z), lim = Math.max(h0, Math.abs(p.y) * 0.5) + 0.5;
    const y = Math.min(v.y, up), s = h1 > lim ? lim / h1 : 1, w = k.body.angvel(), wl = Math.hypot(w.x, w.y, w.z);
    if (wl > 9) { const q = 9 / wl; k.body.setAngvel({ x: w.x * q, y: w.y * q, z: w.z * q }, true); }
    if (y === v.y && s === 1) return v;
    const o = { x: v.x * s, y, z: v.z * s };
    k.body.setLinvel(o, true);
    return o;
  }

  after(sec, fn) { this.timers.push({ t: this.time + sec, fn }); }

  onImpact(k, dv) {
    const pts = [], J = k.mass * dv;
    let i = 0;
    for (const c of k.cells) {
      if (i++ > 14 || pts.length >= 4) break;
      if (!c.collider) continue;
      this.world.contactPairsWith(c.collider, (o) => {
        if (pts.length >= 4) return;
        this.world.contactPair(c.collider, o, (m) => {
          if (!m.numSolverContacts()) return;
          const q = m.solverContactPoint(0);
          if (q) pts.push({ p: [q.x, q.y, q.z], other: this.byCollider.get(o.handle) || null, handle: o.handle });
        });
      });
    }
    if (!pts.length) { const t = k.body.translation(); pts.push({ p: [t.x, t.y, t.z], other: null }); }
    this.hooks.impact({ pos: pts[0].p, J, dv, mass: k.mass, vol: k.vol, kind: k.cells.values().next().value?.el.reinf ? 'concrete' : 'brick' });
    if (k.vol < 0.03) return;
    this.queue.push({ J, run: () => this.applyImpact(k, pts, J, dv) });
  }

  applyImpact(k, pts, J, dv) {
    const { rng } = this, b = k.building;
    // 1. урон тому, во что врезались
    const seen = new Set();
    for (const { p, other, handle } of pts) {
      if (!other) { if (handle !== undefined) this.hooks.struck(handle, J / pts.length, p); continue; }
      if (other.isProp) { if (J > 1800 && other.alive) this.removeProp(other, true, { power: 0.6 }); continue; }
      const el = other.el;
      if (other.dead || seen.has(el)) continue;
      seen.add(el);
      const host = other.cluster, Hb = el.building;
      if (host && this.clusters.has(host) && host.vol < 0.06 && k.mass > host.mass * 15) { // мелкий кусок под плитой крошится, а не выстреливает
        const v = k.body.linvel(); this.pulverize(Hb, [...host.cells], host, [v.x * 0.3, 0.5, v.z * 0.3]); this.removeCluster(host); continue;
      }
      if (host && (!this.clusters.has(host) || !(host.frozen || host.body.isSleeping()))) continue;
      const cap = (el.kind === 'wall' ? 15000 : 8000) * clamp(el.t / 0.2, 0.5, 2) * (el.reinf ? 1 : 0.7);
      const ratio = J / pts.length / cap;
      if (!host) {
        const tgt = el.pristine ? el : other;
        tgt.extra = Math.min(tgt.extra + J * 4, 9e5);
        Hb.dirty = true; Hb.needSolve = true;
      }
      if (ratio > 1 && this.time > (el.cool || 0)) {
        el.cool = this.time + 0.25;
        const q = el.toLocal(host ? host.toRest(p) : Hb.toRest(p));
        const r = clamp(0.3 * Math.sqrt(ratio), 0.3, 1.25);
        const cells = [...el.cells].filter((c) => c.cluster === host);
        const res = Hb.fracture(el, cells, q[0], q[1], { hole: r, reach: r * 2 + 0.3, fine: clamp(r * 0.5, 0.3, 0.55), coarse: 1.5 });
        if (!res.fresh.length) continue;
        this.swapColliders(Hb, res.hit, res.fresh, host);
        const dust = [];
        for (const c of res.hole) {
          if (c.vol > 0.02 && this.clusters.size < LIMITS.bodies * 0.8 && rng() < 0.7) this.spawnCluster(Hb, [c], host, { dv: [0, -dv * 0.25, 0], spin: 2 }); else dust.push(c);
        }
        this.pulverize(Hb, dust, host, [0, -1, 0]);
        this.hooks.dust({ pos: p, amount: r, vel: [0, 0.3, 0], kind: el.reinf ? 'concrete' : 'brick' });
        if (!host) { this.dirtyEls.add(el); Hb.dirty = true; this.thaw(p, 4); this.wakeProps(Hb, Hb.toRest(p), 3); } else this.resplit(host);
        this.fixDecor([el]);
      }
    }
    // 2. сам обломок ломается
    if (!this.clusters.has(k)) return;
    const crowded = this.stats.awake > LIMITS.awake || this.clusters.size > LIMITS.bodies;
    if (crowded && k.vol < 1.5) return;
    const hit = pts.map((q) => k.toRest(q.p));
    const near = (p) => Math.min(...hit.map((h) => Math.hypot(h[0] - p[0], h[1] - p[1], h[2] - p[2])));
    const sev = clamp((dv - 1.4) / 6, 0, 1);
    const els = new Set([...k.cells].map((c) => c.el));
    if (dv > 2.6) { // трещина по целой панели
      let n = 0;
      for (const el of [...els].sort((a, c) => near(a.pos) - near(c.pos))) {
        if (n >= (crowded ? 1 : 2)) break;
        const cells = [...el.cells].filter((c) => c.cluster === k);
        const area = cells.reduce((s, c) => s + c.area, 0);
        const big = Math.max(...cells.map((c) => c.area));
        if (big < 0.9 || area < 1.1) continue;
        const h = hit.reduce((a, c) => (Math.hypot(...[0, 1, 2].map((i) => c[i] - el.pos[i])) < Math.hypot(...[0, 1, 2].map((i) => a[i] - el.pos[i])) ? c : a));
        const q = el.toLocal(h);
        const res = b.fracture(el, cells, q[0], q[1], { hole: 0, reach: 1.6 + sev * 2, fine: 0.55, coarse: 1.25 });
        if (!res.fresh.length) continue;
        this.swapColliders(b, res.hit, res.fresh, k);
        for (const c of res.fresh) for (const w of c.nb) if (w.a === c && !w.broken && rng() < 0.3 + sev * 0.55) w.broken = true;
        n++;
      }
    }
    const js = new Set();
    for (const el of els) for (const J of el.joints) js.add(J);
    for (const jn of js) {
      if (!jn.b || !jn.pts.length) continue;
      if (rng() < sev * (near(jn.pts[0].p) < 2.5 ? 1.5 : 0.7)) for (const w of jn.pts) if (w.ca.cluster === k || w.cb.cluster === k) w.ok = false;
    }
    for (const c of k.cells) for (const w of c.nb) if (w.a === c && !w.broken && rng() < sev * 0.4) w.broken = true;
    this.resplit(k);
  }

  // ---------------------------------------------------------------- несущая способность
  /** Разбить крупный неопёртый кусок на группы по несколько панелей. */
  partition(b, cells) {
    const byEl = new Map();
    for (const c of cells) { let a = byEl.get(c.el); if (!a) byEl.set(c.el, a = []); a.push(c); }
    if (byEl.size <= LIMITS.clusterEls) return [cells];
    const left = new Set(byEl.keys()), out = [];
    while (left.size) {
      const seed = left.values().next().value, want = 2 + this.rng.int(LIMITS.clusterEls - 1), group = [seed], q = [seed];
      left.delete(seed);
      while (q.length && group.length < want) {
        const e = q.shift();
        for (const J of e.joints) {
          const o = J.a === e ? J.b : J.a;
          if (o && left.has(o) && group.length < want && J.pts.some((w) => w.ok) && this.rng() < 0.75) { left.delete(o); group.push(o); q.push(o); }
        }
      }
      out.push(group.flatMap((e) => byEl.get(e)));
    }
    return out;
  }

  structure(b, budget) {
    if (b.dirty) {
      b.dirty = false; b.needSolve = true; b.prep = null; // дом изменился — недоделанная подготовка устарела
      const loose = b.components(b.standing(), true).filter((g) => !g.grounded);
      const els = new Set();
      for (const g of loose) {
        const vol = g.cells.reduce((s, c) => s + c.vol, 0);
        for (const c of g.cells) els.add(c.el);
        if (vol < 0.004) { this.pulverize(b, g.cells, null, [0, 0, 0]); continue; }
        for (const part of this.partition(b, g.cells)) {
          const k = this.spawnCluster(b, part, null, { spin: 0.12 }), B = this.lastBlast;
          if (B?.panels && this.time - B.t < 0.5) { // панель уносит давлением
            const w = b.toWorld(k.origin), d = Math.max(1, Math.hypot(w[0] - B.p[0], w[1] - B.p[1], w[2] - B.p[2])), f = Math.max(0, 1 - d / (B.panels * 2)) * 9;
            if (f > 0) k.hit = this.time; if (f > 0) k.body.setLinvel({ x: ((w[0] - B.p[0]) / d) * f, y: ((w[1] - B.p[1]) / d) * f * 0.6 + f * 0.15, z: ((w[2] - B.p[2]) / d) * f }, true);
          }
          if (k.vol > 0.25) this.hooks.detach(k);
          if (k.vol > 0.05 && k.vol < 1.3 && this.hangs.length < LIMITS.hangs && this.rng() < 0.45) this.snag(b, k, part);
          this.wakeProps(b, k.origin, 2.2 + Math.cbrt(k.vol) * 1.5);
          if (k.vol > 0.1) this.thaw(b.toWorld(k.origin), 4);
        }
      }
      if (els.size) this.fixDecor(els);
    }
    if (b.prep) {
      const t0 = performance.now(); let s; do s = b.prep.next(); while (!s.done && performance.now() - t0 < budget);
      if (!s.done) return; b.prep = null; const g = b.solving = s.value; b.answer = null;
      if (!this.host?.ready) { b.local = b.solver.buildSteps(g.nodes, g.bonds); return; }
      this.host.run(g.nodes, g.bonds, (a) => { // считает отдельный поток; если он умер — досчитаем сами
        if (b.solving !== g) return; if (!a) { b.local = b.solver.buildSteps(g.nodes, g.bonds); return; }
        g.nodes.forEach((n, i) => { n.sol = a.sol.slice(i * 6, i * 6 + 6); }); b.answer = a;
      });
      return;
    }
    if (b.solving) {
      if (b.local) { const t0 = performance.now(); let s; do s = b.local.next(); while (!s.done && performance.now() - t0 < budget); if (s.done) { b.local = null; b.counting = true; } return; }
      if (b.counting) { if (!b.solver.iterate(budget)) return; const u = b.solver.utilization(); b.answer = { u, fail: b.solver.failing(u), seat: null, iter: b.solver.iter }; b.counting = false; }
      if (!b.answer) return;
      const { u, fail } = b.answer, seat = b.answer.seat || fail.map((i) => b.solver.seat[i]), bonds = b.solving.bonds; b.iters = b.answer.iter;
      b.solving = b.answer = null;
      // сильно перегруженное рвётся сразу; слегка перегруженное — только если соседи не разгрузили его к следующему расчёту
      const turn = b.turn = (b.turn || 0) + 1, mark = (i) => (bonds[i].joint ? bonds[i].ref[0] : bonds[i].ref), hard = fail.some((i) => u[i] > 1.7), old = [...fail].map((i) => mark(i).over === turn - 1);
      for (const i of fail) mark(i).over = turn;
      for (let k = 0; k < fail.length; k++) {
        const i = fail[k], B = bonds[i]; if (hard && !(u[i] > 1.7 || old[k])) continue;
        if (B.joint ? !B.ref.some((w) => w.ok) : B.ref.broken) continue;
        Building.breakBond(B, seat[k] === 1);
        if (B.A > 0.08) this.hooks.crack({ pos: b.toWorld(B.c), area: B.A });
      }
      for (const el of b.elements) { el.extra *= 0.35; if (!el.pristine) for (const c of el.cells) c.extra *= 0.35; }
      b.peak = u.length ? u.reduce((a, c) => Math.max(a, c), 0) : 0;
      if (fail.length) { b.dirty = true; b.nextSolve = this.time + 0.05; }
      else if (b.peak > 0.9) { // ползучесть: почти предельные швы постепенно сдают
        bonds.forEach((B, i) => { if (u[i] > 0.85) { const q = B.joint || B.ref, h = q.health ?? 1; if (h > 0.8) { q.health = h * 0.93; b.needSolve = true; } } });
        if (b.needSolve) b.nextSolve = this.time + 0.5 + this.rng() * 0.6;
      }
      return;
    }
    if (b.needSolve && this.time >= b.nextSolve) {
      b.needSolve = false;
      b.prep = prepare(b);
    }
  }

  /** Панель оторвалась, но верхний шов ещё держат прутья: повисает и качается. */
  snag(b, k, part) {
    let best = null;
    for (const el of new Set(part.map((c) => c.el))) if (el.reinf && el.kind !== 'flight') for (const J of el.joints) { if (!J.b || !J.a.reinf || !J.b.reinf) continue; for (const w of J.pts) { const mine = w.ca.cluster === k ? w.ca : w.cb.cluster === k ? w.cb : null, stay = mine === w.ca ? w.cb : w.ca; if (mine && stay && !stay.cluster && !stay.dead && w.p[1] > k.origin[1] + 0.25 && (!best || w.p[1] > best.p[1])) best = { p: [...w.p], stay }; } }
    if (best) { this.hang(b, k, best, 4 + this.rng() * 45); const v = k.body.linvel(); k.body.setLinvel({ x: v.x * 0.3, y: 0, z: v.z * 0.3 }, true); }
  }

  /** Один раз за кадр: разгрести очередь и посчитать конструкцию в рамках бюджета времени. */
  update(budgetMs = 6) {
    const t0 = performance.now();
    let n = 0; if (this.rush > 0) { this.rush--; budgetMs = Math.max(budgetMs, 9); } // первые кадры после бомбы закрыты вспышкой
    if (this.queue.length > 60) { // завал ударов: оставляем самые сильные
      const blasts = this.queue.filter((q) => !q.J), hits = this.queue.filter((q) => q.J).sort((a, b) => b.J - a.J).slice(0, 40);
      this.queue = [...blasts, ...hits];
    }
    while (this.queue.length && (n === 0 || performance.now() - t0 < budgetMs)) { const op = this.queue.shift(); n++; try { op.run(); } catch (e) { this.fault(e); } }
    for (const b of this.buildings) if (!this.queue.length || performance.now() - t0 < budgetMs || this.time > (this.solvedAt || 0) + 0.25) { this.solvedAt = this.time; this.structure(b, Math.max(1, budgetMs - (performance.now() - t0))); }
    this.checkSupport(); if (this.hangs.length) this.checkHangs();
    if (this.clusters.size > LIMITS.bodies) this.cull();
    // модели пересобираем порциями: сначала стены, потом отлетевшие куски
    const t1 = performance.now(), lim = Math.max(2, budgetMs * 1.3);
    for (const el of this.dirtyEls) { this.dirtyEls.delete(el); this.hooks.elementChanged(el); if (performance.now() - t1 > lim) break; }
    if (!this.dirtyEls.size) for (const k of this.clusters) if (k.dirtyMesh) { k.dirtyMesh = false; this.hooks.clusterMesh(k); if (performance.now() - t1 > lim * 1.5) break; }
  }

  /** Сбой в одной операции не должен останавливать игру. */
  fault(e) { if ((this.faults = (this.faults || 0) + 1) < 6) console.error(e); }

  /** Слишком много тел: самая мелкая улёгшаяся крошка выходит из физики, но остаётся лежать на виду. */
  cull() {
    const s = [...this.clusters].filter((k) => !k.hung && k.vol < 0.14 && (k.frozen || k.body.isSleeping())).sort((a, b) => a.vol - b.vol);
    for (const k of s.slice(0, Math.max(8, this.clusters.size - LIMITS.bodies))) {
      if (k.dirtyMesh) { k.dirtyMesh = false; this.hooks.clusterMesh(k); }
      const t = k.body.translation(); k.gp = [t.x, t.y, t.z]; k.ghost = true;
      for (const d of k.decor) d.gone = true;
      for (const c of k.cells) if (c.collider) this.byCollider.delete(c.collider.handle);
      k.building.destroy([...k.cells]);
      this.bury(k); this.clusters.delete(k); this.ghosts.push(k);
    }
    while (this.ghosts.length > LIMITS.ghosts) { const k = this.ghosts.shift(); k.gone = true; this.hooks.clusterRemoved(k); }
  }

  get busy() { return this.stats.awake > 0 || this.queue.length > 0 || this.buildings.some((b) => b.dirty || b.prep || b.solving || b.needSolve); }
}

function* prepare(b) { return yield* b.graphSteps(); }

// на каком расстоянии предмет разносит в щепки
const BREAK = { window: 3.1, door: 3.2, cloth: 3.0, rail: 2.1, box: 1.9 };

/** Середина и размеры навесной детали. */
export function bounds(d) {
  if (d._b) return d._b;
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (const q of d.boxes) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], q[k] - q[3 + k] / 2); hi[k] = Math.max(hi[k], q[k] + q[3 + k] / 2); }
  return (d._b = { c: lo.map((v, k) => (v + hi[k]) / 2), size: lo.map((v, k) => hi[k] - v) });
}
const placeOf = (src) => (p, out) => { const w = src.toWorld(p); out[0] = w[0]; out[1] = w[1]; out[2] = w[2]; return out; };

function boxDist(lo, hi, p) {
  let s = 0;
  for (let i = 0; i < 3; i++) { const d = p[i] < lo[i] ? lo[i] - p[i] : p[i] > hi[i] ? p[i] - hi[i] : 0; s += d * d; }
  return Math.sqrt(s);
}

export function mulQuat(a, b) {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y, y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w, w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}
