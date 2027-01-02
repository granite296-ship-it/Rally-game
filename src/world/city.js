// Город из многоэтажек. Настоящий дом — тысяча панелей, мебель, свет по комнатам — тяжёлый, поэтому вдали вместо него
// стоит оболочка («спит»). Подошёл, прицелился или попал — на это место переезжает готовый целый дом такого же чертежа.
// Повреждённый дом остаётся настоящим навсегда, а ему на замену в фоне собирается новый.

import * as THREE from 'three';
import { MAP, SITES, SPAWN } from './plan.js';
import { planPanelka } from './panelka.js';
import { planCivic } from './civic.js';
import { HALLS } from './halls.js';
import { BuildingView } from '../render/BuildingView.js';
import { Shell, carve } from '../render/shell.js';
import { quatRotate, clamp } from '../core/math.js';
import { reachOf } from '../destruction/DestructionWorld.js';
import { ripple } from '../blast.js';

const WAKE = MAP.wake, FREE = WAKE + 12, SHOW = 24, GRID = 16, NONE = []; // ближе WAKE дом просыпается, дальше FREE целый дом можно забрать для другого места
// мало памяти: готовый дом держим, только если его место ближе KEEP (?mem=4 в адресе — для проверки)
const MEM = +(new URLSearchParams(globalThis.location?.search || '').get('mem') || globalThis.navigator?.deviceMemory || (globalThis.matchMedia?.('(pointer: coarse)').matches ? 4 : 8)), KEEP = MEM < 8 ? 150 : Infinity;
const R1 = Math.random;
/** Прокрутить порциями не дольше ms; true — готово. */
const spin = (g, ms) => { const t = performance.now(); for (;;) { const s = g.next(); if (s.done) return s; if (performance.now() - t > ms) return null; } };

export class City {
  constructor(g) {
    this.g = g; this.kinds = new Map(); this.job = null; this.t = 0; this.grid = new Map(); this.live = []; this.hulls = new Map(); this.stats = { moved: 0, made: 0 };
    this.sites = [...SITES, ...(MAP.CIVICS || [])].map((s) => { // здание по контуру — единственное в своём роде: ему копия нужна, только когда оно повреждено
      const own = s.type === 'civic', key = own ? s.id : `${s.type}:${s.n}:${s.floors}:${s.seed}`; let K = this.kinds.get(key); if (!K) this.kinds.set(key, K = { key, s, own, copies: [], sites: [], shell: null, making: null, size: null });
      const q = { s, kind: K, pos: s.pos, yaw: s.yaw, quat: { x: 0, y: -Math.sin(s.yaw / 2), z: 0, w: Math.cos(s.yaw / 2) }, b: null, stand: null, hull: null, calls: [], want: 0, broke: new Map(), aim: 0, d: 1e9 }; K.sites.push(q); return q;
    });
  }

  /** Сколько метров от точки до дома на участке. */
  gap(q, x, y, z) {
    const r = quatRotate(q.quat, x - q.pos[0], y - q.pos[1], z - q.pos[2], [0, 0, 0]), S = q.kind.size; const a = Math.max(0, -r[0], r[0] - S.len), c = Math.max(0, Math.abs(r[2]) - S.depth - S.TE), b = Math.max(0, r[1] - S.roof); return Math.hypot(a, b, c);
  }

  // ---------------------------------------------------------------- постройка
  /** Собрать ещё один целый дом чертежа K в стороне от города. */
  *make(K) {
    const { s } = K, b = yield* (K.own ? planCivic(s) : planPanelka({ type: s.type, seed: s.seed, name: s.name, sections: s.n, floors: s.floors, pos: s.pos, yaw: s.yaw })), { g } = this, v = new BuildingView(b, g.tex, g.scene, true); v.show(false); yield* v.raising;
    g.views.set(b, v); yield* g.D.raise(b, false); yield; v.batch.seal(); yield; b.site = null; b.kin = K; K.copies.push(b); this.stats.made++; return b;
  }

