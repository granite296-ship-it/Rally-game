// Склад мешей здания. Целый дом лежит в запечённых страницах, которые после постройки никто не трогает. Всё, что сломалось,
// живёт в отдельных небольших рабочих страницах: видеочип не ждёт, пока в общий буфер целого дома допишут пару обломков.
// Номер куска записан прямо в вершинах, поэтому куски с разными матрицами, лежащие в буфере подряд, рисуются одним вызовом, даже на лету.
// Улёгшееся на рабочей странице перекладывается клетка к клетке: тогда невидимые клетки отбрасываются целиком.

import * as THREE from 'three';

const ATTR = [['position', 3, false], ['normal', 4, true], ['uv', 2, false], ['aSurf', 4, true], ['aEdge', 2, true]];

export function toBufferGeometry(data) {
  const g = new THREE.BufferGeometry();
  for (const [k, n, norm] of ATTR) g.setAttribute(k, new THREE.BufferAttribute(data[k], n, norm));
  return g;
}

// three узнаёт номер куска из отдельной текстуры, которую пришлось бы заливать заново в каждом проходе каждой страницы
THREE.ShaderChunk.batching_pars_vertex = THREE.ShaderChunk.batching_pars_vertex.replace('float getIndirectIndex( const in int i ) {', 'attribute float aId;\n\tfloat getIndirectIndex( const in int i ) {\n\t\treturn aId;');
THREE.ShaderChunk.batching_vertex = THREE.ShaderChunk.batching_vertex.replaceAll('gl_DrawID', '0');
THREE.ShaderChunk.color_vertex = THREE.ShaderChunk.color_vertex.replaceAll('gl_DrawID', '0');

const WORK = 64000, INST = 768, BASE = 2048, BINS = 48, MOST = 4096, CELL = 5, GAP = 1500; // вершин и кусков на рабочей странице, кусков на запечённой; сторона клетки улёгшихся обломков; столько лишних вершин дешевле нарисовать, чем начинать новый вызов
const cls = (n) => Math.max(0, Math.ceil(Math.log(n / 48) / Math.log(1.3) - 1e-9));
const room = (c) => Math.ceil((48 * 1.3 ** c) / 3) * 3;
const fits = (cap) => { let c = cls(cap); while (c >= 0 && room(c) > cap) c--; return c; }; // какой размер точно влезет в место
const F = new THREE.Frustum(), M = new THREE.Matrix4(), PL = new Float64Array(24);
const bin = new Uint8Array(MOST * 2), head = new Int32Array(BINS + 1), ord = new Int32Array(MOST * 2), from = new Int32Array(MOST * 2), till = new Int32Array(MOST * 2), full = new Int32Array(MOST * 2);

/** Мельче этого (радиус на расстояние) кусок на экране не виден: для глаза, для отражения в луже. */
/** Дальность отрисовки: far — докуда видны предметы, lod — докуда подробные модели, обе во сколько раз от обычной. */
export const REACH = { far: 1, lod: 1 };
export const TINY = { eye: 0.0017, mirror: 0.012, shadow: 0.075 };
/** Где сейчас глаз: мебели в комнатах тень нужна только рядом с ним. */
export const EYE = new THREE.Vector3(); EYE.zoom = 1; // zoom — во сколько раз прицел приближает

/** Битая кладка ближе этого рисуется кирпич к кирпичу, дальше, в тени и в отражении — облегчённой моделью. */
export const FINE = 17;
/** Мебель за целой стеной дальше этого не рисуем: сквозь окно с занавеской её всё равно не разглядеть. */
const SHUT = 24;
// Тень отбрасывает освещённая грань, а не изнанка: иначе под стеной на полу остаётся светлая полоса. Чтобы грань не темнила сама себя, глубину отодвигаем, на косом свету — сильнее.
export const CAST = new THREE.MeshDepthMaterial({ depthPacking: THREE.BasicDepthPacking, polygonOffset: true, polygonOffsetFactor: 2.6, polygonOffsetUnits: 400 });
const dirty = new Set();
/** Матрицы и обугленность отправляем все разом перед кадром: посреди отрисовки такая отправка останавливает видеочип. */
export function flush(renderer) { for (const m of dirty) if (m.visible) { dirty.delete(m); m.send(renderer); } }

