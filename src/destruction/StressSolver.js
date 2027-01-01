// Линейно-упругий расчёт конструкции: узлы (куски/панели, 6 степеней свободы) + связи (швы).
// Решается K·u = F методом сопряжённых градиентов без сборки матрицы.
// По перемещениям получаем напряжения в швах: растяжение, сжатие, сдвиг, изгиб.

const KN = 1e9;          // нормальная жёсткость шва, Па/м
const KS = 0.45 * KN;    // сдвиговая

/** Обратить симметричный блок 6×6 на месте (Гаусс — Жордан). Пустой блок остаётся нулевым. */
function invert6(K, o) {
  for (let c = 0; c < 6; c++) {
    const d = K[o + c * 7]; if (!(Math.abs(d) > 1e-9)) { for (let k = 0; k < 36; k++) K[o + k] = 0; return; }
    const inv = 1 / d; K[o + c * 7] = 1;
    for (let k = 0; k < 6; k++) K[o + c * 6 + k] *= inv;
    for (let r = 0; r < 6; r++) {
      if (r === c) continue; const f = K[o + r * 6 + c]; K[o + r * 6 + c] = 0;
      if (f) for (let k = 0; k < 6; k++) K[o + r * 6 + k] -= f * K[o + c * 6 + k];
    }
  }
}

export class StressSolver {
  constructor() { this.n = 0; this.m = 0; this.done = true; }

