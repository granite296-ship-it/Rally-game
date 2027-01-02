// Связывает здания с физикой: взрывы, откалывание кусков, падение, удары обломков, обрушение.

import { Building, exposedSpans } from './Structure.js';
import { StressSolver } from './StressSolver.js';
import { polyArea } from './poly.js';
import { surge, ripple } from '../blast.js';
import { noise2, quatRotate, clamp, lerp as lerpN, makeRng, smoothstep, rigidAt, mulQuat, conj } from '../core/math.js';
import { Doors } from './doors.js';
import { ruin, stub } from './ruin.js';

const RUSH = 54; // за столько кадров бомба должна сделать своё
export const LIMITS = { bodies: 420, awake: 210, clusterEls: 12, ghosts: 1500, props: 130, hangs: 30 };
const tmp = [0, 0, 0];
/** Выпуклый контур кусков одной панели в её плоскости. */
function hull2(cells) {
  const P = []; for (const c of cells) for (let i = 0; i < c.poly.length; i += 2) P.push([c.poly[i], c.poly[i + 1]]); P.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const side = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), run = (L) => { const H = []; for (const p of L) { while (H.length > 1 && side(H.at(-2), H.at(-1), p) <= 1e-4) H.pop(); H.push(p); } H.pop(); return H; };
  return [...run(P), ...run(P.reverse())].flat();
}
const V = (a) => ({ x: a[0], y: a[1], z: a[2] });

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

/** Мелкий осколок стены в полёте: тела в физике у него нет, он летит по баллистике, а препятствия ищет редким лучом. */
class Flyer {
  constructor(p, q, v, w) { this.p = { x: p[0], y: p[1], z: p[2] }; this.q = { x: q.x, y: q.y, z: q.z, w: q.w }; this.v = { x: v[0], y: v[1], z: v[2] }; this.w = w; this.next = 0; this.age = 0; this.hit = null; this.lay = null; }
  translation() { return this.p; } rotation() { return this.q; } linvel() { return this.v; } angvel() { return this.w; } mass() { return 1; }
  isSleeping() { return false; } isValid() { return false; }
  setLinvel(v) { this.v = { x: v.x, y: v.y, z: v.z }; this.next = 0; } setAngvel(w) { this.w = { x: w.x, y: w.y, z: w.z }; }
  applyImpulse() {} applyImpulseAtPoint() {} applyTorqueImpulse() {} setTranslation() {} setRotation() {} setLinearDamping() {} setAngularDamping() {} wakeUp() {} sleep() {}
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

/** Удаляя тело, обёртка Rapier перебирает коллайдеры всего мира (а их в городе десятки тысяч) в поисках исчезнувших.
 *  Мы и так знаем, какие исчезли: свои у этого тела. */
function lean(world) {
  const C = world.colliders, drop = world.removeRigidBody.bind(world); if (!C?.unmap || world.lean) return; world.lean = true; C.unmapRemovedColliders = () => {};
  world.mapNewSoftBodies = () => world.impulseJoints.unmapRemovedJoints(); // после каждого шага библиотека перебирала все тела и коллайдеры, искала новые от рвущихся мягких тел. Мягких тел у нас нет, а перебор съедал до половины шага
  world.removeRigidBody = (rb) => { const H = []; for (let i = rb.numColliders(); i-- > 0;) { const c = rb.collider(i); if (c) H.push(c.handle); } drop(rb); for (const h of H) C.unmap(h); };
}

export class DestructionWorld {
  constructor(RAPIER, world, hooks = {}) {
    this.R = RAPIER; this.world = world;
    tunePhysics(world);
    this.hooks = new Proxy(hooks, { get: (t, k) => t[k] || (() => {}) });
    this.buildings = [];
    lean(world); this.clusters = new Set(); this.rest = new Set(); this.beds = new Map(); this.orphans = new Set(); /* стены, от которых отвалились куски: держатся ли ещё их рамы и двери */ this.parked = new Set();
    this.stuck = [];
    this.hangs = [];               // куски, повисшие на арматуре
    this.ghosts = [];              // улёгшаяся мелочь: видна, но из физики уже убрана
    this.panes = [];               // разбитые стёкла, из которых ещё не высыпались осколки
    this.chips = [];               // мелкие осколки в полёте, без тел
    this.ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
    this.props = new Set();        // вещи, которые сорвало с места; стоящие на месте — в доме, в b.dorm
    this.doors = new Doors(this);
    this.only = null;              // взрыв действует только на этот дом (его только что разбудили)
    this.bare = new Set(); this.byCollider = new Map();   // handle коллайдера -> Cell | prop
    this.queue = [];               // отложенные операции (взрывы/удары), чтобы не ронять кадр
    this.fast = []; this.gale = 0; // что срывает первой волной: это делаем сразу, не дожидаясь очереди
    this.surf = []; this.born = this.hasty = 0; // дела взрывов, до которых волна ещё не дошла, и когда рвануло
    this.timers = [];
    this.dirtyEls = new Set();
    this.time = 0;
    this.rng = makeRng(1234);
    this.stats = { awake: 0, props: 0, solve: 0 }; this.rush = 0;
  }

  // ---------------------------------------------------------------- здания
  addBuilding(b) { for (const _ of this.raise(b)); return b; }

