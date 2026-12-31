// Turns a board description into a part for the catalogue. The sketch is kept in the part's `code` setting.
import { Port } from './port.js'; import { Machine } from './machine.js'; import { STARTER } from './sketches.js';
import { Regulator, Diode, Quiescent, Source, Logic } from '../engine/devices.js';

/** newCore, for tests, replaces the sketch by any object with run(until, port) */
export function mcuPart(id, b, newCore) {
  const h = b.pins.length / 2, pins = b.pins.map((n, i) => ({ n, x: i < h ? i : 2 * h - 1 - i, y: i < h ? 0 : -b.wide })), io = b.pins.map((n, i) => b.numberOf(n) >= 0 ? i : -1).filter(i => i >= 0);
  return { id, name: b.name, cat: 'Microcontrollers', shape: 'dip', chip: b.chip, wide: b.wide, ref: 'U', pins, io, board: b, code: STARTER, desc: `Runs an Arduino sketch: open the Code screen to write one. ${b.note} It gets power from its USB cable unless you change that below. Always join GND to the circuit.`,
    params: [{ k: 'usb', label: 'Power from', type: 'select', def: 'yes', opts: [['yes', 'USB cable'], ['no', b.input + ' pin']] }], build(c, p, n) {
      const at = t => n[b.pins.indexOf(t)], gnd = at('GND'), rail = at(b.rail); b.pins.forEach((t, i) => { if (t === 'GND' && n[i] !== gnd) c.R(n[i], gnd, 0.05); }); c.R(gnd, 0, 1e8);
      const usb = p.usb !== 'no' && !newCore; if (usb && c.powered) { const k = c.node('usb'); let from, v0; const s = c.add(new Source(k, gnd, t => { if (from === undefined) { from = t; v0 = Math.max(0, c.sim.x[k] - c.sim.x[gnd]); } return Math.min(5, v0 + (t - from) * 2500); }, 0.3)); /* a plug-in, or no change if it was on already */ c.add(new Diode(s.p, at(b.usb), { Is: 1e-5, n: 1 })); c.probe('USB current', x => s.current(x)); }
      if (b.usb === 'VBUS') c.add(new Diode(at('VBUS'), at('VSYS'), { Is: 1e-5, n: 1 })); c.add(new Regulator(at(b.input), rail, gnd, { v: b.reg, drop: 0.3, imax: 0.5 })); if (b.out3) c.add(new Regulator(rail, at(b.out3), gnd, { v: 3.3, drop: 0.3, imax: 0.05 })); if (b.pins.includes('3V3 OUT')) c.R(at('3V3 OUT'), rail, 0.05); if (b.pins.includes('VREF')) c.R(at('VREF'), rail, 200); if (b.pins.includes('AREF')) c.R(at('AREF'), rail, 3e4); if (b.pins.includes('3V3_EN')) c.R(at('3V3_EN'), at('VSYS'), 1e5); c.add(new Quiescent(rail, gnd, 0.03)); c.C(rail, gnd, 1e-5); c.C(at(b.input), gnd, 1e-6); if (b.out3) c.C(at(b.out3), gnd, 1e-6);
      const rst = b.reset ? at(b.reset) : -1; if (b.reset) { b.pins.forEach((t, i) => { if (t === b.reset) c.R(n[i], rail, 1e4); }); if (b.pins.lastIndexOf(b.reset) !== b.pins.indexOf(b.reset)) c.R(rst, n[b.pins.lastIndexOf(b.reset)], 0.05); }
      const nums = [...io.map(i => b.numberOf(b.pins[i])), ...b.hidden ?? []], port = c.add(new Port([...io.map(i => { if (newCore || c.used(i)) return n[i]; c.R(n[i], gnd, 1e9); return -1; }), ...(b.hidden ?? []).map(() => -1)], rail, gnd, b.logic, rst)); port.noisy = c.noisy; let core;
      if (newCore) core = newCore(p); else {
        const code = typeof p.code === 'string' ? p.code : STARTER, old = c.cores?.get(c.part); if (old && old.code === code && old.id === id) { core = old.core; if (core.port) port.adopt(core.port); core.port = port; } else { core = new Machine(b); core.load(code); } c.cores?.set(c.part, { id, code, core }); c.mcus.push({ part: c.part, core });
        core.loose = io.map((i, k) => [n[i], k]).filter(([, k]) => port.nodes[k] < 0); core.numbers = []; nums.forEach((k, i) => { core.numbers[k] = i; }); core.bus = c.spi ??= []; core.others = k => c.devs.some(d => d instanceof Logic && d.ins.includes(k) && !c.spi.some(q => q.dev === d)); const led = core.numbers[b.led]; c.lights.push({ part: c.part, fn: () => port.bright(led) }); const own = c.part; c.warn(() => core.err && `Sketch stopped at line ${core.err.line}: ${core.err.msg}`); void own;
      }
      c.ticks.push((t, h) => port.step(core, t, h, c.sim.x));
      io.filter(i => c.used(i)).forEach(i => c.warn(x => { const v = x[n[i]] - x[gnd]; return (v > b.logic + 0.5 || v < -0.5) && `${b.pins[i].split(' ')[0]} is outside 0 to ${b.logic} V. Scale the signal down before it reaches the board.`; })); c.warn(x => { const v = x[at(b.input)] - x[gnd]; return v > b.limit + 0.3 && `The ${b.input} pin is above ${b.limit} V. This would damage the board.`; }); c.probe('Voltage at ' + b.rail, x => x[rail] - x[gnd]);
      return q => { const same = q && !('held' in q) && (q.code ?? STARTER) === (p.code ?? STARTER) && q.usb === p.usb; return same; };
    } };
}
