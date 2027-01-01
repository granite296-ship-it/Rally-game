// Дворовая утварь: лавки, фонари, урны, турник и деревья. Всё это можно разнести, опрокинуть или завалить.

import * as THREE from 'three';
import { pocked } from '../render/pocks.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, rigidAt, makeRng } from '../core/math.js';
import { LAYERS, L } from './layers.js';
import { boxesMesh } from '../destruction/geometry.js';
import { toBufferGeometry } from '../render/batch.js';
import { dusty } from '../render/gust.js';
import { surge } from '../blast.js';
import { BINS, DOORS, LAMPS, PLAYS, RACKS, at } from './plan.js';
import { Herd } from '../render/herd.js';

const WOOD = 0x8d9a80, CAST = 0xbdbab1;
const SLATS = [[0, 0.45, 0.02, 1.8, 0.04, 0.11], [0, 0.45, 0.155, 1.8, 0.04, 0.11], [0, 0.45, -0.115, 1.8, 0.04, 0.11], [0, 0.68, -0.235, 1.8, 0.11, 0.035], [0, 0.86, -0.275, 1.8, 0.11, 0.035]].map((q) => [...q, L.WOOD, WOOD]);
const LEGS = [-0.68, 0.68].flatMap((x) => [[x, 0.21, 0.13, 0.09, 0.42, 0.09], [x, 0.21, -0.13, 0.09, 0.42, 0.09], [x, 0.40, 0.02, 0.09, 0.06, 0.40], [x, 0.66, -0.275, 0.06, 0.55, 0.04]]).map((q) => [...q, L.CONCRETE, CAST]);
const BIN = [[0, 0.62, 0, 1.2, 1.0, 0.85], [0, 1.14, 0, 1.28, 0.05, 0.92], [0, 0.09, 0, 1.0, 0.1, 0.7]];
const RACK = [[-1.3, 1, 0, 0.07, 2, 0.07], [1.3, 1, 0, 0.07, 2, 0.07], [0, 2, 0, 2.6, 0.06, 0.06], [0, 1.2, 0, 2.6, 0.06, 0.06]].map((q) => [...q, L.METAL, 0x86a9c4]);
const M4 = new THREE.Matrix4();
const Q = (a) => ({ x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) });
const R1 = Math.random, rr = (a, b) => a + (b - a) * R1();

const TANK = ` { float u=atan(vO.z,vO.x)*3.3, d=mod(6.62-vO.y,1.7), n0=texture(uAlbedo,vec3(u*.30,vO.y*.045,0.)).g, n1=texture(uAlbedo,vec3(u*.11+.3,vO.y*.13,0.)).g, n2=texture(uAlbedo,vec3(cu*.55,0.)).g;
  float seam=exp(-d*26.)+exp(-(1.7-d)*40.), ru=smoothstep(.60,.78,n0*.62+n2*.34+.24*exp(-d*1.5)+.20*seam+.16*smoothstep(.9,.0,vO.y)-.05), wash=smoothstep(.42,.64,n0)*exp(-d*.8);
  vec3 base=diffuse*mix(.74,1.04,smoothstep(.40,.64,n1))*mix(vec3(1.),vec3(.80,.66,.52),wash*.55)*(1.-.35*seam);
  diffuseColor.rgb=mix(base, mix(vec3(.13,.052,.024),vec3(.30,.135,.055),n2), ru*.92); gT.a=mix(.52+.2*n1,.93,ru); gTN.xy=mix(vec2(.5),gTN.xy,.15+.85*ru); }`;

