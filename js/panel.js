// The front panel of a circuit: which parts are on it, where they sit, and how it is drawn. All sizes are millimetres.
// doc.panel = { hp, title, color, items: [{ id, kind, part, pin, x, y, label, size, color, text, w, h }] }, doc.patch = [{ id, a, b, color }]
import { PARTS, ledColor } from './parts/catalog.js';
import { netlist, fullParams } from './netlist.js';
import { GEAR, BENCH } from './engine/rack.js';
import { fmt } from './units.js';

export const HP = 5.08, TALL = 128.5;
export const COLORS = [['#c9ced3', 'Aluminium'], ['#17191c', 'Black'], ['#f3f1ea', 'White'], ['#e4d8b8', 'Cream'], ['#1f3354', 'Navy'], ['#1f4a3c', 'Green'], ['#7a2430', 'Red'], ['#d98a2b', 'Orange']];
export const CABLES = ['#e5484d', '#f5b82e', '#46a758', '#3e8ef7', '#b065e0', '#f2f2f2', '#ff8a3d'];
/** what a part can turn into on the panel. A knob needs the setting it turns. */
const KNOB = { pot: ['pos', 0, 1], trimmer: ['pos', 0, 1], ldr: ['light', 0, 1], fgen: ['f', 0.05, 20000, true], psu: ['v', 0, 15], keyboard: ['glide', 0, 1], 'audio-in': ['amp', 0, 10] };
export const knobSpec = type => { const k = KNOB[type]; return k && { k: k[0], min: k[1], max: k[2], log: !!k[3] }; };
export const toTurn = (s, v) => Math.max(0, Math.min(1, s.log ? Math.log(v / s.min) / Math.log(s.max / s.min) : (v - s.min) / (s.max - s.min)));
export const fromTurn = (s, z) => +(s.log ? s.min * (s.max / s.min) ** z : s.min + z * (s.max - s.min)).toPrecision(4);
export const SIZES = { knob: [['s', 'Small', 9], ['m', 'Medium', 13], ['l', 'Large', 20]], led: [['s', '3 mm', 3], ['m', '5 mm', 5], ['l', '8 mm', 8]], text: [['s', 'Small', 2.6], ['m', 'Medium', 3.8], ['l', 'Large', 6]] };
const sizeOf = i => (SIZES[i.kind]?.find(s => s[0] === (i.size ?? 'm')) ?? [0, 0, 8])[2];
/** half width and half height of an item, without its label */
export function extent(i) { const s = sizeOf(i); switch (i.kind) { case 'knob': case 'led': return [s / 2, s / 2]; case 'jack': return [4, 4]; case 'button': return [4, 4]; case 'switch': return [3.5, 6]; case 'rotary': return [7, 7]; case 'meter': return [13, 6]; case 'speaker': return [12, 12]; case 'text': return [Math.max(3, (i.text ?? '').length * s * 0.3), s * 0.6]; case 'box': return [i.w / 2, i.h / 2]; } return [11, 5]; }

const kindOf = d => d.shape === 'led' ? 'led' : d.shape === 'rotary' ? 'rotary' : d.click ? 'switch' : d.hold ? 'button' : d.shape === 'dmm' ? 'meter' : d.shape === 'speaker' ? 'speaker' : null;
const near = (doc, p) => { // a short note beside the part on the bench usually says what it does
  let best = '', d0 = 7; for (const n of doc.parts) if (n.type === 'note' && (n.p.text ?? '').length <= 14) { const d = Math.hypot(n.x + 1 - p.x - 2, n.y - p.y + 3); if (d < d0) { d0 = d; best = n.p.text; } } return best; };
