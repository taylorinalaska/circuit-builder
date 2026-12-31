import { PARTS, CATS, chColors } from '../parts/catalog.js';
import { fullParams, isBoard } from '../netlist.js';
import { parseValue, fmt, short, noteName } from '../units.js';
import { EXAMPLES, GROUPS } from '../examples.js';
import { Renderer } from './draw.js';
import { Editor } from './editor.js';
import { Scope } from './scope.js';
import { showDiagram } from './diagramview.js';
import { hosted, browser, server } from '../store.js';

const $ = id => document.getElementById(id), el = (t, a = {}, ...c) => { const e = document.createElement(t); for (const k in a) k.startsWith('on') ? e[k] = a[k] : k in e && k !== 'list' ? e[k] = a[k] : e.setAttribute(k, a[k]); e.append(...c.filter(x => x != null)); return e; };
const worker = new Worker('js/worker.js', { type: 'module' }), send = (type, o = {}, t = []) => worker.postMessage({ type, ...o }, t);
const rd = new Renderer($('cv')), scope = new Scope($('scope')); let powered = false, live = {}, dirty = true, warnings = [], dockTab = 'scope', ctx = null, gain = null, recording = false, savedName = null, beep = null;
const redraw = () => { dirty = true; };

const ed = new Editor($('cv'), rd, {
  redraw, mode: () => { $('bWire').setAttribute('aria-pressed', !!ed?.wireMode); markPalette(); },
  changed: keep => { send('load', { doc: ed.doc, powered, keep }); scope.setActive(ed.doc.parts.filter(p => p.type === 'probe').map(p => fullParams(p).ch - 1)); scopeControls(); autosave(); redraw(); if (!ed.ui.sel.size) inspector(); $('bUndo').disabled = !ed.undoS.length; $('bRedo').disabled = !ed.redoS.length; },
  param: (p, quick) => { send('param', { id: p.id, p: p.p, full: fullParams(p) }); if (!quick) { autosave(); $('bUndo').disabled = !ed.undoS.length; if (p.type === 'probe') { scope.setActive(ed.doc.parts.filter(q => q.type === 'probe').map(q => fullParams(q).ch - 1)); scopeControls(); } } syncInspector(p); redraw(); },
  select: () => { const id = ed.ui.sel.size === 1 ? [...ed.ui.sel][0] : null; send('select', { id }); inspector(); }, hold: (id, on) => { send('hold', { id, on }); startAudio(); redraw(); },
  tip: (t, x, y) => { tip = t; tipAt = [x, y]; showTip(); } });
let tip = null, tipAt = [0, 0];
function showTip() {
  const e = $('tip'); if (!tip) { e.hidden = true; return; } e.replaceChildren(); if (tip.title) e.append(el('div', {}, tip.title));
  if (tip.net >= 0 && live.avg && tip.net < live.avg.length) { const a = live.avg[tip.net], mn = live.min[tip.net], mx = live.max[tip.net]; e.append(el('b', {}, tip.net === 0 ? '0 V (ground)' : fmt(a, 'V'))); if (mx - mn > 0.01) e.append(el('br'), el('small', {}, `swings ${fmt(mn, 'V')} to ${fmt(mx, 'V')}`)); }
  e.hidden = !e.childNodes.length; e.style.left = Math.min(innerWidth - 290, tipAt[0] + 16) + 'px'; e.style.top = tipAt[1] + 18 + 'px';
}

// ---- parts list
const palBtns = new Map();
function palette() {
  const q = $('search').value.trim().toLowerCase(), box = $('list'); if (!palette.done) { for (const c of CATS) { const d = el('details', { open: ['Boards', 'Power', 'Test gear', 'Passive', 'Controls'].includes(c) }, el('summary', {}, c)); for (const p of Object.values(PARTS).filter(p => p.cat === c)) { const cv = el('canvas'); rd.icon(p.id, cv); const b = el('button', { className: 'pt', title: p.desc ?? '', onclick: () => { startAudio(); ed.beginPlace(p.id); $('cv').focus(); hint(); } }, cv, p.name, p.key ? el('kbd', {}, p.key) : null); palBtns.set(p.id, b); d.append(b); } box.append(d); } palette.done = true; palette.open = [...box.children].map(d => d.open); }
  if (q && !palette.q) palette.open = [...box.children].map(d => d.open); [...box.children].forEach((d, i) => { let n = 0; for (const b of d.querySelectorAll('.pt')) { const id = [...palBtns].find(x => x[1] === b)[0], p = PARTS[id], ok = !q || (p.name + ' ' + id + ' ' + p.cat + ' ' + (p.desc ?? '')).toLowerCase().includes(q); b.hidden = !ok; n += ok; } d.hidden = !n; d.open = q ? true : palette.open[i]; }); palette.q = q;
}
function markPalette() { const t = ed?.ui.ghost?.type; for (const [id, b] of palBtns) b.classList.toggle('on', id === t); hint(); }
$('search').oninput = palette; $('search').onkeydown = e => { if (e.key === 'Enter') { const b = [...palBtns.values()].find(b => !b.hidden && !b.parentElement.hidden); b?.click(); } if (e.key === 'Escape') { $('search').value = ''; palette(); $('cv').focus(); } };
function hint() { const u = ed?.ui, h = $("hint"), t = !u ? '' : u.ghost ? (PARTS[u.ghost.type].free && !PARTS[u.ghost.type].body ? 'Drag from one hole to another to place it, or click. R rotates. Hold Shift to place several. Esc cancels.' : 'Click to place. R rotates. Hold Shift to place several. Esc cancels.') : u.wire ? 'Click a pin or hole to finish. Click empty space to add a corner. Space flips the corner. Esc cancels.' : ed.wireMode ? 'Click where the wire should start.' : !ed.doc.parts.length ? 'Choose a part on the left, or press Open to try an example.' : ''; if (h.textContent !== t) h.textContent = t; }