class Page extends THREE.BatchedMesh {
  constructor(size, inst, material) {
    super(inst + 1, size, 0, material); this.name = 'page'; this.layers.enable(3); /* LIT из light.js */ this.size = size; this.most = inst; // последний номер — «никто»: его вершины схлопнуты в точку под землёй
    { const Z = this._matricesTexture.image.data; Z[inst * 16 + 13] = -1e3; Z[inst * 16 + 15] = 1; }
    this.castShadow = this.receiveShadow = true; this.customDepthMaterial = CAST; this.frustumCulled = false;
    const g = this.geometry, T = { position: Float32Array, normal: Int8Array, uv: Float32Array, aSurf: Uint8Array, aEdge: Uint16Array }; this.fresh = true;
    for (const [k, n, norm] of ATTR) g.setAttribute(k, new THREE.BufferAttribute(new T[k](size * n), n, norm)); g.setAttribute('aId', new THREE.BufferAttribute(new Uint16Array(size), 1));
    g.attributes.aId.onUpload(() => { this.fresh = false; }); this._geometryInitialized = true; this._initColorsTexture();
    this.ball = new Float32Array(inst * 4); this.from = new Int32Array(inst); this.len = new Int32Array(inst); this.cap = new Int32Array(inst); this.rad = new Float32Array(inst);
    this.on = new Uint8Array(inst); // 1 — сам по себе, 2 — лежит в отрезке с соседями
    this.calm = new Uint8Array(inst); this.laid = new Uint8Array(inst); this.sorter = new Float64Array(inst); this.chunk = new Int32Array(inst); this.see = new Float32Array(inst).fill(1e9);
    this.runs = { n: 0, ball: new Float32Array(inst * 4), from: new Int32Array(inst), a: new Int32Array(inst), b: new Int32Array(inst), room: new Uint8Array(inst) }; this.list = new Int32Array(inst); this.stale = true; this.top = 0;
    this.used = 0; this.held = 0; this.free = new Map(); this.ids = []; this.rows = new Set(); this.tint = true; this.wrote = 0; this.baked = 0;
  }

  // ---------------------------------------------------------------- место
  /** Место под need вершин: [откуда, сколько, номер]. Освободившееся место отдаём вместе с его номером: старые вершины в нём несут этот номер. */
  take(need) {
    for (let c = cls(need), k = c; k < c + 3; k++) { const f = this.free.get(k); if (f?.length) return f.pop(); }
    if (this.size - this.used < need || (!this.ids.length && this.top >= this.most)) return null; const s = [this.used, need, this.ids.length ? this.ids.pop() : this.top++]; this.used += need; return s;
  }
  give(id) {
    this.stale = true; if (!this.held) { this.used = this.baked = this.top = this.ids.length = 0; this.free.clear(); return; }
    const T = this._matricesTexture.image, o = id * 16; T.data.fill(0, o, o + 16); T.data[o + 13] = -1e3; T.data[o + 15] = 1; this.rows.add((id * 4 / T.width) | 0); dirty.add(this);
    const c = fits(this.cap[id]); if (c < 0) return; let f = this.free.get(c); if (!f) this.free.set(c, f = []); f.push([this.from[id], this.cap[id], id]);
  }

  put(id, data, from, cap) {
    const A = this.geometry.attributes, n = data.count; for (const [k, s] of ATTR) { A[k].array.set(data[k], from * s); this.touch(A[k], from * s, n * s); }
    A.aId.array.fill(id, from, from + n); A.aId.array.fill(this.most, from + n, from + cap); this.touch(A.aId, from, cap);
  }
  touch(a, o, n) { if (!this.fresh) a.addUpdateRange(o, n); a.needsUpdate = true; } // пока буфера в видеопамяти нет, он и так уйдёт целиком