function netNames(doc, nets) { const m = new Map(); for (const p of doc.parts) if (p.type === 'label') { const n = nets.pins.get(p.id)[0]; if (!m.has(n) || /^N?\d/.test(m.get(n))) m.set(n, p.p.text); } return m; }
/** everything in the circuit that could go on the panel, one entry per control or jack */
export function candidates(doc, all = true) {
  const nets = netlist(doc), names = netNames(doc, nets), out = [];
  for (const p of doc.parts) {
    const d = PARTS[p.type]; if (!d || ['board', 'note', 'flag', 'gnd', 'probe'].includes(d.shape) && !KNOB[p.type]) continue; const n = nets.pins.get(p.id), who = p.ref ?? d.name, note = near(doc, p), q = fullParams(p);
    if (KNOB[p.type]) out.push({ kind: 'knob', part: p.id, label: note || (d.turn ? names.get(n[1]) : '') || p.ref || { fgen: 'Rate', psu: 'Volts', keyboard: 'Glide', 'audio-in': 'Level' }[p.type] || '', who, main: !!d.turn });
    const k = kindOf(d); if (k) out.push({ kind: k, part: p.id, label: k === 'led' ? '' : note || (k === 'meter' || k === 'speaker' ? '' : p.ref ?? ''), who, main: k !== 'meter' });
    for (const i of d.patch ?? []) { if (p.type !== 'jack' && nets.uses[n[i]] < 2) continue; const two = p.type === 'audio-out' && nets.uses[n[1]] > 1; out.push({ kind: 'jack', part: p.id, pin: i, dir: dirOf(p), label: p.type === 'jack' ? q.text || names.get(n[0]) || p.ref : p.type === 'audio-out' ? (two ? 'OUT ' + 'LR'[i] : 'OUT') : p.type === 'keyboard' ? ['CV', 'GATE'][i] : p.type === 'fgen' ? 'SIGNAL' : 'PLAYER', who: d.pins.length > 3 || p.type === 'audio-out' ? `${who} ${d.pins[i].n}` : who, main: p.type === 'jack' || p.type === 'audio-out' }); }
    if (all && !k && !KNOB[p.type] && !d.patch) out.push({ kind: 'part', part: p.id, label: d.chip ?? (`${p.ref ?? ''} ${d.tag?.(q) ?? ''}`.trim() || d.name), who, main: false });
  }
  return out;
}
export const dirOf = p => p.type === 'jack' ? fullParams(p).dir : 'out';
export const itemKey = i => `${i.part}.${i.kind}.${i.pin ?? ''}`;
export const newId = () => 'i' + Math.random().toString(36).slice(2, 9);
export const makeItem = (c, x, y) => ({ id: newId(), kind: c.kind, part: c.part, ...(c.pin !== undefined ? { pin: c.pin } : {}), x, y, label: c.label ?? '' });
const round = v => Math.round(v * 2) / 2;

const CELL = { led: [9, 9], knob: [17, 23], rotary: [20, 25], switch: [14, 22], button: [14, 18], meter: [30, 18], speaker: [28, 28], jack: [13, 16.5] };
/** lays out rows from top to bottom: lights, knobs, switches, then jacks. Returns the narrowest panel that holds them. */
export function autoPanel(doc, { title = doc.name ?? '', color = '#c9ced3', hp: min = 4 } = {}) {
  const c = candidates(doc, false).filter(i => i.main), of = (...k) => c.filter(i => k.includes(i.kind)), jacks = of('jack').sort((a, b) => (a.dir === 'out') - (b.dir === 'out')), sets = [of('meter'), of('speaker'), of('led'), of('knob'), of('rotary', 'switch', 'button'), jacks].filter(l => l.length), top = 13, foot = 9;
  for (let hp = Math.max(4, min); ; hp += 2) {
    const W = hp * HP, rows = [], leds = of('led').length, knobs = of('knob').length, per = k => Math.max(0, Math.floor((W - 3) / CELL[k][0]));
    const fits = sets.every(l => { const k = l[0].kind, w = Math.max(...l.map(i => CELL[i.kind][0])), h = Math.max(...l.map(i => CELL[i.kind][1])); let m = Math.floor((W - 3) / w); if (k === 'led' && leds === knobs) m = Math.min(m, per('knob')); if (!m) return false; const r = Math.ceil(l.length / m), each = Math.ceil(l.length / r); for (let i = 0; i < l.length; i += each) rows.push({ l: l.slice(i, i + each), h, each }); return true; });
    const need = rows.reduce((s, r) => s + r.h, 0), room = TALL - top - foot; if ((!fits || need > room || W < title.length * 2.3) && hp < 168) continue;
    const gap = Math.min(5, Math.max(0, (room - need) / rows.length)), items = []; let y = top; const jackTop = TALL - foot - rows.filter(r => r.l[0].kind === 'jack').reduce((s, r) => s + r.h, 0); let low = false;
    for (const r of rows) { if (r.l[0].kind === 'jack' && !low) { low = true; y = Math.max(y, jackTop); } r.l.forEach((i, k) => items.push(makeItem(i, round(W * (k + 0.5) / (r.l.length < r.each ? r.each : r.l.length)), round(y + r.h - (i.kind === 'led' ? r.h / 2 : extent(i)[1] + 1.5))))); y += r.h + (low ? 0 : gap); }
    return { hp, title, color, items };
  }
}
/** drops panel items and cables whose part is gone */
export function prune(doc) { const has = new Set(doc.parts.map(p => p.id)), ok = e => e[0] === '@' || has.has(e.slice(0, e.lastIndexOf(':'))); if (doc.panel) doc.panel.items = doc.panel.items.filter(i => !i.part || has.has(i.part)); if (doc.patch) doc.patch = doc.patch.filter(w => ok(w.a) && ok(w.b)); }

