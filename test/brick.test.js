import test from 'node:test';
import assert from 'node:assert/strict';
import { planPanelka } from '../src/world/panelka.js';
import { elementMesh, clusterMesh } from '../src/destruction/geometry.js';
import { L } from '../src/world/layers.js';

const house = () => { const g = planPanelka({ type: 'brick', seed: 11, name: '', sections: 1, floors: 3, pos: [0, 0, 0], yaw: 0 }); for (;;) { const s = g.next(); if (s.done) return s.value; } };

/** Сумма площадей с нормалями (у замкнутой поверхности ноль), объём и общая площадь. */
function closed(m) {
  const P = m.position, s = [0, 0, 0]; let vol = 0, area = 0;
  for (let i = 0; i < m.count * 3; i += 9) {
    const a = [P[i], P[i + 1], P[i + 2]], b = [P[i + 3] - a[0], P[i + 4] - a[1], P[i + 5] - a[2]], c = [P[i + 6] - a[0], P[i + 7] - a[1], P[i + 8] - a[2]];
    const n = [b[1] * c[2] - b[2] * c[1], b[2] * c[0] - b[0] * c[2], b[0] * c[1] - b[1] * c[0]]; for (let k = 0; k < 3; k++) s[k] += n[k] / 2; area += Math.hypot(...n) / 2; vol += (a[0] * n[0] + a[1] * n[1] + a[2] * n[2]) / 6;
  }
  return { gap: Math.hypot(...s), vol, area };
}

/** Луч снаружи должен упереться в лицевую сторону; первой попалась изнанка — в стене щель. */
function leaks(m, el, rng, n0 = 400) {
  const P = m.position, T = m.count / 3, R = Math.hypot(el.w, el.h); let bad = 0;
  for (let q = 0; q < n0; q++) {
    const a = el.toRest(el.w * rng(), el.h * rng(), (rng() - 0.5) * el.t), d = [rng() - 0.5, rng() - 0.5, rng() - 0.5], n = Math.hypot(...d), o = a.map((v, i) => v - (d[i] / n) * R * 1.5); let best = 1e9, face = 1;
    for (let t = 0; t < T; t++) {
      const i = t * 9, e1 = [P[i + 3] - P[i], P[i + 4] - P[i + 1], P[i + 5] - P[i + 2]], e2 = [P[i + 6] - P[i], P[i + 7] - P[i + 1], P[i + 8] - P[i + 2]], D = d, h = [D[1] * e2[2] - D[2] * e2[1], D[2] * e2[0] - D[0] * e2[2], D[0] * e2[1] - D[1] * e2[0]], det = e1[0] * h[0] + e1[1] * h[1] + e1[2] * h[2]; if (Math.abs(det) < 1e-9) continue;
      const s = [o[0] - P[i], o[1] - P[i + 1], o[2] - P[i + 2]], u = (s[0] * h[0] + s[1] * h[1] + s[2] * h[2]) / det; if (u < 0 || u > 1) continue; const k = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]], v = (D[0] * k[0] + D[1] * k[1] + D[2] * k[2]) / det; if (v < 0 || u + v > 1) continue;
      const r = (e2[0] * k[0] + e2[1] * k[1] + e2[2] * k[2]) / det; if (r > 0 && (r < best - 1e-6 || (r < best + 1e-6 && det > 0))) { best = r; face = det; }
    }
    if (best < 1e9 && face < 0) bad++;
  }
  return bad;
}

test('кладка режется на блоки по несколько кирпичей, объём сохраняется', () => {
  const b = house(), el = b.elements.find((e) => e.bond && e.front === L.SILICATE && e.w > 2.5 && e.holes.length), v0 = [...el.cells].reduce((s, c) => s + c.vol, 0);
  const res = b.fracture(el, [...el.cells], el.w * 0.3, 0.6, { hole: 0.8, reach: 1.7, fine: 0.28, coarse: 1.3 });
  assert.ok(res.fresh.length > 15, `кусков ${res.fresh.length}`); assert.ok(res.hole.length > 4);
  assert.ok(Math.abs([...el.cells].reduce((s, c) => s + c.vol, 0) - v0) < 0.01 * v0);
  const A = res.hole.map((c) => c.area).sort((p, q) => p - q), mid = A[A.length >> 1]; assert.ok(mid > 0.03 && mid < 0.16, `средний блок ${mid}`);
});

test('битая кладка без дыр в модели: и стена с проломом, и каждый отлетевший блок', () => {
  const b = house(); let walls = 0, bad = 0, rays = 0, pieces = 0, tris = 0, holes = 0, shots = 0, low = 9, lost = 0, was = 0;
  for (const el of b.elements) {
    if (!el.bond || walls > 24 || b.rng() < 0.4) continue; walls++;
    const res = b.fracture(el, [...el.cells], el.w * b.rng(), el.h * b.rng(), { hole: 0.7, reach: 1.6, fine: 0.28, coarse: 1.2 }); el.decor.length = 0;
    const gone = res.hole.flatMap((c) => b.slice(c));
    for (const c of gone.slice(0, 40)) {
      const k = { cells: new Set([c]), decor: [], origin: c.pos }; c.cluster = k; const m = clusterMesh(k), q = closed(m); pieces++; tris += m.count / 3;
      low = Math.min(low, q.vol / c.vol); lost += q.vol; was += c.vol; assert.ok(q.vol > c.vol * 0.12 && q.vol < c.vol * 1.2 + 0.0015, `обломок: объём ${q.vol.toFixed(4)} вместо ${c.vol.toFixed(4)}`); // края выбиты, поэтому меньше, но не пусто
      if (pieces % 6 === 0) { holes += leaks(m, { w: 0.6, h: 0.6, t: 0.2, toRest: (x, y, z) => [x - 0.3, y - 0.3, z] }, b.rng, 120); shots += 120; }
    }
    bad += leaks(elementMesh(el), el, b.rng); rays += 400;
  }
  console.log(`обломков ${pieces}, треугольников на каждый ${(tris / pieces).toFixed(0)}, объём ${(lost / was).toFixed(2)}, худший ${low.toFixed(2)}, щели ${holes}/${shots}`);
  assert.ok(pieces > 60 && holes <= shots * 0.004, `обломки: лучей внутрь ${holes} из ${shots}`); assert.ok(tris / pieces < 420, `треугольников на обломок ${tris / pieces}`);
  assert.ok(walls > 10); assert.ok(bad < rays * 0.002, `лучей внутрь стены ${bad} из ${rays}`);
});
