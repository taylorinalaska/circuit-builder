// Draws a schematic from the electrical connections of a circuit, ignoring where the parts sit on the bench.
// Steps: name the supply nets, turn parts into symbols, put the symbols in columns along the signal path, route the wires.
import { PARTS } from './parts/catalog.js';
import { netlist, fullParams } from './netlist.js';
import { fmt } from './units.js';

const CH = 0.56; // average width of a character, in grid units
const wide = t => String(t ?? '').length * CH;
const TURN = { L: [-1, 0], R: [1, 0], U: [0, -1], D: [0, 1] };
const POWER_TYPES = new Set(['v+12', 'v-12', 'v+5', 'v+3', 'psu']);
const REGULATED = { 7805: '+5V', 7812: '+12V', 7905: '−5V', 7912: '−12V', '78l05': '+5V' };
const GATES = { 4001: 'nor', 4011: 'nand', 4070: 'xor', 4077: 'xnor', '74hc14': 'not', 4071: 'or', 4081: 'and', 4093: 'nand', 4069: 'not', 40106: 'not', 4049: 'not', 4050: 'buf' };
const SUPPLY_PIN = /^(V[+−]|VDD|VSS|VCC|VEE|GND|VS|VP|[AD]GND|PWR GND|VGG|[+−]VS)$/;
const OUT_PIN = /OUT|^Q|^Y\d?$|^SAW|^TRIANGLE|^PULSE|^CARRY|COM$|^DISCH|^CP\d|^K$|^R2$|^D[AB]?$|^W$/;

// ---------- symbols: each is { kind, pins: [{ x, y, dir, io, net, name, num, src }], solid: [[x0, y0, x1, y1]], text: [...] }
const say = (t, x, y, a = 'middle', o = {}) => ({ t, x, y, a, ...o });
const textBox = t => { const w = wide(t.t) * (t.size ?? 1), x = t.a === 'start' ? t.x : t.a === 'end' ? t.x - w : t.x - w / 2; return [x, t.y - 0.55, x + w, t.y + 0.55]; };

/** a two-lead part; turn 0: first lead left, 1: first lead on top, 2: right, 3: bottom */
function twoLead(e, turn) {
  const P = [[[0, 0], [4, 0]], [[0, 0], [0, 4]], [[4, 0], [0, 0]], [[0, 4], [0, 0]]][turn], D = ['LR', 'UD', 'RL', 'DU'][turn], up = turn % 2 === 1;
  e.turn = turn; e.pins.forEach((p, i) => { [p.x, p.y] = P[i]; p.dir = D[i]; }); e.solid = up ? [[-0.8, 0.5, 0.8, 3.5]] : [[0.5, -0.8, 3.5, 0.8]];
  const out = { led: 1.75, rheo: 1.3, ldr: 1.45, speaker: 1.4 }[e.shape] ?? 1.1, high = { led: 1.95, rheo: 1.65, cap: 1.45, ecap: 1.45, ldr: 1.8, battery: 1.5, speaker: 1.65, switch: 1.4, button: 1.6 }[e.shape] ?? 1.25;
  e.text = up ? [say(e.ref, out, e.value ? 1.45 : 2, 'start', { bold: true }), say(e.value, out, 2.6, 'start')] : [say([e.ref, e.value].filter(Boolean).join(' '), 2, -high)];
  e.text = e.text.filter(t => t.t); return e;
}
function box(e, extra = 0) {
  const side = k => e.pins.filter(p => p.side === k), L = side('L'), R = side('R'), T = side('T'), B = side('B'), step = p => e.pitch?.[p] ?? 2, max = l => Math.max(0, ...l.map(p => wide(p.name)));
  const gapT = Math.ceil(Math.max(3, max(T) + 1)), gapB = Math.ceil(Math.max(3, max(B) + 1)), head = Math.max(wide(e.ref), wide(e.value), wide(e.note)) + 1;
  const w = Math.ceil(Math.max(5, max(L) + max(R) + 2, head, T.length * gapT, B.length * gapB)), top = 1 + (T.length ? 1 : 0), headH = (e.note ? 3 : 2) + 1, rows = Math.max((L.length - 1) * step('L'), (R.length - 1) * step('R'), 0), h = top + headH + rows + 1 + (B.length ? 1 : 0) + extra;
  const y0 = top + headH; L.forEach((p, i) => Object.assign(p, { x: 0, y: y0 + i * step('L'), dir: 'L' })); R.forEach((p, i) => Object.assign(p, { x: w + 2, y: y0 + i * step('R'), dir: 'R' }));
  const across = (l, g, y, dir) => l.forEach((p, i) => Object.assign(p, { x: Math.round(1 + w / 2 + (i - (l.length - 1) / 2) * g), y, dir })); across(T, gapT, 0, 'U'); across(B, gapB, h + 2, 'D');
  e.body = [1, 1, w + 1, h + 1]; e.solid = [[0.6, 0.6, w + 1.4, h + 1.4]]; const c = 1 + w / 2; e.text = [say(e.ref, c, top + 0.9, 'middle', { bold: true }), say(e.value, c, top + 1.95), say(e.note, c, top + 2.95, 'middle', { dim: true })].filter(t => t.t); return e;
}
const SHAPES = {
  amp(e) { const P = { 'IN−': [0, 0, 'L'], 'IN+': [0, 4, 'L'], OUT: [7, 2, 'R'], 'V+': [3, -1, 'U'], 'V−': [3, 5, 'D'] }; for (const p of e.pins) [p.x, p.y, p.dir] = P[p.role]; e.solid = [[0.6, -1.4, 6.4, 5.4]]; e.text = [say(e.ref, 2.7, 1.55, 'middle', { bold: true, size: 0.9 }), say(e.value, 2.8, 2.55, 'middle', { size: 0.72 })]; },
  gate(e) { const two = e.pins.filter(p => p.io === 'in').length > 1; let i = 0; for (const p of e.pins) if (p.io === 'in') Object.assign(p, { x: 0, y: two ? 2 * i++ : 1, dir: 'L' }); else Object.assign(p, { x: 6, y: 1, dir: 'R' }); e.solid = [[0.6, -0.7, 5.5, 2.7]]; e.text = [say(e.ref, 3, -1.35, 'middle', { bold: true }), say(e.value, 3, 3.35)]; },
  trans(e) { const top = e.flip ? 'E' : 'C', P = { B: [0, 2, 'L'], [top]: [3, 0, 'U'], [top === 'C' ? 'E' : 'C']: [3, 4, 'D'] }; for (const p of e.pins) [p.x, p.y, p.dir] = P[p.role]; e.solid = [[0.6, 0.5, 3.9, 3.5]]; e.text = [say(e.ref, 4.2, 1.45, 'start', { bold: true }), say(e.value, 4.2, 2.6, 'start')]; },
  pot(e) { const P = { [e.flip ? 'b' : 'a']: [0, 0, 'U'], [e.flip ? 'a' : 'b']: [0, 4, 'D'], w: [3, 2, 'R'] }; for (const p of e.pins) [p.x, p.y, p.dir] = P[p.role]; e.solid = [[-0.8, 0.5, 2.5, 3.5]]; e.text = [say(e.ref, -1.1, 1.45, 'end', { bold: true }), say(e.value, -1.1, 2.6, 'end')]; },
  spdt(e) { const P = { A: [0, 0, 'L'], B: [0, 4, 'L'], common: [5, 2, 'R'] }; for (const p of e.pins) [p.x, p.y, p.dir] = P[p.role]; e.solid = [[0.6, -0.5, 4.4, 4.5]]; e.text = [say(e.ref, 2.5, -1.2, 'middle', { bold: true })]; },
  port(e) { Object.assign(e.pins[0], { x: 0, y: 0, dir: 'L' }); e.solid = [[0.3, -0.7, wide(e.label) + 1.5, 0.7]]; e.text = []; },
  box,
};