/** makes a panel from a file safe to draw: numbers are numbers, colours are colours */
export function cleanPanel(d) {
  const num = (v, or, lo, hi) => Number.isFinite(+v) ? Math.max(lo, Math.min(hi, +v)) : or, col = (c, or) => /^#[0-9a-f]{6}$/i.test(c) ? c : or, P = d.panel;
  if (P) { P.hp = Math.round(num(P.hp, 12, 2, 168)); P.color = col(P.color, '#c9ced3'); P.title = String(P.title ?? ''); P.items = (Array.isArray(P.items) ? P.items : []).filter(i => { const p = d.parts.find(p => p.id === i.part); return i.kind === 'text' || i.kind === 'box' || (p && PARTS[p.type] && (i.kind === 'part' || (i.kind === 'knob' && KNOB[p.type]) || kindOf(PARTS[p.type]) === i.kind || (i.kind === 'jack' && PARTS[p.type].patch?.includes(i.pin)))); });
    for (const i of P.items) { i.id = String(i.id ?? newId()); i.x = num(i.x, 20, 0, 900); i.y = num(i.y, 60, 0, TALL); if (i.kind === 'box') { i.w = num(i.w, 30, 1, 900); i.h = num(i.h, 30, 1, TALL); } if (i.color !== undefined) { i.color = col(i.color); if (!i.color) delete i.color; } } }
  d.patch = (Array.isArray(d.patch) ? d.patch : []).filter(w => typeof w.a === 'string' && typeof w.b === 'string' && [w.a, w.b].every(e => e[0] !== '@' || GEAR[e])); for (const w of d.patch) { w.color = col(w.color, CABLES[0]); w.id = String(w.id ?? newId()); } if (d.bench) d.bench = Object.fromEntries(Object.keys(BENCH).filter(k => Number.isFinite(+d.bench[k])).map(k => [k, +d.bench[k]])); prune(d); if (!d.patch.length) delete d.patch; if (d.modules !== undefined && !Array.isArray(d.modules)) delete d.modules;
}

