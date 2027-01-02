// Тулган: гравипушка, создание вещей и техники, удаление и ремонт. Одно устройство, четыре режима.

import * as THREE from 'three';
import { clamp, quatRotate } from './core/math.js';
import { Building } from './destruction/Structure.js';
import { BuildingView } from './render/BuildingView.js';
import { CAR_NAMES, MODELS } from './world/car.js';
import { COLORS } from './world/maps/kit.js';
import { FLEET } from './war/war.js';
import { L } from './world/layers.js';
import { F } from './world/flats.js';

const V = THREE.Vector3, $ = (id) => document.getElementById(id), R1 = Math.random, rr = (a, b) => a + (b - a) * R1(), UP = new V(0, 1, 0);
export const MODES = [['take', 'Взять'], ['make', 'Создать'], ['drop', 'Удалить'], ['mend', 'Починить']];
const FAR = 70, SEG = 22, KEEP = 70; // дальность луча, звеньев в луче, сколько созданных вещей живёт сразу

// ---------------------------------------------------------------- что можно создать
const WOOD = [0x5b3a26, 0x7a5030, 0x8c6239, 0x6a3b2a], CLOTH = [0x7d4038, 0x566b4a, 0x6b5a44, 0x4a5a70, 0x82603f], pick = (a) => a[Math.floor(R1() * a.length)], rng = Object.assign(() => R1(), { range: rr, pick });
/** Бочка: корпус, два обода и донца утоплены. */
const drum = (c, name, o = {}) => () => ({ name, metal: true, size: [0.6, 0.9, 0.6], m: 24, boxes: [[0, 0.45, 0, 0.57, 0.86, 0.57, L.METAL, c, 0, -2], ...[0.02, 0.31, 0.59, 0.88].map((y) => [0, y, 0, 0.605, 0.035, 0.605, L.METAL, c, 0, -2]), [0.17, 0.895, 0, 0.07, 0.03, 0.07, L.METAL, 0x3a3a3a, 0, -2]], ...o });
const row = (n, d) => Array.from({ length: n }, (_, i) => (i - (n - 1) / 2) * d);
const BUILD = {
  barrel: ['Бочка', 'пустая, железная', drum(0x35618c, 'barrel')],
  fuel: ['Бочка с горючим', 'взорвётся от пули, удара и огня', drum(0xb02a1a, 'fuelbarrel', { m: 180, boom: 0.95, fuel: 5 })],
  gas: ['Газовый баллон', 'пропан, рвётся сильно', () => ({ name: 'gas', metal: true, size: [0.32, 1.25, 0.32], m: 60, boom: 0.72, fuel: 4, boxes: [[0, 0.58, 0, 0.3, 1.02, 0.3, L.METAL, 0xb3261c, 0, -2], [0, 0.03, 0, 0.32, 0.06, 0.32, L.METAL, 0x7a1a12, 0, -2], [0, 1.12, 0, 0.19, 0.08, 0.19, L.METAL, 0xb3261c, 0, -2], [0, 1.19, 0, 0.08, 0.12, 0.08, L.METAL, 0x9a8a4a, 0, -2]] })],
  tnt: ['Ящик тротила', '25 кг, сносит квартиру', () => ({ name: 'tnt', size: [0.7, 0.42, 0.45], m: 32, boom: 2.3, fuel: 4, boxes: [[0, 0.2, 0, 0.68, 0.38, 0.43, L.WOOD, 0x6a7040, 0, 0.012], ...[-0.24, 0.24].map((x) => [x, 0.2, 0, 0.05, 0.42, 0.45, L.WOOD, 0x575c34]), [0, 0.41, 0, 0.7, 0.02, 0.45, L.WOOD, 0x6a7040], [0, 0.22, 0.222, 0.26, 0.12, 0.006, L.WHITEWASH, 0xe8d23a]] })],
  crate: ['Деревянный ящик', 'разлетается в щепки', () => ({ name: 'crate', fuel: 20, size: [0.9, 0.9, 0.9], m: 38, boxes: [[0, 0.45, 0, 0.86, 0.86, 0.86, L.WOOD, 0xb08a5a], ...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [a * 0.41, 0.45, b * 0.41, 0.08, 0.9, 0.08, L.WOOD, 0x8c6a40]), ...[0.05, 0.85].flatMap((y) => [[0, y, 0.44, 0.9, 0.09, 0.02, L.WOOD, 0x8c6a40], [0, y, -0.44, 0.9, 0.09, 0.02, L.WOOD, 0x8c6a40], [0.44, y, 0, 0.02, 0.09, 0.9, L.WOOD, 0x8c6a40], [-0.44, y, 0, 0.02, 0.09, 0.9, L.WOOD, 0x8c6a40]])] })],
  bricks: ['Поддон кирпича', 'почти тонна, хорош для метания', () => ({ name: 'bricks', size: [1.05, 1.0, 0.85], m: 900, boxes: [...row(3, 0.36).map((z) => [0, 0.05, z, 1.05, 0.1, 0.1, L.WOOD, 0x9a7a50]), [0, 0.11, 0, 1.05, 0.03, 0.82, L.WOOD, 0xa98a5c], ...row(4, 0.255).flatMap((x, i) => [0, 1, 2].map((k) => [x, 0.27 + k * 0.28, (i % 2 ? 1 : -1) * 0.006, 0.25, 0.272, 0.80, L.REDBRICK, [0xffffff, 0xf0dcd0, 0xe8e0dc][(i + k) % 3]]))] })],
  block: ['Бетонный блок', 'ФБС, 1,3 тонны', () => ({ name: 'block', size: [2.38, 0.58, 0.4], m: 1300, boxes: [[0, 0.29, 0, 2.38, 0.58, 0.4, L.CONCRETE, 0xffffff, 0, 0.02], ...[-0.55, 0.55].map((x) => [x, 0.60, 0, 0.13, 0.05, 0.014, L.METAL, 0x6a4a34])] })],
  plate: ['Плита перекрытия', 'четыре метра железобетона', () => ({ name: 'plate', size: [4, 0.22, 1.2], m: 2300, boxes: [[0, 0.11, 0, 4, 0.22, 1.2, L.CONCRETE, 0xffffff, 0, 0.012], ...[-1.5, 1.5].flatMap((x) => [-0.4, 0.4].map((z) => [x, 0.245, z, 0.14, 0.05, 0.014, L.METAL, 0x6a4a34]))] })],
  beam: ['Двутавр', 'стальная балка, три метра', () => ({ name: 'beam', metal: true, size: [3.2, 0.3, 0.16], m: 210, boxes: [[0, 0.01, 0, 3.2, 0.018, 0.16, L.METAL, 0x8a5a44], [0, 0.29, 0, 3.2, 0.018, 0.16, L.METAL, 0x8a5a44], [0, 0.15, 0, 3.2, 0.27, 0.012, L.METAL, 0x7a5040]] })],
  pipe: ['Труба', 'магистральная, полметра в поперечнике', () => ({ name: 'pipe', metal: true, size: [3, 0.52, 0.52], m: 330, boxes: [[0, 0.26, 0, 3, 0.52, 0.52, L.METAL, 0x6d6a62, 0, -1], ...[-1.5, 1.5].map((x) => [x, 0.26, 0, 0.012, 0.46, 0.46, L.METAL, 0x15130f, 0, -1])] })],
  hedge: ['Противотанковый ёж', 'сваренные уголки', () => ({ name: 'hedge', metal: true, size: [1.3, 1.3, 1.3], m: 240, boxes: [[0, 0.65, 0, 0.14, 1.75, 0.14, L.METAL, 0x6e4634, 0, 0, 0, [0, 0.72]], [0, 0.65, 0, 0.14, 1.75, 0.14, L.METAL, 0x754a36, 0, 0, 0, [2, 0.78]], [0, 0.65, 0, 1.75, 0.14, 0.14, L.METAL, 0x6a4230, 0, 0, 0, [1, 0.72]]] })],
  tyre: ['Покрышка', 'горит долго и чадит', () => ({ name: 'tyre', fuel: 60, size: [0.66, 0.2, 0.66], m: 12, boxes: [[0, 0.1, 0, 0.66, 0.2, 0.66, L.FABRIC, 0x1a1a1a, 0, -2], [0, 0.1, 0, 0.36, 0.206, 0.36, L.METAL, 0x080808, 0, -2]] })],
};
const HOME = { sofa: 'Диван', bed: 'Кровать', wardrobe: 'Шкаф', shelf: 'Книжный шкаф', table: 'Стол', chair: 'Стул', tv: 'Телевизор', cabinet: 'Тумба', fridge: 'Холодильник', stove: 'Плита', washer: 'Стиральная машина', tub: 'Ванна', toilet: 'Унитаз' };
const YARD = { bench: 'Лавка', pole: 'Фонарь', bin: 'Мусорный бак', rack: 'Перекладина', slide: 'Горка', swing: 'Качели', sand: 'Песочница', merry: 'Карусель', seesaw: 'Качалка', rocket: 'Ракета-лазалка', monkey: 'Рукоход', goal: 'Ворота', stall: 'Торговая палатка', kiosk: 'Киоск', stop: 'Остановка', tp: 'Трансформаторная будка', shed: 'Сарай', green: 'Теплица', logs: 'Поленница', fence: 'Деревянный забор', wall: 'Бетонный забор', tank: 'Цистерна с горючим', slabs: 'Штабель плит', rings: 'Кольца ЖБИ' };
const keyOf = (o) => o.key || (o.kind === 'pole' && !o.head ? '' : o.kind);

