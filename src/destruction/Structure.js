// Здание = набор плоских элементов (панели стен, плиты, марши). Каждый элемент состоит из выпуклых
// ячеек; при попадании ячейки дробятся по Вороному. Элементы сварены между собой точками шва.

import { polyArea, polyCentroid, pointInPoly, distToPoly, voronoiSplit, rectWithHoles, clipHalfPlane } from './poly.js';
import { bondOf, courses } from './bond.js';
import { StressSolver } from './StressSolver.js';
import { noise2, quatFromBasis, clamp, lerp, smoothstep, makeRng } from '../core/math.js';

export const STRENGTH = {
  // Па: растяжение, сжатие, сдвиг
  concrete: { t: 1.5e6, c: 11e6, s: 1.7e6 },
  brick: { t: 0.35e6, c: 6e6, s: 0.55e6 },
  soft: { t: 0.2e6, c: 3e6, s: 0.3e6 },   // гипсовая перегородка
  joint: { t: 0.10e6, c: 1.8e6, s: 0.18e6 },
};
/** Запас прочности швов относительно нагрузки целого здания. Меньше — охотнее рушится. */
export const TUNE = { safety: 2.0, bearing: 3.0 };  // bearing — доп. запас опорных (горизонтальных) швов
const GRAV = 9.81, DESIGN = new Map();
let CELL_ID = 0;

export class Element {
  constructor(def, id) {
    this.id = id;
    Object.assign(this, { tint: 0xffffff, reinf: true, dens: 2400, jointK: 1, holes: [], uo: 0, vo: 0 }, def);
    this.q = quatFromBasis(this.u, this.v, this.n);
    this.S = STRENGTH[this.soft ? 'soft' : this.reinf ? 'concrete' : 'brick'];
    this.bond = bondOf(this); // кирпичная стена ломается по швам кладки
    this.carry = 1;       // во сколько раз плиту утяжеляют стоящие на ней перегородки
    this.pristine = true;
    this.cells = new Set();
    this.joints = [];
    this.decor = [];
    this.glass = [];
    this.extra = 0;       // дополнительная нагрузка от ударов, Н
    this.building = null;
  }

  toRest(x, y, z = 0) {
    const { o, u, v, n } = this;
    return [o[0] + u[0] * x + v[0] * y + n[0] * z, o[1] + u[1] * x + v[1] * y + n[1] * z, o[2] + u[2] * x + v[2] * y + n[2] * z];
  }

  toLocal(p) {
    const { o, u, v, n } = this;
    const a = p[0] - o[0], b = p[1] - o[1], c = p[2] - o[2];
    return [a * u[0] + b * u[1] + c * u[2], a * v[0] + b * v[1] + c * v[2], a * n[0] + b * n[1] + c * n[2]];
  }

  distToOutline(x, y) {
    let best = 1e9;
    for (const s of this.outline) {
      const ex = s[2] - s[0], ey = s[3] - s[1], wx = x - s[0], wy = y - s[1];
      const t = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey), 0, 1);
      const dx = wx - ex * t, dy = wy - ey * t, d = dx * dx + dy * dy;
      if (d < best) best = d;
    }
    return Math.sqrt(best);
  }

  /** Насколько стена растрескалась: плавная карта с шагом в четверть метра. f(x, y) — от 0 до 1. */
  scar(f) {
    const G = 0.25, nx = Math.ceil(this.w / G) + 2, ny = Math.ceil(this.h / G) + 2, Z = this.haze ??= { nx, a: new Float32Array(nx * ny) }; for (let j = 0, o = 0; j < ny; j++) for (let i = 0; i < nx; i++, o++) Z.a[o] = Math.max(Z.a[o], Math.min(1, f(i * G, j * G)));
  }
  worn(x, y) {
    const { nx, a } = this.haze, u = clamp(x * 4, 0, nx - 1.001), v = clamp(y * 4, 0, a.length / nx - 1.001), i = Math.floor(u), j = Math.floor(v), o = j * nx + i; return lerp(lerp(a[o], a[o + 1], u - i), lerp(a[o + nx], a[o + nx + 1], u - i), v - j);
  }
  locate(x, y, cells = this.cells) { // ячейка под точкой
    for (const c of cells) if (pointInPoly(c.poly, x, y, 2e-3)) return c;
    return null;
  }
}

export class Cell {
  /** z0, z1 — какую часть толщины занимает кусок: целую стену или отколотый слой кладки. */
  constructor(el, poly, crack = 0, z0 = -el.t / 2, z1 = el.t / 2) {
    this.z0 = z0; this.z1 = z1;
    this.id = ++CELL_ID;
    this.el = el;
    this.poly = poly;
    this.area = Math.abs(polyArea(poly));
    const c = polyCentroid(poly);
    this.cx = c[0]; this.cy = c[1];
    this.pos = el.toRest(c[0], c[1], Math.abs(z0 + z1) < 1e-6 ? 0 : (z0 + z1) / 2);
    this.vol = this.area * (z1 - z0);
    this.mass = this.vol * el.dens;
    let r = 0;
    for (let i = 0; i < poly.length; i += 2) r = Math.max(r, Math.hypot(poly[i] - c[0], poly[i + 1] - c[1]));
    this.rad = r;
    this.nb = [];
    this.cluster = null;    // null = стоит в здании
    this.collider = null;
    this.crack = crack;     // насколько видны трещины по краям (0..1)
    this.extra = 0;
    this.sol = null;
    this.ext = [];
    this.rect = poly.length === 8 && isRect(poly);
  }
}