// ---------- drawing
export const esc = t => String(t ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const lum = c => { const n = parseInt(c.slice(1), 16); return (0.299 * (n >> 16) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255)) / 255; };
export const inkOn = c => lum(c) > 0.5 ? '#16181b' : '#f4f4f1';
const FONT = "font-family=\"'Segoe UI',Arial,sans-serif\"";
export const txt = (t, x, y, s, fill, o = '') => `<text x="${x}" y="${y}" font-size="${s}" fill="${fill}" text-anchor="middle" ${FONT} ${o}>${esc(t)}</text>`;
export const circ = (r, f, o = '') => `<circle r="${r}" fill="${f}" ${o}/>`;
export const jack = (ink, dir) => (dir === 'out' ? `<rect x="-5.6" y="-5.6" width="11.2" height="11.2" rx="1.6" fill="${ink}" opacity=".88"/>` : '') + circ(4, '#d5dade', 'stroke="#6d757c" stroke-width=".3"') + circ(3, '#9aa3ab') + circ(1.9, '#08090a');
export const turnAngle = z => -135 + 270 * z;
/** the moving parts carry classes (ptr, lamp, lever, num) so that a running panel can be updated without drawing it again */
function face(i, p, ink) {
  const s = sizeOf(i), q = p && fullParams(p); let o = '';
  switch (i.kind) {
    case 'knob': { const r = s / 2, c = i.color ?? '#22262a', z = toTurn(knobSpec(p.type), +q[knobSpec(p.type).k]); for (let k = 0; k <= 10; k++) { const a = (turnAngle(k / 10) - 90) * Math.PI / 180; o += `<line x1="${(Math.cos(a) * (r + 0.7)).toFixed(2)}" y1="${(Math.sin(a) * (r + 0.7)).toFixed(2)}" x2="${(Math.cos(a) * (r + 1.6)).toFixed(2)}" y2="${(Math.sin(a) * (r + 1.6)).toFixed(2)}" stroke="${ink}" stroke-width=".25"/>`; }
      return o + circ(r, c, 'stroke="#0006" stroke-width=".3"') + circ(r * 0.72, '#fff', 'opacity=".07"') + `<g class="ptr" transform="rotate(${turnAngle(z).toFixed(1)})"><rect x="${-r * 0.07 - 0.2}" y="${-r + 0.4}" width="${r * 0.14 + 0.4}" height="${r * 0.62}" rx=".3" fill="${inkOn(c)}"/></g>`; }
    case 'led': { const c = ledColor(q); return `<circle class="halo" r="${s * 1.7}" fill="${c}" opacity="0" pointer-events="none"/>` + circ(s / 2 + 0.6, '#3b4046') + circ(s / 2, c, 'opacity=".28"') + `<circle class="lamp" r="${s / 2}" fill="${c}" opacity="0"/>` + `<circle r="${s * 0.16}" cx="${-s * 0.14}" cy="${-s * 0.14}" fill="#fff" opacity=".5"/>`; }
    case 'jack': return jack(ink, dirOf(p));
    case 'button': return circ(4.2, '#3b4046') + `<circle class="cap" r="3.2" fill="${i.color ?? '#d9443f'}"/>`;
    case 'switch': return '<rect x="-3.5" y="-4" width="7" height="8" rx="1" fill="#aab2b9" stroke="#6d757c" stroke-width=".3"/>' + circ(2.5, '#7d868e') + `<g class="lever" transform="translate(0 ${leverAt(p)})"><rect x="-1.2" y="-2.4" width="2.4" height="4.8" rx="1.2" fill="#eef1f3" stroke="#5b636a" stroke-width=".25"/></g>`;
    case 'rotary': { const w = +q.ways, a = n => -135 + (n - 1) * 270 / 7; for (let n = 1; n <= w; n++) { const b = (a(n) - 90) * Math.PI / 180; o += txt(n, (Math.cos(b) * 7.6).toFixed(2), (Math.sin(b) * 7.6 + 0.8).toFixed(2), 2.2, ink); } const c = i.color ?? '#22262a'; return o + circ(5.6, c, 'stroke="#0006" stroke-width=".3"') + `<g class="ptr" transform="rotate(${a(+q.on)})"><rect x="-.5" y="-5.2" width="1" height="4" rx=".3" fill="${inkOn(c)}"/></g>`; }
    case 'meter': return '<rect x="-13" y="-6" width="26" height="12" rx="1.5" fill="#0c0f0d" stroke="#454c52" stroke-width=".4"/><text class="num" x="11.5" y="2" font-size="5" fill="#ff5c4d" text-anchor="end" font-family="Consolas,monospace">----</text>';
    case 'speaker': for (let a = -4; a <= 4; a++) for (let b = -4; b <= 4; b++) if (a * a + b * b < 18) o += `<circle cx="${a * 2.6}" cy="${b * 2.6}" r=".8" fill="${ink}"/>`; return o;
    case 'text': return txt(i.text, 0, s * 0.35, s, i.color ?? ink, i.size === 'l' ? 'font-weight="700"' : '');
    case 'box': return `<rect x="${-i.w / 2}" y="${-i.h / 2}" width="${i.w}" height="${i.h}" rx="2" fill="none" stroke="${i.color ?? ink}" stroke-width=".5"/>`;
  }
  return `<rect x="-11" y="-5" width="22" height="10" rx="1" fill="#1b1e22" stroke="#555d65" stroke-width=".3"/>`;
}
export const leverAt = p => ({ 0: 2.6, 1: -2.6, 2: 0 })[+fullParams(p).on] * (p.type === 'switch' ? 1 : -1); // a two-way switch points at A when it is up
/** label sits above the part, inside a dark plate when the jack is an output */
function item(i, p, ink, bg) {
  const [w, h] = extent(i), out = i.kind === 'jack' && dirOf(p) === 'out', lab = i.label && i.kind !== 'text' && i.kind !== 'box' ? i.kind === 'part' ? txt(i.label, 0, 1, Math.min(3, 34 / i.label.length), '#e8ebee') : txt(i.label, 0, -h - (i.kind === 'knob' || i.kind === 'rotary' ? 3 : 2.4), 2.7, ink, 'font-weight="600"') : '';
  const hit = i.kind === 'box' ? '' : `<rect x="${-w - 1.5}" y="${-h - 1.5}" width="${2 * w + 3}" height="${2 * h + 3}" fill="#0000"/>`;
  return `<g class="it k-${i.kind}" data-id="${esc(i.id)}" ${i.kind === 'jack' ? `data-plug="${esc(i.part)}:${i.pin}"` : ''} transform="translate(${i.x} ${i.y})">${hit}${face(i, p, ink)}${lab}</g>`;
}
export function panelBody(doc) {
  const P = doc.panel, W = P.hp * HP, ink = inkOn(P.color), parts = new Map(doc.parts.map(p => [p.id, p])); let o = `<rect class="plate" width="${W.toFixed(2)}" height="${TALL}" rx=".6" fill="${esc(P.color)}"/>`;
  for (const y of [3, TALL - 3]) for (const x of P.hp > 9 ? [7.5, W - 7.5] : [Math.min(7.5, W / 2)]) o += `<g transform="translate(${x.toFixed(2)} ${y})"><rect x="-2.6" y="-1.6" width="5.2" height="3.2" rx="1.6" fill="#0a0b0c" opacity=".85"/>${circ(1.35, '#aab2b9')}</g>`;
  if (P.title) o += txt(P.title, (W / 2).toFixed(2), 9.6, Math.min(4.4, W / (P.title.length * 0.6)).toFixed(2), ink, 'font-weight="700"');
  for (const i of [...P.items].sort((a, b) => (b.kind === 'box') - (a.kind === 'box'))) { const p = parts.get(i.part); if (i.part && !p) continue; o += item(i, p, ink, P.color); } return o;
}
/** real-size drawing for saving and printing */
export const panelSvg = doc => { const W = (doc.panel.hp * HP).toFixed(2); return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}mm" height="${TALL}mm" viewBox="0 0 ${W} ${TALL}">${panelBody(doc)}</svg>`; };

