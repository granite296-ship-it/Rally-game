// Быт в квартирах: двери открываются рукой, свет включается выключателем, пока цела проводка, в луче из окна кружит пыль.

import * as THREE from 'three';
import { clamp } from './core/math.js';
import { LAMP, SHARE } from './render/mood.js';
import { SW } from './render/BuildingView.js';
import { Motes } from './render/motes.js';

const fr = (x) => x - Math.floor(x);
/** Та же случайность, что в шейдере дома: по ней вечером решается, в какой комнате горит свет. */
const h2 = (x, y) => { let a = fr(x * 0.1031), b = fr(y * 0.1031), c = a; const d = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33); a += d; b += d; c += d; return fr((a + b) * c); };
const SAY = { open: 'Открыть дверь', shut: 'Закрыть дверь', lock: 'Заперто', on: 'Включить свет', off: 'Выключить свет', dead: 'Света нет' };

export class Home {
  constructor(g) { this.g = g; this.t = 0; this.goal = null; this.label = ''; this.e = new THREE.Vector3(); this.d = new THREE.Vector3(); this.motes = new Motes(g.scene); }

  /** Что под рукой: дверь или выключатель, на который смотрят. */
  seek() {
    const { g } = this, P = g.player; if (P.ride || P.fly || g.drone.on || g.bag) return null; const e = g.camera.getWorldPosition(this.e), d = g.camera.getWorldDirection(this.d), eye = [e.x, e.y, e.z]; let best = null, m = 0.93;
    for (const b of g.D.buildings) {
      if (!b.switches || b.gap(eye) > 1) continue; const q = b.toRest(eye);
      for (const s of b.switches) { if (s.d.gone) continue; const x = s.p[0] - q[0], y = s.p[1] - q[1], z = s.p[2] - q[2], l = Math.hypot(x, y, z); if (l > 1.7) continue; const w = b.toWorld(s.p), k = ((w[0] - eye[0]) * d.x + (w[1] - eye[1]) * d.y + (w[2] - eye[2]) * d.z) / Math.max(0.1, l) + (l < 0.7 ? 0.05 : 0); if (k > m) { m = k; best = { b, s }; } }
    }
    if (best) return best; const h = Math.hypot(d.x, d.z) || 1, p = g.D.doors.reach([e.x, P.pos.y + 1, e.z], [d.x / h, 0, d.z / h]); return p ? { door: p } : null;
  }

  // ---------------------------------------------------------------- свет
  state(b, key) { const v = g0(this.g, b); if (!v) return 0; const i = at(b, key), k = v.sw[i]; if (k > 200) return 1; if (k > 90) return 0; if (LAMP.value <= 0) return 0; const [c, side, f] = key; return h2(c + (b.brick ? 50 : 0) + side * 17, f * 7 + 3) >= 1 - SHARE.value ? 1 : 0; }
  set(b, key, on) { const v = g0(this.g, b); if (!v) return; v.sw[at(b, key)] = on ? 255 : 128; v.swTex.needsUpdate = true; v.lit = true; }
  dead(b, key) { return !!b.cut?.has(key.join()); }
  /** Провод перебит: комната больше не светится и не включается. */
  cut(b, key) { const k = key.join(); if ((b.cut ??= new Set()).has(k)) return; b.cut.add(k); this.set(b, key, false); }
  /** Сломалось что-то электрическое. */
  broke(d, b) {
    if (!d.room || !b) return; if (d.name === 'panel') { const [s, , f] = d.room; for (let c = 0; c < 5; c++) for (const q of [0, 1]) this.cut(b, [s * 5 + c, q, f]); return; } // щиток на площадке: без света весь этаж подъезда
    if (d.name === 'lamp' || d.name === 'switch' || Math.random() < 0.55) this.cut(b, d.room);
  }

  /** Нажали «действие». false — под рукой ничего нет. */
  use() {
    const o = this.goal = this.seek(), { g } = this; if (!o) return false; this.t = 0;
    if (o.door) { if (g.D.doors.use(o.door) === 'lock') g.hud.hint('Заперто. Выстрели в замок, выбей с разбега или взорви', 2.6); return true; }
    g.audio.flick?.(); if (this.dead(o.b, o.s.key)) { g.hud.hint('Щёлк — и ничего: проводка перебита', 2); return true; } this.set(o.b, o.s.key, !this.state(o.b, o.s.key)); return true;
  }

  update(dt) {
    const { g } = this; if ((this.t -= dt) <= 0) { this.t = 0.15; const o = this.goal = this.seek(); let k = ''; if (o?.door) { const d = o.door.door; k = d.lock ? 'lock' : (d.goal != null ? d.goal > 0 : d.a > 0.3) ? 'shut' : 'open'; } else if (o) k = this.dead(o.b, o.s.key) ? 'dead' : this.state(o.b, o.s.key) ? 'off' : 'on'; this.label = SAY[k] || ''; }
    this.motes.update(g, dt);
  }
}
const g0 = (g, b) => g.views.get(b), at = (b, [c, side, f]) => clamp(c, 0, SW[0] / 2 - 1) + side * (SW[0] / 2) + clamp(f, 0, SW[1] - 1) * SW[0];
