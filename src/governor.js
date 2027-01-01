// Держит частоту кадров: следит, кто не успевает — процессор или видеочип, — и облегчает работу именно ему.

const STEPS = [1, 0.9, 0.8, 0.7, 0.62, 0.55, 0.48];

export class Governor {
  constructor() { this.hz = 60; this.reset(); }
  reset() { this.step = 0; this.ease = 0; this.frame = 16; this.cpu = 6; this.bad = this.good = 0; this.hold = 1; this.patience = 5; this.odd = 0; }
  get scale() { return STEPS[this.step]; }

  /** На экране 120 Гц при цели 60 рисуем ровно через кадр: плавнее и холоднее, чем скакать между 70 и 110. */
  skip(raw, target) {
    if (raw > 0.002 && raw < 0.05) this.hz += (1 / raw - this.hz) * (1 / raw > this.hz ? 0.15 : 0.01);
    if (!target || this.hz < target * 1.85) return false;
    return (this.odd ^= 1) === 1;
  }

  /** raw — сколько прошло между кадрами, cpu — сколько из них считал процессор (оба в мс). true — что-то поменялось. */
  update(raw, cpu, target) {
    const ms = 1000 / target, dt = Math.min(raw, 100) / 1000;
    this.frame += (Math.min(raw, 120) - this.frame) * 0.07; this.cpu += (Math.min(cpu, 120) - this.cpu) * 0.07;
    if ((this.hold -= dt) > 0) return false;
    const slow = this.frame > ms * 1.1, fast = this.frame < ms * 1.05;
    this.bad = slow ? this.bad + dt : Math.max(0, this.bad - dt * 2); this.good = fast ? this.good + dt : 0;
    if (this.bad > 0.35) {
      const busy = this.cpu > ms * 0.62, was = this.ease * 10 + this.step;
      if (busy && this.ease < 3) this.ease++; else if (this.step < STEPS.length - 1) this.step = Math.min(STEPS.length - 1, this.step + (this.frame > ms * 1.5 ? 2 : 1)); else if (this.ease < 3) this.ease++;
      if (this.raised > 0) this.patience = Math.min(60, this.patience * 2); // подняли рано — в следующий раз ждём дольше
      this.bad = 0; this.hold = 0.5; return was !== this.ease * 10 + this.step;
    }
    this.raised = Math.max(0, (this.raised || 0) - dt);
    if (this.good > this.patience && (this.ease || this.step)) {
      if (this.ease && this.cpu < ms * 0.5) this.ease--; else if (this.step) this.step--; else return false;
      this.good = 0; this.raised = 8; this.hold = 0.5; return true;
    }
    return false;
  }
}