/** Список меню: [раздел, [{ id, name, note }]]. */
export function catalog(g) {
  const have = new Set(g.env.street.items.filter((o) => !o.made).map(keyOf));
  return [['Техника', FLEET.map(([id, name, note]) => ({ id: `war:${id}`, name, note, pic: `war/${id}.webp` }))], ['Машины', MODELS.map((id) => ({ id: `car:${id}`, name: CAR_NAMES[id], note: 'цвет случайный' }))],
    ['Взрывчатка и стройка', Object.entries(BUILD).map(([id, [name, note]]) => ({ id: `prop:${id}`, name, note }))], ['Мебель', Object.entries(HOME).map(([id, name]) => ({ id: `prop:${id}`, name, note: '' }))],
    ['Двор', Object.entries(YARD).filter(([k]) => have.has(k)).map(([k, name]) => ({ id: `yard:${k}`, name, note: k === 'tank' ? 'рванёт огненным шаром' : '' }))]].filter(([, a]) => a.length);
}
const TOUGH = { barrel: 14, fuel: 13, gas: 14, tnt: 12, crate: 7, bricks: 6.5, block: 15, plate: 8, beam: 90, pipe: 90, hedge: 90, tyre: 90 }; // при каком ударе, м/с, разбивается
const thing = (id) => (BUILD[id] ? { ...BUILD[id][2](), tough: TOUGH[id] } : F[id](pick(['sofa', 'bed'].includes(id) ? CLOTH : WOOD), rng));

