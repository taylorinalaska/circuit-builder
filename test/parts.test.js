import test from 'node:test'; import assert from 'node:assert';
import { build } from '../js/engine/build.js'; import { near } from './helpers.js';
import { PARTS } from '../js/parts/catalog.js'; import { parseValue, fmt } from '../js/units.js';

test('value parsing', () => { for (const [s, v] of [['4k7', 4700], ['100n', 1e-7], ['2u2', 2.2e-6], ['1M', 1e6], ['10 kΩ', 1e4], ['47uF', 4.7e-5], ['220R', 220], ['3.3', 3.3]]) near(parseValue(s) / v, 1, 1e-9, s); assert.ok(Number.isNaN(parseValue('abc'))); assert.equal(fmt(4700, 'Ω'), '4.7 kΩ'); });
for (const id in PARTS) test(`part ${id} runs on its own`, () => { const r = build({ parts: [{ id: 'a', type: id, x: 0, y: 0, p: {} }], wires: [] }); for (let i = 0; i < 300; i++) r.sim.frame(); assert.equal(r.sim.nonconv, 0); assert.ok(r.sim.x.every(Number.isFinite)); });
