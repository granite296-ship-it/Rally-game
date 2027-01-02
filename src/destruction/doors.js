// Двери на петлях. Пока висят — неподвижные тела, угол считаем сами: одна степень свободы, без шарниров движка, поэтому сотня дверей ничего не стоит.
// Волна распахивает их и захлопывает, железные гнёт, из деревянных вышибает филёнки, вплотную срывает с петель. Дальше это обычная вещь, лежит и горит, как мебель.

import { clamp, mulQuat, conj, quatRotate } from '../core/math.js';
import { L } from '../world/layers.js';

const rz = (a) => ({ x: 0, y: 0, z: Math.sin(a / 2), w: Math.cos(a / 2) }), ry = (a) => ({ x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) });

export class Doors {
  constructor(D) { this.D = D; this.live = new Set(); this.near = []; this.t = 0; this.press = 0; }

  add(b, p) { p.door = { ...p.door, sag: 0, goal: null, hp: p.door.iron ? 60 : 30, bolt: p.door.iron ? 14 : 5 }; p.door.frame.leaf = p; (b.doors ??= []).push(p); }
  hung(p) { return p.alive && p.dormant; }

  /** Точка мира в координатах полотна. */
  local(p, w) { const t = p.body.translation(), q = p.body.rotation(); return quatRotate(conj(q), w[0] - t.x, w[1] - t.y, w[2] - t.z, [0, 0, 0]); }
  mid(p) { const t = p.body.translation(), v = quatRotate(p.body.rotation(), ...p.off, [0, 0, 0]); return [t.x + v[0], t.y + v[1], t.z + v[2]]; }

  // ---------------------------------------------------------------- качание
  swing(p, v, goal = null) { const d = p.door; d.goal = goal; d.v += v; this.live.add(p); p.building.scarred = true; }
  pose(p) {
    const d = p.door; p.yaw = d.base + d.sgn * d.a; let q = mulQuat(p.building.quat, ry(p.yaw)); if (d.sag) q = mulQuat(q, rz(d.sag)); p.body.setRotation(q, false); this.D.hooks.propSwung(p);
  }
  step(h) {
    for (const p of this.live) {
      const d = p.door; if (!this.hung(p)) { this.live.delete(p); continue; }
      if (d.goal != null) {
        const e = d.goal - d.a; d.v = clamp(e * 4.5, -3.2, 3.2) + Math.sign(e) * 0.3;
        if (Math.abs(e) < Math.abs(d.v) * h + 0.004) { d.a = d.goal; d.v = 0; d.goal = null; if (!d.a) this.D.hooks.door('shut', this.mid(p), d.iron, 0.5); }
      } else { d.v *= Math.exp(-h * 1.3); if (d.kind === 'street' && d.a > 0) d.v -= 1.4 * h; } // на подъездной — доводчик
      d.a += d.v * h;
      if (d.a < 0) { const k = -d.v; d.a = 0; if (k > 0.4) this.D.hooks.door(k > 3 ? 'slam' : 'shut', this.mid(p), d.iron, clamp(k / 6, 0.2, 1)); if (k > (d.iron ? 13 : 8)) { this.tear(p, null, k * 0.5); continue; } d.v = k > 1.5 ? k * 0.18 : 0; }
      else if (d.a > d.max) { const k = d.v; d.a = d.max; if (k > 2) this.D.hooks.door('slam', this.mid(p), d.iron, clamp(k / 7, 0.2, 1)); if (k > 6 && !this.crackHinge(p)) continue; d.v = -k * 0.25; }
      this.pose(p); if (d.goal == null && Math.abs(d.v) < 0.05 && (d.kind !== 'street' || d.a < 0.01 || d.a >= d.max)) { d.v = 0; this.live.delete(p); this.D.hooks.propStill(p); }
    }
  }
  /** Вылетела петля: дверь перекосилась. Вторая — упала. false — упала. */
  crackHinge(p) { const d = p.door; if (--d.hinges > 0) { d.sag = (this.D.rng() < 0.5 ? -1 : 1) * (0.03 + 0.05 * this.D.rng()); return true; } this.tear(p, null, Math.abs(d.v) * 0.4); return false; }

