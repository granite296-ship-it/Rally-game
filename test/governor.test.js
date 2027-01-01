import test from 'node:test';
import assert from 'node:assert/strict';
import { Governor } from '../src/governor.js';

/** Телефон с экраном 120 Гц: gpu — сколько видеочип рисует полный кадр, fixed — часть, не зависящая от чёткости. Возвращает среднее за последние секунды. */
function run(g, sec, target, { gpu, fixed = 1.5, cpu }) {
  let t = 0, n = 0, s = 0, e = 0, f = 0;
  while (t < sec) { const c = cpu * [1, 0.88, 0.78, 0.7][g.ease], work = Math.max(c, fixed + gpu * g.scale ** 2), raw = Math.max(1000 / 120, work) + Math.random() * 0.3; g.update(raw, c, target); t += raw / 1000; if (t > sec * 0.6) { n++; s += g.scale; e += g.ease; f += raw; } }
  return { scale: s / n, ease: e / n, fps: (1000 * n) / f };
}

test('после взрыва чёткость возвращается', () => {
  const g = new Governor(); run(g, 6, 60, { gpu: 30, cpu: 9 }); assert.ok(g.step > 1);
  const q = run(g, 40, 60, { gpu: 7, cpu: 4 }); assert.ok(q.scale > 0.97, `чёткость ${q.scale}`); assert.equal(g.ease, 0);
});
test('чёткость не режется, когда не успевает процессор', () => {
  const g = new Governor(), q = run(g, 12, 60, { gpu: 5, cpu: 24 }); assert.ok(q.scale > 0.9, `чёткость ${q.scale}`); assert.ok(g.ease === 3);
});
test('ради 120 кадров картинка не превращается в кашу', () => {
  const g = new Governor(), q = run(g, 30, 120, { gpu: 13, cpu: 5 }); assert.ok(q.scale > 0.78, `чёткость ${q.scale}`); assert.ok(q.fps > 75, `к/с ${q.fps}`); assert.ok(q.ease <= 1.01);
  run(g, 5, 120, { gpu: 40, cpu: 16 }); const r = run(g, 40, 120, { gpu: 6, cpu: 4.4 }); assert.ok(r.scale > 0.95 && r.ease < 0.1, `после бури: ${r.scale} и облегчение ${r.ease}`);
});
test('шестьдесят держатся и на слабом видеочипе', () => {
  const g = new Governor(), q = run(g, 40, 60, { gpu: 26, cpu: 8 }); assert.ok(q.fps > 57, `к/с ${q.fps}`); assert.ok(q.scale > 0.6 && q.scale < 0.85);
});
