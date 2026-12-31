import test from 'node:test'; import assert from 'node:assert/strict';
import { PARTS, CATS } from '../js/parts/catalog.js'; import { COMMON, byName, byValue } from '../js/parts/search.js'; import { readFileSync } from 'node:fs';
test('every part is in a listed group and the common parts exist', () => { for (const p of Object.values(PARTS)) assert.ok(CATS.includes(p.cat), p.id); for (const id of COMMON) assert.ok(PARTS[id], id); });
test('typing a value offers parts with that value', () => {
  const f = q => byValue(q).map(x => [x.id, x.v]); assert.deepEqual(f('10k')[0], ['resistor', 10000]); assert.deepEqual(f('10 k')[0], ['resistor', 10000]); assert.deepEqual(f('100 ohm')[0], ['resistor', 100]); assert.deepEqual(f('4k7')[0], ['resistor', 4700]);
  assert.equal(f('100n')[0][0], 'capacitor'); assert.equal(f('47uF')[0][0], 'ecap'); assert.equal(f('10mH')[0][0], 'inductor'); assert.equal(f('10k pot')[0][0], 'pot'); for (const q of ['1n4148', '1n4', '2n39', '555', '4017', 'tl072', '', 'led']) assert.deepEqual(f(q), [], q);
  for (const x of [...byValue('10k'), ...byValue('2u2'), ...byValue('10mH')]) assert.ok(PARTS[x.id].params.some(p => p.k === x.k), x.id);
});
test('names, uses and part numbers find the right part first', () => { for (const [q, id] of [['tl072', 'tl072'], ['op amp', 'opamp'], ['knob', 'pot'], ['led', 'led'], ['555', 'ne555'], ['4017', '4017'], ['ground', 'gnd'], ['filter', 'as3320'], ['oscilloscope', 'probe'], ['1n4148', '1n4148']]) assert.equal(byName(q)[0], id, q); for (const id in PARTS) assert.ok(byName(PARTS[id].name).slice(0, 2).includes(id), id); assert.deepEqual(byName('zzzz'), []); });
test('every id the scripts look up is on the page', () => { const html = readFileSync('index.html', 'utf8'), ids = new Set([...html.matchAll(/id="(\w+)"/g)].map(m => m[1])); for (const m of readFileSync('js/ui/app.js', 'utf8').matchAll(/\$\('(\w+)'\)/g)) assert.ok(ids.has(m[1]), m[1]); });