// ---- inspector
const E12 = [1, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3, 3.9, 4.7, 5.6, 6.8, 8.2, 10]; let fields = [], liveRows = [];
const stepE12 = (v, d) => { const e = Math.floor(Math.log10(v) + 1e-9), m = v / 10 ** e; if (d > 0) return +((E12.find(x => x > m * 1.001) ?? 10) * 10 ** e).toPrecision(3); const l = E12.filter(x => x < m * 0.999); return +(l.length ? l.at(-1) * 10 ** e : 8.2 * 10 ** (e - 1)).toPrecision(3); };
function setParam(p, k, v) { p = ed.part(p.id); if (!p) return; p.p[k] = v; (ed.last ??= {})[p.type] = ['r', 'c', 'l', 'v', 'color'].includes(k) ? { ...(ed.last[p.type] ?? {}), [k]: v } : ed.last[p.type]; ed.commitParam(p); }
function syncInspector(p) { for (const f of fields) if (f.id === p.id) f.sync(fullParams(p)); }
function inspector() {
  const box = $('insp'); box.replaceChildren(); fields = []; liveRows = []; const sel = [...ed.ui.sel], p = sel.length === 1 ? ed.part(sel[0]) : null;
  if (!sel.length) return summary(box);
  const acts = el('div', { className: 'row' }, el('button', { onclick: () => ed.rotate() }, 'Rotate'), el('button', { onclick: () => ed.duplicate() }, 'Duplicate'), el('button', { onclick: () => ed.remove() }, 'Delete'));
  if (!p) { const w = sel.length === 1 && ed.item(sel[0]); box.append(el('h2', {}, w ? 'Wire' : `${sel.length} items selected`)); if (w) { const r = el('div', { className: 'row' }); for (const c of ['#d9443f', '#2b2f36', '#4ea8f2', '#f2c14e', '#6ccf7a', '#e8743b', '#c58bf2', '#f28bb4', '#e6e6e6']) r.append(el('button', { style: `background:${c};width:26px;height:26px;padding:0`, 'aria-label': 'Wire colour ' + c, onclick: () => { ed.item(w.id).color = c; ed.commit(); redraw(); } })); box.append(el('h3', {}, 'Colour'), r, el('h3', {}, 'Voltage'), liveVal(() => { const n = ed.ui.nets.wires.get(w.id); return live.avg ? fmt(live.avg[n], 'V') : '–'; })); } box.append(el('h3', {}, 'Actions'), acts); return; }
  const d = PARTS[p.type]; box.append(el('h2', {}, d.name)); if (p.ref) box.append(el('p', { style: 'margin:0' }, p.ref)); if (d.desc) box.append(el('p', {}, d.desc));
  for (const a of d.params) {
    const v = fullParams(p)[a.k], f = el('label', { className: 'f' }, el('span', {}, a.label)); let inp, sync;
    if (a.type === 'select') { inp = el('select', { onchange: () => { const o = a.opts.find(o => String(o[0]) === inp.value); setParam(p, a.k, o[0]); } }); for (const [k, t] of a.opts) inp.append(el('option', { value: k }, t)); sync = q => { inp.value = String(q[a.k]); }; f.append(inp); }
    else if (a.type === 'range') { inp = el('input', { type: 'range', min: a.min, max: a.max, step: a.step }); const t = el('input', { type: 'text' }); inp.oninput = () => { const q = ed.part(p.id); q.p[a.k] = +inp.value; ed.h.param(q, true); }; inp.onchange = () => ed.commitParam(ed.part(p.id)); t.onchange = () => { const n = parseFloat(t.value); if (Number.isFinite(n)) setParam(p, a.k, Math.max(a.min, Math.min(a.max, n))); sync(fullParams(ed.part(p.id))); }; sync = q => { inp.value = q[a.k]; if (document.activeElement !== t) t.value = +(+q[a.k]).toFixed(3); }; f.append(el('div', {}, inp, t)); }
    else if (a.type === 'text') { inp = el('input', { type: 'text', oninput: () => { ed.part(p.id).p[a.k] = inp.value; redraw(); }, onchange: () => { ed.commit(); } }); sync = q => { if (document.activeElement !== inp) inp.value = q[a.k]; }; f.append(inp); }
    else { inp = el('input', { type: 'text', className: 'v', spellcheck: false }); const set = n => { const ok = Number.isFinite(n) && (a.unit === 'V' || n > 0) && (a.max === undefined || n <= a.max); inp.classList.toggle('bad', !ok); if (ok) setParam(p, a.k, n); }; inp.onchange = () => { set(parseValue(inp.value)); if (!inp.classList.contains('bad')) sync(fullParams(ed.part(p.id))); }; sync = q => { inp.value = fmt(q[a.k], a.unit, 4); inp.classList.remove('bad'); }; const cur = () => fullParams(ed.part(p.id))[a.k]; f.append(el('div', {}, inp, a.unit === 'V' ? null : el('button', { title: 'Next standard value down', onclick: e => { e.preventDefault(); set(stepE12(cur(), -1)); } }, '−'), a.unit === 'V' ? null : el('button', { title: 'Next standard value up', onclick: e => { e.preventDefault(); set(stepE12(cur(), 1)); } }, '+')));
      if (a.log) { const [lo, hi] = a.log, s = el('input', { type: 'range', min: 0, max: 1, step: 0.001, oninput: () => { const q = ed.part(p.id); q.p[a.k] = +(lo * (hi / lo) ** s.value).toPrecision(4); ed.h.param(q, true); }, onchange: () => ed.commitParam(ed.part(p.id)) }); const s0 = sync; sync = q => { s0(q); s.value = Math.log(q[a.k] / lo) / Math.log(hi / lo); }; f.append(s); } }
    sync(fullParams(p)); fields.push({ id: p.id, sync }); box.append(f);
  }
  if (d.file) box.append(el('label', { className: 'f' }, el('span', {}, 'Sound file'), el('input', { type: 'file', accept: 'audio/*', onchange: async e => { const f = e.target.files[0]; if (!f) return; try { startAudio(); const b = await ctx.decodeAudioData(await f.arrayBuffer()), m = new Float32Array(b.length); for (let c = 0; c < b.numberOfChannels; c++) { const s = b.getChannelData(c); for (let i = 0; i < m.length; i++) m[i] += s[i] / b.numberOfChannels; } send('file', { data: m, rate: b.sampleRate }, [m.buffer]); } catch { alertMsg('That file could not be read as sound. Try a WAV or MP3.'); } } })));
  if (!isBoard(p) && d.pins.length) { box.append(el('h3', {}, 'Readings now')); const t = el('table'); box.append(t); liveRows.push({ t, kind: 'probe', id: p.id }); box.append(el('h3', {}, 'Pins')); const u = el('table'); d.pins.forEach((n, i) => { const c = el('td', {}, '–'); u.append(el('tr', {}, el('td', {}, d.pins.length > 3 ? `${i + 1}  ${n.n}` : n.n), c)); liveRows.push({ c, kind: 'pin', id: p.id, i }); }); box.append(u); }
  box.append(el('h3', {}, 'Actions'), acts); updateLive();
}
function liveVal(fn) { const c = el('div', { style: 'font:600 18px var(--mono);color:#ffdc9b' }); liveRows.push({ kind: 'fn', c, fn }); c.textContent = fn(); return c; }
function summary(box) {
  box.append(el('h2', {}, ed.doc.name || 'Untitled')); const w = el('div'); liveRows.push({ kind: 'warn', c: w }); box.append(w); const m = new Map(); for (const p of ed.doc.parts) { const d = PARTS[p.type]; if (!d.ref) continue; const q = fullParams(p), v = d.tag?.(q), k = d.name + (v && !d.name.includes(v) ? ' ' + v + (p.type === 'resistor' ? 'Ω' : /cap/.test(p.type) ? 'F' : '') : '') + (p.type === 'led' ? ' ' + q.color : ''); m.set(k, (m.get(k) || 0) + 1); }
  if (m.size) { box.append(el('h3', {}, 'Shopping list')); const t = el('table'); for (const [k, n] of [...m].sort()) t.append(el('tr', {}, el('td', {}, k), el('td', {}, '× ' + n))); box.append(t, el('p'), el('button', { onclick: async e => { try { await navigator.clipboard.writeText([...m].sort().map(([k, n]) => `${n} x ${k}`).join('\n')); e.target.textContent = 'Copied'; } catch { e.target.textContent = 'Copy was blocked'; } } }, 'Copy list')); } else box.append(el('p', {}, 'Nothing here yet. Choose a part on the left, or press Open for examples.'));
  updateLive();
}
const SI = { Current: 'A', current: 'A', Power: 'W', Voltage: 'V', Resistance: 'Ω', wiper: 'Ω', Vbe: 'V', Vce: 'V', Vgs: 'V', Vds: 'V' };
function updateLive() {
  for (const r of liveRows) {
    if (r.kind === 'fn') r.c.textContent = r.fn(); else if (r.kind === 'pin') { const n = ed.ui.nets.pins.get(r.id)?.[r.i], v = live.avg?.[n]; r.c.textContent = v === undefined ? '–' : fmt(v, 'V') + (live.max[n] - live.min[n] > 0.05 ? ` (${fmt(live.max[n] - live.min[n], 'V', 2)}pp)` : ''); }
    else if (r.kind === 'probe') { const o = live.sel === r.id ? live.probe : null, ks = o ? Object.keys(o) : []; if (r.k !== ks.join()) { r.k = ks.join(); r.t.replaceChildren(...ks.map(k => el('tr', {}, el('td', {}, k), el('td')))); if (!ks.length) r.t.append(el('tr', {}, el('td', {}, powered ? 'Voltages only for this part' : 'Turn the power on to see readings'))); } ks.forEach((k, i) => { const u = Object.keys(SI).find(s => k.includes(s)); r.t.rows[i].cells[1].textContent = typeof o[k] === 'string' ? o[k] : k.includes('(s)') ? fmt(o[k], 's') : fmt(Math.abs(o[k]) < 1e-11 ? 0 : o[k], SI[u] ?? ''); }); }
    else if (r.kind === 'warn') { const k = warnings.map(w => w.part + w.msg).join('|'); if (r.k !== k) { r.k = k; r.c.replaceChildren(...warnings.slice(0, 6).map(w => el('button', { className: 'warn', onclick: () => { ed.select(w.part); redraw(); } }, `${ed.part(w.part)?.ref ?? ''} ${w.msg}`.trim()))); } }
  }
}