  /** Сорвать с петель. P — откуда толкнуло, v — с какой скоростью. */
  tear(p, P, v = 0) {
    if (!this.hung(p)) return; const { D } = this, c = this.mid(p), w = [0, 0, 0]; this.live.delete(p);
    if (P) { const x = c[0] - P[0], y = c[1] - P[1], z = c[2] - P[2], l = Math.max(0.5, Math.hypot(x, y, z)); w[0] = (x / l) * v; w[1] = (y / l) * v * 0.5 + v * 0.15; w[2] = (z / l) * v; }
    else { const n = quatRotate(p.body.rotation(), 0, 0, 1, [0, 0, 0]), s = -Math.sign(p.door.v * p.door.sgn) || 1; w[0] = n[0] * s * v; w[2] = n[2] * s * v; }
    D.rouse(p); p.body.setLinvel({ x: w[0], y: w[1], z: w[2] }, true); const r = () => (D.rng() - 0.5) * (1 + v * 0.7); p.body.setAngvel({ x: r(), y: r(), z: r() }, true); p.hit = D.time; D.hooks.door('slam', c, p.door.iron, clamp(v / 8, 0.25, 1));
  }
  /** Стены вокруг петель больше нет. */
  unhinge(p) { if (this.hung(p)) this.tear(p, null, 0.6 * this.D.rng()); }

  // ---------------------------------------------------------------- удары
  /** Вмятина в железе: глубина со знаком вдоль z полотна. */
  dent(p, x, y, depth, r) { const A = (p.dents ??= []); A.push([clamp(x, 0.1, p.door.w - 0.1), clamp(y, 0.15, p.door.h - 0.15), depth, r]); if (A.length > 7) A.shift(); p.worn = true; }
  /** Вышибить детали с меткой tag: стёкла или филёнки. На месте филёнки остаются щепки. */
  knock(p, tag, chance, P, power = 0.6) {
    const keep = [], out = [], { rng } = this.D, by = new Map();
    for (const q of p.boxes) { if (q[10] !== tag) { keep.push(q); continue; } const id = `${q[0].toFixed(2)},${q[1].toFixed(2)}`; if (!by.has(id)) by.set(id, rng() < chance); (by.get(id) ? out : keep).push(q); }
    if (!out.length) return 0;
    if (tag === 'p' && !p.door.iron) for (const q of out) { if (q[5] > 0.0121) continue; for (const s of [-1, 1]) for (let i = 0, n = 5; i < n; i++) { const w = q[3] / n, h = q[4] * (0.04 + 0.34 * rng() ** 2); if (rng() < 0.3) continue; keep.push([q[0] - q[3] / 2 + (i + 0.5) * w, q[1] + s * (q[4] / 2 - h / 2), 0, w * 0.92, h, 0.011, L.WOOD, 0xe2c08c, 0, 0, 0, [0, (rng() - 0.5) * 0.35]]); } } // торчащая щепа
    p.boxes = keep; p.worn = true; const t = p.body.translation(), R = p.body.rotation();
    if (tag === 'g') this.D.hooks.shards({ pos: this.mid(p), vel: [0, 0.4, 0], spread: 0.3, count: Math.min(40, out.length * 7), kind: 'glass', size: 0.05, fan: 2 });
    else this.D.hooks.shatter({ boxes: out, at: (v, o) => { quatRotate(R, v[0], v[1], v[2], o); o[0] += t.x; o[1] += t.y; o[2] += t.z; return o; }, q: R, from: P, power, char: p.char || 0 });
    return out.length;
  }
  changed(p) { if (p.worn && p.alive) { p.worn = false; this.D.hooks.propAdded(p); if (this.hung(p)) this.D.hooks.propSwung(p); } }

