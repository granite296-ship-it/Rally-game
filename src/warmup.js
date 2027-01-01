// Браузер компилирует части физического движка при первом обращении, и это подвешивает кадр.
// Поэтому ещё на экране загрузки роняем кучу ящиков в отдельном мире: пусть всё скомпилируется там.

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