  /** Поставить дом по частям: после каждой порции можно вернуться к кадру. live = false — пока в стороне, физика его не видит. */
  *raise(b, live = true) {
    const { R, world } = this; let n = 0;
    // Дом разложен на десятки неподвижных тел, по этажам и пролётам: когда от тела откалывается или к нему добавляется кусок,
    // движок перебирает все коллайдеры этого тела, и с одним телом на дом это стоило до четырёх миллисекунд за шаг.
    b.bodies = new Map(); b.bodyOf = (el) => { const k = Math.floor((el.pos[1] + 0.3) / 2.7) * 64 + Math.floor(el.pos[0] / 6.5) * 2 + (el.pos[2] > 0 ? 1 : 0); let q = b.bodies.get(k); if (!q) b.bodies.set(k, q = world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(...b.pos).setRotation(b.quat))); return q; };
    b.body = world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(...b.pos).setRotation(b.quat)); b.bodies.set(-1, b.body); b.live = live;
    b.solver = new StressSolver();
    b.solving = null; b.dirty = false; b.needSolve = false; b.nextSolve = 0; b.scarred = false; b.dorm = new Set(); b.frail = 0; b.round = 99;
    b.toWorld = (p, out = [0, 0, 0]) => { quatRotate(b.quat, p[0], p[1], p[2], out); out[0] += b.pos[0]; out[1] += b.pos[1]; out[2] += b.pos[2]; return out; };
    b.toRest = (w, out = [0, 0, 0]) => quatRotate(conj(b.quat), w[0] - b.pos[0], w[1] - b.pos[1], w[2] - b.pos[2], out);
    const lo = [0, 0, -b.size.depth], hi = [b.size.len, b.size.height, b.size.depth]; b.gap = (P) => boxDist(lo, hi, b.toRest(P)); // сколько метров от точки до дома
    for (const el of b.elements) { for (const c of el.cells) { this.addCollider(c, b.bodyOf(el), [0, 0, 0], 0); if (!live) c.collider.setEnabled(false); if (++n % 150 === 0) yield; } el.hidden = false; }
    for (const p of b.props) { const q = this.addProp(b, p); if (!live) q.collider.setEnabled(false); if (++n % 60 === 0) yield; }
    if (live) this.buildings.push(b);
  }

  /** Перенести нетронутый дом на другое место. Соударения переключаем порциями, иначе кадр дёрнется. yield 1 — дождаться шага физики. */
  *shift(b, pos, yaw, N = 320) {
    const cols = b.cols ??= b.elements.flatMap((el) => [...el.cells].map((c) => c.collider)), pr = [...b.dorm];
    if (b.live) { b.live = false; this.buildings = this.buildings.filter((q) => q !== b); for (const p of pr) p.collider.setEnabled(false); for (let i = 0; i < cols.length; i++) { cols[i].setEnabled(false); if (i % N === N - 1) yield 1; } yield 1; }
    b.pos = [...pos]; b.yaw = yaw; b.quat = { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }; for (const q of b.bodies.values()) { q.setTranslation(V(b.pos), false); q.setRotation(b.quat, false); }
    for (let i = 0; i < pr.length; i++) { const p = pr[i], w = b.toWorld(p.pos), a = (p.yaw || 0) / 2; p.at = V(w); p.body.setTranslation(p.at, false); p.body.setRotation(mulQuat(b.quat, { x: 0, y: Math.sin(a), z: 0, w: Math.cos(a) }), false); if (i % 300 === 299) yield; }
    yield 2; // здесь модель переезжает следом
    for (let i = 0; i < cols.length; i++) { cols[i].setEnabled(true); if (i % N === N - 1) yield 1; }
    for (const p of pr) p.collider.setEnabled(true); b.live = true; this.buildings.push(b);
  }

  /** Снести дом целиком, вместе с обломками и вещами. */
  removeBuilding(b) {
    for (const k of [...this.rest]) if (k.building === b) this.rise(k); for (const k of [...this.clusters]) if (k.building === b) this.removeCluster(k); this.ghosts = this.ghosts.filter((k) => k.building !== b || (this.unpin(k), this.hooks.clusterRemoved(k), false)); this.chips = this.chips.filter((k) => k.building !== b);
    for (const p of [...b.dorm, ...this.props]) if (p.building === b) { p.alive = false; this.byCollider.delete(p.collider.handle); this.world.removeRigidBody(p.body); this.props.delete(p); } b.dorm.clear();
    for (const el of b.elements) { this.dirtyEls.delete(el); for (const c of el.cells) if (c.collider) this.byCollider.delete(c.collider.handle); }
    for (const q of b.bodies.values()) this.world.removeRigidBody(q); this.buildings = this.buildings.filter((q) => q !== b); b.gone = true;
  }

  /** Новая игра: всё летящее и ждущее очереди убрать, целые дома оставить. */
  reset() {
    for (const k of [...this.rest]) this.rise(k); for (const k of [...this.clusters]) this.removeCluster(k); for (const k of this.ghosts) { this.unpin(k); this.hooks.clusterRemoved(k); } for (const p of [...this.props]) this.removeProp(p, false);
    for (const k of ['ghosts', 'panes', 'chips', 'queue', 'surf', 'timers', 'hangs']) this[k].length = 0; this.orphans.clear(); this.fast.length = 0; this.stuck.length = this.until = 0; this.touched = undefined; if (this.tour) this.tour.length = 0; this.dirtyEls.clear(); this.parked.clear(); this.rush = 0; this.lastBlast = null; this.faults = 0;
  }

  /** Элемент изменился: модель перестроить, дом больше не новый. */
  stain(el) { this.dirtyEls.add(el); el.building.scarred = true; }

  /** Вещи не дальше r от точки: сорванные и стоящие на месте. */
  around(P, r) {
    const out = [], far = (t) => Math.abs(t.x - P[0]) > r || Math.abs(t.z - P[2]) > r || Math.abs(t.y - P[1]) > r + 1;
    for (const p of this.props) if (!far(p.body.translation())) out.push(p);
    for (const b of this.only ? [this.only] : this.buildings) if (b.gap(P) < r) for (const p of b.dorm) if (!far(p.at)) out.push(p);
    return out;
  }

  cellDesc(c, origin, shrink) {
    const { R } = this, el = c.el, hz = (c.z1 - c.z0) / 2 - Math.min(shrink, (c.z1 - c.z0) * 0.1);
    let d, px = c.cx, py = c.cy;
    if (el.bond && shrink && c.vol > 0.03) { // у обломка кладки углы сбиты: он катится и ложится боком, а не встаёт кубиком
      const P = c.poly, n = P.length / 2, pts = []; for (let i = 0; i < n; i++) for (const j of [(i + 1) % n, (i + n - 1) % n]) { const ax = P[i * 2], ay = P[i * 2 + 1], dx = P[j * 2] - ax, dy = P[j * 2 + 1] - ay, t = Math.min(0.3, 0.16 / (Math.hypot(dx, dy) || 1)); for (const s of [-1, 1]) pts.push((ax + dx * t - px) * 0.97, (ay + dy * t - py) * 0.97, s * hz * 0.96); }
      d = R.ColliderDesc.convexHull(new Float32Array(pts));
    }
    if (d) void 0; else if (c.rect) {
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
    const w = el.toRest(px, py, c.z1 - c.z0 < el.t - 1e-3 ? (c.z0 + c.z1) / 2 : 0);
    return d.setTranslation(w[0] - origin[0], w[1] - origin[1], w[2] - origin[2]).setRotation(el.q).setFriction(0.85).setRestitution(0.02).setDensity(el.dens);
  }

  addCollider(c, body, origin, shrink, small = false) {
    c.collider = this.world.createCollider(this.cellDesc(c, origin, shrink).setCollisionGroups(small ? SMALL : BIG), body);
    this.byCollider.set(c.collider.handle, c);
  }

  dropCollider(c) {
    if (c.skin) { // плита была одним телом: остальным её кускам нужны свои, но только если они доживут до следующего шага
      const S = c.skin; for (const q of S) { q.skin = null; if (q !== c) this.bare.add(q); } const q = S[0]; if (q !== c && q.collider) { this.byCollider.delete(q.collider.handle); this.world.removeCollider(q.collider, true); q.collider = null; }
    }
    if (!c.collider) return;
    this.byCollider.delete(c.collider.handle);
    this.world.removeCollider(c.collider, true);
    c.collider = null;
  }

  // ---------------------------------------------------------------- предметы (мебель, рамы, перила)
  addProp(b, def, { vel, ang, dynamic = false, rot = null, world = false } = {}) {
    const { R } = this;
    const p = { ...def, building: b, alive: true, dormant: !dynamic, prev: { x: 0, y: 0, z: 0 }, isProp: true, at: null };
    const q = rot || mulQuat(b.quat, { x: 0, y: Math.sin((def.yaw || 0) / 2), z: 0, w: Math.cos((def.yaw || 0) / 2) });
    const w = world ? def.pos : b.toWorld(def.pos);
    const desc = (dynamic ? R.RigidBodyDesc.dynamic() : R.RigidBodyDesc.fixed()).setTranslation(w[0], w[1], w[2]).setRotation(q).setLinearDamping(0.1).setAngularDamping(0.3);
    if (vel) desc.setLinvel(...vel);
    if (ang) desc.setAngvel(V(ang));
    p.body = this.world.createRigidBody(desc);
    const [sx, sy, sz] = p.size, [ox, cy, oz] = p.off || [0, p.centered ? 0 : sy / 2, 0];
    const col = this.world.createCollider(R.ColliderDesc.cuboid(Math.max(0.012, sx / 2), Math.max(0.012, sy / 2), Math.max(0.012, sz / 2)).setTranslation(ox, cy, oz).setMass(p.m).setFriction(0.7), p.body);
    p.collider = col;
    this.byCollider.set(col.handle, p);
    if (dynamic) this.props.add(p); else { p.at = V(w); b.dorm.add(p); if (p.door) this.doors.add(b, p); }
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
      this.hooks.propBroken(p, at(p.off || [0, p.centered ? 0 : p.size[1] / 2, 0], [0, 0, 0]), o);
    }
    this.byCollider.delete(p.collider.handle);
    this.world.removeRigidBody(p.body);
    if (p.dormant) { p.building.dorm.delete(p); p.building.scarred = true; } else this.props.delete(p);
    this.hooks.propRemoved(p);
  }

  wakeProps(b, rest, r) {
    if (this.stats.props < LIMITS.props) for (const p of this.props) if (p.frozen) { const t = p.body.translation(), q = b.toWorld(rest); if (Math.hypot(t.x - q[0], t.z - q[2]) < r && Math.abs(t.y - q[1]) < 3.3) this.freeProp(p); }
    for (const p of b.dorm) {
      if (p.door || p.doomed || this.stats.props > LIMITS.props) continue; const dx = p.pos[0] - rest[0], dy = p.pos[1] - rest[1], dz = p.pos[2] - rest[2];
      if (dx * dx + dz * dz < r * r && dy > -3.2 && dy < 3.5) {
        this.rouse(p);
      }
    }
  }
  /** Вещь больше не стоит на месте. */
  rouse(p) {
    if (this.stats.props > LIMITS.props && !p.door) { if (!p.doomed) { p.doomed = true; this.queue.push({ dist: 0, run: () => this.removeProp(p, this.rng() < 0.6, { power: 0.5, vel: [0, -2.5, 0] }) }); } return; } // тесно: катать сотни табуреток некому, вещь разбивается сразу
    p.dormant = false; p.building.scarred = true; p.building.dorm.delete(p); this.props.add(p); this.hooks.propRoused(p); p.body.setBodyType(this.R.RigidBodyType.Dynamic, true);
  }
  /** Упавшая мебель, как и обломки, укладывается насовсем: дальше физика её не считает. */
  restProp(p) { p.frozen = p.resting = true; p.slow = 0; p.body.setBodyType(this.R.RigidBodyType.Fixed, false); this.parked.add(p); }
  freeProp(p) { if (!p.frozen || !p.alive) return; p.frozen = p.resting = false; p.busy = p.slow = 0; this.parked.delete(p); this.hooks.propRoused(p); p.body.setBodyType(this.R.RigidBodyType.Dynamic, true); }

  /** Разморозить осевшие куски рядом с точкой мира. soft — только те, что остались без опоры: иначе каждый упавший кусок будит всю кучу. */
  thaw(w, r, soft) {
    this.stir(w, r + 1);
    for (const k of this.clusters) {
      if (!k.frozen) continue;
      const t = k.body.translation(), dx = t.x - w[0], dz = t.z - w[2];
      if (dx * dx + dz * dz > r * r || t.y < w[1] - r || t.y > w[1] + 9) continue;
      if (soft && k.sup?.length && k.sup.every((q) => this.holds(q))) continue;
      this.wake(k);
    }
  }

  /** Место освободилось: что лежало вплотную, может поехать. */
  vacate(w, r) { if (this.rest.size) this.stir(w, r + 0.7); this.hooks.vacated(w, r); }

  /**
   * Запечённые обломки. Кусок, который лежит без дела десять секунд, выпадает из всех покадровых списков: он остаётся на месте,
   * его видно и об него можно споткнуться, но счёта он не требует и в лимит тел не идёт — следующий дом рушится так, будто ничего не было.
   * Взрыв, обвал или воронка рядом возвращают его к жизни.
   */
  /** Есть ли под замершим куском хоть что-то. */
  firm(k) { return k.sup?.length ? k.sup.some((q) => this.holds(q, 0.2)) : this.ground(k.body.translation(), Math.cbrt(k.vol) + 0.6, k.body); }
  /** Опоры нет: пусть падает, сколько бы раз он раньше ни ложился на то же место. */
  /** Что под телом не дальше max метров вниз: ведём вниз саму форму, поэтому касание боком не считается. */
  below(cols, body, max) {
    let best = null; const down = { x: 0, y: -1, z: 0 }; for (const c of cols) { const h = this.world.castShape(c.translation(), c.rotation(), down, c.shape, 0, best ? best.time_of_impact ?? best.timeOfImpact : max, false, undefined, undefined, undefined, body); if (h && (!best || h.time_of_impact < best.time_of_impact)) best = h; if (best && best.time_of_impact < 0.005) break; }
    return best && { d: best.time_of_impact, c: best.collider };
  }
  cols(k) { const S = new Set(); for (const c of k.cells) if (c.collider) S.add(c.collider); return S; }
  /** Уложить на то, что под ним, и больше не трогать. */
  lay(k, max) {
    const h = this.below(this.cols(k), k.body, max); if (!h) return false; const o = this.byCollider.get(h.c.handle) || null; if (o?.cluster && !o.cluster.frozen && !o.cluster.ghost && o.cluster.prev && Math.abs(o.cluster.prev.y) > 1) return false;
    const t = k.body.translation(), a = h.c.translation(); if (h.d > 0.004) k.body.setTranslation({ x: t.x, y: t.y - h.d + 0.003, z: t.z }, false); this.ice(k, [{ h: h.c.handle, o, x: a.x, y: a.y, z: a.z }]); return true;
  }
  /** Застрял и лечь не может: рассыпается в бой. */
  grind(k) { if (!this.clusters.has(k)) return; this.pulverize(k.building, [...k.cells], k, [0, -1.5, 0]); this.removeCluster(k); }
  drop(k) { if (k.resting) this.rise(k); k.look = k.still = 0; k.laid = null; this.wake(k); }
  bake() {
    const wait = this.still ? 0 : this.time - (this.lastBlast?.t ?? -99) > 16 ? 2.5 : 9; // обвал кончился — ждать больше нечего
    for (const k of this.clusters) if (k.frozen && !k.hung && !k.dirtyMesh && this.time - k.iced > wait) { if (!this.firm(k) && !this.lay(k, 0.06)) { this.drop(k); continue; } const t = k.body.translation(); k.spot = (Math.floor(t.x / 6) + 2048) * 4096 + Math.floor(t.z / 6) + 2048; this.clusters.delete(k); this.rest.add(k); let a = this.beds.get(k.spot); if (!a) this.beds.set(k.spot, a = new Set()); a.add(k); k.resting = true; }
    const room = Math.max(700, LIMITS.ghosts * 0.6); if (this.rest.size > room) for (const k of [...this.rest].sort((a, b) => a.vol - b.vol).slice(0, this.rest.size - room)) { this.rise(k); k.building.destroy([...k.cells]); this.removeCluster(k); } // места совсем нет — уходит самая мелочь
  }
  rise(k) { if (!this.rest.delete(k)) return; k.look = k.still = 0; const a = this.beds.get(k.spot); a.delete(k); if (!a.size) this.beds.delete(k.spot); k.resting = false; k.iced = this.time; this.clusters.add(k); this.hooks.stirred?.(k); }
  /** Вернуть к жизни запечённое не дальше r от точки мира. */
  stir(w, r) {
    if (!this.rest.size) return; const i1 = Math.floor((w[0] + r) / 6), j1 = Math.floor((w[2] + r) / 6);
    for (let i = Math.floor((w[0] - r) / 6); i <= i1; i++) for (let j = Math.floor((w[2] - r) / 6); j <= j1; j++) { const a = this.beds.get((i + 2048) * 4096 + j + 2048); if (a) for (const k of [...a]) { const t = k.body.translation(), q = Math.cbrt(k.vol) * 0.8; if (Math.hypot(t.x - w[0], t.y - w[1], t.z - w[2]) < r + q) this.rise(k); } }
  }

  /** Что-то случилось: следующие sec секунд всё живое. Потом завал замирает, и физика его не считает до нового удара. */
  poke(sec) { this.touched = this.time; this.until = Math.max(this.until ?? 0, this.time + sec); }
  get still() { return this.time > (this.until ?? 0) && !this.queue.length && !this.surf.length && (this.time > (this.touched ?? 1e9) + 25 || !this.buildings.some((b) => b.dirty || b.needSolve || b.solving)); }
  /** Время вышло: кто ещё шевелится, ложится на то, что под ним; кто застрял в воздухе, рассыпается. Снизу вверх, понемногу за шаг. */
  hush() {
    const late = this.time - this.until, L = []; for (const k of this.clusters) { if (k.frozen) continue; if (k.hung) { if (!k.body.isSleeping()) k.body.sleep(); } else L.push([k.body.translation().y, k]); }
    L.sort((a, b) => a[0] - b[0]); let n = 10; for (const [, k] of L) { if (n-- <= 0) break; const v = k.body.linvel().y; if (k.busy < 3 || (v < -2.5 && (late < 5 || k.busy < 8))) continue; if (!this.lay(k, late < 5 ? 0.25 + late * 0.2 : 1.5) && late > 2) { this.grind(k); n -= 4; } }
    n = 24; for (const p of this.props) if (!p.frozen && !p.door && n-- > 0) { if (p.body.isSleeping() || this.below([p.collider], p.body, 0.4)) this.restProp(p); else if (late > 3) this.removeProp(p, true, { power: 0.4 }); }
  }

  wake(k) { k.frozen = false; k.up = this.time; k.busy = Math.min(k.busy || 0, 9); k.tries = (k.tries || 0) + 1; this.parked.delete(k); k.slow = 0; k.prev = { x: 0, y: 0, z: 0 }; k.body.setBodyType(this.R.RigidBodyType.Dynamic, true); }

  /** Кускам распавшейся плиты — собственные коллайдеры. Кто успел улететь, раскрошиться или уже одет, тому не надо. */
  dress() { if (!this.bare.size) return; const by = new Map(); for (const c of this.bare) if (!c.dead && !c.collider && !c.skin && c.cluster && !c.cluster.chip && c.cluster.cells.has(c) && this.clusters.has(c.cluster)) { let a = by.get(c.cluster); if (!a) by.set(c.cluster, a = []); a.push(c); } this.bare.clear(); for (const [k, L] of by) this.skin(k, L, 0.008); }

  /** Одеть куски тела k в коллайдеры: соседние куски одной панели вместе, если их общий контур почти выпуклый. Физике вместо двадцати черепков — одна плита. */
  skin(k, cells, shrink, small = false) {
    const by = new Map(), q = []; for (const c of cells) { const id = `${c.el.id} ${c.z0.toFixed(3)} ${c.z1.toFixed(3)}`; let a = by.get(id); if (!a) by.set(id, a = []); a.push(c); }
    for (const a of by.values()) q.push(a); const loose = 1.16 + 0.2 * clamp(this.stats.awake / LIMITS.awake - 0.6, 0, 1); // в тесноте контур можно грубее
    while (q.length) {
      const a = q.pop(), c0 = a[0]; if (a.length === 1) { this.addCollider(c0, k.body, k.origin, shrink, small); continue; }
      const H = hull2(a); let S = 0, x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const c of a) { S += c.area; x0 = Math.min(x0, c.cx); x1 = Math.max(x1, c.cx); y0 = Math.min(y0, c.cy); y1 = Math.max(y1, c.cy); }
      if (Math.abs(polyArea(H)) < S * loose + 0.02) {
        const el = c0.el, hz = (c0.z1 - c0.z0) / 2 - Math.min(shrink, (c0.z1 - c0.z0) * 0.1), n = H.length / 2, mx = (x0 + x1) / 2, my = (y0 + y1) / 2, f = 1 - shrink / Math.max(0.1, Math.hypot(x1 - x0, y1 - y0) / 2), pts = new Float32Array(n * 6);
        for (let i = 0; i < n; i++) for (let j = 0; j < 2; j++) { const o = (i * 2 + j) * 3; pts[o] = (H[i * 2] - mx) * f; pts[o + 1] = (H[i * 2 + 1] - my) * f; pts[o + 2] = j ? hz : -hz; }
        const d = this.R.ColliderDesc.convexHull(pts);
        if (d) { const w = el.toRest(mx, my, c0.z1 - c0.z0 < el.t - 1e-3 ? (c0.z0 + c0.z1) / 2 : 0); d.setTranslation(w[0] - k.origin[0], w[1] - k.origin[1], w[2] - k.origin[2]).setRotation(el.q).setFriction(0.85).setRestitution(0.02).setMass(a.reduce((m, c) => m + c.mass, 0)); c0.collider = this.world.createCollider(d.setCollisionGroups(small ? SMALL : BIG), k.body); this.byCollider.set(c0.collider.handle, c0); for (const c of a) c.skin = a; continue; }
      }
      const X = x1 - x0 > y1 - y0; a.sort((u, v) => (X ? u.cx - v.cx : u.cy - v.cy)); const m = a.length >> 1; q.push(a.slice(0, m), a.slice(m));
    }
  }

  /** Зажатому с боков куску на время убавить трение, чтобы соскользнул вниз. */
  slip(k, f) { if (k.slick === !!f) return; k.slick = !!f; for (const c of k.cells) c.collider?.setFriction(f || 0.85); }

  /** Остановить улёгшийся кусок и запомнить, на чём он лежит: пропадёт опора — упадёт. */
  freeze(k) {
    const sup = this.supports(k); if (!sup.length) { // держаться не на чем: застрял между стенами или ещё падает
      k.slow = 0; if (k.busy > 6 && this.lay(k, k.busy > 12 ? 0.5 : 0.1)) return; if (k.busy > 15) { this.stuck.push(k); return; } if (!sup.any) { k.vain = (k.vain || 0) + 1; if (k.vain > 2) { this.slip(k, 0.04); k.body.applyImpulse({ x: (this.rng() - 0.5) * k.mass, y: -0.4 * k.mass, z: (this.rng() - 0.5) * k.mass }, true); } } return;
    }
    this.ice(k, sup);
  }
  ice(k, sup) {
    k.sup = sup; k.vain = 0; if (k.slick) this.slip(k, 0);
    const t = k.body.translation(), a = k.laid; k.still = a && Math.hypot(t.x - a.x, t.y - a.y, t.z - a.z) < 0.06 ? (k.still || 0) + 1 : 0; k.laid = t; if (k.still) k.look = this.time + 0.4 * 2 ** Math.min(5, k.still); // разбудили, а он лёг туда же: проверяем всё реже
    k.frozen = true; k.iced = this.time; k.slow = 0; k.body.setBodyType(this.R.RigidBodyType.Fixed, false); this.parked.add(k); this.settled(k);
  }

  /** Кусок лёг. Вместе с ним упало то, что раскрошилось по дороге: оно забивает пустоты вокруг. */
  settled(k) { if (k.poured) return; k.poured = true; const t = k.body.translation(); this.hooks.spill({ pos: [t.x, t.y + 0.1, t.z], vel: [0, 0, 0], vol: k.vol * 0.75, brick: k.reinf === false || k.cells.values().next().value?.el.reinf === false ? 1 : 0, r: 0.5 + Math.cbrt(k.vol) * 0.7 }); }

  /** Шаг физики. Rapier держит тело, ставшее неподвижным, в списке активных и перебирает его на каждом шаге.
   *  Забывает он только выключенные, поэтому улёгшиеся куски один шаг пропускают. */
  step() {
    this.dress();
    const off = []; for (const k of this.parked) { this.parked.delete(k); if (k.frozen && (k.isProp ? k.alive : this.clusters.has(k))) { k.body.setEnabled(false); off.push(k.body); if (off.length > 47) break; } }
    this.world.step(); for (const b of off) b.setEnabled(true);
  }

  /** На чём лежит кусок: [{ h, o, x, y, z }] — то, что давит снизу и само стоит на месте. Пусто — держаться ему не на чем. */
  supports(k) {
    const out = [], seen = new Set(), done = new Set(), m = k.body.worldCom(), old = k.busy > 6, v = k.prev, w = k.body.angvel(), calm = Math.hypot(v.x, v.y, v.z) < 0.3 && Math.hypot(w.x, w.y, w.z) < 0.6; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const cell of k.cells) {
      const c = cell.collider; if (!c || done.has(c.handle)) continue; done.add(c.handle);
      this.world.contactPairsWith(c, (o) => {
        const obj = this.byCollider.get(o.handle) || null, on = obj?.cluster; if (on === k) return;
        let low = false;
        this.world.contactPair(c, o, (M, turned) => {
          if ((turned ? 1 : -1) * M.normal().y < 0.35) return; // касание боком не держит
          for (let i = M.numSolverContacts() - 1; i >= 0; i--) { const q = M.solverContactPoint(i); if (!q || q.y > m.y + 0.05) continue; low = true; if (q.x < x0) x0 = q.x; if (q.x > x1) x1 = q.x; if (q.z < z0) z0 = q.z; if (q.z > z1) z1 = q.z; }
        });
        if (!low) return; out.any = true; if (seen.has(o.handle) || (on && !on.ghost && !on.frozen && !(old && on.busy > 6)) || (!on && o.parent()?.isDynamic() && !o.parent().isSleeping())) return; seen.add(o.handle); // держит только то, что само уже лежит
        if (out.length < 8) { const t = o.translation(); out.push({ h: o.handle, o: obj, x: t.x, y: t.y, z: t.z }); }
      });
    }
    const g = 0.12 + Math.cbrt(k.vol) * 0.25; if (!calm && out.length && (m.x < x0 - g || m.x > x1 + g || m.z < z0 - g || m.z > z1 + g)) out.length = 0; // центр тяжести мимо опоры: сейчас опрокинется
    return out;
  }

  /** Держит ли ещё запомненная опора: на месте ли она и не уехала ли. */
  holds({ h, o, x, y, z }, tol = 0.09) { // tol — насколько опора могла осесть
   
    if (o?.cluster?.ghost) return !o.cluster.gone;
    if (!o && y === -20) return true; // земля: она никуда не денется, а если под куском вырыли яму, его поднимет unseat()
    const c = this.world.getCollider(h); if (!c || !c.isEnabled() || (o && this.byCollider.get(h) !== o)) return false;
    const t = c.translation(); return Math.abs(t.x - x) + Math.abs(t.y - y) + Math.abs(t.z - z) < tol;
  }

  /** Четыре раза в секунду: у всего, что замерло, должна быть опора — иначе пусть падает. */
  checkSupport() {
    if (this.time < (this.nextCheck || 0)) return;
    this.nextCheck = this.time + 0.25;
    let n = 0;
    for (const k of this.clusters) {
      if (!k.frozen || !k.sup || n > 80 || this.time < (k.look || 0)) continue;
      if (k.sup.length ? k.sup.some((q) => !this.holds(q)) && !this.leans(k) : !this.ground(k.body.translation(), Math.cbrt(k.vol) + 0.6, k.body)) { n++; if (!this.lay(k, 0.05)) this.wake(k); }
    }
    // запечённое проверяем тоже, по полсотни за раз: стену, на которой кусок лежал, могли снести позже
    if (this.rest.size) { const T = this.tour ??= []; if (!T.length) T.push(...this.rest); for (let m = 50; m > 0 && T.length; m--) { const k = T.pop(); if (this.rest.has(k) && !this.firm(k) && !this.below(this.cols(k), k.body, 0.06)) this.drop(k); } }
    if (this.props.size) { const T = this.round ??= []; if (!T.length) for (const p of this.props) if (p.frozen) T.push(p); for (let m = 30; m > 0 && T.length; m--) { const p = T.pop(); if (p.alive && p.frozen && !this.below([p.collider], p.body, 0.08)) this.freeProp(p); } }
    // улёгшаяся мелочь: проверяем по кругу, чаще — пока вокруг что-то рушится
    const G = this.ghosts; for (let m = Math.min(G.length, this.stats.awake > 4 || this.chips.length ? 320 : 90); m > 0 && G.length; m--) { const i = this.ghostAt = ((this.ghostAt ?? 0) + 1) % G.length, k = G[i]; if (k.sup && !k.sup.every((q) => this.holds(q, 0.2)) && !this.reseat(k)) { G[i] = G[G.length - 1]; G.pop(); this.lift(k); } }
    if ((this.tide = (this.tide || 0) + 1) % 2 === 0) this.ashore(); this.bake();
    // мебель стоит, пока под ней есть пол
    const hurt = this.buildings.filter((b) => b.scarred && b.dorm.size); if (!hurt.length) return;
    const b = hurt[this.propB = ((this.propB ?? -1) + 1) % hurt.length]; if (!b.check?.length) b.check = [...b.dorm];
    for (let m = 110; m > 0 && b.check.length; m--) { const p = b.check.pop(); if (p.dormant && p.alive && !this.ground(p.at, 0.14, p.body, 0.08)) this.rouse(p); }
  }

  /** Часть опор чуть просела вместе с завалом, но хоть одна стоит как стояла: будить незачем, иначе куча перекладывает сама себя без конца. */
  leans(k) { let firm = false; for (const q of k.sup) { if (this.holds(q)) firm = true; else if (!this.holds(q, 0.2)) return false; } return firm; }
  /** Опора под осколком сменилась, но что-то под ним есть: остаётся лежать, иначе весь завал вечно перекладывается. */
  reseat(k) {
    const t = k.body.translation(), r = this.ray; r.origin.x = t.x; r.origin.y = t.y; r.origin.z = t.z; r.dir.x = r.dir.z = 0; r.dir.y = -1; const h = this.world.castRay(r, (k.half || 0.1) + 0.14, true, undefined, undefined, k.stub || undefined), c = h?.collider; if (!c) return false;
    const a = c.translation(); k.sup = [{ h: c.handle, o: this.byCollider.get(c.handle) || null, x: a.x, y: a.y, z: a.z }]; return true;
  }
  /**
   * Осевшие куски не могут держать друг друга по кругу: от каждого должна идти цепочка опор до земли или дома.
   * Без этой проверки плита оставалась висеть в небе, когда из-под кучи ушёл этаж.
   */
  ashore() {
    const up = new Map(), ok = new Set(), Q = [], all = []; let n = 0;
    for (const L of [this.clusters, this.ghosts, this.rest]) for (const k of L) { if (!k.sup || (!k.ghost && !k.frozen)) continue; all.push(k); let base = !k.sup.length; for (const q of k.sup) { const c = q.o?.cluster; if (!c || (!c.ghost && !c.frozen)) base = true; else { let a = up.get(c); if (!a) up.set(c, a = []); a.push(k); } } if (base) { ok.add(k); Q.push(k); } }
    while (Q.length) for (const k of up.get(Q.pop()) || []) if (!ok.has(k)) { ok.add(k); Q.push(k); }
    for (const k of all) { if (ok.has(k) || n > 60) continue; n++; if (k.ghost) { const i = this.ghosts.indexOf(k); if (i >= 0) { this.ghosts[i] = this.ghosts[this.ghosts.length - 1]; this.ghosts.pop(); this.lift(k); } } else if (k.resting) this.drop(k); else this.wake(k); }
  }

  /** Земля под точкой просела: лежавшее на ней падает следом. */
  unseat(x, z, r, y = 3) {
    this.stir([x, y / 2, z], r + y);
    const far = (t) => Math.hypot(t.x - x, t.z - z) > r || t.y > y; for (const k of this.clusters) if (k.frozen && !far(k.body.translation())) this.wake(k);
    const up = []; this.ghosts = this.ghosts.filter((k) => { if (up.length > 60 || far(k.body.translation())) return true; up.push(k); return false; }); for (const k of up) this.lift(k);
  }

  /** Завал растёт под живыми кусками: они едут вверх вместе с ним, иначе физика вытолкнет их рывком. */
  ride(x, z, r, up, top) {
    for (const k of this.clusters) { if (k.frozen || k.hung) continue; const t = k.body.translation(); if (Math.abs(t.x - x) > r || Math.abs(t.z - z) > r) continue; const d = up(t.x, t.z), y = top(t.x, t.z); if (d < 0.004 || t.y > y + 1.4 || t.y < y - 2) continue; k.body.setTranslation({ x: t.x, y: t.y + d + 0.004, z: t.z }, false); }
  }

  /** Завал вырос выше куска: тот остаётся внутри кучи, считать и рисовать его незачем. */
  swallow(x, z, r, top) {
    if (LIMITS.ghosts === Infinity) return; // без лимита не убираем даже засыпанное
    this.stir([x, 1.5, z], r * 1.5);
    const deep = (k, t, h) => Math.abs(t.x - x) <= r && Math.abs(t.z - z) <= r && t.y < 5 && t.y + h < top(t.x, t.z) - 0.04;
    this.ghosts = this.ghosts.filter((k) => { if (!deep(k, k.body.translation(), k.flat ? k.half + 0.05 : k.half ?? 0.15)) return true; k.gone = true; this.unpin(k); this.hooks.clusterRemoved(k); return false; });
    for (const k of this.clusters) if (k.frozen && k.vol < 0.6 && !k.decor.length && deep(k, k.body.translation(), Math.cbrt(k.vol) * 0.75)) { k.building.destroy([...k.cells]); this.removeCluster(k); }
  }

  /** Осевший кусок вне физики получает неподвижный коллайдер: сквозь него не пройти, а считать нечего. */
  pin(k) {
    if (!k.hull || k.vol < 0.004 || k.stub) return; const t = k.body.translation(), q = k.body.rotation(), d = this.R.ColliderDesc.convexHull(k.hull); if (!d) return;
    k.stub = this.world.createCollider(d.setTranslation(t.x, t.y, t.z).setRotation(q).setFriction(0.9).setCollisionGroups(BIG)); this.byCollider.set(k.stub.handle, { cluster: k, el: null, dead: false });
  }
  unpin(k) { if (!k.stub) return; this.byCollider.delete(k.stub.handle); this.world.removeCollider(k.stub, false); k.stub = null; this.vacate([k.body.translation().x, k.body.translation().y, k.body.translation().z], 0.4 + Math.cbrt(k.vol)); }

  ground(t, d, self, up = 0) {
    const r = this.ray; Object.assign(r.origin, { x: t.x, y: t.y + up, z: t.z }); Object.assign(r.dir, { x: 0, y: -1, z: 0 });
    return !!this.world.castRay(r, d + up, true, undefined, undefined, undefined, self);
  }

  /** Взрыв рядом: лежавшее вплотную — в щебень, что подальше — снова в воздух. */
  scatter(P, r0, r1, v0) {
    const up = []; this.ghosts = this.ghosts.filter((k) => {
      const d = Math.hypot(k.gp[0] - P[0], k.gp[1] - P[1], k.gp[2] - P[2]); if (d > r1) return true; if (d < r0 || this.chips.length + up.length > 220) return d > r0 ? true : this.crumble(k);
      up.push([k, d]); return false;
    });
    for (const [k, d] of up) { const s = v0 * (1 - d / (r1 + 0.5)) * (0.5 + this.rng()), l = Math.max(0.5, d); this.lift(k, [((k.gp[0] - P[0]) / l) * s, ((k.gp[1] - P[1]) / l) * s * 0.6 + s * 0.7, ((k.gp[2] - P[2]) / l) * s], 9); }
    for (const k of this.chips) { const { p, v } = k.body, x = p.x - P[0], y = p.y - P[1], z = p.z - P[2], d = Math.max(0.6, Math.hypot(x, y, z)); if (d > r1 || k.body.age < 0.05) continue; const s = v0 * (1 - d / r1); k.body.lay = null; k.body.setLinvel({ x: v.x + (x / d) * s, y: v.y + (y / d + 0.35) * s, z: v.z + (z / d) * s }); }
  }

  /** Лежавшая на виду мелочь осталась без опоры и осыпается. */
  crumble(k) {
    k.gone = true; this.unpin(k); this.hooks.spill({ pos: k.gp, vel: [0, 0, 0], vol: k.vol * (k.poured ? 0.6 : 1.3), brick: k.kit ? 1 : 0 }); if (k.kit) { this.hooks.bricks({ pos: k.gp, vel: [0, -0.4, 0], vol: k.vol, kit: k.kit, fan: 0.7 }); this.hooks.clusterRemoved(k); return false; }
    this.hooks.shards({ pos: k.gp, vel: [0, -0.5, 0], spread: 0.15, count: 7, kind: 'concrete', size: clamp(Math.cbrt(k.vol) * 0.5, 0.05, 0.13) }); this.hooks.clusterRemoved(k);
    return false;
  }

  // ---------------------------------------------------------------- обломки
  /** Оторвать набор ячеек в одно динамическое тело. from — тело-источник (или null, если от здания). */
  spawnCluster(b, cells, from, { dv = null, spin = 0, fly = false, keep = false, light = this.light } = {}) {
    const { R, world, rng } = this; if (!from) cells = stub(this, b, cells);
    const k = new Cluster(b);
    let m = 0, vol = 0;
    const o = [0, 0, 0];
    for (const c of cells) { m += c.mass; vol += c.vol; for (let i = 0; i < 3; i++) o[i] += c.pos[i] * c.mass; }
    o[0] /= m; o[1] /= m; o[2] /= m;
    k.origin = o; k.mass = m; k.vol = vol; k.born = this.time; if (from?.poured) k.poured = true;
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
    if (from && !fly) lv[1] = Math.min(lv[1], 1.5); // край крутящейся плиты не катапульта: вверх обломки не летят
    const s = spin;
    if (!keep && cells.length < (this.stats.awake > LIMITS.awake ? 10 : 4) && vol < light) return this.chip(k, b, cells, pos, rot, lv, { x: av.x + (rng() - 0.5) * s, y: av.y + (rng() - 0.5) * s, z: av.z + (rng() - 0.5) * s });
    k.body = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(...pos).setRotation(rot)
      .setLinvel(...lv).setAngvel({ x: av.x + (rng() - 0.5) * s, y: av.y + (rng() - 0.5) * s, z: av.z + (rng() - 0.5) * s })
      .setLinearDamping(0.02).setAngularDamping(vol < 0.05 ? 0.6 : 0.12).setSoftCcdPrediction(vol > 0.1 ? 0.4 : 0));
    k.prev = { x: lv[0], y: lv[1], z: lv[2] }; if (fly) k.hit = this.time;
    for (const c of cells) {
      this.dropCollider(c);
      if (c.cluster) c.cluster.cells.delete(c);
      else this.stain(c.el);
      c.cluster = k;
      k.cells.add(c);
    }
    this.skin(k, cells, vol > 0.3 ? 0.012 : 0.008, vol < (this.stats.awake > 110 ? 0.08 : this.stats.awake > 50 ? 0.03 : TINY)); // в тесноте мелочь толкается только с крупными кусками и домом
    this.clusters.add(k);
    k.dirtyMesh = true;
    this.vacate(pos, 0.5 + Math.cbrt(vol) * 1.2);
    return k;
  }

  // ---------------------------------------------------------------- осколки без тел
  /** Куски легче этого объёма летят без физического тела. Чем теснее в завале, тем порог выше. */
  /** Летит и катится столько, что новое лучше придержать. */
  get crowded() { return this.stats.awake > LIMITS.awake * 0.7; }
  get light() { const q = this.stats.awake / LIMITS.awake; return q > 2.2 ? 0.7 : q > 1.4 ? 0.52 : q > 1 ? 0.4 : q > 0.8 ? 0.2 : q > 0.4 ? 0.09 : 0.035; }

  chip(k, b, cells, pos, rot, lv, av) {
    for (const c of cells) { this.dropCollider(c); if (c.cluster) c.cluster.cells.delete(c); else this.stain(c.el); c.cluster = k; k.cells.add(c); }
    k.hull = hullOf(cells, k.origin); const c = cells.reduce((a, q) => (q.vol > a.vol ? q : a)); const th = c.z1 - c.z0; k.flat = c.rad * 1.3 > th ? [...c.el.n] : null; k.half = k.flat ? th / 2 : Math.cbrt(k.vol) * 0.5; k.reinf = c.el.reinf; if (c.el.bond) k.kit = kitOf(c);
    k.body = new Flyer(pos, rot, lv, av); k.chip = true; this.hooks.clusterMesh(k); b.destroy(cells); k.cells.clear();
    if (this.chips.length >= 520) this.land(this.chips.shift(), null);
    this.chips.push(k); this.vacate(pos, 0.5 + Math.cbrt(k.vol) * 1.2); return k;
  }

  /** Осевший осколок: остаётся на виду, помнит опору. Без опоры — сыплется дальше. */
  land(k, sup) {
    const { p } = k.body; if (!sup) { k.gp = [p.x, p.y, p.z]; this.crumble(k); return; }
    k.gp = [p.x, p.y, p.z]; k.sup = [sup]; k.ghost = true; k.body = new Still({ ...p }, { ...k.body.q }); this.ghosts.push(k); this.pin(k); this.settled(k);
  }
  /** Снова в полёт: пропала опора или рядом рвануло. */
  lift(k, v = [0, -0.2, 0], w = 3) {
    this.hooks.stirred?.(k); this.unpin(k); const t = k.body.translation(), q = k.body.rotation(), r = () => (this.rng() - 0.5) * w; k.ghost = false; k.sup = null; k.half ??= Math.cbrt(k.vol) * 0.5; k.reinf ??= true;
    k.body = new Flyer([t.x, t.y + 0.02, t.z], q, v, { x: r(), y: r(), z: r() }); k.chip = true; this.chips.push(k);
  }

  /** Блок кладки ударился: раствор не держит, дальше летят отдельные кирпичи и половинки. */
  smash(k, n, d) {
    const { p, v, q } = k.body, hitV = Math.abs(d), pos = [p.x, p.y, p.z]; k.gone = true; this.hooks.spill({ pos, vel: [v.x * 0.3, 0, v.z * 0.3], vol: k.vol * 1.3, brick: 1 }); this.hooks.impact({ pos, J: k.mass * hitV, dv: hitV, mass: k.mass, vol: k.vol, kind: 'brick' });
    this.hooks.bricks({ pos, vel: [(v.x - d * n.x * 1.25) * 0.5, (v.y - d * n.y * 1.25) * 0.5, (v.z - d * n.z * 1.25) * 0.5], vol: k.vol, kit: k.kit, fan: 0.6 + hitV * 0.22, q }); this.hooks.clusterRemoved(k);
  }

  flight(dt) {
    const S = this.chips, ray = this.ray, T = 0.12; let rays = 150;
    for (let i = S.length - 1; i >= 0; i--) {
      const k = S[i], f = k.body, { p, v, w, q } = f, out = () => { S[i] = S[S.length - 1]; S.pop(); };
      if (f.lay) { // последние миллисекунды ложится плашмя
        const L = f.lay, a = Math.min(1, (L.t += dt / 0.13)); p.x += (L.p[0] - p.x) * a; p.y += (L.p[1] - p.y) * a; p.z += (L.p[2] - p.z) * a; slerpTo(q, L.q, a);
        if (a >= 1) { out(); this.land(k, L.sup); } continue;
      }
      f.age += dt;
      if (f.next <= 0) {
        if (rays <= 0) continue; rays--; f.next = T; f.hit = null;
        const x = v.x * T, y = v.y * T - 4.9 * T * T, z = v.z * T, l = Math.hypot(x, y, z) || 1e-6;
        ray.origin.x = p.x; ray.origin.y = p.y; ray.origin.z = p.z; ray.dir.x = x / l; ray.dir.y = y / l; ray.dir.z = z / l;
        const h = this.world.castRayAndGetNormal(ray, l + k.half, true, undefined, undefined, undefined, this.skip);
        if (h && h.timeOfImpact > 1e-4) { const go = Math.max(0, h.timeOfImpact - k.half * 0.8); f.hit = { n: h.normal, c: h.collider.handle, t: (go / l) * T, d: go, x: p.x + ray.dir.x * go, y: p.y + ray.dir.y * go, z: p.z + ray.dir.z * go }; f.next = f.hit.t; }
        else if (h) f.next = 0.05; // родился внутри стены — просто вылетает
      }
      v.y -= 9.81 * dt; f.next -= dt;
      const wl = Math.hypot(w.x, w.y, w.z); if (wl > 0.01) spinBy(q, w, wl, dt);
      if (f.hit && f.next <= 0) {
        const H = f.hit, n = H.n, d = v.x * n.x + v.y * n.y + v.z * n.z, hitV = Math.abs(d); if (k.kit && hitV > 3.8 + this.rng() * 4.5) { p.x = H.x; p.y = H.y; p.z = H.z; out(); this.smash(k, n, d); continue; } f.hit = null; f.next = 0; p.x = H.x; p.y = H.y; p.z = H.z;
        if (hitV > 2.5 && this.time > k.cool) { k.cool = this.time + 0.3; this.hooks.impact({ pos: [p.x, p.y, p.z], J: k.mass * hitV, dv: hitV, mass: k.mass, vol: k.vol, kind: k.reinf ? 'concrete' : 'brick' }); }
        const e = 1.2, g = 0.62; v.x = (v.x - d * n.x * e) * g; v.y = (v.y - d * n.y * e) * (Math.abs(n.y) > 0.5 ? 1 : g); v.z = (v.z - d * n.z * e) * g; w.x *= 0.55; w.y *= 0.55; w.z *= 0.55;
        if (n.y > 0.5 && Math.hypot(v.x, v.y, v.z) < 1.5 + f.age * 0.1) {
          const at = this.world.getCollider(H.c)?.translation(), sup = at && { h: H.c, o: this.byCollider.get(H.c) || null, x: at.x, y: at.y, z: at.z };
          let to = { ...q }; if (k.flat) { const a = quatRotate(q, k.flat[0], k.flat[1], k.flat[2], [0, 0, 0]), s = a[0] * n.x + a[1] * n.y + a[2] * n.z < 0 ? -1 : 1; to = mulQuat(between(a[0] * s, a[1] * s, a[2] * s, n), q); }
          f.lay = { t: 0, q: to, p: [p.x, p.y + k.half * 0.15, p.z], sup };
        }
        continue;
      }
      p.x += v.x * dt; p.y += v.y * dt; p.z += v.z * dt;
      if (p.y < -12 || f.age > 14) { out(); this.land(k, null); }
    }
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
      this.hangs.splice(i, 1); h.k.hung = null; if (!here) continue; h.k.up = this.time; h.k.slow = h.k.tries = 0;
      this.world.removeImpulseJoint(h.J, true); h.k.body.setLinearDamping(0.02); h.k.body.setAngularDamping(0.12); h.k.body.wakeUp(); const w = h.b.toWorld(h.p); this.hooks.crack({ pos: w, area: 0.5 }); this.hooks.shards({ pos: w, vel: [0, -0.5, 0], spread: 0.15, count: 8, kind: 'concrete', size: 0.05, fan: 0.8 });
    }
  }

  /** Усталость: у повреждённого места сдаёт ещё один шов. Дальше считает обычная прочность. */
  weaken(P, r) { if (this.still) return null;
    const near = this.buildings.filter((b) => b.gap(P) < r); if (!near.length) return null;
    for (let n = 0; n < 40; n++) {
      const b = this.rng.pick(near), el = this.rng.pick(b.elements), p = b.toRest(P); if (!el || Math.hypot(el.pos[0] - p[0], el.pos[1] - p[1], el.pos[2] - p[2]) > r) continue;
      const J = el.joints.filter((j) => j.pts.some((w) => w.ok && !w.ca.cluster)); if (!J.length || (el.pristine && n < 25 && el.joints.every((j) => j.pts.every((w) => w.ok)))) continue;
      const j = this.rng.pick(J), pos = b.toWorld(j.pts[0].p); for (const w of j.pts) if (this.rng() < 0.75) w.ok = false; b.dirty = true; this.due(b, 0.1); this.hooks.crack({ pos, area: 1.2 }); this.hooks.seam(pos, el); return pos;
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
    if (!from) cells = stub(this, b, cells);
    for (const c of cells) {
      const w = (from || b).toWorld(c.pos);
      if (c.el.bond) this.hooks.bricks({ pos: w, vel, vol: c.vol, kit: kitOf(c), spread: c.rad * 0.6, fan: 2 }); else this.hooks.shards({ pos: w, vel, spread: c.rad * 0.7, count: clamp(Math.round(c.vol * 620), 5, 28), kind: c.el.reinf ? 'concrete' : 'brick', size: clamp(Math.cbrt(c.vol) * 0.42, 0.03, 0.24) });
      this.vacate(w, c.rad + 0.35); this.hooks.spill({ pos: w, vel, vol: c.vol * 1.45, brick: c.el.reinf ? 0 : 1 });
      this.dropCollider(c);
      if (c.cluster) { c.cluster.cells.delete(c); c.cluster.dirtyMesh = true; } else { this.stain(c.el); if (c.el.decor.length) this.orphans.add(c.el); }
    }
    b.destroy(cells);
  }

  /** После дробления: поставить коллайдеры новым ячейкам на место старых. */
  swapColliders(b, hit, fresh, cluster, hole = null) { // hole — куски, которые сейчас же улетят: коллайдер им не нужен
    for (const c of hit) { this.dropCollider(c); if (cluster) cluster.cells.delete(c); }
    for (const c of fresh) {
      if (hole?.has(c)) { if (cluster) cluster.cells.add(c); continue; }
      if (cluster) cluster.cells.add(c);
      else this.addCollider(c, b.bodyOf(c.el), [0, 0, 0], 0);
    }
    if (cluster) { this.skin(cluster, fresh.filter((c) => !hole?.has(c)), 0.008); cluster.dirtyMesh = true; }
  }

  /** Пересчитать прочность через dt: подряд идущие удары ждём, но не дольше трети секунды, иначе обвал зависает и тянется. */
  due(b, dt) { b.since ??= this.time; b.nextSolve = Math.min(Math.max(b.nextSolve, this.time + dt), b.since + 0.33); }
  /** Дом тряхнуло. force 0..1 — насколько он после этого готов складываться: граната только дырявит, бомба роняет этажи. */
  jolt(b, force) { if (b.small) force = Math.min(force, 0.45); /* низкие дома волна валит сама, см. topple: огрызки стен потом стоят */ b.frail = clamp(Math.max(force, b.frail * 0.75 + force * 0.3), 0, 1); b.round = 0; b.shook = this.time; }
  /** Во сколько раз шов должен быть перегружен, чтобы порваться. Каменный дом держится сводом над дырой: он либо рушится сразу, либо стоит. */
  grit(b) { const late = Math.max(0, this.time - (b.shook ?? this.time) - 11); return (1 + 0.7 * late) * Math.min(5, 3.3 - 1.9 * b.frail - 0.6 * Math.max(0, b.frail - 0.7) / 0.3 + 0.35 * Math.max(0, Math.max(b.round, (this.time - (b.shook ?? this.time)) * 2.2) - 3 - 5 * b.frail - 6 * Math.max(0, b.frail - 0.7) / 0.3)); } // после тяжёлой ракеты полуобваленные этажи на обломке стены не висят: вес тянет их вниз

  /** Разделить тело на связные части, если оно распалось. */
  resplit(k, { fresh = false, ...opt } = {}) { // fresh — куска стало меньше: у остатка другие масса и центр, заводим его заново
    if (!this.clusters.has(k)) return;
    if (!k.cells.size) { this.removeCluster(k); return; }
    const comps = k.building.components(k.cells, false);
    if (comps.length < 2 && !fresh) return;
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
            if (old) old.decor.delete(d); else this.stain(el);
            d.host = host; if (d.leaf) this.doors.unhinge(d.leaf);
            if (host) { host.decor.add(d); host.dirtyMesh = true; }
          }
        } else {
          if (old) { old.decor.delete(d); old.dirtyMesh = true; } else this.stain(el);
          d.gone = true; d.host = null; if (d.leaf) this.doors.unhinge(d.leaf);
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
    if (near < 2.4 || this.props.size > LIMITS.props || (d.kind === 'window' && this.rng() < 0.3) || (d.trim && this.rng() < 0.6)) {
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
    d.gone = true; if (d.leaf) this.doors.unhinge(d.leaf);
    if (d.host) { d.host.decor.delete(d); d.host.dirtyMesh = true; d.host = null; } else this.stain(el);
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
    if (d.host) d.host.dirtyMesh = true; else this.stain(el);
    this.hooks.shatter({ boxes: out, at: placeOf(src), q: d.host ? d.host.body.rotation() : b.quat, from: P, power: 0.7 });
  }

  /** Стоит ли между точками уцелевшая стена. */
  blocked(a, w, d) {
    const r = this.ray; if (d < 0.6) return false;
    Object.assign(r.origin, { x: a[0], y: a[1], z: a[2] }); Object.assign(r.dir, { x: (w[0] - a[0]) / d, y: (w[1] - a[1]) / d, z: (w[2] - a[2]) / d });
    const h = this.world.castRay(r, d - 0.45, false), o = h && this.byCollider.get(h.collider.handle);
    return !!(o && o.el && !o.cluster);
  }

  /** Поставить дела взрыва в расписание. Каждое ждёт, пока до него дойдёт волна: сперва середина, потом соседние стены и плиты, за ними дальние. */
  enqueue(ops) { if (ops.length) this.surf = this.surf.concat(ops).sort((a, b) => a.at - b.at); }
  /** Когда волна этого взрыва будет в d метрах. late — поправка, чтобы на одном месте стену ломало раньше, чем рамы и мебель. */
  arrive(d, late = 0) { return this.born + surge(d) + late; }
  /** Волна дошла: её дела идут в работу раньше ударов упавших глыб. */
  flood() {
    if (this.orphans.size) { let n = 0; for (const el of this.orphans) { this.orphans.delete(el); this.fixDecor([el]); if (++n > 14) break; } }
    const tide = this.surf; let n = 0; while (n < tide.length && tide[n].at <= this.time) n++; if (!n) return;
    const due = tide.splice(0, n), hits = this.queue.filter((q) => q.J); const now = due.filter((q) => q.now); if (now.length) { this.fast.push(...now); this.gale = 26; } const rest = now.length ? due.filter((q) => !q.now) : due;
    this.queue = hits.length ? [...this.queue.filter((q) => !q.J), ...rest, ...hits] : this.queue.concat(rest);
  }


  /** Ударная волна по рамам, дверям, перилам и занавескам. */
  /**
   * Волна тяжёлой бомбы вышибает окна вместе с рамами и двери вместе с коробками: вблизи проёмы остаются пустыми, дальше рамы обломаны, часть целиком лежит на полу.
   * r — докуда это достаёт; за стеной, которую волна не снесла, — вполовину.
   */
  strip(P, el, r) {
    const b = el.building, seen = new Map(); for (const d of [...el.decor]) {
      if (d.gone || d.kind === 'box' || (d.kind === 'rail' && this.rng() < 0.6)) continue; const w = (d.host || b).toWorld(bounds(d).c), full = Math.hypot(w[0] - P[0], w[1] - P[1], w[2] - P[2]); if (full > r) continue;
      const key = Math.round(w[0]) * 512 + Math.round(w[2]) * 8 + Math.round(w[1] / 3); let wall = seen.get(key); if (wall === undefined) seen.set(key, wall = this.blocked(P, w, full)); const q = (full / r) * (wall ? 1.9 : 1) * (d.kind === 'door' ? 1.15 : 1);
      if (q < 0.5 + 0.35 * this.rng()) { if (!d.host && d.kind !== 'cloth' && this.props.size < LIMITS.props * 0.6 && this.rng() < 0.16) { d.gone = true; if (d.leaf) this.doors.unhinge(d.leaf); this.stain(el); const a = bounds(d); this.addProp(b, { boxes: d.boxes.map((e) => [e[0] - a.c[0], e[1] - a.c[1], e[2] - a.c[2], ...e.slice(3)]), size: a.size, pos: w, m: 16, centered: true, name: d.kind, fuel: 14 }, { dynamic: true, world: true, rot: b.quat, vel: w.map((v, i) => ((v - P[i]) / Math.max(1, full)) * (7 - 4 * q) + (i === 1 ? 1 : 0)), ang: [this.rng() * 4 - 2, this.rng() * 2 - 1, this.rng() * 4 - 2] }); for (const g of el.glass) if (g.decor === d) { if (g.broken) this.hooks.glassGone(g, b); else this.breakGlass(b, g, null, P); } } else this.breakDecor(b, el, d, P, clamp(1.3 - q * 0.5, 0.5, 1.3)); }
      else if (q < 1 && this.rng() < 1.5 * (1 - q) + 0.15) this.tearDecor(b, el, d, P);
    }
  }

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
    g.broken = b.draughty = true; const w = (from && this.clusters.has(from) ? from : b).toWorld(g.c), d = g.decor; this.panes.push([g, b, w, !d.gone && !d.host && this.rng() < 0.85 ? 0.5 + 0.7 * this.rng() : 0, P]);
  }

  /** Волна дошла до окна: близкое вылетает, на излёте стекло только трескается. */
  hitGlass(b, g, r, glass, P, t) {
    if (r >= glass * 1.12) return; const k = r / glass, go = this.rng() > k ** 1.6, crack = !go || (k > 0.72 && this.rng() < 0.55); if (crack && (g.cracked || k < 0.45)) return;
    this.after(t, () => { if (g.broken) return; if (!crack || g.decor.host || g.decor.gone) { this.breakGlass(b, g, g.decor.host, P); return; } g.cracked = b.draughty = true; this.panes.push([g, b, b.toWorld(g.c), 0.04, null]); });
  }

  // ---------------------------------------------------------------- взрыв
  /**
   * P — точка в мире, dir — направление полёта. o: R — радиус пробоины в бетоне, jet — насколько эпицентр утоплен вперёд,
   * glass — радиус выбитых стёкол, decor — масштаб для рам и дверей, props — радиус, где мебель в щепки,
   * push — сила толчка, bias — сколько обломков летит по ходу гранаты, panels — радиус, где вышибает швы панелей.
   */
  explode(P, dir, o = {}, only = null) {
    this.born = o.born ?? this.time;
    const { R = 1.55, jet = 0.25, glass = 11, decor = 1, push = 1, bias = 1.3, props = 2.1, panels = 0, nip = 0 } = o;
    this.poke(20); this.lastBlast = { p: P, t: this.time, panels }; this.rush = Math.max(this.rush, 24);
    this.only = only; const all = only ? [only] : this.buildings; if (!only) this.thaw(P, 8);
    const ops = [];
    for (const b of all) if (b.gap(P) < R + 2) this.jolt(b, clamp((R * push ** 0.5 - 1.7) / 2.6, 0, 0.6));
    for (const b of all) {
      const p = b.toRest(P), d = quatRotate(conj(b.quat), ...dir, [0, 0, 0]);
      const q = [p[0] + d[0] * jet, p[1] + d[1] * jet, p[2] + d[2] * jet];
      if (p[0] < -glass - 3 || p[0] > b.size.len + glass + 3 || Math.abs(p[2]) > b.size.depth + glass + 3) continue;
      for (const el of b.elements) {
        const dd = boxDist(el.lo, el.hi, q);
        if (nip) { if (dd < 1.2) ops.push({ at: this.arrive(dd), run: () => this.nibble(b, el, p, P, nip) }); } else if (dd < R) ops.push({ at: this.arrive(dd), run: () => this.blastElement(b, el, null, q, P, dir, R, { bias, push }) });
        if (dd < panels && el.kind === 'wall' && !el.spine) ops.push({ at: this.arrive(dd, 0.03), run: () => this.popPanel(b, el, p, panels) });
        // ударная волна бьёт стёкла
        for (const g of el.glass) {
          if (g.broken) continue;
          const r = reachOf(g, p, b.size.depth);
          this.hitGlass(b, g, r, glass, P, ripple(r) + this.rng() * 0.03);
        }
      }
      this.wakeProps(b, p, 3.6 * Math.max(1, decor));
    }
    if (!only) for (const k of [...this.clusters]) {
      const t = k.body.translation(), far = Math.hypot(t.x - P[0], t.y - P[1], t.z - P[2]);
      if (far > 12) continue;
      const q = k.toRest(P), els = new Set([...k.cells].map((c) => c.el));
      for (const el of els) {
        let near = 1e9;
        for (const c of k.cells) if (c.el === el) near = Math.min(near, Math.hypot(c.pos[0] - q[0], c.pos[1] - q[1], c.pos[2] - q[2]) - c.rad);
        if (near < R && !nip) ops.push({ at: this.arrive(Math.max(0, near), 0.02), run: () => this.clusters.has(k) && this.blastElement(k.building, el, k, q, P, dir, R * 0.9, { bias, push }) });
      }
    }
    for (const b of all) { const p = b.toRest(P); if (b.gap(P) < 6.5 * decor) for (const el of b.elements) if (el.decor.length) { const dd = boxDist(el.lo, el.hi, p); if (dd < 6.5 * decor) ops.push({ at: this.arrive(dd, 0.045), run: () => this.smashDecor(P, dir, decor, el) }); } }
    // улёгшаяся мелочь рядом разлетается щебнем
    if (!only) this.scatter(P, R, R + 3.5, 7 * Math.max(0.6, push ** 0.5));
    // импульс по всему подвижному
    const reach = 8 * Math.max(1, push ** 0.5);
    const shove = (body, m, size) => {
      const t = body.translation(), dx = t.x - P[0], dy = t.y - P[1], dz = t.z - P[2], d = Math.max(0.6, Math.hypot(dx, dy, dz));
      if (d > reach) return;
      const j = 2600 * push * size * (1 - d / reach) ** 2, v = Math.min(j / m, 16);
      body.applyImpulse({ x: (dx / d) * v * m, y: (dy / d + 0.35) * v * m, z: (dz / d) * v * m }, true);
      body.applyTorqueImpulse({ x: (this.rng() - 0.5) * v * m * 0.15, y: (this.rng() - 0.5) * v * m * 0.15, z: (this.rng() - 0.5) * v * m * 0.15 }, true);
    };
    if (!only) for (const k of this.clusters) { const t = k.body.translation(), d = Math.hypot(t.x - P[0], t.y - P[1], t.z - P[2]); if (d < reach) ops.push({ at: this.arrive(d), run: () => { if (this.clusters.has(k)) { k.hit = this.time; shove(k.body, k.mass, Math.cbrt(k.vol) ** 2); } } }); }
    for (const p of this.around(P, Math.max(reach, props * 1.7))) {
      const t = p.body.translation(), d = Math.hypot(t.x - P[0], t.y - P[1], t.z - P[2]);
      if (p.door) { const k = d / Math.max(2.2, reach), E = push ** 0.7 * 1.5 * Math.max(0, 1 - k) ** 1.6 * (d > 1.2 && this.blocked(P, this.doors.mid(p), d) ? 0.3 : 1); if (E > 0.03) ops.push({ at: this.arrive(d, 0.02), run: () => this.doors.blast(p, P, E) }); continue; }
      if (d > reach) continue;
      if (d < props || (d < props * 1.7 && !this.blocked(P, [t.x, t.y + 0.4, t.z], d))) ops.push({ at: this.arrive(d, 0.03), run: () => this.removeProp(p, true, { from: P, power: clamp(1.5 - d * 0.2, 0.5, 1.4) }) });
      else if (!p.dormant) ops.push({ at: this.arrive(d), run: () => { if (this.props.has(p)) { this.freeProp(p); p.hit = this.time; shove(p.body, p.m, 0.25); } } });
    }
    this.enqueue(ops);
  }

  /**
   * Авиабомба. Внутри core перекрытия и стены уносит целиком, до R — рвёт дырами, до panels — давление вышибает швы панелей.
   * Работа большая, поэтому вся идёт по расписанию волны: от центра наружу, по нескольку миллисекунд за кадр.
   */
  bomb(P, dir, { core = 3.4, R = 5, panels = 9, glass = 60, decor = 3, props = 7, push = 5, flat = 1, lift = 0, raze = 0, frames = 0, born = this.time } = {}, only = null) { // flat — насколько достаётся перекрытиям
    this.born = born; this.poke(27); this.lastBlast = { p: P, t: this.time, panels, heavy: true }; this.rush = RUSH; this.only = only; if (!only) { this.thaw(P, panels); this.stir(P, panels + 4 * push ** 0.5); }
    const ops = [];
    for (const b of only ? [only] : this.buildings) {
      const p = b.toRest(P), touch = boxDist([0, 0, -b.size.depth], [b.size.len, b.size.height, b.size.depth], p); if (touch > glass) continue; if (touch < panels) this.jolt(b, clamp(0.15 + core / 5.2, 0.3, 1) * (1 - 0.6 * touch / panels));
      const H = b.size.height, open = lift && !b.small && touch < 1 ? lift : 0, sides = open ? this.flanks(b, p) : null; // рвануло внутри большого дома: крышу и верхний этаж подбрасывает, фасады выносит наружу
      for (const el of b.elements) {
        const dd = boxDist(el.lo, el.hi, p);
        if (open && !el.spine && !el.soft && (sides.has(el) || dd < panels * 1.1 && dd > core * 0.35)) {
          const flank = sides.get(el); if (flank) { ops.push({ now: true, at: this.born + 0.03 + dd * 0.012, run: () => (flank > 1 ? this.hurl(b, el, p, panels * 0.62, open, 'across') : this.maul(b, el, p, P, flank)) }); continue; }
          const top = el.hi[1] > H - 3.1 && el.pos[1] > p[1] + 0.6 && H - p[1] < 11, face = el.kind === 'wall' && el.outer === 'wall' && Math.abs(el.n[2]) > 0.7 && Math.abs(el.pos[1] - p[1]) < 6.5;
          if (top || face) { ops.push({ now: true, at: this.born + 0.02 + dd * 0.012, run: () => this.hurl(b, el, p, panels * (top ? 1 : 0.85), open, top ? 'top' : 'face') }); continue; }
        }
        const weak = (el.spine ? 0.5 : el.reinf ? 0.84 : 1.1) * (el.kind === 'slab' ? flat : 1); // лестничную клетку — вдвое ближе, кладку без арматуры бомба разносит дальше бетона
        if (dd < R * weak) ops.push({ at: this.arrive(dd), run: () => this.blowElement(b, el, p, P, dir, { core: core * weak, R: R * weak, push }) });
        if (dd < panels * (weak > 1 ? 1.15 : el.spine ? 0.4 : el.kind === 'slab' ? flat : 1) && el.kind !== 'flight') ops.push({ at: this.arrive(dd, 0.03), run: () => { if (!this.rip(b, el, p, panels * (0.66 + 0.2 * noise2(el.id, 3)) * (weak > 1 ? 1.25 : weak))) this.popPanel(b, el, p, panels * 0.72); } });
        if (el.decor.length && dd < 6.5 * decor) ops.push({ at: this.arrive(dd, 0.25), run: () => this.smashDecor(P, dir, decor, el) });
        if (frames && el.decor.length && dd < frames) ops.push({ at: this.arrive(dd, 0.28), run: () => this.strip(P, el, frames) });
        for (const g of el.glass) {
          if (g.broken) continue; const r = reachOf(g, p, b.size.depth);
          this.hitGlass(b, g, r, glass, P, ripple(r) + this.rng() * 0.08);
        }
      }
      if (touch < panels) this.wakeProps(b, p, panels); if (raze && touch < (raze < 11 ? 2.5 : Math.abs(p[2]) < b.size.depth + 3 ? raze * 0.95 : raze * 0.45)) this.raze(b, p, P, raze, ops, panels * 0.55); // длинный дом собран из секций: тяжёлая бомба валит и соседние
    }
    this.settle(P, panels * 1.35 + 1.5, clamp(0.35 + core / 5, 0.5, 1), only);
    const reach = 4 * push ** 0.5 + panels;
    if (!only) for (const k of [...this.clusters]) {
      const t = k.body.translation(), d = Math.hypot(t.x - P[0], t.y - P[1], t.z - P[2]);
      if (d < core) { ops.push({ at: this.arrive(d), run: () => { if (this.clusters.has(k)) { this.pulverize(k.building, [...k.cells], k, [0, 6, 0]); this.removeCluster(k); } } }); continue; }
      if (d < reach) ops.push({ at: this.arrive(d), run: () => { if (this.clusters.has(k)) { if (k.frozen) this.wake(k); k.busy = 0; k.hit = this.time; this.shove(k.body, k.mass, P, clamp(1400 * push * (1 - d / reach) ** 2 * Math.cbrt(k.vol) ** 2 / k.mass, 0, 20)); } } });
    }
    if (!only) this.scatter(P, core * 0.7, R + 7, 15);
    for (const p of this.around(P, Math.max(reach, props))) {
      const t = p.body.translation(), d = Math.hypot(t.x - P[0], t.y - P[1], t.z - P[2]); if (d > reach) continue;
      if (p.door && d > core) { const E = 2.4 * (1 - d / reach) ** 1.2 * (this.blocked(P, this.doors.mid(p), d) ? 0.45 : 1); ops.push({ at: this.arrive(d, 0.1), run: () => this.doors.blast(p, P, E) }); continue; }
      if (d < props) ops.push({ at: this.arrive(d, 0.12), run: () => this.removeProp(p, true, { from: P, power: clamp(2.2 - d * 0.15, 0.6, 2) }) });
      else if (!p.dormant) ops.push({ at: this.arrive(d), run: () => { if (this.props.has(p)) { this.freeProp(p); p.hit = this.time; this.shove(p.body, p.m, P, 10 * (1 - d / reach)); } } });
    }
    this.enqueue(ops); this.only = null;
  }

  /** Полторы тонны: волна проходит весь дом насквозь и выбивает низ, этажи один за другим складываются на него. По краям остаются руины. */
  raze(b, p, P, r, ops, from) {
    const off = Math.max(0, Math.abs(p[2]) - b.size.depth); r = Math.sqrt(Math.max(0, r * r - off * off)); if (r < 2) return; // рвануло сбоку от секции — ей достаётся меньше
    const s = this.rng() * 90, L = b.size.len, all = r > 40, y0 = all || r > 11 ? -9 : p[1] - r * 0.95 - 0.8, late = (d, y) => this.born + 0.1 + surge(d) * 1.8 + Math.max(0, y - Math.max(1, y0)) * 0.062;
    const wide = (x, y) => Math.abs(x - p[0]) < (all ? r : r * (0.62 + 0.3 * clamp((y - p[1]) / 9, 0, 1) + 0.55 * noise2(y * 0.55 + s, x > p[0] ? 3 : 8))); // край обвала на каждом этаже свой
    const stays = (x, y) => { if (y < y0 || !wide(x, y)) return true; const e = Math.min(x, L - x); return all && Math.abs(x - p[0]) > from && y < 9 * clamp(1 - e / 7, 0, 1) * (0.35 + 0.9 * noise2(x * 0.5 + s, y * 0.4)); }; // кусок торца, который устоял
    for (const el of b.elements) {
      const x = el.pos[0], y = el.pos[1], d = Math.abs(x - p[0]); if (d > r * 1.3 || stays(x, y) || (!all && el.spine && d > r * (r > 11 ? 0.6 : 0) && this.rng() < 0.5)) continue;
      ops.push({ at: late(d, y) + this.rng() * 0.05, run: () => {
        const cells = [...el.cells].filter((c) => !c.cluster && !c.dead); if (!cells.length) return; const out = Math.sign(el.pos[2] || this.rng() - 0.5), low = y < 4, v = [(this.rng() - 0.5) * 2 + Math.sign(x - p[0]) * (low ? 2.5 : 0.7), low ? 0.6 : -3.4 - this.rng() * 2, out * (el.outer ? 1.2 + 2.4 * this.rng() : 0.5 * this.rng())];
        if (this.clusters.size < LIMITS.bodies * 0.8 && this.stats.awake < LIMITS.awake * 1.15 && this.rng() < (el.outer ? 0.75 : 0.45)) { for (const part of this.carve(cells)) this.spawnCluster(b, part, null, { dv: v, spin: 1.1, fly: true }); } else this.pulverize(b, cells, null, v);
        if (el.decor.length || el.glass.length) this.fixDecor([el]);
      } });
    }
    for (const q of [...b.dorm, ...this.props]) if (q.building === b && !q.door && Math.abs(q.pos[0] - p[0]) < r * 1.3 && !stays(q.pos[0], q.pos[1])) ops.push({ at: late(Math.abs(q.pos[0] - p[0]), q.pos[1]) + 0.04, run: () => this.removeProp(q, this.rng() < 0.3, { power: 0.5 }) });
    this.hooks.slump?.(b.toWorld([p[0], 0, 0]), Math.min(r, L / 2), b.size.height);
    for (const t of [1.4, 2.4, 3.6]) this.after(t, () => { if (!b.gone) ruin(this, b, P, r, 1, t > 3); });
  }
  /** Разделить панель на пару крупных кусков рваной линией. */
  carve(cells) { if (cells.length < 4) return [cells]; const a = this.rng() * 6.28, c = Math.cos(a), s = Math.sin(a), k = (q) => q.cx * c + q.cy * s, L = [...cells].sort((p, q) => k(p) - k(q)), m = Math.round(L.length * (0.35 + 0.3 * this.rng())); return [L.slice(0, m), L.slice(m)]; }

  /** Поперечные стены вокруг разрыва. Ближайшую с одной стороны, слева или справа, выносит (2), дальше стоит еле живая: в дырах, трещинах и гари (0..1). */
  flanks(b, p) {
    const out = new Map(), rows = new Map(); for (const el of b.elements) if (el.kind === 'wall' && !el.soft && Math.abs(el.n[0]) > 0.7 && el.outer !== 'wall') { const k = Math.round(el.pos[0] * 2); if (!rows.has(k)) rows.set(k, []); rows.get(k).push(el); }
    const X = [...rows.keys()].sort((a, c) => a - c), hi = X.filter((x) => x / 2 > p[0] + 0.3), lo = X.filter((x) => x / 2 < p[0] - 0.3).reverse(), ways = [hi, lo].filter((w) => w.length && Math.abs(w[0] / 2 - p[0]) < 5 && !rows.get(w[0]).some((el) => el.spine && Math.abs(el.pos[1] - p[1]) < 4)), gone = ways.length ? ways[Math.floor(this.rng() * ways.length)] : null;
    const mark = (x, k) => { for (const el of rows.get(x) || []) { const dy = Math.abs(el.pos[1] - p[1]); if (k > 1 && dy < 4.4) out.set(el, 2); else if (dy < 7.5) out.set(el, Math.max(0.3, Math.min(1, k) * (1 - dy / 13))); } };
    for (const w of [hi, lo]) if (w.length) { if (w === gone) { mark(w[0], 2); if (w.length > 1) mark(w[1], 1); } else mark(w[0], 1); } return out;
  }

  /** Стена у края разрыва: устояла, но вся в дырах и трещинах, штукатурка сбита, сама чёрная от взрыва. */
  maul(b, el, p, P, k) {
    const q = el.toLocal(p), near = [clamp(q[0], 0.4, el.w - 0.4), clamp(q[1], 0.5, el.h - 0.4)], holes = [], thin = clamp(el.t / 0.2, 0.9, 1.4), free = el.toRest(0, 0)[2] * Math.sign(el.pos[2] || 1) > el.toRest(el.w, 0)[2] * Math.sign(el.pos[2] || 1) ? 0 : el.w; // край, который смотрит на выбитый фасад
    holes.push({ x: clamp(near[0] + (this.rng() - 0.5) * 1.6, 0.3, el.w - 0.3), y: clamp(near[1] + (this.rng() - 0.5) * 1.2, 0.4, el.h - 0.3), r: (0.3 + 0.55 * k * this.rng()) / thin }); if (this.rng() < 0.75 * k) holes.push({ x: free, y: el.h * (0.35 + 0.65 * this.rng()), r: 0.45 + 0.9 * k * this.rng() });
    for (let i = 0, n = Math.round(1 + 4 * k * this.rng()); i < n; i++) holes.push({ x: el.w * (0.08 + 0.84 * this.rng()), y: el.h * (0.1 + 0.8 * this.rng()), r: (0.13 + 0.34 * k * this.rng() ** 1.6) / thin });
    this.perforate(b, el, P, holes, { push: 0.3 + 0.5 * k, craze: 0.55 + 0.45 * k }); for (const c of el.cells) if (!c.cluster) c.crack = Math.max(c.crack, 0.55 + 0.45 * k * this.rng());
    for (let i = 0; i < 3; i++) this.hooks.soot?.(b, el.toRest(el.w * (i + 0.5) / 3, clamp(near[1] + 0.5, 0.5, el.h - 0.3)), 1.7 + 0.9 * k, 0.45 + 0.45 * k);
  }

  /** Сорвать кусок здания давлением изнутри: крышу и верхний этаж — вверх, фасад — наружу. Вбок, вдоль дома, ничего не летит: там такие же квартиры. */
  hurl(b, el, p, r, k, mode) {
    const top = mode === 'top', across = mode === 'across';
    const cells = [...el.cells].filter((c) => !c.cluster); if (!cells.length) return; const s = el.id * 2.7, line = (c) => Math.hypot(across ? 0 : c[0] - p[0], (c[1] - p[1]) * (top ? 0.45 : across ? 1.35 : 0.9), (c[2] - p[2]) * 0.8) - r * (0.9 + 0.22 * noise2(c[0] * 0.5 + s, c[1] * 0.6 + c[2] * 0.5, 9));
    const l = el.toLocal(p), res = b.fracture(el, cells, clamp(l[0], 0, el.w), clamp(l[1], 0, el.h), { hole: 0, reach: 40, fine: 0.9 + 0.5 * this.hasty, coarse: 1.9 + 0.8 * this.hasty, vary: 0.45, craze: 0.9 });
    const list = res.fresh.length ? [...el.cells].filter((c) => !c.cluster) : cells, go = new Set(list.filter((c) => line(c.pos) < 0)); if (res.fresh.length) this.swapColliders(b, res.hit, res.fresh, null, go); if (!go.size) return;
    const w = b.toWorld(el.pos), side = Math.sign(el.pos[2] - p[2]) || 1, dust = [], U = (v) => quatRotate(b.quat, ...v, [0, 0, 0]);
    this.hooks.hole({ el, b, pos: w, r: 1.5, n: quatRotate(mulQuat(b.quat, el.q), 0, 0, 1, [0, 0, 0]), dir: [0, 1, 0], cluster: null, P: b.toWorld(p), heavy: true });
    for (const c of go) {
      if (c.dead) continue; if (c.vol < 0.012 || this.clusters.size > LIMITS.bodies * 0.95 || this.rng() < 0.3 * this.hasty) { dust.push(c); continue; }
      const q = clamp(1 - Math.hypot(c.pos[0] - p[0], c.pos[2] - p[2]) / (r * 1.25), 0.15, 1), v = top ? U([(c.pos[0] - p[0]) * 0.22, (6 + 8 * q) * k * (0.8 + 0.4 * this.rng()), (c.pos[2] - p[2]) * 0.5 + side * 1.5]) : across ? U([Math.sign(c.pos[0] - p[0]) * (1 + 2.5 * q * this.rng()), 0.6 + 1.6 * q * this.rng(), (c.pos[2] - p[2]) * 0.6 * q]) : U([(c.pos[0] - p[0]) * 0.18, 1.2 + 3 * q * this.rng(), side * (5 + 9 * q) * k * (0.8 + 0.4 * this.rng())]);
      this.spawnCluster(b, [c], null, { dv: v, spin: top ? 2.2 : 3.5, fly: true });
    }
    if (dust.length) this.pulverize(b, dust, null, top ? [0, 8, 0] : U([0, 2, side * 8])); this.stain(el); b.dirty = true; this.due(b, 0.15); this.fixDecor([el]);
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
    const X = quatRotate(b.quat, 1, 0, 0, [0, 0, 0]), calm = b.small || p[0] < 4 || p[0] > b.size.len - 4 ? 0 : 0.7; // вдоль дома квартиры гасят разлёт: главное летит вверх и на улицу
    const out = (at, k) => { const o = at.map((v, i) => ((v - P[i]) / l) * k + (i === 1 ? k * 0.35 : 0)), a = (o[0] * X[0] + o[2] * X[2]) * calm; return [o[0] - X[0] * a, o[1], o[2] - X[2] * a]; }, v = (4 + 2.2 * push) * (1.25 - d / (core * 1.4));
    this.hooks.hole({ el, b, pos: w, r: Math.min(1.6, Math.sqrt(area) * 0.4), n: quatRotate(mulQuat(b.quat, el.q), 0, 0, 1, [0, 0, 0]), dir, cluster: null, P, heavy: true });
    const roomy = this.clusters.size < LIMITS.bodies * 0.9, far = Math.max(el.hi[0] - el.lo[0], el.hi[1] - el.lo[1], el.hi[2] - el.lo[2]) > 2;
    let list = cells, cut = null;
    if ((d > core * 0.3 || far) && roomy && !(this.hasty > 0.5 && d < core * 0.5)) { // разорвать на глыбы
      const q = el.toLocal(p), res = b.fracture(el, cells, q[0], q[1], { hole: 0, reach: 9, fine: 0.8 + 0.5 * this.hasty, coarse: 1.3 + 0.8 * this.hasty });
      if (res.fresh.length) { cut = res; list = [...el.cells].filter((c) => !c.cluster); }
    }
    // край пролома рваный: что дальше от центра взрыва, остаётся торчать или повисает на прутьях
    const dust = [], gone = new Set(), near = (c) => Math.hypot(c.pos[0] - p[0], c.pos[1] - p[1], c.pos[2] - p[2]), edge = list.length > 3 ? core * (0.66 + this.rng() * 0.2) : 1e9;
    for (const c of list) if (near(c) < edge * (0.86 + this.rng() * 0.28)) gone.add(c);
    if (cut) this.swapColliders(b, cut.hit, cut.fresh, null, gone); // улетающим столкновения от дома не нужны: своё тело получат сразу
    for (const c of gone) {
      const at = b.toWorld(c.pos), q = near(c), grip = q > core * 0.5 && el.reinf ? this.catchAt(el, c, gone) : null;
      if (grip) { this.hang(b, this.spawnCluster(b, [c], null, { dv: out(at, v * 0.15), spin: 2, fly: true, keep: true }), grip, 20 + this.rng() * 90); continue; }
      if (q > core * 0.24 && this.clusters.size < LIMITS.bodies && c.vol > 0.008 && this.rng() < (c.vol < 0.06 && this.chips.length > 220 ? 0.25 : 0.84) * (1 - 0.75 * this.hasty)) this.spawnCluster(b, [c], null, { dv: out(at, v * (0.6 + this.rng() * 0.8)), spin: 7, fly: true }); else dust.push(c);
    }
    if (dust.length) this.pulverize(b, dust, null, out(w, v));
    this.stain(el); b.dirty = true; this.due(b, 0.15); this.fixDecor([el]);
  }

  /**
   * Заряд рванул внутри дома: давлению некуда деваться, и оно выносит стену, через которую он влетел.
   * dir — куда он летел, r — какой ширины кусок выбивает в упор.
   */
  vent(P, dir, r, push = 1, only = null) {
    const jobs = [];
    for (const b of only ? [only] : this.buildings) {
      if (b.gap(P) > 0.01) continue; const p = b.toRest(P); if (b.outer && !this.roofed(b, P)) continue;
      const d = quatRotate(conj(b.quat), ...dir, [0, 0, 0]), at = this.entry(b, p, d, 6 + r * 1.6); if (!at) continue;
      const list = [[at.el, at.t]]; if (r > 1.2) for (const el of b.elements) { if (!el.soft || list.length > 2) continue; const t = boxDist(el.lo, el.hi, p); if (t < r * 0.8) list.push([el, t]); } // лёгкие перегородки рядом сдувает заодно
      for (const [el, t] of list) { const q = r * clamp(1.3 - t / (4 + r * 2.2), 0.4, 1) * (el.soft ? 0.8 : 1); jobs.push({ at: this.arrive(t, 0.015), run: () => this.blowOut(b, el, p, P, q, push) }); }
    }
    this.enqueue(jobs);
  }
  /** Есть ли над точкой перекрытие дома b: у дома буквой Г двор попадает в его габариты. */
  roofed(b, P) { const r = this.ray; Object.assign(r.origin, { x: P[0], y: P[1], z: P[2] }); Object.assign(r.dir, { x: 0, y: 1, z: 0 }); const h = this.world.castRay(r, 9, true), o = h && this.byCollider.get(h.collider.handle); return !!o?.el && o.el.building === b; }

  /** Стоит ли стена на краю дома. */
  edgeOf(b, el) { const { len, depth } = b.size; return el.kind === 'wall' && !el.soft && (el.outer === 'wall' || !b.outer && (Math.abs(el.pos[2]) > depth - 0.2 || el.pos[0] < 0.2 || el.pos[0] > len - 0.2)); }
  /** С какой стороны от стены улица, если взрыв был на улице: 1 — с лица, −1 — с изнанки, 0 — взрыв внутри. */