  /** Целый дом покидает участок: на нём снова оболочка, выбитые окна остаются здесь. */
  leave(b) {
    const v = this.g.views.get(b), old = b.site;
    if (b.draughty && !b.scarred) { if (old) { let i = 0; for (const el of b.elements) for (const p of el.glass) { if (p.broken || p.cracked) { const jag = p.jag ?? (p.broken ? 0.9 : 0.04); old.broke.set(i, jag); old.stand.break(i, jag); } i++; } } v.mendGlass(); }
    if (old) { old.b = null; b.site = null; old.stand.shade(true); old.stand.show(true, old.d); v.shade(true); old.hull.setEnabled(true); v.show(false); this.index(); }
  }

  /** Где памяти мало, целые дома чертежа, от всех мест которого мы далеко, разбираем. Понадобится — соберём снова. */
  shed(K) {
    const { g } = this; if (K.signed) return; for (const b of [...K.copies]) { if (b.scarred) continue; this.leave(b); g.D.removeBuilding(b); g.views.get(b).dispose(g.scene); g.views.delete(b); K.copies.splice(K.copies.indexOf(b), 1); } this.index(); g.shadowDirty = true;
  }
  /** Нужен ли запас домов чертежа K: один из участков недалеко, в него целятся или по нему прилетело. */
  wanted(K, more = 0) { return KEEP === Infinity || K.sites.some((q) => q.d < KEEP + more || q.need > 0 || q.aim > 0 || q.calls.length); }

  /** Поставить дом b на участок q. */
  *move(b, q, N) {
    const { g } = this, v = g.views.get(b);
    this.leave(b);
    for (const s of g.D.shift(b, q.pos, q.yaw, N)) { if (s === 2) { v.move(); g.fire.moved(b); } yield s; }
    this.seat(b, q); this.stats.moved++;
  }

  /** Из окна спящего дома стекло сыплется под стену; в комнаты — когда дом проснётся. */
  litter(q, i) {
    const K = q.kind.shell, c = K.c[i], { len } = q.kind.size, g = K.panes[i], inv = { ...q.quat, y: -q.quat.y }, o = g.axis === 'x' ? [Math.sign(c[0] - len / 2), 0, 0] : [0, 0, Math.sign(c[2])], w = quatRotate(inv, ...c, [0, 0, 0]).map((v, k) => v + q.pos[k]);
    this.g.shards.under(w, quatRotate(inv, ...o, [0, 0, 0]), g.w, g.h);
  }
  /** Дом на месте: оболочку убрать, показать настоящий, доиграть то, что успело прилететь. */
  seat(b, q) {
    const { g } = this, v = g.views.get(b); b.site = q; q.b = b; this.face(q); q.hull.setEnabled(false); this.index(); g.shadowDirty = true;
    if (q.broke.size) { const P = b.elements.flatMap((el) => el.glass); for (const [i, jag] of q.broke) { if (jag === 0.04) P[i].cracked = true; else P[i].broken = true; v.breakGlass(P[i], jag); if (jag !== 0.04) { const e = P[i], o = e.axis === 'x' ? [Math.sign(b.size.len / 2 - e.c[0]), 0, 0] : [0, 0, -Math.sign(e.c[2])], n = quatRotate(b.quat, ...o, [0, 0, 0]); g.D.after(0.1 + R1() * 2, () => g.shards.throw(b.toWorld(e.c), n.map((a) => a * (0.8 + 2.4 * R1())), { pane: Math.sqrt(e.w * e.h) })); } } b.scarred = true; q.broke.clear(); }
    for (const fn of q.calls.splice(0)) fn(b);
  }

  /**
   * Чем показывать проснувшийся дом. Пока он цел и до него больше пары десятков метров, с улицы от оболочки его не отличить;
   * тень от оболочки годится почти до самых дверей.
   */
  face(q) {
    const { g } = this, b = q.b, v = g.views.get(b), d = q.d * Math.min(1, g.camera.fov / 60), real = b.scarred || d < (v.on ? SHOW + 3 : SHOW), own = b.scarred || d < 11;
    if (v.on !== real) { v.show(real); g.shadowDirty = true; } q.stand.shade(!own); q.stand.show(!real, d); if (v.shade(own)) g.shadowDirty = true;
  }

