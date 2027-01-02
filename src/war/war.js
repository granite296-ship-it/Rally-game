// Техника в игре: поставить, сесть, прицелиться, выстрелить, подбить. Как она движется — в drive.js, как выглядит — в model.js.

import { JOLT } from '../depot.js';
import * as THREE from 'three';
import { clamp, lerp } from '../core/math.js';
import { load } from './model.js';
import { Tank, Heli } from './drive.js';
import { MAP } from '../world/plan.js';
import { MOOD } from '../render/mood.js';
import { Cab } from './cab.js';
import { gust } from '../render/gust.js';
import { L } from '../world/layers.js';
import { PLAN } from './plan.js';

const V = THREE.Vector3, R1 = Math.random, rr = (a, b) => a + (b - a) * R1(), $ = (id) => document.getElementById(id), UP = new V(0, 1, 0);

const MG = { dmg: 2.1, pierce: 2 }, HMG = { dmg: 7, pierce: 3 }, PELLET = { dmg: 2.6, pierce: 2 };
/** Чем вооружена. way: shell — снаряд, dart — бронебойная стрела, bullet — пули, auto — автопушка, pod — НАР, guide — управляемая ракета. */
const ARMS = {
  t90: [{ id: 'he', name: 'ОФС', kind: '125 мм, осколочно-фугасный', way: 'shell', v: 760, size: 0.92, load: 6.5 }, { id: 'ap', name: 'БОПС', kind: '125 мм «Свинец», прошивает дом насквозь', way: 'dart', load: 6.5 }, { id: 'heat', name: 'Кумулятив', kind: '125 мм, струя пробивает и поджигает', way: 'shell', round: 'stugna', v: 850, load: 6.5 }, { id: 'refleks', name: '«Рефлекс»', kind: 'ракета через ствол, летит за взглядом', way: 'tube', round: 'stugna', v: 180, vmax: 380, model: 'metis', load: 8 },
    { id: 'mg', name: 'ПКТМ', kind: '7,62 мм, спарен с пушкой', way: 'bullet', rpm: 750, mag: 250, load: 5, G: MG, at: 'coax', snd: ['mg', 0.86, 0.8] }, { id: 'rws', name: '«Корд»', kind: '12,7 мм на крыше, стреляет куда смотришь', way: 'bullet', rpm: 600, mag: 150, load: 5, G: HMG, at: 'rws', snd: ['mg', 0.6, 1.1] }, { id: 'fog', name: '«Туча»', kind: 'дымовая завеса вокруг танка', way: 'smoke', load: 14 }],
  m1: [{ id: 'he', name: 'M1147', kind: '120 мм, осколочно-фугасный', way: 'shell', v: 800, size: 0.9, load: 5.5 }, { id: 'ap', name: 'M829A4', kind: '120 мм, БОПС, прошивает дом насквозь', way: 'dart', load: 5.5 }, { id: 'heat', name: 'M830A1', kind: '120 мм, кумулятивный', way: 'shell', round: 'stugna', v: 900, load: 5.5 }, { id: 'can', name: 'M1028', kind: '120 мм, картечь: тысяча шариков', way: 'canister', load: 5.5 },
    { id: 'mg', name: 'M240', kind: '7,62 мм, спарен с пушкой', way: 'bullet', rpm: 750, mag: 250, load: 5, G: MG, at: 'coax', snd: ['mg', 0.9, 0.8] }, { id: 'rws', name: 'M2', kind: '12,7 мм на крыше, стреляет куда смотришь', way: 'bullet', rpm: 540, mag: 150, load: 5, G: HMG, at: 'rws', snd: ['mg', 0.58, 1.1] }, { id: 'fog', name: 'M250', kind: 'дымовая завеса вокруг танка', way: 'smoke', load: 14 }],
  ka52: [{ id: 'gun', name: '2А42', kind: 'автопушка 30 мм', way: 'auto', rpm: 550, mag: 120, load: 7, v: 960, fan: 0.0035, snd: 1 }, { id: 'nar', name: 'С-8', kind: 'НУРС 80 мм, 40 штук', way: 'pod', rpm: 640, mag: 40, load: 9, model: 's8', round: 's8', fan: 0.016 }, { id: 'big', name: 'С-13', kind: 'НУРС 122 мм, проламывает бетон', way: 'pod', rpm: 260, mag: 10, load: 9, model: 's13', round: 's13', fan: 0.010 }, { id: 'atgm', name: '«Вихрь»', kind: 'ПТУР, летит туда, куда смотришь', way: 'guide', rpm: 40, mag: 12, load: 15, model: 'metis', round: 'stugna', v: 120, vmax: 420 }, { id: 'tbar', name: '«Атака»-Ф', kind: 'ПТУР с объёмным взрывом внутри здания', way: 'guide', rpm: 30, mag: 4, load: 12, model: 'metis', round: 'kornet', v: 120, vmax: 380 }, { id: 'flare', name: 'Ловушки', kind: 'тепловые ловушки', way: 'flare', load: 8 }],
  ah64: [{ id: 'gun', name: 'M230', kind: 'автопушка 30 мм, ходит за взглядом', way: 'auto', rpm: 625, mag: 120, load: 7, v: 805, fan: 0.005, snd: 0.9 }, { id: 'nar', name: 'Hydra 70', kind: 'НУРС 70 мм, 38 штук', way: 'pod', rpm: 560, mag: 38, load: 9, model: 's8', round: 's8', fan: 0.014 }, { id: 'atgm', name: 'Hellfire', kind: 'AGM-114K, ПТУР, летит туда, куда смотришь', way: 'guide', rpm: 40, mag: 8, load: 15, model: 'hellfire', round: 'stugna', v: 110, vmax: 400 }, { id: 'tbar', name: 'Hellfire N', kind: 'AGM-114N, объёмный взрыв внутри здания', way: 'guide', rpm: 30, mag: 4, load: 12, model: 'hellfire', round: 'kornet', v: 110, vmax: 400 }, { id: 'jagm', name: 'JAGM', kind: 'захват точки, удар сверху', way: 'guide', top: true, rpm: 30, mag: 4, load: 14, model: 'hellfire', round: 'jav', v: 90, vmax: 300 }, { id: 'flare', name: 'Ловушки', kind: 'тепловые ловушки', way: 'flare', load: 8 }],
};
const MAIN = new Set(['shell', 'dart', 'tube', 'canister']);
export const FLEET = [['t90', 'Т-90М', 'танк, пушка 125 мм'], ['m1', 'M1A2 SEPv3', 'танк «Абрамс», пушка 120 мм'], ['ka52', 'Ка-52', '«Аллигатор», соосные винты'], ['ah64', 'AH-64E', '«Апач» с радаром над винтом']];
/** Сколько прочности снимает: у танков лоб крепкий, корма и крыша слабые. */
const BITE = { heat: 0.34, tandem: 0.5, metis: 0.62, jav: 0.9, rpg26: 0.28, at4: 0.3, rpg29: 0.6, rpg28: 0.75, nlaw: 0.8, stugna: 0.72, kornet: 0.6, rkg3: 0.4, fpv: 0.4, tbg: 0.16, shmel: 0.2, dart: 0.8, ...Object.fromEntries(Object.entries(JOLT).map(([k, v]) => [k, v.war])) };