  /** Ударная волна. E — сила у двери: 0,1 — толкнуло, 0,5 — вышибает филёнки, больше единицы — срывает. */
  blast(p, P, E) {
    if (!p.alive || E < 0.03) return; const { D } = this, d = p.door, q = this.local(p, P), s = Math.sign(q[2]) || 1, x = q[0], y = q[1];
    if (d.iron) { if (E > 0.28) { this.dent(p, x + (D.rng() - 0.5) * 0.3, y + (D.rng() - 0.5) * 0.4, -s * clamp(0.05 * E + 0.02, 0.02, 0.2), clamp(0.45 + 0.25 * E, 0.4, 0.9)); if (E > 0.8) this.dent(p, d.w * D.rng(), d.h * D.rng(), -s * 0.05 * E ** 0.5, 0.4); } if (E > 0.1) this.knock(p, 'g', 1, P); }
    else {
      if (E > 0.85) { D.removeProp(p, true, { from: P, power: clamp(E, 0.6, 1.8) }); return; }
      if (E > 0.05) this.knock(p, 'g', clamp(E * 6, 0.3, 1), P); if (E > 0.26) this.knock(p, 'p', clamp(E * 1.6, 0.35, 1), P, 0.5 + E);
    }
    this.changed(p); if (!p.dormant) { D.shove(p.body, p.m, P, clamp(8 * E, 0, 14)); return; }
    if (E > (d.iron ? 1.05 : 0.62)) { this.tear(p, P, clamp(7 * E, 3, 15)); return; }
    if (d.lock && E > (d.iron ? 0.55 : 0.2)) d.lock = false;
    const v = d.sgn * s * E * 14; if (d.lock && d.a < 0.02) { if (E > 0.08) D.hooks.door('shut', this.mid(p), d.iron, 0.3); return; }
    if (v < 0 && d.a < 0.05) { if (E > 0.42) this.tear(p, P, 5 * E); return; } // волна прижала к коробке: или стерпела, или вынесло вместе с притвором
    if (E > 0.35 && D.rng() < E) { if (!this.crackHinge(p)) return; } this.swing(p, v);
  }

  /** Пуля или осколок: сквозная дыра точно там, куда попало. Возвращает, чем закончилось: 'lock' — отстрелен замок. */
  shot(p, P, dir, dmg, size = 0) {
    if (!p.alive) return null; const { D } = this, d = p.door, [x, y] = this.local(p, P), r = size || (d.iron ? 0.006 : 0.008) + Math.min(0.03, 0.0035 * dmg);
    for (let i = p.boxes.length - 1; i >= 0; i--) { const q = p.boxes[i]; if (q[10] === 'g' && Math.abs(x - q[0]) < q[3] / 2 && Math.abs(y - q[1]) < q[4] / 2) { p.boxes.splice(i, 1); p.worn = true; D.hooks.shards({ pos: P, vel: dir.map((v) => v * 2), spread: 0.12, count: 12, kind: 'glass', size: 0.045, fan: 1.6 }); this.changed(p); return null; } }
    const M = (p.marks ??= []); if (M.length < 60 && x > 0.01 && x < d.w - 0.01 && y > 0.01 && y < d.h - 0.01) { M.push([x, y, r, (D.rng() * 1e6) | 0, d.t, d.iron]); p.worn = true; }
    let res = null; d.hp -= dmg; if (d.lock && Math.abs(x - d.w + 0.075) < 0.13 && y > 0.8 && y < 1.4 && (d.bolt -= dmg * 2) <= 0) { d.lock = false; res = 'lock'; if (this.hung(p)) this.swing(p, 1.1); }
    if (!d.iron && d.hp < 18 && dmg > 0 && D.rng() < 0.25) this.knock(p, 'p', 0.5, [P[0] - dir[0], P[1] - dir[1], P[2] - dir[2]], 0.6);
    this.changed(p); if (!d.iron && d.hp <= 0) D.removeProp(p, true, { from: [P[0] - dir[0], P[1], P[2] - dir[2]], power: 0.7 });
    else if (this.hung(p) && !d.lock && d.a > 0.05) { const n = quatRotate(p.body.rotation(), 0, 0, 1, [0, 0, 0]), k = -(n[0] * dir[0] + n[2] * dir[2]); this.swing(p, d.sgn * k * dmg * 0.12); }
    return res;
  }