// ---- messages from the simulator
const OHM = v => v === Infinity || v > 6e7 ? 'OL' : fmt(Math.max(0, v), 'Ω', 4);
worker.onmessage = e => {
  const m = e.data;
  if (m.type === 'scope') scope.push(m);
  else if (m.type === 'errors') { $('alert').hidden = !m.errors.length; $('alert').textContent = m.errors.join(' '); if (m.errors.length) { live = {}; rd.live = live; rd.light = {}; redraw(); } }
  else if (m.type === 'recorded') saveWav(m.data, m.rate);
  else if (m.type === 'state') {
    status(m); if (!m.avg) return; live = m; rd.live = m; rd.light = Object.fromEntries(m.lights); warnings = m.warnings; ed.ui.warned = new Set(m.warnings.map(w => w.part)); let cont = false;
    for (const r of m.meters) { const p = ed.part(r.part); if (p?.type !== 'dmm') continue; const o = fullParams(p).mode; rd.readings[r.part] = o === 'ohm' || o === 'cont' ? OHM(r.v) : o === 'diode' ? (r.v === Infinity ? 'OL' : fmt(r.v, 'V', 4)) : o === 'hz' ? fmt(r.v, 'Hz', 5) : o[1] === 'a' || o[0] === 'a' ? fmt(Math.abs(r.v) < 1e-9 ? 0 : r.v, o[0] === 'a' ? 'A' : 'V', 4) : fmt(Math.abs(r.v) < 5e-6 ? 0 : r.v, 'V', 4); if (o === 'cont' && r.v < 50) cont = true; }
    if (ctx) { if (cont && !beep) { beep = ctx.createOscillator(); const g = ctx.createGain(); g.gain.value = 0.05; beep.frequency.value = 2200; beep.connect(g).connect(ctx.destination); beep.start(); } else if (!cont && beep) { beep.stop(); beep = null; } }
    updateLive(); if (tip) showTip(); redraw();
  }
};
worker.onerror = e => { $('alert').hidden = false; $('alert').textContent = 'The simulator stopped: ' + e.message; };
function status(m) { const s = $('status'), pct = Math.round(m.load * 100), slow = m.os === 1 && m.load > 0.97; s.className = slow ? 'bad' : ''; s.textContent = slow ? `Running at ${Math.round(100 / m.load)}% speed, so live sound will break up. Record still captures it perfectly.` : `${powered ? 'Running' : 'Power off'}  CPU ${pct}%  detail ${m.os}x${m.fail > 50 ? '  some steps did not settle' : ''}`; }

