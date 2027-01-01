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
    // невязка с учётом тёплого старта
    this.mul(this.x, this.ap);
    for (let i = 0; i < N; i++) this.r[i] -= this.ap[i];
    const rz = this.precond();
    this.p.set(this.z);
    this.rz = rz; this.tol = f2 * 1e-7;
    this.iter = 0; this.maxIter = 900;
    this.done = n === 0 || rz <= this.tol;
  }

  /** z = M⁻¹·r поблочно, возвращает r·z. */
  precond() {
    const { inv: K, r, z, n } = this; let s = 0;
    for (let i = 0, q = 0, e = 0; i < n; i++, q += 6, e += 36) {
      const a = r[q], b = r[q + 1], c = r[q + 2], d = r[q + 3], f = r[q + 4], g = r[q + 5];
      for (let k = 0, o = e; k < 6; k++, o += 6) { const v = z[q + k] = K[o] * a + K[o + 1] * b + K[o + 2] * c + K[o + 3] * d + K[o + 4] * f + K[o + 5] * g; s += v * r[q + k]; }
    }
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
      if (++this.iter >= this.maxIter || rz <= this.tol) this.done = true;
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

  /** Какие связи рвутся сейчас: перегруженные и при этом самые нагруженные в своей окрестности. */
  failing(u) {
    const mx = new Float32Array(this.n);
    for (let b = 0; b < this.m; b++) {
      const i = this.bi[b], j = this.bj[b];
      if (u[b] > mx[i]) mx[i] = u[b];
      if (j >= 0 && u[b] > mx[j]) mx[j] = u[b];
    }
    const out = [];
    for (let b = 0; b < this.m; b++) {
      const j = this.bj[b];
      if (u[b] > 1 && u[b] >= 0.6 * Math.max(mx[this.bi[b]], j >= 0 ? mx[j] : 0)) out.push(b);
    }
    return out;
  }

  /** Коэффициент использования каждой связи (1 = предел прочности). */
  utilization() {
    const { x, g: G, bi, bj, bonds } = this;
    const res = new Float32Array(this.m);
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
      res[b] = Math.max(ut, uc, us);
    }
    return res;
  }
}