export class Street {
  constructor({ scene, world, RAPIER, tex }) {
    Object.assign(this, { scene, world, R: RAPIER, tex });
    this.items = []; this.byHandle = new Map(); this.trees = [];
    this.hooks = { shatter() {}, sparks() {}, trash() {}, crack() {}, clang() {} };
    const geo = (b) => toBufferGeometry(boxesMesh(b.map((q) => (q.length > 6 ? q : [...q, 0, 0]))));
    const wood = this.clad('WOOD', 0x7f9478, 1.4), cast = this.clad('CONCRETE', 0xb9b6ad, 1.6);
    const slats = geo(SLATS), legs = geo(LEGS);
    for (const [x, z, a] of [...DOORS.flatMap(({ s: h, u }, i) => [[...at(h, u - 2.05, 8.9), h.yaw + Math.PI / 2], ...(i % 3 ? [[...at(h, u + 2.05, 8.9), h.yaw - Math.PI / 2]] : [])]), ...PLAYS.flatMap(([px, pz, a]) => [[8.3, 1.2, -1.45], [-8.2, -1.5, 1.6], [1.5, 7.3, 3.05]].map(([u, v, b]) => [px + u * Math.cos(a) + v * Math.sin(a), pz - u * Math.sin(a) + v * Math.cos(a), a + b]))])
      this.item({ kind: 'bench', x, z, a, h: 0.9, mesh: [[slats, wood], [legs, cast]], boxes: [...SLATS, ...LEGS], box: [0.9, 0.44, 0.26], cy: 0.45, m: 70, near: 2.3, far: 6 });
    const pole = mergeGeometries([new THREE.CylinderGeometry(0.06, 0.1, 7, 10, 6).translate(0, 3.5, 0), new THREE.CylinderGeometry(0.035, 0.035, 1.5, 6).rotateZ(0.15 - Math.PI / 2).translate(0.72, 7.08, 0), new THREE.BoxGeometry(0.55, 0.1, 0.2).translate(1.6, 7.18, 0)]);
    const pm = this.clad('CONCRETE', 0xa9a79f, 1.3);
    for (const [x, z, a] of LAMPS) this.item({ kind: 'pole', x, z, a, h: 7, mesh: [[pole, pm]], boxes: [], box: [0.08, 3.5, 0.08], cy: 3.5, m: 220, near: 0, far: 2.5, head: [1.3, 7.1] });
    const bin = geo(BIN), skin = [0x6f9a76, 0x7390b0].map((t) => [t, this.clad('METAL', t, 1)]), rack = geo(RACK), rm = this.clad('METAL', 0x86a9c4, 2);
    BINS.forEach(([x, z, a], i) => { const [t, m] = skin[(i + Math.floor(i / 3)) % 2]; this.item({ kind: 'bin', x, z, a, h: 1.2, mesh: [[bin, m]], boxes: BIN.map((q) => [...q, L.METAL, t]), box: [0.6, 0.55, 0.43], cy: 0.6, m: 90, near: 1.5, far: 7 }); });
    for (const [x, z, a] of RACKS) this.item({ kind: 'rack', x, z, a, h: 2, mesh: [[rack, rm]], boxes: RACK, box: [1.3, 1, 0.04], cy: 1, m: 60, near: 1.8, far: 4.5 }); // ковровая перекладина
  }

  /** Дерево, бетон, металл: слой общей текстуры, натянутый по главной оси нормали. */
  clad(layer, tint, k = 1, metal = 0, tank = false) { // tank — крашеная цистерна: ржавые потёки ползут вниз от каждого шва
    const m = new THREE.MeshStandardMaterial({ color: tint, metalness: metal }), [, su, sv] = LAYERS[L[layer]], id = L[layer];
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uAlbedo = { value: this.tex.albedo }; sh.uniforms.uNormal = { value: this.tex.normal };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vO, vON;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvO=position; vON=normal;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vO, vON; uniform highp sampler2DArray uAlbedo; uniform highp sampler2DArray uNormal; vec4 gT, gTN; float gR;')
        .replace('#include <map_fragment>', `vec3 an=abs(vON); vec2 cu=(an.y>an.x&&an.y>an.z?vO.zx:an.x>an.z?vO.zy:vO.xy)*${k.toFixed(2)}; vec3 tc=vec3(cu*vec2(${(1 / su).toFixed(3)},${(1 / sv).toFixed(3)}),${id}.);
          gT=texture(uAlbedo,tc); gTN=texture(uNormal,tc); float mc=texture(uAlbedo,vec3(cu*.21,0.)).g; diffuseColor.rgb*=gT.rgb*gT.rgb*mix(.7,1.25,smoothstep(.44,.62,mc))*gTN.b;${tank ? TANK : ''}`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=gT.a;')
        .replace('#include <normal_fragment_maps>', '{ vec3 q0=dFdx(-vViewPosition), q1=dFdy(-vViewPosition); vec2 s0=dFdx(tc.xy), s1=dFdy(tc.xy); vec3 a=cross(q1,normal), b=cross(normal,q0); vec3 T=a*s0.x+b*s1.x, B=a*s0.y+b*s1.y; float dt=max(dot(T,T),dot(B,B)); float sc=dt==0.?0.:inversesqrt(dt); vec2 nn=gTN.xy*2.-1.; normal=normalize(T*sc*nn.x+B*sc*nn.y+normal); }');
    };
    m.customProgramCacheKey = () => `clad${layer}${k}${tank}`;
    return pocked(dusty(m), metal > 0.3 ? 1 : 0);
  }

