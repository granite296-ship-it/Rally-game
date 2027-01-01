// Инвентарь: всё вооружение карточками и четыре быстрые ячейки. Нажал карточку — она в выбранной ячейке, игра идёт дальше.

import { ARTY } from '../settings.js';
import { ARSENAL, GROUPS, slots } from '../arsenal.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
export const icon = (a) => `<svg viewBox="0 0 120 40" aria-hidden="true">${a.icon}</svg>`;

export class Inventory {
  constructor({ settings, onClose, row }) {
    this.S = settings; this.root = $('bag'); this.cells = []; this.cards = new Map(); $('bagClose').onclick = onClose;
    for (let i = 0; i < 4; i++) { const b = el('button'); b.type = 'button'; b.onclick = () => settings.set('slot', i); this.cells.push(b); $('bagSlots').append(b); }
    for (const [id, title] of GROUPS) {
      const box = el('div', 'cards'); $('bagList').append(el('h3', '', title)); if (id === 'art') { const o = el('div', 'arty'); for (const it of ARTY) o.append(row({ ...it, hint: '' })); $('bagList').append(o); } $('bagList').append(box);
      for (const a of ARSENAL) if (a.group === id) { const b = el('button', '', `${icon(a)}<span><b>${a.name}</b>${a.kind}</span>`); b.type = 'button'; b.onclick = () => { this.put(a.id); onClose(); }; this.cards.set(a.id, b); box.append(b); }
    }
    $('bagFuse').onclick = () => settings.set('fuse', settings.v.fuse ? 0 : 1);
  }

  /** Положить в выбранную ячейку; если это уже лежит в другой — ячейки меняются местами. */
  put(id) { const ids = slots(this.S.v.slots), i = this.S.v.slot, j = ids.indexOf(id); if (j === i) return; if (j >= 0) ids[j] = ids[i]; ids[i] = id; this.S.set('slots', ids.join()); }

  sync() {
    const ids = slots(this.S.v.slots), s = this.S.v.slot;
    this.cells.forEach((b, i) => { const a = ARSENAL.find((q) => q.id === ids[i]); b.innerHTML = `${icon(a)}<span>${a.name}</span>`; b.setAttribute('aria-pressed', i === s); b.setAttribute('aria-label', `Ячейка ${i + 1}: ${a.name}`); });
    for (const [id, b] of this.cards) b.setAttribute('aria-pressed', id === ids[s]);
    $('bagFuse').textContent = `Взрыватель бомб: ${this.S.v.fuse ? 'с задержкой' : 'сразу'}`;
  }
  show(on) { this.root.hidden = !on; if (!on) return; this.sync(); this.root.style.pointerEvents = 'none'; setTimeout(() => (this.root.style.pointerEvents = ''), 300); } // палец ещё на экране: касание не должно попасть в карточку
}
