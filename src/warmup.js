// Браузер компилирует части физического движка при первом обращении, и это подвешивает кадр.
// Поэтому ещё на экране загрузки роняем кучу ящиков в отдельном мире: пусть всё скомпилируется там.

import { Building } from './destruction/Structure.js';
import { DestructionWorld } from './destruction/DestructionWorld.js';
import { elementMesh, clusterMesh } from './destruction/geometry.js';

/** То же для кода разрушений: маленькая башня в отдельном мире рушится ещё на экране загрузки, чтобы первый взрыв в игре не дёрнулся. */
export function warmRuin(R, ms = 450) {
  const w = new R.World({ x: 0, y: -9.81, z: 0 }), t0 = performance.now(), B = new Building({ seed: 5 }), skin = { front: 1, back: 1, side: 1, core: 1, dens: 2400, reinf: true };
  w.createCollider(R.ColliderDesc.cuboid(30, 1, 30).setTranslation(0, -1, 0));
  for (let f = 0; f < 4; f++) { const y = f * 2.9;
    for (const z of [0, 5]) for (const x of [0, 4]) B.add({ kind: 'wall', o: [x, y, z], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1], t: 0.2, w: 4, h: 2.7, holes: f ? [{ x: 1.2, y: 0.9, w: 1.4, h: 1.3 }] : [], ...skin });
    for (const x of [0, 8]) B.add({ kind: 'wall', o: [x, y, 0], u: [0, 0, 1], v: [0, 1, 0], n: [-1, 0, 0], t: 0.2, w: 5, h: 2.7, ...skin });
    for (const x of [0, 4]) B.add({ kind: 'slab', o: [x, y + 2.8, 0], u: [1, 0, 0], v: [0, 0, 1], n: [0, -1, 0], t: 0.2, w: 4, h: 5, ...skin }); }
  B.size = { len: 8, depth: 5.2, height: 12, roof: 11.6 }; B.finalize(); const D = new DestructionWorld(R, w, { elementChanged: (e) => elementMesh(e), clusterMesh: (k) => clusterMesh(k) }); D.addBuilding(B);
  for (let i = 0; i < 400 && performance.now() - t0 < ms; i++) { if (i % 24 === 0) { const P = [1 + (i * 0.37) % 6, 1 + (i * 0.11) % 10, i % 48 ? 5.2 : -0.2]; if (i % 72) D.explode(P, [0, -0.2, i % 48 ? -1 : 1], { R: 1.7, panels: 4 }); else D.bomb(P, [0, -1, 0], { core: 2, R: 3.4 }); } w.timestep = 1 / 60; w.step(); D.afterStep(1 / 60); D.update(12); }
  const bad = D.faults || 0; w.free(); return bad;
}

export function warmup(R) {
  const w = new R.World({ x: 0, y: -9.81, z: 0 }), S = R.ColliderDesc, all = []; w.mapNewSoftBodies = () => {};
  w.createCollider(S.cuboid(30, 1, 30).setTranslation(0, -1, 0));
  w.createCollider(S.heightfield(6, 6, new Float32Array(49).map(() => Math.random() * 0.6), { x: 8, y: 1, z: 8 }).setTranslation(6, 0, 0));
  const wall = w.createRigidBody(R.RigidBodyDesc.fixed()); for (let i = 0; i < 400; i++) w.createCollider(S.cuboid(0.4, 0.4, 0.1).setTranslation((i % 20) * 0.8 - 8, 0.4 + Math.floor(i / 20) * 0.8, -3), wall);
  const box = (i) => {
    const b = w.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation((i % 7) * 1.1 - 2, 0.6 + Math.floor(i / 7) * 0.7, (i % 3) * 0.7 - 1.5).setCcdEnabled(i % 5 === 0)); b.hull = [];
    for (let k = 0; k <= i % 3; k++) { const p = new Float32Array(24); for (let j = 0; j < 8; j++) { p[j * 3] = (j & 1 ? 0.3 : -0.3) + k * 0.5; p[j * 3 + 1] = j & 2 ? 0.2 : -0.2; p[j * 3 + 2] = j & 4 ? 0.25 : -0.25; } w.createCollider(S.convexHull(p), b); }
    b.setLinvel({ x: 0, y: -6, z: -5 }, true); return b;
  };
  for (let i = 0; i < 90; i++) all.push(box(i));
  const J = w.createImpulseJoint(R.JointData.rope(0.5, { x: 0, y: 0, z: 0 }, { x: 0, y: 0.3, z: 0 }), wall, all[0], true);
  const ray = new R.Ray({ x: 0, y: 9, z: 0 }, { x: 0, y: -1, z: 0 });
  for (let i = 0; i < 150; i++) {
    w.timestep = i < 30 ? 1 / 60 : 1 / 25; w.step(); ray.origin.x = (i % 9) - 4; w.castRayAndGetNormal(ray, 20, true); w.castRay(ray, 20, true);
    if (i === 40) w.removeImpulseJoint(J, true); if (i > 40 && i % 10 === 0) { w.removeRigidBody(all.pop()); all[i % all.length].applyImpulse({ x: 0, y: 900, z: 0 }, true); } if (i === 100) for (const b of all) if (b.isSleeping()) b.wakeUp(); if (i === 120) for (let k = 0; k < 20; k++) { const b = all[k]; b.setBodyType(R.RigidBodyType.Fixed, true); } if (i === 130) for (let k = 0; k < 20; k++) all[k].setBodyType(R.RigidBodyType.Dynamic, true);
  }
  w.free();
}