  /** extras — вывески и знаки: [геометрия, материал, матрица относительно предмета]. */
  item(o) { this.items.push(o); this.stand(o); return o; }

  /** Своя модель у предмета появляется, только когда его сорвало с места. */
  body(o) {
    if (o.grp) return o.grp; const g = o.grp = new THREE.Group();
    for (const [geo, mat, m] of [...o.mesh, ...(o.extras || [])]) { const q = new THREE.Mesh(geo, mat); if (m) m.decompose(q.position, q.quaternion, q.scale); q.castShadow = q.receiveShadow = true; g.add(q); }
    this.scene.add(g); return g;
  }
  unbody(o) { if (o.grp) { this.scene.remove(o.grp); o.grp = null; } }

  /** Одинаковые предметы рисуем пачками, пока их не сорвало с места. Вызывать, когда всё расставлено. */
  seal() {
    const sets = new Map(); for (const o of this.items) if (o.kind !== 'tree') { const k = o.mesh[0][0].uuid + o.mesh[0][1].uuid; if (!sets.has(k)) sets.set(k, []); sets.get(k).push(o); }
    for (const list of sets.values()) {
      const o = list[0], s = Math.max(...o.box), to = o.see || (o.big ? 300 : clamp(s * 45 + 30, 55, 200)), h = new Herd(this.scene, list.length, [{ to, parts: o.mesh }], { r: Math.hypot(o.box[0], o.box[2]) + 0.5 });
      list.forEach((q, i) => { q.pack = { h, i }; this.pack(q, true); });
    }
    // вывески и знаки — штучные
    for (const o of this.items) if (o.extras) { o.hung = o.extras.map(([g, m, mt]) => { const q = new THREE.Mesh(g, m); q.matrixAutoUpdate = false; q.receiveShadow = true; q.matrix.makeRotationY(o.a).setPosition(o.x, 0, o.z).multiply(mt); this.scene.add(q); return q; }); this.pack(o, !o.state); }
  }
  pack(o, on) { if (o.hung) for (const q of o.hung) q.visible = on; if (!o.pack) return; if (on) o.pack.h.set(o.pack.i, M4.makeRotationY(o.a).setPosition(o.x, 0, o.z)); else o.pack.h.hide(o.pack.i); }

  /** Дерево добавляет двор: инстанс прячется, когда дерево падает. */
  tree(o) { Object.assign(o, { kind: 'tree', h: 9, a: 0, box: [0.15, 3, 0.15], cy: 3, m: 420, near: 0, far: 2.3, boxes: [] }); this.items.push(o); this.stand(o); }

  /** Поставить на место целым. */
  stand(o) {
    if (o.stump) { this.scene.remove(o.stump); o.stump.geometry.dispose(); o.stump = null; }
    if (o.rb) { this.world.removeRigidBody(o.rb); o.rb = null; } if (o.col) this.byHandle.delete(o.col.handle); if (o.still) this.world.removeCollider(o.still, true);
    o.state = 0; o.set = false;
    o.col = o.still = this.world.createCollider(this.R.ColliderDesc.cuboid(...o.box).setTranslation(o.x, o.cy, o.z).setRotation(Q(o.a)));
    this.byHandle.set(o.col.handle, o);
    this.unbody(o); o.age = 0; if (o.kind === 'tree') o.herd.set(o.i, o.m4); else this.pack(o, true);
  }
  reset() { for (const o of this.items) this.stand(o); this.glow(this.lit || 0); }

  /** Плафоны фонарей. Поваленный не светит. */
  glow(k) {
    this.lit = k; const P = this.lamps ??= this.items.filter((o) => o.head);
    if (!this.bulbs) { this.bulbs = new THREE.InstancedMesh(new THREE.BoxGeometry(0.46, 0.05, 0.16), new THREE.MeshBasicMaterial(), P.length); this.bulbs.frustumCulled = false; this.scene.add(this.bulbs); }
    const m = new THREE.Matrix4(); P.forEach((o, i) => this.bulbs.setMatrixAt(i, o.state || !k ? m.makeScale(0, 0, 0) : m.makeRotationY(o.a).setPosition(...this.headAt(o)))); this.bulbs.instanceMatrix.needsUpdate = true; this.bulbs.material.color.setRGB(9 * k, 6.2 * k, 3 * k);
  }
  headAt(o) { return [o.x + Math.cos(o.a) * 1.6, 7.11, o.z - Math.sin(o.a) * 1.6]; }

