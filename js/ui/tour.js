// The strip under the title bar: tutorial steps that move on when they are done, or a few things to try.
const $ = id => document.getElementById(id);
export class Tour {
  /** hooks: el, now() gives the state of the app, marks(list) shows spots on the bench, open(id) opens an example, see(list) brings spots into view */
  constructor(h) { this.h = h; this.box = $('tour'); setInterval(() => this.tick(), 250); }
  start(e) { this.stop(); if (!e?.tour && !e?.tips) return; this.e = e; this.steps = e.tour ?? e.tips.map(text => ({ text })); this.go(0); }
  stop() { if (!this.e) return; clearTimeout(this.t); this.e = null; this.lit(); this.h.marks([]); this.box.hidden = true; }
  go(i) {
    clearTimeout(this.t); this.i = Math.max(0, Math.min(this.steps.length - 1, i)); this.ok = false; const { el } = this.h, s = this.steps[this.i], last = this.i === this.steps.length - 1, n = this.h.now(); this.was = { ...n, doc: structuredClone(n.doc) }; const m = s.mark?.(n); if (m?.length) this.h.see(m);
    const next = last ? this.e.next ? el('button', { className: 'go', onclick: () => this.h.open(this.e.next) }, 'Start Tutorial 2') : null : el('button', { className: s.when ? '' : 'go', onclick: () => this.go(this.i + 1) }, s.when ? 'Skip' : 'Next');
    this.box.hidden = false; this.box.replaceChildren(el('b', {}, `${this.e.tour ? 'Step' : 'Try'} ${this.i + 1} of ${this.steps.length}`), el('p', { role: 'status' }, s.text), el('button', { disabled: !this.i, onclick: () => this.go(this.i - 1) }, 'Back'), ...(next ? [next] : []), el('button', { title: 'Hide these steps', onclick: () => this.stop() }, last ? 'Done' : 'Close')); this.tick();
  }
  tick() {
    if (!this.e || this.ok) return; const s = this.steps[this.i], n = this.h.now(); this.h.marks(s.mark?.(n) ?? []); this.lit(typeof s.at === 'function' ? s.at(n) : s.at ? [s.at] : []);
    if (s.when?.(n, this.was)) { this.ok = true; this.lit(); this.h.marks([]); this.box.firstElementChild.textContent = '✓ Done'; this.box.classList.add('ok'); this.t = setTimeout(() => { this.box.classList.remove('ok'); this.go(this.i + 1); }, 1300); }
  }
  /** points at things on the page; the panel is redrawn often, so they are looked up again every time */
  lit(l = []) { const s = new Set(l.map(q => { try { return document.querySelector(q); } catch { return null; } }).filter(Boolean)); for (const e of document.querySelectorAll('.lit')) if (!s.has(e)) e.classList.remove('lit'); for (const e of s) e.classList.add('lit'); }
}