  /** Первая загрузка или «Отстроить»: сломанное снести, у каждого чертежа — по целому дому ближе к игроку. */
  async build(say) {
    const { g } = this, D = g.D; this.job = null;
    for (const b of [...D.buildings]) if (b.scarred) { D.removeBuilding(b); g.views.get(b).dispose(g.scene); g.views.delete(b); if (b.site) { b.site.b = null; b.site = null; } if (b.kin) b.kin.copies = b.kin.copies.filter((c) => c !== b); } else if (b.draughty) g.views.get(b).mendGlass(); // стены целы — вставляем стёкла
    for (const q of this.sites) { q.calls.length = 0; q.broke.clear(); q.aim = 0; q.stand?.heal(); if (!q.b && q.stand) { q.stand.shade(true); q.stand.show(true, q.d); q.hull.setEnabled(true); } }
    await say('Строю магазины и частные дома'); this.halls ??= HALLS.map(() => null);
    for (let i = 0; i < HALLS.length; i++) { const old = this.halls[i]; if (old && !old.gone) continue; const b = this.halls[i] = HALLS[i](), v = new BuildingView(b, g.tex, g.scene); g.views.set(b, v); D.addBuilding(b); v.batch.seal(); this.label(b); if (i % 5 === 4) await say('Строю магазины и частные дома'); }
    let n = 0; const here = g.camera.position;
    for (const K of this.kinds.values()) {
      n++; if (K.shell) for (const q of K.sites) q.d = this.gap(q, here.x, 1, here.z); if (K.shell && !this.wanted(K, 60)) { this.shed(K); continue; }
      if (!K.copies.some((b) => !b.scarred)) { await say(`Возвожу дома: чертёж ${n} из ${this.kinds.size}`); const m = K.making || this.make(K); K.making = null; while (!spin(m, 200)) await say(`Возвожу дома: чертёж ${n} из ${this.kinds.size}`); }
      const b = K.copies.find((c) => !c.scarred); K.size ??= b.size; if (K.own && b.signs.length && !g.views.get(b).signs) this.label(b);
      K.signed ??= K.own && b.signs.length > 0; K.tabs ??= b.signs;
      const fresh = !K.shell; if (fresh) { const v = g.views.get(b); K.shell = new Shell(g.tex, v, spin(carve(b), 1e9).value); for (const q of K.sites) { q.stand = K.shell.spawn(g.scene, q.pos, q.yaw); q.hull = this.hull(q, b.size); } if (K.sites.length > 1) K.shell.crowd(g.scene, K.sites.map((q) => q.stand)); }
      const near = K.sites.filter((q) => !q.b).sort((p, q) => this.gap(p, ...SPAWN) - this.gap(q, ...SPAWN))[0]; if (!b.site && near) for (const _ of this.move(b, near, 1e9));
      if (fresh) { for (const q of K.sites) q.d = this.gap(q, ...SPAWN); if (!this.wanted(K, 60)) this.shed(K); }
    }
    this.index(); if (!this.tabs) this.plates();
  }

  /** Простая коробка вместо спящего дома: в неё попадают, на ней лежат обломки. */
  hull(q, S) {
    const { g } = this, { R, world } = { R: g.R, world: g.world }, h = S.roof / 2, c = quatRotate({ ...q.quat, y: -q.quat.y }, S.len / 2, h, 0, [0, 0, 0]);
    const d = R.ColliderDesc.cuboid(S.len / 2 + S.TE, h, S.depth + S.TE).setTranslation(c[0] + q.pos[0], c[1] + q.pos[1], c[2] + q.pos[2]).setRotation({ ...q.quat, y: -q.quat.y }).setFriction(0.9), col = world.createCollider(d); this.hulls.set(col.handle, q); return col;
  }

