// Turns a drawing into a running simulator.
import { Circuit, Simulator } from './sim.js';
import { PARTS } from '../parts/catalog.js';
import { netlist, fullParams } from '../netlist.js';

export function build(doc, { powered = true, rate = 48000, oversample = 4, keys = { note: 0, gate: 0 }, file = {} } = {}) {
  const nets = netlist(doc), c = new Circuit();
  for (let i = 1; i < nets.count; i++) c.node('n' + i); // net number = node number
  Object.assign(c, { powered, keys, file, noisy: new Set(), meters: [], lights: [], ticks: [] });
  let rails; c.autoRails = () => { if (!rails) { rails = [c.node('+12 auto'), c.node('−12 auto')]; c.fix(rails[0], t => 12 * Math.min(1, t / 0.002), '+12V'); c.fix(rails[1], t => -12 * Math.min(1, t / 0.002), '−12V'); } return rails; };
  for (const p of doc.parts) {
    const d = PARTS[p.type]; if (!d?.build) continue;
    c.part = p.id; c.k = 0; const n = nets.pins.get(p.id); c.used = i => nets.uses[n[i]] > 1;
    const up = d.build(c, fullParams(p), n); if (up) c.updaters.set(p.id, up);
  }
  c.part = null;
  if (c.errors.length) return { errors: [...new Set(c.errors)], nets };
  const sim = c.sim = new Simulator(c, { rate, oversample });
  if (c.ticks.length) { const step = sim.step.bind(sim); sim.step = () => { for (const f of c.ticks) f(sim.t, sim.h); step(); }; }
  return { sim, c, nets, errors: [] };
}
