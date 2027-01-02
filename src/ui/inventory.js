// Инвентарь: всё вооружение карточками и четыре быстрые ячейки. Нажал карточку — она в выбранной ячейке, игра идёт дальше.

import { ARTY, SPANS, eachOf } from '../settings.js';
import { ARSENAL, GROUPS, slots } from '../arsenal.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
export const icon = (a) => `<svg viewBox="0 0 120 40" aria-hidden="true">${a.icon}</svg>`;

export class Inventory {
  constructor({ settings, onClose, row }) {
    this.S = settings; this.root = $('bag'); this.cells = []; this.cards = new Map(); $('bagClose').onclick = onClose;
    for (let i = 0; i < 4; i++) { const b = el('button'); b.type = 'button'; b.onclick = () => settings.set('slot', i); this.cells.push(b); $('bagSlots').append(b); }
    // свой срок дыма и огня у того, что лежит в выбранной ячейке
    const own = el('div', 'own'); this.ownName = el('h3'); own.append(this.ownName); this.own = ['Дымит после попадания', 'Горит после попадания'].map((t, j) => { const l = el('label'), i = el('input'), o = el('output'); i.type = 'range'; i.min = 0; i.max = SPANS.length - 1; i.step = 1; i.oninput = () => this.tune(j, +i.value); l.append(el('span', '', t), o, i); own.append(l); return [i, o]; }); $('bagList').append(own);
    for (const [id, title] of GROUPS) {
      const box = el('div', 'cards'); $('bagList').append(el('h3', '', title)); if (id === 'art') { const o = el('div', 'arty'); for (const it of ARTY) o.append(row({ ...it, hint: '' })); $('bagList').append(o); } $('bagList').append(box);
      for (const a of ARSENAL) if (a.group === id) { const b = el('button', '', `${icon(a)}<span><b>${a.name}</b>${a.kind}</span>`); b.type = 'button'; b.onclick = () => { this.put(a.id); onClose(); }; this.cards.set(a.id, b); box.append(b); }
    }
    $('bagFuse').onclick = () => settings.set('fuse', settings.v.fuse ? 0 : 1);
  }

  /** Положить в выбранную ячейку; если это уже лежит в другой — ячейки меняются местами. */
  put(id) { const ids = slots(this.S.v.slots), i = this.S.v.slot, j = ids.indexOf(id); if (j === i) return; if (j >= 0) ids[j] = ids[i]; ids[i] = id; this.S.set('slots', ids.join()); }

  /** Ползунок сроков: j — 0 дым, 1 огонь; i — номер в SPANS. */
  tune(j, i) { const id = slots(this.S.v.slots)[this.S.v.slot], all = eachOf(this.S.v.each), q = all[id] || [0, 0]; q[j] = i; if (q[0] || q[1]) all[id] = q; else delete all[id]; this.S.set('each', Object.entries(all).map(([k, v]) => [k, ...v].join(':')).join(';')); this.sync(); }

  sync() {
    const ids = slots(this.S.v.slots), s = this.S.v.slot;
    this.cells.forEach((b, i) => { const a = ARSENAL.find((q) => q.id === ids[i]); b.innerHTML = `${icon(a)}<span>${a.name}</span>`; b.setAttribute('aria-pressed', i === s); b.setAttribute('aria-label', `Ячейка ${i + 1}: ${a.name}`); });
    for (const [id, b] of this.cards) b.setAttribute('aria-pressed', id === ids[s]);
    const a = ARSENAL.find((q) => q.id === ids[s]), q = eachOf(this.S.v.each)[a.id] || [0, 0], time = (t, none) => (t === null ? 'как в общих настройках' : !t ? none : t < 60 ? `${t} с` : t < 3600 ? `${t / 60} мин` : '1 час'); this.ownName.textContent = a.name; this.own.forEach(([i, o], j) => { i.value = q[j]; i.style.setProperty('--p', `${(q[j] / i.max) * 100}%`); o.textContent = time(SPANS[q[j]], j ? 'не горит' : 'не дымит'); });
    $('bagFuse').textContent = `Взрыватель бомб: ${this.S.v.fuse ? 'с задержкой' : 'сразу'}`;
  }
  show(on) { this.root.hidden = !on; if (!on) return; this.sync(); this.root.style.pointerEvents = 'none'; setTimeout(() => (this.root.style.pointerEvents = ''), 300); } // палец ещё на экране: касание не должно попасть в карточку
}
