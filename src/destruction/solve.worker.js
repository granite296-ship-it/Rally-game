// Расчёт нагрузок в отдельном потоке: кадр его не ждёт.
import { crunch } from './SolveHost.js';

self.onmessage = ({ data }) => {
  if (data.ping) { self.postMessage({ pong: true }); return; }
  const out = crunch(data);
  self.postMessage(out, [out.u.buffer, out.seat.buffer, out.fail.buffer, out.sol.buffer]);
};
