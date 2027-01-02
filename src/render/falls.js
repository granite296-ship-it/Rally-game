// Падающие стены обвала. Панель, перекрытие или шкаф летят той самой моделью, которая уже лежит в видеопамяти: каждый кадр меняется
// только матрица. Долетев до кучи, предмет уходит в неё, а на его месте встаёт пыль и крошка.

import * as THREE from 'three';

const P = new THREE.Vector3(), Q = new THREE.Quaternion(), M = new THREE.Matrix4(), T = new THREE.Matrix4(), ONE = new THREE.Vector3(1, 1, 1), AX = new THREE.Vector3();
const R1 = Math.random, rr = (a, b) => a + (b - a) * R1(), G = 8.2; // чуть меньше настоящего: этажи падают друг на друга, а не в пустоту

export class Falls {
  /** top(x, z) — верх кучи; onLand({ p, v, prop }) — долетело. */
  constructor({ views, top, onLand }) { Object.assign(this, { views, top, onLand }); this.list = []; }

  add({ obj, b, pos, v, prop = false, near = false }) {
    const view = this.views.get(b), got = view?.take(obj); if (!got) return; const s = prop ? 0.35 : 1, big = prop ? 0.5 : Math.max(obj.w, obj.h) / 2;
    const a = Math.hypot(v[0], v[2]), ax = a > 0.4 ? [v[2] / a, rr(-0.25, 0.25), -v[0] / a] : [rr(-1, 1), rr(-0.3, 0.3), rr(-1, 1)], l = Math.hypot(...ax) || 1;
    this.list.push({ view, h: got.h, base: got.m, x: pos[0], y: pos[1], z: pos[2], vx: v[0], vy: v[1], vz: v[2], ax: ax[0] / l, ay: ax[1] / l, az: ax[2] / l, w: rr(0.15, 1.1) * (near ? 2.4 : 1), t: 0, big, sink: 0, keep: s, prop, obj });
  }

  update(dt) {
    const L = this.list; if (!L.length || !(dt > 0)) return false; let n = 0;
    for (const f of L) {
      f.t += dt; if (f.sink) { f.sink += dt; f.w *= 0.9; f.vy = -f.big * 2.6; } else f.vy -= G * dt; const a = f.ang = (f.ang || 0) + f.w * dt; f.dx = (f.dx || 0) + f.vx * dt; f.dy = (f.dy || 0) + f.vy * dt; f.dz = (f.dz || 0) + f.vz * dt;
      const y = f.y + f.dy; if (!f.sink) { const g = this.top(f.x + f.dx, f.z + f.dz); if (y < g + 0.25 + f.big * 0.35) { f.sink = 1e-3; f.vx = f.vz = 0; this.onLand({ p: [f.x + f.dx, g, f.z + f.dz], v: Math.max(0, -f.vy), prop: f.prop, big: f.big, obj: f.obj }); } }
      if (f.sink > 0.4 || f.t > 9 || f.view.gone) { if (!f.view.gone) f.view.batch.drop(f.h); continue; }
      L[n++] = f; M.makeTranslation(-f.x, -f.y, -f.z).multiply(f.base); T.compose(P.set(f.x + f.dx, y, f.z + f.dz), Q.setFromAxisAngle(AX.set(f.ax, f.ay, f.az), a), ONE); f.view.batch.matrix(f.h, T.multiply(M));
    }
    L.length = n; return true;
  }
  clear() { for (const f of this.list) if (!f.view.gone) f.view.batch.drop(f.h); this.list.length = 0; }
}
