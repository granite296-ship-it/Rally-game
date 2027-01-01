// Звук: записи CC0 с OpenGameArt поверх синтеза. Низ, эхо двора и контузия считаются на месте,
// а пока записи не загрузились (или не скачались), работает один синтез.

import { clamp, lerp } from './core/math.js';

const SND = { boom: 3, crack: 3, far: 2, fall: 2, rock: 5, thud: 3, glass: 5, wood: 3, metal: 4, crow: 2, step: 4, soft: 4, snow: 2, big: 0, launch: 0, ignite: 0, creak: 0, fire: 0, siren: 0 }; // сколько вариантов, 0 — один файл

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
    this.master.connect(this.ear); this.ear.connect(comp); const out = c.createGain(); out.gain.value = 0.76; comp.connect(out); out.connect(c.destination);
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
    this.load();
  }

  /** Записи грузятся в фоне после первого касания. */
  async load() {
    this.bank = {}; const c = this.ctx, one = async (key, f) => { try { const r = await fetch(`./snd/${f}.mp3`); if (!r.ok) throw new Error(r.status); (this.bank[key] ||= []).push(await c.decodeAudioData(await r.arrayBuffer())); } catch (e) { console.warn('звук', f, e.message); } };
    await Promise.all(Object.entries(SND).flatMap(([k, n]) => (n ? Array.from({ length: n }, (_, i) => one(k, k + (i + 1))) : [one(k, k)])));
    const f = this.bank.fire?.[0]; if (f) { const s = c.createBufferSource(), g = c.createGain(); s.buffer = f; s.loop = true; s.loopStart = 0.3; s.loopEnd = f.duration - 0.3; g.gain.value = 0; s.connect(g); g.connect(this.master); s.start(); this.hearth = g; }
    this.loaded = Object.values(this.bank).reduce((a, b) => a + b.length, 0);
  }

  /** Проиграть запись. false — записи нет, нужен синтез. */
  play(key, t, { g = 1, rate = 1, pan = 0, wet = 0.3, cut = 0, from = 0, d = 0, fade = 0.02 } = {}) {
    const B = this.bank?.[key]; if (!B?.length) return false; if (this.voices > 60) return true;
    const c = this.ctx, s = c.createBufferSource(), e = c.createGain(), p = c.createStereoPanner(); s.buffer = B[Math.floor(Math.random() * B.length)]; s.playbackRate.value = rate * (0.94 + Math.random() * 0.12);
    e.gain.setValueAtTime(g, t); let tip = s; if (cut) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cut; s.connect(f); tip = f; }
    tip.connect(e); p.pan.value = clamp(pan, -1, 1); e.connect(p); p.connect(this.master); if (wet) { const w = c.createGain(); w.gain.value = wet; e.connect(w); w.connect(this.verb); }
    const at = from * Math.max(0, s.buffer.duration - (d || s.buffer.duration)); s.start(t, at); if (d) { e.gain.setValueAtTime(g, t + Math.max(0, d - fade)); e.gain.linearRampToValueAtTime(0, t + d); s.stop(t + d + 0.01); }
    this.voices++; s.onended = () => this.voices--; return true;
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
    if (this.play('launch', t, { g: 1.15, wet: 0.7 })) { this.play('ignite', t + 0.06, { g: 0.55, rate: 1.25, wet: 0.5 }); this.tone(t, { f0: 150, f1: 38, d: 0.35, g: 0.8 }); return; }
    this.noise(t, { type: 'highpass', f0: 1800, f1: 900, d: 0.09, g: 0.9, wet: 0.8 });
    this.noise(t, { f0: 5200, f1: 240, d: 0.55, g: 1.0, wet: 0.7 });
    this.tone(t, { f0: 150, f1: 38, d: 0.35, g: 0.95 });
    this.noise(t + 0.09, { type: 'bandpass', f0: 2600, f1: 500, q: 1.2, a: 0.05, d: 0.9, g: 0.42, wet: 0.6 });
  }

  explosion(p, k = 1) {
    if (!this.ctx) return; const { d, t, pan, att } = this.at(p), far = clamp(d / 70, 0, 1), A = Math.min(1.25, att * 1.9 * clamp(k, 0.6, 1.5));
    const cut = lerp(15000, 900, far ** 0.6), rec = this.play('boom', t, { g: 1.5 * A, rate: lerp(1.12, 0.72, clamp((k - 0.6) / 3, 0, 1)), pan, wet: 0.7, cut });
    if (rec) { // резкий хлопок вблизи, раскат издалека, у бомбы — долгий грохот
      if (far < 0.75) this.play('crack', t, { g: 1.25 * A * (1 - far), pan, wet: 0.6, rate: k > 2 ? 0.7 : 1 }); if (far > 0.25) this.play('far', t + 0.03, { g: 1.3 * A * far, pan, wet: 0.9 });
      if (k > 2) { this.play('big', t + 0.02, { g: 0.95 * A, pan, wet: 0.5, rate: 0.85, cut: cut * 0.8 }); this.play('fall', t + 1.1, { g: 0.7 * A, pan, wet: 0.5 }); }
      for (let i = Math.round(5 + 4 * k); i > 0; i--) this.play(Math.random() < 0.8 ? 'rock' : 'glass', t + 0.35 + Math.random() ** 0.7 * (1.6 + k), { g: 0.34 * A * Math.random(), pan: pan + (Math.random() - 0.5) * 0.9, rate: 0.8 + Math.random() * 0.5, wet: 0.35 });
      this.noise(t + 0.02, { buf: this.brown, f0: 300, f1: 40, d: 2.2, g: 0.9 * A, pan, wet: 0.4 });
    } else {
      this.noise(t, { type: 'highpass', f0: 2400, f1: 700, d: 0.07, g: 1.1 * A * (1 - far * 0.8), pan });
      this.noise(t, { f0: lerp(7000, 1300, far), f1: 90, d: 1.5, g: 1.5 * A, pan, wet: 0.9 });
      this.noise(t + 0.02, { buf: this.brown, f0: 420, f1: 45, d: 2.6, g: 1.9 * A, pan, wet: 0.6 });
    }
    this.tone(t, { f0: 105, f1: 24, d: 1.0, g: 1.25 * A, pan, wet: 0.3 });
    if (k > 2) { // бомба: давит в грудь, долго катится эхом, потом сыплется
      this.noise(t, { buf: this.brown, f0: 240, f1: 28, a: 0.01, d: 6.5, g: 2.6 * A, pan, wet: 0.5 }); this.tone(t, { f0: 62, f1: 17, d: 2.4, g: 1.3 * A, pan, wet: 0.2 });
      for (const q of [0.7, 1.25, 1.95, 2.9]) this.noise(t + q, { buf: this.brown, f0: 320 - q * 60, f1: 40, a: 0.08, d: 1.6, g: 1.1 * A / (1 + q), pan: -pan * 0.7 + (Math.random() - 0.5) * 0.6, wet: 0.9 });
      for (let i = 0; i < 34; i++) this.noise(t + 1.2 + Math.random() ** 0.8 * 5, { type: 'bandpass', f0: 300 + Math.random() * 1700, q: 1.8, d: 0.04 + Math.random() * 0.14, g: 0.30 * A * Math.random(), pan: (Math.random() - 0.5) * 1.5 });
    }
    if (!rec) for (let i = 0; i < 16; i++) this.noise(t + 0.25 + Math.random() * 1.9, { type: 'bandpass', f0: 500 + Math.random() * 2600, q: 2.2, d: 0.03 + Math.random() * 0.09, g: 0.20 * A * Math.random(), pan: pan + (Math.random() - 0.5) * 0.6 });
    if (d > 4 && d < 30 * Math.max(1, k)) for (let i = 2 + Math.random() * 3; i > 0; i--) this.whizz(0.05 + d / 700 + Math.random() * 0.4);
    const near = 9 * Math.max(1, k) ** 1.1;
    if (d < near) { // контузия
      const long = Math.max(1, Math.min(2.6, near / 11)), k = 1 - d / near, n = this.ctx.currentTime; this.ear.frequency.cancelScheduledValues(n); this.ear.frequency.setValueAtTime(lerp(9000, 420, k), n + 0.05); this.ear.frequency.exponentialRampToValueAtTime(20000, n + (1.5 + 3 * k) * long);
      this.tone(n + 0.05, { f0: 4100, f1: 4080, d: (2.5 + 2 * k) * long, g: 0.05 * k, wet: 0 });
    }
  }

  impact(p, J, kind) {
    if (!this.ctx || this.voices > 46 || !this.gate('imp', 0.018)) return;
    const { t, pan, att } = this.at(p), k = clamp(Math.log10(J / 60) / 3.4, 0, 1); if (k <= 0.02) return;
    const g = (0.06 + 0.9 * k * k) * att * 1.5, own = kind === 'wood' ? 'wood' : kind === 'metal' ? 'metal' : kind === 'glass' ? 'glass' : 'rock';
    if (this.play(k > 0.45 ? 'thud' : own, t, { g: g * 1.1 + 0.03 * att, rate: lerp(1.25, 0.7, k), pan, wet: 0.35 })) { if (k > 0.45) { this.play(own, t + 0.01, { g: g * 0.8, rate: lerp(1, 0.75, k), pan }); this.tone(t, { f0: lerp(170, 62, k), f1: lerp(90, 27, k), d: 0.12 + 0.4 * k, g: g * 0.7, pan }); } return; }
    this.noise(t, { f0: lerp(3600, 900, k), f1: lerp(700, 70, k), d: lerp(0.07, 0.7, k), g, pan, rate: 0.7 + Math.random() * 0.6 });
    if (k > 0.3) this.tone(t, { f0: lerp(170, 62, k), f1: lerp(90, 27, k), d: 0.12 + 0.4 * k, g: g * 0.9, pan });
    if (kind === 'concrete' && Math.random() < 0.4) this.noise(t + 0.02, { type: 'bandpass', f0: 1400 + Math.random() * 1700, q: 5, d: 0.05, g: g * 0.5, pan });
  }

  glass(p) {
    if (!this.ctx || !this.gate('gl', 0.03)) return; const { t, pan, att } = this.at(p);
    if (this.play('glass', t, { g: 0.75 * att, pan, rate: 0.85 + Math.random() * 0.35 })) return;
    this.noise(t, { type: 'highpass', f0: 3800, f1: 6500, d: 0.16, g: 0.30 * att, pan });
    for (let i = 0; i < 7; i++) this.tone(t + Math.random() * 0.45, { f0: 2400 + Math.random() * 5200, f1: 2300 + Math.random() * 4000, d: 0.05 + Math.random() * 0.14, g: 0.06 * att * Math.random(), pan });
  }

  crack(p, area) {
    if (!this.ctx || this.voices > 40 || !this.gate('cr', 0.05)) return; const { t, pan, att } = this.at(p), k = clamp(area / 0.8, 0.1, 1);
    if (this.play('rock', t, { g: 0.7 * att * k, rate: lerp(1.2, 0.75, k), pan, wet: 0.4 })) { if (k > 0.5) this.tone(t, { f0: 95, f1: 40, d: 0.25, g: 0.4 * att, pan }); return; }
    this.noise(t, { type: 'bandpass', f0: 900 + Math.random() * 1400, f1: 260, q: 1.6, d: 0.05 + 0.16 * k, g: 0.55 * att * k, pan });
    if (k > 0.5) this.tone(t, { f0: 95, f1: 40, d: 0.25, g: 0.4 * att, pan });
  }

  /** Удар по железу. */
  clang(p, k) {
    if (!this.ctx || !this.gate('clang', 0.06)) return; const { t, pan, att } = this.at(p), b = 160 + Math.random() * 90;
    if (this.play('metal', t, { g: 0.95 * k * att, pan, rate: 0.8 + Math.random() * 0.3, wet: 0.35 })) return;
    for (const m of [1, 2.76, 5.4, 8.9]) this.tone(t, { f0: b * m, f1: b * m * 0.97, d: 0.5 / Math.sqrt(m), g: 0.22 * k * att / Math.sqrt(m), pan });
    this.noise(t, { type: 'bandpass', f0: 1900, f1: 500, q: 1.1, d: 0.16, g: 0.5 * k * att, pan });
  }
  zap(p) { if (!this.ctx || !this.gate('zap', 0.07)) return; const { t, pan, att } = this.at(p); this.noise(t, { type: 'highpass', f0: 3200, f1: 5200, d: 0.05 + Math.random() * 0.07, g: 0.13 * att, pan, wet: 0.1 }); }

  // ---- живой двор
  splash(p, k) { if (!this.ctx) return; const { t, pan, att } = this.at(p); this.noise(t, { type: 'bandpass', f0: 1500, f1: 1100, q: 0.5, a: 0.5, d: 3.2, g: 0.30 * att * k, pan, wet: 0.15 }); }
  caw(p) { if (!this.ctx) return; const { t, pan, att } = this.at(p), b = 620 + Math.random() * 260; if (this.bank?.crow) { for (let i = 0; i < 1 + Math.random() * 2; i++) this.play('crow', t + i * 0.55, { g: 0.55 * att, pan, rate: 0.9 + Math.random() * 0.25, wet: 0.5 }); return; } for (let i = 0; i < 1 + Math.random() * 3; i++) { const q = t + i * 0.34; this.tone(q, { f0: b * 1.15, f1: b * 0.72, d: 0.24, g: 0.07 * att, type: 'sawtooth', pan, wet: 0.6 }); this.noise(q, { type: 'bandpass', f0: b * 2.4, f1: b * 1.7, q: 3, a: 0.03, d: 0.2, g: 0.30 * att, pan, wet: 0.6 }); } }
  /** Осколок пролетел мимо уха. */
  whizz(after) { if (!this.ctx) return; const t = this.ctx.currentTime + after, s = Math.random() < 0.5 ? -1 : 1, b = 1800 + Math.random() * 2600; this.noise(t, { type: 'bandpass', f0: b * 1.3, f1: b * 0.35, q: 9, a: 0.05, d: 0.28 + Math.random() * 0.2, g: 0.5, pan: 0.8 * s, wet: 0.2 }); }
  /** Пожарные где-то за кварталом. */
  siren(sec) {
    if (!this.ctx) return; if (this.play('siren', this.ctx.currentTime, { g: 0.07, pan: -0.5, wet: 1.2, cut: 1300 })) return; const c = this.ctx, t = c.currentTime, o = c.createOscillator(), l = c.createOscillator(), lg = c.createGain(), f = c.createBiquadFilter(), e = c.createGain(), p = c.createStereoPanner();
    o.type = 'sawtooth'; o.frequency.value = 700; l.frequency.value = 0.28; lg.gain.value = 260; l.connect(lg); lg.connect(o.frequency); f.type = 'lowpass'; f.frequency.value = 1100; p.pan.setValueAtTime(-0.8, t); p.pan.linearRampToValueAtTime(0.5, t + sec);
    e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(0.035, t + sec * 0.6); e.gain.linearRampToValueAtTime(0, t + sec); o.connect(f); f.connect(e); e.connect(p); p.connect(this.master); const w = c.createGain(); w.gain.value = 1.2; e.connect(w); w.connect(this.verb); o.start(t); l.start(t); o.stop(t + sec); l.stop(t + sec);
  }

  // ---- КАБ и заряды
  lock() { if (!this.ctx) return; const t = this.ctx.currentTime; for (const q of [0, 0.11, 0.22]) this.tone(t + q, { f0: 1900, f1: 1880, d: 0.07, g: 0.13, type: 'triangle', wet: 0 }); }
  /** Самолёт высоко: далёкий раскат, который прокатывается мимо. */
  jet(p, sec) { if (!this.ctx) return; const t = this.ctx.currentTime, { pan } = this.at([p.x, p.y, p.z]); this.noise(t, { buf: this.brown, f0: 190, f1: 420, a: sec * 0.6, d: sec * 0.9, g: 0.85, pan, wet: 0.6 }); this.noise(t + 0.4, { type: 'bandpass', f0: 700, f1: 380, q: 0.6, a: sec * 0.5, d: sec * 0.8, g: 0.10, pan: -pan, wet: 0.7 }); }
  /** Бомба на подлёте: шелест, который быстро перерастает в рёв. */
  howl(p, sec) {
    if (!this.ctx) return; const c = this.ctx, t = c.currentTime, { att, pan } = this.at([p.x, p.y, p.z]), g = 0.35 + 0.9 * att;
    for (const [type, f0, f1, q, v] of [['bandpass', 500, 2300, 0.9, 1], ['lowpass', 160, 620, 0.7, 1.2]]) {
      const s = c.createBufferSource(), f = c.createBiquadFilter(), e = c.createGain(), w = c.createStereoPanner(); s.buffer = this.white; f.type = type; f.Q.value = q; w.pan.value = pan;
      f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + sec); e.gain.setValueAtTime(0.002, t); e.gain.exponentialRampToValueAtTime(g * v, t + sec); e.gain.linearRampToValueAtTime(0, t + sec + 0.06);
      s.connect(f); f.connect(e); e.connect(w); w.connect(this.master); s.start(t); s.stop(t + sec + 0.08);
    }
  }
  toss() { if (this.ctx) this.noise(this.ctx.currentTime, { type: 'bandpass', f0: 500, f1: 1100, d: 0.16, a: 0.05, g: 0.12, wet: 0.05 }); }
  click() { if (!this.ctx) return; const t = this.ctx.currentTime; this.noise(t, { type: 'bandpass', f0: 2600, q: 4, d: 0.025, g: 0.3, wet: 0 }); this.tone(t + 0.02, { f0: 1500, f1: 1490, d: 0.06, g: 0.1, type: 'square', wet: 0 }); }
  stick(p) { if (!this.ctx) return; const { t, pan, att } = this.at(p); this.noise(t, { f0: 900, f1: 200, d: 0.07, g: 0.5 * att, pan, wet: 0.1 }); this.tone(t + 0.1, { f0: 2300, f1: 2290, d: 0.05, g: 0.08 * att, pan, wet: 0 }); }
  /** Автосигнализация: у каждой машины своя песня. */
  beep(p, voice = 0) {
    if (!this.ctx || this.voices > 44) return; const { t, pan, att } = this.at(p), v = voice % 3, g = 0.13 * att;
    if (v === 0) for (const q of [0, 0.2]) this.tone(t + q, { f0: 880 + 220 * (q > 0), f1: 860 + 220 * (q > 0), d: 0.19, g, type: 'square', pan, wet: 0.35 });
    else if (v === 1) { this.tone(t, { f0: 600, f1: 1500, d: 0.38, g, type: 'sawtooth', pan, wet: 0.35 }); } else for (const q of [0, 0.01]) this.tone(t + q, { f0: 415 + q * 9000, f1: 412 + q * 9000, d: 0.42, g: g * 0.9, type: 'square', pan, wet: 0.35 });
  }
  /** Стена, которая вот-вот сдастся. */
  creak(p, k) {
    if (!this.ctx || this.voices > 40) return; const { t, pan, att } = this.at(p), b = 70 + Math.random() * 90, d = 0.5 + Math.random() * 1.1;
    if (this.play('creak', t, { g: 0.75 * att * k, pan, rate: 0.55 + Math.random() * 0.25, from: Math.random(), d: d + 0.5, fade: 0.25, wet: 0.5 })) return;
    this.tone(t, { f0: b, f1: b * (0.6 + Math.random() * 0.3), d, g: 0.28 * att * k, type: 'sawtooth', pan, wet: 0.5 }); this.noise(t, { type: 'bandpass', f0: b * 5, f1: b * 2.6, q: 9, a: d * 0.4, d, g: 0.5 * att * k, pan, wet: 0.5 });
    for (let i = 0; i < 4; i++) this.noise(t + Math.random() * d, { type: 'bandpass', f0: 900 + Math.random() * 1500, q: 4, d: 0.03, g: 0.25 * att * k, pan });
  }
  hiss(p, sec) { if (!this.ctx) return; const { t, pan, att } = this.at(p); this.noise(t, { type: 'highpass', f0: 4200, f1: 4300, a: 0.2, d: sec, g: 0.10 * att, pan, wet: 0.1 }); }

  reload() { if (!this.ctx) return; const t = this.ctx.currentTime; for (const [dt, f, g] of [[0, 900, 0.16], [0.12, 1700, 0.2], [0.34, 2600, 0.22], [0.36, 700, 0.24]]) this.noise(t + dt, { type: 'bandpass', f0: f, q: 3, d: 0.05, g, wet: 0.1 }); }
  step(k, on = 'step') { if (!this.ctx) return; if (this.play(on, this.ctx.currentTime, { g: 0.34 * k, rate: 0.9 + Math.random() * 0.2, wet: 0.08 })) return; this.noise(this.ctx.currentTime, { type: 'bandpass', f0: 380 + Math.random() * 240, f1: 170, q: 0.8, a: 0.008, d: 0.09, g: 0.12 * k, wet: 0.05 }); }

  update(cam, energy, blaze = 0) {
    if (!this.ctx) return;
    const e = cam.matrixWorld.elements; this.pos = { x: e[12], y: e[13], z: e[14] }; this.right = { x: e[0], z: e[2] };
    this.blaze = lerp(this.blaze, Math.min(1, blaze * 0.12), 0.05); this.roar.g.gain.setTargetAtTime(this.blaze * (this.hearth ? 0.35 : 0.75), this.ctx.currentTime, 0.1); this.hearth?.gain.setTargetAtTime(Math.min(1.2, this.blaze * 1.6), this.ctx.currentTime, 0.15);
    if (this.blaze > 0.02 && Math.random() < 0.05 + this.blaze * 0.3 && this.voices < 40) this.noise(this.ctx.currentTime, { type: 'bandpass', f0: 900 + Math.random() * 2800, q: 3, a: 0.001, d: 0.012 + Math.random() * 0.04, g: (0.05 + 0.25 * Math.random()) * Math.sqrt(this.blaze), pan: Math.random() - 0.5, wet: 0.15 });
    this.rum = lerp(this.rum, energy, 0.08); this.rumble.g.gain.setTargetAtTime(Math.min(1.1, this.rum), this.ctx.currentTime, 0.08);
  }
}
