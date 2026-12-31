import test from 'node:test'; import assert from 'node:assert';
import { EXAMPLES, RAW } from '../js/examples.js'; import { LAYOUTS } from '../js/layouts.js'; import { netlist, pinPositions } from '../js/netlist.js'; import { PARTS } from '../js/parts/catalog.js'; import { build } from '../js/engine/build.js';
const T = { lfo: 1.5, echo: 1.5, seq: 1 };
for (const e of EXAMPLES) test(`example: ${e.name}`, () => {
  const doc = e.make(), keys = { note: 12, gate: 1 }, r = build(doc, { keys, oversample: 2 }); assert.deepEqual(r.errors, []); const s = r.sim, sec = T[e.id] ?? 0.4, n = r.c.audio[0]?.l ?? r.c.scopes[0]?.node ?? 0; // what is heard, or shown
  for (let i = 0; i < 9600; i++) s.frame(); s.takeStats(); const t = performance.now(); for (let i = 0; i < sec * 48000; i++) s.frame(); const speed = sec * 1000 / (performance.now() - t), st = s.takeStats();
  const warn = r.c.warns.map(w => w.fn(s.x)).filter(Boolean); console.log(`${e.id}: ${(st.max[n] - st.min[n]).toFixed(2)} Vpp (${st.min[n].toFixed(2)}..${st.max[n].toFixed(2)}), ${speed.toFixed(1)}x real time at 2x, unconverged ${s.nonconv}, refined ${(100 * s.refines / s.steps).toFixed(1)}%`, warn);
  if (e.dc) assert.ok(r.c.meters.length); else assert.ok(st.max[n] - st.min[n] > 0.3, 'silent'); assert.ok(s.nonconv < 20, `unconverged ${s.nonconv}`); assert.deepEqual(warn, []);
  const loose = doc.wires.filter(w => [w.pts[0], w.pts.at(-1)].some(q => r.nets.uses[r.nets.at(...q)] < 2)); assert.equal(loose.length, 0, 'loose wire ' + JSON.stringify(loose.map(w => w.pts)));
});
// the drawn wires must join exactly what the example says is joined: pins as [which net, supply]
const SUPPLY = new Set(['gnd', 'v+12', 'v-12', 'v+5', 'v+3']), joined = doc => {
  const nets = netlist(doc), supply = new Map(), seen = new Map(), real = doc.parts.filter(p => !SUPPLY.has(p.type) && !['label', 'note'].includes(p.type)), pins = new Map(); for (const p of doc.parts) if (SUPPLY.has(p.type)) supply.set(nets.pins.get(p.id)[0], p.type);
  for (const p of real) for (const n of nets.pins.get(p.id)) pins.set(n, (pins.get(n) ?? 0) + 1); return real.map(p => [p.id, p.type, p.ref, JSON.stringify(p.p), ...nets.pins.get(p.id).map(n => supply.get(n) ?? (pins.get(n) < 2 ? 'open' : seen.get(n) ?? (seen.set(n, seen.size), seen.size - 1)))].join(' '));
};
for (const id in LAYOUTS) test(`layout: ${id} joins what the example says`, () => { const e = EXAMPLES.find(e => e.id === id); RAW.on = true; let a; try { a = joined(e.make()); } finally { RAW.on = false; } assert.deepEqual(joined(e.make()), a); });
test('examples are drawn with wires, not with net labels', () => { for (const e of EXAMPLES) { const n = e.make().parts.filter(p => p.type === 'label').length; assert.ok(n <= 4, `${e.id} has ${n} net labels: run node tools/layout.mjs ${e.id}`); } });
test('no wire of an example runs over a pin it does not join', () => { for (const e of EXAMPLES) { const doc = e.make(); if (doc.view !== 'symbols') continue; const nets = netlist(doc), at = new Map(); for (const p of doc.parts) if (PARTS[p.type].shape !== 'note') pinPositions(p).forEach((q, i) => at.set(q + '', nets.pins.get(p.id)[i]));
  for (const w of doc.wires) for (let i = 1; i < w.pts.length; i++) { const [[a, b], [c, d]] = [w.pts[i - 1], w.pts[i]], n = Math.max(Math.abs(c - a), Math.abs(d - b)); for (let k = 0; k <= n; k++) { const q = at.get([a + (c - a) * k / n, b + (d - b) * k / n] + ''); assert.ok(q === undefined || q === nets.wires.get(w.id), `${e.id}: wire over a pin at ${[a, b]}`); } } } });
