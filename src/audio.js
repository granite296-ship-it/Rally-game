// Весь звук синтезируется: выстрел, взрыв с задержкой по расстоянию, обвал, стекло, шаги, ветер.

import { clamp, lerp } from './core/math.js';

export class Audio {
  constructor() { this.ctx = null; this.vol = 0.85; this.amb = 0.6; this.voices = 0; this.pos = { x: 0, y: 0, z: 0 }; this.right = { x: 1, z: 0 }; this.last = {}; this.rum = 0; }

  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = this.ctx = new AC(), sr = c.sampleRate;
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 7; comp.attack.value = 0.002; comp.release.value = 0.25;
    this.master = c.createGain(); this.master.gain.value = this.vol;
    this.ear = c.createBiquadFilter(); this.ear.type = 'lowpass'; this.ear.frequency.value = 20000;
    this.master.connect(this.ear); this.ear.connect(comp); comp.connect(c.destination);
    const mk = (sec, f) => { const b = c.createBuffer(1, sr * sec, sr), d = b.getChannelData(0); f(d); return b; };
    this.white = mk(3, (d) => { for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; });
    this.brown = mk(5, (d) => { let v = 0; for (let i = 0; i < d.length; i++) { v = (v + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = v * 3.5; } });
    // эхо двора: несколько ранних отражений от фасадов и хвост
    const ir = c.createBuffer(2, sr * 2.4, sr);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / sr * 3.4) * 0.35; for (const t of [0.061, 0.104, 0.187, 0.31, 0.47]) { const a = Math.floor((t + ch * 0.007) * sr); for (let i = 0; i < 300; i++) d[a + i] += (Math.random() * 2 - 1) * (1 - i / 300) * (1 - t) * 1.6; } }
    this.verb = c.createConvolver(); this.verb.buffer = ir; const vg = c.createGain(); vg.gain.value = 0.5; this.verb.connect(vg); vg.connect(this.master);
    // ветер и гул обвала
    const loop = (buf, type, freq, gain) => { const s = c.createBufferSource(); s.buffer = buf; s.loop = true; const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; const g = c.createGain(); g.gain.value = gain; s.connect(f); f.connect(g); g.connect(this.master); s.start(); return { g, f }; };
    this.wind = loop(this.brown, 'bandpass', 320, this.amb * 0.27); this.rumble = loop(this.brown, 'lowpass', 150, 0); this.roar = loop(this.brown, 'bandpass', 420, 0); this.blaze = 0;
    const lfo = c.createOscillator(), lg = c.createGain(); lfo.frequency.value = 0.09; lg.gain.value = 0.07; lfo.connect(lg); lg.connect(this.wind.g.gain); lfo.start();
  }

  setVolume(vol, amb) {
    this.vol = vol; this.amb = amb; if (!this.ctx) return;
    const t = this.ctx.currentTime; this.master.gain.setTargetAtTime(vol, t, 0.03); this.wind.g.gain.setTargetAtTime(amb * 0.27, t, 0.05);
  }
  sleep() { this.ctx?.suspend(); }

  /** Голос: шум через фильтр с огибающей. */
  noise(t, { buf = this.white, type = 'lowpass', f0 = 1000, f1 = f0, q = 0.7, a = 0.002, d = 0.3, g = 0.5, rate = 1, pan = 0, wet = 0.4 }) {
    const c = this.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), e = c.createGain(), p = c.createStereoPanner();
    s.buffer = buf; s.playbackRate.value = rate; f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + d);
    e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(g, t + a); e.gain.exponentialRampToValueAtTime(0.0004, t + a + d);
    p.pan.value = pan; s.connect(f); f.connect(e); e.connect(p); p.connect(this.master);
    if (wet) { const w = c.createGain(); w.gain.value = wet; e.connect(w); w.connect(this.verb); }
    s.start(t, Math.random() * 1.5); s.stop(t + a + d + 0.05); this.voices++; s.onended = () => this.voices--;
  }
  tone(t, { f0, f1, d, g, type = 'sine', pan = 0, wet = 0.2 }) {
    const c = this.ctx, o = c.createOscillator(), e = c.createGain(), p = c.createStereoPanner();
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + d);
    e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(g, t + 0.004); e.gain.exponentialRampToValueAtTime(0.0004, t + d); p.pan.value = pan;
    o.connect(e); e.connect(p); p.connect(this.master); if (wet) { const w = c.createGain(); w.gain.value = wet; e.connect(w); w.connect(this.verb); }
    o.start(t); o.stop(t + d + 0.02); this.voices++; o.onended = () => this.voices--;
  }

  at(p) {
    const dx = p[0] - this.pos.x, dy = p[1] - this.pos.y, dz = p[2] - this.pos.z, d = Math.hypot(dx, dy, dz);
    return { d, t: this.ctx.currentTime + 0.005 + d / 340, pan: clamp((dx * this.right.x + dz * this.right.z) / (d + 2), -0.85, 0.85), att: 1 / (1 + d * 0.07) };
  }
  gate(k, sec) { const n = this.ctx.currentTime; if (n - (this.last[k] || -9) < sec) return false; this.last[k] = n; return true; }

  launch() {
    if (!this.ctx) return; const t = this.ctx.currentTime;
    this.noise(t, { type: 'highpass', f0: 1800, f1: 900, d: 0.09, g: 0.9, wet: 0.8 });
    this.noise(t, { f0: 5200, f1: 240, d: 0.55, g: 1.0, wet: 0.7 });
    this.tone(t, { f0: 150, f1: 38, d: 0.35, g: 0.95 });
    this.noise(t + 0.09, { type: 'bandpass', f0: 2600, f1: 500, q: 1.2, a: 0.05, d: 0.9, g: 0.42, wet: 0.6 });
  }

  explosion(p, k = 1) {
    if (!this.ctx) return; const { d, t, pan, att } = this.at(p), far = clamp(d / 70, 0, 1), A = Math.min(1.25, att * 1.9 * clamp(k, 0.6, 1.5));
    this.noise(t, { type: 'highpass', f0: 2400, f1: 700, d: 0.07, g: 1.1 * A * (1 - far * 0.8), pan });
    this.noise(t, { f0: lerp(7000, 1300, far), f1: 90, d: 1.5, g: 1.5 * A, pan, wet: 0.9 });
    this.noise(t + 0.02, { buf: this.brown, f0: 420, f1: 45, d: 2.6, g: 1.9 * A, pan, wet: 0.6 });
    this.tone(t, { f0: 105, f1: 24, d: 1.0, g: 1.25 * A, pan, wet: 0.3 });
    for (let i = 0; i < 16; i++) this.noise(t + 0.25 + Math.random() * 1.9, { type: 'bandpass', f0: 500 + Math.random() * 2600, q: 2.2, d: 0.03 + Math.random() * 0.09, g: 0.20 * A * Math.random(), pan: pan + (Math.random() - 0.5) * 0.6 });
    if (d < 9) { // контузия
      const k = 1 - d / 9, n = this.ctx.currentTime; this.ear.frequency.cancelScheduledValues(n); this.ear.frequency.setValueAtTime(lerp(9000, 420, k), n + 0.05); this.ear.frequency.exponentialRampToValueAtTime(20000, n + 1.5 + 3 * k);
      this.tone(n + 0.05, { f0: 4100, f1: 4080, d: 2.5 + 2 * k, g: 0.05 * k, wet: 0 });
    }
  }

  impact(p, J, kind) {
    if (!this.ctx || this.voices > 46 || !this.gate('imp', 0.018)) return;
    const { t, pan, att } = this.at(p), k = clamp(Math.log10(J / 60) / 3.4, 0, 1); if (k <= 0.02) return;
    const g = (0.06 + 0.9 * k * k) * att * 1.5;
    this.noise(t, { f0: lerp(3600, 900, k), f1: lerp(700, 70, k), d: lerp(0.07, 0.7, k), g, pan, rate: 0.7 + Math.random() * 0.6 });
    if (k > 0.3) this.tone(t, { f0: lerp(170, 62, k), f1: lerp(90, 27, k), d: 0.12 + 0.4 * k, g: g * 0.9, pan });
    if (kind === 'concrete' && Math.random() < 0.4) this.noise(t + 0.02, { type: 'bandpass', f0: 1400 + Math.random() * 1700, q: 5, d: 0.05, g: g * 0.5, pan });
  }

  glass(p) {
    if (!this.ctx || !this.gate('gl', 0.03)) return; const { t, pan, att } = this.at(p);
    this.noise(t, { type: 'highpass', f0: 3800, f1: 6500, d: 0.16, g: 0.30 * att, pan });
    for (let i = 0; i < 7; i++) this.tone(t + Math.random() * 0.45, { f0: 2400 + Math.random() * 5200, f1: 2300 + Math.random() * 4000, d: 0.05 + Math.random() * 0.14, g: 0.06 * att * Math.random(), pan });
  }

  crack(p, area) {
    if (!this.ctx || this.voices > 40 || !this.gate('cr', 0.05)) return; const { t, pan, att } = this.at(p), k = clamp(area / 0.8, 0.1, 1);
    this.noise(t, { type: 'bandpass', f0: 900 + Math.random() * 1400, f1: 260, q: 1.6, d: 0.05 + 0.16 * k, g: 0.55 * att * k, pan });
    if (k > 0.5) this.tone(t, { f0: 95, f1: 40, d: 0.25, g: 0.4 * att, pan });
  }

  /** Удар по железу. */
  clang(p, k) {
    if (!this.ctx || !this.gate('clang', 0.06)) return; const { t, pan, att } = this.at(p), b = 160 + Math.random() * 90;
    for (const m of [1, 2.76, 5.4, 8.9]) this.tone(t, { f0: b * m, f1: b * m * 0.97, d: 0.5 / Math.sqrt(m), g: 0.22 * k * att / Math.sqrt(m), pan });
    this.noise(t, { type: 'bandpass', f0: 1900, f1: 500, q: 1.1, d: 0.16, g: 0.5 * k * att, pan });
  }
  zap(p) { if (!this.ctx || !this.gate('zap', 0.07)) return; const { t, pan, att } = this.at(p); this.noise(t, { type: 'highpass', f0: 3200, f1: 5200, d: 0.05 + Math.random() * 0.07, g: 0.13 * att, pan, wet: 0.1 }); }

  reload() { if (!this.ctx) return; const t = this.ctx.currentTime; for (const [dt, f, g] of [[0, 900, 0.16], [0.12, 1700, 0.2], [0.34, 2600, 0.22], [0.36, 700, 0.24]]) this.noise(t + dt, { type: 'bandpass', f0: f, q: 3, d: 0.05, g, wet: 0.1 }); }
  step(k) { if (!this.ctx) return; this.noise(this.ctx.currentTime, { type: 'bandpass', f0: 380 + Math.random() * 240, f1: 170, q: 0.8, a: 0.008, d: 0.09, g: 0.12 * k, wet: 0.05 }); }

  update(cam, energy, blaze = 0) {
    if (!this.ctx) return;
    const e = cam.matrixWorld.elements; this.pos = { x: e[12], y: e[13], z: e[14] }; this.right = { x: e[0], z: e[2] };
    this.blaze = lerp(this.blaze, Math.min(1, blaze * 0.12), 0.05); this.roar.g.gain.setTargetAtTime(this.blaze * 0.75, this.ctx.currentTime, 0.1);
    if (this.blaze > 0.02 && Math.random() < 0.05 + this.blaze * 0.3 && this.voices < 40) this.noise(this.ctx.currentTime, { type: 'bandpass', f0: 900 + Math.random() * 2800, q: 3, a: 0.001, d: 0.012 + Math.random() * 0.04, g: (0.05 + 0.25 * Math.random()) * Math.sqrt(this.blaze), pan: Math.random() - 0.5, wet: 0.15 });
    this.rum = lerp(this.rum, energy, 0.08); this.rumble.g.gain.setTargetAtTime(Math.min(1.1, this.rum), this.ctx.currentTime, 0.08);
  }
}
