// The generated schematic must have exactly the connections of the circuit, and its lines must not touch by accident.
import test from 'node:test'; import assert from 'node:assert';
import { EXAMPLES } from '../js/examples.js'; import { PARTS } from '../js/parts/catalog.js'; import { netlist } from '../js/netlist.js'; import { makeDiagram, diagramSvg } from '../js/diagram.js';

export function check(doc) {
  const d = makeDiagram(doc), nets = netlist(doc), par = new Map(), find = k => { if (!par.has(k)) par.set(k, k); let r = k; while (par.get(r) !== r) r = par.get(r); return r; }, join = (a, b) => par.set(find(a), find(b));
  // read the drawing back: line ends, flags with the same text, and pins, joined where they meet
  for (const w of d.wires) join(w[0] + '', w.at(-1) + ''); for (const f of d.flags) join([f.x, f.y] + '', 'flag ' + f.t);
  for (const s of d.symbols) if (s.e.kind === 'port') join([s.x, s.y] + '', 'flag ' + s.e.label);
  const drawn = new Map(), ofNet = new Map(); for (const p of d.ports) for (const [id, i] of p.src) { const net = nets.pins.get(id)[i], g = find([p.x, p.y] + ''); assert.ok(!drawn.has(id + '.' + i), 'pin drawn twice'); drawn.set(id + '.' + i, g); assert.ok(!ofNet.has(net) || ofNet.get(net) === g, `net ${net} is broken in the drawing`); ofNet.set(net, g); }
  const names = new Map([[0, 'GND']]), set0 = names.set.bind(names); names.set = (k, v) => names.has(k) ? names : set0(k, v); // shorted supplies keep the first name
  for (const p of doc.parts) if (PARTS[p.type]?.volts) names.set(nets.pins.get(p.id)[0], PARTS[p.type].tag()); else if (p.type === 'psu') names.set(nets.pins.get(p.id)[0], '+9V'); else if (p.type === 'euro-power') ['+12V', 'GND', '−12V', '+5V'].forEach((v, i) => names.set(nets.pins.get(p.id)[i], v)); const back = new Map(); for (const [n, g] of ofNet) { if (back.has(g)) assert.equal(names.get(n), names.get(back.get(g)) ?? 'different', `nets ${n} and ${back.get(g)} are shorted in the drawing`); back.set(g, n); }
  // every connected pin is there, apart from the ground pins of test gear
  for (const p of doc.parts) { const q = PARTS[p.type]; if (['board', 'flag', 'gnd', 'probe', 'dmm', 'note'].includes(q.shape)) continue; q.pins.forEach((n, i) => { const net = nets.pins.get(p.id)[i]; if (nets.uses[net] > 1 && !(n.gnd && q.cat === 'Test gear') && !(p.type === 'opamp' && i > 2 && p.p.pwr !== 'pins')) assert.ok(drawn.has(p.id + '.' + i), `${p.ref ?? p.type} ${n.n} is missing`); }); }
  // geometry: a line may cross another, but never run along it, turn on it, or end on its middle
  const use = new Map(), put = (k, w, v) => { if (!use.has(k)) use.set(k, []); use.get(k).push([w, v]); };
  d.wires.forEach((w, n) => { const g = find(w[0] + ''); for (let i = 1; i < w.length; i++) { const [a, b] = [w[i - 1], w[i]], L = Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]), s = [Math.sign(b[0] - a[0]), Math.sign(b[1] - a[1])]; assert.ok(!s[0] || !s[1], 'slanted'); for (let k = 0; k <= L; k++) put([a[0] + s[0] * k, a[1] + s[1] * k] + '', g, k === 0 || k === L ? 'end' : s[0] ? 'h' : 'v'); } });
  for (const p of d.ports) put([p.x, p.y] + '', find([p.x, p.y] + ''), 'end'); for (const [k, l] of use) if (new Set(l.map(x => x[0])).size > 1) assert.deepEqual(l.map(x => x[1]).sort(), ['h', 'v'], 'wires touch at ' + k);
  const svg = diagramSvg(d); assert.ok(!/NaN|undefined|null/.test(svg), 'bad SVG'); return d;
}
for (const e of EXAMPLES) test('diagram: ' + e.name, () => { check({ ...e.make(), name: e.name }); });

// random tangles of parts, joined by labels, to shake out odd cases
test('diagram: random circuits', () => {
  let seed = 7; const rnd = n => (seed = (seed * 1103515245 + 12345) & 0x7fffffff, (seed >> 8) % n), types = Object.values(PARTS).filter(p => p.shape !== 'board' && p.pins.length).map(p => p.id);
  for (let k = 0; k < 150; k++) {
    const doc = { v: 1, view: 'symbols', name: 'r' + k, parts: [], wires: [] }, count = 2 + rnd(14), nets = 2 + rnd(12); let n = 0;
    for (let i = 0; i < count; i++) { const type = i % 2 ? types[rnd(types.length)] : ['resistor', 'capacitor', 'opamp', '2n3904', 'pot', 'gnd', 'v+12', 'v-12', 'resistor'][rnd(9)], D = PARTS[type], p = { id: 'p' + n++, type, x: i * 40, y: 0, rot: 0, p: {}, ref: D.ref && D.ref + n }; doc.parts.push(p); D.pins.forEach(q => { if (rnd(5)) doc.parts.push({ id: 'p' + n++, type: 'label', x: p.x + q.x, y: q.y, rot: 0, p: { text: 'net' + rnd(nets) } }); }); }
    // use wires, not names, half of the time so that the drawing has to route them
    if (k % 2) { const at = new Map(); for (const p of doc.parts.filter(p => p.type === 'label')) { const t = p.p.text; if (at.has(t)) doc.wires.push({ id: 'w' + n++, pts: [at.get(t), [p.x, p.y]], color: '#fff' }); else at.set(t, [p.x, p.y]); } doc.parts = doc.parts.filter(p => p.type !== 'label'); }
    try { check(doc); } catch (e) { e.message = `circuit ${k}: ${e.message}`; throw e; }
  }
});