export const pc = v => Math.round(v * 100) + '%', secs = v => fmt(v, 's', 2);
// ---------- the test modules, drawn beside the panel while playing. Their knobs turn, but they cannot be edited.
export const turn = (k, x, y, label, min, max, show, o = {}) => ({ k, x, y, label, min, max, show, ...o }), semi = v => (Math.round(v * 12) / 12).toFixed(2) + ' V';
export const MODULES = [
  { key: 'gear', name: 'Test gear', title: 'TEST GEAR', sub: 'plug in to try your module', hp: 12, line: 95, jacks: { '@cv': [12, 34], '@gate': [30, 34], '@clock': [12, 61], '@lfo': [30, 61], '@volts': [48, 61], '@pitch': [12, 112], '@trig': [30, 112], '@spk': [48, 112] }, text: [['VOICE', 21, 101]],
    knobs: [turn('bpm', 12, 80, 'TEMPO', 20, 300, v => Math.round(v) + ' BPM', { quiet: true }), turn('lfo', 30, 80, 'RATE', 0.02, 30, v => fmt(v, 'Hz', 2), { log: true, quiet: true }), turn('volts', 48, 80, 'VOLTS', -5, 10, v => (+v).toFixed(2) + ' V', { quiet: true }), turn('level', 48, 34, 'LEVEL', 0, 1, pc)] },
  { key: 'seq', name: '4-step sequencer', title: '4 STEPS', sub: 'sequencer', hp: 8, jacks: { '@seq.clk': [20.3, 89], '@seq.cv': [11, 112], '@seq.gate': [29.6, 112] }, lamps: [[14.8, 26.2], [33.4, 26.2], [14.8, 53.2], [33.4, 53.2]],
    knobs: [['s1', 11, 34], ['s2', 29.6, 34], ['s3', 11, 61], ['s4', 29.6, 61]].map(([k, x, y], i) => turn(k, x, y, String(i + 1), 0, 2, semi, { name: 'step ' + (i + 1) })) },
  { key: 'vco', name: 'VCO', title: 'VCO', sub: 'oscillator', hp: 8, jacks: { '@vco.voct': [20.3, 74], '@vco.saw': [7.9, 112], '@vco.sq': [20.3, 112], '@vco.tri': [32.7, 112] }, knobs: [turn('tune', 20.3, 42, 'TUNE', 16.35, 2093, v => fmt(v, 'Hz', 3), { log: true, r: 9, name: 'VCO tune' })] },
  { key: 'env', name: 'Envelope', title: 'ENV', sub: 'envelope', hp: 6, jacks: { '@env.gate': [15.2, 87], '@env.out': [15.2, 112] }, knobs: [turn('attack', 15.2, 34, 'ATTACK', 0.001, 3, secs, { log: true, name: 'envelope attack' }), turn('release', 15.2, 61, 'RELEASE', 0.005, 5, secs, { log: true, name: 'envelope release' })] },
  { key: 'vca', name: 'VCA', title: 'VCA', sub: 'volume', hp: 6, jacks: { '@vca.cv': [15.2, 63], '@vca.in': [15.2, 87], '@vca.out': [15.2, 112] }, knobs: [turn('vca', 15.2, 34, 'LEVEL', 0, 1, pc, { name: 'VCA level' })] },
];
/** the test modules in view: doc.modules lists them, and one with a cable in it is never out of sight. Returns [module, x] */
export function rackOf(doc) { let x = 0; const on = doc.modules ?? ['gear'], cabled = new Set((doc.patch ?? []).flatMap(w => [w.a, w.b])); return MODULES.filter(m => on.includes(m.key) || Object.keys(m.jacks).some(e => cabled.has(e))).map(m => { const q = [m, x]; x += m.hp * HP + 3; return q; }); }
export const rackWidth = doc => rackOf(doc).reduce((w, [m, x]) => x + m.hp * HP, 0);
/** shows or hides a test module; hiding one takes its cables out */
export function setModule(doc, key, show) { const on = rackOf(doc).map(([m]) => m.key).filter(k => k !== key), j = MODULES.find(m => m.key === key).jacks; if (show) on.push(key); else if (doc.patch) doc.patch = doc.patch.filter(w => !(w.a in j) && !(w.b in j)); doc.modules = MODULES.map(m => m.key).filter(k => on.includes(k)); }
export const GEAR_KNOBS = MODULES.flatMap(m => m.knobs);
export function gearBody(doc) {
  const ink = '#e9ecef', b = { ...BENCH, ...doc.bench }, bold = 'font-weight="600"'; return rackOf(doc).map(([m, x0]) => {
    const W = m.hp * HP; let o = `<rect width="${W}" height="${TALL}" rx=".6" fill="#2b3138" stroke="#5b6670" stroke-width=".4"/>` + txt(m.title, W / 2, 9.6, 4.2, ink, 'font-weight="700"') + txt(m.sub, W / 2, 15, 2.8, '#9fabb6'); if (m.line) o += `<line x1="4" x2="${W - 4}" y1="${m.line}" y2="${m.line}" stroke="#48525c" stroke-width=".4"/>`; for (const [t, x, y] of m.text ?? []) o += txt(t, x, y, 2.8, '#9fabb6');
    for (const e in m.jacks) o += `<g class="it k-jack" data-plug="${e}" transform="translate(${m.jacks[e][0]} ${m.jacks[e][1]})"><rect x="-6" y="-9" width="12" height="15" fill="#0000"/>${jack(ink, GEAR[e].dir)}${txt(GEAR[e].name.replace(/^(VOICE|SEQ|VCO|ENV|VCA) /, ''), 0, -6.6, 2.5, ink, bold)}</g>`;
    (m.lamps ?? []).forEach(([x, y], i) => { o += `<g data-step="${i}" transform="translate(${x} ${y})">${circ(1.5, '#4a2a20')}<circle class="lamp" r="1.5" fill="#ff7a3d" opacity="0"/></g>`; });
    for (const k of m.knobs) { const r = k.r ?? 5.5; o += `<g class="it k-gear" data-gear="${k.k}" transform="translate(${k.x} ${k.y})"><rect x="${-r - 1.5}" y="${-r - 4}" width="${2 * r + 3}" height="${2 * r + 9}" fill="#0000"/>${circ(r, '#101316', 'stroke="#5b6670" stroke-width=".3"')}<g class="ptr" transform="rotate(${turnAngle(toTurn(k, b[k.k])).toFixed(1)})"><rect x="-.5" y="${0.4 - r}" width="1" height="${r * 0.62}" rx=".3" fill="#ffb224"/></g><text class="num" y="${r + 4.1}" font-size="2.7" fill="#b9c4ce" text-anchor="middle" ${FONT}>${k.show(b[k.k])}</text>${k.quiet ? '' : txt(k.label, 0, -r - 1.4, 2.5, ink, bold)}</g>`; }
    return `<g transform="translate(${x0.toFixed(2)} 0)">${o}</g>`; }).join('');
}
/** centre of every jack that a cable can reach: plug name to [x, y] */
export function plugs(doc, gearX) { const m = new Map(); for (const i of doc.panel?.items ?? []) if (i.kind === 'jack') m.set(i.part + ':' + i.pin, [i.x, i.y]); for (const [u, x] of rackOf(doc)) for (const e in u.jacks) m.set(e, [u.jacks[e][0] + x + gearX, u.jacks[e][1]]); return m; }
export const cablePath = ([a, b], [c, d]) => { const s = 8 + Math.min(24, Math.hypot(c - a, d - b) * 0.22); return `M${a} ${b}C${a} ${b + s} ${c} ${d + s} ${c} ${d}`; };
export const cableSvg = (w, at) => { const a = at.get(w.a), b = at.get(w.b); if (!a || !b) return ''; const d = cablePath(a, b); return `<g data-cable="${esc(w.id)}"><path d="${d}" fill="none" stroke="#0007" stroke-width="2.4" stroke-linecap="round"/><path d="${d}" fill="none" stroke="${esc(w.color)}" stroke-width="1.7" stroke-linecap="round" opacity=".92"/>${[a, b].map(q => `<circle cx="${q[0]}" cy="${q[1]}" r="2.7" fill="${esc(w.color)}" stroke="#0009" stroke-width=".3"/><circle cx="${q[0]}" cy="${q[1]}" r="1.1" fill="#0006"/>`).join('')}</g>`; };