function partsToSymbols(doc, nets, spare, single, names) {
  const out = [], used = n => nets.uses[n] > 1;
  for (const part of doc.parts) {
    const d = PARTS[part.type]; if (!d || d.shape === 'board' || ['note', 'label', 'gnd', 'dmm', 'probe'].includes(part.type) || POWER_TYPES.has(part.type)) continue;
    const q = fullParams(part), n = nets.pins.get(part.id), base = { part: part.id, ref: part.ref ?? '', shape: d.shape }, pin = (i, o = {}) => ({ net: n[i], name: d.pins[i].n, num: d.shape === 'dip' ? i + 1 : null, src: [[part.id, i]], ...o }), add = (kind, o) => { const e = { ...base, kind, ...o }; out.push(e); return e; };
    if (!n.some(used)) { spare.push(`${part.ref ?? d.name}: not connected`); continue; }
    if (d.pins.length === 2 && d.shape !== 'block') { const unit = { resistor: 'Ω', ldr: '', cap: 'F', ecap: 'F' }[d.shape] ?? '', v = { r: 'r', c: 'c', l: 'l' }; let value = d.shape === 'led' ? q.color : ['switch', 'button', 'ldr'].includes(d.shape) ? '' : d.shape === 'speaker' ? fmt(q.r, 'Ω') : d.shape === 'inductor' ? fmt(q.l, 'H') : d.shape === 'cap' || d.shape === 'ecap' ? fmt(q.c, 'F') : d.shape === 'resistor' ? fmt(q.r, 'Ω') : d.tag?.(q) ?? ''; add('two', { pins: [pin(0), pin(1)], value: value.replace(' ', ''), ref: part.ref ?? { speaker: 'Speaker', battery: 'Battery' }[d.shape] ?? '' }); continue; }
    if (d.shape === 'pot') {
      const value = (q.taper === 'log' ? 'A' : 'B') + fmt(q.r, '').replace(' ', ''), [a, w, b] = [pin(0, { role: 'b' }), pin(1, { role: 'w' }), pin(2, { role: 'a' })];
      const joined = a.net === w.net ? [a, b] : b.net === w.net ? [b, a] : null, open = !used(a.net) ? [a, b] : !used(b.net) ? [b, a] : null;
      // two ends in use: draw a variable resistor
      if (joined || (open && used(w.net))) { const [x, far] = joined ?? open; if (used(far.net) || joined) { w.src = joined ? [...w.src, ...x.src] : w.src; w.name = 'wiper'; add('two', { shape: 'rheo', pins: [far, w], value: `${value} (pins ${[far.src[0][1] + 1, 2].sort().join('+')})` }); if (!joined) spare.push(`${part.ref} pin ${x.src[0][1] + 1}`); continue; } }
      add('pot', { pins: [b, w, a], value }); continue;
    }
    if (d.shape === 'spdt') { add('spdt', { pins: [0, 1, 2].map(i => pin(i, { role: d.pins[i].n })).filter(p => used(p.net) || p.role === 'common') }); continue; }
    if (d.sym) { add('trans', { sym: d.sym, value: d.tag(), flip: d.sym.endsWith('p'), pins: d.pins.map((p, i) => pin(i, { role: { D: 'C', G: 'B', S: 'E' }[p.n] ?? p.n })) }); continue; }
    if (part.type === 'opamp') { add('amp', { value: q.m, pins: [pin(1, { role: 'IN−' }), pin(0, { role: 'IN+' }), pin(2, { role: 'OUT' }), ...(q.pwr === 'pins' ? [pin(3, { role: 'V+' }), pin(4, { role: 'V−' })] : [])] }); continue; }
    // chips made of several identical blocks are split up
    const amp = (d.cat === 'Op-amps' && part.type !== 'lm386') || part.type === 'lm393' || part.type === 'lm339', gate = GATES[part.type], units = new Map(), rest = [];
    d.pins.forEach((p, i) => {
      let m = null; if (amp) m = p.n.match(/^(OUT|IN[+−])(?: ([A-D1-4]))?$/); else if (gate) m = p.n.match(/^([ABY])(\d)$/); else if (part.type === 'ssm2212') m = p.n.match(/^([CBE])(\d)$/); else if (['lm13700', 'v2164', 'ne556', '4066', '4016'].includes(part.type)) m = p.n.match(/^(.+) ([A-B1-4])$/);
      if (m) { const k = m[2] ?? ''; if (!units.has(k)) units.set(k, []); units.get(k).push([i, m[1]]); } else rest.push(i);
    });
    const letter = k => /\d/.test(k) ? 'ABCDEF'[k - 1] : k, unusedPins = [];
    for (const [k, l] of [...units].sort()) {
      if (!l.some(([i]) => used(n[i]))) { unusedPins.push(...l.map(([i]) => i + 1)); continue; } const o = { ref: base.ref + letter(k), value: d.chip };
      if (amp) add('amp', { ...o, pins: l.map(([i, r]) => pin(i, { role: r })) });
      else if (gate) add('gate', { ...o, gate, schmitt: /40106|4093/.test(part.type), pins: l.map(([i, r]) => pin(i, { io: r === 'Y' ? 'out' : 'in' })) });
      else if (part.type === 'ssm2212') add('trans', { ...o, sym: 'npn', pins: l.map(([i, r]) => pin(i, { role: r })) });
      else add('box', { ...o, pins: l.filter(([i]) => used(n[i])).map(([i, r]) => pin(i, { name: r })) });
    }
    const live = rest.filter(i => used(n[i])); unusedPins.push(...rest.filter(i => !used(n[i]) && d.shape === 'dip').map(i => i + 1)); if (unusedPins.length) spare.push(`${base.ref} pin${unusedPins.length > 1 ? 's' : ''} ${unusedPins.sort((a, b) => a - b).join(', ')}`);
    if (!live.length) continue; const gear = { fgen: ['Signal generator', d.sub?.(q)], keyboard: ['Keyboard', 'CV and gate'], 'audio-out': ['Audio out', ''], 'audio-in': ['Audio player', ''], 'euro-power': ['Eurorack power', '']}[part.type];
    add('box', { ref: gear?.[0] ?? base.ref, value: gear ? gear[1] : d.chip ?? d.tag?.(q) ?? d.label ?? d.name, note: units.size ? 'power' : '', gear: !!gear, type: part.type, pins: live.filter(i => !(gear && d.pins[i].gnd && part.type !== 'euro-power')).map(i => pin(i)) });
  }
  for (const n of single) out.push({ kind: 'port', ref: '', shape: 'port', label: names.get(n), pins: [{ net: n, io: 'in', src: [] }] });
  return out;
}