// ---- sound
function startAudio() {
  if (ctx) { ctx.resume(); return; } ctx = new AudioContext({ latencyHint: 'interactive' }); gain = ctx.createGain(); gain.gain.value = $('vol').value ** 2; gain.connect(ctx.destination);
  ctx.audioWorklet.addModule('js/worklet.js').then(() => { const n = new AudioWorkletNode(ctx, 'player', { numberOfInputs: 0, outputChannelCount: [2] }), c = new MessageChannel(); n.port.postMessage({ port: c.port1 }, [c.port1]); send('audio', { port: c.port2, rate: ctx.sampleRate }, [c.port2]); n.connect(gain); n.port.onmessage = e => { __app.drops = e.data; }; window.__node = n; }).catch(e => { $('alert').hidden = false; $('alert').textContent = 'Sound could not start: ' + e.message; });
}
$('vol').oninput = () => { if (gain) gain.gain.setTargetAtTime($('vol').value ** 2, ctx.currentTime, 0.02); localStorage.cbVol = $('vol').value; };
function setPower(on) { powered = on; const b = $('power'); b.setAttribute('aria-pressed', on); b.lastElementChild.textContent = on ? 'Power on' : 'Power off'; startAudio(); send('power', { on }); inspector(); }
$('power').onclick = () => setPower(!powered);
$('bRec').onclick = () => { recording = !recording; startAudio(); send('record', { on: recording }); $('bRec').setAttribute('aria-pressed', recording); $('bRec').textContent = recording ? 'Stop recording' : 'Record'; };
function saveWav(d, rate) { if (!d.length) return; const b = new DataView(new ArrayBuffer(44 + d.length * 2)), s = (o, t) => [...t].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0))); s(0, 'RIFF'); b.setUint32(4, 36 + d.length * 2, true); s(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 2, true); b.setUint32(24, rate, true); b.setUint32(28, rate * 4, true); b.setUint16(32, 4, true); b.setUint16(34, 16, true); s(36, 'data'); b.setUint32(40, d.length * 2, true); for (let i = 0; i < d.length; i++) b.setInt16(44 + i * 2, Math.max(-1, Math.min(1, d[i])) * 32767, true); const url = URL.createObjectURL(new Blob([b], { type: 'audio/wav' })); openDlg('Recording', el('audio', { controls: true, src: url, style: 'width:100%' }), el('p', {}, el('a', { href: url, download: (ed.doc.name || 'circuit') + '.wav', style: 'color:#ffdc9b' }, 'Save WAV file'))); }

