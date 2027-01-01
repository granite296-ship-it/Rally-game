// Интерфейс поверх игры: прицел, боезапас, подсказки, сетка ПГО-7.

import { ARSENAL } from './arsenal.js';
import { icon } from './ui/inventory.js';

const $ = (id) => document.getElementById(id);

export class Hud {
  constructor() {
    this.el = { hud: $('hud'), cross: $('cross'), scope: $('scope'), state: $('ammoState'), bar: $('bar').firstElementChild, ico: document.querySelector('#ammo svg'), name: $('ammoName'), kind: $('ammoKind'), rounds: [...$('rounds').children].slice(0, 4), hint: $('hint'), mode: $('mode'), perf: $('perf') };
    this.drawScope();
    this.perf = false;
  }

  /** Сетка ПГО-7: вертикальная шкала дальности и боковые поправки. */
  drawScope() {
    const ink = '#120d08', R = 430, s = [];
    s.push(`<path fill="#050505" fill-rule="evenodd" d="M-2500-2500H2500V2500H-2500ZM${-R} 0A${R} ${R} 0 1 0 ${R} 0A${R} ${R} 0 1 0 ${-R} 0Z"/>`);
    s.push(`<circle r="${R}" fill="url(#vg)"/><defs><radialGradient id="vg"><stop offset=".72" stop-opacity="0"/><stop offset="1" stop-opacity=".75"/></radialGradient></defs>`);
    const l = (x0, y0, x1, y1, w = 2.4) => s.push(`<path d="M${x0} ${y0}L${x1} ${y1}" stroke="${ink}" stroke-width="${w}"/>`);
    const t = (x, y, v, a = 'start') => s.push(`<text x="${x}" y="${y}" fill="${ink}" font-size="27" text-anchor="${a}" font-family="PT Sans Narrow, sans-serif">${v}</text>`);
    s.push('<g class="pgo">'); l(0, -40, 0, 250); l(-9, 0, 9, 0);
    for (let i = 1; i <= 5; i++) for (const k of [-1, 1]) { l(k * i * 42, 32, k * i * 42, 56); t(k * i * 42, 26, i, 'middle'); }
    l(-226, 44, 226, 44);
    [[2, 44], [3, 82], [4, 126], [5, 178]].forEach(([n, y]) => { if (n > 2) l(-34, y, 34, y); t(n > 2 ? 44 : 238, y + 9, n); });
    l(-320, 250, -130, 250); // дальномерная шкала по высоте цели 2.7 м
    s.push(`<path d="M-320 130C-280 178-220 208-130 224" fill="none" stroke="${ink}" stroke-width="2.4"/>`);
    [[-312, 10, 138], [-284, 8, 164], [-250, 6, 186], [-206, 4, 207], [-150, 2, 222]].forEach(([x, v, y]) => { l(x, y, x, y + 12, 2); t(x, y - 8, v, 'middle'); });
    t(-120, 258, '2,7');
    s.push('</g><g class="las">'); // целеуказатель: рамка, перекрестие с разрывом и дальность
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) s.push(`<path d="M${x * 90} ${y * 50}V${y * 78}H${x * 60}" fill="none" stroke="#ff5a30" stroke-width="3"/>`);
    for (const q of ['M-46 0H-12', 'M12 0H46', 'M0-46V-12', 'M0 12V46']) s.push(`<path d="${q}" stroke="#ff5a30" stroke-width="3"/>`);
    s.push('<text id="rng" x="0" y="132" fill="#ff5a30" font-size="40" text-anchor="middle" font-family="PT Sans Narrow, sans-serif"></text></g>');
    s.push('<g class="pso">'); // ПСО-1: угольники, боковая шкала и дальномер на рост 1,7 м
    for (let i = 0; i < 4; i++) s.push(`<path d="M${-15 - i} ${15 + i + i * 62}L0 ${i * 62}L${15 + i} ${15 + i + i * 62}" fill="none" stroke="${ink}" stroke-width="3.2"/>`);
    for (let i = 1; i <= 10; i++) for (const k of [-1, 1]) l(k * i * 21, 0, k * i * 21, i % 5 ? 11 : 20, 2.6); t(-210, -12, 10, 'middle'); t(210, -12, 10, 'middle');
    l(-330, 250, -130, 250); s.push(`<path d="M-330 128C-290 176-230 206-130 224" fill="none" stroke="${ink}" stroke-width="2.600"/>`); [[-322, 2, 138], [-286, 4, 172], [-240, 6, 198], [-190, 8, 212], [-142, 10, 222]].forEach(([x, v, y]) => t(x, y - 10, v, 'middle')); t(-120, 258, '1,7'); s.push('</g>');
    this.el.scope.innerHTML = s.join(''); this.el.rng = this.el.scope.querySelector('#rng');
  }

  show(on) { this.el.hud.hidden = !on; $('rounds').hidden = !on; }
  /** ids — что лежит в ячейках, i — какая выбрана. */
  slots(ids, i) {
    const e = this.el, A = ids.map((id) => ARSENAL.find((a) => a.id === id)), r = A[i]; this.kind = r.kind; this.name = r.name; e.name.textContent = r.name; e.kind.textContent = r.kind; e.ico.innerHTML = r.icon;
    e.rounds.forEach((b, k) => { b.innerHTML = `${icon(A[k])}<span>${A[k].name}</span>`; b.setAttribute('aria-pressed', k === i); });
  }
  hint(text, sec = 4) { const h = this.el.hint; h.textContent = text; h.style.opacity = 1; clearTimeout(this.ht); this.ht = setTimeout(() => (h.style.opacity = 0), sec * 1000); }

  update({ tool, sight, load, left, range, charges, ready, aim, slow, fly, perf }) {
    const e = this.el, key = `${ready}${load}`;
    if (this._r !== key) {
      this._r = key; e.bar.style.transform = `scaleX(${ready})`; $('rounds').style.setProperty('--r', ready); e.ico.style.opacity = load ? 0.35 : 1;
    }
    if (this._t !== sight) { this._t = sight; e.scope.dataset.tool = sight || ''; }
    const tag = e.rounds.find((b) => b.getAttribute('aria-pressed') === 'true')?.lastElementChild; if (tag) { const q = load ? 'заряжаю' : left ? `${this.name} ${left}` : this.name; if (tag.textContent !== q) tag.textContent = q; }
    const k = tool === 'charge' && charges ? `поставлено ${charges}` : load && tool === 'gun' ? 'перезарядка' : left ? `осталось ${left}` : this.kind; if (this._k !== k) { this._k = k; e.kind.textContent = k; }
    const a = aim > 0.85 && sight !== 'iron' && tool !== 'toss' ? 1 : 0, c = a || (sight === 'iron' && aim > 0.5) ? 0 : 0.85; if (a && tool === 'laser') { const q = `${Math.round(range || 0)} м`; if (this._q !== q) { this._q = q; e.rng.textContent = q; } }
    if (this._a !== a) { this._a = a; e.scope.style.opacity = a; } if (this._c !== c) { this._c = c; e.cross.style.opacity = c; }
    const m = [slow && 'замедление', fly && 'полёт'].filter(Boolean).join(', ');
    if (this._m !== m) { this._m = m; e.mode.textContent = m; }
    e.perf.hidden = !this.perf;
    if (this.perf && perf) e.perf.textContent = perf;
  }
}
