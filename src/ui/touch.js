// Сенсорное управление: плавающий стик слева, обзор справа, наводка с зажатой кнопки огня, гироскоп, вибрация.

import { clamp } from '../core/math.js';

const $ = (id) => document.getElementById(id);
const R = 58; // ход стика, css-px

export class Touch {
  /** api: { player, settings, look(dx,dy), fire(on), aim(on|undefined), slow(), rebuild(), pause(), isAim(), playing() } */
  constructor(api) {
    this.api = api;
    this.root = $('touch'); this.stick = $('stick'); this.nub = this.stick.firstElementChild;
    this.ptr = new Map(); // pointerId -> { role, x, y }
    const pad = $('pad');
    pad.addEventListener('pointerdown', (e) => {
      const left = e.clientX < innerWidth * 0.42, busy = [...this.ptr.values()].some((p) => p.role === 'stick');
      if (left && !busy) this.grab(e, 'stick'); else this.grab(e, 'look');
    });
    this.hold($('tFire'), (on) => api.fire(on), true);
    this.hold($('tFire2'), (on) => api.fire(on), true);
    this.hold($('tJump'), (on) => this.key('Space', on));
    // присед — переключатель, но в полёте работает как «вниз», пока держишь
    this.hold($('tCrouch'), (on) => {
      if (api.player().fly || api.player().ride) { this.key('KeyC', on); return; }
      if (on) this.key('KeyC', !api.player().keys.has('KeyC'));
    });
    this.hold($('tAim'), (on) => { if (on) api.aim(); }, true); this.hold($('tBoom'), (on) => on && api.boom());
    // click при втором пальце на экране не приходит, поэтому и эти кнопки живут на pointer-событиях
    this.hold($('tSpawn'), (on) => on || api.spawn()); this.hold($('tSlow'), (on) => on && api.slow());
    this.hold($('tTorch'), (on) => on && api.torch());
    this.hold($('tFly'), (on) => { if (on) { api.fly(); this.key('KeyC', false); } });
    this.hold($('tRide'), (on) => on || api.ride()); this.hold($('tCab'), (on) => on || api.cabin()); this.hold($('tReset'), (on) => on || api.rebuild()); this.hold($('tDouse'), (on) => on || api.douse()); this.hold($('tMenu'), (on) => on || api.pause());
    [...$('rounds').children].forEach((b, i) => this.hold(b, (on) => { if (i > 3) { if (!on) api.bag(); } else if (on) { api.slot(i); this.buzz(12); } }));
    addEventListener('pointermove', (e) => this.move(e), { passive: true });
    for (const n of ['pointerup', 'pointercancel']) addEventListener(n, (e) => this.drop(e.pointerId, n === 'pointercancel'));
  }

  key(code, on) { const K = this.api.player().keys; if (on) K.add(code); else K.delete(code); }
  buzz(p) { if (this.api.settings.v.vibro) navigator.vibrate?.(p); }

  hold(btn, fn, looks) {
    btn.addEventListener('pointerdown', (e) => { btn.classList.add('on'); this.grab(e, looks ? 'look' : 'btn', (off) => { btn.classList.remove('on'); if (!off || looks || btn.classList.contains('act-btn')) fn(false); }); fn(true); });
  }

  grab(e, role, end) {
    e.preventDefault();
    try { e.target.setPointerCapture(e.pointerId); } catch { /* указатель уже отпущен */ }
    this.ptr.set(e.pointerId, { role, x: e.clientX, y: e.clientY, ox: e.clientX, oy: e.clientY, t: e.timeStamp, end });
    if (role === 'stick') { const s = this.stick.style; s.left = `${e.clientX}px`; s.top = `${e.clientY}px`; this.stick.classList.add('on'); }
  }