  send(renderer) {
    const T = this._matricesTexture, w = T.image.width * 4;
    if (this.rows.size) { if (T.sent && this.rows.size < 5) for (const r of this.rows) T.addUpdateRange(r * w, w); else T.clearUpdateRanges(); this.rows.clear(); T.needsUpdate = true; renderer.initTexture(T); T.sent = true; }
    if (this.tint) { this.tint = false; this._colorsTexture.needsUpdate = true; renderer.initTexture(this._colorsTexture); }
  }

  // ---------------------------------------------------------------- отрезки
  /** Неподвижные куски целого дома, которые лежат в буфере подряд и относятся к одному отсеку, склеиваем в один отрезок. */
  join() {
    this.stale = false; const R = this.runs, K = this.sorter, want = this.base ? 2 : 1; let N = 0; R.n = 0;
    for (let i = 0; i < this.top; i++) if (this.on[i] === want) K[N++] = this.from[i] * MOST + i; K.subarray(0, N).sort(); const L = this.list; for (let i = 0; i < N; i++) L[i] = K[i] % MOST; this.N = N; if (!this.base) return;
    let end = -1, ch = -1; const B = this.ball, Q = R.ball;
    for (let u = 0; u < N; u++) {
      const i = L[u], o = i * 4;
      if (this.from[i] === end && this.chunk[i] === ch) {
        const k = R.n - 1, q = k * 4, dx = B[o] - Q[q], dy = B[o + 1] - Q[q + 1], dz = B[o + 2] - Q[q + 2], d = Math.hypot(dx, dy, dz); R.b[k] = u + 1;
        if (d + B[o + 3] > Q[q + 3]) { if (d + Q[q + 3] <= B[o + 3]) { for (let j = 0; j < 4; j++) Q[q + j] = B[o + j]; } else { const r = (d + Q[q + 3] + B[o + 3]) / 2, t = (r - Q[q + 3]) / d; Q[q] += dx * t; Q[q + 1] += dy * t; Q[q + 2] += dz * t; Q[q + 3] = r; } }
      } else { const k = R.n++; for (let j = 0; j < 4; j++) Q[k * 4 + j] = B[o + j]; R.from[k] = this.from[i]; R.a[k] = u; R.b[k] = u + 1; R.room[k] = this.see[i] < 1e8 ? (this.open.has(this.chunk[i]) ? 1 : 2) : 0; }
      end = this.from[i] + this.len[i]; ch = this.chunk[i];
    }
  }

  /** Переложить страницу: спокойные куски клетка к клетке, внутри клетки от крупных к мелким, беспокойные — в хвост. */
  bake() {
    const L = [], A = this.geometry.attributes, { from, len, see, rad, chunk, calm, on } = this; let n = 0;
    for (let i = 0; i < this.top; i++) if (on[i]) { L.push(i); n += len[i]; }
    L.sort((a, b) => calm[b] - calm[a] || chunk[a] - chunk[b] || see[b] - see[a] || rad[b] - rad[a]);
    for (const k in A) { const d = A[k], s = d.itemSize, old = d.array, T = new old.constructor(n * s); let o = 0; for (const i of L) { T.set(old.subarray(from[i] * s, (from[i] + len[i]) * s), o); o += len[i] * s; } old.set(T); d.clearUpdateRanges(); this.touch(d, 0, n * s); }
    let o = 0, cells = 0, ch = NaN; for (const i of L) { from[i] = o; this.cap[i] = len[i]; o += len[i]; on[i] = this.base && calm[i] ? 2 : 1; this.laid[i] = calm[i]; if (calm[i] && chunk[i] !== ch) { ch = chunk[i]; cells++; } }
    this.ids.length = 0; for (let i = 0; i < this.top; i++) if (!on[i]) this.ids.push(i);
    this.used = n; this.free.clear(); this.stale = true; this.baked = 1; return cells;
  }

