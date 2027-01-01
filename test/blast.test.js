// Сила боеприпасов: граната стену не выносит, один выстрел оставляет дыру, а не обваливает фасад.
import test from 'node:test';
import assert from 'node:assert/strict';
import RAPIER from '@dimforge/rapier3d-simd-compat';
import { buildPanelka } from '../src/world/panelka.js';
import { buildCivic } from '../src/world/civic.js';
import { DestructionWorld } from '../src/destruction/DestructionWorld.js';
import { BLAST, scaled } from '../src/blast.js';
import { RAYON } from '../src/world/maps/rayon.js';

await RAPIER.init();
const rest = (el) => [...el.cells].reduce((s, c) => s + (c.cluster ? 0 : c.vol), 0);

function yard(type, floors, low = null) {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 }); world.createCollider(RAPIER.ColliderDesc.cuboid(200, 1, 200).setTranslation(0, -1, 0));
  const D = new DestructionWorld(RAPIER, world, {}), b = low ? buildCivic(low) : buildPanelka({ type, seed: 3, floors, sections: 1 }); D.addBuilding(b); D.step(); D.afterStep(1 / 60);
  const was = new Map(b.elements.map((el) => [el, rest(el)]));
  const run = (sec) => { for (let i = 0; i < sec * 60; i++) { D.step(); D.afterStep(1 / 60); D.update(6); } };
  const fire = (id, P, dir, k = 1) => { const B = BLAST[id], o = scaled(B, k), f = Math.min(3, o.push ** 0.5); if (B.bomb) D.bomb(P, dir, o); else D.explode(P, dir, o); if (B.vent) D.vent(P, dir, B.vent * k, f, null); if (B.wave) D.wave(P, dir, B.wave * k, f, null, B.bomb ? o.core : 0); };
  const lost = (ok) => b.elements.reduce((s, el) => s + (ok(el) ? was.get(el) - rest(el) : 0), 0);
  return { D, b, run, fire, lost };
}

for (const type of ['brick', 'panel']) test(`Ф-1 в комнате (${type}): стены стоят, после четырёх выпадает не больше пары кирпичей`, () => {
  const y = yard(type, 5), Z = y.b.size.depth, hard = (el) => el.kind === 'wall' && !el.soft && el.t >= 0.12, slab = (el) => el.kind === 'slab', P = [4.6, 3.95, Z - 0.75];
  y.fire('f1', P, [0, -1, 0]); y.run(2); assert.ok(y.lost(hard) < 0.01 && y.lost(slab) < 0.01, `после одной выбито ${y.lost(hard).toFixed(2)} м³ стен, ${y.lost(slab).toFixed(2)} плит`);
  for (let i = 0; i < 3; i++) { y.fire('f1', P, [0, -1, 0]); y.run(1); }
  assert.ok(y.lost(hard) < 0.12, `после четырёх выбито ${y.lost(hard).toFixed(2)} м³ стен`); assert.ok(y.lost(slab) < 0.05);
  const near = [4.6, 3.95, Z - 0.42]; for (let i = 0; i < 4; i++) { y.fire('f1', near, [0, -1, 0]); y.run(0.5); } y.run(2); const got = y.lost(hard); assert.ok(type === 'brick' ? got > 0.003 && got < 0.15 : got < 0.05, `четыре вплотную к стене выбили ${got.toFixed(3)} м³`); // бетон держит дольше
});

for (const type of ['brick', 'panel']) test(`РПГ-7 в фасад девятиэтажки (${type}): дыра на месте, остальные этажи целы`, () => {
  const y = yard(type, 9), Z = y.b.size.depth; y.fire('frag', [4, 4, Z + 0.05], [0, 0, -1]); y.run(9);
  const all = y.lost(() => true), up = y.lost((el) => el.pos[1] > 9.5); assert.ok(all > 0.3 && all < 9, `выбито ${all.toFixed(1)} м³`); assert.ok(up < 0.5, `выше третьего этажа упало ${up.toFixed(1)} м³`);
});