export class War {
  constructor(game) {
    this.g = game; this.list = []; this.byHandle = new Map(); this.me = null; this.jobs = []; this.v = new V(); this.w = new V(); this.d = new V(); this.look = new V(0, 0, -1); this.goal = new V(); this.bits = [];
    this.ui = { root: $('ride'), info: $('rideInfo'), bar: $('rideBar'), dot: $('rideDot'), btn: $('tRide'), cab: $('tCab'), plan: $('ridePlan'), hp: $('rideHp').firstElementChild, load: $('rideLoad').firstElementChild }; this.zoom = 0; const [hx, hz] = MAP.half; this.edge = [hx + 220, hz + 220]; this.t = 0;
  }

  // ---------------------------------------------------------------- появление
  /** Поставить машину. Файл модели и шейдер готовятся в фоне, игра в это время идёт. */
  async spawn(id, x, z, yaw = 0, y = null) {
    const { g } = this; const K = await load(id); if (this.gone) return null; g.city.expect(x, z, 4); y ??= Math.max(g.env.height(x, z), 0); const u = new (K.info.heli ? Heli : Tank)(this, id, K, [x, y + 0.12, z], yaw); u.arms = ARMS[id].map((a) => ({ ...a, left: a.mag || 1, wait: 0, cool: 0 })); u.arm = 0; u.born = this.t; u.read(); u.m.root.visible = false;
    await u.harm.prepare(); this.list.push(u); u.update(0.001); try { const r = g.renderer, T = r.getRenderTarget(); r.setRenderTarget(g.post.composer.renderTarget1); const p = r.compileAsync(u.m.root, g.camera, g.scene); r.setRenderTarget(T); await Promise.race([p, new Promise((f) => setTimeout(f, 2500))]); } catch (e) { console.warn('шейдер техники', e.message); } u.m.root.visible = true; g.shadowDirty = true; if (this.list.filter((q) => !q.crew).length > 6) this.remove(this.list.find((q) => q !== u && !q.crew)); return u;
  }
  /** Оторванный кусок: падает, лежит; самые старые убираются, когда их слишком много. */
  bit(b) { this.bits.push(b); if (this.bits.length > 90) this.toss(this.bits.shift()); this.g.shadowDirty = true; return b; }
  toss({ o, rb, geo }) { this.g.scene.remove(o); this.g.world.removeRigidBody(rb); geo?.dispose(); o.traverse((q) => q.isInstancedMesh && q.dispose()); }
  remove(u) { const i = this.list.indexOf(u); if (i < 0) return; if (this.me === u) this.leave(true); this.list.splice(i, 1); this.bits = this.bits.filter((b) => b.u !== u || (this.toss(b), false)); u.remove(); this.g.shadowDirty = true; }
  clear() { if (this.me) this.leave(true); while (this.list.length) this.remove(this.list[0]); for (const b of this.bits.splice(0)) this.toss(b); this.jobs.length = 0; }

  /** «Заново»: подбитое убрать, целое починить и поставить на ровную землю. */
  reset() { for (const u of [...this.list]) { if (u.dead || u.harm.torn) { const t = u.dead ? null : [u.id, u.pos.x, u.pos.z, u.yaw]; this.remove(u); if (t) this.spawn(...t); continue; } u.hp = 1; u.harm.heal(); u.m.state.dust.value = 0; for (const a of u.arms) a.left = a.mag || 1, a.wait = 0; if (u.K.info.heli && u.alt > 2) continue; const t = u.rb.translation(); u.rb.setTranslation({ x: t.x, y: 0.35, z: t.z }, true); u.rb.setRotation({ x: 0, y: Math.sin(u.yaw / 2), z: 0, w: Math.cos(u.yaw / 2) }, true); u.rb.setLinvel({ x: 0, y: 0, z: 0 }, true); u.rb.setAngvel({ x: 0, y: 0, z: 0 }, true); u.cars?.clear(); } }
  /** Перенести вместе с машиной. */
  warp(x, y, z) { const u = this.me; u.rb.setTranslation({ x, y: y + (u.K.info.heli && u.alt > 2 ? 12 : 0.5), z }, true); u.rb.setRotation({ x: 0, y: Math.sin(u.yaw / 2), z: 0, w: Math.cos(u.yaw / 2) }, true); u.rb.setLinvel({ x: 0, y: 0, z: 0 }, true); u.rb.setAngvel({ x: 0, y: 0, z: 0 }, true); u.read(); this.far = null; }

