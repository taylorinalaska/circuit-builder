// The Code screen: write the sketch of a board, run it, and talk to it over Serial.
import { PARTS } from '../parts/catalog.js';
import { fmt } from '../units.js';
import { compile, BUILTINS } from '../mcu/compile.js';
import { SKETCHES, STARTER } from '../mcu/sketches.js';

const $ = id => document.getElementById(id), esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const WORDS = new Set('void int long short char byte bool boolean float double unsigned signed const static volatile struct class enum typedef using public private protected virtual if else for while do switch case default break continue return true false HIGH LOW INPUT OUTPUT INPUT_PULLUP INPUT_PULLDOWN LED_BUILTIN String auto sizeof this nullptr NULL uint8_t int8_t uint16_t int16_t uint32_t int32_t uint64_t int64_t size_t IRAM_ATTR PROGMEM'.split(' ')), CALLS = new Set(BUILTINS);
const TOKEN = /(\/\/.*|\/\*[\s\S]*?(?:\*\/|$))|("(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?)|(^[ \t]*#.*)|(\b\d[\w.]*)|(\b[A-Za-z_]\w*)/gm;
/** colours a sketch for the layer behind the text box */
export const paint = s => { let o = '', i = 0; for (const m of s.matchAll(TOKEN)) { const k = m[1] ? 'c' : m[2] ? 's' : m[3] ? 'h' : m[4] ? 'n' : WORDS.has(m[5]) ? 'k' : CALLS.has(m[5]) ? 'fn' : ''; if (!k) continue; o += esc(s.slice(i, m.index)) + `<i class="${k}">${esc(m[0])}</i>`; i = m.index + m[0].length; } return o + esc(s.slice(i)) + '\n'; };

export class CodeView {
  /** hooks: el, send, isOn, power(on), place(type), bench(id) */
  constructor(ed, h) {
    Object.assign(this, { ed, h, on: false, id: null, logs: new Map(), errs: new Map(), ups: new Map(), pins: [] }); const t = this.t = $('cText');
    t.oninput = () => this.typed(); t.onscroll = () => this.scroll(); t.onkeydown = e => this.key(e); t.onblur = () => this.keep(); $('cRun').onclick = () => this.run(); $('cBoard').onchange = () => { this.keep(); this.id = $('cBoard').value; this.open(); };
    $('cClear').onclick = () => { this.logs.set(this.id, ''); this.log(); }; $('cSend').onsubmit = e => { e.preventDefault(); const v = $('cIn').value; if (!this.id) return; h.send('serial', { id: this.id, text: v + '\n' }); $('cIn').value = ''; }; $('cErr').onclick = () => { if (this.err) this.jump(this.err.line); };
  }
  boards() { return this.ed.doc.parts.filter(p => PARTS[p.type]?.board); }
  part() { return this.id && this.ed.part(this.id); }
  running(p) { return typeof p.p.code === 'string' ? p.p.code : STARTER; }
  show(on) { if (this.on && !on) this.keep(); this.on = on; if (on) this.render(); }
  /** a new circuit was opened */
  opened() { this.logs.clear(); this.errs.clear(); this.id = null; if (this.on) this.render(); }
  render() {
    if (!this.on) return; const l = this.boards(), { el } = this.h; if (!l.some(p => p.id === this.id)) this.id = (l.find(p => this.ed.ui.sel.has(p.id)) ?? l[0])?.id ?? null; $('cNone').hidden = !!l.length; $('cMain').hidden = !l.length; $('cBoard').replaceChildren(...l.map(p => el('option', { value: p.id }, `${p.ref} ${PARTS[p.type].name}`))); $('cBoard').value = this.id; $('cBoard').disabled = l.length < 2;
    if (!l.length) $('cNone').replaceChildren(el('h2', {}, 'No board in this circuit yet'), el('p', {}, 'Place a development board on the bench, then come back here to write its sketch. Or press Open for a finished example.'), el('div', { className: 'row' }, ...Object.values(PARTS).filter(p => p.board).map((p, i) => el('button', { className: i ? '' : 'go', onclick: () => this.h.place(p.id) }, p.name))));
    $('codeL').replaceChildren(el('h3', {}, 'Example sketches'), el('p', {}, 'Loading one replaces the text in the editor.'), ...SKETCHES.map(s => el('button', { className: 'add', disabled: !l.length, onclick: () => this.replace(s) }, el('b', {}, s.name), el('small', {}, s.text)))); this.open();
  }
  /** shows the chosen board */
  open() { const p = this.part(); if (!p) { $('codeR').replaceChildren(); return; } const s = p.p.draft ?? this.running(p); if (this.t.value !== s) { this.t.value = s; this.t.scrollTop = 0; } this.draw(); this.check(); this.log(); this.side(); this.live(); }
  draw() { $('cPaint').innerHTML = paint(this.t.value); const n = this.t.value.split('\n').length, bad = this.err?.line; $('cNums').innerHTML = Array.from({ length: n }, (_, i) => i + 1 === bad ? `<b>${i + 1}</b>` : i + 1).join('\n') + '\n '; this.scroll(); }
  scroll() { $('cPaint').style.transform = `translate(${-this.t.scrollLeft}px,${-this.t.scrollTop}px)`; $('cNums').style.transform = `translateY(${-this.t.scrollTop}px)`; }
  typed() { const p = this.part(); if (!p) return; const v = this.t.value; if (v === this.running(p)) delete p.p.draft; else p.p.draft = v; this.draw(); clearTimeout(this.ct); this.ct = setTimeout(() => this.check(), 450); this.state(); }
  keep() { this.ed.commitLook(true); }
  check() { const p = this.part(); if (!p) return; this.bad = null; try { compile(this.t.value, PARTS[p.type].board); } catch (e) { this.bad = { line: e.line ?? 1, msg: e.message }; } this.state(); }
  state() {
    const p = this.part(); if (!p) return; const b = PARTS[p.type].board, changed = p.p.draft !== undefined, run = !changed && this.errs.get(this.id), was = this.err; this.err = this.bad ?? run ?? null; $('cErr').hidden = !this.err; if (this.err) $('cErr').textContent = `Line ${this.err.line}: ${this.err.msg}`;
    $('cState').textContent = !this.h.isOn() ? 'Power is off. Run turns it on.' : changed ? 'Changed. Press Run to use it.' : this.err ? 'Stopped' : this.ups.get(this.id) === false ? `Not running: the board has no power${b.reset ? `, or its ${b.reset} pin is held low` : ''}.` : 'Running'; if (was?.line !== this.err?.line) this.draw();
  }
  run() { const p = this.part(); if (!p) return; this.check(); if (this.bad) return this.jump(this.bad.line); const same = p.p.draft === undefined; p.p.code = this.t.value; delete p.p.draft; this.errs.delete(this.id); this.logs.set(this.id, ''); this.log(); if (!this.h.isOn()) { this.ed.commitParam(p); this.h.power(true); } else if (same) this.h.send('restart', { id: p.id }); else this.ed.commitParam(p); this.state(); }
  replace(s) { const p = this.part(); if (!p) return; const old = this.t.value; if (old.trim() && old !== STARTER && !SKETCHES.some(q => q.code === old) && !confirm('Replace the sketch in the editor?')) return; this.t.value = s.code; this.t.scrollTop = 0; this.typed(); this.check(); this.keep(); }
  jump(n) { const l = this.t.value.split('\n'), a = l.slice(0, n - 1).join('\n').length + (n > 1 ? 1 : 0); this.t.focus(); this.t.setSelectionRange(a, a + (l[n - 1]?.length ?? 0)); this.t.scrollTop = Math.max(0, (n - 6) * 20); }
  put(s) { document.execCommand('insertText', false, s); }
  key(e) {
    const t = this.t, v = t.value, a = t.selectionStart, b = t.selectionEnd, start = v.lastIndexOf('\n', a - 1) + 1; if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); return this.run(); }
    const lines = f => { let end = v.indexOf('\n', Math.max(a, b - 1)); if (end < 0) end = v.length; const s = v.slice(start, end).split('\n').map(f).join('\n'); t.setSelectionRange(start, end); this.put(s); t.setSelectionRange(start, start + s.length); };
    if ((e.ctrlKey || e.metaKey) && e.key === '/') { e.preventDefault(); const all = v.slice(start, b).split('\n').every(l => /^\s*\/\//.test(l) || !l.trim()); return lines(l => all ? l.replace(/^(\s*)\/\/ ?/, '$1') : l.trim() ? l.replace(/^(\s*)/, '$1// ') : l); }
    if (e.key === 'Escape') { this.free = true; return; } if (e.key === 'Tab' && !this.free) { e.preventDefault(); if (e.shiftKey) lines(l => l.replace(/^ {1,2}/, '')); else if (v.slice(a, b).includes('\n')) lines(l => l ? '  ' + l : l); else this.put('  '); return; } this.free = false;
    if (e.key === 'Enter' && !e.ctrlKey) { e.preventDefault(); const l = v.slice(start, a), pad = /^\s*/.exec(l)[0], open = /[{(]\s*$/.test(l), close = open && /^\s*[})]/.test(v.slice(b)); this.put('\n' + pad + (open ? '  ' : '') + (close ? '\n' + pad : '')); if (close) { const k = t.selectionStart - pad.length - 1; t.setSelectionRange(k, k); } return; }
    if (e.key === '}' && a === b && /^\s+$/.test(v.slice(start, a))) { e.preventDefault(); t.setSelectionRange(Math.max(start, a - 2), a); this.put('}'); }
  }
  log() { const o = $('cOut'), s = this.logs.get(this.id) ?? '', end = o.scrollTop + o.clientHeight > o.scrollHeight - 30; o.textContent = s || (this.h.isOn() ? '' : 'What the sketch prints with Serial.print shows here.'); if (end) o.scrollTop = o.scrollHeight; }
  /** news from the simulator about every board */
  news(l) { for (const m of l) { if (this.ups.get(m.part) !== m.up) { this.ups.set(m.part, m.up); if (this.on && m.part === this.id) this.state(); } if (m.out) { const s = (this.logs.get(m.part) ?? '') + m.out.replace(/\r/g, ''); this.logs.set(m.part, s.length > 3e4 ? s.slice(-2e4) : s); if (this.on && m.part === this.id) this.log(); } const e = this.errs.get(m.part); if (m.err?.msg !== e?.msg || m.err?.line !== e?.line) { if (m.err) this.errs.set(m.part, m.err); else this.errs.delete(m.part); if (this.on && m.part === this.id) this.state(); } } if (this.on) this.live(); }
  power(on) { if (on) { this.logs.clear(); this.errs.clear(); this.ups.clear(); } if (this.on) { this.state(); this.log(); } }
  side() { const p = this.part(), d = PARTS[p.type], { el } = this.h, t = el('table'); this.pins = []; d.pins.forEach((n, i) => { const c = el('td', {}, '–'); t.append(el('tr', {}, el('td', {}, n.n), c)); this.pins.push([i, c]); }); $('codeR').replaceChildren(el('h2', {}, d.name), el('p', {}, d.board.note), el('button', { onclick: () => this.h.bench(p.id) }, 'Show on bench'), el('h3', {}, 'Pins now'), t); }
  live() { const n = this.ed.ui.nets?.pins.get(this.id), v = this.h.live(); for (const [i, c] of this.pins) { const s = v.avg && n ? fmt(v.avg[n[i]], 'V') : '–'; if (c.textContent !== s) c.textContent = s; } }
}
