// The Panel screen: design the front panel, then turn its knobs and patch its jacks.
import { PARTS } from '../parts/catalog.js';
import { fullParams } from '../netlist.js';
import { fmt } from '../units.js';
import { GEAR, BENCH, plugOf } from '../engine/rack.js';
import * as P from '../panel.js';
import { download, svgPng } from './diagramview.js';

const $ = id => document.getElementById(id), EDGE = 9, GAP = 6;
const PLAY_HELP = 'Drag knobs up or down. Drag from jack to jack to add a cable. Double-click a jack to unplug it.', EDIT_HELP = 'Drag parts to move them. Drag a box, or Shift-click, to select several. Delete takes them off.';
export class PanelView {
  /** hooks: el, setParam, setPower, startAudio, bench(values), isOn(), live() */
  constructor(ed, rd, h) {
    Object.assign(this, { ed, rd, h, on: false, edit: false, sel: new Set(), zoom: 1, drag: null, held: null, last: null, msgUntil: 0 }); this.box = $('pnlBox'); const b = this.box;
    b.onpointerdown = e => this.down(e); b.onpointermove = e => this.move(e); b.onpointerup = e => this.up(e); b.onpointercancel = () => this.cancel(); b.onpointerleave = () => ed.h.tip(null); b.ondblclick = e => { const p = !this.edit && document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-plug]'); // the press was captured, so the event itself names the whole panel
       if (p) { this.cancel(); this.unplug(w => w.a === p.dataset.plug || w.b === p.dataset.plug); } };
    b.addEventListener('wheel', e => { if (e.ctrlKey) { e.preventDefault(); return this.setZoom(this.zoom * Math.exp(-e.deltaY * (Math.abs(e.deltaY) < 50 ? 0.01 : 0.002))); } const k = !this.edit && this.knobAt(e.target); if (k) { e.preventDefault(); k.set(k.get() - Math.sign(e.deltaY) * (e.shiftKey ? 0.004 : 0.03)); clearTimeout(this.wt); this.wt = setTimeout(() => k.done(), 300); } }, { passive: false });
    $('pUse').onclick = () => this.setEdit(false); $('pEdit').onclick = () => this.setEdit(true); $('pIn').onclick = () => this.setZoom(this.zoom * 1.25); $('pOut').onclick = () => this.setZoom(this.zoom / 1.25); $('pFit').onclick = () => this.fit(); new ResizeObserver(() => { if (this.on && this.fitted) this.fit(); }).observe(b);
  }
  get doc() { return this.ed.doc; } get panel() { return this.doc.panel; }
  item(id) { return this.panel?.items.find(i => i.id === id); }
  show(on) { this.on = on; this.cancel(); if (on) { this.fitted = true; this.render(); this.fit(); } }
  setEdit(on) { this.cancel(); this.edit = on; this.sel.clear(); this.fitted = true; this.render(); this.fit(); }
  /** a different circuit was opened */
  opened() { this.sel.clear(); this.edit = false; this.last = null; if (this.on) { this.fitted = true; this.render(); this.fit(); } }

  // ---------- drawing
  render() {
    if (!this.on) return; const d = this.doc, has = !!this.panel; this.sel = new Set([...this.sel].filter(i => this.item(i))); $('pUse').setAttribute('aria-pressed', !this.edit); $('pEdit').setAttribute('aria-pressed', this.edit); $('pnlBar').hidden = $('pZoom').hidden = !has;
    if (!has) { this.box.replaceChildren(this.empty()); this.sides(); this.say(''); return; }
    const W = this.panel.hp * P.HP; this.gearX = W + GAP; const all = this.edit ? W : this.gearX + P.GEAR_HP * P.HP; this.vb = [-EDGE, -EDGE, all + 2 * EDGE, P.TALL + 2 * EDGE]; let o = `<g id="pnlBody">${P.panelBody(d)}</g>`;
    if (this.edit) o += [...this.sel].map(i => this.item(i)).map(i => { const [w, h] = P.extent(i); return `<rect class="selbox" x="${i.x - w - 1.5}" y="${i.y - h - 1.5}" width="${2 * w + 3}" height="${2 * h + 3}" rx="1"/>`; }).join('') + (this.guide ?? []).map(g => `<line class="guide" ${g}/>`).join('');
    else { this.at = P.plugs(d, this.gearX); o += `<g transform="translate(${this.gearX} 0)">${P.gearBody(d)}</g><g id="cables" pointer-events="none">${(d.patch ?? []).map(w => P.cableSvg(w, this.at)).join('')}</g><path id="loose" fill="none" stroke-width="1.7" stroke-linecap="round" pointer-events="none"/>`; }
    this.box.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${this.vb.join(' ')}" class="${this.edit ? 'editing' : 'playing'}" role="group" aria-label="Front panel">${o}</svg>`; this.svg = this.box.firstElementChild; this.size();
    if (!this.edit) for (const g of this.svg.querySelectorAll('.k-knob,.k-gear')) { const k = this.knobAt(g); g.setAttribute('tabindex', 0); g.setAttribute('role', 'slider'); g.setAttribute('aria-label', k.name); g.setAttribute('aria-valuetext', k.text()); g.setAttribute('aria-valuemin', 0); g.setAttribute('aria-valuemax', 100); g.setAttribute('aria-valuenow', Math.round(k.get() * 100)); }
    if (!this.edit) for (const g of this.svg.querySelectorAll('.k-switch,.k-rotary,.k-button')) { g.setAttribute('tabindex', 0); g.setAttribute('role', 'button'); g.setAttribute('aria-label', this.nameOf(this.item(g.dataset.id))); }
    this.sides(); this.live(); if (Date.now() > this.msgUntil) this.idle();
  }
  empty() { const { el } = this.h, n = P.candidates(this.doc, false).filter(c => c.main).length; return el('div', { className: 'none' }, el('h2', {}, 'No front panel yet'), el('p', {}, n ? `This circuit has ${n} knob${n > 1 ? 's, switches, lights and jacks' : ' or control'} that can go on a panel. Lay them out automatically, then move things where you like.` : 'Add knobs, switches, LEDs or jacks on the bench and they can go on a panel. The jack is under Controls.'), el('div', { className: 'row' }, el('button', { className: 'go', onclick: () => { this.doc.panel = P.autoPanel(this.doc); this.ed.commitLook(); this.fitted = true; this.fit(); } }, n ? 'Make a panel' : 'Start with an empty panel'))); }
  size() { if (!this.svg) return; this.svg.setAttribute('width', this.vb[2] * this.zoom * 4); this.svg.setAttribute('height', this.vb[3] * this.zoom * 4); $('pPct').textContent = Math.round(this.zoom * 100) + '%'; }
  fit() { if (!this.vb || !this.panel) return; const b = this.box; this.zoom = Math.max(0.15, Math.min(3, (b.clientWidth - 4) / this.vb[2] / 4, (b.clientHeight - 4) / this.vb[3] / 4)); this.fitted = true; this.size(); }
  setZoom(z) { const b = this.box, k = Math.max(0.15, Math.min(6, z)) / this.zoom, x = (b.scrollLeft + b.clientWidth / 2) * k, y = (b.scrollTop + b.clientHeight / 2) * k; this.zoom *= k; this.fitted = false; this.size(); b.scrollLeft = x - b.clientWidth / 2; b.scrollTop = y - b.clientHeight / 2; }
  say(t, hold) { $('pHint').textContent = t; this.msgUntil = hold ? Date.now() + 4500 : 0; if (hold) { clearTimeout(this.mt); this.mt = setTimeout(() => this.idle(), 4500); } }
  idle() { this.msgUntil = 0; this.say(!this.panel ? '' : this.edit ? EDIT_HELP : this.h.isOn() ? PLAY_HELP : 'The power is off. Press Power at the top left to hear and use the panel.'); }
  /** lamps, meters and buttons follow the simulator */
  live() {
    if (!this.on || this.edit || !this.svg || !this.panel) return; for (const i of this.panel.items) {
      if (i.kind !== 'led' && i.kind !== 'meter') continue; const g = this.g(i.id); if (!g) continue; if (i.kind === 'meter') { g.querySelector('.num').textContent = this.h.isOn() ? this.rd.readings[i.part] ?? '----' : ''; continue; }
      const a = this.h.isOn() ? Math.min(1, Math.pow(Math.max(0, this.rd.light[i.part] ?? 0) / 0.015, 0.45)) : 0; if (Math.abs((g._a ?? 0) - a) < 0.01) continue; g._a = a; g.querySelector('.lamp').setAttribute('opacity', a.toFixed(2)); g.querySelector('.halo').setAttribute('opacity', (a * 0.28).toFixed(2)); }
  }
  g(id) { return this.svg?.querySelector(`[data-id="${CSS.escape(id)}"]`); }
  /** a part's setting changed here or on the bench */
  sync(p) { if (!this.on || !this.svg || !this.panel) return; for (const i of this.panel.items) if (i.part === p.id) { const g = this.g(i.id); if (!g) continue; if (i.kind === 'knob') { const s = P.knobSpec(p.type); g.querySelector('.ptr').setAttribute('transform', `rotate(${P.turnAngle(P.toTurn(s, +fullParams(p)[s.k])).toFixed(1)})`); const k = this.knobAt(g); g.setAttribute('aria-valuetext', k.text()); g.setAttribute('aria-valuenow', Math.round(k.get() * 100)); } else if (i.kind !== 'meter') return this.render(); } }

  // ---------- using it
  nameOf(i) { const p = this.ed.part(i.part); return i.label || p?.ref || PARTS[p?.type]?.name || 'Control'; }
  knobAt(t) {
    const g = t?.closest?.('.k-knob,.k-gear'); if (!g) return null;
    if (g.dataset.gear) { const s = P.GEAR_KNOBS.find(k => k.k === g.dataset.gear), v = () => ({ ...BENCH, ...this.doc.bench })[s.k]; return { name: 'Test gear ' + s.label.toLowerCase(), get: () => P.toTurn(s, v()), text: () => s.show(v()), set: z => { const n = P.fromTurn(s, Math.max(0, Math.min(1, z))); this.doc.bench = { ...this.doc.bench, [s.k]: n }; this.h.bench({ [s.k]: n }); g.querySelector('.ptr').setAttribute('transform', `rotate(${P.turnAngle(P.toTurn(s, n)).toFixed(1)})`); g.querySelector('.num').textContent = s.show(n); g.setAttribute('aria-valuetext', s.show(n)); g.setAttribute('aria-valuenow', Math.round(P.toTurn(s, n) * 100)); this.note(s.label, s.show(n)); }, done: () => this.ed.commitLook(true) }; }
    const i = this.item(g.dataset.id), part = () => this.ed.part(i.part), s = P.knobSpec(part().type), v = () => +fullParams(part())[s.k], text = () => s.k === 'f' ? fmt(v(), 'Hz') : s.k === 'v' || s.k === 'amp' ? fmt(v(), 'V') : Math.round(v() * 100) + '%';
    return { name: this.nameOf(i), get: () => P.toTurn(s, v()), text, set: z => { const p = part(); p.p[s.k] = P.fromTurn(s, Math.max(0, Math.min(1, z))); this.ed.h.param(p, true); this.note(this.nameOf(i), text()); }, done: () => part() && this.ed.commitParam(part()) };
  }
  note(name, v) { this.last = [name, v]; const e = $('pLast'); if (e) { e.firstElementChild.textContent = name; e.lastElementChild.textContent = v; } else this.sides(); }
  flip(i, back) { const p = this.ed.part(i.part), d = PARTS[p.type], q = fullParams(p); p.p[d.click] = i.kind === 'rotary' && back ? (+q.on <= 1 ? +q.ways : +q.on - 1) : d.next ? d.next(q) : +q[d.click] ? 0 : 1; this.ed.commitParam(p); this.note(this.nameOf(i), d.params.find(a => a.k === d.click)?.opts?.find(o => String(o[0]) === String(p.p[d.click]))?.[1] ?? (+p.p[d.click] ? 'On' : 'Off')); }
  press(i, on) { if (on) { this.held = i.part; } else this.held = null; this.g(i.id)?.querySelector('.cap').setAttribute('r', on ? 2.7 : 3.2); this.ed.h.hold(i.part, on); }
  dir(e) { if (e[0] === '@') return GEAR[e].dir; const p = this.ed.part(plugOf(e)[0]); return p ? P.dirOf(p) : 'in'; }
  plugName(e) { if (e[0] === '@') return 'gear ' + GEAR[e].name; const [id, pin] = plugOf(e), i = this.panel?.items.find(i => i.kind === 'jack' && i.part === id && i.pin === pin); return i ? this.nameOf(i) : this.ed.part(id)?.ref ?? 'Jack'; }
  plug(a, b, color) {
    if (a === b) return; if (this.dir(a) === 'out' && this.dir(b) === 'out') { this.say('Those are both outputs. Plug one end into an input.', true); return; }
    const l = this.doc.patch ??= []; if (l.some(w => (w.a === a && w.b === b) || (w.a === b && w.b === a))) return; l.push({ id: P.newId(), a, b, color: color ?? P.CABLES[(this.nc = (this.nc ?? l.length - 1) + 1) % P.CABLES.length] }); this.h.startAudio(); this.ed.commit();
  }
  unplug(f) { const l = this.doc.patch ?? [], k = l.filter(w => !f(w)); if (k.length !== l.length) { this.doc.patch = k; this.ed.commit(); } }
  loose(from, to, color) { const e = this.svg?.querySelector('#loose'); if (!e) return; if (!from) { e.removeAttribute('d'); return; } e.setAttribute('stroke', color); e.setAttribute('d', P.cablePath(from, to)); }

  // ---------- pointer
  mm(e) { const m = this.svg.getScreenCTM().inverse(), q = new DOMPoint(e.clientX, e.clientY).matrixTransform(m); return [q.x, q.y]; }
  cancel() { const D = this.drag; this.drag = null; this.guide = null; if (D?.t === 'press') this.press(D.i, false); if (D?.t === 'knob') D.k.done(); if (D?.t === 'move' && D.moved) this.ed.commitLook(); if (D?.t === 'cable' && D.off) this.render(); this.loose(); }
  down(e) {
    if (e.button || !this.panel) return; const g = e.target.closest('.it'), at = this.mm(e); this.h.startAudio(); this.box.focus({ preventScroll: true });
    if (this.edit) {
      const id = g?.dataset.id; if (!id) { if (!e.shiftKey) this.sel.clear(); this.drag = e.target.closest('svg') ? { t: 'box', at } : null; this.render(); return; }
      if (e.shiftKey) { this.sel.has(id) ? this.sel.delete(id) : this.sel.add(id); } else if (!this.sel.has(id)) this.sel = new Set([id]); this.box.setPointerCapture(e.pointerId); this.drag = { t: 'move', at, from: new Map([...this.sel].map(i => [i, [this.item(i).x, this.item(i).y]])) }; this.render(); return;
    }
    if (!g) return; this.box.setPointerCapture(e.pointerId); const k = this.knobAt(g), i = this.item(g.dataset.id);
    if (g.dataset.plug) { // an input holds one cable, so dragging from it moves that cable
      const a = g.dataset.plug, held = this.drag?.t === 'cable' ? this.drag : null; if (held) { this.drag = null; this.loose(); if (held.a !== a) { this.plug(held.a, a, held.color); return; } return; }
      const w = this.dir(a) === 'in' && (this.doc.patch ?? []).findLast(w => w.a === a || w.b === a); this.drag = w ? { t: 'cable', a: w.a === a ? w.b : w.a, was: w, color: w.color, sx: e.clientX, sy: e.clientY } : { t: 'cable', a, color: P.CABLES[((this.nc ?? (this.doc.patch?.length ?? 0) - 1) + 1) % P.CABLES.length], sx: e.clientX, sy: e.clientY };
    } else { if (this.drag?.t === 'cable') { this.drag = null; this.loose(); } if (k) { this.drag = { t: 'knob', k, y: e.clientY, z: k.get() }; g.focus({ preventScroll: true }); } else if (i?.kind === 'switch' || i?.kind === 'rotary') this.flip(i, at[0] < i.x); else if (i?.kind === 'button') { this.press(i, true); this.drag = { t: 'press', i }; } }
  }
  move(e) {
    const D = this.drag; if (!D) return this.hover(e); const at = this.svg && this.mm(e);
    if (D.t === 'knob') { const dy = D.y - e.clientY; D.y = e.clientY; D.z = Math.max(0, Math.min(1, D.z + dy * (e.shiftKey ? 0.0008 : 0.006))); D.k.set(D.z); }
    else if (D.t === 'cable') { if (!D.far && Math.hypot(e.clientX - D.sx, e.clientY - D.sy) < 5) return; D.far = true; if (D.was && !D.off) { D.off = true; this.svg.querySelector(`[data-cable="${CSS.escape(D.was.id)}"]`)?.remove(); } if (this.at.get(D.a)) this.loose(this.at.get(D.a), at, D.color); this.hover(e); }
    else if (D.t === 'move') {
      const d = [at[0] - D.at[0], at[1] - D.at[1]]; if (!D.moved && Math.hypot(...d) < 0.8) return; D.moved = true; const W = this.panel.hp * P.HP, lead = this.item([...D.from.keys()][0]), f = D.from.get(lead.id), st = e.altKey ? 0.1 : 0.5, sn = v => Math.round(v / st) * st; let x = sn(f[0] + d[0]), y = sn(f[1] + d[1]); this.guide = [];
      if (!e.altKey) { const o = this.panel.items.filter(i => !D.from.has(i.id)), near = (v, l) => l.filter(q => Math.abs(q - v) < 1.2).sort((a, b) => Math.abs(a - v) - Math.abs(b - v))[0], gx = near(x, [W / 2, ...o.map(i => i.x)]), gy = near(y, o.map(i => i.y)); if (gx !== undefined) { x = gx; this.guide.push(`x1="${x}" x2="${x}" y1="0" y2="${P.TALL}"`); } if (gy !== undefined) { y = gy; this.guide.push(`y1="${y}" y2="${y}" x1="0" x2="${W}"`); } }
      const dx = x - f[0], dy = y - f[1]; for (const [id, q] of D.from) { const i = this.item(id); i.x = +Math.max(0, Math.min(W, q[0] + dx)).toFixed(2); i.y = +Math.max(0, Math.min(P.TALL, q[1] + dy)).toFixed(2); } this.render();
    }
  }
  up(e) {
    const D = this.drag; if (!D) return; if (D.t === 'cable') { const t = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-plug]')?.dataset.plug;
      if (!D.far) { if (D.was) this.drag = null; else { this.loose(this.at.get(D.a), this.mm(e), D.color); this.say('Now click the jack to plug into. Esc cancels.'); } return; }
      this.drag = null; this.loose(); const w = D.was, back = w && t && (t === w.a || t === w.b) && t !== D.a; if (w && !back) { const l = this.doc.patch.filter(q => q !== w && q.id !== w.id); this.doc.patch = l; if (t && t !== D.a && !(this.dir(t) === 'out' && this.dir(D.a) === 'out')) l.push({ id: P.newId(), a: D.a, b: t, color: w.color }); this.ed.commit(); } else if (t && !w) this.plug(D.a, t, D.color); else this.render(); if (this.msgUntil < Date.now()) this.idle(); return; }
    if (D.t === 'box') { this.drag = null; const at = this.mm(e), lo = [0, 1].map(k => Math.min(D.at[k], at[k])), hi = [0, 1].map(k => Math.max(D.at[k], at[k])); if (hi[0] - lo[0] > 2 || hi[1] - lo[1] > 2) { for (const i of this.panel.items) if (i.x >= lo[0] && i.x <= hi[0] && i.y >= lo[1] && i.y <= hi[1]) this.sel.add(i.id); this.render(); } return; }
    this.cancel(); if (this.edit) this.render();
  }
  hover(e) {
    if (this.edit || !this.panel) return this.ed.h.tip(null); const g = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.it'); if (!g || this.box.contains(g) === false) return this.ed.h.tip(null); const plug = g.dataset.plug, k = this.knobAt(g);
    if (plug) { const p = plugOf(plug); return this.ed.h.tip({ title: p ? this.plugName(plug) + (this.dir(plug) === 'out' ? ' (output)' : ' (input)') : `${GEAR[plug].name}: ${GEAR[plug].tip}`, net: p ? this.ed.ui.nets.pins.get(p[0])?.[p[1]] ?? -1 : -1 }, e.clientX, e.clientY); }
    this.ed.h.tip(k ? { title: `${k.name}: ${k.text()}`, net: -1 } : null, e.clientX, e.clientY);
  }
  /** returns true when the key was used */
  key(e, k) {
    if (k === 'escape') { this.cancel(); this.sel.clear(); this.render(); this.idle(); return true; } if (k === '+' || k === '=') { this.setZoom(this.zoom * 1.25); return true; } if (k === '-' || k === '_') { this.setZoom(this.zoom / 1.25); return true; } if (k === 'f') { this.fit(); return true; }
    const ar = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[k];
    if (!this.edit) { const g = document.activeElement?.closest?.('.it'); if (!g) return false; const i = this.item(g.dataset.id), n = this.knobAt(g); if (ar && n) { n.set(n.get() + (ar[0] - ar[1]) * (e.shiftKey ? 0.004 : 0.02)); n.done(); return true; } if (ar && i?.kind === 'rotary') { const id = i.id; this.flip(i, ar[0] - ar[1] < 0); this.g(id)?.focus(); return true; } if ((k === ' ' || k === 'enter') && i) { if (i.kind === 'button') { if (!e.repeat) { this.press(i, true); addEventListener('keyup', () => this.press(i, false), { once: true }); } } else if (!n) { const id = i.id; this.flip(i); this.g(id)?.focus(); } return true; } return false; }
    if (ar && this.sel.size) { const s = e.shiftKey ? 5 : 0.5; for (const id of this.sel) { const i = this.item(id); i.x = Math.max(0, Math.min(this.panel.hp * P.HP, i.x + ar[0] * s)); i.y = Math.max(0, Math.min(P.TALL, i.y + ar[1] * s)); } this.ed.commitLook(); return true; } if (k === 'delete' || k === 'backspace') { this.remove(); return true; } return false;
  }

  // ---------- editing
  remove() { if (!this.sel.size) return; this.panel.items = this.panel.items.filter(i => !this.sel.has(i.id)); const has = new Set(this.panel.items.filter(i => i.kind === 'jack').map(i => `${i.part}:${i.pin}`)), n = this.doc.patch?.length; if (n) this.doc.patch = this.doc.patch.filter(w => [w.a, w.b].every(e => e[0] === '@' || has.has(e))); this.sel.clear(); this.doc.patch?.length !== n ? this.ed.commit() : this.ed.commitLook(); }
  spot(it) { const W = this.panel.hp * P.HP, [w, h] = P.extent(it), clear = (x, y) => this.panel.items.every(i => { const [a, b] = P.extent(i); return i.kind === 'box' || Math.abs(i.x - x) > a + w + 1 || Math.abs(i.y - y) > b + h + 5; }); for (let y = 16 + h; y < P.TALL - 8 - h; y += 3) for (let x = Math.min(W / 2, w + 2); x <= Math.max(W / 2, W - w - 2); x += 3) if (clear(x, y)) return [Math.round(x), Math.round(y)]; return [Math.round(W / 2), 64]; }
  add(...l) { for (const c of l) { const i = c.id ? c : P.makeItem(c, 0, 0); [i.x, i.y] = this.spot(i); this.panel.items.push(i); if (l.length === 1) this.sel = new Set([i.id]); } this.ed.commitLook(); }
  arrange(what) { const l = [...this.sel].map(i => this.item(i)), ax = what === 'col' || what === 'spreadx' ? 'x' : 'y'; if (what === 'row' || what === 'col') { const m = Math.round(l.reduce((s, i) => s + i[ax], 0) / l.length * 2) / 2; for (const i of l) i[ax] = m; } else { l.sort((a, b) => a[ax] - b[ax]); const a = l[0][ax], b = l.at(-1)[ax]; l.forEach((i, k) => { i[ax] = +(a + (b - a) * k / (l.length - 1)).toFixed(2); }); } this.ed.commitLook(); }
  file(kind) { const name = (this.panel.title || this.doc.name || 'panel').replace(/[\\/:*?"<>|]/g, '-') + ' panel', s = P.panelSvg(this.doc); if (kind === 'svg') return download(new Blob([s], { type: 'image/svg+xml' }), name + '.svg'); const k = 12; svgPng(s, this.panel.hp * P.HP * k, P.TALL * k).then(b => download(b, name + '.png')).catch(e => this.say('Not saved: ' + e.message, true)); }

  // ---------- side columns
  sides() {
    const L = $('pnlParts'), R = $('pnlInsp'), { el } = this.h, f = document.activeElement, keep = L.contains(f) || R.contains(f) ? f.dataset?.f : null, top = L.scrollTop, open = L.querySelector('details')?.open; L.replaceChildren(); R.replaceChildren(); if (!this.panel) return; this.edit ? (this.listEdit(L, el, open), this.inspEdit(R, el)) : (this.listPlay(L, el), this.inspPlay(R, el)); L.scrollTop = top; if (keep) document.querySelector(`[data-f="${keep}"]`)?.focus();
  }
  listEdit(L, el, open) {
    const on = new Set(this.panel.items.map(P.itemKey)), c = P.candidates(this.doc).filter(c => !on.has(P.itemKey(c))), main = c.filter(i => i.main), rest = c.filter(i => !i.main), WHAT = { knob: 'knob', jack: 'jack', led: 'light', switch: 'switch', rotary: 'rotary switch', button: 'button', meter: 'readout', speaker: 'speaker', part: 'plate' };
    const row = i => el('button', { className: 'add', onclick: () => this.add(i) }, el('b', {}, i.label || i.who), el('small', {}, `${i.who} · ${WHAT[i.kind]}`));
    L.append(el('h3', {}, 'Not on the panel yet')); if (main.length > 1) L.append(el('button', { className: 'go', onclick: () => this.add(...main) }, `Add all ${main.length}`)); L.append(...(main.length ? main.map(row) : [el('p', {}, 'Every control, light and jack is on the panel.')]));
    if (rest.length) L.append(el('details', { open: !!open }, el('summary', {}, `Other parts (${rest.length})`), ...rest.map(row))); L.append(el('h3', {}, 'Decoration'), el('div', { className: 'row' }, el('button', { onclick: () => this.add({ id: P.newId(), kind: 'text', text: 'Text', size: 'm' }) }, 'Add text'), el('button', { onclick: () => this.add({ id: P.newId(), kind: 'box', w: 30, h: 30 }) }, 'Add outline')));
  }
  listPlay(L, el) {
    const l = this.doc.patch ?? []; L.append(el('h3', {}, 'Cables')); if (!l.length) L.append(el('p', {}, 'None yet. Drag from any jack to another.')); for (const w of l) L.append(el('div', { className: 'cable' }, el('i', { style: 'background:' + w.color }), el('span', {}, (this.dir(w.a) === 'in' && this.dir(w.b) === 'out' ? [w.b, w.a] : [w.a, w.b]).map(q => this.plugName(q)).join(' → ')), el('button', { onclick: () => this.unplug(q => q.id === w.id), 'aria-label': `Unplug ${this.plugName(w.a)} from ${this.plugName(w.b)}` }, 'Unplug'))); if (l.length > 1) L.append(el('button', { onclick: () => this.unplug(() => true) }, 'Unplug everything'));
  }
  inspPlay(R, el) {
    R.append(el('h2', {}, this.panel.title || 'Front panel')); const [a, b] = this.last ?? ['', '']; R.append(el('div', { id: 'pLast' }, el('span', {}, a), el('b', {}, b)));
    R.append(el('h3', {}, 'Test gear'), el('p', {}, 'The module beside your panel stands in for the rest of a rack. It is not part of your circuit.'), el('table', {}, ...Object.values(GEAR).map(g => el('tr', {}, el('td', {}, g.name), el('td', { className: 'tx' }, g.tip)))));
  }
  inspEdit(R, el) {
    const l = [...this.sel].map(i => this.item(i)), done = () => this.ed.commitLook(), text = (label, v, set, f, num) => el('label', { className: 'f' }, el('span', {}, label), el('input', { type: 'text', value: v, 'data-f': f, onchange: e => { const n = num ? parseFloat(e.target.value) : e.target.value; if (num && !Number.isFinite(n)) { e.target.value = v; return; } set(n); done(); } }));
    const colors = (cur, set, list) => { const r = el('div', { className: 'row' }); for (const [c, n] of list) r.append(el('button', { className: 'sw', style: `background:${c}`, 'aria-pressed': cur === c, 'aria-label': n, title: n, onclick: () => { set(c); done(); } })); return r; };
    if (!l.length) { const q = this.panel; R.append(el('h2', {}, 'Panel'), text('Title', q.title, v => { q.title = v.slice(0, 40); }, 'title'), text(`Width in HP (${(q.hp * P.HP).toFixed(1)} mm)`, q.hp, v => { q.hp = Math.max(2, Math.min(168, Math.round(v))); for (const i of q.items) i.x = Math.min(i.x, q.hp * P.HP); }, 'hp', true), el('h3', {}, 'Colour'), colors(q.color, c => { q.color = c; }, P.COLORS));
      R.append(el('h3', {}, 'Layout'), el('div', { className: 'row' }, el('button', { title: 'Put every control and jack back in tidy rows', onclick: () => { const n = P.autoPanel(this.doc, { title: q.title, color: q.color, hp: 4 }); this.doc.panel = n; done(); this.fit(); } }, 'Arrange everything'), el('button', { onclick: () => { delete this.doc.panel; this.doc.patch = []; this.edit = false; this.ed.commit(); } }, 'Remove panel')), el('h3', {}, 'Save a picture'), el('div', { className: 'row' }, el('button', { onclick: () => this.file('svg') }, 'SVG, real size'), el('button', { onclick: () => this.file('png') }, 'PNG'))); return; }
    if (l.length === 1) { const i = l[0], p = this.ed.part(i.part); R.append(el('h2', {}, p ? this.nameOf(i) : i.kind === 'text' ? 'Text' : 'Outline')); if (p) R.append(el('p', {}, `${p.ref ?? ''} ${PARTS[p.type].name}`.trim())); if (i.kind === 'text') R.append(text('Text', i.text, v => { i.text = v.slice(0, 60); }, 'text')); else if (i.kind !== 'box') R.append(text('Label', i.label ?? '', v => { i.label = v.slice(0, 40); }, 'label'));
      if (p?.type === 'jack') { const s = el('select', { onchange: () => { this.h.setParam(p, 'dir', s.value); this.render(); } }, el('option', { value: 'in' }, 'Input'), el('option', { value: 'out' }, 'Output')); s.value = P.dirOf(p); R.append(el('label', { className: 'f' }, el('span', {}, 'Used as'), s)); }
      if (P.SIZES[i.kind]) { const s = el('select', { onchange: () => { i.size = s.value; done(); } }, ...P.SIZES[i.kind].map(([k, n]) => el('option', { value: k }, n))); s.value = i.size ?? 'm'; R.append(el('label', { className: 'f' }, el('span', {}, 'Size'), s)); }
      if (['knob', 'rotary', 'button', 'text', 'box'].includes(i.kind)) R.append(el('h3', {}, 'Colour'), colors(i.color, c => { i.color = c; }, [['#22262a', 'Charcoal'], ['#f3f1ea', 'White'], ['#d9443f', 'Red'], ['#f5b82e', 'Yellow'], ['#46a758', 'Green'], ['#3e8ef7', 'Blue'], ['#b065e0', 'Purple']]));
      if (i.kind === 'box') R.append(text('Width, mm', i.w, v => { i.w = Math.max(2, Math.min(850, v)); }, 'w', true), text('Height, mm', i.h, v => { i.h = Math.max(2, Math.min(P.TALL, v)); }, 'h', true)); R.append(text('From left, mm', i.x, v => { i.x = Math.max(0, Math.min(this.panel.hp * P.HP, v)); }, 'x', true), text('From top, mm', i.y, v => { i.y = Math.max(0, Math.min(P.TALL, v)); }, 'y', true));
    } else R.append(el('h2', {}, `${l.length} items selected`), el('h3', {}, 'Line up'), el('div', { className: 'row' }, ...[['row', 'In a row'], ['col', 'In a column'], ['spreadx', 'Space across'], ['spready', 'Space down']].map(([k, t]) => el('button', { onclick: () => this.arrange(k) }, t))));
    R.append(el('h3', {}, 'Actions'), el('div', { className: 'row' }, l.length === 1 && l[0].part ? el('button', { onclick: () => this.h.bench2(l[0].part) }, 'Show on bench') : null, el('button', { onclick: () => this.remove() }, 'Take off panel')));
  }
}
