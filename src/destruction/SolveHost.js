// Передача расчёта конструкции в отдельный поток. Узлы и связи упакованы в числа, обратно приходят загрузка связей и список порванных.
import { StressSolver } from './StressSolver.js';

const NS = 11, BS = 22;

/** Упаковать граф дома. */
export function pack(id, nodes, bonds) {
  const N = new Float64Array(nodes.length * NS), B = new Float64Array(bonds.length * BS);
  nodes.forEach((n, i) => { const o = i * NS; N[o] = n.pos[0]; N[o + 1] = n.pos[1]; N[o + 2] = n.pos[2]; N[o + 3] = n.load; N[o + 10] = n.g ?? -1; if (n.sol) N.set(n.sol, o + 4); });
  bonds.forEach((b, i) => {
    const o = i * BS; B[o] = b.i; B[o + 1] = b.j;
    for (let k = 0; k < 3; k++) { B[o + 2 + k] = b.c[k]; B[o + 5 + k] = b.n[k]; B[o + 8 + k] = b.t[k]; }
    B[o + 11] = b.A; B[o + 12] = b.I1; B[o + 13] = b.I2; B[o + 14] = b.y1; B[o + 15] = b.y2; B[o + 16] = b.health; B[o + 17] = b.S.t; B[o + 18] = b.S.c; B[o + 19] = b.S.s; B[o + 20] = b.tie ? 1 : 0;
  });
  return { id, N, B };
}

/** Посчитать упакованный граф. */
export function crunch({ id, N, B }) {
  const nodes = [], bonds = [];
  for (let o = 0; o < N.length; o += NS) nodes.push({ pos: [N[o], N[o + 1], N[o + 2]], load: N[o + 3], g: N[o + 10], sol: N.slice(o + 4, o + 10) });
  for (let o = 0; o < B.length; o += BS) bonds.push({ i: B[o], j: B[o + 1], c: [B[o + 2], B[o + 3], B[o + 4]], n: [B[o + 5], B[o + 6], B[o + 7]], t: [B[o + 8], B[o + 9], B[o + 10]], A: B[o + 11], I1: B[o + 12], I2: B[o + 13], y1: B[o + 14], y2: B[o + 15], health: B[o + 16], S: { t: B[o + 17], c: B[o + 18], s: B[o + 19] }, tie: B[o + 20] === 1 });
  const s = new StressSolver(); s.build(nodes, bonds); s.iterate(Infinity);
  const u = s.utilization(), fail = Int32Array.from(s.failing(u)), sol = new Float64Array(nodes.length * 6); nodes.forEach((n, i) => sol.set(n.sol, i * 6));
  return { id, u, seat: s.seat, fail, sol, iter: s.iter };
}

/** Поток с очередью. Пока он не ответил на проверку (или его запретил браузер), ready = false и дом считается в кадре порциями. */
export class SolveHost {
  constructor() {
    this.ready = false; this.wait = new Map(); this.next = 1;
    try {
      this.worker = new Worker(new URL('./solve.worker.js', import.meta.url), { type: 'module' });
      this.worker.onmessage = ({ data }) => { if (data.pong) { this.ready = true; return; } const f = this.wait.get(data.id); this.wait.delete(data.id); f?.(data); };
      this.worker.onerror = () => this.fail(); this.worker.postMessage({ ping: true });
    } catch { this.fail(); }
  }

  fail() { this.ready = false; for (const f of this.wait.values()) f(null); this.wait.clear(); }

  run(nodes, bonds, done) { const id = this.next++, q = pack(id, nodes, bonds); this.wait.set(id, done); this.worker.postMessage(q, [q.N.buffer, q.B.buffer]); }

  dispose() { this.worker?.terminate(); this.wait.clear(); this.ready = false; }
}