function isRect(p) {
  for (let i = 0; i < 8; i += 2) {
    const j = (i + 2) % 8;
    if (Math.abs(p[i] - p[j]) > 1e-6 && Math.abs(p[i + 1] - p[j + 1]) > 1e-6) return false;
  }
  return true;
}

export class Building {
  /** pos/yaw — положение в мире. Вся геометрия здания хранится в «покоящихся» локальных координатах. */
  constructor({ name = '', pos = [0, 0, 0], yaw = 0, seed = 1 }) {
    this.name = name; this.pos = pos; this.yaw = yaw;
    this.quat = { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
    this.rng = makeRng(seed);
    this.elements = [];
    this.joints = [];
    this.props = [];
  }

  add(def) {
    const el = new Element(def, this.elements.length);
    el.building = this;
    const polys = def.polys || rectWithHoles(def.w, def.h, el.holes);
    for (const p of polys) el.cells.add(new Cell(el, p));
    const cells = [...el.cells];
    this.link(cells, cells);
    // внешний контур = части рёбер, не закрытые соседними ячейками
    el.outline = [];
    for (const c of cells) for (const [a, b, i] of exposedSpans(c, () => true)) {
      const e = edgeOf(c, i);
      el.outline.push([lerp(e[0], e[2], a), lerp(e[1], e[3], a), lerp(e[0], e[2], b), lerp(e[1], e[3], b)]);
    }
    for (const c of cells) this.markExt(c);
    el.mass = cells.reduce((s, c) => s + c.mass, 0);
    el.pos = [0, 1, 2].map((k) => cells.reduce((s, c) => s + c.pos[k] * c.mass, 0) / el.mass);
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (const c of cells) for (let i = 0; i < c.poly.length; i += 2) for (const s of [-0.5, 0.5]) {
      const p = el.toRest(c.poly[i], c.poly[i + 1], s * el.t);
      for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); }
    }
    el.lo = lo; el.hi = hi;
    this.elements.push(el);
    return el;
  }

  markExt(c) {
    const p = c.poly;
    c.ext.length = 0;
    for (let i = 0; i < p.length; i += 2) {
      const j = (i + 2) % p.length, el = c.el;
      const mx = (p[i] + p[j]) / 2, my = (p[i + 1] + p[j + 1]) / 2;
      c.ext.push(el.distToOutline(mx, my) < 2e-3 && el.distToOutline(p[i], p[i + 1]) < 2e-3 && el.distToOutline(p[j], p[j + 1]) < 2e-3);
    }
  }

  /** Связать ячейки одного элемента по общим рёбрам. */
  link(fresh, all) {
    const seen = new Set();
    for (const a of fresh) {
      seen.add(a);
      for (const b of all) {
        if (seen.has(b)) continue;
        const qx = a.cx - b.cx, qy = a.cy - b.cy, qr = a.rad + b.rad + 1e-3; if (qx * qx + qy * qy > qr * qr) continue;
        const pa = a.poly, pb = b.poly;
        for (let i = 0; i < pa.length; i += 2) {
          const i2 = (i + 2) % pa.length;
          const ex = pa[i2] - pa[i], ey = pa[i2 + 1] - pa[i + 1], L = Math.hypot(ex, ey);
          if (L < 5e-3) continue;
          const ux = ex / L, uy = ey / L;
          for (let j = 0; j < pb.length; j += 2) {
            const j2 = (j + 2) % pb.length;
            const fx = pb[j2] - pb[j], fy = pb[j2 + 1] - pb[j + 1], M = Math.hypot(fx, fy);
            if (M < 5e-3 || (fx * ux + fy * uy) / M > -0.999) continue;
            const d0 = (pb[j] - pa[i]) * uy - (pb[j + 1] - pa[i + 1]) * ux;
            const d1 = (pb[j2] - pa[i]) * uy - (pb[j2 + 1] - pa[i + 1]) * ux;
            if (Math.abs(d0) > 3e-3 || Math.abs(d1) > 3e-3) continue;
            const s0 = (pb[j2] - pa[i]) * ux + (pb[j2 + 1] - pa[i + 1]) * uy;
            const s1 = (pb[j] - pa[i]) * ux + (pb[j + 1] - pa[i + 1]) * uy;
            const t0 = Math.max(0, s0), t1 = Math.min(L, s1);
            if (t1 - t0 < 0.01) continue;
            const bond = {
              a, b, ia: i / 2, ib: j / 2,
              a0: t0 / L, a1: t1 / L, b0: (s1 - t1) / M, b1: (s1 - t0) / M,
              len: t1 - t0, x: pa[i] + ux * (t0 + t1) / 2, y: pa[i + 1] + uy * (t0 + t1) / 2, ux, uy,
              health: 1, broken: false,
            };
            a.nb.push(bond); b.nb.push(bond);
          }
        }
      }
    }
  }

  /** Найти швы между элементами: пробные точки вдоль торцов каждой панели. */
  finalize() { for (const _ of this.finalizing()); return this; }
  *finalizing() { let n = 0;
    const els = this.elements, floors = []; // по метрам высоты: чтобы не искать соседей по всему дому
    for (const e of els) for (let y = Math.floor(e.lo[1]); y <= Math.floor(e.hi[1]); y++) if (y >= -1) (floors[y + 1] ??= []).push(e);
    const made = new Map();
    for (const A of els) { if (++n % 6 === 0) yield;
      for (const s of A.outline) {
        const ex = s[2] - s[0], ey = s[3] - s[1], L = Math.hypot(ex, ey);
        if (L < 0.02) continue;
        const nx = ey / L, ny = -ex / L; // наружу при обходе CCW
        const cnt = Math.max(1, Math.round(L / 0.4)), ds = L / cnt;
        const rows = A.t > 0.5 ? 3 : 2;
        const N = [0, 1, 2].map((k) => A.u[k] * nx + A.v[k] * ny);
        const D = [0, 1, 2].map((k) => (A.u[k] * ex + A.v[k] * ey) / L);
        for (let i = 0; i < cnt; i++) for (let r = 0; r < rows; r++) {
          const x = s[0] + ex * (i + 0.5) / cnt, y = s[1] + ey * (i + 0.5) / cnt;
          const z = ((r + 0.5) / rows - 0.5) * A.t;
          const p = A.toRest(x, y, z), q = [p[0] + N[0] * 0.03, p[1] + N[1] * 0.03, p[2] + N[2] * 0.03];
          const ca = A.locate(x - nx * 0.004, y - ny * 0.004);
          if (!ca) continue;
          const area = ds * A.t / rows;
          if (q[1] < 0) { this.weld(made, A, null, N, D, A.t, ds, rows, p, area, ca, null); continue; }
          if (A.soft && N[1] > -0.7) continue; // перегородка только стоит на плите
          for (const B of floors[Math.floor(q[1]) + 1] || []) {
            if (B === A || B.soft || q[0] < B.lo[0] || q[0] > B.hi[0] || q[1] < B.lo[1] || q[1] > B.hi[1] || q[2] < B.lo[2] || q[2] > B.hi[2]) continue;
            const l = B.toLocal(q);
            if (Math.abs(l[2]) > B.t / 2 + 1e-3) continue;
            const cb = B.locate(l[0], l[1]);
            if (cb) this.weld(made, A, B, N, D, A.t, ds, rows, p, area, ca, cb);
          }
        }
      }
    }
    yield; for (const el of els) for (const d of [...el.decor]) this.anchorDecor(el, d);
    if (this.sliver) this.joints = this.joints.filter((J) => { // скаты в ендове касаются краешком: такой шов ничего не держит, а считается перегруженным
      if (!J.b || (J.a.outer !== 'pitch' && J.b.outer !== 'pitch') || J.pts.reduce((v, w) => v + w.area, 0) > this.sliver) return true;
      for (const e of [J.a, J.b]) e.joints.splice(e.joints.indexOf(J), 1); return false;
    });
    for (const J of this.joints) if (J.a.soft && J.b) J.b.carry += J.a.mass / J.b.mass / J.a.joints.length;
    this.stiffen(); for (const el of els) el.brace = this.held(el);
    yield; yield* this.designJoints();
  }

  /**
   * Лестничная клетка — самое жёсткое место дома: марши, площадки и стены, на которых они лежат, связаны сваркой и держат друг друга.
   * Помечаем их и усиливаем швы; взрыв и упавшие обломки тоже берут их хуже, см. DestructionWorld. Без этого одна выбитая стенка роняла все марши до первого этажа.
   */
  stiffen() {
    const land = new Set(), all = new Set(), { len, depth } = this.size, front = (o) => o.outer === 'wall' || o.hi[0] < 0.35 || o.lo[0] > len - 0.35 || o.lo[2] > depth - 0.35 || o.hi[2] < 0.35 - depth, // фасад подъезда пробивается как везде
      mate = (el, fn) => { for (const J of el.joints) { const o = J.a === el ? J.b : J.a; if (o) fn(o); } };
    for (const el of this.elements) if (el.kind === 'flight') { all.add(el); mate(el, (o) => { if (o.kind === 'slab') land.add(o); }); }
    for (const el of land) { all.add(el); mate(el, (o) => { if (o.kind === 'wall' && !o.soft && !front(o)) all.add(o); }); }
    // стены клетки идут сплошным столбом от подвала до крыши: арматура проходит сквозь перекрытие, и оторванная квартирная плита не выбивает опору из-под верхних этажей
    const made = new Map(), walls = this.elements.filter((el) => el.kind === 'wall' && !el.soft && !front(el)), ax = (el) => (Math.abs(el.n[0]) > 0.7 ? 2 : 0);
    for (const el of all) if (el.kind === 'wall') for (const B of walls) {
      const k = ax(el), m = 2 - k, gap = el.lo[1] - B.hi[1]; if (B === el || ax(B) !== k || gap < 0 || gap > 0.5 || Math.abs(el.pos[m] - B.pos[m]) > 0.12) continue;
      const a = Math.max(el.lo[k], B.lo[k]), b = Math.min(el.hi[k], B.hi[k]); if (b - a < 0.3) continue; all.add(B);
      const cnt = Math.max(1, Math.round((b - a) / 0.4)), ds = (b - a) / cnt;
      for (let i = 0; i < cnt; i++) for (const r of [-0.25, 0.25]) {
        const p = [0, el.lo[1] - gap / 2, 0]; p[k] = a + ds * (i + 0.5); p[m] = el.pos[m] + r * el.t; const up = el.toLocal([p[0], el.lo[1] + 0.03, p[2]]), dn = B.toLocal([p[0], B.hi[1] - 0.03, p[2]]), ca = el.locate(up[0], up[1]), cb = B.locate(dn[0], dn[1]);
        if (ca && cb) this.weld(made, el, B, [0, -1, 0], k === 2 ? [0, 0, 1] : [1, 0, 0], el.t, ds, 2, p, ds * el.t / 2, ca, cb);
      }
    }
    for (const el of all) { el.spine = true; el.S = scaleS(el.S, 18); el.full = 0; for (const c of el.cells) el.full += c.vol; }
    this.core = [...all].filter((el) => el.kind === 'wall');
    for (const J of this.joints) if (J.a.spine && (!J.b || J.b.spine)) J.k *= 24;
  }

  /** Какая доля стен лестничной клетки уцелела на высоте y. */
  coreAt(y) { let a = 0, m = 0; for (const el of this.core) if (el.lo[1] - 0.2 <= y && el.hi[1] + 0.2 >= y) { m += el.full; for (const c of el.cells) if (!c.cluster) a += c.vol; } return m ? a / m : 1; }

  /** Сколько точек шва ещё держит элемент. */
  held(el) { let n = 0; for (const J of el.joints) if (!J.a.soft) for (const w of J.pts) if (w.ok && !w.ca.cluster && !w.cb?.cluster) n++; return n; }

  /** «Проектирование»: рассчитать целое здание и усилить швы, которым не хватает запаса TUNE.safety. */
  *designJoints() {
    const { nodes, bonds } = yield* this.graphSteps(); let u = DESIGN.get(this.kind);
    if (!u || u.length !== bonds.length) { // одинаковые дома считаем один раз
      const solver = new StressSolver(); solver.build(nodes, bonds); solver.iterate(Infinity); u = solver.utilization(); DESIGN.set(this.kind, u); this.iters = solver.iter;
    }
    bonds.forEach((b, i) => {
      const k = Math.abs(b.n[1]) > 0.5 ? TUNE.bearing : 1;
      // деформационный шов между секциями: сварки почти нет, поэтому рухнувший подъезд отрывается, а не тянет соседний
      const loose = b.tie && Math.abs(b.n[0]) > 0.7 && this.seams?.some((x) => Math.abs(b.c[0] - x) < 0.35) ? Math.max(0.3, u[i] * 1.8) : 0;
      b.joint.S = scaleS(b.joint.S, loose || Math.max(k, u[i] * TUNE.safety * k), true);
    });
  }

  weld(made, A, B, N, D, h, ds, rows, p, area, ca, cb) {
    const ax = Math.abs(N[0]) > 0.7 ? 'x' : Math.abs(N[1]) > 0.7 ? 'y' : 'z';
    if (B && made.has(B.id + '>' + A.id + ax)) return; // этот шов уже найден с другой стороны
    const key = A.id + '>' + (B ? B.id : 'g') + ax;
    let J = made.get(key);
    if (!J) {
      J = { a: A, b: B, n: N, dir: D, h, ds, rows, pts: [], k: Math.max(A.jointK, B ? B.jointK : 1) };
      made.set(key, J); this.joints.push(J); A.joints.push(J); if (B) B.joints.push(J);
    }
    J.pts.push({ p, area, ca, cb, ok: true });
  }

  anchorDecor(el, d) {
    d.el = el;
    d.cells = d.anchors.map(([x, y]) => el.locate(x, y));
  }

  cellAlive(c) { return c.el.cells.has(c); }
  /** Все стоящие (не упавшие) ячейки. */
  *standing() { for (const el of this.elements) for (const c of el.cells) if (!c.cluster) yield c; }

  /**
   * Компоненты связности среди заданных ячеек. grounded=true учитывает опору на землю.
   * Возвращает массив { cells, grounded }.
   */
  components(cells, grounded) {
    const list = [...cells], els = new Set();
    const par = new Int32Array(list.length + 1), mark = {};
    for (let i = 0; i < par.length; i++) par[i] = i;
    // целая панель — один узел: её ячейки заведомо вместе
    list.forEach((c, i) => { const e = c.el; els.add(e); if (grounded && e.pristine) { if (e._st !== mark) { e._st = mark; e._r = i + 1; } c._i = e._r; } else c._i = i + 1; });
    const find = (a) => { while (par[a] !== a) a = par[a] = par[par[a]]; return a; };
    const uni = (a, b) => { a = find(a); b = find(b); if (a !== b) par[Math.max(a, b)] = Math.min(a, b); };
    for (const c of list) if (!grounded || !c.el.pristine) for (const b of c.nb) {
      if (b.broken) continue;
      const o = b.a === c ? b.b : b.a;
      if (o._i) uni(c._i, o._i);
    }
    const js = new Set();
    for (const el of els) for (const J of el.joints) js.add(J);
    for (const J of js) {
      if (!J.b && !grounded) continue;
      if (grounded && J.a.soft) continue;
      const whole = grounded && J.a.pristine && (!J.b || J.b.pristine);
      for (const w of J.pts) if (w.ok && w.ca._i && (J.b ? w.cb._i : 1)) { uni(w.ca._i, J.b ? w.cb._i : 0); if (whole) break; }
    }
    if (grounded) { // перегородка едет с той плитой, на которой стоит, но сама ничего не держит
      const host = new Map();
      for (const J of js) if (J.a.soft) for (const w of J.pts) if (w.ok && w.ca._i && (J.b ? w.cb._i : 1)) { const a = find(w.ca._i), h = J.b ? find(w.cb._i) : 0; if (!host.has(a) || h === 0) host.set(a, h); }
      for (const [a, h] of host) uni(a, h);
    }
    const out = new Map();
    for (const c of list) {
      const r = find(c._i);
      let g = out.get(r);
      if (!g) out.set(r, g = { cells: [], grounded: r === 0 });
      g.cells.push(c);
    }
    for (const c of list) c._i = 0;
    return [...out.values()];
  }

  /**
   * Что в доме ни на чём не держится: список групп ячеек. То же, что components(standing, true) без опёртых групп,
   * но целая панель — одно число, а не десятки ячеек, поэтому считается в разы быстрее.
   */
  loose() {
    const par = [0], who = [null], find = (a) => { while (par[a] !== a) a = par[a] = par[par[a]]; return a; };
    const uni = (a, b) => { a = find(a); b = find(b); if (a < b) par[b] = a; else if (b < a) par[a] = b; }, add = (o) => { par.push(par.length); who.push(o); return par.length - 1; };
    for (const el of this.elements) {
      if (el.pristine) { const c = el.cells.values().next().value; el._i = c && !c.cluster ? add(el) : 0; } else { el._i = 0; for (const c of el.cells) c._i = c.cluster ? 0 : add(c); }
    }
    for (const el of this.elements) if (!el.pristine) for (const c of el.cells) if (c._i) for (const b of c.nb) if (b.a === c && !b.broken && b.b._i) uni(c._i, b.b._i);
    const at = (c) => (c.dead ? 0 : c.el.pristine ? c.el._i : c._i || 0), soft = [];
    for (const J of this.joints) {
      if (J.a.soft) { soft.push(J); continue; }
      const whole = J.a.pristine && (!J.b || J.b.pristine);
      for (const w of J.pts) { if (!w.ok) continue; const i = at(w.ca); if (!i) continue; if (J.b) { const j = at(w.cb); if (!j) continue; uni(i, j); } else uni(i, 0); if (whole) break; }
    }
    const host = new Map(); // перегородка едет с той плитой, на которой стоит, но сама ничего не держит
    for (const J of soft) for (const w of J.pts) { if (!w.ok) continue; const i = at(w.ca), j = J.b ? at(w.cb) : 0; if (!i || (J.b && !j)) continue; const a = find(i), h = J.b ? find(j) : 0; if (!host.has(a) || h === 0) host.set(a, h); }
    for (const [a, h] of host) uni(a, h);
    const out = new Map();
    for (let i = 1; i < par.length; i++) { const r = find(i); if (!r) continue; let g = out.get(r); if (!g) out.set(r, g = []); const o = who[i]; if (o.cells) g.push(...o.cells); else g.push(o); }
    for (const el of this.elements) if (!el.pristine) for (const c of el.cells) c._i = 0;
    return [...out.values()];
  }

  /** Граф для прочностного расчёта стоящей части здания. */
  graph() { const g = this.graphSteps(); for (;;) { const s = g.next(); if (s.done) return s.value; } }
  /** То же порциями: между yield можно показать кадр. Если дом за это время изменился, начинать надо заново. */
  /** Соседние целые куски панели считаются одним жёстким блоком площадью до area. Через надорванные швы блок не растёт: там и порвётся. */
  lumps(el, area, g, nodes) {
    for (const c of el.cells) c._n = -1;
    for (const c0 of el.cells) {
      if (c0.cluster || c0._n >= 0) continue; const n = nodes.length, set = [c0]; let a = c0.vol / el.t; c0._n = n;
      for (let i = 0; i < set.length && a < area; i++) for (const b of set[i].nb) { const o = b.a === set[i] ? b.b : b.a; if (b.broken || b.health < 0.25 || o.cluster || o._n >= 0 || a >= area) continue; const q = o.vol / el.t; if (a + q > area * 1.25) continue; o._n = n; a += q; set.push(o); }
      if (set.length === 1) { nodes.push({ g, pos: c0.pos, load: c0.mass * el.carry * GRAV + c0.extra, get sol() { return c0.sol; }, set sol(v) { c0.sol = v; } }); continue; }
      let m = 0, load = 0; const pos = [0, 0, 0]; for (const c of set) { m += c.mass; load += c.mass * el.carry * GRAV + c.extra; for (let k = 0; k < 3; k++) pos[k] += c.pos[k] * c.mass; } for (let k = 0; k < 3; k++) pos[k] /= m;
      nodes.push({ g, pos, load, get sol() { return c0.sol; }, set sol(v) { for (const c of set) c.sol = v; } });
    }
  }
  *graphSteps() {
    let bits = 0; for (const el of this.elements) if (!el.pristine && !el.soft) bits += el.cells.size;
    const lump = bits < 700 ? 0 : clamp(0.3 + (bits - 700) / 1800, 0.3, 1.9); // м²: чем сильнее избит дом, тем крупнее считаем — иначе расчёт отстаёт от обвала на секунды
    const nodes = [], bonds = []; let tick = 0, id = 0; // id — номер битой панели: её куски решатель держит отдельно от целых
    for (const el of this.elements) {
      el._n = el._any = -1; id++; if (el.soft) continue; const at0 = nodes.length;
      // стена без перекрытий и соседей теряет раскрепление: её свободная высота растёт, и она складывается раньше
      el.slim = el.kind === 'wall' && el.brace ? clamp(0.4 + 1.3 * (this.held(el) / el.brace), 0.4, 1) : 1;
      if (el.pristine) {
        const first = el.cells.values().next().value;
        if (!first || first.cluster) continue;
        el._n = nodes.length;
        nodes.push({ g: -1, pos: el.pos, load: el.mass * el.carry * GRAV + el.extra, get sol() { return el.sol; }, set sol(v) { el.sol = v; } });
      } else if (lump) this.lumps(el, lump, id, nodes);
      else for (const c of el.cells) {
        c._n = -1;
        if (c.cluster) continue;
        c._n = nodes.length;
        nodes.push({ g: id, pos: c.pos, load: c.mass * el.carry * GRAV + c.extra, get sol() { return c.sol; }, set sol(v) { c.sol = v; } });
      }
      if (nodes.length > at0) el._any = at0;
    }
    const nodeOf = (c) => { const el = c.el; return el._n >= 0 ? el._n : c._n >= 0 ? c._n : el._any ?? -1; }; // между порциями панель могла расколоться: тогда она в расчёте такая, какой была
    yield;
    for (const J of this.joints) {
      if ((++tick & 31) === 0) yield;
      if (J.a.soft || (J.a._n < 0 && J.a.pristine)) continue;
      const groups = new Map();
      for (const w of J.pts) {
        if (!w.ok || w.ca.cluster || (J.b && w.cb.cluster)) continue;
        const i = nodeOf(w.ca), j = J.b ? nodeOf(w.cb) : -1; if (!(i >= 0) || (J.b && !(j >= 0))) continue;
        const key = i * 100003 + j;
        let g = groups.get(key);
        if (!g) groups.set(key, g = { i, j, pts: [] });
        g.pts.push(w);
      }
      for (const g of groups.values()) {
        const c = [0, 0, 0];
        let A = 0;
        for (const w of g.pts) { A += w.area; for (let k = 0; k < 3; k++) c[k] += w.p[k] * w.area; }
        c[0] /= A; c[1] /= A; c[2] /= A;
        const n = J.n, t = J.dir, s = [n[1] * t[2] - n[2] * t[1], n[2] * t[0] - n[0] * t[2], n[0] * t[1] - n[1] * t[0]];
        const dh = J.h / J.rows;
        let I1 = 0, I2 = 0, y1 = 0, y2 = 0;
        for (const w of g.pts) {
          const dx = w.p[0] - c[0], dy = w.p[1] - c[1], dz = w.p[2] - c[2];
          const a = dx * t[0] + dy * t[1] + dz * t[2], b = dx * s[0] + dy * s[1] + dz * s[2];
          I2 += w.area * (a * a + J.ds * J.ds / 12); I1 += w.area * (b * b + dh * dh / 12);
          y1 = Math.max(y1, Math.abs(b) + dh / 2); y2 = Math.max(y2, Math.abs(a) + J.ds / 2);
        }
        if (J.hinge) { I1 *= 0.04; I2 *= 0.3; y1 *= 0.1; y2 *= 0.1; } // надорванный стык: опирает, но не защемляет
        bonds.push({ i: g.i, j: g.j, c, n, t, A, I1, I2, y1, y2, S: J.S || (J.S = scaleS(STRENGTH.joint, J.k)), health: (J.health ?? 1) * Math.min(J.a.slim, J.b ? J.b.slim : 1), ref: g.pts, joint: J, tie: Math.abs(n[1]) < 0.7, core: !!J.a.spine && (!J.b || !!J.b.spine) });
      }
    }
    for (const el of this.elements) {
      if (el.pristine || el.soft || el._n >= 0) continue; if ((++tick & 31) === 0) yield;
      for (const c of el.cells) {
        if (c.cluster || !(c._n >= 0)) continue;
        for (const b of c.nb) {
          if (b.a !== c || b.broken || b.b.cluster || !(b.b._n >= 0) || c._n === b.b._n) continue;
          const A = b.len * el.t;
          const t = [0, 1, 2].map((k) => el.u[k] * b.ux + el.v[k] * b.uy);
          const n = [0, 1, 2].map((k) => el.u[k] * b.uy - el.v[k] * b.ux);
          bonds.push({
            i: c._n, j: b.b._n, c: el.toRest(b.x, b.y), n, t, A,
            I1: A * el.t * el.t / 12, I2: A * b.len * b.len / 12, y1: el.t / 2, y2: b.len / 2,
            S: el.S, health: b.health * el.slim, ref: b, joint: null, core: !!el.spine,
          });
        }
      }
    }
    const tied = new Uint8Array(nodes.length); for (const B of bonds) { tied[B.i] = 1; if (B.j >= 0) tied[B.j] = 1; } // кого за это время оторвало от всех, тот в расчёте просто стоит на месте
    for (let i = 0; i < nodes.length; i++) if (!tied[i]) bonds.push({ i, j: -1, c: [...nodes[i].pos], n: [0, 1, 0], t: [1, 0, 0], A: 1, I1: 0.1, I2: 0.1, y1: 0.3, y2: 0.3, S: STRENGTH.joint, health: 1e3, ref: { broken: true, a: { el: {} } }, joint: null, core: false });
    return { nodes, bonds };
  }

  static breakBond(B, seated = false) {
    // стену раскрыло изгибом, но она по-прежнему стоит на плите: стык становится шарниром
    if (B.joint && seated && !B.joint.hinge && Math.abs(B.n[1]) > 0.7) { B.joint.hinge = true; return; }
    if (B.joint) for (const w of B.ref) w.ok = false;
    else B.ref.broken = true;
  }

  /**
   * Раздробить ячейки элемента вокруг точки (x,y) в его плоскости.
   * Вернёт { fresh, hole } — новые ячейки и те из них, что попали в пробоину.
   */
  fracture(el, cells, x, y, { hole = 0, reach = 2, fine = 0.3, coarse = 1.3, vary = 0, tear = null, craze = 0.45, rng = this.rng }) {
    const grain = el.id * 5 + 2, spacing = (px, py) => { // vary — куски выходят разными: рядом с целой половиной плиты мелкий бой; tear(x, y) — сколько метров до линии разрыва
      const d = Math.hypot(px - x, py - y), q = vary ? 1 + vary * noise2(px * 0.9, py * 0.9, grain) : 1; if (tear) return lerp(fine, coarse, smoothstep(0.25, 1.1, Math.abs(tear(px, py)))) * q; if (vary) return q * (d < hole * 1.15 ? fine : lerp(fine * 1.25, coarse, smoothstep(hole, reach * 1.25, d)));
      if (d < hole * 1.15) return fine;
      return lerp(fine * 1.25, coarse, smoothstep(hole, reach * 1.25, d));
    };
    if (el.bond) el.scar(tear ? (px, py) => Math.max(1.1 - Math.abs(tear(px, py)) * 0.5, craze * 0.7) : (px, py) => 1 - smoothstep(hole + (reach - hole) * 0.35, reach * 1.15, Math.hypot(px - x, py - y)));
    // что уже раздроблено до нужного размера, заново не режем: иначе от каждого попадания кусков становится вдвое больше
    const inReach = cells.filter((c) => { const d = Math.hypot(c.cx - x, c.cy - y); return d - c.rad < reach && (d < reach || distToPoly(c.poly, x, y) < reach); }), keep = [], hit = [];
    const cut = new Map(), near2 = (x0, y0, x1, y1) => (tear ? Math.min(spacing(x0, y0), spacing(x1, y0), spacing(x0, y1), spacing(x1, y1), spacing((x0 + x1) / 2, (y0 + y1) / 2)) : spacing(clamp(x, x0, x1), clamp(y, y0, y1))); // кладку режем сразу: что не разрезалось, уже достаточно мелкое
    for (const c of inReach) {
      if (el.bond) { const p = courses(el, c.poly, near2, clipHalfPlane, (q) => Math.abs(polyArea(q)), rng); if (p.length > 1) { cut.set(c, p); hit.push(c); } else keep.push(c); continue; }
      const s = spacing(c.cx, c.cy); (c.area < s * s * 1.05 && c.rad < s * 1.3 ? keep : hit).push(c);
    }
    const holeOf = (list, out) => { for (const c of list) { const d = Math.hypot(c.cx - x, c.cy - y); if (d < hole * (0.86 + 0.26 * rng())) out.push(c); else for (const b of c.nb) b.health = Math.min(b.health, 0.3 + 0.7 * smoothstep(hole, reach, Math.hypot(b.x - x, b.y - y))); } return out; };
    // пуля или струя меньше кирпича всё равно выбивает тот блок, в который попала
    const inHole = (fresh, out) => { if (el.bond && hole && !out.length) { const c = [...fresh, ...keep].find((q) => pointInPoly(q.poly, x, y, 2e-3)); if (c) out.push(c); } return out; };
    if (!tear) for (const c of keep) c.crack = Math.max(c.crack, 1 - smoothstep(hole + (reach - hole) * 0.35, reach * 1.15, Math.hypot(c.cx - x, c.cy - y)));
    if (!hit.length) return { fresh: [], hole: inHole([], holeOf(keep, [])), hit };
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const c of hit) for (let i = 0; i < c.poly.length; i += 2) {
      x0 = Math.min(x0, c.poly[i]); x1 = Math.max(x1, c.poly[i]);
      y0 = Math.min(y0, c.poly[i + 1]); y1 = Math.max(y1, c.poly[i + 1]);
    }
    // точки Вороного: густо у эпицентра, редко на периферии
    const sites = [];
    const tryAdd = (px, py) => {
      const s = spacing(px, py);
      for (const q of sites) if ((q[0] - px) ** 2 + (q[1] - py) ** 2 < s * s * 0.62) return;
      sites.push([px, py]);
    };
    const near = Math.PI * reach * reach / (fine * fine);
    for (let i = 0, n = el.bond || tear ? 0 : Math.min(420, near * 3); i < n; i++) {
      const a = rng() * Math.PI * 2, r = reach * 1.1 * Math.sqrt(rng()) * (0.35 + 0.65 * rng());
      const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
      if (px > x0 - 0.2 && px < x1 + 0.2 && py > y0 - 0.2 && py < y1 + 0.2) tryAdd(px, py);
    }
    for (let i = 0, n = el.bond ? 0 : Math.min(tear ? 260 : 160, 5 + (x1 - x0) * (y1 - y0) * (tear ? 14 : 5)); i < n; i++) tryAdd(rng.range(x0, x1), rng.range(y0, y1));
    if (!el.bond && sites.length < 2) return { fresh: [], hole: [], hit: [] };

    const fresh = this.recut(el, hit, (c) => cut.get(c) || voronoiSplit(c.poly, sites), (n, c) => {
      n.crack = Math.max(c.crack, tear ? clamp(1.1 - Math.abs(tear(n.cx, n.cy)) * 0.5, craze * (0.5 + 0.5 * rng()), 1) : 1 - smoothstep(hole + (reach - hole) * 0.35, reach * 1.15, Math.hypot(n.cx - x, n.cy - y)));
    });
    return { fresh, hole: inHole(fresh, holeOf(keep, holeOf(fresh, []))), hit };
  }

  /** Заменить куски hit на части: pieces(c) — многоугольники, mark(новый, старый). Связи, точки швов и крепления декора переходят к новым кускам. */
  recut(el, hit, pieces, mark) {
    const fresh = [];
    for (const c of hit) {
      const parts = pieces(c);
      for (const p of parts) {
        if (Math.abs(polyArea(p)) < 0.0025) continue;
        const n = new Cell(el, p, 0, c.z0, c.z1);
        n.cluster = c.cluster;
        mark(n, c);
        n.sol = (el.pristine ? el.sol : c.sol)?.slice() ?? null;
        fresh.push(n);
      }
      for (const b of c.nb) { const o = b.a === c ? b.b : b.a; const i = o.nb.indexOf(b); if (i >= 0) o.nb.splice(i, 1); }
      c.nb.length = 0;
      el.cells.delete(c);
      c.dead = true;
    }
    el.pristine = false;
    for (const c of fresh) { this.markExt(c); el.cells.add(c); }
    const same = fresh.length ? [...el.cells].filter((c) => c.cluster === fresh[0].cluster) : [];
    this.link(fresh, same);
    // переназначить точки швов и крепления декора новым ячейкам
    const pick = (l) => fresh.find((c) => { const dx = c.cx - l[0], dy = c.cy - l[1]; return dx * dx + dy * dy < (c.rad + 5e-3) ** 2 && pointInPoly(c.poly, l[0], l[1], 4e-3); });
    for (const J of el.joints) for (const w of J.pts) {
      if (!w.ok) continue;
      const ka = J.a === el && w.ca.dead, kb = J.b === el && w.cb.dead;
      if (!ka && !kb) continue;
      const c = pick(el.toLocal(w.p));
      if (!c) { w.ok = false; continue; }
      if (ka) w.ca = c; if (kb) w.cb = c;
    }
    for (const d of el.decor) d.cells = d.cells.map((c, i) => (c && c.dead ? pick(d.anchors[i]) || null : c));
    return fresh;
  }

  /** Выбитый блок кладки колется и по толщине стены: снаружи остаётся облицовка, изнутри штукатурка. Вернёт куски вместо c. */
  slice(c) {
    const el = c.el, n = el.bond?.n || 1; if (n < 2 || c.z1 - c.z0 < el.t - 1e-3) return [c];
    const d = el.t / n, cuts = [0]; for (let l = 1; l < n; l++) if (this.rng() < 0.7 || (l === n - 1 && cuts.length === 1)) cuts.push(l); cuts.push(n);
    const out = cuts.slice(1).map((l, i) => { const q = new Cell(el, c.poly, c.crack, el.t / 2 - l * d, el.t / 2 - cuts[i] * d); q.ext = [...c.ext]; q.cluster = c.cluster; return q; });
    this.destroy([c]); for (const q of out) { el.cells.add(q); q.cluster?.cells.add(q); } c.cluster?.cells.delete(c); return out;
  }

  /** Полностью убрать ячейки (стали пылью/щебнем). */
  /** Стены больше нет целиком: то же, что destroy, но без перебора связей каждого куска. */
  wipe(el) {
    const keep = []; for (const c of el.cells) { if (c.cluster) { keep.push(c); continue; } c.dead = true; c.nb.length = 0; }
    el.cells.clear(); for (const c of keep) { el.cells.add(c); c.nb = c.nb.filter((w) => !(w.a === c ? w.b : w.a).dead); }
    for (const J of el.joints) for (const w of J.pts) { const c = J.a === el ? w.ca : w.cb; if (!c || c.dead) w.ok = false; } if (!keep.length) for (const d of el.decor) d.cells = [];
  }
  destroy(cells) {
    for (const c of cells) {
      c.dead = true;
      c.el.cells.delete(c);
      for (const b of c.nb) { const o = b.a === c ? b.b : b.a; const i = o.nb.indexOf(b); if (i >= 0) o.nb.splice(i, 1); }
      for (const J of c.el.joints) for (const w of J.pts) if (w.ca === c || w.cb === c) w.ok = false;
      for (const d of c.el.decor) d.cells = d.cells.map((q) => (q === c ? null : q));
    }
  }
}

const scaleS = (S, k, all = false) => ({ t: S.t * k, c: S.c * (all ? k : Math.max(1, k * 0.7)), s: S.s * k });

export function edgeOf(c, i) {
  const p = c.poly, a = i * 2, b = (a + 2) % p.length;
  return [p[a], p[a + 1], p[b], p[b + 1]];
}

/** Открытые участки рёбер ячейки: [t0, t1, номер ребра]. same(cell) — считать ли соседа частью той же детали. */
export function exposedSpans(c, same) {
  const out = [], ne = c.poly.length / 2;
  for (let i = 0; i < ne; i++) {
    const cov = [];
    for (const b of c.nb) {
      if (b.a === c && b.ia === i && same(b.b)) cov.push([b.a0, b.a1]);
      else if (b.b === c && b.ib === i && same(b.a)) cov.push([b.b0, b.b1]);
    }
    cov.sort((p, q) => p[0] - q[0]);
    let t = 0;
    for (const [a, b] of cov) { if (a > t + 1e-3) out.push([t, a, i]); if (b > t) t = b; }
    if (t < 1 - 1e-3) out.push([t, 1, i]);
  }
  return out;
}
