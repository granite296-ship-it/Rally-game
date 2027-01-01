// Ничего не должно висеть там, где опоры уже нет: ни крошка, ни куски, ни мебель.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-simd-compat';
import { buildPanelka } from '../src/world/panelka.js';
import { DestructionWorld, LIMITS } from '../src/destruction/DestructionWorld.js';
import { Rubble } from '../src/render/rubble.js';
import { LAYERS } from '../src/world/layers.js';

await RAPIER.init();

test('обвал лестницы: ничего не висит в воздухе, завал не подпрыгивает', () => {
  Object.assign(LIMITS, { bodies: 700, awake: 300 });
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.createCollider(RAPIER.ColliderDesc.cuboid(200, 20, 200).setTranslation(0, -20, 0).setFriction(0.9));
  const rubble = new Rubble(new THREE.Scene(), world, RAPIER, { scale: LAYERS.map(() => new THREE.Vector2(1, 1)) }); rubble.setLimit(900, 1200);
  const D = new DestructionWorld(RAPIER, world, { shards: (o) => rubble.burst(o), shatter: (o) => rubble.shatter(o), vacated: (p, r) => rubble.disturb(...p, r) });
  const B = buildPanelka({ type: 'panel', seed: 3 }); D.addBuilding(B);
  const h = 1 / 60; let t = 0, rise = 0; const low = new Map();
  const run = (sec) => { for (let i = 0; i < sec * 60; i++, t += h) {
    world.timestep = h; D.step(); D.afterStep(h); D.update(1e3); rubble.update(h);
    if (t > 7) for (const k of D.clusters) { const y = k.body.translation().y, l = Math.min(low.get(k) ?? 1e9, y); low.set(k, l); rise = Math.max(rise, y - l); }
  } };
  // засыпать лестницу крошкой, потом выбить её
  for (let i = 0; i < 260; i++) rubble.spawn('concrete', 6.3 + Math.random() * 2.7, 3.6 + Math.random() * 1.4, 0.3 + Math.random() * 5, 0, 0, 0, 0.08);
  run(1.5);
  const high = rubble.pools.concrete.items.filter((it) => it.rest && it.p[1] > 0.8).length;
  assert.ok(high > 80, `на лестнице лежит ${high}`);
  for (const P of [[7.7, 1.9, 3.1], [6.6, 2.4, 3.1], [8.8, 1.9, 1], [7.7, 3.2, 5.3], [7.7, 2, 0.6]]) { D.explode(P, [0, -0.7, -0.7]); run(0.3); }
  run(13);
  const ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  const gap = (p, d, self) => { Object.assign(ray.origin, { x: p[0], y: p[1] + 0.02, z: p[2] }); return !world.castRay(ray, d, true, undefined, undefined, undefined, self); };
  // опоры проверяются раз в четверть секунды, а завал ещё осыпается: висит тот, кто остался без опоры и через 0,6 с
  const look = () => { const out = []; for (const P of Object.values(rubble.pools)) for (const it of P.items) if (it?.rest && it.p[1] > it.r + 0.05 && gap(it.p, it.r + 0.14)) out.push(it); return [out, [...D.clusters].filter((k) => k.frozen && k.sup?.some((q) => !D.holds(q, 0.2)))]; };
  const was = look(); run(0.6); const now = look(), [bits, lumps] = now.map((l, i) => l.filter((q) => was[i].includes(q)));
  assert.ok(bits.length <= 1, `висит крошки: ${bits.length}`);
  assert.equal(lumps.length, 0, `висит кусков: ${lumps.length}`);
  const furniture = [...D.props].filter((p) => p.dormant && gap(Object.values(p.body.translation()), 0.3, p.body));
  assert.equal(furniture.length, 0);
  assert.ok(rise < 0.8, `подпрыгнуло на ${rise}`);
  assert.ok(D.stats.awake < 25, `не улеглось: ${D.stats.awake}`);
  // у каждого коллайдера есть живой хозяин: невидимых преград не остаётся
  let ghosts = 0;
  world.forEachCollider((c) => { const o = D.byCollider.get(c.handle); if (c.parent() && (!o || (o.isProp ? !o.alive : o.dead || !o.el.cells.has(o)))) ghosts++; });
  assert.equal(ghosts, 0);
});