// ---- dock: scope and keys
const TD = [5e-5, 1e-4, 2e-4, 5e-4, 1e-3, 2e-3, 5e-3, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1];
function scopeControls() {
  const b = $('sctl'); b.replaceChildren(); if (!scope.active.length) return; const s = (o, v, f, l) => { const x = el('select', { 'aria-label': l, onchange: () => { f(x.value); redraw(); } }); for (const [k, t] of o) x.append(el('option', { value: k }, t)); x.value = v; return x; };
  if (dockTab === 'scope') b.append(el('div', { className: 'row' }, 'Time', s(TD.map(t => [t, fmt(t, 's') + '/div']), scope.tdiv, v => scope.tdiv = +v, 'Time per division'), 'Trigger', s([['auto', 'Auto'], ...scope.active.map(c => [c, 'CH' + (c + 1)]), ['free', 'Off']], scope.trig, v => scope.trig = v, 'Trigger source'), el('button', { 'aria-pressed': scope.hold, onclick: e => { scope.hold = !scope.hold; e.target.setAttribute('aria-pressed', scope.hold); } }, 'Freeze')));
  for (const c of scope.active) { b.append(el('div', { className: 'row' }, el('b', { style: 'color:' + chColors[c] }, 'CH' + (c + 1)), dockTab === 'scope' ? s([0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10].map(v => [v, fmt(v, 'V') + '/div']), scope.vdiv[c], v => scope.vdiv[c] = +v, 'Volts per division') : null, dockTab === 'scope' ? el('input', { type: 'range', min: -4, max: 4, step: 0.1, value: scope.off[c], title: 'Move up or down', style: 'width:90px', oninput: e => { scope.off[c] = +e.target.value; } }) : null), el('div', { className: 'm', id: 'm' + c })); }
}
function dock(t) { dockTab = t; for (const b of document.querySelectorAll('#dock nav button')) b.setAttribute('aria-pressed', b.dataset.tab === t); $('pScope').hidden = t === 'keys'; $('pKeys').hidden = t !== 'keys'; scope.mode = t; if (t !== 'keys') { scope.resize(); scopeControls(); } else $('keyMsg').textContent = ed.doc.parts.some(p => p.type === 'keyboard') ? 'Click the keys, or use your computer keyboard: A to L for white keys, W E T Y U O P for black. Z and X change octave.' : 'Add a Keyboard (Test gear) to your circuit to use these keys.'; }
for (const b of document.querySelectorAll('#dock nav button')) b.onclick = () => dock(b.dataset.tab);
const KEYMAP = 'awsedftgyhujkolp;'.split(''), down = []; let octave = 1;
function playNote(n, on) { startAudio(); const i = down.indexOf(n); if (on && i < 0) down.push(n); if (!on && i >= 0) down.splice(i, 1); send('note', down.length ? { note: down.at(-1), gate: 1 } : { gate: 0 }); for (const k of $('piano').children) k.classList.toggle('on', down.includes(+k.dataset.n)); }
function piano() { const p = $('piano'), W = 22; p.replaceChildren(); let w = 0; for (let n = 0; n < 37; n++) { const b = [1, 3, 6, 8, 10].includes(n % 12), k = el('div', { className: b ? 'b' : 'w' }); k.dataset.n = n; k.style.left = (b ? w - 0.32 : w) * 100 / W + '%'; k.style.width = (b ? 0.64 : 1) * 100 / W + '%'; const q = KEYMAP[n - octave * 12]; k.textContent = q ? q.toUpperCase() : ''; if (!b) w++; p.append(k); } let cur = null; const at = e => { const t = document.elementFromPoint(e.clientX, e.clientY); return t?.parentElement === p ? +t.dataset.n : null; }; p.onpointerdown = e => { p.setPointerCapture(e.pointerId); cur = at(e); if (cur !== null) playNote(cur, true); }; p.onpointermove = e => { if (cur === null) return; const n = at(e); if (n !== null && n !== cur) { playNote(n, true); playNote(cur, false); cur = n; } }; p.onpointerup = p.onpointercancel = () => { if (cur !== null) playNote(cur, false); cur = null; }; }