  cull(cam) {
    if (this.stale) this.join();
    M.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); F.setFromProjectionMatrix(M, cam.coordinateSystem, cam.reversedDepth);
    for (let i = 0; i < 6; i++) { const p = F.planes[i]; PL[i * 4] = p.normal.x; PL[i * 4 + 1] = p.normal.y; PL[i * 4 + 2] = p.normal.z; PL[i * 4 + 3] = p.constant; }
    const e = cam.matrixWorld.elements, cx = e[12], cy = e[13], cz = e[14], fx = -e[8], fy = -e[9], fz = -e[10], flat = cam.isOrthographicCamera, mir = cam.userData.mirror, tiny = (mir ? TINY.mirror : TINY.eye) / Math.min(4, REACH.far), short = (mir ? 0.3 : 1) * REACH.far;
    const { see, rad, list, ball, kind } = this, zoom = Math.min(1, 1.73 / cam.projectionMatrix.elements[5]), S = this._multiDrawStarts, C = this._multiDrawCounts; let n = 0, m = 0; head.fill(0);
    if (kind === 1 && (flat || cam.userData.mirror)) { this._multiDrawCount = 0; return; }
    if (!this.base) { // рабочая страница: куски по порядку в буфере; уложенную рисуем от ближних клеток к дальним
      const near = this.baked ? 0.1 : 0;
      for (let u = 0; u < this.N; u++) {
        const i = list[u], o = i * 4, x = ball[o], y = ball[o + 1], z = ball[o + 2], r = ball[o + 3]; if (flat && r < TINY.shadow) continue;
        let out = false; for (let p = 0; p < 24; p += 4) if (PL[p] * x + PL[p + 1] * y + PL[p + 2] * z + PL[p + 3] < -r) { out = true; break; } if (out) continue;
        const dx = x - cx, dy = y - cy, dz = z - cz; if (!flat) { const d = Math.sqrt(dx * dx + dy * dy + dz * dz); if (r < d * tiny || d > see[i] * short || kind === 1 && d * zoom - r >= FINE || kind === 2 && !mir && d * zoom - r < FINE) continue; }
        from[n] = this.from[i]; till[n] = from[n] + this.len[i]; const b = bin[n] = Math.max(0, Math.min(BINS - 1, ((dx * fx + dy * fy + dz * fz) * near) | 0)); head[b + 1]++; n++;
      }
      for (let b = 0; b < BINS; b++) head[b + 1] += head[b]; for (let k = 0; k < n; k++) ord[head[bin[k]]++] = k;
      let end = -1e9; for (let k = 0; k < n; k++) { const q = ord[k], a = from[q]; if (m && a >= end && a - end <= GAP) C[m - 1] = till[q] - S[m - 1]; else { S[m] = a; C[m++] = till[q] - a; } end = till[q]; }
      this._multiDrawCount = m; this._multiDrawBytesPerElement = 1; this._visibilityChanged = false; return;
    }
    const R = this.runs, N = R.n, all = N + this.top;
    for (let j = 0; j < all; j++) {
      const own = j >= N, i = own ? j - N : j; if (own && this.on[i] !== 1) continue;
      const B = own ? ball : R.ball, o = i * 4, x = B[o], y = B[o + 1], z = B[o + 2], r = B[o + 3];
      if (own && flat && r < TINY.shadow) continue;
      let out = false; for (let p = 0; p < 24; p += 4) if (PL[p] * x + PL[p + 1] * y + PL[p + 2] * z + PL[p + 3] < -r) { out = true; break; } if (out) continue;
      const dx = x - cx, dy = y - cy, dz = z - cz, q = dx * fx + dy * fy + dz * fz;
      if (own) { const d = flat ? q * 0.5 : Math.sqrt(dx * dx + dy * dy + dz * dz); if (!flat && (r < d * tiny || d > see[i] * short)) continue; from[n] = this.from[i]; till[n] = full[n] = from[n] + this.len[i]; }
      else { // в отрезке куски лежат от важных к мелким: вдали рисуем только начало
        let b = R.b[i]; const a = R.a[i], l = list[b - 1];
        if (flat) { if (R.room[i] && Math.hypot(x - EYE.x, y - EYE.y, z - EYE.z) - r > 20) continue; while (b > a && rad[list[b - 1]] < TINY.shadow) b--; }
        else { const d = Math.max(0, Math.sqrt(dx * dx + dy * dy + dz * dz) - r); if (R.room[i] === 2 && d * zoom > SHUT) continue; while (b > a && (rad[list[b - 1]] < d * tiny || see[list[b - 1]] * short < d)) b--; }
        if (b === a) continue; const t = list[b - 1]; from[n] = R.from[i]; till[n] = this.from[t] + this.len[t]; full[n] = this.from[l] + this.len[l];
      }
      const b = bin[n] = Math.max(0, Math.min(BINS - 1, ((q - r) * 0.17) | 0)); head[b + 1]++; n++;
    }
    for (let b = 0; b < BINS; b++) head[b + 1] += head[b];
    for (let k = 0; k < n; k++) ord[head[bin[k]]++] = k;
    let last = -1; for (let k = 0; k < n; k++) { const q = ord[k], a = from[q]; if (a === last && a - S[m - 1] - C[m - 1] <= GAP) C[m - 1] = till[q] - S[m - 1]; else { S[m] = a; C[m++] = till[q] - a; } last = full[q]; }
    this._multiDrawCount = m; this._multiDrawBytesPerElement = 1; this._visibilityChanged = false;
  }
  onBeforeRender(r, s, cam) { if (dirty.delete(this)) this.send(r); this.cull(cam); }
  onBeforeShadow(r, o, cam, shadowCam) { if (dirty.delete(this)) this.send(r); this.cull(shadowCam); }
}

