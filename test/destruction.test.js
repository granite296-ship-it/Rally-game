import test from 'node:test';
import assert from 'node:assert/strict';
import RAPIER from '@dimforge/rapier3d-simd-compat';
import { buildPanelka } from '../src/world/panelka.js';
import { DestructionWorld } from '../src/destruction/DestructionWorld.js';
import { voronoiSplit, polyArea, rectWithHoles } from '../src/destruction/poly.js';
import { StressSolver } from '../src/destruction/StressSolver.js';

await RAPIER.init();
const mass = (cells) => [...cells].reduce((s, c) => s + c.mass, 0);

function scene(type) {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.createCollider(RAPIER.ColliderDesc.cuboid(200, 1, 200).setTranslation(0, -1, 0));
  const D = new DestructionWorld(RAPIER, world);
  const B = buildPanelka({ type, seed: 3 });
  D.addBuilding(B);
  const run = (sec) => { for (let i = 0; i < sec * 60; i++) { D.step(); D.afterStep(1 / 60); D.update(1e3); } };
  return { world, D, B, run, total: mass(B.standing()) };
}

test('разбиение Вороного сохраняет площадь', () => {
  const sites = Array.from({ length: 40 }, (_, i) => [(i * 0.618) % 1 * 3, (i * 0.381) % 1 * 2]);
  const parts = voronoiSplit([0, 0, 3, 0, 3, 2, 0, 2], sites);
  assert.ok(Math.abs(parts.reduce((s, p) => s + polyArea(p), 0) - 6) < 1e-6);
});

test('панель с проёмом раскладывается без потерь', () => {
  const r = rectWithHoles(3.2, 2.7, [{ x: 0.8, y: 1, w: 1.6, h: 1.4 }]);
  assert.ok(Math.abs(r.reduce((s, p) => s + polyArea(p), 0) - (3.2 * 2.7 - 1.6 * 1.4)) < 1e-9);
});

for (const type of ['panel', 'brick']) {
  test(`${type}: целый дом стоит с запасом и без висящих деталей`, () => {
    const B = buildPanelka({ type, seed: 3 });
    const comps = B.components(B.standing(), true);
    assert.equal(comps.length, 1);
    assert.ok(comps[0].grounded);
    const g = B.graph(), s = new StressSolver();
    s.build(g.nodes, g.bonds); s.iterate(Infinity);
    assert.ok(Math.max(...s.utilization()) < 0.75);
  });

  test(`${type}: одно попадание делает дыру, но дом не падает`, () => {
    const { D, B, run, total } = scene(type);
    D.explode([8, 2.4, 6.3], [0, 0, -1]);
    run(4);
    const left = mass(B.standing()) / total;
    assert.ok(left > 0.93 && left < 1, `осталось ${left}`);
    assert.ok(D.clusters.size + D.ghosts.length > 5); // и подвижные, и уже улёгшиеся куски
  });
}

test('без первого этажа секция рушится', () => {
  const { D, B, run, total } = scene('panel');
  const kill = B.elements.filter((e) => e.kind === 'wall' && e.lo[1] < 1.2 && e.hi[1] > 1.5 && e.hi[0] < 15);
  for (const el of kill) D.pulverize(B, [...el.cells], null, [0, 0, 0]);
  B.dirty = true;
  run(5);
  assert.ok(mass(B.standing()) / total < 0.75);
});
