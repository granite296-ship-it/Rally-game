// Звук: только записи CC0 с OpenGameArt. Сама игра ничего не синтезирует, на месте считаются лишь эхо двора и контузия.

import { clamp, lerp } from './core/math.js';

const SND = { boom: 3, crack: 3, far: 2, glass: 5, metal: 4, crow: 2, step: 4, soft: 4, snow: 2, big: 0, launch: 0, ignite: 0, creak: 0, fire: 0 }; // сколько вариантов, 0 — один файл

export class Audio {
  constructor() { this.ctx = null; this.vol = 0.85; this.amb = 0.6; this.voices = 0; this.pos = { x: 0, y: 0, z: 0 }; this.right = { x: 1, z: 0 }; this.last = {}; }

  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = this.ctx = new AC(), sr = c.sampleRate;
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 7; comp.attack.value = 0.002; comp.release.value = 0.25;
    this.master = c.createGain(); this.master.gain.value = this.vol;
    this.ear = c.createBiquadFilter(); this.ear.type = 'lowpass'; this.ear.frequency.value = 20000;
    this.master.connect(this.ear); this.ear.connect(comp); const out = c.createGain(); out.gain.value = 0.76; comp.connect(out); out.connect(c.destination);
    // эхо двора: несколько ранних отражений от фасадов и хвост
    const ir = c.createBuffer(2, sr * 2.4, sr);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / sr * 3.4) * 0.35; for (const t of [0.061, 0.104, 0.187, 0.31, 0.47]) { const a = Math.floor((t + ch * 0.007) * sr); for (let i = 0; i < 300; i++) d[a + i] += (Math.random() * 2 - 1) * (1 - i / 300) * (1 - t) * 1.6; } }
    this.verb = c.createConvolver(); this.verb.buffer = ir; const vg = c.createGain(); vg.gain.value = 0.5; this.verb.connect(vg); vg.connect(this.master);
    this.blaze = 0;
    this.load();
  }

  /** Записи грузятся в фоне после первого касания. */
  async load() {
    this.bank = {}; const c = this.ctx, one = async (key, f) => { try { const r = await fetch(`./snd/${f}.mp3`); if (!r.ok) throw new Error(r.status); (this.bank[key] ||= []).push(await c.decodeAudioData(await r.arrayBuffer())); } catch (e) { console.warn('звук', f, e.message); } };
    await Promise.all(Object.entries(SND).flatMap(([k, n]) => (n ? Array.from({ length: n }, (_, i) => one(k, k + (i + 1))) : [one(k, k)])));
    const f = this.bank.fire?.[0]; if (f) { const s = c.createBufferSource(), g = c.createGain(); s.buffer = f; s.loop = true; s.loopStart = 0.3; s.loopEnd = f.duration - 0.3; g.gain.value = 0; s.connect(g); g.connect(this.master); s.start(); this.hearth = g; }
    this.loaded = Object.values(this.bank).reduce((a, b) => a + b.length, 0);
  }

  /** Проиграть запись; пока она не загрузилась — тишина. */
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
    const t = this.ctx.currentTime; this.master.gain.setTargetAtTime(vol, t, 0.03);
  }
  sleep() { this.ctx?.suspend(); }

  at(p) {
    const dx = p[0] - this.pos.x, dy = p[1] - this.pos.y, dz = p[2] - this.pos.z, d = Math.hypot(dx, dy, dz);
    return { d, t: this.ctx.currentTime + 0.005 + d / 340, pan: clamp((dx * this.right.x + dz * this.right.z) / (d + 2), -0.85, 0.85), att: 1 / (1 + d * 0.07) };
  }
  gate(k, sec) { const n = this.ctx.currentTime; if (n - (this.last[k] || -9) < sec) return false; this.last[k] = n; return true; }

  launch() { if (!this.ctx) return; const t = this.ctx.currentTime; this.play('launch', t, { g: 1.15, wet: 0.7 }); this.play('ignite', t + 0.06, { g: 0.55, rate: 1.25, wet: 0.5 }); }

  /** Резкий хлопок вблизи, раскат издалека; у бомбы сверху тяжёлый удар. */
  explosion(p, k = 1) {
    if (!this.ctx) return; const { d, t, pan, att } = this.at(p), far = clamp(d / 70, 0, 1), A = Math.min(1.25, att * 1.9 * clamp(k, 0.6, 1.5)), cut = lerp(15000, 900, far ** 0.6);
    this.play('boom', t, { g: 1.5 * A, rate: lerp(1.12, 0.72, clamp((k - 0.6) / 3, 0, 1)), pan, wet: 0.7, cut });
    if (far < 0.75) this.play('crack', t, { g: 1.25 * A * (1 - far), pan, wet: 0.6, rate: k > 2 ? 0.7 : 1 }); if (far > 0.25) this.play('far', t + 0.03, { g: 1.3 * A * far, pan, wet: 0.9 });
    if (k > 2) this.play('big', t + 0.02, { g: 0.95 * A, pan, wet: 0.5, rate: 0.85, cut: cut * 0.8 });
    const near = 9 * Math.max(1, k) ** 1.1;
    if (d < near) { // контузия: слух на пару секунд глохнет
      const long = Math.max(1, Math.min(2.6, near / 11)), q = 1 - d / near, n = this.ctx.currentTime, f = this.ear.frequency; f.cancelScheduledValues(n); f.setValueAtTime(lerp(9000, 420, q), n + 0.05); f.exponentialRampToValueAtTime(20000, n + (1.5 + 3 * q) * long);
    }
  }

  glass(p) { if (!this.ctx || !this.gate('gl', 0.03)) return; const { t, pan, att } = this.at(p); this.play('glass', t, { g: 0.75 * att, pan, rate: 0.85 + Math.random() * 0.35 }); }
  /** Удар по железу. */
  clang(p, k) { if (!this.ctx || !this.gate('clang', 0.06)) return; const { t, pan, att } = this.at(p); this.play('metal', t, { g: 0.95 * k * att, pan, rate: 0.8 + Math.random() * 0.3, wet: 0.35 }); }
  caw(p) { if (!this.ctx) return; const { t, pan, att } = this.at(p); for (let i = 0; i < 1 + Math.random() * 2; i++) this.play('crow', t + i * 0.55, { g: 0.92 * this.amb * att, pan, rate: 0.9 + Math.random() * 0.25, wet: 0.5 }); }
  /** Стена, которая вот-вот сдастся. */
  creak(p, k) { if (!this.ctx || this.voices > 40) return; const { t, pan, att } = this.at(p); this.play('creak', t, { g: 0.75 * att * k, pan, rate: 0.55 + Math.random() * 0.25, from: Math.random(), d: 1 + Math.random() * 1.1, fade: 0.25, wet: 0.5 }); }
  step(k, on = 'step') { if (this.ctx) this.play(on, this.ctx.currentTime, { g: 0.34 * k, rate: 0.9 + Math.random() * 0.2, wet: 0.08 }); }

  update(cam, energy, blaze = 0) {
    if (!this.ctx) return;
    const e = cam.matrixWorld.elements; this.pos = { x: e[12], y: e[13], z: e[14] }; this.right = { x: e[0], z: e[2] };
    this.blaze = lerp(this.blaze, Math.min(1, blaze * 0.12), 0.05); this.hearth?.gain.setTargetAtTime(Math.min(1.2, this.blaze * 1.6), this.ctx.currentTime, 0.15);
  }
}
// Записей для этого нет, а синтез убран: игра вызывает, но звучит тишина. Появится запись — метод переедет в класс.
for (const k of ['impact', 'crack', 'zap', 'splash', 'siren', 'beep', 'lock', 'jet', 'howl', 'toss', 'click', 'stick', 'hiss', 'reload']) Audio.prototype[k] = () => {};