  move(e) {
    const p = this.ptr.get(e.pointerId); if (!p) return;
    if (p.role === 'look') {
      const dx = e.clientX - p.x, dy = e.clientY - p.y, dt = Math.max(4, e.timeStamp - p.t);
      const k = 1 + clamp((Math.hypot(dx, dy) / dt - 0.35) * 0.55, 0, 1.1); // быстрый свайп доворачивает сильнее
      this.api.look(dx * k, dy * k);
      p.t = e.timeStamp;
    } else if (p.role === 'stick') {
      let dx = e.clientX - p.ox, dy = e.clientY - p.oy; const d = Math.hypot(dx, dy);
      if (d > R * 1.35) { // основание тянется за пальцем
        const k = (d - R * 1.35) / d; p.ox += dx * k; p.oy += dy * k; dx -= dx * k; dy -= dy * k;
        this.stick.style.left = `${p.ox}px`; this.stick.style.top = `${p.oy}px`;
      }
      const P = this.api.player(), l = Math.hypot(dx, dy), m = Math.min(1, l / R), dead = clamp((m - 0.12) / 0.88, 0, 1);
      P.move.x = l ? (dx / l) * dead : 0; P.move.y = l ? (-dy / l) * dead : 0;
      P.run = l > R * 1.18 && -dy > Math.abs(dx) * 0.6;
      this.stick.classList.toggle('run', P.run);
      const c = Math.min(1, R / Math.max(l, 1e-3)); this.nub.style.transform = `translate(${dx * c}px,${dy * c}px)`;
    }
    p.x = e.clientX; p.y = e.clientY;
  }

  drop(id, cancelled) {
    const p = this.ptr.get(id); if (!p) return;
    this.ptr.delete(id);
    if (p.role === 'stick') { const P = this.api.player(); P.move.x = P.move.y = 0; P.run = false; this.nub.style.transform = ''; this.stick.classList.remove('on', 'run'); this.stick.style.left = this.stick.style.top = ''; }
    p.end?.(cancelled);
  }

  show(on) {
    this.root.hidden = !on;
    if (!on) { for (const id of [...this.ptr.keys()]) this.drop(id, true); this.key('KeyC', false); }
  }

  /** Подсветка переключателей. */
  sync({ aim, slow, fly, crouch, charges, torch }) {
    if (this._c !== !!charges) { this._c = !!charges; $('tBoom').hidden = !charges; }
    const s = `${+torch}${+aim}${+slow}${+fly}${+crouch}`; if (s === this._s) return; this._s = s;
    $('tAim').classList.toggle('act', aim); $('tSlow').classList.toggle('act', slow); $('tTorch').classList.toggle('act', torch); $('tFly').classList.toggle('act', fly); $('tCrouch').classList.toggle('act', crouch && !fly);
  }

  applySettings(v) {
    this.root.style.setProperty('--k', v.btn / 100); this.root.style.setProperty('--a', v.btnA / 100);
    $('tFire2').hidden = !v.fire2;
    if (v.gyro) this.startGyro(); else this.stopGyro();
  }

  // ------------------------------------------------------------ наводка наклоном
  startGyro() {
    if (this.gy) return;
    const feed = (rx, ry, dt) => { // рад/с вокруг горизонтали и вертикали экрана
      const { v } = this.api.settings;
      if (!this.api.playing() || (v.gyro === 1 && !this.api.isAim())) return;
      const k = v.gyroSens / 100 * (this.api.isAim() ? 0.55 : 1), P = this.api.player();
      P.turn(ry * dt * k, rx * dt * k);
    };
    let last = 0; const step = (t) => { const d = last ? Math.min(0.05, (t - last) / 1000) : 0; last = t; return d; };
    const motion = () => {
      const h = (e) => {
        const r = e.rotationRate; if (!r || r.alpha == null) return;
        const a = (screen.orientation?.angle ?? window.orientation ?? 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), q = Math.PI / 180;
        feed((r.alpha * c - r.beta * s) * q, (r.alpha * s + r.beta * c) * q, step(e.timeStamp));
      };
      const go = () => addEventListener('devicemotion', h);
      const ask = window.DeviceMotionEvent?.requestPermission; // iOS
      if (ask) ask.call(DeviceMotionEvent).then((s) => s === 'granted' && go()).catch(() => {}); else go();
      this.gy = { stop: () => removeEventListener('devicemotion', h) };
    };
    try {
      if (!('Gyroscope' in window)) throw 0;
      const g = new Gyroscope({ frequency: 60, referenceFrame: 'screen' });
      g.onreading = () => feed(g.x, g.y, step(g.timestamp));
      g.onerror = () => { if (this.gy) { this.gy.stop(); motion(); } };
      this.gy = { stop: () => g.stop() };
      g.start();
    } catch { motion(); }
  }
  stopGyro() { this.gy?.stop(); this.gy = null; }
}