  /** Какие дома рядом с точкой: вопрос задают тысячи раз за кадр, поэтому ответы разложены по клеткам. */
  index() {
    const { g } = this, G = this.grid, m = 2.5; G.clear(); this.live = this.extra ? [this.extra] : []; // extra — «двор»: вещи, которые игрок создал сам
    for (const b of g.D.buildings) {
      const v = g.views.get(b), E = [b, v]; this.live.push(E); if (!v) continue; const P = [[-m, -b.size.depth - m], [b.size.len + m, -b.size.depth - m], [-m, b.size.depth + m], [b.size.len + m, b.size.depth + m]].map(([x, z]) => b.toWorld([x, 0, z]));
      const lim = (k, f) => Math.floor(f(...P.map((p) => p[k])) / GRID); for (let i = lim(0, Math.min); i <= lim(0, Math.max); i++) for (let j = lim(2, Math.min); j <= lim(2, Math.max); j++) { const k = i * 4096 + j; let a = G.get(k); if (!a) G.set(k, a = []); a.push(E); }
    }
  }
  /** Настоящие дома у точки: [[дом, вид]]. */
  at(x, z) { return this.grid.get(Math.floor(x / GRID) * 4096 + Math.floor(z / GRID)) || NONE; }
  /** Настоящие дома не дальше r от точки. */
  near(P, r) { return this.live.filter(([b]) => b.gap(P) < r); }

  // ---------------------------------------------------------------- что прилетело
  /**
   * Взрыв у спящих домов. r — докуда рушит, glass — докуда бьёт стёкла, fn(дом) — само разрушение: выполнится, как только дом проснётся.
   * Вернёт место на стене, если дом совсем рядом: оттуда летит крошка.
   */
  blast(P, r, glass, fn, pow = 1.6) {
    let hit = null; const { g } = this, cam = g.camera.position;
    for (const q of this.sites) {
      if (q.b) continue; const d = this.gap(q, ...P); if (d > Math.max(r, glass)) continue;
      if (d < r) { q.want = Math.max(q.want, 1000); q.calls.push(fn); if (d < 2.5) hit = q; }
      if (d < glass) {
        const K = q.kind.shell, p = quatRotate(q.quat, P[0] - q.pos[0], P[1] - q.pos[1], P[2] - q.pos[2], [0, 0, 0]), inv = { ...q.quat, y: -q.quat.y }, wave = q.d > 75 && new Map(); let loud = 0;
        for (let i = 0; i < K.c.length; i++) {
          if (q.broke.has(i)) continue; const c = K.c[i], l = reachOf(K.panes[i], p, q.kind.size.depth); if (l > glass || R1() < (l / glass) ** pow) continue; const jag = l > glass * 0.72 && R1() < 0.55 ? 0.04 : R1() < 0.85 ? 0.5 + 0.7 * R1() : 0; q.broke.set(i, jag);
          if (wave) { const k = Math.floor(l / 9); let a = wave.get(k); if (!a) wave.set(k, a = []); a.push(i); continue; } // далеко: окна гаснут рядами, как идёт волна
          g.D.after(ripple(l) + R1() * 0.06, () => {
            if (q.b) return; q.stand.break(i, jag); if (jag !== 0.04) this.litter(q, i); const w = quatRotate(inv, ...c, [0, 0, 0]).map((v, k) => v + q.pos[k]), far = Math.hypot(w[0] - cam.x, w[1] - cam.y, w[2] - cam.z); if (far > 70 || loud++ > 26) return;
            if (loud < 9) g.audio.glass(w); const k = Math.max(1, l), o = [(w[0] - P[0]) / k, 0.2, (w[2] - P[2]) / k]; g.rubble.burst({ pos: w, vel: o.map((v) => v * clamp(12 / k, 0.5, 4)), spread: 0.5, count: far < 30 ? 22 : 9, kind: 'glass', size: 0.075, fan: 1.3 });
          });
        }
        if (wave) for (const [k, a] of wave) g.D.after(ripple(k * 9), () => { if (q.b) return; for (const i of a) { const jag = q.broke.get(i); q.stand.break(i, jag); if (jag !== 0.04) this.litter(q, i); } const w = quatRotate(inv, ...K.c[a[0]], [0, 0, 0]).map((v, j) => v + q.pos[j]); g.audio.glass(w); });
      }
    }
    return hit;
  }