  // ---------------------------------------------------------------- игрок
  /** Дверь, до которой можно дотянуться: та, на которую смотрят. */
  reach(pos, dir, r = 1.9) {
    let best = null, m = 0.35; for (const p of this.close(pos)) { const c = this.mid(p), x = c[0] - pos[0], y = c[1] - pos[1], z = c[2] - pos[2], l = Math.hypot(x, z); if (l > r || Math.abs(y) > 1.6) continue; const k = (x * dir[0] + z * dir[2]) / Math.max(0.3, l) - l * 0.2; if (k > m) { m = k; best = p; } } return best;
  }
  /** Двери вокруг: список обновляем изредка. */
  close(pos) {
    const o = this.from; if (this.t <= 0 || !o || Math.hypot(pos[0] - o[0], pos[1] - o[1], pos[2] - o[2]) > 1) { this.t = 20; this.from = [...pos]; this.near = []; for (const b of this.D.buildings) if (b.doors && b.gap(pos) < 3) for (const p of b.doors) { if (!this.hung(p)) continue; const t = p.at; if (Math.abs(t.x - pos[0]) < 3.2 && Math.abs(t.z - pos[2]) < 3.2 && Math.abs(t.y + 1 - pos[1]) < 2.5) this.near.push(p); } } else this.t--;
    return this.near = this.near.filter((p) => this.hung(p));
  }
  /** Открыть или закрыть. Запертую — только выбить, отстрелить замок или взорвать. */
  use(p) { const d = p.door; if (d.lock) { this.D.hooks.door('lock', this.mid(p), d.iron, 0.5); return 'lock'; } const open = d.goal != null ? d.goal > 0 : d.a > 0.3; d.v = 0; this.swing(p, 0, open ? 0 : d.max * 0.96); this.D.hooks.door('open', this.mid(p), d.iron, 0.4); return open ? 'shut' : 'open'; }

  /** Игрок идёт в дверь — она открывается сама. Пока движется, сквозь неё можно пройти, иначе зажало бы. 'lock' — упёрся в запертую. */
  walk(pos, vel, dt) {
    let hit = false, res = null; const sp = Math.hypot(vel.x, vel.z);
    for (const p of this.close([pos.x, pos.y + 0.9, pos.z])) {
      const d = p.door, q = this.local(p, [pos.x, pos.y + 0.9, pos.z]), in1 = q[1] > -0.4 && q[1] < d.h + 0.5 && q[0] > -0.15 && q[0] < d.w + 0.28; d.soft = in1 && Math.abs(q[2]) < 0.5 && (this.live.has(p) || (d.soft && Math.abs(q[2]) < 0.33));
      if (!in1 || d.soft || Math.abs(q[2]) > 0.36 || q[0] < 0.05 || sp < 0.8) continue; const n = quatRotate(p.body.rotation(), 0, 0, 1, [0, 0, 0]), s = Math.sign(q[2]), into = -s * (vel.x * n[0] + vel.z * n[2]); if (into < 0.55 * sp) continue;
      hit = true; this.press += dt; if (d.lock) { if (!d.iron && sp > 5) { d.lock = false; d.hinges = 1; this.knock(p, 'p', 0.5, [pos.x, pos.y + 1, pos.z], 0.5); this.changed(p); this.swing(p, d.sgn * s * 9); d.soft = true; } else if (this.press > 0.35) { this.press = -1.5; this.D.hooks.door('lock', this.mid(p), d.iron, 0.4); res = 'lock'; } continue; }
      if (this.press < 0.06) continue; this.press = 0; const push = d.sgn * s > 0; d.soft = true; if (sp > 5 && push) this.swing(p, 6.5); else { const g = push || d.a < 0.3 ? d.max * 0.96 : 0; if (Math.abs(g - d.a) < 0.05) { d.soft = false; continue; } this.swing(p, 0, g); } this.D.hooks.door('open', this.mid(p), d.iron, sp > 5 ? 0.8 : 0.35);
    }
    if (!hit) this.press = this.press < 0 ? Math.min(0, this.press + dt) : 0; return res;
  }
}