// ---------- the sheet
export function makeDiagram(doc) {
  const nets = netlist(doc), power = new Map([[0, { t: 'GND', kind: 'gnd' }]]), taken = new Map(), names = new Map(), spare = [];
  const unique = t => { const k = t.toLowerCase(), n = (taken.get(k) ?? 0) + 1; taken.set(k, n); return n > 1 ? `${t} (${n})` : t; };
  const rail = (net, t, own) => { if (!power.has(net) && nets.uses[net] > 1) { t = t.replace(/\s/g, '').replace(/^(?![+−-])/, '+').replace(/^-/, '−'); if (own) t = unique(t); else if (!taken.has(t.toLowerCase())) taken.set(t.toLowerCase(), 1); power.set(net, { t, kind: t[0] === '−' ? 'neg' : 'pos' }); } };
  for (const p of doc.parts) { const n = nets.pins.get(p.id), d = PARTS[p.type]; if (!n) continue; if (POWER_TYPES.has(p.type)) rail(n[0], d.tag(fullParams(p))); else if (p.type === 'euro-power') [0, 2, 3].forEach(i => rail(n[i], d.pins[i].n)); }
  for (const p of doc.parts) { const n = nets.pins.get(p.id); if (p.type === 'battery') { rail(n[0], fmt(fullParams(p).v, 'V'), true); if (n[1] !== 0) rail(n[1], 'Battery −', true); } }
  for (const p of doc.parts) if (REGULATED[p.type]) rail(nets.pins.get(p.id)[PARTS[p.type].pins.findIndex(q => q.n === 'OUT')], REGULATED[p.type], true);
  // a name used in two places in the drawing was meant as a label, so keep it one
  const cut = new Set(), seen = new Map(); for (const p of doc.parts) if (p.type === 'label' && (p.p.text || '').trim()) { const n = nets.pins.get(p.id)[0]; if (power.has(n)) continue; if (!names.has(n)) names.set(n, unique(p.p.text.trim())); seen.set(n, (seen.get(n) ?? 0) + 1); if (seen.get(n) > 1) cut.add(n); }
  let auto = 0, best = null; const label = n => { if (!names.has(n)) names.set(n, unique('N' + ++auto)); cut.add(n); };
  for (let tries = 0; tries < 40; tries++) {
    const sp = [], flag = n => power.get(n) ?? (cut.has(n) ? { t: names.get(n), kind: 'label' } : null), sheets = groups(partsToSymbols(doc, nets, sp, [...seen.keys()].filter(n => !cut.has(n) && nets.uses[n] > 1), names), flag).map(g => arrange(g, flag)); const bad = sheets.map(s => s.bad).filter(b => b !== null);
    best = { sheets, spare: sp }; if (!bad.length) break; bad.forEach(label);
  }
  return finish(best.sheets, { name: doc.name || 'Untitled', spare: best.spare, names, cut });
}