export class Batch {
  /** first — сколько вершин займёт целый дом, many — сколько в нём кусков. */
  constructor(scene, material, first, step = WORK, many = 0) {
    this.scene = scene; this.material = material; this.pages = []; this.open = new Set(); this.step = step; this.on = true; this.sealed = false; this.m4 = new THREE.Matrix4();
    const n = Math.max(1, Math.ceil(many / BASE), Math.ceil(first / 400000)); this.share = Math.ceil(first / n); this.parts = n; this.each = Math.min(BASE, Math.ceil((many / n) * 1.15) + 24); this.page(this.share, this.each);
  }

  page(size, inst, kind = 0) {
    const m = new Page(size, inst, this.material); m.kind = kind; m.visible = this.on; if (this.pages.length) m.castShadow = this.pages[0].castShadow; m.base = !this.sealed; m.stale = true; m.open = this.open;
    this.scene.add(m); this.pages.push(m); return m;
  }

  /** origin — начало координат куска в здании, char — обугленность 0..1. chunk — отсек дома, если кусок неподвижен; see — дальше не рисуем. kind: 1 — подробная модель, 2 — её облегчённая пара. */
  add(data, origin, char = 0, chunk = -1, see = 1e9, kind = 0) {
    const n = data.count, need = this.sealed ? room(cls(n)) : n; let m = null, s = null;
    // сперва страницы, в которые и так пишем, потом запечённые, где осталось место
    for (const old of [false, true]) { for (let i = this.pages.length - 1; i >= 0 && !s; i--) { const q = this.pages[i]; if (q.base === this.sealed || q.kind !== kind || !!q.baked !== old) continue; s = q.take(need); if (s) m = q; } if (s) break; }
    if (!s) { m = this.sealed ? this.page(Math.max(this.step, need), INST, kind) : this.page(Math.max(Math.ceil(this.share * (this.pages.length < this.parts ? 1 : 0.1)), need), this.each); s = m.take(need); }
    const id = s[2]; m.held++; m.put(id, data, s[0], s[1]); m.wrote = performance.now(); m.stale = true;
    m.from[id] = s[0]; m.cap[id] = s[1]; m.len[id] = n; m.on[id] = 1; m.laid[id] = 0; m.calm[id] = chunk >= 0 ? 1 : 0; m.chunk[id] = chunk; m.see[id] = see;
    // шар вокруг куска: середина коробки и самая дальняя вершина
    const A = data.position, l = n * 3; let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9, r = 0;
    for (let i = 0; i < l; i += 3) { const x = A[i], y = A[i + 1], z = A[i + 2]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z; }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, cz = (z0 + z1) / 2; for (let i = 0; i < l; i += 3) { const x = A[i] - cx, y = A[i + 1] - cy, z = A[i + 2] - cz, d = x * x + y * y + z * z; if (d > r) r = d; }
    const h = { m, id, origin, cx, cy, cz, r: Math.sqrt(r) }; m.rad[id] = h.r;
    this.char(h, char);
    return h;
  }