// ---- files
function autosave() { clearTimeout(autosave.t); autosave.t = setTimeout(() => { try { localStorage.cbDoc = JSON.stringify(ed.doc); } catch { } }, 300); }
const online = hosted(location.hostname), api = online ? browser(localStorage) : server;
function alertMsg(t) { const a = $('alert'); a.textContent = t; a.hidden = false; clearTimeout(alertMsg.t); alertMsg.t = setTimeout(() => { a.hidden = true; }, 5000); }
async function save() { const n = $('name').value.trim() || 'Untitled'; ed.doc.name = n; try { if (n !== savedName && (await (await api()).json()).some(p => p.name.toLowerCase() === n.toLowerCase()) && !confirm(`Replace the saved circuit "${n}"?`)) return; const r = await api(n, { method: 'PUT', body: JSON.stringify(ed.doc) }); if (!r.ok) throw new Error(await r.text()); savedName = n; localStorage.cbSaved = JSON.stringify(ed.doc); $('bSave').textContent = 'Saved'; setTimeout(() => { $('bSave').textContent = 'Save'; }, 1200); } catch (e) { alertMsg('Not saved: ' + e.message); } }
const unsaved = () => ed.doc.parts.length && ed.undoS.length && localStorage.cbSaved !== JSON.stringify(ed.doc);
function openDoc(d, name, saved) { d.name = name; d.view ??= 'real'; savedName = saved ? name : null; $('name').value = name; if (saved) localStorage.cbSaved = JSON.stringify(d); ed.load(d); viewBtn(); if (dockTab === 'keys') dock(d.parts.some(p => p.type === 'keyboard') ? 'keys' : 'scope'); $('dlg').close(); hint(); $('cv').focus(); }
const leave = () => !unsaved() || confirm('This circuit has changes you have not saved. Continue without saving?');
function openDlg(title, ...c) { const d = $('dlg'); d.replaceChildren(el('h2', {}, title), ...c.filter(Boolean), el('p', {}, el('button', { onclick: () => d.close() }, 'Close'))); if (!d.open) d.showModal(); }
async function showOpen() {
  const cards = GROUPS.map(() => el('div', { className: 'cards' })); for (const e of EXAMPLES) cards[e.group].append(el('button', { onclick: () => { if (leave()) { openDoc(e.make(), e.name); scope.tdiv = e.tdiv ?? 0.002; dock(e.keys ? 'keys' : 'scope'); } } }, el('b', {}, e.name), el('small', {}, e.text)));
  const mine = el('div', {}, 'Loading…'); openDlg('Open a circuit', el('h3', {}, 'Your circuits'), online ? el('p', {}, 'Saved in this browser only. Use Files below to keep a copy.') : null, mine, ...GROUPS.flatMap((g, i) => [el('h3', {}, 'Examples: ' + g.toLowerCase()), cards[i]]), el('h3', {}, 'Files'), el('div', { className: 'row' }, el('button', { onclick: () => { const u = URL.createObjectURL(new Blob([JSON.stringify(ed.doc)], { type: 'application/json' })); el('a', { href: u, download: (ed.doc.name || 'circuit') + '.json' }).click(); } }, 'Export this circuit'), el('label', {}, 'Import: ', el('input', { type: 'file', accept: '.json', onchange: async e => { try { const d = JSON.parse(await e.target.files[0].text()); if (!Array.isArray(d.parts) || !Array.isArray(d.wires)) throw 0; if (leave()) openDoc(d, d.name || 'Imported'); } catch { alertMsg('That file is not a Circuit Builder circuit.'); $('dlg').close(); } } }))));
  try { const l = await (await api()).json(); mine.replaceChildren(...(l.length ? l.map(p => el('div', { className: 'sv' }, el('button', { onclick: async () => { if (leave()) openDoc(await (await api(p.name)).json(), p.name, true); } }, p.name), el('button', { onclick: async () => { if (confirm(`Delete "${p.name}"? This cannot be undone.`)) { await api(p.name, { method: 'DELETE' }); showOpen(); } } }, 'Delete'))) : [el('p', {}, 'None saved yet.')])); } catch { mine.textContent = 'Saved circuits could not be read. Is the server window still open?'; }
}
$('bOpen').onclick = showOpen; $('bSave').onclick = save; $('bNew').onclick = () => { if (!leave()) return; openDoc({ v: 1, view: ed.doc.view, parts: [{ id: 'board', type: 'breadboard', x: 0, y: 0, rot: 0, p: {} }], wires: [] }, 'Untitled'); }; $('name').onchange = () => { ed.doc.name = $('name').value; autosave(); if (!ed.ui.sel.size) inspector(); };
function viewBtn() { $('bView').textContent = ed.doc.view === 'symbols' ? 'Pictures' : 'Symbols'; } $('bView').onclick = () => { ed.doc.view = ed.doc.view === 'symbols' ? 'real' : 'symbols'; viewBtn(); autosave(); redraw(); };
$('bDia').onclick = () => showDiagram({ ...ed.doc, name: $('name').value }, alertMsg);
$('bHeat').onclick = () => { ed.ui.heat = !ed.ui.heat; $('bHeat').setAttribute('aria-pressed', ed.ui.heat); redraw(); };
$('bUndo').onclick = () => ed.undo(); $('bRedo').onclick = () => ed.undo(false); $('bRot').onclick = () => ed.rotate(); $('bDel').onclick = () => ed.remove(); $('bFit').onclick = () => ed.fit();
const handTool = () => { ed.hand = !ed.hand; $('bHand').setAttribute('aria-pressed', ed.hand); $('cv').style.cursor = ed.hand ? 'grab' : 'default'; }; $('bHand').onclick = handTool; $('bIn').onclick = () => ed.zoomStep(1.25); $('bOut').onclick = () => ed.zoomStep(0.8);
const wireTool = () => { const on = !ed.wireMode; ed.cancel(); ed.wireMode = on; $('bWire').setAttribute('aria-pressed', on); hint(); }; $('bWire').onclick = wireTool;
$('bHelp').onclick = () => openDlg('How it works', el('dl', {}, ...[['Place a part', 'Pick it on the left. For resistors and other two-legged parts, drag from hole to hole.'], ['Connect', 'Press on any pin or hole and drag to another. Off the breadboard, wires join only at their ends; a dot marks a joint.'], ['Measure', 'Hover over any pin or wire for its voltage. Place a Multimeter for current, ohms, continuity and Hz, or a Scope probe to see the waveform.'], ['Listen', 'Wire your signal to an Audio output, then switch the power on.'], ['Turn a knob', 'Drag it up or down, or turn a mouse wheel over it. Shift is finer.'], ['Move around', 'Drag empty space, or press the Hand button to drag from anywhere, even over parts. On a trackpad, slide two fingers. The arrow keys also work when nothing is selected.'], ['Zoom', 'Use the + and − buttons at the bottom right of the bench, or the + and − keys. Click a part first to zoom in on it. Pinching a trackpad and turning a mouse wheel work too.'], ['Select several', 'Hold Shift and drag a box around them, or Shift-click each one.'], ['Diagram', 'Press Diagram for a clean schematic of whatever you have built, breadboard or not. Save it as an SVG or PNG, or print it. Blue tags with the same name are connected.'], ['Problems', 'A red triangle marks a part that would be damaged in real life. Click empty space to read why.'], ['Keys', 'W wire, R rotate, Del delete, F fit, + and − zoom, H hand, Ctrl+Z undo, Ctrl+C / Ctrl+V copy and paste, Ctrl+D duplicate, Ctrl+S save, Esc cancel.'], ['Part shortcuts', Object.values(PARTS).filter(p => p.key).map(p => `${p.key} ${p.name.toLowerCase()}`).join(', ') + '.'], ['Accuracy', 'Chips follow their datasheets but ignore heat, noise and part-to-part spread, so expect to trim a real build.']].flatMap(([a, b]) => [el('dt', {}, a), el('dd', {}, b)])));