/** joins two-lead parts to the pin they hang from, then splits the rest into separate circuits */
function groups(els, flag) {
  const uses = new Map(); for (const e of els) for (const p of e.pins) { if (flag(p.net)) continue; if (!uses.has(p.net)) uses.set(p.net, []); uses.get(p.net).push([e, p]); }
  for (const e of els) { for (const p of e.pins) { const f = flag(p.net), r = p.name; if (e.kind === 'box') p.side = e.type === 'audio-out' ? 'L' : e.type === 'euro-power' ? (f?.kind === 'pos' ? 'T' : 'B') : REGULATED[e.type] || e.type === 'lm317' ? (r === 'IN' ? 'L' : r === 'OUT' ? 'R' : 'B') : f && f.kind !== 'label' && (SUPPLY_PIN.test(r) || e.note === 'power') ? (f.kind === 'pos' ? 'T' : 'B') : e.gear || OUT_PIN.test(r) || r === 'BUF IN' ? 'R' : 'L'; p.io ??= e.kind === 'box' ? (p.side === 'R' && r !== 'BUF IN' ? 'out' : 'in') : e.kind === 'two' ? 'any' : /^(OUT|w|common|C)$/.test(p.role) ? 'out' : 'in'; } if (e.kind === 'trans') { const c = e.pins.find(p => p.role === 'C'), s = e.pins.find(p => p.role === 'E'); if (flag(c.net)?.kind !== undefined && !flag(s.net)) { c.io = 'in'; s.io = 'out'; } } }
  for (const e of els) if (e.kind === 'pot') { const v = k => ({ pos: 2, gnd: 0, neg: -1 })[flag(e.pins.find(p => p.role === k).net)?.kind] ?? 1; e.flip = v('a') < v('b'); }
  const gone = new Set(), isShunt = e => e.kind === 'two' && !e.host && e.pins.filter(p => flag(p.net)).length === 1;
  for (const e of els) if (e.kind !== 'two') for (const p of e.pins) {
    const l = uses.get(p.net); if (!l) continue; const vertical = (e.kind === 'trans' && p.role !== 'B') || (e.kind === 'pot' && p.role !== 'w') || p.side === 'T' || p.side === 'B', dirUp = e.kind === 'trans' ? (p.role === 'C') !== !!e.flip : p.role === (e.flip ? 'b' : 'a') || p.side === 'T';
    if (!vertical && l.length !== 2) continue; const hit = l.find(([o]) => o !== e && isShunt(o) && !gone.has(o) && (!vertical || l.length === 2 || (flag(o.pins.find(q => flag(q.net)).net).kind === 'pos') === dirUp)); if (!hit) continue;
    gone.add(hit[0]); hit[0].host = e; (e.hang ??= []).push([p, hit[0]]);
  }
  const list = els.filter(e => !gone.has(e)); for (const e of list) place(e, flag);
  const id = new Map(list.map((e, i) => [e, i])), par = list.map((_, i) => i), find = i => par[i] === i ? i : (par[i] = find(par[i])), first = new Map();
  for (const e of list) for (const p of e.pins) { if (flag(p.net)) continue; if (first.has(p.net)) par[find(id.get(e))] = find(first.get(p.net)); else first.set(p.net, id.get(e)); }
  const g = new Map(); for (const e of list) { const k = find(id.get(e)); if (!g.has(k)) g.set(k, []); g.get(k).push(e); } return [...g.values()];
}
/** works out the pin positions of a symbol, with everything that hangs from it and its supply flags */
function place(e, flag, turn) {
  if (e.kind === 'two') { if (turn === undefined) { const s = e.pins.findIndex(p => flag(p.net)), k = s < 0 ? null : flag(e.pins[s].net).kind; e.up = s >= 0 && !flag(e.pins[1 - s].net) && k !== 'label'; turn = s >= 0 && flag(e.pins[1 - s].net) ? (['pos', 'label'].includes(flag(e.pins[0].net).kind) && flag(e.pins[1].net).kind !== 'pos' ? 1 : flag(e.pins[1].net).kind === 'pos' ? 3 : 1) : e.up ? (k === 'pos') === (s === 0) ? 1 : 3 : 0; } twoLead(e, turn); }
  else { if (e.kind === 'box') { const busy = {}; for (const s of 'LR') busy[s] = e.pins.some(p => p.side === s && (e.hang?.some(h => h[0] === p) || flag(p.net)?.kind === 'gnd')) ? 3 : 2; e.pitch = busy; e.pins.sort((a, b) => a.name[0] === 'Q' && b.name[0] === 'Q' ? a.name.localeCompare(b.name, 'en', { numeric: true }) : (a.name === 'IOUT' || a.name === 'OUT' ? 0 : a.name === 'BUF IN' ? 1 : 2) - (b.name === 'IOUT' || b.name === 'OUT' ? 0 : b.name === 'BUF IN' ? 1 : 2)); } SHAPES[e.kind](e); }
  e.items = [{ e, x: 0, y: 0 }]; for (const [p, h] of e.hang ?? []) { const i = h.pins.findIndex(q => q.net === p.net && !flag(q.net)), d = p.dir; twoLead(h, d === 'D' ? (i ? 3 : 1) : d === 'U' ? (i ? 1 : 3) : d === 'R' ? (i ? 2 : 0) : i ? 0 : 2); const q = h.pins[i]; e.items.push({ e: h, x: p.x - q.x, y: p.y - q.y }); }
  e.ports = []; e.block = []; e.flags = [];
  for (const { e: s, x, y } of e.items) {
    for (const r of [...s.solid, ...s.text.map(textBox)]) e.block.push([r[0] + x, r[1] + y, r[2] + x, r[3] + y]);
    for (const p of s.pins) { const f = flag(p.net), q = { x: p.x + x, y: p.y + y, dir: p.dir, net: p.net, io: p.io, flag: !!f, src: p.src }; e.ports.push(q); if (f) { const g = { ...f, x: q.x, y: q.y, dir: q.dir }; e.flags.push(g); e.block.push(flagBox(g)); } }
  }
  const all = [...e.block, ...e.ports.map(p => [p.x, p.y, p.x, p.y])], m = (i, f) => f(...all.map(b => b[i])); e.box = [Math.floor(m(0, Math.min)), Math.floor(m(1, Math.min)), Math.ceil(m(2, Math.max)), Math.ceil(m(3, Math.max))];
}
function flagBox({ x, y, dir, kind, t }) {
  if (kind === 'gnd') return dir === 'L' ? [x - 1.8, y - 0.1, x + 0.1, y + 1.2] : dir === 'R' ? [x - 0.1, y - 0.1, x + 1.8, y + 1.2] : dir === 'U' ? [x - 0.8, y - 1.2, x + 0.8, y + 0.1] : [x - 0.8, y - 0.1, x + 0.8, y + 1.2];
  const w = wide(t) + 1.4; return dir === 'L' ? [x - w, y - 0.65, x + 0.1, y + 0.65] : dir === 'R' ? [x - 0.1, y - 0.65, x + w, y + 0.65] : dir === 'U' ? [x - w / 2, y - 1.9, x + w / 2, y + 0.1] : [x - w / 2, y - 0.1, x + w / 2, y + 1.9];
}