  unfix(o) { if (o.still) { this.byHandle.delete(o.still.handle); this.world.removeCollider(o.still, true); o.still = o.col = null; } }

  /** Разнести в щепки. */
  smash(o, from, power = 1) {
    if (o.state === 2) return;
    const t = o.rb ? o.rb.translation() : { x: o.x, y: 0, z: o.z }, q = o.rb ? o.rb.rotation() : Q(o.a);
    this.hooks.shatter({ boxes: o.boxes, at: rigidAt(t, q), q, from, power, cut: o.big ? 0.85 : o.kind === 'bench' || o.kind === 'play' ? 0.38 : 0.5, max: o.big ? 150 : 90 }); this.onSmash?.(o, t);
    if (o.kind === 'bin') this.hooks.trash([t.x, 0.8, t.z]);
    this.unfix(o); if (o.rb) { this.byHandle.delete(o.col.handle); this.world.removeRigidBody(o.rb); o.rb = null; o.col = null; }
    this.pack(o, false); this.unbody(o); o.state = 2;
  }

  /** Сорвать с места: дальше предмет летает сам. */
  loosen(o, v, w, y0 = 0) {
    if (o.state) return; o.state = 1; this.pack(o, false); this.unfix(o); if (o.kind !== 'tree') this.body(o);
    const { R, world } = this, [hx, hy, hz] = o.box;
    const rb = o.rb = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(o.x, y0 + 0.02, o.z).setRotation(o.q0 || Q(o.a)).setLinvel(...v).setAngvel(w).setAngularDamping(0.25).setLinearDamping(0.05));
    if (o.kind === 'tree') {
      o.col = world.createCollider(R.ColliderDesc.cylinder(3.3, 0.13).setTranslation(0, 3.5, 0).setMass(o.m * 0.8).setFriction(0.9), rb);
      for (const [y, r] of [[5.5, 0.9], [7.6, 1.2], [9.4, 0.6]]) world.createCollider(R.ColliderDesc.cuboid(r, 0.5, r * 0.75).setTranslation(0, y, 0).setMass(22).setFriction(1), rb);
    } else {
      o.col = world.createCollider(R.ColliderDesc.cuboid(hx, hy, hz).setTranslation(0, o.cy, 0).setMass(o.m).setFriction(0.7), rb);
      if (o.head) world.createCollider(R.ColliderDesc.cuboid(0.6, 0.06, 0.1).setTranslation(o.head[0], o.head[1], 0).setMass(12), rb);
    }
    this.byHandle.set(o.col.handle, o);
  }

  /** Повалить столб или дерево в сторону от взрыва. */
  topple(o, p, k) {
    if (o.state) return;
    const dx = o.x - p.x, dz = o.z - p.z, d = Math.hypot(dx, dz) || 1, ax = dx / d, az = dz / d, w = clamp(1.1 * k, 0.5, 1.6);
    if (o.kind === 'tree') {
      const g = new THREE.Group(), m = new THREE.Mesh(...o.parts[0]); m.scale.copy(o.scale); m.castShadow = m.receiveShadow = true; g.add(m); { const c = new THREE.Mesh(o.parts[1][0], o.parts[1][1]); c.scale.copy(o.scale); c.castShadow = true; c.customDepthMaterial = o.parts[1][2]; g.add(c); } o.grp = g; this.scene.add(g);
      o.herd.hide(o.i);
      o.stump = this.stump(o); this.scene.add(o.stump);
      this.loosen(o, [ax * 1.2 * k, 0.6, az * 1.2 * k], { x: az * w, y: rr(-0.2, 0.2), z: -ax * w }, 0.5);
      this.hooks.shatter({ boxes: [[0, 0.5, 0, 0.3, 0.8, 0.26, L.WOOD, 0xb09a78], [0, 0.8, 0, 0.2, 0.9, 0.2, L.WOOD, 0x8a7a62]], at: (q, out) => { out[0] = o.x + q[0]; out[1] = q[1]; out[2] = o.z + q[2]; return out; }, q: null, from: [p.x, p.y, p.z], power: 0.8, cut: 0.25 });
      this.hooks.crack([o.x, 1, o.z], 1);
    } else {
      this.loosen(o, [ax * 0.8 * k, 0.3, az * 0.8 * k], { x: az * w, y: rr(-0.3, 0.3), z: -ax * w }); this.onFall?.(o); if (o.head) this.glow(this.lit || 0);
      this.hooks.sparks([o.x, 0.4, o.z], 24); this.hooks.crack([o.x, 1, o.z], 1);
      if (o.head) { const c = Math.cos(o.a), s = Math.sin(o.a); this.hooks.sparks([o.x + c * o.head[0], o.head[1], o.z - s * o.head[0]], 30); }
    }
  }

  stump(o) {
    const rng = makeRng(o.i * 31 + 7), g = new THREE.CylinderGeometry(0.17, 0.23, 0.62, 12, 1).translate(0, 0.3, 0), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) if (p.getY(i) > 0.5) p.setY(i, 0.38 + rng() * 0.5); g.computeVertexNormals();
    const spikes = [g]; for (let i = 0; i < 9; i++) { const a = rng() * 6.28, r = rng() * 0.13; spikes.push(new THREE.ConeGeometry(0.02 + rng() * 0.025, 0.25 + rng() * 0.4, 4).rotateX((rng() - 0.5) * 0.5).translate(Math.cos(a) * r, 0.62 + rng() * 0.15, Math.sin(a) * r)); }
    const m = new THREE.Mesh(mergeGeometries(spikes), this.stumpMat ??= this.clad('WOOD', 0xa08c6c, 1)); m.position.set(o.x, 0, o.z); m.castShadow = m.receiveShadow = true; return m;
  }

  /** when(t, дело) — отложить до прихода волны. */
  blast(p, k = 1, when = (t, f) => f()) {
    for (const o of this.items) { if (o.state === 2) continue; const t = o.rb?.translation(), l = Math.hypot((t ? t.x : o.x) - p.x, (t ? t.z : o.z) - p.z); if (l < Math.max(7, o.near, o.far) * k) when(surge(l), () => this.caught(o, p, k)); }
  }

  /** Волна дошла до скамейки, дерева, забора. */
  caught(o, p, k) {
    if (o.state === 2) return;
    const t = o.rb?.translation(), x = t ? t.x : o.x, z = t ? t.z : o.z, y = clamp(p.y, 0, o.h * 0.8), d = Math.hypot(x - p.x, p.y - y, z - p.z) / k;
    if (o.state === 1) { if (d < o.near) this.smash(o, [p.x, p.y, p.z], 1.2); else if (d < 7) { const m = o.rb.mass(), v = Math.min(9, 420 * k / m * (1 - d / 7) + 1.5 * (1 - d / 7)), l = Math.max(0.5, Math.hypot(x - p.x, z - p.z)); o.rb.applyImpulse({ x: (x - p.x) / l * v * m, y: v * m * 0.6, z: (z - p.z) / l * v * m }, true); } return; }
    if (d < o.near) this.smash(o, [p.x, p.y, p.z], clamp(1.5 - d * 0.3, 0.6, 1.4));
    else if (d < o.far) {
      if (o.kind === 'pole' || o.kind === 'tree') this.topple(o, p, clamp(1.6 - d * 0.35, 0.5, 1.5));
      else { const s = (1 - d / o.far) * 8 * k + 1.2, l = Math.max(0.5, Math.hypot(x - p.x, z - p.z)); this.loosen(o, [(x - p.x) / l * s, s * 0.7, (z - p.z) / l * s], { x: rr(-5, 5), y: rr(-4, 4), z: rr(-5, 5) }, 0.05); if (o.kind === 'bin') this.hooks.trash([x, 0.9, z]); }
    }
  }

  struck(handle, J, p) {
    const o = this.byHandle.get(handle); if (!o) return false;
    if (J > 2200) { if (o.kind === 'pole' || o.kind === 'tree') { if (J > (o.m > 400 && o.kind === 'pole' ? 12000 : 6000)) this.topple(o, { x: p[0] + rr(-0.3, 0.3), y: p[1], z: p[2] + rr(-0.3, 0.3) }, 0.7); } else if (J > (o.tough || 0)) this.smash(o, [p[0], p[1] + 1, p[2]], 0.5); }
    return true;
  }

  sync() {
    let moved = false;
    for (const o of this.items) {
      if (o.state !== 1 || !o.rb || (o.rb.isSleeping() && o.set)) continue; o.set = true;
      const t = o.rb.translation(), q = o.rb.rotation(); o.grp.position.set(t.x, t.y, t.z); o.grp.quaternion.set(q.x, q.y, q.z, q.w); moved = true;
    }
    return moved;
  }
}
