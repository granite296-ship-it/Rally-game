// Меню спавна: фотографии всего, что умеет создавать тулган. Нажал карточку — вещь в тулгане, игра идёт дальше.

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const BASE = import.meta.env?.BASE_URL || './';

export class SpawnMenu {
  /** list() — разделы каталога, pick(id) — что выбрали, now() — что лежит в тулгане, onClose — закрыть. */
  constructor({ list, pick, now, onClose }) { Object.assign(this, { list, pick, now, onClose }); this.root = $('spawn'); this.cards = new Map(); $('spawnClose').onclick = () => onClose(); }

  build() {
    const tabs = $('spawnTabs'), body = $('spawnList'); for (const [title, L] of this.list()) {
      const h = el('h3', '', title), box = el('div', 'photos'), t = el('button', '', title); t.type = 'button'; t.onclick = () => { body.scrollTop = h.offsetTop - body.offsetTop; }; tabs.append(t); body.append(h, box);
      for (const o of L) { const b = el('button'), i = el('img'), s = el('span'); b.type = 'button'; i.alt = ''; i.loading = 'lazy'; i.decoding = 'async'; i.src = `${BASE}thumbs/${o.id.replace(':', '-')}.webp`; i.onerror = () => i.remove(); s.append(el('b', '', o.name)); if (o.note) s.append(o.note); b.append(i, s); b.onclick = () => { this.pick(o.id); this.onClose(); }; this.cards.set(o.id, b); box.append(b); }
    }
  }
  show(on) { this.root.hidden = !on; if (!on) return; if (!this.cards.size) this.build(); const now = this.now(); for (const [id, b] of this.cards) b.setAttribute('aria-pressed', id === now); this.root.style.pointerEvents = 'none'; setTimeout(() => (this.root.style.pointerEvents = ''), 300); } // палец ещё на экране: касание не должно попасть в карточку
}