// ---------- columns and rows
function arrange(els, flag) {
  const nets = new Map(); for (const e of els) for (const p of e.ports) if (!p.flag) { if (!nets.has(p.net)) nets.set(p.net, []); const l = nets.get(p.net); if (!l.some(o => o.e === e && o.p.x === p.x && o.p.y === p.y)) l.push({ e, p }); }
  const main = els.filter(e => !e.up), col = new Map(), pos = new Map(), queue = [], isOut = o => o.p.io === 'out' && !o.e.up;
  const seed = main.find(e => e.type === 'audio-out') ?? els.find(e => e.shape === 'speaker') ?? main.find(e => e.ports.some(p => p.flag && p.io === 'out')) ?? main.find(e => e.ports.some(p => p.io === 'out')) ?? els[0];
  // does this two-lead part lead back, through other two-lead parts, to an output that is not placed yet?
  const fed = (e, m, seen = new Set()) => { if (m === undefined || pos.has(m) || seen.has(m)) return false; seen.add(m); const l = nets.get(m); return l.some(isOut) || l.some(o => o.e !== e && !o.e.up && o.e.kind === 'two' && fed(o.e, o.e.ports.find(q => q.net !== m && !q.flag)?.net, seen)); };
  const visit = (n, at, from) => { if (!pos.has(n)) { pos.set(n, at); queue.push([n, from]); } };
  const put = (e, c) => { if (col.has(e)) return; col.set(e, c);
    // a part from an output back to an input of the same amplifier belongs beside it
    if (e.kind !== 'two') for (const o of main) if (o.kind === 'two' && !col.has(o)) { const l = o.ports.map(p => p.flag ? [] : e.ports.filter(q => q.net === p.net)); if ((l[0].some(q => q.io === 'out') && l[1].some(q => q.io !== 'out')) || (l[1].some(q => q.io === 'out') && l[0].some(q => q.io !== 'out'))) { col.set(o, c); o.back = true; } }
    for (const p of e.ports) if (!p.flag && p.io !== 'any') visit(p.net, p.io === 'out' ? c + 1 : c - 1, p.io === 'out' ? 'L' : 'R'); };
  if (seed.up) visit(seed.ports.find(p => !p.flag).net, 1, 'R'); else put(seed, 0); if (seed.kind === 'two' && !seed.up) for (const p of seed.ports) if (!p.flag) visit(p.net, seed.ports.indexOf(p) ? 1 : -1, 'R');
  while (queue.length) {
    const [n, from] = queue.shift(), at = pos.get(n), l = nets.get(n).filter(o => !o.e.up); for (const o of l) if (isOut(o)) put(o.e, at - 1); const drv = l.filter(isOut).map(o => o.e);
    for (const { e, p } of l) { if (col.has(e)) continue; if (e.kind !== 'two') { put(e, at + 1); continue; } const m = e.ports.find(q => q.net !== n && !q.flag)?.net, back = m !== undefined && drv.some(d => d.ports.some(q => q.net === m)), left = back || (!drv.length && (from === 'R' || fed(e, m))), c = at + (left ? -1 : 1); col.set(e, c); if (m !== undefined) visit(m, at + (left ? -2 : 2), left ? 'R' : 'L'); e.back = back; }
  }
  for (const e of main) if (!col.has(e)) col.set(e, 0);
  // turn two-lead parts so that the lead nearer the input is on the left
  for (const e of main) if (e.kind === 'two' && !e.ports.every(p => p.flag)) { const at = e.pins.map(p => flag(p.net) ? null : pos.get(p.net)), c = col.get(e), k = at.map((v, i) => v ?? (at[1 - i] > c ? c - 1 : c + 1)); place(e, flag, k[0] <= k[1] ? 0 : 2); }
  for (const [n, l] of nets) { const s = []; for (const e of els) for (const p of e.ports) if (!p.flag && p.net === n && !s.some(o => o.e === e && o.p.x === p.x && o.p.y === p.y)) s.push({ e, p }); l.splice(0, l.length, ...s); }
  // parts from a wire to a supply stand upright in the gap between columns
  const lanes = new Map(), lane = k => { if (!lanes.has(k)) lanes.set(k, []); return lanes.get(k); }; for (const e of main) lane(col.get(e) * 100).push(e);
  for (const [n, l] of nets) { const c = { pos: 0, neg: 0 }; for (const { e } of l) if (e.up) { const down = flag(e.pins.find(p => flag(p.net)).net).kind !== 'pos'; e.down = down; lane((pos.get(n) ?? 0) * 100 + 1 + c[down ? 'neg' : 'pos']++).push(e); } }
  const keys = [...lanes.keys()].sort((a, b) => a - b), GAP = 2; for (const e of els) e.y = 0;
  const settle = l => { // closest rows to the wanted ones without overlap
    l.sort((a, b) => a.want - b.want); const blocks = []; let off = 0; l.forEach((e, i) => { if (i) off += l[i - 1].box[3] - e.box[1] + GAP; e.off = off; blocks.push({ s: e.want - off, n: 1, l: [e] }); while (blocks.length > 1 && blocks.at(-2).s / blocks.at(-2).n > blocks.at(-1).s / blocks.at(-1).n) { const b = blocks.pop(), a = blocks.at(-1); a.s += b.s; a.n += b.n; a.l.push(...b.l); } }); for (const b of blocks) for (const e of b.l) e.y = Math.round(b.s / b.n) + e.off;
  };
  const median = l => { l.sort((a, b) => a - b); const m = l.length >> 1; return l.length % 2 ? l[m] : (l[m - 1] + l[m]) / 2; };
  for (let r = 0; r < 14; r++) for (const k of r % 2 ? keys : [...keys].reverse()) {
    const l = lanes.get(k); for (const e of l) {
      const w = []; for (const p of e.ports) if (!p.flag) { const o = nets.get(p.net).filter(o => o.e !== e && (e.up || !o.e.up)); for (const q of o) if (e.up || e.back || col.get(q.e) !== col.get(e)) w.push(q.e.y + q.p.y - p.y + (e.up ? (q.e.up ? 0 : e.down ? 2 : -2) : e.back && col.get(q.e) === col.get(e) ? -3 : 0)); }
      if (!w.length) for (const p of e.ports) if (!p.flag) for (const q of nets.get(p.net)) if (q.e !== e) w.push(q.e.y + q.p.y - p.y);
      e.want = w.length ? median(w) : e.y;
    } settle(l);
  }
  let x = 0; const count = new Map(); for (const n of nets.keys()) { const c = pos.get(n) ?? 0; count.set(c, (count.get(c) ?? 0) + 1); }
  keys.forEach((k, i) => { const l = lanes.get(k), a = Math.min(...l.map(e => e.box[0])), b = Math.max(...l.map(e => e.box[2])), up = l[0].up; if (i) x += up ? 2 : 2 + Math.ceil((count.get(k / 100 - 1) ?? 0) * 0.6); for (const e of l) e.x = up ? x - a : Math.round(x + (b - a - (e.box[2] - e.box[0])) / 2 - e.box[0]); x += b - a + (up ? 0 : 2 + Math.ceil((count.get(k / 100 + 1) ?? 0) * 0.6)); });
  return route(els, nets);
}