outside(b, el, P) {
    const z = el.toLocal(b.toRest(P))[2], s = z >= 0 ? 1 : -1; if (Math.abs(z) < el.t / 2 - 0.12) return 0;
    const v = b.outer ? 1 : Math.abs(el.pos[2]) > b.size.depth - 0.2 ? el.n[2] * el.pos[2] : el.n[0] * (el.pos[0] < 0.2 ? -1 : 1); return v * s > 0 ? s : 0;
  }

  /** Наружная стена, через которую влетели: ищем назад по полёту, а если прилетело сверху — ближайшую. */
  entry(b, p, d, reach) {
    const { len, depth } = b.size, edge = (el) => el.outer === 'wall' || Math.abs(el.pos[2]) > depth - 0.2 || el.pos[0] < 0.2 || el.pos[0] > len - 0.2; let best = null, flat = null;
    for (const el of b.elements) {
      if (el.kind !== 'wall' || el.soft || el.t < 0.12 || !edge(el) || p[1] < el.lo[1] - 0.4 || p[1] > el.hi[1] + 0.4) continue; let alive = false; for (const c of el.cells) if (!c.cluster) { alive = true; break; } if (!alive) continue;
      const l = el.toLocal(p), n = d[0] * el.n[0] + d[1] * el.n[1] + d[2] * el.n[2], t = Math.abs(n) > 0.05 ? l[2] / n : -1, far = Math.abs(l[2]);
      if (t > 0 && t < reach) { const x = l[0] - t * (d[0] * el.u[0] + d[1] * el.u[1] + d[2] * el.u[2]), y = l[1] - t * (d[0] * el.v[0] + d[1] * el.v[1] + d[2] * el.v[2]); if (x > -0.2 && x < el.w + 0.2 && y > -0.6 && y < el.h + 0.6 && (!best || t < best.t)) best = { el, t }; }
      if (far < reach && l[0] > -0.3 && l[0] < el.w + 0.3 && (!flat || far < flat.t)) flat = { el, t: far };
    }
    return best || flat;
  }

  /** Стену выносит наружу кусками: быстрее всего середину, напротив взрыва. */
  blowOut(b, el, p, P, r, push) {
    const cells = [...el.cells].filter((c) => !c.cluster); if (!cells.length || r < 0.3) return;
    const l = el.toLocal(p), s = l[2] >= 0 ? -1 : 1, x = clamp(l[0], Math.min(0.5, el.w / 2), Math.max(el.w - 0.5, el.w / 2)), y = clamp(l[1], Math.min(0.9, el.h / 2), Math.max(el.h - 0.9, el.h / 2));
    const res = b.fracture(el, cells, x, y, { hole: r, reach: r * 1.5 + 0.4, fine: el.bond ? clamp(r * 0.2, 0.3, 0.42) : clamp(r * 0.32, 0.34, 0.7), coarse: el.bond ? 1 : 1.5 }); if (!res.hole.length) return;
    this.swapColliders(b, res.hit, res.fresh, null, new Set(res.hole));
    const q = mulQuat(b.quat, el.q), out = quatRotate(q, 0, 0, s, [0, 0, 0]), U = quatRotate(q, 1, 0, 0, [0, 0, 0]), at = b.toWorld(el.toRest(x, y)), V0 = (5 + 3.2 * push) * (el.soft ? 0.7 : 1), jobs = [];
    const kick = (c) => { const k = Math.hypot(c.cx - x, c.cy - y) / r, v = V0 * (1.15 - 0.6 * k) * (0.65 + 0.6 * this.rng()), side = ((c.cx - x) / r) * v * 0.45; return [out[0] * v + U[0] * side, out[1] * v + U[1] * side + 1.4 * this.rng(), out[2] * v + U[2] * side]; };
    const list = res.hole.sort((a, c) => Math.hypot(a.cx - x, a.cy - y) - Math.hypot(c.cx - x, c.cy - y));
    for (let i = 0; i < list.length; i += 6) jobs.push({ dist: 0, run: () => { for (const c of list.slice(i, i + 6)) {
      if (c.dead || c.cluster) continue; const roomy = this.clusters.size < LIMITS.bodies && this.chips.length < 290; this.dropCollider(c);
      if (c.vol < 0.0045 || !roomy || this.rng() < 0.14 + 0.5 * this.hasty) { this.pulverize(b, [c], null, kick(c)); continue; }
      for (const g of el.bond && this.rng() < 0.6 * (1 - this.hasty) ? b.slice(c) : [c]) this.spawnCluster(b, [g], null, { dv: kick(g), spin: 5, fly: true });
    } } });
    jobs.push({ dist: 0, run: () => {
      const kind = el.reinf ? 'concrete' : 'brick'; this.hooks.dust({ pos: at, amount: Math.min(2.4, r * 1.2), vel: out.map((v) => v * 5), kind, burst: true }); this.hooks.hole({ el, b, pos: at, r: Math.min(1.8, r), n: quatRotate(q, 0, 0, 1, [0, 0, 0]), dir: out, cluster: null, P, heavy: true });
      this.stain(el); b.dirty = true; this.due(b, 0.15); this.fixDecor([el]);
    } });
    this.stain(el); this.queue.unshift(...jobs);
  }

  /**
   * Разрыв идёт не по швам, а по кругу вокруг взрыва, прямо через плиты: что ближе rt, отрывается и падает,
   * что дальше, остаётся висеть с рваным краем. Возвращает false, если элемент целиком по одну сторону.
   */
  rip(b, el, p, rt) {
    const q = el.toLocal(p), r = Math.sqrt(Math.max(0, rt * rt - q[2] * q[2])), fx = Math.max(Math.abs(q[0]), Math.abs(q[0] - el.w)), fy = Math.max(Math.abs(q[1]), Math.abs(q[1] - el.h)); if (r < 0.5 || Math.hypot(fx, fy) < r * 1.15) return false;
    const s = el.id * 3.1, line = (x, y) => { const a = Math.atan2(y - q[1], x - q[0]); return Math.hypot(x - q[0], y - q[1]) - r * (1 + 0.16 * noise2(Math.cos(a) * 1.7 + s, Math.sin(a) * 1.7, 4)) - 0.35 * noise2(x * 1.3 + s, y * 1.3, 6); };
    const cells = [...el.cells].filter((c) => !c.cluster); if (!cells.length) return true; const res = b.fracture(el, cells, clamp(q[0], 0, el.w), clamp(q[1], 0, el.h), { hole: 0, reach: 40, fine: el.bond ? 0.34 : 0.46, coarse: el.bond ? 1.3 : 1.9, vary: 0.3, tear: line });
    if (res.fresh.length) this.swapColliders(b, res.hit, res.fresh, null); let cut = false; const near = new Set(); for (const c of el.cells) if (!c.cluster && line(c.cx, c.cy) < 0) near.add(c); if (!near.size) return true;
    for (const c of near) for (const w of c.nb) { const o = w.a === c ? w.b : w.a; if (!near.has(o) && !w.broken && this.rng() < 0.9) { w.broken = true; cut = true; } }
    for (const J of el.joints) for (const w of J.pts) if (w.ok && (near.has(w.ca) || near.has(w.cb)) && this.rng() < 0.86) { w.ok = false; cut = true; }
    for (const c of el.cells) if (!near.has(c)) c.crack = Math.max(c.crack, 1 - line(c.cx, c.cy) / 1.4);
    if (cut) { b.dirty = true; this.due(b, 0.12); this.stain(el); this.fixDecor([el]); if (this.rng() < 0.5) this.hooks.seam(b.toWorld(el.toRest(clamp(q[0], 0, el.w), clamp(q[1], 0, el.h))), el); } return true;
  }

  /**
   * Волна и осколки внутри дома. W — докуда достаёт в полную силу: перегородки сносит, кирпич выбивает, крышу срывает,
   * бетон пробивает и сечёт трещинами. Каждое перекрытие и стена на пути ослабляют.
   */
  wave(P, dir, W, push = 1, only = null, from = 0, fog = 0) {
    if (!(W > 0)) return; if (!from) this.settle(P, W * 1.3 + 1, W > 4 ? clamp(W / 9, 0, 0.7) : 0, only); const jobs = [], big = W > 7, lim = big ? [22, 70, 20] : [4, 10, 3]; // перегородок, раненых, наружных стен
    for (const b of only ? [only] : this.buildings) {
      if (b.gap(P) > W) continue; const p = b.toRest(P), list = [], H = b.size.height;
      for (const el of b.elements) { if (el.kind === 'flight' || el.kind === 'gate' || (el.spine && b.size.floors > 1)) continue; const dd = boxDist(el.lo, el.hi, p); if (dd > W * 1.5 || dd < from * 0.8) continue; const fl = el.kind === 'slab' ? Math.max(0, Math.abs(el.pos[1] - p[1]) / 2.8 - 1) : Math.max(0, Math.abs(el.pos[1] - p[1]) / 2.8 - 0.55); list.push([dd * (1 + 0.55 * fl) + fl * 1.2, el]); }
      list.sort((a, c) => a[0] - c[0]); let blown = 0, out = 0, hurt = 0;
      const low = big && b.small && b.gap(P) < W * (fog ? 0.75 : 0.35), V = Math.min(1.5, push ** 0.35);
      const spare = this.rng() * 6.283, reach = W * (b.size.floors > 2 ? 1.6 : 2.6); // с этой стороны руины уцелеют, с остальных стены лягут
      if (low) for (const el of b.elements) { // низкое здание рвануло изнутри: стены валит наружу, на краю рвёт наискось, крышу — по кривой
        if (el.soft || (el.kind !== 'wall' && el.kind !== 'slab')) continue; const d = boxDist(el.lo, el.hi, p), k = 1 - d / reach; if (k <= 0 || (el.spine && k < 0.75)) continue;
        if (el.kind === 'slab') { if (el.hi[1] > 1) jobs.push({ at: this.arrive(d, 0.012), run: () => { if (!this.rip(b, el, p, W * (1.15 + 0.35 * this.rng()))) this.topple(b, el, p, -9, -9, (1.5 + 3 * k) * V); } }); continue; } // что целиком внутри разрыва, складывается
        const safe = Math.cos(Math.atan2(el.pos[2] - p[2], el.pos[0] - p[0]) - spare) > 0.1, edge = safe ? clamp(1 - (k - 0.16) / 0.46, 0, 1) : 0, lo = 0.03 + 0.14 * this.rng() + 0.3 * edge * this.rng(), hi = edge > 0 ? 0.2 + edge * (0.45 + 0.5 * this.rng()) : this.rng() < (safe ? 0.35 : 0.1) ? 0.25 + 0.35 * this.rng() : lo; // в середине — под корень, по краям остаются руины
        jobs.push({ at: this.arrive(d, 0.02), run: () => this.topple(b, el, p, lo * el.h, hi * el.h, (2.5 + 6.5 * k) * V) });
      }
      for (const [d0, el] of list) {
        const lid = el.kind === 'slab' && el.pos[1] > p[1] && (el.outer === 'roof' || el.hi[1] > H - 0.8); // крышу сверху ничто не держит
        const s = el.soft ? 1 : lid ? 0.62 : !el.reinf ? (el.outer ? 0.54 : 0.42) : el.outer === 'wall' ? (b.small ? 0.74 : 0.43) : b.small ? 0.5 : 0.28, far = W * 1.5 * (0.45 + s * 0.55); if (d0 > far) continue;
        // заслоняет ли что-нибудь эту стену, смотрим, когда волна до неё дойдёт: сквозь уже выбитое она идёт дальше
        jobs.push({ at: this.arrive(d0, 0.016), run: () => {
          const mid = b.toWorld(el.pos), l = Math.hypot(mid[0] - P[0], mid[1] - P[1], mid[2] - P[2]), d = l > 0.5 && this.blocked(P, mid, Math.max(0.1, l - 0.5)) ? (big ? d0 * 1.1 : d0 * 1.35 + 0.3) : d0, k = 1 - d / far; if (k <= 0) return; const next = [];
          if ((el.kind === 'wall' || lid) && (el.soft || W > 3) && d < W * s && (el.outer ? out < lim[2] : blown < lim[0])) { if (el.outer) out++; else blown++; this.blowOut(b, el, p, P, clamp(0.8 + (W * s - d) * (lid ? 0.4 : 0.55), 0.8, big ? 3.4 : Math.max(0.8, W * 0.5)), push * (0.45 + 0.55 * k)); }
          else if (hurt < lim[1]) { hurt++; next.push({ at: this.time + 0.035, run: () => (big || el.soft || W > 3 ? this.wound(b, el, p, P, k, big) : this.perforate(b, el, P, [], { craze: 0.35 * k })) }); } // ручная граната капитальную стену только трескает
          if (big && el.decor.length) next.push({ at: this.time + 0.045, run: () => { for (const q of [...el.decor]) if (!q.gone && this.rng() < k * 1.1) { if (q.kind === 'window' || this.rng() > k + 0.35) this.tearDecor(b, el, q, P); else this.breakDecor(b, el, q, P, 0.6 + k * 0.6); } } });
          this.enqueue(next);
        } });
      }
    }
    this.enqueue(jobs);
  }

  /** Осколки посекли стену или плиту: рваные пробоины, между ними трещины. k — сила, 0..1. */
  /** Повалить стену от взрыва: рвётся неровно, от высоты near у ближнего к взрыву края до far у дальнего; всё выше падает наружу кусками, внизу остаётся огрызок. */
  topple(b, el, p, near, far, V) {
    const cells = [...el.cells].filter((c) => !c.cluster); if (!cells.length) return; const s = el.id * 3.1, l = el.toLocal(p), from = clamp(l[0], 0, el.w), span = Math.max(from, el.w - from, 0.5);
    const line = (x, y) => { const t = Math.abs(x - from) / span; return near + (far - near) * t ** 1.4 + (0.3 + 0.4 * t) * noise2(x * 0.7 + s, 2, 5) + 0.28 * noise2(x * 2.6 + s, y * 0.8, 5) - y; };
    const res = b.fracture(el, cells, el.w / 2, el.h / 2, { hole: 0, reach: 40, fine: 0.5, coarse: el.bond ? 1.2 : 1.7, vary: 0.35, tear: line }); if (res.fresh.length) this.swapColliders(b, res.hit, res.fresh, null);
    const up = new Set(); for (const c of el.cells) if (!c.cluster && line(c.cx, c.cy) < 0) up.add(c); if (!up.size) return;
    for (const c of up) { c.crack = Math.max(c.crack || 0, 0.7); for (const w of c.nb) if (!up.has(w.a === c ? w.b : w.a)) w.broken = true; } for (const J of el.joints) for (const w of J.pts) if (up.has(w.ca) || up.has(w.cb)) w.ok = false;
    for (const c of el.cells) if (!c.cluster && !up.has(c)) for (const w of c.nb) if (!w.broken) w.health = Math.max(w.health, 0.85); el.brace = Math.max(1, b.held(el)); // короткому огрызку перекрытия не нужны
    const q = mulQuat(b.quat, el.q), n = quatRotate(q, 0, 0, l[2] >= 0 ? -1 : 1, [0, 0, 0]), left = new Set(up), want = (el.bond ? 3.6 : 6) * (1 + 0.5 * this.hasty); // столько м² в одном куске
    while (left.size) { // куски растут от соседа к соседу
      const first = left.values().next().value, part = [first], most = want * (0.5 + this.rng()); let area = first.vol / el.t; left.delete(first);
      for (let i = 0; i < part.length && area < most; i++) for (const w of part[i].nb) { const o = w.a === part[i] ? w.b : w.a; if (w.broken || !left.has(o) || area >= most) continue; left.delete(o); part.push(o); area += o.vol / el.t; }
      const y = part.reduce((a, c) => a + c.cy * c.vol, 0) / part.reduce((a, c) => a + c.vol, 0), v = V * (0.35 + 0.65 * (y / el.h)) * (0.8 + 0.4 * this.rng()), om = (V * 0.55) / el.h;
      if (area < 0.12 || this.clusters.size >= LIMITS.bodies * 0.95) { this.pulverize(b, part, null, n.map((a) => a * v)); continue; }
      const k = this.spawnCluster(b, part, null, { dv: [n[0] * v, 0.6 * this.rng(), n[2] * v], spin: 0.5, fly: true }); k?.body?.setAngvel({ x: n[2] * om, y: (this.rng() - 0.5) * 0.6, z: -n[0] * om }, true);
    }
    this.hooks.dust({ pos: b.toWorld(el.toRest(el.w / 2, el.h * 0.4)), amount: 1.6, vel: n.map((a) => a * 3), kind: el.reinf ? 'concrete' : 'brick', burst: true }); this.hooks.seam(b.toWorld(el.pos), el);
    this.stain(el); b.dirty = true; this.due(b, 0.1); this.fixDecor([el]);
  }
  wound(b, el, p, P, k, big) {
    const q = el.toLocal(p), A = el.w * el.h, n = big ? clamp(Math.round(A * (0.05 + 0.17 * k) + this.rng() - 0.3), 1, 7) : 1 + Math.floor(this.rng() * (1.4 + k * 2.8)), holes = [], g = () => (this.rng() + this.rng() - 1) * 1.5, thin = clamp(el.t / 0.2, 0.9, 1.5);
    for (let i = 0; i < n * 2 && holes.length < n; i++) { const x = clamp(big ? el.w * this.rng() : q[0] + g(), 0.15, el.w - 0.15), y = clamp(big ? el.h * this.rng() : q[1] + g(), 0.15, el.h - 0.15); if (el.locate(x, y)) holes.push({ x, y, r: ((big ? 0.16 : 0.13) + (big ? 0.62 : 0.3) * k * this.rng() ** 1.5) / thin }); }
    this.perforate(b, el, P, holes, { push: 0.4 + k, craze: 0.25 + 0.6 * k });
    if (big && k > 0.3 && this.rng() < 0.5) this.popPanel(b, el, p, 1e3, 0.28 * k); // швы тоже рвёт: плита проседает или срывается
  }

  /** Пробить сразу несколько рваных дыр одним разрезом. Без дыр — только трещины. */
  perforate(b, el, P, holes, { push = 1, craze = 0.5, sure = false } = {}) {
    const cells = [...el.cells].filter((c) => !c.cluster); if (!cells.length) return; const s = el.id * 3.1;
    const line = (x, y) => { let m = 9; for (const h of holes) { const a = Math.atan2(y - h.y, x - h.x), d = Math.hypot(x - h.x, y - h.y) - h.r * (1 + 0.3 * noise2(Math.cos(a) * 1.9 + s + h.x, Math.sin(a) * 1.9 + h.y, 4)); if (d < m) m = d; } return m; };
    const res = b.fracture(el, cells, el.w / 2, el.h / 2, { hole: 0, reach: 40, fine: el.bond ? 0.3 : 0.27, coarse: el.bond ? 1.35 : 1.9, vary: 0.35, tear: line, craze }); if (res.fresh.length) this.swapColliders(b, res.hit, res.fresh, null);
    const out = []; for (const c of el.cells) if (!c.cluster && line(c.cx, c.cy) < 0) out.push(c); this.stain(el);
    if (!out.length && sure) { let best = null, m = 0.35; for (const c of el.cells) if (!c.cluster && c.area < 0.12) { const d = line(c.cx, c.cy); if (d < m) { m = d; best = c; } } if (best) out.push(best); } if (!out.length) return;
    const l = el.toLocal(b.toRest(P)), q = mulQuat(b.quat, el.q), n = quatRotate(q, 0, 0, l[2] >= 0 ? -1 : 1, [0, 0, 0]), v = () => { const k = (2.5 + 3 * push) * (0.5 + this.rng()), j = () => (this.rng() - 0.5) * 2; return [n[0] * k + j(), n[1] * k + j(), n[2] * k + j()]; };
    for (const c of out) if (c.vol > 0.012 && this.clusters.size < LIMITS.bodies * 0.9 && this.rng() < 0.7) this.spawnCluster(b, [c], null, { dv: v(), spin: 5, fly: true }); else this.pulverize(b, [c], null, v());
    const h = holes[0]; this.hooks.hole({ el, b, pos: b.toWorld(el.toRest(h.x, h.y)), r: h.r, n: quatRotate(q, 0, 0, 1, [0, 0, 0]), dir: n, cluster: null, P, heavy: false });
    b.dirty = true; this.due(b, 0.15); this.fixDecor([el]);
  }

  /** Перекрытие не выдержало груза: ломается посередине и отрывается от стен. */
  giveWay(el, at) {
    if (el.spine) return; // лестница держит и завал
    const b = el.building, q = el.toLocal(b.toRest(at)), cells = [...el.cells].filter((c) => !c.cluster); if (!cells.length) return;
    const res = b.fracture(el, cells, clamp(q[0], 0.2, el.w - 0.2), clamp(q[1], 0.2, el.h - 0.2), { hole: 0, reach: 9, fine: 0.7, coarse: 1.9, vary: 0.4 }); if (res.fresh.length) this.swapColliders(b, res.hit, res.fresh, null);
    for (const c of el.cells) { c.crack = 1; for (const w of c.nb) if (this.rng() < 0.55) w.broken = true; } for (const J of el.joints) for (const w of J.pts) if (this.rng() < 0.85) w.ok = false;
    this.hooks.seam(at, el); this.hooks.crack({ pos: at, area: 2 }); this.stain(el); b.dirty = true; this.due(b, 0.1);
  }

  /** Граната у стены: кладка не ломается, а выкрашивается. Три-четыре в одно место — и выпадает пара кирпичей; бетону нужно вдвое больше. */
  nibble(b, el, p, P, power) {
    if (el.kind !== 'wall' && el.kind !== 'slab') return; const l = el.toLocal(p), x = clamp(l[0], 0.1, el.w - 0.1), y = clamp(l[1], 0.1, el.h - 0.1), d = Math.hypot(l[0] - x, l[1] - y, Math.max(0, Math.abs(l[2]) - el.t / 2)), k = 1 - d / 1.2; if (k <= 0) return;
    const L = (el.sore ??= []); let s = L.find((q) => Math.hypot(q.x - x, q.y - y) < 0.7); if (!s) L.push((s = { x, y, n: 0 })); s.n += power * k ** 0.6;
    const need = el.soft || el.t < 0.1 ? 0.75 : el.reinf ? 6 : el.t < 0.2 ? 1.7 : 2.9; if (s.n < need) return;
    s.n = need * 0.5; if (el.locate(s.x, s.y)) this.perforate(b, el, P, [{ x: s.x, y: s.y, r: (el.soft ? 0.24 : 0.14) + 0.05 * this.rng() }], { push: 0.3, craze: 0.15, sure: true });
  }

  /** Давление изнутри вышибает панель: часть швов рвётся. */
  popPanel(b, el, p, r, k = 1) {
    let cut = false;
    for (const J of el.joints) for (const w of J.pts) {
      if (!w.ok) continue;
      const d = Math.hypot(w.p[0] - p[0], w.p[1] - p[1], w.p[2] - p[2]);
      if (d < r && this.rng() < k * (J.b?.kind === 'wall' && J.a.kind === 'wall' ? 0.95 : 0.6) * (1.15 - d / r)) { w.ok = false; cut = true; }
    }
    if (cut && this.rng() < 0.6) { const J = el.joints[this.rng.int(el.joints.length)], w = J.pts[this.rng.int(J.pts.length)]; if (w) this.hooks.seam(b.toWorld(w.p), el); } // из шва летит утеплитель
    if (cut) { b.dirty = true; this.due(b, 0.12); }
  }

  /**
   * Кумулятивная струя: узкий канал через стены и предметы по прямой. Возвращает путь [{ p, n, d, obj, handle }].
   */
  pierce(P, dir, { R = 0.4, reach = 12, layers = 6 } = {}) { this.poke(7);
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
    const thick = clamp(0.2 / el.t, 0.65, 1.1) * (el.spine && !cluster ? 0.75 : 1);
    const r = Math.sqrt(R * R - off * off) * (el.kind === 'flight' ? 0.8 : thick);
    if (r < 0.22) return;
    const cells = [...el.cells].filter((c) => c.cluster === cluster);
    const res = b.fracture(el, cells, l[0], l[1], { hole: r, reach: r * 1.75 + 0.25, fine: fine || clamp(r * 0.27, 0.2, 0.36), coarse: 1.35 });
    if (!res.fresh.length && !res.hole.length) return;
    this.swapColliders(b, res.hit, res.fresh, cluster, new Set(res.hole));
    const src = cluster || b, dust = [], solo = []; if (!cluster) { b.dirty = true; this.due(b, 0.12); }
    for (const c of res.hole) {
      const d = Math.hypot(c.cx - l[0], c.cy - l[1]) / r;
      const roomy = this.clusters.size < LIMITS.bodies && this.stats.awake < LIMITS.awake * 1.3;
      if (c.vol > 0.0045 && roomy && this.rng() < (d < 0.45 ? 0.25 : el.bond ? 0.85 : 0.7) * (1 - 0.75 * this.hasty)) solo.push(c); else dust.push(c);
    }
    const spit = cluster || !this.edgeOf(b, el) ? 0 : this.outside(b, el, P); // рвануло снаружи об стену: большая часть выбитого летит обратно на улицу, внутрь — отколовшееся с изнанки
    const face = spit && quatRotate(mulQuat(b.quat, el.q), 0, 0, spit, [0, 0, 0]);
    const kick = (c) => {
      if (face && this.rng() < 0.84) { const v = (2.6 + 5.2 * this.rng()) * Math.min(1.5, push ** 0.4), u = () => (this.rng() - 0.5) * 3.4; return [face[0] * v + u(), face[1] * v + 2.2 * this.rng(), face[2] * v + u()]; }
      const w = src.toWorld(c.pos), dx = w[0] - P[0], dy = w[1] - P[1], dz = w[2] - P[2], d = Math.max(0.3, Math.hypot(dx, dy, dz));
      const s = (6.5 * push * (0.4 + this.rng())) / (0.6 + d), back = this.rng() < 0.3 ? -0.55 : 1;
      return [(dx / d) * s + dir[0] * s * bias * back + (this.rng() - 0.5) * 2, (dy / d) * s + 1.2 * this.rng() + dir[1] * s * back, (dz / d) * s + dir[2] * s * bias * back + (this.rng() - 0.5) * 2];
    };
    const gone = new Set(res.hole), jobs = [], ok = (c) => !c.dead && c.cluster === cluster, here = () => !cluster || this.clusters.has(cluster);
    // куски из дыры разлетаются порциями по несколько штук: крупная плита не подвесит кадр
    for (let i = 0; i < solo.length; i += 5) jobs.push({ dist: 0, run: () => { if (here()) for (const c of solo.slice(i, i + 5)) {
      if (!ok(c)) continue; if (el.bond) { this.dropCollider(c); for (const q of this.hasty > 0.6 ? [c] : b.slice(c)) this.spawnCluster(b, [q], cluster, { dv: kick(q), spin: 7, fly: true }); continue; }
      const grip = cluster ? null : this.catchAt(el, c, gone), k = this.spawnCluster(b, [c], cluster, { dv: grip ? kick(c).map((v) => v * 0.25) : kick(c), spin: grip ? 2 : 9, fly: true, keep: !!grip });
      if (grip) this.hang(b, k, grip, 5 + this.rng() * 55);
    } } });
    for (let i = 0; i < dust.length; i += 8) jobs.push({ dist: 0, run: () => { if (here()) for (const c of dust.slice(i, i + 8)) if (ok(c)) this.pulverize(b, [c], cluster, kick(c)); } });
    const w = src.toWorld(el.toRest(l[0], l[1])), n = quatRotate(cluster ? mulQuat(cluster.body.rotation(), el.q) : mulQuat(b.quat, el.q), 0, 0, 1, [0, 0, 0]);
    jobs.push({ dist: 0, run: () => {
      this.hooks.dust({ pos: w, amount: r * (el.t / 0.2), vel: [dir[0] * 2, 0.4, dir[2] * 2], kind: el.reinf ? 'concrete' : 'brick', burst: true });
      this.hooks.hole({ el, b, pos: w, r, n, dir, cluster: cluster && this.clusters.has(cluster) ? cluster : null, P, spit: this.hasty > 0.5 ? 0 : spit });
      if (!cluster) { this.stain(el); b.dirty = true; this.due(b, 0.12); } else if (here()) { cluster.dirtyMesh = true; this.resplit(cluster, { spin: 3, fresh: true }); }
      this.fixDecor([el]);
    } });
    this.queue.unshift(...jobs);
  }

  // ---------------------------------------------------------------- удары
  /** Вызывать после каждого шага физики: резкое изменение скорости = удар. */
  afterStep(dt, gravity = 9.81) {
    this.time += dt; this.doors.step(dt);
    let awake = 0; const crowd = clamp(this.stats.awake / LIMITS.awake - 0.8, 0, 1.8); // чем теснее, тем раньше мелочь укладывается спать
    for (const k of this.clusters) {
      if (k.frozen) continue; if (k.body.isSleeping()) { if (!k.hung && this.time - (k.up ??= this.time) > 3) this.freeze(k); continue; }
      awake++; k.busy = (k.busy || 0) + dt; if (k.busy > 24 && !k.hung) { if (!this.lay(k, 1)) this.stuck.push(k); continue; }
      let v = k.body.linvel(); const p = k.prev;
      const dx = v.x - p.x, dy = v.y - p.y + gravity * dt, dz = v.z - p.z;
      const dv = Math.hypot(dx, dy, dz);
      if (this.time - (k.hit ?? -9) > 0.15) v = this.tame(k, v, p);
      k.prev = v;
      const w = k.body.angvel(), sv = Math.hypot(v.x, v.y, v.z), sw = Math.hypot(w.x, w.y, w.z), small = k.vol < 0.12;
      if (k.hung) continue; // качается на прутьях
      if (dv < gravity * dt * 0.35) { k.slow = 0; continue; } // свободно падает: пока не набрал скорость, он похож на улёгшийся, и раньше такие куски застывали прямо в воздухе
      // Куча засыпает сама: Rapier держит весь остров бодрым из-за одного дрожащего куска, поэтому
      // улёгшееся превращаем в неподвижное. Разбудит взрыв, обвал рядом или тяжёлый удар — см. thaw().
      const age = this.time - (k.up ??= this.time), calm = (age < 4 ? 1 : age < 7 ? 1.7 : age < 11 ? 3 : 6) * (1 + 0.5 * Math.min(4, k.tries || 0)); // обвал кончился, а кусок всё дрожит в куче — укладываем настойчивее
      if (small ? sv < (1.2 + crowd * 0.9) * Math.min(2.2, calm) && sw < (5 + crowd * 4) * calm : sv < Math.min(2.4, (0.45 + crowd * 0.25) * calm) && sw < (0.6 + crowd * 0.4) * calm) {
        k.slow += dt;
        if (k.slow > (small ? Math.max(0.2, 1.0 - crowd * 0.65) : Math.max(0.4, 1.6 - crowd * 0.8)) / Math.min(3, calm)) { this.freeze(k); continue; }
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
        this.onImpact(k, dv, was);
      }
    }
    for (const k of [...this.clusters]) if (k.lost) this.removeCluster(k);
    for (let i = 3; i > 0 && this.stuck.length; i--) this.grind(this.stuck.pop());
    if (this.chips.length) this.flight(dt);
    const broken = [];
    let lively = 0;
    for (const p of this.props) {
      if (p.frozen) continue; lively++; if (p.body.isSleeping()) { if (!p.door) this.restProp(p); continue; }
      const v = p.body.linvel(), q = p.prev, dv = Math.hypot(v.x - q.x, v.y - q.y + gravity * dt, v.z - q.z);
      p.prev = this.time - (p.hit ?? -9) > 0.15 ? this.tame(p, v, q) : v;
      if (p.body.translation().y < -20) broken.push([p, false]);
      else if (!p.flat && dv > (p.m > 40 ? 4.6 : 3.8) && this.time - (p.hit ?? -9) > 0.12) broken.push([p, true]); // грохнулось об пол — в щепки
      if (p.door) continue; p.busy = (p.busy || 0) + dt; if (Math.hypot(v.x, v.y, v.z) > (p.busy > 5 ? 1.2 : 0.35)) p.slow = 0; else if ((p.slow = (p.slow || 0) + dt) > 0.5 && this.below([p.collider], p.body, 0.08)) { this.restProp(p); continue; }
      if (p.busy > 14) { if (this.below([p.collider], p.body, 0.3)) this.restProp(p); else broken.push([p, true]); }
    }
    this.stats.props = lively;
    for (const [p, s] of broken) if (s) { p.flat = true; this.queue.push({ dist: 0, run: () => this.removeProp(p, true, { power: 0.5 }) }); } else this.removeProp(p, false);
    this.stats.awake = awake;
    const it = awake > 130 ? 2 : awake > 60 ? 3 : 4; if (it !== this.iters) this.world.integrationParameters.numSolverIterations = this.iters = it; // в большом обвале точность каждого касания не видна
    const t0 = performance.now(); for (let i = this.timers.length - 1; i >= 0; i--) if (this.timers[i].t <= this.time) { const T = this.timers[i]; this.timers[i] = this.timers[this.timers.length - 1]; this.timers.pop(); T.fn(); if (performance.now() - t0 > 3) break; } // не успели — доделаем в следующем кадре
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

  onImpact(k, dv, was = dv) {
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
    this.queue.push({ J, run: () => this.applyImpact(k, pts, J, dv, was) });
  }

  applyImpact(k, pts, J, dv, was = dv) {
    const { rng } = this, b = k.building;
    // 1. урон тому, во что врезались
    const seen = new Set();
    for (const { p, other, handle } of pts) {
      if (!other) { if (handle !== undefined) this.hooks.struck(handle, J / pts.length, p); continue; }
      if (other.isProp) { if (J > 1800 && other.alive) this.removeProp(other, true, { power: 0.6 }); continue; }
      const el = other.el; if (!el) continue; // осевшая мелочь: с неё взять нечего
      if (other.dead || seen.has(el)) continue;
      seen.add(el);
      const host = other.cluster, Hb = el.building;
      if (host && this.clusters.has(host) && host.vol < 0.06 && k.mass > host.mass * 15) { // мелкий кусок под плитой крошится, а не выстреливает
        const v = k.body.linvel(); this.pulverize(Hb, [...host.cells], host, [v.x * 0.3, 0.5, v.z * 0.3]); this.removeCluster(host); continue;
      }
      if (host && (!this.clusters.has(host) || !(host.frozen || host.body.isSleeping()))) continue;
      const spine = el.spine && !host, cap = (el.kind === 'wall' ? 15000 : 8000) * clamp(el.kind === 'flight' ? 1 : el.t / 0.2, 0.5, 2) * (el.reinf ? 1 : 0.7) * (spine ? 9 : 1);
      const ratio = J / pts.length / cap;
      if (!host) {
        const tgt = el.pristine ? el : other;
        tgt.extra = Math.min(tgt.extra + J * (spine ? 0.4 : 4), spine ? 6e4 : 9e5);
        Hb.dirty = true; Hb.needSolve = true;
      }
      if (ratio > 1 && this.time > (el.cool || 0)) {
        el.cool = this.time + 0.25;
        const q = el.toLocal(host ? host.toRest(p) : Hb.toRest(p));
        const r = clamp(0.3 * Math.sqrt(ratio), 0.3, 1.25);
        const cells = [...el.cells].filter((c) => c.cluster === host);
        const res = Hb.fracture(el, cells, q[0], q[1], { hole: r, reach: r * 2 + 0.3, fine: clamp(r * 0.5, 0.3, 0.55), coarse: 1.5 });
        if (!res.fresh.length && !res.hole.length) continue;
        this.swapColliders(Hb, res.hit, res.fresh, host);
        const dust = [];
        for (const c of res.hole) {
          if (c.vol > 0.02 && this.clusters.size < LIMITS.bodies * 0.8 && rng() < 0.7) this.spawnCluster(Hb, [c], host, { dv: [0, -dv * 0.25, 0], spin: 2 }); else dust.push(c);
        }
        this.pulverize(Hb, dust, host, [0, -1, 0]);
        this.hooks.dust({ pos: p, amount: r, vel: [0, 0.3, 0], kind: el.reinf ? 'concrete' : 'brick' });
        if (!host) { this.stain(el); Hb.dirty = true; this.thaw(p, 4, true); this.wakeProps(Hb, Hb.toRest(p), 3); } else this.resplit(host);
        this.fixDecor([el]);
      }
    }
    // 2. сам обломок ломается
    if (!this.clusters.has(k)) return;
    const V0 = Math.max(dv, was * 0.75), one = k.cells.values().next().value, soft = one?.el.bond ? 3.8 : 5.4;
    if (one?.el.bond && V0 > 4.5 && k.vol < 0.06) { const v = k.body.linvel(); this.pulverize(b, [...k.cells], k, [v.x * 0.4, V0 * 0.1, v.z * 0.4]); this.removeCluster(k); return; }
    if (V0 > soft && k.vol > 0.05) { this.wreck(k, pts.map((q) => q.p), V0); return; }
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

  /**
   * Упало с высоты: плита не остаётся целой. Чем быстрее прилетела, тем мельче бой: с одного этажа — на крупные куски,
   * с пятого — в щебень с торчащей арматурой. Каждая панель дробится отдельной операцией, чтобы не было рывка.
   */
  wreck(k, pts, v) {
    const E = clamp((v - (k.cells.values().next().value.el.bond ? 2.6 : 5.4)) / 9, 0, 1), b = k.building, hit = pts.map((p) => k.toRest(p)), near = (p) => Math.min(...hit.map((h) => Math.hypot(h[0] - p[0], h[1] - p[1], h[2] - p[2])));
    const els = [...new Set([...k.cells].map((c) => c.el))].map((el) => [el, near(el.pos)]).sort((a, c) => a[1] - c[1]), deep = 3.2 + E * 7; k.cool = this.time + 0.35;
    const todo = els.filter(([, d], i) => i === 0 || d < deep), ops = todo.map(([el], i) => ({ dist: i, run: () => {
      if (!this.clusters.has(k)) return; const cells = [...el.cells].filter((c) => c.cluster === k); if (!cells.length) return;
      const at = hit.reduce((a, h) => (Math.hypot(h[0] - el.pos[0], h[1] - el.pos[1], h[2] - el.pos[2]) < Math.hypot(a[0] - el.pos[0], a[1] - el.pos[1], a[2] - el.pos[2]) ? h : a)), q = el.toLocal(at), area = cells.reduce((s, c) => s + c.area, 0);
      const brick = !!el.bond, fine = brick ? 0.34 : lerpN(0.66, 0.42, E), res = area > (brick ? 0.14 : 0.3) ? b.fracture(el, cells, q[0], q[1], { hole: 0.35 + E * 0.7, reach: 12, fine, coarse: brick ? lerpN(0.95, 0.34, E) : lerpN(1.9, 1.15, E), vary: 0.45 }) : { fresh: [], hit: [] };
      if (res.fresh.length) { for (const c of res.hit) { this.dropCollider(c); k.cells.delete(c); } for (const c of res.fresh) k.cells.add(c); }
      const dust = [], list = [...el.cells].filter((c) => c.cluster === k), P = pts[0], u = k.body.linvel(), full = this.clusters.size > LIMITS.bodies * 0.9;
      for (const c of list) {
        const d = near(c.pos), w = k.toWorld(c.pos), dx = w[0] - P[0], dz = w[2] - P[2], l = Math.max(0.4, Math.hypot(dx, dz)), s = v * (0.10 + 0.30 * this.rng()) / (0.7 + d * 0.35);
        if ((c.vol < 0.05 && this.rng() < (0.10 + 0.34 * E) * (d < 1.4 ? 1.5 : 0.7)) || (full && c.vol > 0.2 === false && this.rng() < 0.3)) { dust.push(c); continue; }
        if (c.nb.length && c.vol > 0.05 && this.rng() > (brick ? 0.78 : 0.55) + 0.3 * E) continue; // часть кусков держится вместе на сетке
        const go = { dv: [(dx / l) * s - u.x * 0.3, v * 0.10 * this.rng(), (dz / l) * s - u.z * 0.3], spin: 3 + 5 * E, light: full ? 0.2 : 0.075 };
        if (brick && this.rng() < 0.3 + 0.4 * E) { this.dropCollider(c); for (const q of b.slice(c)) this.spawnCluster(b, [q], k, go); } else this.spawnCluster(b, [c], k, go); // кладка расслаивается по швам
      }
      this.pulverize(b, dust, k, [0, v * 0.12, 0]);
      for (const J of el.joints) for (const w of J.pts) if (w.ca.cluster === k || w.cb?.cluster === k) w.ok = false;
      this.skin(k, [...k.cells].filter((c) => !c.collider && !c.skin), 0.008); k.dirtyMesh = true;
      if (i < 4) this.hooks.wreck({ pos: P, v, E, area, reinf: el.reinf, el }); this.fixDecor([el]);
      if (i === todo.length - 1) this.resplit(k, { spin: 2, fresh: true });
    } }));
    this.queue.unshift(...ops);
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

  /** Часть дома ни на чём не держится: отделить и отпустить. */
  part(b, all) {
    const cells = all.filter((c) => !c.cluster && !c.dead); if (!cells.length) return;
    const els = new Set(cells.map((c) => c.el)), vol = cells.reduce((s, c) => s + c.vol, 0);
    this.falling = new Set(cells); // эти стены сами падают: конец плиты они уже не зажимают
    if (vol < 0.004) this.pulverize(b, cells, null, [0, 0, 0]);
    else for (const part of this.partition(b, cells)) {
      const k = this.spawnCluster(b, part, null, { spin: 0.12 }), B = this.lastBlast;
      if (B?.panels && this.time - B.t < 0.6) { // панель уносит давлением
        const w = b.toWorld(k.origin), d = Math.max(1, Math.hypot(w[0] - B.p[0], w[1] - B.p[1], w[2] - B.p[2])), f = Math.max(0, 1 - d / (B.panels * 2)) * 9;
        if (f > 0) { k.hit = this.time; const X = quatRotate(b.quat, 1, 0, 0, [0, 0, 0]), x = ((w[0] - B.p[0]) / d) * f, z = ((w[2] - B.p[2]) / d) * f, a = b.small ? 0 : (x * X[0] + z * X[2]) * 0.7; k.body.setLinvel({ x: x - X[0] * a, y: ((w[1] - B.p[1]) / d) * f * 0.6 + f * 0.15, z: z - X[2] * a }, true); }
      }
      const tip = part.find((c) => c.tip && !c.dead)?.tip; if (tip && k.body) { k.hit = this.time; k.body.setLinvel({ x: tip[0], y: 0, z: tip[2] }, true); k.body.setAngvel({ x: tip[2] * 0.45, y: (this.rng() - 0.5) * 0.4, z: -tip[0] * 0.45 }, true); } for (const c of part) c.tip = null;
      if (k.vol > 0.25 && k.cells.size) this.hooks.detach(k);
      if (!k.chip && k.vol > 0.05 && k.vol < 1.3 && this.hangs.length < LIMITS.hangs && this.rng() < 0.45) this.snag(b, k, part);
      this.wakeProps(b, k.origin, 2.2 + Math.cbrt(k.vol) * 1.5);
      if (k.vol > 0.1) this.thaw(b.toWorld(k.origin), 4, true);
    }
    this.falling = null; this.fixDecor(els);
  }

  /** После взрыва осмотреть, что осталось: подрезанная кладка осыпается, тонкие столбы падают. */
  settle(P, r, blow, only) { for (const t of blow ? [0.45, 1, 1.8, 3, 5] : [0.4, 1.2]) this.after(t, () => { for (const b of only ? [only] : this.buildings) if (b.gap(P) < r) ruin(this, b, P, r, blow, blow && t > 0.9); }); }

  /** Снять с дома расчётную схему и отдать её считать. */
  ready(b, budget) {
    const t0 = performance.now(); let s; do s = b.prep.next(); while (!s.done && performance.now() - t0 < budget);
    if (!s.done) return; b.prep = null;
    const g = b.solving = s.value; b.answer = null;
    if (!this.host?.ready) { b.local = b.solver.buildSteps(g.nodes, g.bonds); return; }
    this.host.run(g.nodes, g.bonds, (a) => { // считает отдельный поток; если он умер — досчитаем сами
      if (b.solving !== g) return; if (!a) { b.local = b.solver.buildSteps(g.nodes, g.bonds); return; }
      g.nodes.forEach((n, i) => { n.sol = a.sol.slice(i * 6, i * 6 + 6); }); b.answer = a;
    }, this.grit(b));
  }

  structure(b, budget) {
    if (b.dirty && !b.hasty) b.prep = null; // дом меняется — недоделанная подготовка уже неверна; но если меняется без конца, доснимаем с тем, что есть
    if (b.dirty && !(b.parting > 0) && ((!this.queue.length && !this.surf.length) || this.time > (b.nextLoose || 0))) { // пока удары ещё сыплются, связность ищем не каждый кадр
      b.nextLoose = this.time + 0.12; b.dirty = false; b.needSolve = true; if (!b.hasty) b.prep = null;
      const ops = []; b.parting = 0; for (const cells of b.loose()) { b.parting++; ops.push({ at: this.time, run: () => { b.parting--; this.part(b, cells); } }); } // пока эти не отвалились, искать новые рано: найдём их же
      this.queue.unshift(...ops); // потерявшее опору падает сразу, а не ждёт, пока разберётся вся очередь ударов: иначе и расчёт дома стоял бы до конца волны
    }
    if (b.prep) { this.ready(b, budget); return; }
    if (b.solving) {
      if (b.local) { const t0 = performance.now(); let s; do s = b.local.next(); while (!s.done && performance.now() - t0 < budget); if (s.done) { b.local = null; b.counting = true; } return; }
      if (b.counting) { if (!b.solver.iterate(budget)) return; const u = b.solver.utilization(), fail = b.solver.verdict(u, this.grit(b)); if (!fail) return; b.answer = { u, fail, seat: null, iter: b.solver.iter }; b.counting = false; }
      if (!b.answer) return;
      const u = b.answer.u, T = this.grit(b), all = b.answer.seat || b.answer.fail.map((i) => b.solver.seat[i]), seat = [], bonds = b.solving.bonds; let fail = b.answer.fail.filter((i, k) => u[i] > T && (seat.push(all[k]), true)); b.iters = b.answer.iter;
      b.solving = b.answer = null; b.round++;
      // сильно перегруженное рвётся сразу; слегка перегруженное — только если соседи не разгрузили его к следующему расчёту
      const turn = b.turn = (b.turn || 0) + 1, mark = (i) => (bonds[i].joint ? bonds[i].ref[0] : bonds[i].ref), hard = fail.some((i) => u[i] > 1.7 * T), old = [...fail].map((i) => mark(i).over === turn - 1);
      for (const i of fail) mark(i).over = turn;
      // лестничная клетка рвётся последней: пока отлетает навешанное на неё, нагрузка с каждым расчётом падает, и чаще всего она остаётся стоять одна
      const hung = fail.some((i) => !bonds[i].core) || (fail.length > 0 && this.shed(bonds, u, T));
      if (fail.length && !hung) { const at = new Map(), cut = (y) => { const k = Math.round(y / 0.7); if (!at.has(k)) at.set(k, b.coreAt(y)); return at.get(k) < 0.34; }, keep = fail.map((i) => { const B = bonds[i], J = B.joint; return (J ? J.a.kind === 'wall' || J.b?.kind === 'wall' : B.ref.a.el.kind === 'wall') ? cut(B.c[1]) : u[i] > 3 * T; }); fail = fail.filter((i, k) => keep[k]); for (let k = keep.length - 1; k >= 0; k--) if (!keep[k]) seat.splice(k, 1); } // перебили её на каком-то этаже — падает, нет — стоит
      for (let k = 0; k < fail.length; k++) {
        const i = fail[k], B = bonds[i]; if ((hard && !(u[i] > 1.7 * T || old[k])) || (hung && B.core)) continue;
        if (B.joint ? !B.ref.some((w) => w.ok) : B.ref.broken) continue;
        Building.breakBond(B, seat[k] === 1);
        if (B.A > 0.08) this.hooks.crack({ pos: b.toWorld(B.c), area: B.A });
      }
      for (const el of b.elements) { el.extra *= 0.35; if (!el.pristine) for (const c of el.cells) c.extra *= 0.35; }
      b.peak = u.length ? u.reduce((a, c) => Math.max(a, c), 0) : 0;
      if (fail.length) { b.dirty = true; b.nextSolve = this.time + 0.05; }
      else if (b.peak > 0.9 * T && b.round < 3 + 5 * b.frail) { // ползучесть: почти предельные швы постепенно сдают
        bonds.forEach((B, i) => { if (u[i] > 0.85 * T) { const q = B.joint || B.ref, h = q.health ?? 1; if (h > 0.8) { q.health = h * 0.93; b.needSolve = true; } } });
        if (b.needSolve) b.nextSolve = this.time + 0.5 + this.rng() * 0.6;
      }
      return;
    }
    if (b.needSolve && this.time >= b.nextSolve) {
      b.needSolve = false; b.hasty = this.time - (b.since ?? this.time) > 0.25; b.since = null;
      b.prep = prepare(b); this.ready(b, budget);
    }
  }

  /** Лестничной клетке тяжело: отрываются квартиры, которые на ней повисли, самые нагруженные швы первыми. false — сбрасывать больше нечего, сдаёт она сама. */
  shed(bonds, u, T) {
    const L = []; bonds.forEach((B, i) => { const J = B.joint; if (J && J.b && !J.a.spine !== !J.b.spine && u[i] > 0.2 * T && B.ref.some((w) => w.ok)) L.push(i); });
    if (!L.length) return false; L.sort((a, c) => u[c] - u[a]); for (const i of L.slice(0, Math.max(6, L.length >> 2))) for (const w of bonds[i].ref) w.ok = false; return true;
  }

  /** Панель оторвалась, но верхний шов ещё держат прутья: повисает и качается. */
  snag(b, k, part) {
    let best = null;
    for (const el of new Set(part.map((c) => c.el))) if (el.reinf && el.kind !== 'flight') for (const J of el.joints) { if (!J.b || !J.a.reinf || !J.b.reinf) continue; for (const w of J.pts) { const mine = w.ca.cluster === k ? w.ca : w.cb.cluster === k ? w.cb : null, stay = mine === w.ca ? w.cb : w.ca; if (mine && stay && !stay.cluster && !stay.dead && w.p[1] > k.origin[1] + 0.25 && (!best || w.p[1] > best.p[1])) best = { p: [...w.p], stay }; } }
    if (best) { this.hang(b, k, best, 4 + this.rng() * 45); const v = k.body.linvel(); k.body.setLinvel({ x: v.x * 0.3, y: 0, z: v.z * 0.3 }, true); }
  }

  /** Один раз за кадр: разгрести очередь и посчитать конструкцию. Срок один на всё: и на удары, и на расчёт, и на новые модели. */
  update(budgetMs = 6) {
    const t0 = performance.now(), base = budgetMs, left = () => budgetMs - (performance.now() - t0), C = this.costs ??= { op: 0.3, el: 1 };
    let n = 0; this.flood();
    // Отстаём от волны — ломаем грубее: куски крупнее, мелкое сразу в щебень. Тогда волна идёт вовремя и на слабом процессоре.
    const head = this.queue.find((q) => q.at || q.J), behind = head?.at ? this.time - head.at : 0; this.hasty = clamp((behind - 0.08) / 0.35, 0, 1);
    if (this.queue.length > 60) { // завал ударов: оставляем самые сильные
      const blasts = this.queue.filter((q) => !q.J), hits = this.queue.filter((q) => q.J).sort((a, b) => b.J - a.J).slice(0, 40);
      this.queue = [...blasts, ...hits];
    }
    // Взрыв должен уложиться в первую секунду: считаем, сколько работы осталось, и делим на оставшиеся кадры, но не больше потолка.
    if (this.rush > 0) { this.rush--; budgetMs = Math.max(base, Math.min(base < 2 ? 5 : 8, Math.max((this.queue.length * C.op + this.dirtyEls.size * C.el) / 9, ((this.queue.length + this.surf.length) * C.op + this.dirtyEls.size * C.el) / Math.max(6, this.rush - 8)))); if (!this.rush && this.queue.length + this.surf.length > 60) this.rush = 1; }
    if (this.gale > 0) { this.gale--; budgetMs = Math.max(budgetMs, base < 2 ? 9 : 15); while (this.fast.length && performance.now() - t0 < budgetMs * 0.45) { const op = this.fast.shift(); try { op.run(); } catch (e) { this.fault(e); } } if (this.fast.length) this.gale = 26; }
    // если модели стен сильно отстали, сначала догоняем их: дыра должна появиться сразу
    const late = this.dirtyEls.size > 24 ? 0.55 : 0.75;
    while (this.queue.length && !this.fast.length && (n === 0 || left() > budgetMs * (1 - late))) { const op = this.queue.shift(); n++; try { op.run(); } catch (e) { this.fault(e); } }
    if (n) C.op = lerpN(C.op, Math.min(3, (performance.now() - t0) / n), 0.08);
    if (!this.still) for (const b of this.buildings) if (!this.queue.length || left() > 1 || this.time > (this.solvedAt || 0) + 0.25) { this.solvedAt = this.time; this.structure(b, Math.max(0.8, left() * 0.6)); }
    if (this.panes.length) { const t1 = performance.now(); n = 0; while (this.panes.length && (n++ < 2 || performance.now() - t1 < 1.6)) this.hooks.glass(...this.panes.shift()); }
    if (this.still) { if (this.stats.awake || this.stats.props) this.hush(); if (this.clusters.size) this.bake(); } else { this.checkSupport(); if (this.hangs.length) this.checkHangs(); }
    if (this.clusters.size > LIMITS.bodies) this.cull(); else if (this.ghosts.length > LIMITS.ghosts) this.sweep();
    // Модели пересобираем порциями: сначала отлетевшие куски, потом стены, от которых они отлетели. Наоборот нельзя: стена уже с дырой, а куска ещё не видно — крыша на пару секунд исчезает.
    const raw = this.raw ??= new Set(); raw.clear(); n = 0; for (const k of this.clusters) if (k.dirtyMesh) { if (n && left() < (this.gale ? -4 : -0.5)) { for (const c of k.cells) raw.add(c.el); continue; } k.dirtyMesh = false; this.hooks.clusterMesh(k); n++; }
    n = 0; const t2 = performance.now(); for (const el of this.dirtyEls) { if (raw.size && raw.has(el)) continue; this.dirtyEls.delete(el); this.hooks.elementChanged(el); if (++n > 1 && left() < 0) break; } if (n) C.el = lerpN(C.el, Math.min(5, (performance.now() - t2) / n), 0.08);
  }

  /** Сбой в одной операции не должен останавливать игру. */
  fault(e) { if ((this.faults = (this.faults || 0) + 1) < 6) console.error(e); }

  /** Слишком много тел: самая мелкая улёгшаяся крошка выходит из физики, но остаётся лежать на виду. */
  cull() {
    const s = [...this.clusters].filter((k) => !k.hung && k.vol < 0.14 && (k.frozen || k.body.isSleeping())).sort((a, b) => a.vol - b.vol);
    for (const k of s.slice(0, Math.max(8, this.clusters.size - LIMITS.bodies))) {
      if (k.dirtyMesh) { k.dirtyMesh = false; this.hooks.clusterMesh(k); }
      const t = k.body.translation(); k.gp = [t.x, t.y, t.z]; k.ghost = true; k.hull = hullOf([...k.cells], k.origin); k.reinf ??= k.cells.values().next().value?.el.reinf;
      for (const d of k.decor) d.gone = true;
      for (const c of k.cells) if (c.collider) this.byCollider.delete(c.collider.handle);
      k.building.destroy([...k.cells]);
      this.bury(k); this.clusters.delete(k); this.ghosts.push(k); this.pin(k);
    }
    this.sweep();
  }
  sweep() { while (this.ghosts.length > LIMITS.ghosts) { const k = this.ghosts.shift(); k.gone = true; this.unpin(k); this.hooks.clusterRemoved(k); } }

  get busy() { return this.stats.awake > 0 || this.chips.length > 0 || this.queue.length > 0 || this.surf.length > 0 || this.buildings.some((b) => b.dirty || b.prep || b.solving || b.needSolve); }
}

/** Выпуклая оболочка куска в его собственных осях. */
function hullOf(cells, o) { const out = []; for (const c of cells.slice(0, 6)) for (let i = 0; i < c.poly.length; i += 2) for (const z of [c.z0, c.z1]) { const w = c.el.toRest(c.cx + (c.poly[i] - c.cx) * 0.96, c.cy + (c.poly[i + 1] - c.cy) * 0.96, z * 0.96); out.push(w[0] - o[0], w[1] - o[1], w[2] - o[2]); } return new Float32Array(out); }

/** Чем сложен кусок кладки: слои, цвет облицовки. По этому рисуются отдельные кирпичи. */
function kitOf(c) { const el = c.el, n = el.bond.n, d = el.t / n, a = Math.round((el.t / 2 - c.z1) / d), e = Math.round((el.t / 2 - c.z0) / d); return { lays: el.bond.lays.slice(a, e), tint: el.tint }; }

/** Сколько метров волна прошла до окна. Окна с обратной стороны дома прикрыты им самим: туда она приходит слабее. */
export function reachOf(g, p, depth) { const r = Math.hypot(g.c[0] - p[0], g.c[1] - p[1], g.c[2] - p[2]), z = g.c[2]; return g.axis === 'z' && Math.abs(z) > depth - 1 && Math.abs(p[2]) > depth && (p[2] - z) * z < 0 ? r * 1.8 : r; }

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

/** Поворот, переводящий единичный вектор (x, y, z) в n. */
function between(x, y, z, n) { const d = x * n.x + y * n.y + z * n.z, q = { x: y * n.z - z * n.y, y: z * n.x - x * n.z, z: x * n.y - y * n.x, w: 1 + d }, l = Math.hypot(q.x, q.y, q.z, q.w) || 1; q.x /= l; q.y /= l; q.z /= l; q.w /= l; return q; }
function slerpTo(q, t, a) { const s = q.x * t.x + q.y * t.y + q.z * t.z + q.w * t.w < 0 ? -1 : 1; for (const k of ['x', 'y', 'z', 'w']) q[k] += (t[k] * s - q[k]) * a; const l = Math.hypot(q.x, q.y, q.z, q.w) || 1; q.x /= l; q.y /= l; q.z /= l; q.w /= l; }
function spinBy(q, w, wl, dt) { const h = wl * dt * 0.5, s = Math.sin(h) / wl, x = w.x * s, y = w.y * s, z = w.z * s, c = Math.cos(h), a = q.x, b = q.y, d = q.z, e = q.w; q.x = c * a + x * e + y * d - z * b; q.y = c * b + y * e + z * a - x * d; q.z = c * d + z * e + x * b - y * a; q.w = c * e - x * a - y * b - z * d; }

