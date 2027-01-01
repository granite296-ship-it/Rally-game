// Связывает здания с физикой: взрывы, откалывание кусков, падение, удары обломков, обрушение.

import { Building, exposedSpans } from './Structure.js';
import { StressSolver } from './StressSolver.js';
import { quatRotate, clamp, makeRng, smoothstep } from '../core/math.js';

export const LIMITS = { bodies: 420, awake: 240, clusterEls: 12 };
const tmp = [0, 0, 0];
const V = (a) => ({ x: a[0], y: a[1], z: a[2] });
const conj = (q) => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w });

/** Оторвавшаяся часть здания — одно твёрдое тело. */
export class Cluster {
  constructor(building) {
    this.building = building;
    this.cells = new Set();
    this.decor = new Set();
    this.origin = [0, 0, 0];
    this.body = null;
    this.mass = 0; this.vol = 0;
    this.prev = { x: 0, y: 0, z: 0 };
    this.cool = 0; this.born = 0; this.still = 0; this.slow = 0; this.damped = false;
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
    this.hooks = new Proxy(hooks, { get: (t, k) => t[k] || (() => {}) });
    this.buildings = [];
    this.clusters = new Set();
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

  addCollider(c, body, origin, shrink) {
    c.collider = this.world.createCollider(this.cellDesc(c, origin, shrink), body);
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

  removeProp(p, shatter, vel = [0, 0, 0]) {
    if (!p.alive) return;
    p.alive = false;
    const t = p.body.translation();
    if (shatter) this.hooks.shards({ pos: [t.x, t.y + (p.centered ? 0 : p.size[1] / 2), t.z], vel, spread: Math.max(...p.size) / 2, count: clamp(p.m * 0.5, 4, 26), kind: p.metal ? 'metal' : 'wood' });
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
      k.frozen = false; k.slow = 0; k.still = 0;
      k.body.setBodyType(this.R.RigidBodyType.Dynamic, true);
    }
  }

  // ---------------------------------------------------------------- обломки
  /** Оторвать набор ячеек в одно динамическое тело. from — тело-источник (или null, если от здания). */
  spawnCluster(b, cells, from, { dv = null, spin = 0 } = {}) {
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
    k.prev = { x: lv[0], y: lv[1], z: lv[2] };
    for (const c of cells) {
      this.dropCollider(c);
      if (c.cluster) c.cluster.cells.delete(c);
      else this.dirtyEls.add(c.el);
      c.cluster = k;
      k.cells.add(c);
      this.addCollider(c, k.body, o, vol > 0.3 ? 0.012 : 0.006);
    }
    this.clusters.add(k);
    k.dirtyMesh = true;
    return k;
  }

  removeCluster(k) {
    if (!this.clusters.delete(k)) return;
    for (const c of k.cells) if (c.collider) this.byCollider.delete(c.collider.handle);
    this.world.removeRigidBody(k.body);
    this.hooks.clusterRemoved(k);
  }

  /** Превратить ячейки в щебень и пыль. */
  pulverize(b, cells, from, vel) {
    for (const c of cells) {
      const w = (from || b).toWorld(c.pos);
      this.hooks.shards({ pos: w, vel, spread: c.rad * 0.7, count: clamp(Math.round(c.vol * 260), 2, 12), kind: c.el.reinf ? 'concrete' : 'brick', size: clamp(Math.cbrt(c.vol) * 0.35, 0.03, 0.14) });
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
        }
      }
      for (const g of el.glass) if (!g.broken && (g.decor.gone || g.decor.host)) this.breakGlass(b, g, g.decor.host);
    }
  }

  releaseDecor(b, el, d, from) {
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (const q of d.boxes) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], q[k] - q[3 + k] / 2); hi[k] = Math.max(hi[k], q[k] + q[3 + k] / 2); }
    const c = [0, 1, 2].map((k) => (lo[k] + hi[k]) / 2), size = [0, 1, 2].map((k) => hi[k] - lo[k]);
    const src = from && from.body && this.clusters.has(from) ? from : b;
    const w = src.toWorld(c), blast = this.lastBlast;
    const near = blast && this.time - blast.t < 0.3 ? Math.hypot(w[0] - blast.p[0], w[1] - blast.p[1], w[2] - blast.p[2]) : 99;
    const metal = d.kind === 'rail' || d.kind === 'box';
    if (near < 1.3 || this.props.size > 420 || (d.kind === 'window' && this.rng() < 0.35)) {
      this.hooks.shards({ pos: w, vel: [0, 1, 0], spread: Math.max(...size) / 2, count: 14, kind: metal ? 'metal' : 'wood' });
      return;
    }
    const dv = near < 6 ? blast.p.map((q, i) => ((w[i] - q) / near) * (7 - near)) : [0, 0, 0];
    this.addProp(b, { boxes: d.boxes.map((q) => [q[0] - c[0], q[1] - c[1], q[2] - c[2], ...q.slice(3)]), size, pos: w, m: metal ? 30 : 18, centered: true, metal },
      { dynamic: true, world: true, rot: src === b ? b.quat : src.body.rotation(), vel: dv, ang: [this.rng() * 2 - 1, this.rng() * 2 - 1, this.rng() * 2 - 1] });
  }

  breakGlass(b, g, from) {
    g.broken = true;
    const w = (from && this.clusters.has(from) ? from : b).toWorld(g.c);
    this.hooks.glass(g, b, w);
  }

  // ---------------------------------------------------------------- взрыв
  /** P — точка в мире, dir — направление полёта гранаты, R — радиус пробоины в бетоне. */
  explode(P, dir, R = 1.55) {
    this.lastBlast = { p: P, t: this.time };
    this.thaw(P, 8);
    const ops = [];
    for (const b of this.buildings) {
      const p = b.toRest(P), d = quatRotate(conj(b.quat), ...dir, [0, 0, 0]);
      // эпицентр чуть утоплен внутрь — кумулятивная струя бьёт вперёд
      const q = [p[0] + d[0] * 0.25, p[1] + d[1] * 0.25, p[2] + d[2] * 0.25];
      if (p[0] < -14 || p[0] > b.size.len + 14 || Math.abs(p[2]) > b.size.depth + 14) continue;
      for (const el of b.elements) {
        const dd = boxDist(el.lo, el.hi, q);
        if (dd < R) ops.push({ dist: dd, run: () => this.blastElement(b, el, null, q, P, dir, R) });
      }
      // ударная волна бьёт стёкла
      for (const el of b.elements) for (const g of el.glass) {
        if (g.broken) continue;
        const r = Math.hypot(g.c[0] - p[0], g.c[1] - p[1], g.c[2] - p[2]);
        if (r < 11 && this.rng() > (r / 11) ** 1.6) this.after(r / 340 + this.rng() * 0.03, () => { if (!g.broken) this.breakGlass(b, g, g.decor.host); });
      }
      this.wakeProps(b, p, 3.6);
    }
    for (const k of [...this.clusters]) {
      const t = k.body.translation(), far = Math.hypot(t.x - P[0], t.y - P[1], t.z - P[2]);
      if (far > 12) continue;
      const q = k.toRest(P), els = new Set([...k.cells].map((c) => c.el));
      for (const el of els) {
        let near = 1e9;
        for (const c of k.cells) if (c.el === el) near = Math.min(near, Math.hypot(c.pos[0] - q[0], c.pos[1] - q[1], c.pos[2] - q[2]) - c.rad);
        if (near < R) ops.push({ dist: near + 0.5, run: () => this.clusters.has(k) && this.blastElement(k.building, el, k, q, P, dir, R * 0.9) });
      }
    }
    ops.sort((a, b) => a.dist - b.dist);
    this.queue.unshift(...ops);
    // импульс по всему подвижному
    const push = (body, m, size) => {
      const t = body.translation(), dx = t.x - P[0], dy = t.y - P[1], dz = t.z - P[2], d = Math.max(0.6, Math.hypot(dx, dy, dz));
      if (d > 8) return false;
      const j = 2600 * size * (1 - d / 8) ** 2, v = Math.min(j / m, 16);
      body.applyImpulse({ x: (dx / d) * v * m, y: (dy / d + 0.35) * v * m, z: (dz / d) * v * m }, true);
      body.applyTorqueImpulse({ x: (this.rng() - 0.5) * v * m * 0.15, y: (this.rng() - 0.5) * v * m * 0.15, z: (this.rng() - 0.5) * v * m * 0.15 }, true);
      return d;
    };
    for (const k of this.clusters) push(k.body, k.mass, Math.cbrt(k.vol) ** 2);
    for (const p of [...this.props]) {
      if (p.dormant) continue;
      const t = p.body.translation(), d = Math.hypot(t.x - P[0], t.y - P[1], t.z - P[2]);
      if (d < 1.9) this.removeProp(p, true, [dir[0] * 4, 3, dir[2] * 4]); else push(p.body, p.m, 0.25);
    }
  }

  blastElement(b, el, cluster, q, P, dir, R) {
    const l = el.toLocal(q), off = Math.max(0, Math.abs(l[2]) - el.t / 2);
    if (off >= R) return;
    const thick = clamp(0.2 / el.t, 0.65, 1.1);
    const r = Math.sqrt(R * R - off * off) * (el.kind === 'flight' ? 0.8 : thick);
    if (r < 0.22) return;
    const cells = [...el.cells].filter((c) => c.cluster === cluster);
    const res = b.fracture(el, cells, l[0], l[1], { hole: r, reach: r * 1.75 + 0.25, fine: clamp(r * 0.27, 0.2, 0.36), coarse: 1.35 });
    if (!res.fresh.length) return;
    this.swapColliders(b, res.hit, res.fresh, cluster);
    const src = cluster || b, dust = [], solo = [];
    for (const c of res.hole) {
      const d = Math.hypot(c.cx - l[0], c.cy - l[1]) / r;
      const roomy = this.clusters.size < LIMITS.bodies;
      if (c.vol > 0.0045 && roomy && this.rng() < (d < 0.45 ? 0.25 : 0.7)) solo.push(c); else dust.push(c);
    }
    const kick = (c) => {
      const w = src.toWorld(c.pos), dx = w[0] - P[0], dy = w[1] - P[1], dz = w[2] - P[2], d = Math.max(0.3, Math.hypot(dx, dy, dz));
      const s = (6.5 * (0.4 + this.rng())) / (0.6 + d), back = this.rng() < 0.3 ? -0.55 : 1;
      return [(dx / d) * s + dir[0] * s * 1.3 * back + (this.rng() - 0.5) * 2, (dy / d) * s + 1.2 * this.rng() + dir[1] * s * back, (dz / d) * s + dir[2] * s * 1.3 * back + (this.rng() - 0.5) * 2];
    };
    for (const c of solo) this.spawnCluster(b, [c], cluster, { dv: kick(c), spin: 9 });
    for (const c of dust) this.pulverize(b, [c], cluster, kick(c));
    const w = src.toWorld(el.toRest(l[0], l[1]));
    this.hooks.dust({ pos: w, amount: r * (el.t / 0.2), vel: [dir[0] * 2, 0.4, dir[2] * 2], kind: el.reinf ? 'concrete' : 'brick', burst: true });
    if (!cluster) { this.dirtyEls.add(el); b.dirty = true; b.nextSolve = Math.max(b.nextSolve, this.time + 0.12); }
    else this.resplit(cluster, { spin: 3 });
    this.fixDecor([el]);
  }

  // ---------------------------------------------------------------- удары
  /** Вызывать после каждого шага физики: резкое изменение скорости = удар. */
  afterStep(dt, gravity = 9.81) {
    this.time += dt;
    let awake = 0;
    const calm = !this.lastBlast || this.time - this.lastBlast.t > 0.3;
    for (const k of this.clusters) {
      if (k.frozen || k.body.isSleeping()) continue;
      awake++;
      const v = k.body.linvel(), p = k.prev;
      const dx = v.x - p.x, dy = v.y - p.y + gravity * dt, dz = v.z - p.z;
      const dv = Math.hypot(dx, dy, dz);
      k.prev = v;
      // помогаем кучам засыпать: Rapier держит весь остров бодрым из-за одного дрожащего куска
      // лежавший кусок внезапно «выстрелил» — это выталкивание из проникновения, гасим лишнюю энергию
      if (k.slow > 0.2 && dv > 0.9 && calm) {
        const a = k.body.angvel();
        k.body.setLinvel({ x: p.x * 0.5, y: Math.min(0, p.y * 0.5), z: p.z * 0.5 }, true);
        k.body.setAngvel({ x: a.x * 0.2, y: a.y * 0.2, z: a.z * 0.2 }, true);
        k.prev = k.body.linvel();
        k.slow += dt;
        continue;
      }
      const w = k.body.angvel(), sv = Math.abs(v.x) + Math.abs(v.y) + Math.abs(v.z), sw = Math.abs(w.x) + Math.abs(w.y) + Math.abs(w.z);
      if (sv < 1.2 && sw < 6) {
        k.slow += dt;
        if (k.slow > (k.vol < 0.12 ? 1.1 : 2.2)) { // осело: мелочь замораживаем, крупное укладываем спать
          if (k.vol < 0.12) { k.frozen = true; k.body.setBodyType(this.R.RigidBodyType.Fixed, false); } else k.body.sleep();
          k.slow = k.vol < 0.12 ? 0 : 1.4;
          continue;
        }
        if (!k.damped && k.slow > 0.45) { k.damped = true; k.body.setLinearDamping(1.2); k.body.setAngularDamping(5); }
      } else {
        k.slow = 0;
        if (k.damped && sv > 2) { k.damped = false; k.body.setLinearDamping(0.02); k.body.setAngularDamping(0.12); }
      }
      if (sv + sw * 0.3 < 0.25) {
        if ((k.still += dt) > 0.7) { k.still = 0.4; k.body.sleep(); continue; }
      } else k.still = 0;
      if (v.y < -60 || k.body.translation().y < -20) { k.lost = true; continue; }
      if (dv > (k.vol > 0.3 ? 1.9 : 3.2) && this.time > k.cool && this.time - k.born > 0.2) {
        k.cool = this.time + 0.25;
        this.onImpact(k, dv);
      }
    }
    for (const k of [...this.clusters]) if (k.lost) this.removeCluster(k);
    for (const p of [...this.props]) if (!p.dormant && !p.body.isSleeping() && p.body.translation().y < -20) this.removeProp(p, false);
    this.stats.awake = awake;
    for (let i = this.timers.length - 1; i >= 0; i--) if (this.timers[i].t <= this.time) this.timers.splice(i, 1)[0].fn();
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
          if (q) pts.push({ p: [q.x, q.y, q.z], other: this.byCollider.get(o.handle) || null });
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
    for (const { p, other } of pts) {
      if (!other) continue;
      if (other.isProp) { if (J > 2500 && other.alive) this.removeProp(other, true); continue; }
      const el = other.el;
      if (other.dead || seen.has(el)) continue;
      seen.add(el);
      const host = other.cluster, Hb = el.building;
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
      b.dirty = false; b.needSolve = true;
      const loose = b.components(b.standing(), true).filter((g) => !g.grounded);
      const els = new Set();
      for (const g of loose) {
        const vol = g.cells.reduce((s, c) => s + c.vol, 0);
        for (const c of g.cells) els.add(c.el);
        if (vol < 0.004) { this.pulverize(b, g.cells, null, [0, 0, 0]); continue; }
        for (const part of this.partition(b, g.cells)) {
          const k = this.spawnCluster(b, part, null, { spin: 0.12 });
          if (k.vol > 0.25) this.hooks.detach(k);
          this.wakeProps(b, k.origin, 2.2 + Math.cbrt(k.vol) * 1.5);
          if (k.vol > 0.1) this.thaw(b.toWorld(k.origin), 4);
        }
      }
      if (els.size) this.fixDecor(els);
    }
    if (b.solving) {
      if (!b.solver.iterate(budget)) return;
      const u = b.solver.utilization(), fail = b.solver.failing(u), bonds = b.solving.bonds;
      b.solving = null;
      for (const i of fail) {
        const B = bonds[i];
        if (B.joint ? !B.ref.some((w) => w.ok) : B.ref.broken) continue;
        Building.breakBond(B);
        if (B.A > 0.08) this.hooks.crack({ pos: b.toWorld(B.c), area: B.A });
      }
      for (const el of b.elements) { el.extra *= 0.35; if (!el.pristine) for (const c of el.cells) c.extra *= 0.35; }
      b.peak = u.length ? u.reduce((a, c) => Math.max(a, c), 0) : 0;
      if (fail.length) { b.dirty = true; b.nextSolve = this.time + 0.05; }
      else if (b.peak > 0.9) { // ползучесть: почти предельные швы постепенно сдают
        bonds.forEach((B, i) => { if (u[i] > 0.85) { if (B.joint) B.joint.health = (B.joint.health ?? 1) * 0.93; else B.ref.health *= 0.93; } });
        b.needSolve = true; b.nextSolve = this.time + 0.5 + this.rng() * 0.6;
      }
      return;
    }
    if (b.needSolve && this.time >= b.nextSolve) {
      b.needSolve = false;
      b.solving = b.graph();
      b.solver.build(b.solving.nodes, b.solving.bonds);
    }
  }

  /** Один раз за кадр: разгрести очередь и посчитать конструкцию в рамках бюджета времени. */
  update(budgetMs = 6) {
    const t0 = performance.now();
    let n = 0;
    if (this.queue.length > 60) { // завал ударов: оставляем самые сильные
      const blasts = this.queue.filter((q) => !q.J), hits = this.queue.filter((q) => q.J).sort((a, b) => b.J - a.J).slice(0, 40);
      this.queue = [...blasts, ...hits];
    }
    while (this.queue.length && (n === 0 || performance.now() - t0 < budgetMs)) { this.queue.shift().run(); n++; }
    for (const b of this.buildings) this.structure(b, Math.max(1.5, budgetMs - (performance.now() - t0)));
    if (this.clusters.size > LIMITS.bodies) this.cull();
    for (const el of this.dirtyEls) this.hooks.elementChanged(el);
    this.dirtyEls.clear();
    for (const k of this.clusters) if (k.dirtyMesh) { k.dirtyMesh = false; this.hooks.clusterMesh(k); }
  }

  /** Слишком много тел — убрать самые мелкие уснувшие. */
  cull() {
    const s = [...this.clusters].filter((k) => k.vol < 0.06 && (k.frozen || k.body.isSleeping())).sort((a, b) => a.vol - b.vol);
    for (const k of s.slice(0, Math.max(8, this.clusters.size - LIMITS.bodies))) {
      for (const d of [...k.decor]) { d.gone = true; k.decor.delete(d); }
      k.building.destroy(k.cells);
      this.removeCluster(k);
    }
  }

  get busy() { return this.stats.awake > 0 || this.queue.length > 0 || this.buildings.some((b) => b.dirty || b.solving || b.needSolve); }
}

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
