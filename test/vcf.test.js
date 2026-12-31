import test from 'node:test'; import assert from 'node:assert'; import { go, near } from './helpers.js';
// The low-pass circuit from page 1 of the AS3320 datasheet, at ±15 V
const lp = ({ cv = 0, res = 0, amp = 0, f = 1000, ree = 1800 } = {}) => {
  const L = [['psu', { v: 15 }, 'V+'], ['psu', { v: -15 }, 'V-'], ['as3320', {}, 'i1', 'i2', 'gnd', 'c2', 'c1', 'o2', 'o1', 'vr', 'ir', 'o4', 'c4', 'fc', 'vee', 'V+', 'o3', 'c3', 'i3', 'i4'], ['resistor', { r: ree }, 'V-', 'vee'],
    ['fgen', { wave: 'dc', off: cv }, 'fc'], ['fgen', { wave: 'dc', off: res }, 'rc'], ['resistor', { r: 1e5 }, 'rc', 'ir'], ['fgen', { wave: 'sine', f, amp }, 'in'], ['resistor', { r: 91e3 }, 'in', 'i1'], ['capacitor', { c: 1e-6 }, 'o4', 'so'], ['resistor', { r: 51e3 }, 'so', 'vr']];
  for (let i = 1; i < 5; i++) { L.push(['resistor', { r: 1e5 }, 'o' + i, 'i' + i], ['capacitor', { c: 3e-10 }, 'c' + i, 'gnd']); if (i > 1) L.push(['resistor', { r: 91e3 }, 'o' + (i - 1), 'i' + i], ['resistor', { r: 22e4 }, 'V-', 'i' + i]); } return go(L);
};
const pp = (r, n, t) => { const k = r.net(n); let a = 1e9, b = -1e9; for (let i = 0; i < t * 48000; i++) { r.sim.frame(); a = Math.min(a, r.sim.x[k]); b = Math.max(b, r.sim.x[k]); } return b - a; };
// 100 k feedback in parallel with the cell's 1 M output impedance is 91 k: unity gain with RC = 91 k, and a pole 10% above 1 / (2 pi RF C)
const clean = r => assert.equal(r.sim.nonconv, 0);
test('AS3320 rests where the datasheet says', () => { const r = lp(); r.run(0.05); for (const o of ['o1', 'o2', 'o3', 'o4']) { const v = r.v(o); assert.ok(v > 5 && v < 9, `${o} got ${v}`); } const e = r.v('vee'); assert.ok(e > -2.9 && e < -2.4, `VEE got ${e}`); clean(r); });
for (const [cv, fc] of [[0, 5836], [0.06, 583.6], [0.12, 58.36]]) test(`AS3320 four-pole cutoff at ${cv * 1000} mV`, () => { for (const [k, g] of [[0.1, 0.98], [1, 0.25]]) { const r = lp({ cv, amp: 1, f: fc * k }); r.run(0.05 + 4 / (fc * k)); near(pp(r, 'o4', Math.max(0.01, 2 / (fc * k))), g, 0.03, `${fc * k} Hz`); clean(r); } });
test('AS3320 sings at full resonance, near its cutoff', () => { const r = lp({ res: 10, cv: 0.06, amp: 0.2, f: 90 }); r.run(0.15); assert.ok(pp(r, 'o4', 0.05) > 1); const k = r.net('o4'); let m = 0; for (let i = 0; i < 4800; i++) { r.sim.frame(); m += r.sim.x[k] / 4800; } near(r.freq('o4', m, 0.1), 584, 60); clean(r); });
test('AS3320 stays quiet at low resonance', () => { const r = lp({ res: 2, cv: 0.06 }); r.run(0.8); const s = pp(r, 'o4', 0.05); assert.ok(s < 0.02, `got ${s}`); });
test('AS3320 output clips at about 12 V peak to peak', () => { const r = lp({ amp: 20, f: 100 }); r.run(0.05); const v = pp(r, 'o4', 0.03); assert.ok(v > 10 && v < 14, `got ${v}`); clean(r); });
test('AS3320 warns when the VEE resistor is missing', () => { const r = lp({ ree: 1 }); r.run(0.02); const m = r.sim.x[r.net('vee')]; assert.ok(m < -4, `got ${m}`); });
