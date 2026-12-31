import test from 'node:test'; import assert from 'node:assert'; import { go, near } from './helpers.js';
// The circuit from page 1 of the AS3310 datasheet with RX = 24 k, at ±15 V; keys.gate plays it
const TAU = 24e3 * 39e-9;
const eg = ({ a = 0, d = 0, r = 0, s = 3, trig = true, atk, ree = 750, dc = false } = {}) => {
  const keys = { note: 0, gate: 0 }, src = (v, n) => ['fgen', { wave: 'dc', off: v }, n];
  const L = [['psu', { v: 15 }, 'V+'], ['psu', { v: -15 }, 'V-'], ['as3310', {}, 'cap', 'env', 'vp', 'g', 't', 'vee', 'gnd', 'cc', 's', 'iin', 'V+', 'd', 'r', 'gnd', 'a', 'ao'], ['resistor', { r: ree }, 'V-', 'vee'], ['resistor', { r: 24e3 }, 'env', 'iin'], ['capacitor', { c: 39e-9 }, 'cap', 'gnd'], ['capacitor', { c: 1e-8 }, 'cc', 'gnd'],
    ['keyboard', { gate: 5 }, '', 'g'], ['resistor', { r: 1e4 }, 'g', 'gnd'], src(a, 'a'), src(d, 'd'), src(r, 'r'), src(s, 's')];
  if (dc) L.push(['resistor', { r: 1 }, 't', 'gnd']); else L.push(['capacitor', { c: 3e-9 }, 't', trig ? 'g' : 'gnd']); if (atk !== undefined) L.push(src(atk, 'ao'));
  const q = go(L, { keys }); q.keys = keys; q.run(0.05); return q;
};
const rise = (q, lvl, max) => { const n = q.net('env'), t = q.sim.t; while (q.sim.x[n] < lvl) { q.sim.step(); assert.ok(q.sim.t - t < max, `never reached ${lvl} V, at ${q.sim.x[n]}`); } return q.sim.t - t; };
const fall = (q, lvl, max) => { const n = q.net('env'), t = q.sim.t; while (q.sim.x[n] > lvl) { q.sim.step(); assert.ok(q.sim.t - t < max, `never fell to ${lvl} V, at ${q.sim.x[n]}`); } return q.sim.t - t; };
test('AS3310 rests near zero with VEE at its zener voltage', () => { const q = eg(); near(q.v('env'), 0.01, 0.015); near(q.v('vee'), -7.4, 0.3, 'VEE'); near(q.v('vp'), 5, 0.05, 'VP'); assert.equal(q.sim.nonconv, 0); });
for (const [mv, k] of [[0, 1], [-60, 10], [-120, 100]]) test(`AS3310 times at ${mv} mV`, () => {
  const v = mv / 1000, q = eg({ a: v, d: v, r: v }), T = TAU * k; q.keys.gate = 1; near(rise(q, 4.9, 3 * T) / T, Math.log(7 / 2.1), 0.09, 'attack');
  let top = 0; const n = q.net('env'); for (let i = 0; i < 0.3 * T / q.sim.h; i++) { q.sim.step(); top = Math.max(top, q.sim.x[n]); } near(top, 5, 0.06, 'peak');
  q.run(8 * T); near(q.v('env'), 3.01, 0.02, 'sustain'); q.keys.gate = 0; near(fall(q, 3 / Math.E, 3 * T) / T, 1, 0.09, 'release'); q.run(8 * T); near(q.v('env'), 0.01, 0.02, 'end'); assert.equal(q.sim.nonconv, 0); });
test('AS3310 decay runs at its own rate', () => { const q = eg({ d: -0.06, s: 0 }); q.keys.gate = 1; rise(q, 4.9, 0.01); q.run(0.0005); const v = q.v('env'); near(fall(q, v / Math.E, 0.05) / (10 * TAU), 1, 0.05); });
test('AS3310 gate without trigger goes straight to sustain', () => { const q = eg({ a: -0.12, trig: false }); q.keys.gate = 1; assert.ok(rise(q, 2.9, 0.02) < 0.006); let top = 0; for (let i = 0; i < 9600; i++) { q.sim.frame(); top = Math.max(top, q.v('env')); } assert.ok(top < 3.1, `got ${top}`); });
test('AS3310 with ATK OUT held negative rises to sustain at the attack rate', () => { const q = eg({ a: -0.06, trig: false, atk: -1 }); q.keys.gate = 1; near(rise(q, 3 * (1 - 1 / Math.E), 0.05) / (10 * TAU), 1, 0.09); });
test('AS3310 attack output drops 0.8 V during attack only', () => { const q = eg({ a: -0.12 }); near(q.v('ao'), 0, 0.01); q.keys.gate = 1; q.run(0.02); near(q.v('ao'), -0.8, 0.05); q.run(0.3); near(q.v('ao'), 0, 0.01); });
test('AS3310 warns about a DC-coupled trigger and a missing VEE resistor', () => { const w = q => q.c.warns.map(k => k.fn(q.sim.x)).filter(Boolean).join(); assert.equal(w(eg()), ''); assert.match(w(eg({ dc: true })), /pin 5/); assert.match(w(eg({ ree: 10 })), /pin 6/); });