  /** Пуля или снаряд попали в коллайдер: если это спящий дом, разбудить. */
  poke(handle, want = 400) { const q = this.hulls.get(handle); if (q && !q.b) q.want = Math.max(q.want, want); return q; }
  /** Сюда скоро прилетит: дома вокруг пора будить. */
  expect(x, z, r = 9) { for (const q of this.sites) if (!q.b && this.gap(q, x, 1, z) < r) q.want = Math.max(q.want, 600); }

  // ---------------------------------------------------------------- кадр
  update(dt, aiming) {
    const { g } = this, c = g.camera.position;
    if ((this.t -= dt) <= 0) {
      for (const b of this.signed()) { const S = this.g.views.get(b)?.signs; if (S && b.scarred) for (const m of S) if (m.visible && (m.userData.d.gone || m.userData.d.host)) m.visible = false; }
      this.tabsAt(); this.t = 0.12; const h = aiming ? this.ray(c) : null;
      for (const q of this.sites) { q.d = this.gap(q, c.x, c.y, c.z); if (q.b) this.face(q); else q.stand.look(q.d * Math.min(1, g.camera.fov / 60)); q.aim = h === q ? q.aim + 0.12 : Math.max(0, q.aim - 0.06); q.need = q.b ? 0 : Math.max(q.calls.length ? 1000 : q.want, q.d < WAKE ? 300 - q.d : 0, q.aim > 0.2 ? 200 : 0); if (q.want && q.want < 1000) q.want = Math.max(0, q.want - 20); if (q.b) q.want = 0; }
      if (KEEP < 1e9 && !this.job && !g.D.queue.length) for (const K of this.kinds.values()) if (K.copies.length && !this.wanted(K, 60)) { this.shed(K); break; }
      if (!this.job) { const q = this.sites.reduce((m, s) => (s.need > (m?.need || 0) ? s : m), null); if (q) { const b = this.pick(q); if (b) this.job = { q, run: this.move(b, q, q.need >= 400 ? 900 : 320) }; else if (!q.kind.making) q.kind.making = this.make(q.kind); } }
    }
    if (this.job) { for (const t0 = performance.now(); ;) { const s = this.job.run.next(); if (s.done) { this.job = null; break; } if (s.value === 1 || performance.now() - t0 > 2.5) break; } return; }
    // замену повреждённому дому собираем в фоне; если её уже ждут — быстрее
    for (const K of this.kinds.values()) {
      if (!K.making && (K.own || K.sites.some((q) => !q.b)) && !K.copies.some((b) => !b.scarred) && this.wanted(K)) K.making = this.make(K); if (!K.making) continue;
      const ms = K.sites.some((q) => q.need >= 1000) ? 10 : K.sites.some((q) => q.need >= 200) ? 6 : g.D.stats.awake > 12 || g.D.queue.length ? 0 : 3; if (ms && spin(K.making, ms)) K.making = null; break; // пока рядом рушится, стройка ждёт
    }
  }

  /** Дома с вывесками. */
  *signed() { yield* this.halls; for (const K of this.kinds.values()) if (K.own) yield* K.copies; }

  /** Целый дом, который не жалко забрать: сперва запасной, потом самый дальний. */
  pick(q) {
    let best = null, far = FREE; for (const b of q.kind.copies) { if (b.scarred) continue; if (!b.site) return b; const s = b.site, d = s.d; if (d > far && !s.aim && (d > 90 || s.want < 1)) { far = d; best = b; } } return best;
  }

  ray(c) {
    const { g } = this, r = g.rpg.ray, d = g.camera.getWorldDirection(g.dir); Object.assign(r.origin, { x: c.x, y: c.y, z: c.z }); Object.assign(r.dir, { x: d.x, y: d.y, z: d.z });
    const h = g.world.castRay(r, 320, true, undefined, undefined, undefined, g.player.body); return h ? this.hulls.get(h.collider.handle) || null : null;
  }