  char(h, k) { if (h.mate) this.char(h.mate, k); const A = h.m._colorsTexture.image.data, o = h.id * 4; A[o] = h.origin[0]; A[o + 1] = h.origin[1]; A[o + 2] = h.origin[2]; A[o + 3] = 1 - k; h.m.tint = true; dirty.add(h.m); }
  matrix(h, m) {
    if (h.mate) this.matrix(h.mate, m);
    const p = h.m, o = h.id * 4, e = m.elements, x = h.cx, y = h.cy, z = h.cz, B = p.ball, T = p._matricesTexture.image; T.data.set(e, h.id * 16); p.rows.add((o / T.width) | 0); dirty.add(p);
    B[o] = e[0] * x + e[4] * y + e[8] * z + e[12]; B[o + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]; B[o + 2] = e[2] * x + e[6] * y + e[10] * z + e[14]; B[o + 3] = h.r;
  }
  reach(h, see) { if (h.mate) this.reach(h.mate, see); h.m.see[h.id] = see; }
  /** Кусок улёгся: при ближайшей укладке ляжет рядом с соседями по клетке. */
  still(h) { if (h.mate) this.still(h.mate); const { m, id } = h, B = m.ball, o = id * 4; if (m.calm[id]) return; m.calm[id] = 1; m.chunk[id] = (((Math.floor(B[o] / CELL) & 1023) << 12) | ((Math.floor(B[o + 2] / CELL) & 1023) << 2) | (Math.floor(B[o + 1] / 9) & 3)) + 1e6; }
  /** Кусок снова двинулся: мебель вынимаем из отрезка целого дома. */
  stir(h) { if (h.mate) this.stir(h.mate); const { m, id } = h; if (!m.calm[id]) return; m.calm[id] = m.laid[id] = 0; if (m.on[id] === 2) { m.on[id] = 1; m.stale = true; } }

  drop(h) { if (h.mate) this.drop(h.mate); const { m, id } = h; if (m.on[id] === 2) m.stale = true; m.on[id] = m.calm[id] = 0; m.held--; if (!m.base) m.give(id); }

  /** Дом построен: всё уложить по отсекам, больше эти страницы не трогаем. */
  seal() { for (const m of this.pages) m.bake(); this.sealed = true; }
  /** Уложить одну рабочую страницу, если на ней многое улеглось и в неё давно не пишут. true — уложили. */
  tidy(now) {
    for (const m of this.pages) {
      if (m.base || now - m.wrote < 700 || now - (m.tidied || 0) < 2500) continue; let n = 0; for (let i = 0; i < m.top; i++) if (m.on[i] && m.calm[i] && !m.laid[i]) n++;
      if (n < 12 || n < m.held * 0.12) { m.tidied = now - 1500; continue; } m.tidied = now; m.bake(); return true;
    }
    return false;
  }

  /** Отсек вскрыло: мебель в нём теперь видно издалека. */
  unveil(chunk) { if (this.open.has(chunk)) return; this.open.add(chunk); for (const m of this.pages) if (m.base) m.stale = true; }
  /** Спящий дом не рисуем вовсе. */
  show(on) { this.on = on; for (const m of this.pages) m.visible = on; }
  get vertices() { return this.pages.reduce((s, m) => s + m.size, 0); }
  dispose() { for (const m of this.pages) { dirty.delete(m); this.scene.remove(m); m.dispose(); } this.pages.length = 0; }
}
