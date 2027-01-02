// Подрывные заряды: бросил, прилип, отошёл, подорвал. Соседний взрыв подхватывает их по цепочке.

import * as THREE from 'three';
import { charge } from './player/tools.js';
import { HOLD } from './player/arms.js';

const MAX = 16;

export class Charges {
  constructor(game) { this.g = game; this.list = []; this.proto = charge(); this.led = this.proto.userData.led; this.ray = new game.physics.R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }); this.t = 0; this.chain = -1; this.v = new THREE.Vector3(); }
  get count() { return this.list.length; }

  throw(w) {
    if (this.list.length >= MAX) { this.g.hud.hint(`Больше ${MAX} зарядов не поставить. Пора подрывать`, 2); return false; }
    const { camera: cam, player: P } = this.g, d = cam.getWorldDirection(new THREE.Vector3()), p = cam.getWorldPosition(new THREE.Vector3()).addScaledVector(d, 0.35); p.y -= 0.08;
    const mesh = (w?.bang ? (this.protos ??= {})[w.id] ??= HOLD[w.id].make(this.g.rpg.M) : this.proto).clone(); mesh.visible = true; mesh.position.copy(p); mesh.quaternion.copy(cam.quaternion); this.g.scene.add(mesh);
    this.list.push({ mesh, p, v: d.multiplyScalar(13).add(this.v.set(P.vel.x, 1.4, P.vel.z)), n: null, check: 0, by: w?.id || 'charge', bang: w?.bang }); this.g.audio.toss();
    if (this.list.length === 1) this.g.hud.hint(this.g.touch ? 'Кнопка «Подрыв» справа' : 'E подрывает все заряды', 3);
    return true;
  }

  /** Подорвать всё по очереди, с промежутком в семь сотых секунды: так складывают дома. */
  blow() { if (!this.list.length || this.chain >= 0) return; this.chain = 0; this.g.audio.click(); }

  /** Взрыв рядом сдетонирует и чужой заряд. */
  shock(p, r) { for (const c of this.list) if (c.fuse === undefined && c.p.distanceTo(p) < r) c.fuse = 0.05 + Math.random() * 0.1; }

  cast(p, d, len) { const r = this.ray; Object.assign(r.origin, { x: p.x, y: p.y, z: p.z }); Object.assign(r.dir, { x: d.x, y: d.y, z: d.z }); return this.g.world.castRayAndGetNormal(r, len, true, undefined, undefined, undefined, this.g.player.body); }

  update(dt) {
    if (!this.list.length) { this.chain = -1; return; } if (dt <= 0) return;
    this.t += dt; this.led.emissiveIntensity = this.t % 0.9 < 0.12 ? 9 : 0.4;
    if (this.chain >= 0 && (this.chain -= dt) <= 0) { const c = this.list.find((q) => q.fuse === undefined); if (c) { c.fuse = 0; this.chain = 0.07; } else this.chain = -1; }
    for (let i = this.list.length - 1; i >= 0; i--) {
      const c = this.list[i];
      if (c.fuse !== undefined && (c.fuse -= dt) <= 0) { this.list.splice(i, 1); this.g.scene.remove(c.mesh); const n = c.n || new THREE.Vector3(0, 1, 0); this.g.cause(c.by); const [id, size, kg] = c.bang || ['charge', 1]; this.g.detonate(c.p.clone().addScaledVector(n, 0.06), n.clone().negate(), n, id, { hit: !!c.hit, size, ...(kg && { kg }) }); continue; }
      if (c.n) { // держится ли ещё стена, к которой прилип
        if ((c.check -= dt) > 0) continue; c.check = 0.2; const d = this.v.copy(c.n).negate(), h = this.cast(c.p.clone().addScaledVector(c.n, 0.1), d, 0.3); if (h && !h.collider.parent()?.isDynamic()) continue; c.n = null; c.v = new THREE.Vector3(0, -0.5, 0);
      }
      c.v.y -= 9.81 * dt; const s = c.v.length(), d = this.v.copy(c.v).divideScalar(s || 1), h = this.cast(c.p, d, s * dt + 0.05);
      if (h && h.timeOfImpact > 1e-4) { c.p.addScaledVector(d, Math.max(0, h.timeOfImpact - 0.02)); c.n = new THREE.Vector3(h.normal.x, h.normal.y, h.normal.z); c.hit = !!this.g.D.byCollider.get(h.collider.handle); c.check = 0.2; c.mesh.position.copy(c.p).addScaledVector(c.n, 0.03); c.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), c.n); c.mesh.rotateY(Math.random() - 0.5); this.g.audio.stick([c.p.x, c.p.y, c.p.z]); continue; }
      const q = c.p.clone().addScaledVector(c.v, dt); this.g.throughGlass(c.p, q); c.p.copy(q); c.mesh.position.copy(q); c.mesh.rotateX(dt * 9); if (q.y < -10) { this.list.splice(i, 1); this.g.scene.remove(c.mesh); }
    }
  }
  clear() { for (const c of this.list) this.g.scene.remove(c.mesh); this.list.length = 0; this.chain = -1; }
}
