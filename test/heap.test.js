import test from 'node:test';
import assert from 'node:assert/strict';
import RAPIER from '@dimforge/rapier3d-simd-compat';
import { buildPanelka } from '../src/world/panelka.js';
import { DestructionWorld } from '../src/destruction/DestructionWorld.js';
import { Heap } from '../src/world/heap.js';

await RAPIER.init();
const W = 101, H = 101, CELLS = 25, STEP = 0.32, grid = { W, H, CELLS, STEP, X0: -16, Z0: -16, TX: 4, TZ: 4 };
function scene() {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 }); world.createCollider(RAPIER.ColliderDesc.cuboid(200, 1, 200).setTranslation(0, -1, 0));
  const D = new DestructionWorld(RAPIER, world), land = { grid, h: new Float32Array(W * H), hard: new Uint8Array(W * H), build() {}, touched: false }, heap = new Heap(land, { world, R: RAPIER, D });
  const volume = () => { let v = 0; for (const t of heap.tiles.values()) for (const a of t.a) v += a; return v * STEP * STEP; };
  const settle = (n = 4000) => { for (let i = 0; i < n && (heap.hot.size || heap.air.length); i++) heap.update(1 / 60, 50); };
  return { world, D, land, heap, volume, settle };
}

test('насыпь: объём не теряется, склон не круче осыпи', () => {
  const { heap, volume, settle, land, world } = scene(); world.step(); for (let i = 0; i < 40; i++) heap.pour(0.3 * Math.sin(i), 0.3 * Math.cos(i), 0.5, i % 2); settle();
  assert.ok(Math.abs(volume() - 20) < 0.05, `объём ${volume()}`); let top = 0, steep = 0, n = 0;
  for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) { const o = j * W + i, a = heap.top(o); top = Math.max(top, a); if (heap.amount(o) < 0.05) continue; n++; for (const d of [1, -1, W, -W]) if ((a - heap.top(o + d)) / STEP > 1.05) steep++; }
  assert.ok(top > 1 && top < 3.2, `высота ${top}`); assert.ok(steep < n * 0.03, `крутых ${steep} из ${n}`); assert.ok(land.touched); const mid = heap.brick(50 * W + 50); assert.ok(mid > 0.3 && mid < 0.7, `кирпича ${mid}`);
});

test('насыпь держит стена, в пролом она проходит', () => {
  const run = (gap) => { const { heap, world, land, settle, D } = scene(), add = (z, hz) => { const c = world.createCollider(RAPIER.ColliderDesc.cuboid(0.12, 3, hz).setTranslation(2.08, 3, z)); D.byCollider.set(c.handle, { el: { kind: 'wall' } }); };
    if (gap) { add(-9, 8); add(9, 8); } else add(0, 17); world.step(); for (let j = 0; j < H; j++) for (let i = 50; i < W; i++) land.hard[j * W + i] = 1; for (let i = 0; i < 60; i++) heap.pour(0.9, 0, 0.5); settle();
    let past = 0; for (let j = 0; j < H; j++) for (let i = 58; i < W; i++) past += heap.amount(j * W + i) * STEP * STEP; return past; };
  const shut = run(false), open = run(true); assert.ok(shut < 0.05, `сквозь целую стену прошло ${shut}`); assert.ok(open > 0.5, `в пролом прошло ${open}`);
});

test('после обвала ничто не висит в воздухе и нет обломков без столкновений', () => {
  const { world, D } = scene(), B = buildPanelka({ type: 'panel', seed: 3, floors: 5, sections: 1 }); D.addBuilding(B);
  const step = (n) => { for (let i = 0; i < n; i++) { D.step(); D.afterStep(1 / 60); D.update(1e3); } }; D.bomb([4.9, 7, 1], [0, -1, 0], { core: 3.6, R: 5.4, panels: 9, push: 5 }); D.wave([4.9, 7, 1], [0, -1, 0], 12, 2, null, 3.6); step(60 * 9);
  let ghosts = 0, bare = 0; for (const k of D.ghosts) { if (k.vol < 0.004) continue; ghosts++; if (!k.stub || !D.byCollider.get(k.stub.handle)) bare++; } assert.ok(ghosts > 10, `осевших кусков ${ghosts}`); assert.ok(bare <= ghosts * 0.02, `без столкновений ${bare} из ${ghosts}`);
  // опора: под каждым лежащим куском в полуметре должно что-то быть, и цепочка опор доходит до земли или дома
  const all = [...D.clusters].filter((k) => k.frozen).concat(D.ghosts), ok = new Set(), deep = (k, seen = new Set()) => { if (!k.sup?.length || ok.has(k)) return true; if (seen.has(k)) return false; seen.add(k); for (const s of k.sup) { const c = s.o?.cluster; if (!c || (!c.ghost && !c.frozen) || deep(c, seen)) { ok.add(k); return true; } } return false; };
  const air = all.filter((k) => !deep(k)); assert.ok(air.length <= 2, `висят ${air.length} из ${all.length}`);
  // два куска держат только друг друга: оба должны упасть
  const [a, b] = all.filter((k) => k.ghost); a.sup = [{ o: { cluster: b } }]; b.sup = [{ o: { cluster: a } }]; D.ashore(); assert.ok(!a.ghost && !b.ghost, 'круговая опора осталась');
  D.reset(); assert.equal([...D.byCollider.values()].filter((q) => q.cluster && !q.el).length, 0);
});