  /**
   * nodes: [{ pos:[x,y,z], load:Н, sol?:Float64Array(6) }]
   * bonds: [{ i, j (-1 = земля), c:[x,y,z], n:[..], t:[..] (вдоль шва), A, I1, I2, ref }]
   */
  build(nodes, bonds) { for (const g = this.buildSteps(nodes, bonds); !g.next().done;); }
  /** Сборка порциями. */
  *buildSteps(nodes, bonds) {
    const n = this.n = nodes.length, m = this.m = bonds.length;
    this.nodes = nodes; this.bonds = bonds;
    const N = n * 6;
    this.x = new Float64Array(N); this.r = new Float64Array(N); this.p = new Float64Array(N);
    this.ap = new Float64Array(N); this.z = new Float64Array(N); this.inv = new Float64Array(n * 36);
    const G = this.g = new Float64Array(m * 21);
    this.bi = new Int32Array(m); this.bj = new Int32Array(m);
    const K = this.inv;
    // часть, которая ни на чём не стоит, в систему не берём: решения у неё нет
    const par = new Int32Array(n + 1); for (let i = 0; i <= n; i++) par[i] = i;
    const find = (a) => { while (par[a] !== a) a = par[a] = par[par[a]]; return a; };
    for (const B of bonds) { const a = find(B.i + 1), c = find(B.j + 1); if (a !== c) par[Math.max(a, c)] = Math.min(a, c); }

    for (let b = 0; b < m; b++) {
      if ((b & 127) === 127) yield;
      const B = bonds[b], o = b * 21;
      this.bi[b] = B.i; this.bj[b] = B.j;
      const nx = B.n[0], ny = B.n[1], nz = B.n[2], tx = B.t[0], ty = B.t[1], tz = B.t[2];
      const sx = ny * tz - nz * ty, sy = nz * tx - nx * tz, sz = nx * ty - ny * tx;
      const P = nodes[B.i].pos;
      G[o] = B.c[0] - P[0]; G[o + 1] = B.c[1] - P[1]; G[o + 2] = B.c[2] - P[2];
      if (B.j >= 0) {
        const Q = nodes[B.j].pos;
        G[o + 3] = B.c[0] - Q[0]; G[o + 4] = B.c[1] - Q[1]; G[o + 5] = B.c[2] - Q[2];
      }
      G[o + 6] = nx; G[o + 7] = ny; G[o + 8] = nz;
      G[o + 9] = tx; G[o + 10] = ty; G[o + 11] = tz;
      G[o + 12] = sx; G[o + 13] = sy; G[o + 14] = sz;
      if (find(B.i + 1)) continue;
      G[o + 15] = KN * B.A;            // вдоль нормали
      G[o + 16] = KS * B.A;            // сдвиг
      G[o + 17] = KN * B.I1;           // изгиб вокруг линии шва
      G[o + 18] = KN * B.I2;           // изгиб в плоскости шва
      G[o + 19] = KS * (B.I1 + B.I2);  // кручение

      for (let side = 0; side < 2; side++) {
        const k = side ? B.j : B.i;
        if (k < 0) continue;
        const rx = G[o + side * 3], ry = G[o + side * 3 + 1], rz = G[o + side * 3 + 2], q = k * 6;
        // блок 6×6 узла: отклик шва на единичное смещение и поворот узла по каждой оси
        const kn = G[o + 15] - G[o + 16], ks = G[o + 16], a1 = G[o + 17], a2 = G[o + 18], a3 = G[o + 19];
        for (let c = 0; c < 6; c++) {
          const wx = c === 3 ? 1 : 0, wy = c === 4 ? 1 : 0, wz = c === 5 ? 1 : 0;
          const dx = (c === 0 ? 1 : 0) + wy * rz - wz * ry, dy = (c === 1 ? 1 : 0) + wz * rx - wx * rz, dz = (c === 2 ? 1 : 0) + wx * ry - wy * rx;
          const dn = (dx * nx + dy * ny + dz * nz) * kn, fx = dx * ks + nx * dn, fy = dy * ks + ny * dn, fz = dz * ks + nz * dn;
          const m1 = (wx * tx + wy * ty + wz * tz) * a1, m2 = (wx * sx + wy * sy + wz * sz) * a2, m3 = (wx * nx + wy * ny + wz * nz) * a3, e = q * 6 + c * 6;
          K[e] += fx; K[e + 1] += fy; K[e + 2] += fz;
          K[e + 3] += ry * fz - rz * fy + tx * m1 + sx * m2 + nx * m3; K[e + 4] += rz * fx - rx * fz + ty * m1 + sy * m2 + ny * m3; K[e + 5] += rx * fy - ry * fx + tz * m1 + sz * m2 + nz * m3;
        }
      }
    }

    let f2 = 0;
    for (let i = 0; i < n; i++) {
      if ((i & 255) === 255) yield;
      const nd = nodes[i], q = i * 6;
      invert6(K, i * 36);
      this.r[q + 1] = -nd.load;
      f2 += nd.load * nd.load * K[i * 36 + 7];
      if (nd.sol) for (let k = 0; k < 6; k++) this.x[q + k] = nd.sol[k];
    }
    yield* this.coarse();
    // невязка с учётом тёплого старта
    this.mul(this.x, this.ap);
    for (let i = 0; i < N; i++) this.r[i] -= this.ap[i];
    const rz = this.precond();
    this.p.set(this.z);
    this.rz = rz; this.tol = f2 * 1e-7;
    this.iter = 0; this.maxIter = 900; this.was = null; this.rough = this.exact = false;
    this.done = n === 0 || rz <= this.tol;
  }

