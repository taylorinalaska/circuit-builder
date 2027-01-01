// Turns a drawing into a running simulator.
import { Circuit, Simulator } from './sim.js';
import { PARTS } from '../parts/catalog.js';
import { netlist, fullParams } from '../netlist.js';
import { buildRack, plugOf } from './rack.js';

export function build(doc, { powered = true, rate = 48000, oversample = 4, keys = { note: 0, gate: 0 }, file = {}, cores, jacks } = {}) {
  const nets = netlist(doc), c = new Circuit();
  for (let i = 1; i < nets.count; i++) c.node('n' + i); // net number = node number
  Object.assign(c, { powered, keys, file, noisy: new Set(), meters: [], lights: [], ticks: [], mcus: [], cores });
  let rails; c.autoRails = () => { if (!rails) { rails = [c.node('+12 auto'), c.node('−12 auto')]; c.fix(rails[0], t => 12 * Math.min(1, t / 0.002), '+12V'); c.fix(rails[1], t => -12 * Math.min(1, t / 0.002), '−12V'); } return rails; };
  c.plugged = new Set((doc.patch ?? []).flatMap(w => [w.a, w.b]).concat(jacks?.plugged ?? []).map(e => plugOf(e)?.[0])); // jacks with a cable in them
  for (const p of doc.parts) {
    const d = PARTS[p.type]; if (!d?.build) continue;
    c.part = p.id; c.k = 0; const n = nets.pins.get(p.id); c.used = i => nets.uses[n[i]] > 1;
    const up = d.build(c, fullParams(p), n); if (up) c.updaters.set(p.id, up);
  }
  buildRack(c, doc, nets); if (jacks) { c.part = '@jacks'; c.k = 0; jacks.add(c, e => { const p = plugOf(e); return nets.pins.get(p[0])?.[p[1]]; }); c.part = null; }
  if (c.errors.length) return { errors: [...new Set(c.errors)], nets };
  const sim = c.sim = new Simulator(c, { rate, oversample });
  if (c.ticks.length) { const step = sim.step.bind(sim); sim.step = () => { for (const f of c.ticks) f(sim.t, sim.h); step(); }; }
  return { sim, c, nets, errors: [] };
}

/** carries charge, chip state and voltages from a running circuit to its edited version */
export function carry(a, b) {
  b.sim.restore(a.sim.save()); const { x } = b.sim, y = a.sim.x; for (const [id, l] of b.nets.pins) { const o = a.nets.pins.get(id); if (o) l.forEach((n, i) => { x[n] = y[o[i]] ?? 0; }); }
  const was = new Map(a.c.inner.map(([k, n]) => [k, n])); for (const [k, n] of b.c.inner) if (was.has(k)) x[n] = y[was.get(k)]; x[0] = 0; b.sim.xp.set(x);
}