// ---------------------------------------------------------------- луч
const beamMat = () => new THREE.ShaderMaterial({
  uniforms: { uT: { value: 0 }, uK: { value: 1 }, uC: { value: new THREE.Color(1, 0.42, 0.08) } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  vertexShader: 'varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position, 1.); }',
  fragmentShader: `varying vec2 vU; uniform float uT, uK; uniform vec3 uC; void main(){ float y = abs(vU.y*2. - 1.), w = .5 + .5*sin(vU.x*46. - uT*34.) , a = exp(-y*y*26.)*1.6 + exp(-y*y*5.)*.5*(.55 + .45*w); a *= smoothstep(0., .03, vU.x)*smoothstep(1., .97, vU.x); gl_FragColor = vec4((uC*a*2.4 + vec3(1.)*exp(-y*y*90.)*1.1)*uK, 1.); }` });

export class Toolgun {
  constructor(g) {
    this.g = g; this.mode = 'take'; this.what = 'war:t90'; this.held = null; this.made = []; this.flung = []; this.v = new V(); this.w = new V(); this.d = new V(); this.e = new V(); this.goal = new V(); this.t = 0; this.cool = 0; this.reach = 4; this.q = new THREE.Quaternion();
    this.ray = new g.R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }); this.ui = { root: $('tool') }; this.hot = new Set();
    const G = this.geo = new THREE.BufferGeometry(), n = (SEG + 1) * 2, uv = new Float32Array(n * 2), I = []; for (let i = 0; i <= SEG; i++) { uv.set([i / SEG, 0, i / SEG, 1], i * 4); if (i < SEG) I.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); }
    G.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); G.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); G.setIndex(I); this.beam = new THREE.Mesh(G, beamMat()); this.beam.frustumCulled = false; this.beam.visible = false; this.beam.renderOrder = 6; g.scene.add(this.beam);
    const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0); this.ghost = new THREE.Group(); this.ghost.add(new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: 0xff8a3a, transparent: true, opacity: 0.13, depthWrite: false })), new THREE.LineSegments(new THREE.EdgesGeometry(box), new THREE.LineBasicMaterial({ color: 0xffb070, transparent: true, opacity: 0.85 }))); this.ghost.visible = false; g.scene.add(this.ghost);
    for (const [id, name] of MODES) { const b = document.createElement('button'); b.type = 'button'; b.dataset.mode = id; b.textContent = name; b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); this.set(id); }); this.ui.root.append(b); }
    const b = document.createElement('button'); b.type = 'button'; b.id = 'toolWhat'; b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); }); b.addEventListener('pointerup', (e) => { e.preventDefault(); e.stopPropagation(); g.openSpawn(); }); this.ui.root.append(b); this.label();
  }

  get on() { const { g } = this, r = g.rpg; return g.playing && !g.bag && r.weapon.id === 'tgun' && !r.swap && r.shown === r.round && !g.war.me && !g.drone.on && !g.busy; }
  set(mode) { if (this.held) this.release(); this.mode = mode; this.label(); this.g.audio.click(); this.g.touch?.buzz(12); }
  next(k = 1) { const i = MODES.findIndex(([m]) => m === this.mode); this.set(MODES[(i + k + MODES.length) % MODES.length][0]); }
  name() { if (!this.names) { this.names = new Map(); for (const [, L] of catalog(this.g)) for (const o of L) this.names.set(o.id, o.name); } return this.names.get(this.what) || 'Список'; }
  label() { for (const b of this.ui.root.children) if (b.dataset.mode) b.setAttribute('aria-pressed', b.dataset.mode === this.mode); const w = $('toolWhat'); w.textContent = this.name(); w.setAttribute('aria-label', `Что создавать: ${this.name()}. Открыть список`); this.dirty = true; }
  /** Выбрали в списке: тулган в руки, режим — создавать. */
  choose(id) { const { g } = this, ids = g.slotIds(); this.what = id; this.mode = 'make'; if (!ids.includes('tgun')) { ids[g.settings.v.slot] = 'tgun'; g.settings.set('slots', ids.join()); } else g.settings.set('slot', ids.indexOf('tgun')); this.label(); }

  // ---------------------------------------------------------------- куда смотрим
  aim(len = FAR) {
    const { g, ray: r } = this, c = g.camera, o = c.getWorldPosition(this.e), d = c.getWorldDirection(this.d); Object.assign(r.origin, { x: o.x, y: o.y, z: o.z }); Object.assign(r.dir, { x: d.x, y: d.y, z: d.z });
    const h = g.world.castRayAndGetNormal(r, len, true, undefined, undefined, undefined, g.player.body); if (!h) return null; return { h, t: h.timeOfImpact, p: new V(o.x + d.x * h.timeOfImpact, o.y + d.y * h.timeOfImpact, o.z + d.z * h.timeOfImpact), n: new V(h.normal.x, h.normal.y, h.normal.z), ...this.whose(h.collider) };
  }
  /** Чей это коллайдер: вещь, обломок, машина, техника, утварь, дерево или дом. */
  whose(col) {
    const { g } = this, h = col.handle, c = g.D.byCollider.get(h); if (c?.isProp) return { kind: 'prop', ref: c }; if (c?.cluster) return { kind: 'rock', ref: c.cluster }; if (c?.el) return { kind: 'house', ref: c };
    const car = g.env.cars.byHandle.get(h); if (car?.K) return { kind: 'car', ref: car }; const u = g.war.byHandle.get(h); if (u) return { kind: 'war', ref: u }; const o = g.env.street.byHandle.get(h); if (o) return { kind: 'yard', ref: o }; const t = g.env.copse.byHandle.get(h); if (t) return { kind: 'tree', ref: t };
    if (g.city.hulls.has(h)) return { kind: 'house', ref: null }; const rb = col.parent(); return rb?.isDynamic() ? { kind: 'body', ref: rb } : { kind: 'ground', ref: null };
  }

  // ---------------------------------------------------------------- гравипушка
  /** Оживить найденное и вернуть его тело. Строка вместо тела — почему нельзя. */
  rouse({ kind, ref }) {
    const { g } = this, { D } = g;
    if (kind === 'prop') { if (ref.door && ref.dormant) return 'Дверь держат петли: выбей её'; if (ref.dormant) { D.rouse(ref); if (ref.dormant || !ref.alive) return 'Слишком много вещей вокруг'; } D.freeProp(ref); return ref.body; }
    if (kind === 'rock') { if (ref.ghost || ref.chip || ref.hung) return ref.hung ? 'Кусок держит арматура' : 'Слишком мелкий осколок'; if (ref.frozen || ref.resting) D.drop(ref); return ref.body; }
    if (kind === 'car') { g.env.cars.wake(ref); return ref.rb; } if (kind === 'war') return ref.rb; if (kind === 'body') return ref;
    if (kind === 'yard') { if (!ref.state) g.env.street.loosen(ref, [0, 0.3, 0], { x: 0, y: 0, z: 0 }, 0.05); return ref.rb || 'Уже разбито'; }
    if (kind === 'tree') { if (!ref.rb) { const c = g.env.copse; if (ref.lo > 0 || !c.uproot(ref, new V(0, 0, 0), 0)) return 'Тут одни щепки'; g.audio.crack([ref.t.x, 1, ref.t.z], 1); } return ref.rb || 'Тут одни щепки'; } return kind === 'house' ? 'Это часть дома, её сначала надо выломать' : 'Здесь нечего взять';
  }
  alive({ kind, ref, rb }) { const { g } = this; return kind === 'prop' ? ref.alive : kind === 'rock' ? g.D.clusters.has(ref) && ref.body === rb : kind === 'car' ? ref.rb === rb : kind === 'war' ? g.war.list.includes(ref) : kind === 'yard' ? ref.rb === rb : kind === 'tree' ? ref.rb === rb : rb.isValid(); }

  take() {
    const { g } = this, a = this.aim(); if (!a) { this.deny('Ничего не зацепил'); return; } const rb = this.rouse(a); if (typeof rb === 'string') { this.deny(rb); return; } if (!rb?.isValid?.()) return;
    const t = rb.translation(), q = rb.rotation(), inv = { x: -q.x, y: -q.y, z: -q.z, w: q.w }, m = Math.max(1, rb.mass()), S = a.kind === 'prop' ? Math.max(...a.ref.size) / 2 : a.kind === 'rock' ? Math.cbrt(a.ref.vol) : a.kind === 'car' ? 2.3 : a.kind === 'war' ? 5 : a.kind === 'yard' ? Math.max(...a.ref.box) : 1;
    this.held = { kind: a.kind, ref: a.ref, rb, m, at: quatRotate(inv, a.p.x - t.x, a.p.y - t.y, a.p.z - t.z, [0, 0, 0]), yaw: g.player.yaw, far: a.t }; this.reach = clamp(S * 1.7 + 2, 2.4, 13); rb.wakeUp(); g.audio.stick([a.p.x, a.p.y, a.p.z]); g.touch?.buzz(25);
    if (!this.told) { this.told = true; g.hud.hint(g.touch ? 'Держи огонь — несёшь, «Прицел» — швырнуть' : 'Держи левую кнопку — несёшь, правая — швырнуть, колесо — ближе и дальше', 5); }
  }
  /** Нести: скорость всегда направлена к точке перед глазами, тяжёлое тянется медленнее. */
  carry(dt) {
    const H = this.held, { g } = this, { rb } = H; if (!this.alive(H) || !rb.isValid()) { this.held = null; return; }
    const c = g.camera, o = c.getWorldPosition(this.e), d = c.getWorldDirection(this.d), t = rb.translation(), q = rb.rotation(), p = quatRotate(q, ...H.at, [0, 0, 0]); H.far += (this.reach - H.far) * (1 - Math.exp(-dt * 4)); const G = this.goal.copy(o).addScaledVector(d, H.far); this.w.set(t.x + p[0], t.y + p[1], t.z + p[2]);
    const heavy = clamp((H.m / 6000) ** 0.5, 0, 1), gain = 9 - heavy * 5.5, top = 24 - heavy * 12, v = this.v.copy(G).sub(this.w).multiplyScalar(gain), l = v.length(); if (l > top) v.multiplyScalar(top / l); const g0 = g.player.vel; v.x += g0.x * 0.9; v.z += g0.z * 0.9;
    const k = 1 - Math.exp(-dt * (16 - heavy * 9)), was = rb.linvel(); H.was = was; const n = { x: was.x + (v.x - was.x) * k, y: was.y + (v.y - was.y) * k + 9.81 * dt * 0.9, z: was.z + (v.z - was.z) * k }; rb.setLinvel(n, true);
    let turn = g.player.yaw - H.yaw; turn = Math.atan2(Math.sin(turn), Math.cos(turn)); H.yaw = g.player.yaw; const w = rb.angvel(), e = Math.exp(-dt * 7); rb.setAngvel({ x: w.x * e, y: w.y * e + clamp(turn / Math.max(dt, 0.004), -6, 6) * (1 - e), z: w.z * e }, true); this.fresh(H, n);
  }
  /** Пока вещь в луче, дом не считает её улёгшейся и не принимает рывок за удар. */
  fresh({ kind, ref }, v) { const { D } = this.g; D.poke(4); if (kind === 'prop' || kind === 'rock') { ref.slow = ref.busy = 0; ref.hit = D.time; ref.prev = { x: v.x, y: v.y, z: v.z }; } if (kind === 'yard') ref.set = false; }
  release(fling = false) {
    const H = this.held, { g } = this; this.held = null; if (!H || !this.alive(H)) return; const d = g.camera.getWorldDirection(this.d), { rb } = H;
    if (fling) { const s = clamp(36 * (250 / H.m) ** 0.16, 13, 46), v = { x: d.x * s, y: d.y * s + 1.6, z: d.z * s }; rb.setLinvel(v, true); rb.setAngvel({ x: rr(-2, 2), y: rr(-2, 2), z: rr(-2, 2) }, true); this.fresh(H, v); g.audio.shot('thump', 0.8 + 0.3 * R1(), 0.8); g.player.shake(0.25); g.touch?.buzz(50); g.rpg.kick = 1; }
    this.flung.push({ ...H, t: 0, v: rb.linvel() });
  }
  /** Брошенное врезалось: удар ломает стену, мнёт машину, рвёт бочку. */
  watch(sim) {
    const { g } = this; for (let i = this.flung.length - 1; i >= 0; i--) {
      const F = this.flung[i]; if ((F.t += sim) > 6 || !this.alive(F) || !F.rb.isValid()) { this.flung.splice(i, 1); continue; } const v = F.rb.linvel(), dv = Math.hypot(v.x - F.v.x, v.y - F.v.y, v.z - F.v.z), s = Math.hypot(F.v.x, F.v.y, F.v.z), u = F.v; F.v = v; if (dv < 4.5 || s < 6) continue; this.crash(F, u, s, dv);
    }
  }
  crash(F, u, s, dv) {
    const { g } = this, t = F.rb.translation(), d = [u.x / s, u.y / s, u.z / s], r = this.ray; Object.assign(r.origin, t); Object.assign(r.dir, { x: d[0], y: d[1], z: d[2] }); const h = g.world.castRay(r, 7, true, undefined, undefined, undefined, F.rb), J = F.m * dv, l = h ? h.timeOfImpact : 1.5, P = [t.x + d[0] * l, t.y + d[1] * l, t.z + d[2] * l]; g.audio.impact(P, J, F.kind === 'car' || F.kind === 'war' || F.ref?.metal ? 'metal' : 'concrete');
    if (F.ref?.boom) { if (dv < 9) return; g.D.removeProp(F.ref, true, { from: P, power: 1 }); return; } if (F.kind === 'car') { const K = g.env.cars, q = K.local(F.ref, P); K.dent(F.ref, [clamp(q[0], -2.2, 2.2), clamp(q[1], 0.3, 1.2), clamp(q[2], -0.9, 0.9)], d.map((x) => -x), 0.9, clamp(dv * 0.025, 0.08, 0.5)); if (dv > 8) K.breakGlass(F.ref, d.map((x) => x * 3)); }
    if (!h || l > 6) return; const o = this.whose(h.collider); if (o.kind === 'house') { const R = clamp((J / 26000) ** (1 / 3) * 0.75, 0, 1.9); if (R < 0.24) return; if (!o.ref) { g.city.poke(h.collider.handle, 1000); return; } g.D.explode(P, d, { R, jet: 0.1, glass: 2 + R * 3, decor: 0.7 * R, push: 0.5 + 0.4 * R, bias: 1.6, props: R }); g.player.shake(clamp(R * 0.3, 0, 0.5)); } else if (o.kind !== 'ground') g.env.struck(h.collider.handle, J, P);
  }

  // ---------------------------------------------------------------- создать
  size(id = this.what) {
    const { g } = this, [k, n] = id.split(':'); if (k === 'war') return n === 'm1' || n === 't90' ? [7.4, 2.5, 3.6] : [13.5, 4.6, 5]; if (k === 'car') { const K = g.env.cars.K[n]; return [K.L || 4.4, K.dims.top, K.W || 1.8]; } if (k === 'yard') { const o = g.env.street.items.find((q) => keyOf(q) === n); return o ? [o.box[0] * 2, o.cy + o.box[1], o.box[2] * 2] : [1, 1, 1]; } return (this.sizes ??= {})[n] ??= thing(n).size;
  }
  place() {
    const a = this.aim(45), [lx, , lz] = this.size(), yaw = this.g.player.yaw + Math.PI / 2, p = new V(); if (!a) { const e = this.e, d = this.d, far = Math.max(7, lx); p.copy(e).addScaledVector(d, far); p.y = Math.max(this.g.env.height(p.x, p.z), p.y - 1); return { p, yaw }; }
    p.copy(a.p); if (a.n.y > 0.6) p.y += 0.02; else { p.addScaledVector(a.n, Math.hypot(lx, lz) / 2 + 0.1); p.y -= 0.4; } const r = Math.max(lx, lz) / 2 + 1, dx = p.x - this.e.x, dz = p.z - this.e.z, l = Math.hypot(dx, dz) || 1; if (l < r) { p.x += (dx / l) * (r - l); p.z += (dz / l) * (r - l); } return { p, yaw }; // не на себя
  }
  make() {
    const { g } = this, { p, yaw } = this.place(), [k, n] = this.what.split(':'); this.cool = k === 'war' ? 1.2 : 0.22;
    if (k === 'war') { g.hud.hint(`${this.name()}: готовлю`, 2); g.war.spawn(n, p.x, p.z, yaw, p.y + 0.1).then((u) => { if (u) g.hud.hint(g.touch ? `${this.name()} на месте: подойди и нажми «Сесть»` : `${this.name()} на месте: подойди и нажми E`, 4); }).catch((e) => g.hud.hint(`Не загрузилось: ${e.message}`, 4)); } else if (k === 'car') {
      let c = g.env.cars.spawn(n, [p.x, p.y + 0.05, p.z], yaw, pick(COLORS)); if (!c) { const old = this.made.find((m) => m.kind === 'car' && m.ref.K === g.env.cars.K[n]); if (old) { this.forget(old); c = g.env.cars.spawn(n, [p.x, p.y + 0.05, p.z], yaw, pick(COLORS)); } } if (!c) { this.deny('Таких машин уже слишком много'); return; } this.made.push({ kind: 'car', ref: c });
    } else if (k === 'yard') { const o = this.stand(n, p, yaw - Math.PI / 2); if (o) this.made.push({ kind: 'yard', ref: o }); } else {
      const b = this.owner(p), q = new THREE.Quaternion().setFromAxisAngle(UP, yaw + Math.PI / 2), c = g.D.addProp(b, { ...thing(n), pos: [p.x, p.y + 0.03, p.z] }, { dynamic: true, world: true, rot: { x: q.x, y: q.y, z: q.z, w: q.w } }); c.made = true; g.D.poke(5); if (c.boom) this.hot.add(c); this.made.push({ kind: 'prop', ref: c });
    }
    if (this.made.length > KEEP) this.forget(this.made[0]); g.audio.stick([p.x, p.y, p.z]); g.touch?.buzz(20); g.rpg.kick = 0.5; this.flashBeam(p); g.fx.sparks(p.x, p.y + 0.3, p.z, 16, { speed: 3, life: 0.35, size: 0.012 }); g.shadowDirty = true;
  }
  /** Вещь во дворе ни одному дому не принадлежит: свет и очередь отрисовки ей даёт пустой «двор». */
  owner(p) {
    const { g } = this, P = [p.x, p.y, p.z], near = g.city.live.find(([b]) => b.gap && b.elements.length && b.gap(P) < 0.5); if (near) return near[0]; if (this.yard) return this.yard;
    const b = this.yard = new Building({ name: 'двор', pos: [0, 0, 0] }); Object.assign(b, { size: { len: 4, depth: 2, roof: 2, height: 2, TE: 0.3, TI: 0.2, H: 2.7, TS: 0.2 }, signs: [], small: true, dorm: new Set(), scarred: false, gap: () => 1e9, bodyOf: () => null }); const v = new BuildingView(b, g.tex, g.scene); v.batch.seal(); g.views.set(b, v); this.pair = [b, v]; g.city.extra = this.pair; g.city.index(); return b;
  }
  /** Утварь по образцу той, что уже стоит на карте. */
  stand(key, p, yaw) {
    const S = this.g.env.street, t = S.items.find((o) => keyOf(o) === key && !o.made); if (!t) return null; const { kind, mesh, boxes, box, cy, m, near, far, head, h, big, tough, extras } = t, o = { kind, key, x: p.x, z: p.z, a: yaw, h, mesh, extras, boxes, box, cy, m, near, far, big, tough, made: true }; if (head) o.head = head; S.items.push(o); o.state = 0; S.loosen(o, [0, 0, 0], { x: 0, y: 0, z: 0 }, Math.max(0, p.y)); S.lamps = null; return o;
  }
  /** Убрать созданное (или любую вещь) без обломков. */
  forget(m) { const i = this.made.indexOf(m); if (i >= 0) this.made.splice(i, 1); this.erase(m.kind, m.ref); }
  erase(kind, ref, p) {
    const { g } = this, { D } = g, S = g.env.street; g.shadowDirty = true;
    if (kind === 'prop') { if (!ref.alive) return false; ref.boom = 0; if (ref.door && ref.dormant) { D.removeProp(ref, false); return true; } D.removeProp(ref, false); return true; } if (kind === 'car') { if (!ref.rb) return false; g.env.cars.sweep(ref); g.env.cars.remove(ref); return true; } if (kind === 'war') { g.war.remove(ref); return true; }
    if (kind === 'yard') { S.unfix(ref); if (ref.rb) { S.byHandle.delete(ref.col.handle); S.world.removeRigidBody(ref.rb); ref.rb = ref.col = null; } S.pack(ref, false); S.unbody(ref); ref.state = 2; if (ref.made) S.items.splice(S.items.indexOf(ref), 1); else if (ref.head) S.glow(S.lit || 0); return true; }
    if (kind === 'rock') { if (ref.ghost || ref.chip) return false; if (ref.resting) D.rise(ref); ref.building.destroy([...ref.cells]); D.removeCluster(ref); return true; } if (kind === 'tree') return g.env.copse.vanish(ref);
    if (kind === 'house' && ref) { const { el } = ref, b = el.building, l = el.toLocal(b.toRest([p.x, p.y, p.z])), C = [...el.cells].filter((c) => !c.cluster && Math.hypot(c.cx - l[0], c.cy - l[1]) < 1.5); if (!C.length) return false; for (const c of C) D.dropCollider(c); b.destroy(C); D.stain(el); b.dirty = true; D.due(b, 0.1); D.fixDecor([el]); return true; }
    const B = g.war.bits, i = B.findIndex((q) => q.rb === ref); if (i >= 0) { g.war.toss(B[i]); B.splice(i, 1); return true; } return false;
  }
  drop() { const a = this.aim(), { g } = this; this.cool = 0.2; if (!a) { this.deny('Не попал'); return; } if (!this.erase(a.kind, a.ref, a.p)) { this.deny(a.kind === 'house' ? 'Дом ещё просыпается, нажми ещё раз' : 'Это не удаляется'); if (a.kind === 'house') g.city.poke(a.h.collider.handle, 1000); return; } this.made = this.made.filter((m) => m.ref !== a.ref); this.flashBeam(a.p); g.audio.stick([a.p.x, a.p.y, a.p.z]); g.fx.sparks(a.p.x, a.p.y, a.p.z, 24, { speed: 4, life: 0.4, size: 0.012 }); g.touch?.buzz(20); }
  /** Ремонт: технику чинит на месте, машину меняет на целую такую же. */
  mend() {
    const a = this.aim(), { g } = this; this.cool = 0.35; if (!a) { this.deny('Не попал'); return; } const ok = () => { this.flashBeam(a.p); g.audio.reload(); g.fx.sparks(a.p.x, a.p.y, a.p.z, 30, { speed: 4, life: 0.5, size: 0.012 }); g.touch?.buzz(30); };
    if (a.kind === 'war') { const u = a.ref; if (u.dead || u.lost || u.harm.torn) { const q = [u.id, u.pos.x, u.pos.z, u.yaw, Math.max(g.env.height(u.pos.x, u.pos.z), u.pos.y - 1)]; g.war.remove(u); g.war.spawn(...q); } else { u.hp = 1; u.harm.heal(); for (const w of u.arms) { w.left = w.mag || 1; w.wait = 0; } } ok(); g.hud.hint('Как с завода', 1.5); return; }
    if (a.kind === 'car') { const K = g.env.cars, c = a.ref, t = c.rb.translation(), q = c.rb.rotation(), f = quatRotate(q, 1, 0, 0, [0, 0, 0]), yaw = Math.atan2(-f[2], f[0]), id = c.spec[4], col = c.spec[3]; K.sweep(c); K.remove(c); const n = K.spawn(id, [t.x, Math.max(0, g.env.height(t.x, t.z)), t.z], yaw, col); if (n) this.made.push({ kind: 'car', ref: n }); ok(); return; } this.deny(a.kind === 'house' ? 'Дома отстраивает кнопка «Заново»' : 'Чинит машины, танки и вертолёты');
  }
  deny(text) { this.g.hud.hint(text, 1.6); this.cool = Math.max(this.cool, 0.3); this.g.touch?.buzz(8); }

  /** Экранчик на тулгане: режим, что выбрано, вес в луче. */
  paint() {
    const { g } = this; if (!this.screen) { const c = document.createElement('canvas'); c.width = 256; c.height = 200; const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; this.screen = { c: c.getContext('2d'), t }; const m = new THREE.Mesh(new THREE.PlaneGeometry(0.084, 0.0656), new THREE.MeshBasicMaterial({ map: t, color: new THREE.Color(1.5, 1.5, 1.5) })); m.position.set(0, 0.088, 0.0646); g.rpg.item(g.rpg.round).add(m); }
    const H = this.held, key = `${this.mode}${this.what}${H ? Math.round(H.m) : ''}`; if (key === this.key) return; this.key = key; const { c, t } = this.screen, i = MODES.findIndex(([m]) => m === this.mode); c.fillStyle = '#1a0d04'; c.fillRect(0, 0, 256, 200); c.fillStyle = '#ff8a2a'; c.fillRect(0, 0, 256, 46); c.textAlign = 'center'; c.fillStyle = '#1a0d04'; c.font = '700 34px "PT Sans Narrow", sans-serif'; c.fillText(MODES[i][1].toUpperCase(), 128, 35);
    c.fillStyle = '#ffb060'; const big = this.mode === 'make' ? this.name() : H ? (H.m >= 1000 ? `${(H.m / 1000).toFixed(1).replace('.', ',')} т` : `${Math.round(H.m)} кг`) : { take: 'ГРАВИ', drop: 'СТЕРЕТЬ', mend: 'РЕМОНТ' }[this.mode]; let f = 46; do c.font = `700 ${f}px "PT Sans Narrow", sans-serif`; while (c.measureText(big).width > 236 && (f -= 3) > 18); c.fillText(big, 128, 118);
    for (let k = 0; k < 4; k++) { c.globalAlpha = k === i ? 1 : 0.28; c.fillRect(20 + k * 56, 164, 48, 14); } c.globalAlpha = 1; t.needsUpdate = true;
  }

  // ---------------------------------------------------------------- кадр
  flashBeam(p) { this.spot = p.clone(); this.spotT = 0.16; }
  update(dt, sim) {
    const { g } = this, on = this.on, { root } = this.ui; if (root.hidden === on) { root.hidden = !on; document.body.classList.toggle('tool', on); } this.t += dt; this.cool -= dt; if (sim > 0) { this.watch(sim); this.arm(sim); }
    if (!on) { if (this.held) this.release(); this.beam.visible = this.ghost.visible = false; g.toolLock = false; return; } g.toolLock = true;
    if (this.mode === 'take') {
      if (this.held) { if (g.aimHeld) { this.release(true); g.aimHeld = g.fireHeld = false; this.cool = 0.4; } else if (!g.fireHeld) this.release(); else if (sim > 0) this.carry(sim); } else if (g.fireHeld && this.cool <= 0) { this.take(); if (!this.held) g.fireHeld = false; }
    } else if ((g.fireHeld || g.fireTap) && this.cool <= 0) { g.fireHeld = false; if (this.mode === 'make') this.make(); else if (this.mode === 'drop') this.drop(); else this.mend(); } if (this.mode !== 'take') g.aimHeld = false; g.fireTap = false;
    const gh = this.ghost, show = this.mode === 'make'; gh.visible = show; if (show) { const { p, yaw } = this.place(), s = this.size(); gh.position.copy(p); gh.rotation.y = this.what.startsWith('prop') ? yaw + Math.PI / 2 : this.what.startsWith('yard') ? yaw - Math.PI / 2 : yaw; gh.scale.set(...s); }
    this.paint(); this.draw(dt);
  }
  /** Взрывное: горит дольше трёх секунд — рвётся. */
  arm(sim) { for (const p of this.hot) { if (!p.alive) { this.hot.delete(p); continue; } if (p.fire && (p.fuse = (p.fuse || 0) + sim) > 2.6) this.g.D.removeProp(p, true, { power: 1 }); } }
  /** Луч: от раструба по взгляду, дальше загибается к вещи. */
  draw(dt) {
    const { g, beam } = this, H = this.held; this.spotT = (this.spotT || 0) - dt; const to = H ? this.w : this.spotT > 0 ? this.spot : null; beam.visible = !!to; this.light(to, H); if (!to) return;
    const a = g.rpg.muzzle(new V()), c = g.camera, d = c.getWorldDirection(this.d), e = c.getWorldPosition(this.e), len = a.distanceTo(to), m = this.goal.copy(a).addScaledVector(d, len * 0.55), P = this.geo.attributes.position.array, q = new V(), r = new V(), s = new V(), o = new V(); beam.material.uniforms.uT.value = this.t; beam.material.uniforms.uK.value = H ? 1 : clamp(this.spotT / 0.16, 0, 1);
    for (let i = 0; i <= SEG; i++) { const t = i / SEG, u = 1 - t; q.set(0, 0, 0).addScaledVector(a, u * u).addScaledVector(m, 2 * u * t).addScaledVector(to, t * t); r.copy(m).sub(a).multiplyScalar(u).addScaledVector(s.copy(to).sub(m), t).normalize(); s.copy(e).sub(q).normalize(); o.crossVectors(r, s).normalize().multiplyScalar(0.010 + 0.045 * Math.sqrt(t) * Math.min(1, len / 4) + 0.008 * Math.sin(this.t * 21 + t * 9)); P.set([q.x + o.x, q.y + o.y, q.z + o.z, q.x - o.x, q.y - o.y, q.z - o.z], i * 6); }
    this.geo.attributes.position.needsUpdate = true;
  }
  light(to, H) { const g = this.g; if (to && H) { g.rpg.motor.position.copy(to).lerp(g.camera.getWorldPosition(this.e), 0.25); g.rpg.motor.intensity = 7; } }

  /** «Заново»: созданное убрать. */
  clear() { this.held = null; for (const m of this.made.splice(0)) this.erase(m.kind, m.ref); this.flung.length = 0; this.hot.clear(); }
}
