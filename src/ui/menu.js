// Главное меню, пауза и экран настроек. Настройки строятся из схемы и применяются сразу.

import { SCHEMA, frail, isTouch } from '../settings.js';
import { NOTES, CREDITS } from './notes.js';
import { MAP, MAPS, travel } from '../world/plan.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

export class Menu {
  constructor({ settings, onPlay, onRebuild, resText }) {
    this.S = settings; this.resText = resText; this.rows = new Map();
    this.root = $('menu');
    $('play').onclick = () => (this.root.classList.contains('paused') ? onPlay() : this.view('modes')); $('go').onclick = onPlay;
    $('mRebuild').onclick = () => { onRebuild(); onPlay(); };
    $('mSettings').onclick = () => this.view('settings');
    $('mControls').onclick = () => this.view('controls');
    $('mInfo').onclick = () => { this.view('info'); $('notes').scrollTop = 0; };
    $('sReset').onclick = () => settings.reset();
    for (const b of document.querySelectorAll('.back')) b.onclick = () => this.view('main');
    const fs = $('mFull');
    fs.hidden = !document.fullscreenEnabled;
    fs.onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen({ navigationUI: 'hide' })).catch(() => {});
    document.addEventListener('fullscreenchange', () => { fs.textContent = document.fullscreenElement ? 'Выйти из полного экрана' : 'На весь экран'; });
    $('helpTouch').hidden = !isTouch; $('helpKeys').hidden = isTouch;
    this.build(); this.notes();
    for (const it of SCHEMA.flatMap((g) => g.items)) if (it.k === 'season' || it.k === 'time') $('modeOpts').append(this.row(it)); // те же настройки мира, но под рукой
    settings.onChange(() => this.sync()); this.maps();
    this.view('main');
  }

  get open() { return !this.root.hidden; }
  show(paused) {
    this.root.hidden = false; this.root.classList.toggle('paused', !!paused);
    $('play').textContent = paused ? 'Продолжить' : 'Играть';
    $('mRebuild').hidden = !paused; $('lead').hidden = !!paused;
    this.view('main');
  }
  hide() { this.root.hidden = true; }

  view(name) {
    this.root.dataset.view = name;
    for (const s of this.root.querySelectorAll('[data-page]')) s.hidden = s.dataset.page !== name;
    if (name === 'settings' || name === 'modes') this.sync();
  }

  /** Карты: другая карта — другая загрузка, страница откроется заново. */
  maps() {
    for (const m of MAPS) {
      const b = el('button', 'map'), im = el('img'); b.type = 'button'; im.src = `./map/${m.card}`; im.alt = ''; im.width = 640; im.height = 300; b.append(im, el('b', null, m.title), el('span', null, m.about)); b.setAttribute('aria-pressed', m === MAP);
      b.onclick = () => { if (m === MAP) return; b.classList.add('busy'); b.querySelector('b').textContent = `${m.title}: загружаю`; travel(m.id); }; $('maps').append(b);
    }
  }

  /** История версий: новые сверху. */
  notes() {
    $('infoTitle').textContent = `Версия ${NOTES[0][0]}`;
    for (const [v, name, list] of NOTES) { const s = el('section', 'note'), h = el('h3', '', name), ul = el('ul'); h.prepend(el('b', '', v)); for (const t of list) ul.append(el('li', '', t)); s.append(h, ul); $('notes').append(s); }
    $('notes').append(el('p', 'credits', CREDITS));
  }

  tab(id) {
    for (const b of $('tabs').children) { const on = b.dataset.id === id; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; }
    for (const p of $('panes').children) p.hidden = p.dataset.id !== id;
    $('panes').scrollTop = 0;
  }

  build() {
    const tabs = $('tabs'), panes = $('panes');
    for (const g of SCHEMA) {
      const t = el('button', '', g.title); t.type = 'button'; t.role = 'tab'; t.dataset.id = g.id; t.onclick = () => this.tab(g.id); tabs.append(t);
      const p = el('div', 'pane'); p.dataset.id = g.id; p.role = 'tabpanel'; panes.append(p);
      for (const it of g.items) if (!it.only || (it.only === 'touch') === isTouch) p.append(this.row(it));
    }
    tabs.onkeydown = (e) => {
      const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!d) return;
      const a = [...tabs.children], i = (a.indexOf(document.activeElement) + d + a.length) % a.length; a[i].focus(); a[i].click();
    };
    this.tab(SCHEMA[0].id);
  }

  row(it) {
    const r = el('div', `row ${it.type}${it.wide ? ' wide' : ''}`), id = `s-${it.k}${this.rows.has(it.k) ? '-m' : ''}`, S = this.S;
    const lab = el(it.type === 'seg' ? 'span' : 'label', 'lab', it.label); lab.id = `${id}-l`; if (it.type !== 'seg') lab.htmlFor = id;
    if (it.hint) lab.append(el('small', '', it.hint));
    r.append(lab);
    let sync;
    if (it.type === 'seg') {
      const box = el('div', 'opts'); box.role = 'radiogroup'; box.setAttribute('aria-labelledby', lab.id);
      const inputs = it.opts.map((o) => {
        const l = el('label'), i = el('input'); i.type = 'radio'; i.name = id; i.onchange = () => S.set(it.k, o.v);
        l.append(i, el('span', '', o.t)); box.append(l); return [i, o.v];
      });
      r.append(box); sync = (v) => inputs.forEach(([i, o]) => (i.checked = o === v));
    } else if (it.type === 'range') {
      const i = el('input'), out = el('output'); i.type = 'range'; i.id = id; i.min = it.min; i.max = it.max; i.step = it.step; out.htmlFor = id;
      i.oninput = () => S.set(it.k, +i.value);
      r.append(i, out);
      sync = (v) => { i.value = v; i.style.setProperty('--p', `${((v - it.min) / (it.max - it.min)) * 100}%`); out.textContent = it.note === 'px' ? this.resText() : it.fmt(v); };
    } else {
      const i = el('input', 'sw'); i.type = 'checkbox'; i.id = id; i.role = 'switch'; i.onchange = () => { if (!i.checked || !it.warn || !frail(S)) { S.set(it.k, i.checked); return; } i.checked = false; this.ask(it, () => S.set(it.k, true)); };
      r.append(i); sync = (v) => (i.checked = v);
    }
    const was = this.rows.get(it.k); this.rows.set(it.k, was ? (v) => { was(v); sync(v); } : sync);
    return r;
  }

  /** Настройка не для слабого железа: сначала спросить. */
  ask(it, yes) {
    const d = el('dialog', 'ask'), b = el('div', 'btns'), no = el('button', 'go', 'Не включать'), ok = el('button', '', 'Всё равно включить'), what = isTouch ? 'Телефону' : 'Этому компьютеру';
    no.type = ok.type = 'button'; no.onclick = () => d.close(); ok.onclick = () => { d.close(); yes(); }; d.onclose = () => d.remove();
    b.append(no, ok); d.append(el('h3', '', `${what} будет плохо`), el('p', '', `«${it.label}»: ${it.warn[0].toLowerCase()}${it.warn.slice(1)} Игра может тормозить до нескольких кадров в секунду, ${isTouch ? 'телефон нагреется, а вкладка может закрыться.' : 'а вкладка может зависнуть.'} Выключить можно здесь же.`), b); document.body.append(d); d.showModal(); no.focus();
  }

  sync() { for (const [k, f] of this.rows) f(this.S.v[k]); }
}
