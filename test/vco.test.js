import test from 'node:test'; import assert from 'node:assert';
import { build } from '../js/engine/build.js'; import { circuit, go, near, P } from './helpers.js';
const vco = cv => [...P, ['as3340', {}, 'rz', 'rt', 'vee', 'pulse', 'pw', '', '', 'saw', '', 'tri', 'ct', 'gnd', 'ref', 'rs', 'cv', 'V+'], ['resistor', { r: 820 }, 'vee', 'V-'], ['resistor', { r: 29400 }, 'rz', 'vee'], ['resistor', { r: 5600 }, 'rt', 'vee'], ['resistor', { r: 1800 }, 'rs', 'gnd'], ['capacitor', { c: 1e-9 }, 'ct', 'gnd'], ['resistor', { r: 1.5e6 }, 'ref', 'V+'], ['resistor', { r: 360e3 }, 'cv', 'V+'], ['resistor', { r: 1e5 }, 'cv', 'kb'], ['fgen', { wave: 'dc', off: cv }, 'kb'], ['fgen', { wave: 'dc', off: 2 }, 'pw'], ['resistor', { r: 1e4 }, 'pulse', 'gnd']];
test('AS3340 tracks 1 V/octave and has datasheet levels', () => {
  const f = [0, 1, 2, 3, 4, 5].map(v => { const r = go(vco(v)); r.run(0.05); return r.freq('tri', 2, 0.25); });
  for (let i = 1; i < 6; i++) near(1200 * Math.log2(f[i] / f[i - 1]), 1200, 8, `octave ${i} (${f[i - 1].toFixed(1)} to ${f[i].toFixed(1)} Hz) cents:`);
  const r = go(vco(3)); r.run(0.05); r.sim.takeStats(); r.run(0.05); const s = r.sim.takeStats(), n = k => r.net(k); near(s.max[n('tri')], 4, 0.1); near(s.min[n('tri')], 0, 0.1); near(s.max[n('saw')], 8, 0.2); assert.ok(s.max[n('pulse')] > 9); });
