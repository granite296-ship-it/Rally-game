// Держит частоту кадров: следит, кто не успевает — процессор или видеочип, — и облегчает работу именно ему.

const STEPS = [1, 0.9, 0.8, 0.7, 0.62, 0.55, 0.48], BLUNT = 12, SIXTY = 1000 / 61; // BLUNT — сколько секунд не трогать чёткость, если она не помогла

export class Governor {
  constructor() { this.hz = 60; this.reset(); }
  reset() { this.step = 0; this.ease = 0; this.frame = 16; this.cpu = 6; this.bad = this.good = 0; this.hold = 1; this.patience = 2.5; this.odd = 0; this.tried = null; this.blunt = 0; }
  get scale() { return STEPS[this.step]; }

  /** На экране 120 Гц при цели 60 рисуем ровно через кадр: плавнее и холоднее, чем скакать между 70 и 110. */
  skip(raw, target) {
    if (raw > 0.002 && raw < 0.05) this.hz += (1 / raw - this.hz) * (1 / raw > this.hz ? 0.15 : 0.01);
    if (!target || this.hz < target * 1.85) return false;
    return (this.odd ^= 1) === 1;
  }

  /**
   * raw — сколько прошло между кадрами, cpu — сколько из них считал процессор (оба в мс). true — что-то поменялось.
   * Цель выше 60 — пожелание: ради неё картинку мутим чуть-чуть, всерьёз жертвуем, только когда нет и шестидесяти.
   */
  update(raw, cpu, target) {
    const ms = 1000 / target, dt = Math.min(raw, 100) / 1000;
    this.frame += (Math.min(raw, 120) - this.frame) * 0.07; this.cpu += (Math.min(cpu, 120) - this.cpu) * 0.07;
    this.blunt = Math.max(0, this.blunt - dt); if ((this.hold -= dt) > 0) return false;
    const calm = target > 75 && this.frame < SIXTY, maxStep = calm ? 2 : STEPS.length - 1, maxEase = calm ? 1 : 3, over = this.step > maxStep || this.ease > maxEase;
    const slow = this.frame > ms * 1.1, fast = this.frame < ms * 1.1 || (calm && over);
    this.bad = slow ? this.bad + dt : Math.max(0, this.bad - dt * 2); this.good = fast ? this.good + dt : 0;
    if (this.bad > 0.35 && !(calm && over)) {
      const busy = this.cpu > ms * 0.62, was = this.ease * 10 + this.step;
      // снизили чёткость, а быстрее не стало — дело не в пикселях: вернуть картинку и облегчать другое
      if (this.tried && this.step > this.tried.step) { if (this.frame > this.tried.frame * 0.95) { this.step = this.tried.step; this.blunt = BLUNT; } this.tried = null; }
      if (busy && this.ease < maxEase) this.ease++;
      else if (this.step < maxStep && !this.blunt) { this.tried = { step: this.step, frame: this.frame }; this.step = Math.min(maxStep, this.step + (this.frame > ms * 1.5 ? 2 : 1)); }
      else if (this.ease < maxEase) this.ease++;
      const moved = was !== this.ease * 10 + this.step;
      if (this.raised > 0 && moved) { this.patience = Math.min(20, this.patience * 2); this.raised = 0; } // подняли рано — в следующий раз ждём дольше
      this.bad = 0; this.hold = 0.5; return moved;
    }
    if (this.raised > 0 && (this.raised -= dt) <= 0) this.patience = Math.max(2.5, this.patience * 0.6); // подняли и держится
    if (this.good > this.patience && (this.ease || this.step)) {
      if (this.step && (!this.ease || this.step >= this.ease)) this.step--; else if (this.ease && this.cpu < ms * 0.58) this.ease--; else if (this.step) this.step--; else return false;
      this.tried = null; this.good = 0; this.raised = 6; this.hold = 0.5; return true;
    }
    return false;
  }
}
