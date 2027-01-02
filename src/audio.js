// Звук: только записи CC0 с OpenGameArt и Freesound. Сама игра ничего не синтезирует, на месте считаются лишь эхо двора и контузия.

import { clamp, lerp } from './core/math.js';

const SND = { boom: 3, crack: 3, far: 2, fall: 0, rock: 5, thud: 3, glass: 5, wood: 3, metal: 4, step: 4, soft: 4, snow: 2, big: 0, launch: 0, ignite: 0, fire: 0, wind: 0, siren: 0, tear: 0, whistle: 0, jet: 0, shot: 3, reload: 2, click: 5, rifle: 3, mg: 3, sniper: 2, shotgun: 2, thump: 0, motor: 0, geran: 0, tank: 0, track: 0, heli: 0, cannon: 3, auto: 2, latch: 0, shut: 2, iron: 0, locked: 0, flick: 0 }; // сколько вариантов, 0 — один файл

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
    const loop = (key) => { const f = this.bank[key]?.[0]; if (!f) return null; const s = c.createBufferSource(), g = c.createGain(); s.buffer = f; s.loop = true; s.loopStart = 0.3; s.loopEnd = f.duration - 0.3; g.gain.value = 0; s.connect(g); g.connect(this.master); s.start(0, 0.3); return g; };
    this.hearth = loop('fire'); this.wind = loop('wind');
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

  setVolume(vol, amb, far, burn) {
    this.vol = vol; this.amb = amb; this.far = far; this.burn = burn; if (!this.ctx) return;
    const t = this.ctx.currentTime; this.master.gain.setTargetAtTime(vol, t, 0.03);
  }
  sleep() { this.ctx?.suspend(); }

  at(p) {
    const dx = p[0] - this.pos.x, dy = p[1] - this.pos.y, dz = p[2] - this.pos.z, d = Math.hypot(dx, dy, dz);
    return { d, t: this.ctx.currentTime + 0.005 + d / 340, pan: clamp((dx * this.right.x + dz * this.right.z) / (d + 2), -0.85, 0.85), att: 1 / (1 + d * 0.07) };
  }
  gate(k, sec) { const n = this.ctx.currentTime; if (n - (this.last[k] || -9) < sec) return false; this.last[k] = n; return true; }

  /** Пуск: свой — у самого уха, чужой — с самолёта, p и громкость g. */
  launch(p = null, g = 1) { if (!this.ctx) return; if (p) { const { t, pan } = this.at([p.x, p.y, p.z]); this.play('ignite', t - 0.6, { g: 0.5 * g, rate: 1.1, pan, wet: 0.6, cut: 3200 }); return; } const t = this.ctx.currentTime; this.play('launch', t, { g: 1.15, wet: 0.7 }); this.play('ignite', t + 0.06, { g: 0.55, rate: 1.25, wet: 0.5 }); }

  /** Резкий хлопок вблизи, раскат издалека; у бомбы сверху тяжёлый удар. */
  explosion(p, k = 1) {
    if (!this.ctx) return; const { d, t, pan, att } = this.at(p), far = clamp(d / 70, 0, 1), A = Math.min(1.25, att * 1.9 * clamp(k, 0.6, 1.5)), cut = lerp(15000, 900, far ** 0.6);
    this.play('boom', t, { g: 1.5 * A, rate: lerp(1.12, 0.72, clamp((k - 0.6) / 3, 0, 1)), pan, wet: 0.7, cut });
    if (far < 0.75) this.play('crack', t, { g: 1.25 * A * (1 - far), pan, wet: 0.6, rate: k > 2 ? 0.7 : 1 }); if (far > 0.25) this.play('far', t + 0.03, { g: 1.3 * A * far, pan, wet: 0.9 });
    if (k > 2) { this.play('big', t + 0.02, { g: 0.95 * A, pan, wet: 0.5, rate: 0.85, cut: cut * 0.8 }); this.play('fall', t + 1.1, { g: 0.6 * A, pan, wet: 0.5 }); }
    const near = 9 * Math.max(1, k) ** 1.1;
    if (d < near) { // контузия: слух на пару секунд глохнет
      const long = Math.max(1, Math.min(2.6, near / 11)), q = 1 - d / near, n = this.ctx.currentTime, f = this.ear.frequency; f.cancelScheduledValues(n); f.setValueAtTime(lerp(9000, 420, q), n + 0.05); f.exponentialRampToValueAtTime(20000, n + (1.5 + 3 * q) * long);
    }
  }

  /** Выстрел из рук: сухой хлопок у уха и эхо от домов. */
  shot(key, rate = 1, loud = 1) {
    if (!this.ctx) return; const t = this.ctx.currentTime; if (key === 'launch') { this.launch(); return; }
    this.play(key, t, { g: 0.85 * loud, rate, wet: 0.55 }); if (key !== 'thump' && key !== 'ignite' && this.gate('echo', 0.16)) this.play('far', t + 0.14, { g: 0.20 * loud, rate: 1.5, wet: 0.9, cut: 2600, pan: Math.random() - 0.5 });
  }
  /** Батарея вдали: сначала слышно сам выстрел. jet — реактивная установка. */
  battery(p, jet) { if (!this.ctx || !this.gate('bat', 0.05)) return; const t = this.ctx.currentTime, pan = clamp(this.at([p.x, p.y, p.z]).pan * -0.6, -0.7, 0.7); this.play('far', t, { g: 0.34, rate: jet ? 1.25 : 0.95, wet: 0.9, cut: 900, pan }); if (jet) this.play('ignite', t, { g: 0.10, rate: 0.8, wet: 0.9, cut: 1200, pan }); }
  /** Свист подлетающего снаряда. */
  incoming(p, lead, k) { if (!this.ctx || !this.gate('inc', 0.12)) return; const { att, pan } = this.at([p.x, p.y, p.z]), t = this.ctx.currentTime; this.swell('whistle', t, lead, { g: 0.05 + 0.14 * att, pan, r0: 1.35, r1: 0.85 }); this.swell('tear', t, lead, { g: (0.10 + 0.5 * att) * Math.min(1, k + 0.3), pan, r0: 1.1, r1: 1.3 }); }
  tear(p) { if (!this.ctx) return; const { att, pan } = this.at([p.x, p.y, p.z]); this.swell('tear', this.ctx.currentTime, 0.32, { g: 0.5 + 0.6 * att, pan, r0: 1.5, r1: 1.9 }); }
  /** Дрон-камикадзе тарахтит всё громче. */
  /** Свой дрон: моторы звучат, пока он в воздухе, высота тона — от скорости. */
  /** Мотор летящего дрона: звук идёт от него самого. Чем дальше, тем тише и глуше; летит на нас — тон выше, от нас — ниже. */
  engine(rate) {
    const c = this.ctx, b = this.bank?.geran?.[0]; if (!c || !b) return null;
    const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), w = c.createStereoPanner(), r = c.createGain(); s.buffer = b; s.loop = true; s.playbackRate.value = rate; f.type = 'lowpass'; f.frequency.value = 900; g.gain.value = 0; r.gain.value = 0.35;
    s.connect(f); f.connect(g); g.connect(w); w.connect(this.master); g.connect(r); r.connect(this.verb); s.start(); let was = null, off = false;
    return {
      at: (p, dt) => { const { d, pan } = this.at([p.x, p.y, p.z]), t = c.currentTime, v = was === null || dt <= 0 ? 0 : clamp((d - was) / dt, -90, 90); was = d; g.gain.setTargetAtTime(0.95 / (1 + (d / 70) ** 1.1), t, 0.12); f.frequency.setTargetAtTime(700 + 6500 / (1 + d / 60), t, 0.12); w.pan.setTargetAtTime(pan, t, 0.1); s.playbackRate.setTargetAtTime(rate * 340 / (340 + v), t, 0.12); },
      stop: () => { if (off) return; off = true; const t = c.currentTime; g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(0, t, 0.02); s.stop(t + 0.2); },
    };
  }
  /** Мотор, гусеницы, винт: петля ровно L секунд. set(тон, громкость, откуда) — без места звучит вокруг нас. */
  loop(key, L) {
    const c = this.ctx, b = this.bank?.[key]?.[0]; if (!c || !b) return null; const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), w = c.createStereoPanner(), r = c.createGain(); s.buffer = b; s.loop = true; s.loopStart = 0.1; s.loopEnd = 0.1 + L; f.type = 'lowpass'; f.frequency.value = 9000; g.gain.value = 0; r.gain.value = 0.15; s.connect(f); f.connect(g); g.connect(w); w.connect(this.master); g.connect(r); r.connect(this.verb); s.start(0, 0.1); let off = false;
    return { set: (rate, k, p) => { const t = c.currentTime, q = p ? this.at(p) : null; s.playbackRate.setTargetAtTime(rate, t, 0.12); g.gain.setTargetAtTime(q ? k * 1.1 / (1 + (q.d / 22) ** 1.2) : k * 0.8, t, 0.08); f.frequency.setTargetAtTime(q ? 900 + 9000 / (1 + q.d / 35) : 9000, t, 0.1); w.pan.setTargetAtTime(q ? q.pan : 0, t, 0.1); }, stop: () => { if (off) return; off = true; const t = c.currentTime; g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(0, t, 0.12); s.stop(t + 0.7); } };
  }
  buzz(on) { if (this.hum) { const h = this.hum, t = this.ctx.currentTime; h.g.gain.linearRampToValueAtTime(0, t + 0.06); h.s.stop(t + 0.1); this.hum = null; } const b = this.bank?.motor?.[0]; if (!on || !b) return; const c = this.ctx, s = c.createBufferSource(), g = c.createGain(); s.buffer = b; s.loop = true; s.playbackRate.value = 1.6; g.gain.value = 0.16; s.connect(g); g.connect(this.master); s.start(); this.hum = { s, g }; }
  buzzAt(k) { this.hum?.s.playbackRate.setTargetAtTime(1.7 * k, this.ctx.currentTime, 0.08); }

  gun(p) { if (!this.ctx) return; const { t, pan } = this.at([p.x, p.y, p.z]); this.play('shot', t - 0.6, { g: 0.5, rate: 0.8, pan, wet: 0.5, cut: 4200 }); }
  glass(p) { if (!this.ctx || !this.gate('gl', 0.03)) return; const { t, pan, att } = this.at(p); this.play('glass', t, { g: 0.75 * att, pan, rate: 0.85 + Math.random() * 0.35 }); }
  /** Дверь: open — щёлкнул замок, shut — закрылась, slam — грохнула, lock — заперта. */
  door(kind, p, iron, k) {
    if (!this.ctx || !this.gate('door', 0.05)) return; const { t, pan, att } = this.at(p), r = 0.94 + Math.random() * 0.12; if (kind === 'open' || kind === 'lock') { this.play(kind === 'open' ? 'latch' : 'locked', t, { g: 0.7 * att, pan, rate: r * (iron ? 0.82 : 1), wet: 0.25 }); return; }
    const g = (kind === 'slam' ? 0.55 + 0.7 * k : 0.25 + 0.4 * k) * att; this.play(iron ? 'iron' : 'shut', t, { g, pan, rate: r * (kind === 'slam' ? 0.9 : 1.04), wet: kind === 'slam' ? 0.5 : 0.25 }); if (kind === 'slam' && k > 0.6) this.play('thud', t, { g: g * 0.7, pan });
  }
  flick() { if (this.ctx) this.play('flick', this.ctx.currentTime, { g: 0.55, wet: 0.1 }); }
  /** Удар по железу. */
  clang(p, k) { if (!this.ctx || !this.gate('clang', 0.06)) return; const { t, pan, att } = this.at(p); this.play('metal', t, { g: 0.95 * k * att, pan, rate: 0.8 + Math.random() * 0.3, wet: 0.35 }); }
  /** Удар обломка: вес слышен по высоте и по тому, глухо ли бухнуло. */
  impact(p, J, kind) {
    if (!this.ctx || !(J > 0) || this.voices > 40 || !this.gate('imp', 0.045)) return; const { t, pan, att } = this.at(p), k = clamp(Math.log10(J / 60) / 3.4, 0, 1); if (k <= 0.05) return;
    const g = (0.05 + 0.8 * k * k) * att * 1.3, own = { wood: 'wood', metal: 'metal', glass: 'glass' }[kind] || 'rock'; this.play(own, t, { g, rate: lerp(1.15, 0.75, k), pan }); if (k > 0.45) this.play('thud', t, { g: g * 1.1, rate: lerp(1, 0.7, k), pan });
  }
  crack(p, area) { if (!this.ctx || this.voices > 36 || !this.gate('cr', 0.08)) return; const { t, pan, att } = this.at(p), k = clamp(area / 0.8, 0.1, 1); this.play('rock', t, { g: 0.6 * att * k, rate: lerp(1.15, 0.75, k), pan, wet: 0.4 }); }
  /** Сирена за кварталом: только если включена в настройках. */
  siren() { if (this.ctx && this.far) this.play('siren', this.ctx.currentTime, { g: 0.34, pan: -0.5, wet: 0.9 }); }
  /** Самолёт в вышине, потом бомба: гул рвущегося воздуха нарастает к удару, свист едва слышен. lead — сколько секунд до удара. */
  jet(p, lead) { if (!this.ctx) return; const { pan } = this.at([p.x, p.y, p.z]); this.play('jet', this.ctx.currentTime, { g: 0.30, pan, d: lead + 1.5, fade: 2, wet: 0.5, cut: 900 }); }
  howl(p, lead) {
    if (!this.ctx) return; const t = this.ctx.currentTime, { att, pan } = this.at([p.x, p.y, p.z]), g = 0.45 + 0.75 * att;
    this.swell('tear', t, lead, { g: 1.1 * g, pan, r0: 0.72, r1: 0.98 }); this.swell('whistle', t, lead, { g: 0.10 * g, pan, r0: 1.12, r1: 0.9 });
  }
  /** Запись, которая растёт до удара и обрывается вместе с ним; r0, r1 — как меняется высота. */
  swell(key, t, lead, { g, pan, r0, r1 }) {
    const b = this.bank?.[key]?.[0]; if (!b) return; const c = this.ctx, s = c.createBufferSource(), e = c.createGain(), w = c.createStereoPanner(); s.buffer = b; s.loop = true; w.pan.value = pan;
    s.playbackRate.setValueAtTime(r0, t); s.playbackRate.linearRampToValueAtTime(r1, t + lead); e.gain.setValueAtTime(0.004, t); e.gain.exponentialRampToValueAtTime(g, t + lead); e.gain.linearRampToValueAtTime(0, t + lead + 0.05);
    s.connect(e); e.connect(w); w.connect(this.master); w.connect(this.verb); s.start(t, 0.3); s.stop(t + lead + 0.08);
  }
  reload() { if (this.ctx) this.play('reload', this.ctx.currentTime, { g: 0.4, wet: 0.1 }); }
  /** Мелкая механика в руках: отметка цели, бросок заряда, подрывная кнопка, заряд прилип. */
  lock() { this.tick(1.25); } click() { this.tick(1); } toss() { this.tick(0.8); }
  tick(rate) { if (this.ctx) this.play('click', this.ctx.currentTime, { g: 0.28, rate, wet: 0.05 }); }
  stick(p) { if (!this.ctx) return; const { t, pan, att } = this.at(p); this.play('click', t, { g: 0.5 * att, rate: 0.75, pan, wet: 0.1 }); }
  step(k, on = 'step') { if (this.ctx) this.play(on, this.ctx.currentTime, { g: 0.34 * k, rate: 0.9 + Math.random() * 0.2, wet: 0.08 }); }

  update(cam, energy, blaze = 0) {
    if (!this.ctx) return;
    const e = cam.matrixWorld.elements; this.pos = { x: e[12], y: e[13], z: e[14] }; this.right = { x: e[0], z: e[2] };
    this.blaze = lerp(this.blaze, Math.min(1, blaze * 0.12), 0.05); this.hearth?.gain.setTargetAtTime(this.burn ? Math.min(1.2, this.blaze * 1.6) : 0, this.ctx.currentTime, 0.15); this.wind?.gain.setTargetAtTime(this.amb * 0.55, this.ctx.currentTime, 0.6);
  }
}