test('ФАБ-1500 в магазине: стены лежат, по краям остаются рваные огрызки', () => {
  const y = yard('', 0, { type: 'civic', id: 'w', look: 'mart', floors: 1, pos: [0, 0, 0], yaw: 0, xs: [0, 10.83, 20.51], zs: [-15.54, -6.85, 2.58, 15.54], plan: ['111', '011'], seed: 21, name: 'Магазин', wings: null });
  const out = y.b.elements.filter((el) => el.outer === 'wall'), full = new Map(out.map((el) => [el, rest(el)])); y.fire('kab', [10, 2, 0], [0, -1, 0], 1.15); y.run(8);
  const part = out.map((el) => rest(el) / full.get(el)), whole = part.filter((q) => q > 0.8).length, stub = part.filter((q) => q > 0.02 && q <= 0.8).length;
  assert.ok(out.length >= 8); assert.ok(whole <= out.length * 0.2, `целых стен ${whole} из ${out.length}`); assert.ok(stub >= 2, `огрызков ${stub}`);
});

const SCHOOL = { ...RAYON.CIVICS.find((c) => c.id === 'school'), pos: [0, 0, 0], yaw: 0 };
const flights = (b) => b.elements.filter((el) => el.kind === 'flight');

for (const type of ['brick', 'panel']) test(`лестница (${type}): бомба в соседней квартире её не обрушивает`, () => {
  const y = yard(type, 9), F = flights(y.b), full = new Map(F.map((el) => [el, rest(el)])), x = (F[1].lo[0] + F[1].hi[0]) / 2 + 0.7;
  y.fire('kab', [x + 6, 12.8, 2], [0, -1, 0], 0.8); y.run(10);
  const whole = F.filter((el) => rest(el) > full.get(el) * 0.9).length; assert.ok(whole >= F.length - 2, `целых маршей ${whole} из ${F.length}`);
});

test('лестница школы: бомба в соседнем классе её не обрушивает', () => {
  const y = yard('', 0, SCHOOL), F = flights(y.b), full = new Map(F.map((el) => [el, rest(el)])); assert.ok(F.length >= 2, `маршей ${F.length}`);
  const c = F[0].pos, room = [c[0] + (c[0] < 10 ? 6.5 : -6.5), 4.5, c[2]]; y.fire('kab', room, [0, -1, 0], 0.8); y.run(8);
  const whole = F.filter((el) => rest(el) > full.get(el) * 0.9).length; assert.ok(whole >= F.length * 0.7, `целых маршей ${whole} из ${F.length}`);
});

test('ручное оружие выбивает дыру, а не стену', () => {
  const top = { heat: 0.35, frag: 0.9, tbg: 1.4, charge: 1.4 };
  for (const [id, max] of Object.entries(top)) { const y = yard('brick', 5), Z = y.b.size.depth; y.fire(id, [4.6, 4.2, Z + 0.45], [0, 0, -1]); y.run(3); const got = y.lost((el) => el.kind === 'wall' && !el.soft); assert.ok(got < max, `${id}: выбито ${got.toFixed(2)} м³ стен`); }
});

test('волна идёт от взрыва: ближнее ломается раньше дальнего', () => {
  const y = yard('brick', 9), at = new Map(), Z = y.b.size.depth, P = [1, 12, Z - 2]; y.fire('kab', P, [0, -1, 0], 1.4);
  const was = new Map(y.b.elements.map((el) => [el, rest(el)])), dist = (el) => Math.hypot(...[0, 1, 2].map((k) => Math.max(el.lo[k] - P[k], 0, P[k] - el.hi[k])));
  for (let i = 0; i < 90; i++) { y.D.step(); y.D.afterStep(1 / 60); y.D.update(40); for (const [el, v] of was) if (!at.has(el) && rest(el) < v * 0.97) at.set(el, i); }
  const near = [...at].filter(([el]) => dist(el) < 3.2).map((q) => q[1]), far = [...at].filter(([el]) => dist(el) > 6).map((q) => q[1]), mid = (a) => a.sort((p, q) => p - q)[a.length >> 1];
  assert.ok(near.length > 3 && far.length > 3, `рядом ${near.length}, далеко ${far.length}`); assert.ok(mid(near) + 3 < mid(far), `рядом на кадре ${mid(near)}, далеко на ${mid(far)}`);
});