// ---------- wires
function route(els, nets) {
  const M = 8, X0 = Math.min(...els.map(e => e.x + e.box[0])) - M, Y0 = Math.min(...els.map(e => e.y + e.box[1])) - M, W = Math.max(...els.map(e => e.x + e.box[2])) + M - X0 + 1, H = Math.max(...els.map(e => e.y + e.box[3])) + M - Y0 + 1, N = W * H, at = (x, y) => (y - Y0) * W + x - X0;
  const wall = new Uint8Array(N), owner = new Int32Array(N).fill(-1), way = new Uint8Array(N); // way: 1 straight across, 2 straight up/down, 4 corner, joint or pin, 8 crossed by another wire
  for (const e of els) { for (const b of e.block) for (let y = Math.ceil(b[1] + 0.05); y <= b[3] - 0.05; y++) for (let x = Math.ceil(b[0] + 0.05); x <= b[2] - 0.05; x++) wall[at(x + e.x, y + e.y)] = 1; }
  for (const e of els) for (const p of e.ports) { const i = at(e.x + p.x, e.y + p.y); wall[i] = p.flag ? 1 : 0; owner[i] = p.net; way[i] = 4; }
  const order = [...nets].map(([n, l]) => { const xs = l.map(o => o.e.x + o.p.x), ys = l.map(o => o.e.y + o.p.y); return { n, l, size: Math.max(...xs) - Math.min(...xs) + Math.max(...ys) - Math.min(...ys) }; }).sort((a, b) => a.size - b.size), wires = [], dots = []; let bad = null, worst = 0;
  const STEP = [1, W, -1, -W], cost = new Float64Array(N * 4), prev = new Int32Array(N * 4);
  for (const { n, l, size } of order) {
    const pins = [...new Set(l.map(o => at(o.e.x + o.p.x, o.e.y + o.p.y)))], tree = new Set([pins[0]]), left = new Set(pins.slice(1)), edges = new Set(); let len = 0, ok = true;
    while (left.size) {
      const goals = [...left].map(i => [i % W, i / W | 0]), h = i => { const x = i % W, y = i / W | 0; let b = 1e9; for (const [a, c] of goals) b = Math.min(b, Math.abs(a - x) + Math.abs(c - y)); return b; };
      cost.fill(Infinity); prev.fill(-1); const heap = new Heap(); for (const i of tree) if (!(way[i] & 8)) for (let d = 0; d < 4; d++) { cost[i * 4 + d] = 0; heap.push(h(i), i * 4 + d); }
      let end = -1; while (heap.n) {
        const [f, s] = heap.pop(), i = s >> 2, d = s & 3; if (f > cost[s] + h(i) + 1e-6) continue; if (left.has(i)) { end = s; break; }
        for (let t = 0; t < 4; t++) {
          if ((t + 2) % 4 === d && !tree.has(i)) continue; const foreign = owner[i] >= 0 && owner[i] !== n; if (foreign && t !== d) continue; // cross other wires only straight on
          const j = i + STEP[t], x = j % W, y = j / W | 0; if (x < 1 || y < 1 || x > W - 2 || y > H - 2 || wall[j]) continue; let c = 1 + (t !== d ? 2.5 : 0);
          if (owner[j] >= 0 && owner[j] !== n) { if (way[j] & 12 || way[j] !== (t % 2 ? 1 : 2)) continue; c += 5; } else if (owner[j] === n && tree.has(j)) continue;
          const u = j * 4 + t, v = cost[s] + c; if (v < cost[u]) { cost[u] = v; prev[u] = s; heap.push(v + h(j), u); }
        }
      }
      if (end < 0) { ok = false; break; }
      const path = []; for (let s = end; s >= 0; s = prev[s]) path.push(s >> 2); left.delete(end >> 2); path.reverse(); len += path.length - 1;
      path.forEach((i, k) => { tree.add(i); if (k) edges.add(Math.min(path[k - 1], i) + ':' + (Math.abs(path[k - 1] - i) === 1 ? 1 : W)); if (owner[i] >= 0 && owner[i] !== n) { way[i] |= 8; return; } owner[i] = n; const a = k ? i - path[k - 1] : 0, b = k < path.length - 1 ? path[k + 1] - i : 0; way[i] |= a && b && a === b ? (Math.abs(a) === 1 ? 1 : 2) : 4; if (way[i] === 3) way[i] |= 4; });
    }
    if (!ok || len > (l.length > 2 ? 150 : 90)) { const s = (ok ? 0 : 1e4) + len + size; if (s > worst) { worst = s; bad = n; } if (!ok) continue; }
    trace(edges, new Set(pins), l, W, (i, dot) => [i % W + X0, (i / W | 0) + Y0]).forEach(w => w.dot ? dots.push(w.dot) : wires.push({ net: n, pts: w }));
  }
  const xs = els.flatMap(e => [e.x + e.box[0], e.x + e.box[2]]).concat(wires.flatMap(w => w.pts.map(p => p[0]))), ys = els.flatMap(e => [e.y + e.box[1], e.y + e.box[3]]).concat(wires.flatMap(w => w.pts.map(p => p[1])));
  return { els, wires, dots, bad, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
}
/** turns the grid edges of one net into lines between joints */
function trace(edges, pins, l, W, xy) {
  const adj = new Map(), add = (a, b) => { if (!adj.has(a)) adj.set(a, []); adj.get(a).push(b); }; for (const e of edges) { const [a, s] = e.split(':').map(Number); add(a, a + s); add(a + s, a); }
  const out = [], stop = i => adj.get(i).length !== 2 || pins.has(i), done = new Set();
  for (const [a, next] of adj) if (stop(a)) for (const b of next) { if (done.has(a + '>' + b)) continue; let p = a, q = b; const path = [a]; while (true) { path.push(q); if (stop(q)) break; const r = adj.get(q).find(z => z !== p); p = q; q = r; } done.add(a + '>' + b); done.add(q + '>' + path.at(-2)); out.push(path.filter((v, i) => !i || i === path.length - 1 || v - path[i - 1] !== path[i + 1] - v).map(xy)); }
  const legs = new Map(); for (const o of l) { const k = [o.e.x + o.p.x, o.e.y + o.p.y] + ''; legs.set(k, o.e.ports.filter(p => p.x === o.p.x && p.y === o.p.y).length); }
  for (const [i, n] of adj) if (n.length + (pins.has(i) ? legs.get(xy(i) + '') ?? 1 : 0) > 2) out.push({ dot: xy(i) }); return out;
}
class Heap { constructor() { this.k = []; this.v = []; this.n = 0; } push(k, v) { let i = this.n++; while (i) { const p = (i - 1) >> 1; if (this.k[p] <= k) break; this.k[i] = this.k[p]; this.v[i] = this.v[p]; i = p; } this.k[i] = k; this.v[i] = v; } pop() { const r = [this.k[0], this.v[0]], k = this.k[--this.n], v = this.v[this.n]; let i = 0; while (true) { let c = 2 * i + 1; if (c >= this.n) break; if (c + 1 < this.n && this.k[c + 1] < this.k[c]) c++; if (this.k[c] >= k) break; this.k[i] = this.k[c]; this.v[i] = this.v[c]; i = c; } this.k[i] = k; this.v[i] = v; return r; } }

/** puts the separate circuits side by side on one sheet */
function finish(sheets, info) {
  const PAD = 4, size = s => [s.box[2] - s.box[0] + PAD, s.box[3] - s.box[1] + PAD]; sheets.sort((a, b) => size(b)[1] - size(a)[1] || size(b)[0] - size(a)[0]); const area = sheets.reduce((n, s) => n + size(s)[0] * size(s)[1], 0), W = Math.max(48, ...sheets.map(s => size(s)[0]), Math.sqrt(area * 1.9));
  const shelves = []; for (const s of sheets) { const [w, h] = size(s); let put = false; for (const r of shelves) { const c = r.cols.find(c => w <= c.w && c.h + h <= r.h); if (c) { s.at = [c.x, r.y + c.h]; c.h += h; put = true; break; } if (r.x + w <= W) { s.at = [r.x, r.y]; r.cols.push({ x: r.x, w, h }); r.x += w; put = true; break; } } if (!put) { const y = shelves.length ? shelves.at(-1).y + shelves.at(-1).h : 0; shelves.push({ y, h, x: w, cols: [{ x: 0, w, h }] }); s.at = [0, y]; } }
  const d = { ...info, symbols: [], flags: [], ports: [], wires: [], dots: [], w: Math.max(...shelves.map(r => r.x), 0), h: shelves.length ? shelves.at(-1).y + shelves.at(-1).h : 0 };
  for (const s of sheets) { const dx = s.at[0] - s.box[0] + PAD / 2, dy = s.at[1] - s.box[1] + PAD / 2; for (const e of s.els) { for (const i of e.items) d.symbols.push({ e: i.e, x: i.x + e.x + dx, y: i.y + e.y + dy }); for (const f of e.flags) d.flags.push({ ...f, x: f.x + e.x + dx, y: f.y + e.y + dy }); for (const p of e.ports) d.ports.push({ x: p.x + e.x + dx, y: p.y + e.y + dy, src: p.src, net: p.net }); } for (const w of s.wires) d.wires.push(w.pts.map(([x, y]) => [x + dx, y + dy])); for (const [x, y] of s.dots) d.dots.push([x + dx, y + dy]); }
  return d;
}

// ---------- SVG
const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]), L = (...p) => `<path d="M${p.map(q => q.join(' ')).join('L')}"/>`;
const write = (t, x, y, a = 'middle', { bold, dim, size = 1, turn } = {}) => `<text x="${x}" y="${+(y + 0.33 * size).toFixed(2)}" text-anchor="${a}"${bold ? ' font-weight="600"' : ''}${dim ? ' fill="#5d6873"' : ''} font-size="${+(0.95 * size).toFixed(2)}"${turn ? ` transform="rotate(${turn} ${x} ${y})"` : ''}>${esc(t)}</text>`;
const ARROW = (x, y, a, s = 0.55) => `<path class="f" d="M${x} ${y}l${(Math.cos(a + 2.65) * s).toFixed(3)} ${(Math.sin(a + 2.65) * s).toFixed(3)}L${(x + Math.cos(a - 2.65) * s).toFixed(3)} ${(y + Math.sin(a - 2.65) * s).toFixed(3)}Z"/>`;
const ZIG = 'M0 0H1L1.17 -.5L1.5 .5L1.83 -.5L2.17 .5L2.5 -.5L2.83 .5L3 0H4', DIODE = `${L([0, 0], [4, 0])}<path class="f" d="M1.45 -.6V.6L2.5 0Z"/><path d="M2.5 -.65V.65"/>`;
const BODY = { // two-lead parts, first lead at 0,0 and second at 4,0
  resistor: () => `<path d="${ZIG}"/>`, rheo: () => `<path d="${ZIG}"/>${L([1.1, 1], [2.9, -0.85])}${ARROW(2.9, -0.85, -0.8)}`, ldr: () => `<path d="${ZIG}"/><circle cx="2" cy="0" r="1.15"/>${L([0.5, -1.7], [1.1, -1.1])}${ARROW(1.1, -1.1, 0.785, 0.4)}`,
  cap: () => `${L([0, 0], [1.75, 0])}${L([2.25, 0], [4, 0])}<path class="b" d="M1.75 -.8V.8M2.25 -.8V.8"/>`, ecap: () => `${L([0, 0], [1.75, 0])}${L([2.2, 0], [4, 0])}<path class="b" d="M1.75 -.8V.8M2.5 -.8Q1.95 0 2.5 .8"/>${L([0.85, -0.55], [1.35, -0.55])}${L([1.1, -0.8], [1.1, -0.3])}`,
  inductor: () => '<path d="M0 0H1A.25 .25 0 0 1 1.5 0A.25 .25 0 0 1 2 0A.25 .25 0 0 1 2.5 0A.25 .25 0 0 1 3 0H4"/>', diode: () => DIODE, led: () => `${DIODE}${L([1.8, -0.75], [2.3, -1.25])}${ARROW(2.3, -1.25, -0.785, 0.35)}${L([2.4, -0.75], [2.9, -1.25])}${ARROW(2.9, -1.25, -0.785, 0.35)}`, zener: () => `${DIODE}${L([2.5, -0.65], [2.2, -0.85])}${L([2.5, 0.65], [2.8, 0.85])}`,
  battery: () => `${L([0, 0], [1.6, 0])}${L([2.4, 0], [4, 0])}<path d="M1.6 -.9V.9M2.13 -.9V.9"/><path class="b" d="M1.87 -.45V.45M2.4 -.45V.45"/>${L([0.85, -0.6], [1.25, -0.6])}${L([1.05, -0.8], [1.05, -0.4])}`, speaker: () => `${L([0, 0], [1.4, 0])}${L([2.6, 0], [4, 0])}<rect x="1.4" y="-.4" width="1.2" height=".7"/><path d="M1.4 -.4L.9 -1.05H3.1L2.6 -.4"/>`,
  switch: () => `${L([0, 0], [1, 0], [2.8, -0.75])}${L([3, 0], [4, 0])}<circle class="f" cx="1" cy="0" r=".14"/><circle class="f" cx="3" cy="0" r=".14"/>`, button: () => `${L([0, 0], [1.1, 0])}${L([2.9, 0], [4, 0])}${L([1, -0.5], [3, -0.5])}${L([2, -0.5], [2, -1])}<circle class="f" cx="1.1" cy="0" r=".14"/><circle class="f" cx="2.9" cy="0" r=".14"/>`,
};
const pinNum = p => p.num ? write(p.num, p.dir === 'L' ? p.x + 0.45 : p.dir === 'R' ? p.x - 0.45 : p.x + 0.42, p.dir === 'U' ? p.y + 0.55 : p.dir === 'D' ? p.y - 0.55 : p.y - 0.42, 'middle', { size: 0.62, dim: true }) : '';
const DRAW = {
  port(e) { return drawFlag({ x: 0, y: 0, dir: 'R', kind: 'label', t: e.label }); },
  two(e) { const v = e.turn % 2, flip = e.turn === 2 ? 'translate(4 0) rotate(180)' : e.turn === 1 ? 'rotate(90)' : e.turn === 3 ? 'translate(0 4) rotate(-90)' : ''; return `<g${flip ? ` transform="${flip}"` : ''}>${(BODY[e.shape] ?? BODY.resistor)()}</g>`; },
  amp(e) { return `<path class="s" d="M1 -1V5L6 2Z"/>${e.pins.map(p => p.role === 'OUT' ? L([6, 2], [7, 2]) : p.role === 'V+' ? L([3, -1], [3, 0.2]) : p.role === 'V−' ? L([3, 5], [3, 3.8]) : L([0, p.y], [1, p.y])).join('')}${write('−', 1.6, 0)}${write('+', 1.6, 4)}${e.pins.map(pinNum).join('')}`; },
  gate(e) {
    const inv = /^n/.test(e.gate) , ins = e.pins.filter(p => p.io === 'in'), k = e.gate; let s; const tip = k === 'not' || k === 'buf' ? 4.4 : 4.5;
    if (k === 'not' || k === 'buf') s = '<path class="s" d="M1.5 -.7V2.7L4.4 1Z"/>'; else if (k === 'nand' || k === 'and') s = '<path class="s" d="M1.4 -.7H2.8A1.7 1.7 0 0 1 2.8 2.7H1.4Z"/>'; else s = `<path class="s" d="M1.3 -.7Q2 1 1.3 2.7H2.2Q3.9 2.6 4.5 1Q3.9 -.6 2.2 -.7Z"/>${/^xn?or$/.test(k) ? '<path d="M.95 -.7Q1.65 1 .95 2.7"/>' : ''}`;
    return `${s}${ins.map(p => L([0, p.y], [1.5, p.y])).join('')}${inv ? `<circle class="s" cx="${tip + 0.27}" cy="1" r=".27"/>` : ''}${L([tip + (inv ? 0.54 : 0), 1], [6, 1])}${e.schmitt ? '<path class="t" d="M1.95 1.35H2.6V.65H3.1M2.3 1.35V.65H2.6"/>' : ''}${e.pins.map(pinNum).join('')}`;
  },
  trans(e) {
    const p = e.flip, bj = e.sym.length === 3, y = v => p ? 4 - v : v, line = (...l) => L(...l.map(([a, b]) => [a, y(b)])); let s = '<circle class="s" cx="2.4" cy="2" r="1.55"/>';
    if (bj) { s += `${L([0, 2], [1.7, 2])}<path class="b" d="M1.7 1.1V2.9"/>${line([1.7, 1.65], [3, 0.95], [3, 0])}${line([1.7, 2.35], [3, 3.05], [3, 4])}`; const a = Math.atan2(0.7, 1.3); s += p ? ARROW(1.95, y(2.48), Math.PI - a) : ARROW(2.85, 2.97, a); }
    else if (e.sym.startsWith('jfet')) s += `${L([0, 2], [1.8, 2])}<path class="b" d="M1.8 1V3"/>${line([1.8, 1.35], [3, 1.35], [3, 0])}${line([1.8, 2.65], [3, 2.65], [3, 4])}${ARROW(p ? 0.95 : 1.75, 2, p ? Math.PI : 0)}`;
    else s += `${L([0, 2], [1.45, 2])}<path d="M1.45 1.1V2.9"/><path class="b" d="M1.8 .95V1.5M1.8 1.72V2.28M1.8 2.5V3.05"/>${line([1.8, 1.25], [3, 1.25], [3, 0])}${line([1.8, 2.75], [3, 2.75], [3, 4])}${L([1.8, 2], [3, 2], [3, y(2.75)])}${p ? ARROW(2.6, 2, 0) : ARROW(1.9, 2, Math.PI)}`;
    return s + (e.pins[0].num ? e.pins.map(q => pinNum(q)).join('') : '');
  },
  pot(e) { return `<g transform="rotate(90)"><path d="${ZIG}"/></g>${L([3, 2], [0.65, 2])}${ARROW(0.6, 2, Math.PI)}${write(e.flip ? '1' : '3', 0.4, 0.45, 'middle', { size: 0.62, dim: true })}${write(e.flip ? '3' : '1', 0.4, 3.55, 'middle', { size: 0.62, dim: true })}`; },
  spdt(e) { return `${L([0, 0], [1.3, 0])}${L([0, 4], [1.3, 4])}${L([5, 2], [3.6, 2], [1.5, 0.3])}<circle class="f" cx="1.3" cy="0" r=".16"/><circle class="f" cx="1.3" cy="4" r=".16"/><circle class="f" cx="3.6" cy="2" r=".16"/>${write('A', 1, 0.75, 'middle', { size: 0.65, dim: true })}${write('B', 1, 3.35, 'middle', { size: 0.65, dim: true })}`; },
  box(e) { const [a, b, c, d] = e.body; return `<rect class="s" x="${a}" y="${b}" width="${c - a}" height="${d - b}" rx="${e.gear ? 0.7 : 0.12}"/>${e.pins.map(p => { const [x, y] = TURN[p.dir]; return L([p.x, p.y], [p.x - x, p.y - y]) + write(p.name, p.x - x * 1.4, p.y - y * 1.65, p.dir === 'L' ? 'start' : p.dir === 'R' ? 'end' : 'middle', { size: 0.85 }) + pinNum(p); }).join('')}`; },
};
function drawFlag({ x, y, dir, kind, t }) {
  if (kind === 'gnd') { const s = dir === 'U' ? -1 : 1, gx = dir === 'L' ? x - 1 : dir === 'R' ? x + 1 : x; return `${gx !== x ? L([x, y], [gx, y]) : ''}${L([gx, y], [gx, y + 0.45 * s])}${[[0.75, 0.45], [0.45, 0.75], [0.17, 1.05]].map(([w, h]) => L([gx - w, y + h * s], [gx + w, y + h * s])).join('')}`; }
  const w = wide(t); if (kind !== 'label') return dir === 'U' || dir === 'D' ? `${L([x, y], [x, y + (dir === 'U' ? -0.6 : 0.6)])}${L([x - 0.7, y + (dir === 'U' ? -0.6 : 0.6)], [x + 0.7, y + (dir === 'U' ? -0.6 : 0.6)])}${write(t, x, y + (dir === 'U' ? -1.2 : 1.25), 'middle', { bold: true })}` : `${L([x, y], [x + (dir === 'L' ? -0.6 : 0.6), y])}${L([x + (dir === 'L' ? -0.6 : 0.6), y - 0.6], [x + (dir === 'L' ? -0.6 : 0.6), y + 0.6])}${write(t, x + (dir === 'L' ? -0.9 : 0.9), y, dir === 'L' ? 'end' : 'start', { bold: true })}`;
  const s = dir === 'L' || dir === 'U' ? -1 : 1; if (dir === 'U' || dir === 'D') return `${L([x, y], [x, y + 0.5 * s])}<rect class="n" x="${x - w / 2 - 0.4}" y="${s < 0 ? y - 1.75 : y + 0.5}" width="${w + 0.8}" height="1.25" rx=".3"/>${write(t, x, y + 1.13 * s)}`;
  return `<path class="n" d="M${x} ${y}L${x + 0.6 * s} ${y - 0.62}H${x + (w + 1.2) * s}V${y + 0.62}H${x + 0.6 * s}Z"/>${write(t, x + 0.75 * s, y, s < 0 ? 'end' : 'start')}`;
}
export function diagramSvg(d) {
  const note = d.spare.length ? 'Unused: ' + d.spare.join('; ') : '', max = Math.max(40, d.w), lines = []; for (const w of note.split(' ')) { if (lines.length && wide(lines.at(-1) + ' ' + w) * 0.85 < max - 2) lines[lines.length - 1] += ' ' + w; else lines.push(w); }
  const W = max + 4, top = 5, foot = note ? lines.length * 1.2 + 1.5 : 0, H = d.h + top + foot + 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W * 12}" height="${H * 12}" font-family="Segoe UI,Helvetica,Arial,sans-serif" fill="#1b2127"><style>path,rect,circle{fill:none;stroke:#1b2127;stroke-width:.13;stroke-linecap:round;stroke-linejoin:round}.f{fill:#1b2127;stroke-width:.05}.s{fill:#f3f6f8}.b{stroke-width:.24}.t{stroke-width:.08}.n{fill:#e4eefb;stroke:#2458a8}.w path{stroke:#2458a8}.w circle{fill:#2458a8;stroke:none}</style><rect width="${W}" height="${H}" style="fill:#fff;stroke:none"/>${write(d.name, 2, 2.2, 'start', { bold: true, size: 1.7 })}<g transform="translate(2 ${top})"><g class="w">${d.wires.map(w => L(...w)).join('')}${d.dots.map(([x, y]) => `<circle cx="${x}" cy="${y}" r=".25"/>`).join('')}</g>${d.flags.map(drawFlag).join('')}${d.symbols.map(({ e, x, y }) => `<g transform="translate(${x} ${y})">${DRAW[e.kind](e)}${e.text.map(t => write(t.t, t.x, t.y, t.a, t)).join('')}</g>`).join('')}</g>${lines.filter(Boolean).map((t, i) => write(t, 2, d.h + top + 1.4 + i * 1.2, 'start', { size: 0.85, dim: true })).join('')}</svg>`;
}
