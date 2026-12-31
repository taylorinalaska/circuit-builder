import test from 'node:test'; import assert from 'node:assert';
import { EXAMPLES } from '../js/examples.js'; import { build } from '../js/engine/build.js';
const T = { lfo: 1.5, echo: 1.5, seq: 1 };
for (const e of EXAMPLES) test(`example: ${e.name}`, () => {
  const doc = e.make(), keys = { note: 12, gate: 1 }, r = build(doc, { keys, oversample: 2 }); assert.deepEqual(r.errors, []); const s = r.sim, sec = T[e.id] ?? 0.4, n = r.c.audio[0]?.l ?? r.c.scopes[0]?.node ?? 0; // what is heard, or shown
  for (let i = 0; i < 9600; i++) s.frame(); s.takeStats(); const t = performance.now(); for (let i = 0; i < sec * 48000; i++) s.frame(); const speed = sec * 1000 / (performance.now() - t), st = s.takeStats();
  const warn = r.c.warns.map(w => w.fn(s.x)).filter(Boolean); console.log(`${e.id}: ${(st.max[n] - st.min[n]).toFixed(2)} Vpp (${st.min[n].toFixed(2)}..${st.max[n].toFixed(2)}), ${speed.toFixed(1)}x real time at 2x, unconverged ${s.nonconv}, refined ${(100 * s.refines / s.steps).toFixed(1)}%`, warn);
  if (e.dc) assert.ok(r.c.meters.length); else assert.ok(st.max[n] - st.min[n] > 0.3, 'silent'); assert.ok(s.nonconv < 20, `unconverged ${s.nonconv}`); assert.deepEqual(warn, []);
  const loose = doc.wires.filter(w => [w.pts[0], w.pts.at(-1)].some(q => r.nets.uses[r.nets.at(...q)] < 2)); assert.equal(loose.length, 0, 'loose wire ' + JSON.stringify(loose.map(w => w.pts)));
});