  /** Над трубами завода и частных домов вьётся дым. */
  breathe(dt) {
    if (!(dt > 0)) return; const { fx, camera: cam } = this.g, c = cam.position; this.puff = (this.puff || 0) + dt; if (this.puff < 0.22) return; this.puff = 0;
    for (const b of this.halls) {
      const V = b.vent; if (!V || b.gone || ![...V.el.cells].some((q) => !q.cluster)) continue; const w = V.w ??= b.toWorld(V.p), d = Math.hypot(w[0] - c.x, w[2] - c.z); if (d > (V.big ? 190 : 75) || R1() > (V.big ? 0.8 : 0.45)) continue;
      const g = 0.5 + 0.18 * R1(), k = V.big ? 1 : 0.34; fx.add(w[0] + (R1() - 0.5) * k, w[1], w[2] + (R1() - 0.5) * k, 0.9 + R1() * 0.5, 1.5 * k + 0.5, 0.2 * R1(), { life: 5 + R1() * 4, s0: 0.7 * k, s1: 3.4 * k + R1(), c: [g, g, g * 1.02], a: V.big ? 0.34 : 0.26, drag: 0.35, lift: 0.22, swirl: 0.3 });
    }
  }

  /** Вывески магазинов: лежат на коробе, пропадают вместе с ним. */
  label(b) {
    const Q = this.g.env.quarter, v = this.g.views.get(b); if (!b.signs.length) return;
    v.signs = b.signs.map((s) => { const m = new THREE.Mesh(s.plate ??= Q.plate(s.text, s.bg, s.w, s.h), Q.signMat); m.position.set(...b.toWorld(s.c)); m.quaternion.copy(b.quat); m.userData.d = s.d; m.updateMatrixWorld(); this.g.scene.add(m); return m; });
  }

  /** Вывески под жилыми домами: все одним куском, у каждого участка свои слова. */
  plates() {
    const Q = this.g.env.quarter, P = [], N = [], U = [], I = []; this.tabs = []; const v = [0, 0, 0];
    for (const K of this.kinds.values()) { if (K.own) continue; const S = K.tabs || []; K.sites.forEach((q, k) => { const inv = { ...q.quat, y: -q.quat.y }; S.forEach((s, i) => {
      const [text, bg] = s.alts[(k * 5 + i * 3 + Math.abs(Math.round(q.pos[0]))) % s.alts.length], g = Q.plate(text, bg, s.w, s.h), p = g.attributes.position, uv = g.attributes.uv, n0 = P.length / 3; quatRotate(inv, 0, 0, 1, v); const nn = [...v];
      for (let j = 0; j < 4; j++) { quatRotate(inv, s.c[0] + p.getX(j), s.c[1] + p.getY(j), s.c[2], v); P.push(v[0] + q.pos[0], v[1] + q.pos[1], v[2] + q.pos[2]); N.push(...nn); U.push(uv.getX(j), uv.getY(j)); } I.push(n0, n0 + 2, n0 + 1, n0 + 2, n0 + 3, n0 + 1); this.tabs.push({ q, i, n: n0, off: false });
    }); }); }
    if (!P.length) return; const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); G.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); G.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); G.setIndex(I); this.tabP = Float32Array.from(P); this.tabG = G; this.g.scene.add(new THREE.Mesh(G, Q.signMat));
  }
  /** Короб сорвало — надписи на нём тоже нет; дом отстроили — вернулась. */
  tabsAt() {
    let hit = false; for (const t of this.tabs || []) { const d = t.q.b?.scarred && t.q.b.signs[t.i].d, off = !!(d && (d.gone || d.host)); if (off === t.off) continue; t.off = off; hit = true; const A = this.tabG.attributes.position.array; for (let j = t.n * 3; j < t.n * 3 + 12; j++) A[j] = off ? 0 : this.tabP[j]; } if (hit) this.tabG.attributes.position.needsUpdate = true;
  }

  get busy() { return !!this.job || this.sites.some((q) => !q.b && q.calls.length); }
}
