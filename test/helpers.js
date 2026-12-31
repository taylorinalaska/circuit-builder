import assert from 'node:assert';
import { build } from '../js/engine/build.js'; import { pinPositions } from '../js/netlist.js';
/** frequency from rising crossings, interpolated */
export function freq(s, node, lvl, t) { let p = s.x[node], first = 0, last = 0, n = 0; const st = Math.round(t / s.h); for (let i = 0; i < st; i++) { s.step(); const v = s.x[node]; if (p < lvl && v >= lvl) { const tt = s.t - s.h * (v - lvl) / (v - p); if (!n++) first = tt; last = tt; } p = v; } return (n - 1) / (last - first); }
// Describe a circuit by net names: ['resistor', {r:1e4}, 'a', 'gnd']
export function circuit(list) { const doc = { parts: [], wires: [] }; list.forEach(([type, p, ...nets], i) => { const q = { id: 'p' + i, type, x: i * 40, y: 0, p }; doc.parts.push(q); pinPositions(q).forEach(([x, y], k) => { if (nets[k]) doc.parts.push({ id: `l${i}_${k}`, type: nets[k] === 'gnd' ? 'gnd' : 'label', x, y, p: { text: nets[k] } }); }); }); return doc; }
export function go(list, o = {}) { const doc = circuit(list), r = build(doc, o); assert.deepEqual(r.errors, []); r.net = name => name === 'gnd' ? 0 : r.nets.pins.get(doc.parts.find(p => p.type === 'label' && p.p.text === name).id)[0]; r.run = t => { for (let i = 0; i < t * 48000; i++) r.sim.frame(); }; r.v = n => r.sim.x[r.net(n)]; r.freq = (n, l, t) => freq(r.sim, r.net(n), l, t); return r; }
export const near = (a, b, tol, m) => assert.ok(Math.abs(a - b) <= tol, `${m ?? ''} got ${a}, expected ${b} ±${tol}`);
export const P = [['v+12', {}, 'V+'], ['v-12', {}, 'V-']];