// ---- keyboard
const typing = () => /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName) && !['range', 'checkbox'].includes(document.activeElement.type);
addEventListener('keydown', e => {
  if ($('dia').open) return; if ($('dlg').open || typing()) { if (e.key === 'Escape' && !$('dlg').open) $('cv').focus(); if (e.ctrlKey && e.key === 's') { e.preventDefault(); save(); } return; } const k = e.key.toLowerCase();
  if (e.ctrlKey || e.metaKey) { const f = { z: () => ed.undo(!e.shiftKey), y: () => ed.undo(false), c: () => ed.copy(), x: () => { ed.copy(); ed.remove(); }, v: () => ed.paste(), d: () => ed.duplicate(), s: save, a: () => { ed.ui.sel = new Set([...ed.doc.parts, ...ed.doc.wires].map(i => i.id)); inspector(); redraw(); } }[k]; if (f) { e.preventDefault(); f(); } return; }
  if (e.altKey) return; if (e.key === 'F5') { e.preventDefault(); return setPower(!powered); }
  if (dockTab === 'keys') { const i = KEYMAP.indexOf(k); if (i >= 0) { e.preventDefault(); if (!e.repeat) playNote(i + octave * 12, true); return; } if (k === 'z' || k === 'x') { while (down.length) playNote(down[0], false); octave = Math.max(0, Math.min(2, octave + (k === 'x' ? 1 : -1))); piano(); return; } }
  if (k === ' ') { e.preventDefault(); if (ed.ui.wire && !e.repeat) { ed.ui.wire.flip = !ed.ui.wire.flip; ed.ui.wire.preview = ed.route(ed.mouse.map(Math.round)); redraw(); } else ed.space = true; return; }
  const ar = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[k]; if (ar && document.activeElement?.type !== 'range') { e.preventDefault(); return ed.ui.sel.size ? ed.nudge(...ar) : ed.pan(ar[0] * 60, ar[1] * 60); }
  if (k === 'escape') { ed.cancel(); ed.select(null); } else if (k === 'delete' || k === 'backspace') ed.remove(); else if (k === 'r') ed.rotate(); else if (k === 'w') wireTool(); else if (k === 'f') ed.fit(); else if (k === '+' || k === '=') ed.zoomStep(1.25); else if (k === '-' || k === '_') ed.zoomStep(0.8); else if (k === 'h') handTool(); else if (k === '/') { e.preventDefault(); $('search').focus(); } else { const p = Object.values(PARTS).find(p => p.key?.toLowerCase() === k); if (p) ed.beginPlace(p.id); } hint();
});
addEventListener('keyup', e => { const k = e.key.toLowerCase(); if (k === ' ') ed.space = false; const i = KEYMAP.indexOf(k); if (i >= 0) for (const o of [0, 1, 2]) if (down.includes(i + o * 12)) playNote(i + o * 12, false); });
addEventListener('blur', () => { ed.space = false; while (down.length) playNote(down[0], false); });

// ---- start
const size = () => { rd.resize(); scope.resize(); redraw(); }; addEventListener('resize', size); new ResizeObserver(size).observe($('bench')); size();
$('vol').value = localStorage.cbVol ?? 0.5; palette(); piano(); let first; try { first = JSON.parse(localStorage.cbDoc); } catch { } if (first?.parts?.length) openDoc(first, first.name ?? 'Untitled'); else { const e = EXAMPLES.find(e => e.id === 'drone'); openDoc(e.make(), e.name); }
let ro = 0; (function tick(t) { requestAnimationFrame(tick); if (dirty) { dirty = false; rd.frame(ed.doc, ed.ui); const z = Math.round(rd.view.z * 5) + '%'; if ($('zoomPct').textContent !== z) $('zoomPct').textContent = z; hint(); } if (dockTab !== 'keys') { scope.draw(); if (t - ro > 250 && !scope.hold) { ro = t; for (const m of scope.readout()) { const e = $('m' + m.c); if (e) e.textContent = m.text; } } } })(0);
window.__app = { ed, rd, scope, get live() { return live; }, get warnings() { return warnings; }, setPower, get ctx() { return ctx; }, worker };