  /**
   * Грубый уровень: узлы собраны в жёсткие блоки по несколько штук, для блоков система решается точно (Холецкий по профилю).
   * Он сразу передаёт нагрузку через весь дом, поэтому итераций нужны десятки, а не тысячи.
   */
  *coarse() {
    const { n, m, bi, bj, g: G, nodes } = this, deg = new Int32Array(n + 1);
    for (let b = 0; b < m; b++) if (bj[b] >= 0) { deg[bi[b] + 1]++; deg[bj[b] + 1]++; }
    for (let i = 0; i < n; i++) deg[i + 1] += deg[i];
    const at = deg.slice(), nb = new Int32Array(deg[n]); for (let b = 0; b < m; b++) if (bj[b] >= 0) { nb[at[bi[b]]++] = b; nb[at[bj[b]]++] = b; }
    const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => nodes[a].pos[0] - nodes[b].pos[0]), grp = new Int32Array(n).fill(-1), other = (b, i) => (bi[b] === i ? bj[b] : bi[b]), sets = [];
    for (const i of order) { // блок растёт от соседа к соседу, сначала по самым жёстким стыкам
      if (grp[i] >= 0) continue; const id = sets.length, set = [i], edge = []; grp[i] = id; sets.push(set);
      for (let c = i; set.length < 9;) {
        for (let k = deg[c]; k < deg[c + 1]; k++) if (grp[other(nb[k], c)] < 0 && nodes[other(nb[k], c)].g === nodes[i].g) edge.push([G[nb[k] * 21 + 15], other(nb[k], c)]);
        let best = -1; for (let k = 0; k < edge.length; k++) if (grp[edge[k][1]] < 0 && (best < 0 || edge[k][0] > edge[best][0])) best = k;
        if (best < 0) break; c = edge[best][1]; edge.splice(best, 1); grp[c] = id; set.push(c);
      }
    }
    yield;
    for (const set of sets) if (set.length < 3 && nodes[set[0]].g < 0) { // одиночек — к самому жёсткому соседу
      let best = -1, w = 0; for (const i of set) for (let k = deg[i]; k < deg[i + 1]; k++) { const g = grp[other(nb[k], i)]; if (g !== grp[i] && sets[g].length >= 3 && nodes[sets[g][0]].g < 0 && G[nb[k] * 21 + 15] > w) { w = G[nb[k] * 21 + 15]; best = g; } }
      if (best >= 0) { for (const i of set) { grp[i] = best; sets[best].push(i); } set.length = 0; }
    }
    const mid = (set) => { const c = [0, 0, 0]; for (const i of set) for (let k = 0; k < 3; k++) c[k] += nodes[i].pos[k] / set.length; return c; };
    const list = sets.filter((q) => q.length).map((set) => ({ set, c: mid(set) })).sort((a, b) => a.c[0] - b.c[0]), ng = this.ng = list.length, M = ng * 6;
    const C = new Float64Array(ng * 3), first = new Int32Array(ng); list.forEach(({ set, c }, g) => { C.set(c, g * 3); first[g] = g; for (const i of set) grp[i] = g; });
    for (let b = 0; b < m; b++) if (bj[b] >= 0) { const a = grp[bi[b]], c = grp[bj[b]]; if (a > c) first[a] = Math.min(first[a], c); else first[c] = Math.min(first[c], a); }
    const row = new Int32Array(M + 1), lo = new Int32Array(M); // строка i хранит столбцы lo[i]..i
    for (let i = 0, o = 0; i < M; i++) { lo[i] = first[(i / 6) | 0] * 6; row[i] = o - lo[i]; o += i - lo[i] + 1; row[M] = o; }
    const A = new Float64Array(row[M]), K3 = new Float64Array(9), M3 = new Float64Array(9), R = [new Float64Array(9), new Float64Array(9)], KR = [new Float64Array(9), new Float64Array(9)];
    yield;
    for (let b = 0; b < m; b++) {
      if ((b & 255) === 255) yield;
      const ga = grp[bi[b]], gb = bj[b] >= 0 ? grp[bj[b]] : -1; if (ga === gb) continue; const o = b * 21, ks = G[o + 16], kn = G[o + 15] - ks, c = this.bonds[b].c;
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
        K3[i * 3 + j] = (i === j ? ks : 0) + kn * G[o + 6 + i] * G[o + 6 + j];
        M3[i * 3 + j] = G[o + 17] * G[o + 9 + i] * G[o + 9 + j] + G[o + 18] * G[o + 12 + i] * G[o + 12 + j] + G[o + 19] * G[o + 6 + i] * G[o + 6 + j];
      }
      const ids = gb < 0 ? [ga] : [ga, gb];
      ids.forEach((g, q) => { const x = c[0] - C[g * 3], y = c[1] - C[g * 3 + 1], z = c[2] - C[g * 3 + 2], r = R[q], k = KR[q]; r[1] = z; r[2] = -y; r[3] = -z; r[5] = x; r[6] = y; r[7] = -x; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) k[i * 3 + j] = K3[i * 3] * r[j] + K3[i * 3 + 1] * r[3 + j] + K3[i * 3 + 2] * r[6 + j]; });
      for (let p = 0; p < ids.length; p++) for (let q = 0; q < ids.length; q++) {
        if (ids[q] > ids[p]) continue; const sg = p === q ? 1 : -1, P = ids[p] * 6, Q = ids[q] * 6, rp = R[p], kq = KR[q], kp = KR[p];
        for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
          if (P + i >= Q + j) A[row[P + i] + Q + j] += sg * K3[i * 3 + j];
          if (P + i >= Q + 3 + j) A[row[P + i] + Q + 3 + j] += sg * kq[i * 3 + j];
          A[row[P + 3 + i] + Q + j] += sg * kp[j * 3 + i];
          if (P + 3 + i >= Q + 3 + j) A[row[P + 3 + i] + Q + 3 + j] += sg * (M3[i * 3 + j] + rp[i] * kq[j] + rp[3 + i] * kq[3 + j] + rp[6 + i] * kq[6 + j]);
        }
      }
    }
    for (let i = 0; i < M; i++) { // разложение на месте
      if (i % 24 === 23) yield; const ri = row[i], li = lo[i], d0 = A[ri + i];
      for (let j = li; j < i; j++) { const rj = row[j]; let v = A[ri + j]; for (let k = Math.max(li, lo[j]); k < j; k++) v -= A[ri + k] * A[rj + k]; A[ri + j] = v * A[rj + j]; }
      let d = d0; for (let k = li; k < i; k++) d -= A[ri + k] * A[ri + k]; A[ri + i] = d > d0 * 1e-9 && d > 0 ? 1 / Math.sqrt(d) : 0; // на диагонали сразу обратное
    }
    this.co = { A, row, lo, grp, C, M, y: new Float64Array(M) };
  }

  /** z += P·Kc⁻¹·Pᵀ·r — поправка от грубого уровня. */
  lift() {
    const { A, row, lo, grp, C, M, y } = this.co, { r, z, n, nodes } = this; y.fill(0);
    for (let i = 0, q = 0; i < n; i++, q += 6) {
      const g = grp[i], o = g * 6, P = nodes[i].pos, a = P[0] - C[g * 3], b = P[1] - C[g * 3 + 1], c = P[2] - C[g * 3 + 2], fx = r[q], fy = r[q + 1], fz = r[q + 2];
      y[o] += fx; y[o + 1] += fy; y[o + 2] += fz; y[o + 3] += r[q + 3] + b * fz - c * fy; y[o + 4] += r[q + 4] + c * fx - a * fz; y[o + 5] += r[q + 5] + a * fy - b * fx;
    }
    for (let i = 0; i < M; i++) { const R = row[i]; let v = y[i]; for (let k = lo[i]; k < i; k++) v -= A[R + k] * y[k]; y[i] = v * A[R + i]; }
    for (let i = M - 1; i >= 0; i--) { const R = row[i], v = y[i] *= A[R + i]; if (v) for (let k = lo[i]; k < i; k++) y[k] -= A[R + k] * v; }
    for (let i = 0, q = 0; i < n; i++, q += 6) {
      const g = grp[i], o = g * 6, P = nodes[i].pos, a = P[0] - C[g * 3], b = P[1] - C[g * 3 + 1], c = P[2] - C[g * 3 + 2], wx = y[o + 3], wy = y[o + 4], wz = y[o + 5];
      z[q] += y[o] + wy * c - wz * b; z[q + 1] += y[o + 1] + wz * a - wx * c; z[q + 2] += y[o + 2] + wx * b - wy * a; z[q + 3] += wx; z[q + 4] += wy; z[q + 5] += wz;
    }
  }

  /** z = M⁻¹·r: поблочно в каждом узле плюс грубый уровень. Возвращает r·z. */
  precond() {
    const { inv: K, r, z, n } = this; 
    for (let i = 0, q = 0, e = 0; i < n; i++, q += 6, e += 36) {
      const a = r[q], b = r[q + 1], c = r[q + 2], d = r[q + 3], f = r[q + 4], g = r[q + 5];
      for (let k = 0, o = e; k < 6; k++, o += 6) { z[q + k] = K[o] * a + K[o + 1] * b + K[o + 2] * c + K[o + 3] * d + K[o + 4] * f + K[o + 5] * g; }
    }
    this.lift(); let s = 0; for (let i = 0, N = n * 6; i < N; i++) s += r[i] * z[i];
    return s;
  }

  mul(x, out) {
    out.fill(0);
    const G = this.g, bi = this.bi, bj = this.bj;
    for (let b = 0, m = this.m; b < m; b++) {
      const o = b * 21, i = bi[b] * 6, j = bj[b] * 6;
      const ax = G[o], ay = G[o + 1], az = G[o + 2];
      const wx = x[i + 3], wy = x[i + 4], wz = x[i + 5];
      let dx = -(x[i] + wy * az - wz * ay), dy = -(x[i + 1] + wz * ax - wx * az), dz = -(x[i + 2] + wx * ay - wy * ax);
      let px = -wx, py = -wy, pz = -wz;
      let bx = 0, by = 0, bz = 0;
      if (j >= 0) {
        bx = G[o + 3]; by = G[o + 4]; bz = G[o + 5];
        const vx = x[j + 3], vy = x[j + 4], vz = x[j + 5];
        dx += x[j] + vy * bz - vz * by; dy += x[j + 1] + vz * bx - vx * bz; dz += x[j + 2] + vx * by - vy * bx;
        px += vx; py += vy; pz += vz;
      }
      const nx = G[o + 6], ny = G[o + 7], nz = G[o + 8];
      const ks = G[o + 16], dn = (dx * nx + dy * ny + dz * nz) * (G[o + 15] - ks);
      const fx = dx * ks + nx * dn, fy = dy * ks + ny * dn, fz = dz * ks + nz * dn;
      const tx = G[o + 9], ty = G[o + 10], tz = G[o + 11], sx = G[o + 12], sy = G[o + 13], sz = G[o + 14];
      const m1 = (px * tx + py * ty + pz * tz) * G[o + 17], m2 = (px * sx + py * sy + pz * sz) * G[o + 18];
      const m3 = (px * nx + py * ny + pz * nz) * G[o + 19];
      const mx = tx * m1 + sx * m2 + nx * m3, my = ty * m1 + sy * m2 + ny * m3, mz = tz * m1 + sz * m2 + nz * m3;
      out[i] -= fx; out[i + 1] -= fy; out[i + 2] -= fz;
      out[i + 3] -= ay * fz - az * fy + mx; out[i + 4] -= az * fx - ax * fz + my; out[i + 5] -= ax * fy - ay * fx + mz;
      if (j >= 0) {
        out[j] += fx; out[j + 1] += fy; out[j + 2] += fz;
        out[j + 3] += by * fz - bz * fy + mx; out[j + 4] += bz * fx - bx * fz + my; out[j + 5] += bx * fy - by * fx + mz;
      }
    }
  }

  /** Список рвущихся связей перестал меняться — дальше уточнять незачем, дом всё равно сейчас изменится. */
  settled() {
    if (this.exact) return false; const u = this.utilization(), f = this.failing(u).filter((b) => u[b] > 1.5), old = this.was; this.was = new Set(f);
    if (!old || this.iter < (f.length > 120 ? 40 : 80) || f.length < 12) return false; let same = 0; for (const b of f) if (old.has(b)) same++;
    return this.rough = same >= (f.length > 120 ? 0.85 : 0.94) * Math.max(f.length, old.size); // дом сыплется целиком — хватит и общей картины
  }

  /** Крутит итерации, пока не сойдётся или не кончится бюджет (мс). Возвращает true, когда решение готово. */
  iterate(budgetMs) {
    const t0 = performance.now(), N = this.n * 6;
    const { x, r, p, ap, z } = this;
    while (!this.done) {
      this.mul(p, ap);
      let pap = 0;
      for (let i = 0; i < N; i++) pap += p[i] * ap[i];
      if (!(pap > 0)) { this.done = true; break; }
      const al = this.rz / pap;
      for (let i = 0; i < N; i++) { x[i] += al * p[i]; r[i] -= al * ap[i]; }
      const rz = this.precond();
      const be = rz / this.rz;
      this.rz = rz;
      for (let i = 0; i < N; i++) p[i] = z[i] + be * p[i];
      if (++this.iter >= this.maxIter || rz <= this.tol || (this.iter % 20 === 0 && this.settled())) this.done = true;
      if ((this.iter & 1) === 0 && performance.now() - t0 > budgetMs) break;
    }
    if (this.done) {
      for (let i = 0; i < this.n; i++) {
        const nd = this.nodes[i];
        if (!nd.sol) nd.sol = new Float64Array(6);
        for (let k = 0; k < 6; k++) nd.sol[k] = x[i * 6 + k];
      }
    }
    return this.done;
  }

  /**
   * Что рвётся при запасе grit. Лестничная клетка (core) — последней: сначала отлетает навешанное на неё, и только если перегружена она одна
   * и расчёт доведён до конца, сдаёт и она. null — решение пока грубое, надо досчитать: прикидка врёт как раз на жёстких местах.
   */
  verdict(u, grit) {
    const f = this.failing(u).filter((b) => u[b] > grit); if (!f.some((b) => this.bonds[b].core)) return f;
    const hung = f.filter((b) => !this.bonds[b].core); if (hung.length) return hung;
    if (this.rough && !this.exact) { this.exact = true; this.done = false; return null; } return f;
  }

  /** Какие связи рвутся сейчас: перегруженные и при этом самые нагруженные в своей окрестности. */
  failing(u) {
    const mx = new Float32Array(this.n), torn = new Uint8Array(this.n); // torn — у узла рвутся связи с соседом
    for (let b = 0; b < this.m; b++) {
      const i = this.bi[b], j = this.bj[b];
      if (u[b] > mx[i]) mx[i] = u[b];
      if (j >= 0 && u[b] > mx[j]) mx[j] = u[b];
      if (u[b] > 1 && this.bonds[b].tie) { torn[i] = 1; if (j >= 0) torn[j] = 1; }
    }
    const out = [];
    for (let b = 0; b < this.m; b++) {
      const j = this.bj[b];
      if (u[b] > 15) { out.push(b); continue; } // висит ни на чём
      // сварные связи между панелями слабее опор и рвутся первыми: падающая часть отрывается, а не тянет соседей
      if (!this.bonds[b].tie && (torn[this.bi[b]] || (j >= 0 && torn[j]))) continue;
      if (u[b] > 1 && u[b] >= 0.6 * Math.max(mx[this.bi[b]], j >= 0 ? mx[j] : 0)) out.push(b);
    }
    return out;
  }

  /** Коэффициент использования каждой связи (1 = предел прочности). */
  utilization() {
    const { x, g: G, bi, bj, bonds } = this;
    const res = new Float32Array(this.m), seat = this.seat = new Uint8Array(this.m); // seat — стык сжат и раздавить его нечему
    for (let b = 0; b < this.m; b++) {
      const o = b * 21, i = bi[b] * 6, j = bj[b] * 6, B = bonds[b];
      const ax = G[o], ay = G[o + 1], az = G[o + 2];
      const wx = x[i + 3], wy = x[i + 4], wz = x[i + 5];
      let dx = -(x[i] + wy * az - wz * ay), dy = -(x[i + 1] + wz * ax - wx * az), dz = -(x[i + 2] + wx * ay - wy * ax);
      let px = -wx, py = -wy, pz = -wz;
      if (j >= 0) {
        const bx = G[o + 3], by = G[o + 4], bz = G[o + 5], vx = x[j + 3], vy = x[j + 4], vz = x[j + 5];
        dx += x[j] + vy * bz - vz * by; dy += x[j + 1] + vz * bx - vx * bz; dz += x[j + 2] + vx * by - vy * bx;
        px += vx; py += vy; pz += vz;
      }
      const nx = G[o + 6], ny = G[o + 7], nz = G[o + 8];
      const dn = dx * nx + dy * ny + dz * nz;
      const sx = dx - nx * dn, sy = dy - ny * dn, sz = dz - nz * dn;
      const bend = KN * (Math.abs(px * G[o + 9] + py * G[o + 10] + pz * G[o + 11]) * B.y1
        + Math.abs(px * G[o + 12] + py * G[o + 13] + pz * G[o + 14]) * B.y2);
      const sig = KN * dn;
      const tau = KS * (Math.hypot(sx, sy, sz) + Math.abs(px * nx + py * ny + pz * nz) * B.y2 * 0.7);
      const S = B.S, h = B.health;
      const ut = (sig + bend) / (S.t * h), uc = (bend - sig) / (S.c * h);
      const us = tau / (S.s * h + 0.6 * Math.max(0, -sig));
      res[b] = Math.max(ut, uc, us); seat[b] = sig < 0 && uc < 1 && us < 1 ? 1 : 0;
    }
    return res;
  }
}