  /** Машина, в которую можно сесть отсюда. */
  near() { const P = this.g.player.pos; let best = null, m = 1e9; for (const u of this.list) { if (u.dead || u.lost) continue; const d = Math.hypot(u.pos.x - P.x, u.pos.z - P.z), h = P.y - u.pos.y; if (d < 7.5 && d < m && h > -3 && h < 6) { m = d; best = u; } } return best; }
  toggle() { if (this.me) this.leave(); else { const u = this.near(); if (u) this.enter(u); } }
  enter(u) {
    const { g } = this, P = g.player; if (this.me || g.drone.on) return; this.me = u; u.crew = true; u.rb.wakeUp(); P.still = true; P.ride = u; P.fly = false; P.collider.setEnabled(false); g.aimHeld = g.fireHeld = g.fireTap = false; P.keys.delete('KeyC'); g.rpg.aimLock = true; P.yaw = u.yaw - Math.PI / 2 + (u.aimYaw || 0); P.pitch = -0.08; if (u.K.info.heli) { u.head = u.yaw; u.cab ??= new Cab(u); this.ui.cab.hidden = false; } this.zoom = 0; this.far = null; document.body.classList.add('ride'); document.body.classList.toggle('air', !!u.K.info.heli); this.ui.root.hidden = false; this.bar();
    g.hud.hint(u.K.info.heli ? (g.touch ? 'Стрелки — вверх и вниз, стик — лететь, взгляд поворачивает' : 'Пробел — вверх, C — вниз, W A S D — лететь, мышь поворачивает') : g.touch ? 'Стик — ехать и поворачивать, взгляд наводит башню' : 'W S — ехать, A D — поворачивать, мышь наводит башню, E — выйти', 5); g.audio.lock();
  }
  leave(fast = false) {
    const u = this.me, { g } = this, P = g.player; if (!u) return; this.me = null; u.cab?.show(false); this.ui.cab.hidden = true; document.body.classList.remove('cabin'); u.crew = false; u.gas = u.turn = 0; u.ctl = [0, 0, 0]; u.look = null; P.still = false; P.ride = null; P.collider.setEnabled(true); g.rpg.aimLock = false; g.aimHeld = false; document.body.classList.remove('ride', 'air', 'sight'); this.ui.root.hidden = true; const a = u.at([0.3, 0.2, u.K.info.W / 2 + 1.1], new V()), air = u.K.info.heli && u.alt > 2.5 && !u.dead;
    if (air) { P.fly = true; P.pos.copy(a); P.vel.set(0, 0, 0); P.vy = 0; P.sync(); if (!fast) g.hud.hint('Вертолёт садится сам', 3); } else P.put(a.x, Math.max(a.y, g.env.height(a.x, a.z)), a.z, g.world, g.physics.R); P.keys.delete('KeyC');
  }
  /** Из кабины или со стороны. */
  cabin() { if (!this.me?.cab) return; this.inCab = !this.inCab; this.far = null; this.g.audio.click(); this.g.touch?.buzz(12); }
  /** Кнопки оружия. */
  bar() {
    const { bar } = this.ui, u = this.me; bar.innerHTML = ''; u.arms.forEach((a, i) => { const b = document.createElement('button'); b.type = 'button'; b.dataset.key = i + 1; b.innerHTML = `<b>${a.name}</b><span></span>`; b.setAttribute('aria-label', `${a.name}, ${a.kind}`); b.setAttribute('aria-pressed', i === u.arm); b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); this.pick(i); }); bar.append(b); });
  }
  pick(i) { const u = this.me; if (!u?.arms[i]) return; u.arm = i; [...this.ui.bar.children].forEach((b, k) => b.setAttribute('aria-pressed', k === i)); this.g.hud.hint(u.arms[i].kind, 2); this.g.audio.click(); this.g.touch?.buzz(12); }

  // ---------------------------------------------------------------- каждый шаг и каждый кадр
  step(h) { for (const u of this.list) u.step(h); }

  /** Управление и стрельба. */
  drive(dt, sim) {
    const u = this.me, { g } = this, P = g.player; if (!u || sim <= 0) return; if (u.dead) return; const [f, s, up] = P.sticks(), I = u.K.info; u.t += sim;
    const pt = P.pitch + (this.seat ? this.dip : 0), cp = Math.cos(pt); this.look.set(-Math.sin(P.yaw) * cp, Math.sin(pt), -Math.cos(P.yaw) * cp); const near = g.camera.position, skip = this.zoom > 0.5 ? 0 : 1; this.goal.copy(near).addScaledVector(this.look, 420); const q = u.cast(near, this.look, 420), dist = q ? q.timeOfImpact : 420; if (q && dist > 3 * skip) this.goal.copy(near).addScaledVector(this.look, dist); this.range = q ? u.pos.distanceTo(this.goal) : 0;
    const a = u.arms[u.arm]; if (I.heli) { u.ctl = [f, s, up]; u.boost = P.run || P.keys.has('ShiftLeft'); u.head = P.yaw + Math.PI / 2; u.look = this.look; u.aim(this.goal, sim); } else { u.gas = lerp(u.gas, f, 1 - Math.exp(-sim * 5)); if (Math.abs(u.gas - f) < 0.02) u.gas = f; u.turn = s; const t = a.way === 'shell' ? u.pos.distanceTo(this.goal) / a.v : 0; u.look = this.look; u.aim(this.goal, sim, 4.9 * t * t); }
    for (const w of u.arms) { w.cool -= sim; if (w.wait > 0 && (w.wait -= sim) <= 0) { w.left = w.mag || 1; if (w === a && !w.mag) g.audio.stick([u.pos.x, u.pos.y + 1, u.pos.z]); if (w.id === 'atgm') this.racks(u, w); } }
    if (g.fireHeld || g.fireTap) { if (a.wait <= 0 && a.cool <= 0) this.shoot(u, a); if (!a.rpm || a.way === 'guide') g.fireHeld = false; } g.fireTap = false;
  }
  reloadK() { return clamp(this.g.rpg.cfg.reload / 2.1, 0, 3); }

  shoot(u, a) {
    const { g } = this, I = u.K.info; if (a.way === 'smoke' || a.way === 'flare') { a.left = 0; a.wait = Math.max(1, a.load * this.reloadK()); this[a.way](u); return; }
    if (MAIN.has(a.way)) {
      if (!u.harm.ok('gun') || !u.harm.ok('ammo')) { g.hud.hint(u.harm.ok('gun') ? 'Боекомплект сгорел, нужен ремонт' : 'Ствол погнут, нужен ремонт', 1.5); a.cool = 0.6; return; }
      const p = u.tip(I.muzzle, new V()), d = u.bore(new V()); this.blastOff(u, p, d); g.cause('heat'); a.wait = Math.max(0.05, a.load * this.reloadK()); for (const w of u.arms) if (w !== a && MAIN.has(w.way)) { w.wait = a.wait; w.load2 = a.load; } a.load2 = a.load; a.left = 0;
      if (a.way === 'shell') { g.cause(a.round || 'heat'); g.rpg.send(a.round || 'warhe', p, d, { v0: a.v, vmax: a.v, drop: 9.81, puff: false, spin: 0, by: a.round || 'heat', model: 'shell' }); } else if (a.way === 'tube') { const q = g.rpg.send(a.round, p, d, { v0: a.v, vmax: a.vmax, guide: 'look', spin: 3, by: 'stugna', model: a.model }); q.shape = 1; } else if (a.way === 'canister') this.canister(p, d); else this.dart(u, p, d); return;
    }
    a.cool = 60 / a.rpm; if (--a.left <= 0) a.wait = Math.max(0.05, a.load * this.reloadK());
    if (a.way === 'bullet') { // спаренный — вдоль пушки, крышевой — куда смотришь
      const roof = a.at === 'rws', m = u.m.mesh.rws, p = roof ? m.localToWorld(new V(1.15, 0.13, 0)) : u.tip(I.coax, new V()), d = roof ? this.goal.clone().sub(p).normalize() : u.bore(new V()); d.x += rr(-1, 1) * 0.0022; d.y += rr(-1, 1) * 0.0022; d.z += rr(-1, 1) * 0.0022; d.normalize(); const o = p.clone().addScaledVector(d, 0.2); g.guns.bullet(o, p, d, a.G, true); g.audio.shot(...a.snd); this.puff(p, d, roof ? 1.4 : 0.9); this.flash(p, roof ? 120 : 60); this.shellOut(u, p, roof ? 0.05 : 0.03); return;
    }
    if (a.way === 'auto') { if (!u.harm.ok('gun')) { a.left++; g.hud.hint('Пушка разбита', 1); a.cool = 0.5; return; } const p = u.tip(I.muzzle, new V()), d = this.goal.clone().sub(p).normalize(), b = u.bore(new V()); if (d.dot(b) < 0.985) d.copy(b); d.x += rr(-1, 1) * a.fan; d.y += rr(-1, 1) * a.fan; d.z += rr(-1, 1) * a.fan; d.normalize(); this.cannon(u, p, d, a); return; }
    const N = a.way === 'pod' ? I.rails.filter((r) => r.kind === 'rocket') : I.rails.filter((r) => r.kind === 'guided'), k = a.left, side = k % 2 ? 1 : -1, r = N[(k >> 1) % N.length], p = u.at([r.x + 1.0, r.y, r.z * side], new V()), to = this.goal.clone().sub(p).normalize(), nose = this.v.copy(u.fwd); if (to.dot(nose) < 0.86) to.lerp(nose, 0.6).normalize();
    if (a.way === 'pod') { to.x += rr(-1, 1) * a.fan; to.y += rr(-1, 1) * a.fan + 0.004; to.z += rr(-1, 1) * a.fan; to.normalize(); g.cause(a.round); const q = g.rpg.send(a.round, p, to, { v0: 150, vmax: 620, drop: 2, spin: 12, by: a.round, model: a.model }); q.v.add(u.vel); g.audio.launch(p, a.round === 's13' ? 0.85 : 0.55); this.puff(p, to.clone().negate(), 3); return; }
    const top = a.top && this.range; if (a.top && !top) { a.left++; a.cool = 0.4; g.hud.hint('Нет цели: наведи на дом или землю', 1.5); return; } g.cause(a.round); const q = g.rpg.send(a.round, p, to, { v0: a.v, vmax: a.vmax, spin: 3, by: a.round, model: a.model, ...(top ? { guide: 'top', goal: this.goal.clone(), far: p.distanceTo(this.goal) } : { guide: 'look' }) }); q.v.add(u.vel); q.shape = 1; g.audio.launch(p, 0.9); this.puff(p, to.clone().negate(), 6); if (a.id === 'atgm') this.racks(u, a);
  }
  /** Ракеты на пилонах: выпущенных больше не видно. */
  racks(u, a) { const im = u.m.inst.missile; if (!im) return; const n = im.seats.length, M = new THREE.Matrix4(); for (let i = 0; i < n; i++) { const s = im.seats[(i * 7) % n], k = (i * 7) % n; if (i < a.left) M.makeTranslation(...s); else M.makeScale(0, 0, 0); im.setMatrixAt(k, M); } im.instanceMatrix.needsUpdate = true; }

  /** Картечь: сноп шариков конусом. */
  canister(p, d) { const { g } = this, v = this.w; for (let i = 0; i < 46; i++) { const a = R1() * 6.283, s = R1() ** 0.5 * 0.075; v.set(Math.cos(a), Math.sin(a), 0).cross(d).normalize().multiplyScalar(s); const q = d.clone().add(v).normalize(); g.guns.bullet(p, p, q, PELLET, i % 6 === 0); } }
  /** Дымовые гранаты веером, завеса висит секунд двадцать. */
  smoke(u) {
    const { g } = this, base = u.yaw + (u.aimYaw || 0); g.audio.launch(u.pos, 0.6); for (let i = 0; i < 9; i++) { const a = base + (i - 4) * 0.34, p = u.at([1, 2.4, 0], new V()); for (let k = 0; k < 6; k++) g.fx.add(p.x, p.y, p.z, Math.cos(a) * (18 + k), 7 + k * 0.4, -Math.sin(a) * (18 + k), { life: 0.7, s0: 0.1, s1: 0.5, c: [0.7, 0.7, 0.7], a: 0.4, t: k < 2 ? 1 : 0, cool: 5, drag: 0.4, lift: -4 });
      this.jobs.push({ t: 0.75 + i * 0.03, fn: () => { const x = p.x + Math.cos(a) * 14, z = p.z - Math.sin(a) * 14, y = g.env.height(x, z); g.fx.sparks(x, y + 2.5, z, 26, { speed: 8, temp: 1.2, life: 0.6 }); for (let k = 0; k < 13; k++) { const b = R1() * 6.283, s = rr(0.5, 4.5), w = rr(0.68, 0.8); g.fx.add(x, y + rr(0.3, 2.4), z, Math.cos(b) * s, rr(-0.2, 1.1), Math.sin(b) * s, { wait: k * 0.22, life: rr(14, 24), s0: 0.6, s1: rr(3.6, 6), c: [w, w, w * 1.01], a: 0.5, drag: 1.1, lift: 0.05, swirl: 0.7 }); } } }); }
  }
  /** Тепловые ловушки: горящие шашки вниз и в стороны. */
  flare(u) {
    const { g } = this; for (let i = 0; i < 16; i++) this.jobs.push({ t: (i >> 1) * 0.16, fn: () => { const s = i % 2 ? 1 : -1, p = u.at([-2.5, 1.6, s * 0.9], new V()), v = new V(-u.fwd.x * 6 + u.right.x * s * rr(9, 14) + u.vel.x, rr(-1, 4), -u.fwd.z * 6 + u.right.z * s * rr(9, 14) + u.vel.z); g.audio.launch(p, 0.25); for (let k = 0; k < 26; k++) this.jobs.push({ t: k * 0.09, fn: () => { const t = k * 0.09, x = p.x + v.x * t * 0.9, y = p.y + v.y * t - 3.6 * t * t, z = p.z + v.z * t * 0.9; if (y < g.env.height(x, z)) return; g.fx.add(x, y, z, v.x * 0.4, -2, v.z * 0.4, { life: 0.22, s0: 0.5, s1: 0.25, c: [0.9, 0.8, 0.6], a: 1, t: 2, cool: 1.5, drag: 1 }); g.fx.add(x, y, z, rr(-0.5, 0.5), rr(-0.4, 0.6), rr(-0.5, 0.5), { life: rr(2, 4.5), s0: 0.25, s1: rr(1, 2), c: [0.78, 0.78, 0.76], a: 0.3, drag: 1, lift: 0.2, swirl: 0.6 }); if (k % 5 === 0) this.flash(p.clone().set(x, y, z), 260); } }); } });
  }
  flash(p, k) { const { g } = this; g.flash.position.copy(p); g.flash.intensity = Math.max(g.flash.intensity, k); g.flashK = 26; }
  puff(p, d, k) { const { g } = this; for (let i = Math.round(2 + k); i > 0; i--) g.fx.add(p.x, p.y, p.z, d.x * rr(1, 9) * k ** 0.5 + rr(-0.6, 0.6), d.y * rr(1, 9) * k ** 0.5 + rr(-0.3, 0.8), d.z * rr(1, 9) * k ** 0.5 + rr(-0.6, 0.6), { life: rr(0.4, 1.1), s0: 0.06 * k ** 0.4, s1: rr(0.3, 0.7) * k ** 0.5, c: [0.58, 0.57, 0.55], a: 0.24, t: i < 2 ? 1 : 0, cool: 22, drag: 5, lift: 0.3 }); }
  shellOut(u, p, s) { const { g } = this, r = u.right; g.rubble.emit('piece', p.x - u.fwd.x * 0.9, p.y + 0.05, p.z - u.fwd.z * 0.9, r.x * 2 + u.vel.x, 1.6, r.z * 2 + u.vel.z, s * 0.25, s * 0.25, s, [0.62, 0.42, 0.14], L.METAL, null, 20); }

  /** Выстрел танковой пушки: огонь из ствола, дым, пыль с земли, откат всей машины. */
  blastOff(u, p, d) {
    const { g } = this, { fx } = g; u.kick = 1; g.audio.shot('cannon', rr(0.92, 1.02), 1.25); g.player.shake(this.zoom > 0.5 ? 0.45 : 0.55, 0.8); g.touch?.buzz(70); this.flash(p, 1500); u.rb.applyImpulseAtPoint({ x: -d.x * 42000, y: -d.y * 20000, z: -d.z * 42000 }, { x: p.x - d.x * 4, y: p.y + 0.3, z: p.z - d.z * 4 }, true); g.env.birds.scare({ x: p.x, y: p.y, z: p.z }, 120); gust(p, 2.6);
    for (let i = Math.round(10 * fx.mult) + 6; i > 0; i--) { const s = rr(6, 46); fx.add(p.x, p.y, p.z, d.x * s + rr(-3, 3), d.y * s + rr(-2, 2.5), d.z * s + rr(-3, 3), { life: rr(0.10, 0.26), s0: 0.3, s1: rr(0.9, 1.9), c: [0.10, 0.08, 0.06], a: 0.95, t: rr(1.1, 1.5), cool: 3, drag: 9 }); }
    for (let i = Math.round(16 * fx.mult) + 5; i > 0; i--) { const s = rr(2, 26), c = rr(0.5, 0.64); fx.add(p.x + d.x * 0.4, p.y, p.z + d.z * 0.4, d.x * s + rr(-3.5, 3.5), d.y * s + rr(-1, 2.5), d.z * s + rr(-3.5, 3.5), { life: rr(1.2, 3.6), s0: 0.4, s1: rr(1.6, 3.6), c: [c, c * 0.98, c * 0.95], a: 0.34, drag: 4.2, lift: 0.35, swirl: 0.8 }); }
    const y = g.env.height(p.x, p.z); if (p.y - y < 4) for (let i = Math.round(16 * fx.mult); i > 0; i--) { const a = R1() * 6.283, v = rr(3, 11); fx.add(p.x + Math.cos(a) * 1.2, y + 0.15, p.z + Math.sin(a) * 1.2, Math.cos(a) * v + d.x * 3, rr(0.4, 1.8), Math.sin(a) * v + d.z * 3, { life: rr(1.2, 2.8), s0: 0.4, s1: rr(1.4, 2.8), c: MOOD.season === 2 ? [0.82, 0.84, 0.87] : [0.44, 0.40, 0.34], a: 0.28, drag: 2.4, lift: 0.1, swirl: 0.6 }); }
    fx.sparks(p.x, p.y, p.z, 24, { dir: [d.x * 2, d.y * 2, d.z * 2], speed: 16, spread: 0.4, temp: 1.2, size: 0.02, life: 0.4 }); g.shock = { p: p.clone(), k: 0.9 }; g.shockT = 0;
  }

  /** Бронебойная стрела: полтора километра в секунду, насквозь через всё, взрыва нет. */
  dart(u, p, d) {
    const { g } = this, { D } = g, P = [p.x, p.y, p.z], dir = [d.x, d.y, d.z], h = u.cast(p, d, 400); g.guns.streaks.push({ p: p.clone(), d: d.clone(), l: h ? h.timeOfImpact : 400, s: 0 }); for (const s of [0, 2.1, 4.2]) g.rubble.emit('piece', p.x + d.x, p.y, p.z + d.z, d.x * 60 + Math.cos(s) * 7, d.y * 60 + Math.sin(s) * 7 + 2, d.z * 60 + Math.cos(s) * 5, 0.05, 0.03, 0.22, [0.2, 0.2, 0.2], L.METAL, null, 12);
    if (!h) return; const far = h.timeOfImpact, o = p.clone().addScaledVector(d, far - 0.1); g.throughGlass(p, o); g.city.poke(h.collider.handle, 1000); const T = this.byHandle.get(h.collider.handle); if (T) { this.struck(T, 'dart', o, d); return; }
    D.after(far / 1500, () => {
      const path = D.pierce([o.x, o.y, o.z], dir, { R: 0.34, reach: 34, layers: 12 }); let last = o.clone();
      path.forEach((q, i) => { D.after(i * 0.012, () => {
        const c = q.obj, t = [q.p[0], q.p[1], q.p[2]]; g.fx.sparks(...t, 50, { dir: dir.map((v) => v * 1.3), speed: 26, spread: 0.45, temp: 1.3, size: 0.02, life: 0.7 }); g.fx.dust(t[0], t[1], t[2], dir[0] * 7, 0.6, dir[2] * 7, 1.1, [0.5, 0.48, 0.44], true); if (c?.el) { D.explode(t, dir, { R: 0.62, jet: 0.35, glass: 2.5, decor: 0.7, push: 0.9, bias: 2.8, props: 1.1 }); g.rubble.burst({ pos: t, vel: dir.map((v) => v * 12), spread: 0.2, count: 34, kind: c.el.reinf ? 'concrete' : 'brick', size: 0.09, fan: 3.5 }); }
        const K = g.env.cars, car = K.byHandle.get(q.handle); if (car) { K.dent(car, K.local(car, t), dir, 0.8, 0.4); K.breakGlass(car, dir.map((v) => v * 5)); car.rb.applyImpulseAtPoint({ x: d.x * 5200, y: 1400, z: d.z * 5200 }, { x: t[0], y: t[1], z: t[2] }, true); for (let j = 1; j <= 6; j++) if (R1() < 0.35) K.tear(car, j, [t[0] - d.x, t[1], t[2] - d.z], 7); car.tank = Math.min(car.tank, rr(1, 6)); g.fire.car(car, 0.4); } const W = this.byHandle.get(q.handle); if (W) this.struck(W, 'dart', new V(...t), d); g.env.struck(q.handle, 9000, t);
        if (!c && !car && t[1] < 0.3 + g.env.height(t[0], t[2]) && !g.env.inHouse(t[0], t[2])) { g.env.crater(t[0], t[2], 0.5, 0.5); g.soil(t[0], t[2], 0.6); } }); last.set(...q.p); }); g.audio.impact([o.x, o.y, o.z], 90000, 'concrete'); g.player.shake(clamp(0.25 - far / 400, 0.03, 0.25));
    });
  }

  /** Автопушка: снаряд летит почти мгновенно, но взрывается с настоящей задержкой. */
  cannon(u, p, d, a) {
    const { g } = this, h = u.cast(p, d, 420), l = h ? h.timeOfImpact : 420, o = p.clone().addScaledVector(d, l); g.guns.streaks.push({ p: p.clone(), d: d.clone(), l, s: 0 }); g.audio.shot('auto', 0.96 * a.snd, 0.8); this.flash(p, 220); this.puff(p, d, 2.4); g.player.shake(0.05, 0.22); g.touch?.buzz(12); this.shellOut(u, p, 0.085); u.rb.applyImpulse({ x: -d.x * 260, y: 0, z: -d.z * 260 }, true); if (!h) return; const n = { x: h.normal.x, y: h.normal.y, z: h.normal.z }, H = h.collider.handle; g.city.poke(H, 900);
    g.D.after(l / a.v, () => { g.throughGlass(p, o); g.cause('gsh'); const T = this.byHandle.get(H); if (T) { T.harm.strike(o, d, 'auto', T.K.info.heli ? 1.6 : 0.4); this.hurt(T, T.K.info.heli ? 0.07 : 0.010); g.fx.sparks(o.x, o.y, o.z, 14, { speed: 9 }); g.audio.clang([o.x, o.y, o.z], 0.7); } const c = g.D.byCollider.get(H); g.detonate(o.addScaledVector(d, -0.05), d.clone(), n, 'gsh', { hit: !!c, size: 1.15 }); if (c?.el && !c.cluster && R1() < 0.5) g.D.explode([o.x, o.y, o.z], [d.x, d.y, d.z], { R: 0.5, jet: 0.25, glass: 1.5, decor: 0.5, push: 0.4, bias: 2, props: 0.8 }); });
  }

  // ---------------------------------------------------------------- попадания
  /** Граната или снаряд долетели. true — дальше разбираться не надо. */
  landed(h) {
    const { g } = this, T = h.collider && this.byHandle.get(h.collider.handle); if (h.round === 'warhe') {
      const { p, dir, n } = h, c = h.collider && g.D.byCollider.get(h.collider.handle); g.cause('heat'); if (T) this.struck(T, 'he', p, dir); let q = p.clone();
      if (c?.el && c.el.t < 0.5 && !c.cluster) { g.D.pierce([p.x, p.y, p.z], [dir.x, dir.y, dir.z], { R: 0.36, reach: 0.8, layers: 1 }); q.addScaledVector(dir, c.el.t / Math.max(0.35, Math.abs(dir.x * n.x + dir.y * n.y + dir.z * n.z)) + 0.55); } // взрыватель с замедлением: рвётся уже внутри
      g.detonate(q, dir, n, 'shell', { hit: !!c, size: 0.92 }); return true; }
    if (!T) return false; this.struck(T, h.round, h.p, h.dir); const jet = BITE[h.round] && h.round !== 'tbg' && h.round !== 'shmel' && (!JOLT[h.round] || JOLT[h.round].jet); if (!jet) return false; g.detonate(h.p, h.dir, h.n, 'heat', { hit: false }); g.fx.sparks(h.p.x, h.p.y, h.p.z, 70, { dir: [h.n.x, h.n.y, h.n.z], speed: 20, temp: 1.3, size: 0.022, life: 0.9 }); return true;
  }
  struck(T, round, p, d) {
    let k = BITE[round] ?? 0.1; if (round === 'he') k = 0.3; if (!k) return; const J = JOLT[round]; if (T.K.info.heli) k = Math.max(0.5, k * 1.8); else { const a = T.local(p, this.v), side = d.dot(T.fwd), top = d.y < -0.7; k *= top ? 1.5 : side < -0.6 && a.x > 0 ? 0.55 : side > 0.5 ? 1.5 : 1.1; } this.g.audio.clang([p.x, p.y, p.z], 1); const kind = round === 'he' || round === 'tbg' || round === 'shmel' || round === 'kornet' || (J && !J.jet) ? 'he' : round === 'dart' ? 'dart' : 'heat'; T.harm.strike(p, d, kind, clamp(k / (BITE[round] ?? 0.3), 0.5, 1.5)); this.hurt(T, k * (T.K.info.heli ? 0.8 : 0.62));
  }
  /** Взрыв рядом. */
  blast(p, kg) {
    for (const u of [...this.list]) { const c = this.v.copy(u.pos); c.y += 1.2; const d = Math.max(0, c.distanceTo(p) - 2.4), r = 5 * kg ** (1 / 3) * (u.K.info.heli ? 1.7 : 1); if (d > r || kg < 0.3) continue; const k = (1 - d / r) ** 2, W = k * clamp(kg / (u.K.info.heli ? 5 : 16), 0.05, 2); if (W > 0.05 && !(u.wrecking || u === this.from)) u.harm.wave(p, W); u.sent = null; this.hurt(u, k * (u.K.info.heli ? 1.6 : 1) * clamp(kg / (u.K.info.heli ? 9 : 22), 0.04, 2.2)); const M = u.rb.mass(), j = Math.min(9, 0.9 * kg ** 0.55 * k * (u.K.info.heli ? 4 : 1)); c.sub(p).normalize(); u.rb.applyImpulseAtPoint({ x: c.x * j * M, y: Math.abs(c.y) * j * M * 0.7 + j * M * 0.25, z: c.z * j * M }, { x: u.pos.x - c.x, y: u.pos.y + 0.6, z: u.pos.z - c.z }, true); }
  }
  /** soft — покалечилась о стену или дерево: не взрывается, остаётся лежать разбитой. */
  hurt(u, k, soft = false) {
    if (u.dead || k <= 0.001) return; u.hp -= k; if (u === this.me) this.g.hurt = Math.max(this.g.hurt || 0, Math.min(0.8, k * 1.4)); if (u.hp > 0) return; u.hp = 0; u.dead = true; u.deadAt = u.t; u.gas = u.turn = 0; const mine = u === this.me;
    if (u.K.info.heli) { u.soft = soft; if (!soft) this.boomAt(u, 0.5); if (mine) this.g.hud.hint(soft ? 'Вертолёт разбит' : 'Подбит! Падаем', 3); } else { this.wreck(u); } void mine;
  }
  boomAt(u, k) { const { g } = this, p = u.at([-1, 1.8, 0], new V()); g.fx.fireball(p.x, p.y, p.z, k); g.audio.explosion([p.x, p.y, p.z], 1); g.player.shake(0.4); }

  /** Разбилась, но не сгорела: моторы дымят, экипаж вылезает. */
  husk(u) { u.mute(); u.harm.smoke = 50; for (const k of ['engL', 'engR']) if (R1() < 0.7) u.harm.mods[k].hp = 0; if (u === this.me) { this.leave(true); this.g.hurt = 0.7; } }
  /** Сгорела: боекомплект рвёт, башню срывает, остов дымит. */
  wreck(u, wait = null) {
    const { g } = this, I = u.K.info, mine = u === this.me; u.dead = true; u.ash = 0; u.mute(); if (mine) { this.leave(true); g.hurt = 1; g.player.push(rr(-3, 3), 4, rr(-3, 3)); } g.cause('heat');
    const go = () => { const c = u.at([0, 1.4, 0], new V()); u.wrecking = true; g.detonate(c.clone(), UP.clone().negate(), { x: 0, y: 1, z: 0 }, 'shell', { hit: false, size: I.heli ? 0.95 : 0.8 }); g.fx.fireball(c.x, c.y + 0.6, c.z, 1.1); u.wrecking = false; if (I.heli) { for (const r of I.rotors) u.harm.trim(r.part, rr(0.6, 1.6)); u.m.mesh.glass.visible = false; u.rev = 0; for (const s of [1, -1]) if (R1() < 0.6) u.harm.snapWing(s); if (R1() < 0.7) u.harm.snapTail(); u.harm.tear('hull', new V(rr(-1, 1), 2, 0), 2.6, new V(0, 4, 0), { n: 10, big: 2.8 }); u.harm.dent('hull', new V(rr(-0.5, 1), 2.6, rr(-0.5, 0.5)), new V(0, -1, 0), 2.6, 0.9, 1.3); } else u.harm.tear('hull', new V(rr(-2, 2), 1.3, rr(-1, 1)), 1.8, new V(0, 5, 0), { n: 7 }); if (I.heli) void 0; else if (u.id === 't90' && !u.lost) this.pop(u); u.blaze = rr(55, 90); u.glow = 0; g.env.mark(c.x, c.z, 5, 0, 0.9); };
    if (I.heli) { if (wait) { u.cook = wait; u.boom = go; } else go(); } else { u.cook = 0.9; u.boom = go; } // сначала из люков бьёт пламя
  }
  /** Башню срывает и кидает. */
  pop(u) {
    const { g } = this, R = g.physics.R, t = u.m.mesh.turret, p = t.getWorldPosition(new V()), q = t.getWorldQuaternion(new THREE.Quaternion()), o = new THREE.Group(); g.scene.attach(t); o.position.copy(p); o.quaternion.copy(q); g.scene.add(o); o.attach(t); const rb = g.world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(p.x, p.y + 0.1, p.z).setRotation(q).setLinvel(rr(-3.5, 3.5), rr(8, 12.5), rr(-3.5, 3.5)).setAngvel({ x: rr(-2.5, 2.5), y: rr(-2, 2), z: rr(-2.5, 2.5) }).setAngularDamping(0.2)); g.world.createCollider(R.ColliderDesc.cuboid(1.9, 0.42, 1.35).setTranslation(-0.3, 0.45, 0).setMass(15000).setFriction(0.8), rb); g.world.createCollider(R.ColliderDesc.cuboid(2.3, 0.1, 0.1).setTranslation(3.6, 0.42, 0).setMass(1200), rb); u.lost = { o, rb };
  }
  burn(u, dt) {
    const { g } = this, { fx } = g, c = u.at([u.K.info.heli ? -0.5 : 0.2, 1.5, 0], new V()); if (u.cook > 0) { u.cook -= dt; if (u.K.info.heli) { for (let i = 0; i < 2; i++) fx.add(c.x + rr(-1, 1), c.y + 0.3, c.z + rr(-0.7, 0.7), rr(-0.5, 0.5), rr(1.5, 4), rr(-0.5, 0.5), { life: rr(0.5, 2.2), s0: 0.3, s1: rr(1, 2.2), c: [0.07, 0.06, 0.05], a: 0.7, t: i ? 1 : 0.2, cool: 2.2, drag: 0.8, lift: 2 }); } else for (const [x, z] of [[0.1, 0.5], [0.1, -0.5], [-2.2, 0]]) { const p = u.at([x, 2.2, z], this.v); for (let i = 0; i < 2; i++) fx.add(p.x, p.y, p.z, rr(-1, 1), rr(9, 19), rr(-1, 1), { life: rr(0.25, 0.5), s0: 0.25, s1: rr(0.8, 1.5), c: [0.1, 0.07, 0.05], a: 0.9, t: rr(1.1, 1.5), cool: 2.6, drag: 1.5, lift: 3 }); } if (!u.roar && !u.K.info.heli) { u.roar = true; g.audio.launch(c, 1); } if (u.cook <= 0) { const f = u.boom; u.boom = null; f(); } return; }
    if (u.ash < 1) { u.ash = Math.min(1, u.ash + dt * 0.35); u.m.state.burn.value = u.ash; } if (!(u.blaze > 0)) return; u.blaze -= dt; u.glow = (u.glow || 0) - dt; if (u.glow <= 0) { u.glow = rr(5, 8); for (let i = 0; i < 2; i++) g.fire.spot(c.x + rr(-1.4, 1.4) * 1, c.y + 0.1, c.z + rr(-0.8, 0.8), rr(0.5, 0.9), 9, 0.8, true); }
    if ((u.puff = (u.puff || 0) - dt) < 0) { u.puff = 0.11 / Math.max(0.3, fx.mult); const k = clamp(u.blaze / 30, 0.2, 1); fx.add(c.x + rr(-0.8, 0.8), c.y + 0.6, c.z + rr(-0.6, 0.6), rr(-0.4, 0.4), rr(2, 4), rr(-0.4, 0.4), { life: rr(5, 9), s0: 0.6, s1: rr(2.6, 4.6), c: [0.05, 0.048, 0.045], a: 0.55 * k, t: 0.5, cool: 3, drag: 0.5, lift: 1.5, swirl: 0.9 }); }
  }

  // ---------------------------------------------------------------- камера и приборы
  update(dt, sim) {
    const { g } = this; this.t += sim; let moved = false; for (let i = this.jobs.length - 1; i >= 0; i--) if ((this.jobs[i].t -= sim) <= 0) this.jobs.splice(i, 1)[0].fn();
    for (const u of [...this.list]) { if (u !== this.me) u.t += sim; if (sim <= 0) { u.show(); continue; } if (u.update(sim) && u.near < 75) moved = true; if (u.dead) { this.burn(u, sim); if (u.lost) { const t = u.lost.rb.translation(), r = u.lost.rb.rotation(); u.lost.o.position.set(t.x, t.y, t.z); u.lost.o.quaternion.set(r.x, r.y, r.z, r.w); if (!u.lost.rb.isSleeping()) moved = true; } if (u.K.info.heli && !u.down && R1() < 0.7) { const p = u.at([-2, 2.4, 0], this.v); g.fx.add(p.x, p.y, p.z, rr(-1, 1), 1, rr(-1, 1), { life: rr(2, 4), s0: 0.5, s1: rr(1.6, 3), c: [0.06, 0.055, 0.05], a: 0.6, t: 0.9, cool: 2.2, drag: 1, lift: 0.8 }); } } this.hear(u); this.smoke(u, sim); }
    for (const b of this.bits) { if (b.rb.isSleeping()) { if (!b.calm) { b.calm = true; moved = true; } continue; } b.calm = false; moved = true; const t = b.rb.translation(), r = b.rb.rotation(); b.o.position.set(t.x, t.y, t.z); b.o.quaternion.set(r.x, r.y, r.z, r.w); }
    const near = !this.me && this.t - (this.seek || 0) > 0.2 ? ((this.seek = this.t), (this.door = this.near())) : this.me || this.door, B = this.ui.btn, text = this.me ? 'Выйти' : near ? `Сесть в ${near.K.info.name.split(' ')[0]}` : g.home?.label || ''; if (this.me) this.door = null; if (text !== this.said) { this.said = text; B.hidden = !text; B.textContent = text; B.classList.toggle('hand', !this.me && !near); if (text && !this.me && !g.touch) g.hud.hint(`E — ${text[0].toLowerCase()}${text.slice(1)}`, near ? 3 : 1.4); }
    if (this.me) { this.view(dt); this.osd(); } return moved;
  }
  /** Сизый дым выхлопа. */
  smoke(u, dt) { if (!u.crew || u.dead || u.near > 90) return; const I = u.K.info, k = I.heli ? 0.25 * u.rev : 0.25 + 0.75 * Math.abs(u.gas); if (R1() > dt * 26 * k * this.g.fx.mult) return; for (const s of I.heli ? [1, -1] : [1]) { const p = u.at([I.exhaust[0], I.exhaust[1], I.exhaust[2] * s], this.v), d = I.heli ? [-u.fwd.x * 5, 1, -u.fwd.z * 5] : u.id === 'm1' ? [-u.fwd.x * 4, 0.6, -u.fwd.z * 4] : [u.right.x * -3, 0.8, u.right.z * -3], c = u.id === 't90' && u.gas > 0.5 ? 0.16 : 0.36; this.g.fx.add(p.x, p.y, p.z, d[0] + u.vel.x * 0.5, d[1], d[2] + u.vel.z * 0.5, { life: rr(0.6, 1.6), s0: 0.14, s1: rr(0.5, 1.2), c: [c, c, c], a: 0.2 * k + 0.05, drag: 2.5, lift: 0.9, swirl: 0.6 }); } }
  hear(u) {
    const A = this.g.audio; if (!A.ctx || !A.bank?.tank || !A.bank.track || !A.bank.heli) return; const I = u.K.info, on = !u.dead && (u.crew || I.heli && u.rev > 0.02); if (!on) { if (u.snd) u.mute(); return; } const in_ = u === this.me ? 1 : 0, P = in_ ? null : [u.pos.x, u.pos.y, u.pos.z];
    if (I.heli) { u.snd ??= { rotor: A.loop('heli', 2.31) }; u.snd.rotor?.set((u.id === 'ka52' ? 0.96 : 1.04) * (0.45 + 0.55 * u.rev) * (1 + 0.05 * u.pitch), (in_ && this.inCab ? 0.5 : 0.75) * u.rev ** 1.5 * (0.85 + 0.2 * (u.pull || 0)), P); return; } const v = clamp(Math.abs(u.tv[0]) + Math.abs(u.tv[1]), 0, 40) / 40; u.snd ??= { motor: A.loop('tank', 5.1), chain: A.loop('track', 3.05) }; u.snd.motor?.set((u.id === 'm1' ? 1.22 : 0.82) * (0.72 + 0.34 * Math.abs(u.gas) + 0.25 * v), 0.42 + 0.28 * Math.abs(u.gas), P); u.snd.chain?.set(0.55 + 1.0 * v, Math.min(0.8, v * 2.2), P);
  }

  view(dt) {
    const u = this.me, { g } = this, P = g.player, c = g.camera, I = u.K.info, sight = g.aimHeld && !u.dead; this.zoom = lerp(this.zoom, sight ? 1 : 0, 1 - Math.exp(-dt * 16)); const inside = this.zoom > 0.5, seat = !inside && !!this.inCab && !!u.cab && !u.dead; document.body.classList.toggle('sight', inside); document.body.classList.toggle('cabin', seat); this.seat = seat; u.cab?.show(seat); this.ui.cab.textContent = seat ? 'Снаружи' : 'Кабина'; u.m.root.visible = !inside; if (u.lost) u.lost.o.visible = true;
    const cp = Math.cos(P.pitch), d = this.d.set(-Math.sin(P.yaw) * cp, Math.sin(P.pitch), -Math.cos(P.yaw) * cp), q = P.trauma ** 2 * P.shakeK, n = () => (R1() - 0.5) * q;
    if (inside) { const e = I.heli ? u.at([I.sight[0] + 0.5, I.sight[1], 0], this.v) : u.m.mesh.turret.localToWorld(this.v.set(I.eye[0] - I.turret[0], I.eye[1] - I.turret[1], I.eye[2])); c.position.copy(e); c.rotation.set(P.pitch + n() * 0.02, P.yaw + n() * 0.02, 0, 'YXZ'); } else if (seat) { // голова лётчика: перегрузка сдвигает, вертолёт дрожит
      const e = u.cab.C.eye, a = this.nod ??= new V(), t = this.w.copy(u.acc).applyQuaternion(u.inv), k = 1 - Math.exp(-dt * 7), hum = u.rev * (0.0006 + 0.0012 * clamp(u.pull - 1, 0, 0.4) + 0.004 * (u.ring || 0)); a.x = lerp(a.x, clamp(-t.x * 0.007, -0.06, 0.06), k); a.y = lerp(a.y, clamp(-t.y * 0.006, -0.05, 0.04), k); a.z = lerp(a.z, clamp(-t.z * 0.007, -0.05, 0.05), k); u.show(); u.m.root.updateMatrixWorld(true); c.position.copy(u.at([e[0] + a.x + rr(-hum, hum), e[1] + a.y + rr(-hum, hum), e[2] + a.z], this.v)); const rel = P.yaw + Math.PI / 2 - u.yaw; this.tilt = lerp(this.tilt || 0, (Math.atan2(-u.right.y, u.up.y) * Math.cos(rel)) * -0.55, k); this.dip = lerp(this.dip || 0, Math.asin(clamp(u.fwd.y, -1, 1)) * Math.cos(rel) * 0.5, k); c.rotation.set(P.pitch + this.dip + n() * 0.03, P.yaw + n() * 0.03, this.tilt + n() * 0.02, 'YXZ'); u.cab.update(dt, c, this); } else {
      const far = I.heli ? 15.5 : 10.5, base = this.w.set(u.pos.x, u.pos.y + (I.heli ? 3.4 : 2.9), u.pos.z), back = this.v.copy(d).negate(); back.y += I.heli ? 0.16 : 0.17; back.normalize(); const h = u.cast(base, back, far + 0.4), want = h ? Math.max(2.2, h.timeOfImpact - 0.35) : far; this.far = this.far == null ? want : want < this.far ? want : lerp(this.far, want, 1 - Math.exp(-dt * 3)); c.position.copy(base).addScaledVector(back, this.far); const y = g.env.height(c.position.x, c.position.z) + 0.35; if (c.position.y < y) c.position.y = y; c.position.x += n() * 0.5; c.position.y += n() * 0.5; c.rotation.set(P.pitch + n() * 0.06, P.yaw + n() * 0.06, 0, 'YXZ'); }
    c.updateMatrixWorld();
  }
  /** Схема машины: целое белое, повреждённое жёлтое, отказавшее красное. */
  plan(u) { const el = this.ui.plan, M = u.harm.mods; if (this.drawn !== u) { this.drawn = u; el.innerHTML = PLAN[u.id]; this.cells = Object.fromEntries([...el.querySelectorAll('[data-m]')].map((e) => [e.dataset.m, e])); this.tone = {}; } for (const k in this.cells) { const h = M[k]?.hp ?? 1, c = h <= 0 ? 'x' : h < 0.6 ? 'w' : ''; if (this.tone[k] !== c) this.cells[k].setAttribute('class', (this.tone[k] = c)); } const e = this.cells.ring; if (e) e.parentNode.style.setProperty('--a', `${(-u.aimYaw * 57.3).toFixed(0)}deg`); document.body.classList.toggle('crack', !u.harm.ok('optics')); }
  osd() {
    const u = this.me, { ui, g } = this, I = u.K.info, a = u.arms[u.arm], c = g.camera; let s = `${Math.round(u.vel.length() * 3.6)} км/ч`; if (I.heli) s += u.rev < 0.55 && !u.dead ? ' · винт раскручивается' : ` · высота ${Math.max(0, Math.round(u.alt || 0))} м`; if (this.range) s += ` · цель ${Math.round(this.range)} м`; if (s !== this.text) ui.info.textContent = this.text = s; this.plan(u); ui.hp.style.transform = `scaleX(${u.hp.toFixed(3)})`; ui.hp.parentElement.classList.toggle('low', u.hp < 0.35); ui.load.style.transform = `scaleX(${a.wait > 0 ? (1 - Math.min(1, a.wait / Math.max(0.05, (a.load2 || a.load) * this.reloadK()))).toFixed(3) : 1})`;
    [...ui.bar.children].forEach((b, i) => { const w = u.arms[i], t = w.wait > 0 ? `${Math.ceil(w.wait)} с` : w.mag ? String(w.left) : 'готов'; if (b.t !== t) b.lastElementChild.textContent = b.t = t; });
    // куда на самом деле смотрит ствол
    const gun = a.way !== 'pod' && a.way !== 'guide' && a.at !== 'rws'; if (!gun) { ui.dot.hidden = true; return; } const p = u.tip(I.muzzle, this.v), d = u.bore(this.w), t = a.way === 'shell' ? this.range / a.v : 0, l = Math.max(20, this.range || 200); p.addScaledVector(d, l); p.y -= 4.9 * t * t; p.project(c); const off = p.z > 1 || Math.abs(p.x) > 1.1 || Math.abs(p.y) > 1.1; ui.dot.hidden = off; if (!off) { ui.dot.style.transform = `translate(${((p.x + 1) / 2 * innerWidth).toFixed(1)}px,${((1 - p.y) / 2 * innerHeight).toFixed(1)}px)`; ui.dot.classList.toggle('ok', Math.hypot(p.x * c.aspect, p.y) < 0.035); }
  }
}
