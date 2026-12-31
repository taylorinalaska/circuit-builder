import test from 'node:test'; import assert from 'node:assert';
import { Circuit, Simulator, VT } from '../js/engine/sim.js';
import * as D from '../js/engine/devices.js'; import { freq } from './helpers.js';
const near = (a, b, tol, m) => assert.ok(Math.abs(a - b) <= tol, `${m ?? ''} got ${a}, expected ${b} ±${tol}`);
const run = (s, t) => { const n = Math.round(t * s.rate); for (let i = 0; i < n; i++) s.frame(); };
const rail = v => t => v * Math.min(1, t / 0.002);

test('divider', () => { const c = new Circuit(), a = c.node(), b = c.node(); c.fix(a, () => 12); c.R(a, b, 1e4); c.R(b, 0, 2e4); const s = new Simulator(c); run(s, 0.01); near(s.x[b], 8, 1e-4); near(s.supplyCurrent(a), 12 / 3e4, 1e-7); });
test('RC charge', () => { const c = new Circuit(), a = c.node(), b = c.node(); c.fix(a, () => 10); c.R(a, b, 1e4); c.C(b, 0, 1e-7); const s = new Simulator(c); run(s, 0.001); near(s.x[b], 10 * (1 - Math.exp(-1)), 0.02); });
test('RC lowpass gain at cutoff, 5 kHz', () => { const c = new Circuit(), a = c.node(), b = c.node(), f = 5000; c.add(new D.Source(a, 0, t => Math.sin(2 * Math.PI * f * t), 1)); c.R(a, b, 1e4); c.C(b, 0, 1 / (2 * Math.PI * f * 1e4)); const s = new Simulator(c); run(s, 0.01); s.takeStats(); run(s, 0.01); near(s.takeStats().rms[b], 0.5, 0.005); });
test('LC tank keeps ringing at the right pitch', () => { const c = new Circuit(), a = c.node(); c.L(a, 0, 0.1, 0.01); const k = c.C(a, 0, 1e-7); k.v = k.v2 = 1; k.pv = 1; const s = new Simulator(c); const f = freq(s, a, 0, 0.05); near(f, 1 / (2 * Math.PI * Math.sqrt(1e-8)), 2); s.takeStats(); run(s, 0.01); assert.ok(s.takeStats().max[a] > 0.9); });
test('diode drop', () => { const c = new Circuit(), a = c.node(), b = c.node(); c.fix(a, () => 5); c.R(a, b, 4300); c.add(new D.Diode(b, 0)); const s = new Simulator(c); run(s, 0.002); near(s.x[b], 0.585, 0.03); });
test('LED with series resistance', () => { const c = new Circuit(), a = c.node(), b = c.node(); c.fix(a, () => 12); c.R(a, b, 1000); const d = c.add(new D.Diode(b, 0, { Is: 1e-18, n: 1.9, Rs: 8 })); const s = new Simulator(c); run(s, 0.002); assert.ok(s.x[b] > 1.6 && s.x[b] < 2.1, s.x[b]); near(d.current(s.x), (12 - s.x[b]) / 1000, 1e-5); });
test('zener', () => { const c = new Circuit(), a = c.node(), b = c.node(); c.fix(a, () => 12); c.R(a, b, 1000); c.add(new D.Diode(0, b, { bv: 5.1 })); const s = new Simulator(c); run(s, 0.002); near(s.x[b], 5.4, 0.35); });
test('BJT common emitter bias', () => { const c = new Circuit(), v = c.node(), b = c.node(), q = c.node(); c.fix(v, () => 12); c.R(v, b, 1e6); c.R(v, q, 2200); c.add(new D.BJT(q, b, 0, { bf: 200, vaf: 1e9 })); const s = new Simulator(c); run(s, 0.002); near(s.x[q], 12 - 2200 * 200 * (12 - s.x[b]) / 1e6, 0.02); });
const amp = (c, p, m, o, vp, vn, x) => c.add(new D.OpAmp(p, m, o, vp, vn, x));
const rails = c => { const p = c.node('+12'), n = c.node('-12'); c.fix(p, rail(12)); c.fix(n, rail(-12)); return [p, n]; };
test('inverting op-amp', () => { const c = new Circuit(), [p, n] = rails(c), i = c.node(), m = c.node(), o = c.node(); c.fix(i, () => 1); c.R(i, m, 1e4); c.R(m, o, 47e3); amp(c, 0, m, o, p, n); const s = new Simulator(c); run(s, 0.01); near(s.x[o], -4.7, 0.001); assert.equal(s.nonconv, 0); });
test('op-amp clips at its rails', () => { const c = new Circuit(), [p, n] = rails(c), i = c.node(), m = c.node(), o = c.node(); c.fix(i, () => 1); c.R(i, m, 1e3); c.R(m, o, 1e5); amp(c, 0, m, o, p, n); const s = new Simulator(c); run(s, 0.01); near(s.x[o], -10.5, 0.05); });
test('op-amp slew rate', () => { const c = new Circuit(), [p, n] = rails(c), i = c.node(), o = c.node(); c.fix(i, t => t > 0.005 ? 5 : -5); amp(c, i, o, o, p, n, { sr: 0.5e6, gbw: 1e6 }); const s = new Simulator(c); run(s, 0.005); const t0 = s.t; while (s.x[o] < 0) s.step(); near(s.t - t0, 10e-6, 6e-6); });
for (const os of [1, 2, 4]) test(`op-amp relaxation oscillator pitch, ${os}x`, () => {
  const c = new Circuit(), [p, n] = rails(c), m = c.node(), pl = c.node(), o = c.node(); c.R(o, m, 1e5); c.C(m, 0, 1e-8); c.R(o, pl, 1e4); c.R(pl, 0, 1e4); amp(c, pl, m, o, p, n, { vos: 1e-3 });
  const s = new Simulator(c, { oversample: os }); run(s, 0.02); const f = freq(s, o, 0, 0.1); near(f, 1 / (2 * 1e-3 * Math.log(3)), 3); });
for (const [R, C] of [[1e5, 1e-8], [2e4, 1e-8]]) test(`40106 oscillator pitch R=${R}`, () => {
  const c = new Circuit(), p = c.node(); c.fix(p, rail(12)); const i = c.node(), o = c.node(); c.R(o, i, R); c.C(i, 0, C); c.add(new D.Logic([i], [o], p, 0, l => [!l[0]], { schmitt: true }));
  const s = new Simulator(c); run(s, 0.02); const f = freq(s, o, 6, 0.1), T = (R + 416) * C * Math.log((.59 / .39) * (1 - .39) / (1 - .59)); near(f * T, 1, 0.004); });
test('PNP mirror and exponential converter', () => { // two decades at 60 mV per decade
  const mk = v => { const c = new Circuit(), p = c.node(), b = c.node(), q = c.node(); c.fix(p, () => 12); c.fix(b, () => v); c.R(p, q, 100); const t = c.add(new D.BJT(q, b, 0, { Is: 1e-14, vaf: 1e9 })); const s = new Simulator(c); run(s, 0.003); return t.currents(s.x).ic; };
  near(mk(0.6) / mk(0.6 - VT * Math.log(100)), 100, 0.5); });
test('transistor multivibrator oscillates', () => {
  const c = new Circuit(), v = c.node(); c.fix(v, rail(9)); const [c1, c2, b1, b2] = [0, 0, 0, 0].map(() => c.node()); c.R(v, c1, 1e3); c.R(v, c2, 1e3); c.R(v, b1, 47e3); c.R(v, b2, 48e3); c.C(c1, b2, 1e-8); c.C(c2, b1, 1e-8);
  c.add(new D.BJT(c1, b1, 0)); c.add(new D.BJT(c2, b2, 0)); const s = new Simulator(c); run(s, 0.05); const f = freq(s, c1, 4, 0.05); near(f, 1 / (0.693 * 95e3 * 1e-8), 150); assert.ok(s.nonconv < 5, `nonconv ${s.nonconv}`); });
test('JFET and MOSFET', () => {
  const c = new Circuit(), v = c.node(), d = c.node(), g = c.node(), d2 = c.node(); c.fix(v, () => 12); c.fix(g, () => 5); c.R(v, d, 1000); c.add(new D.FET(d, 0, 0, { vto: -1.5, beta: 1e-3, lambda: 0 })); c.R(v, d2, 1000); c.add(new D.FET(d2, g, 0, { vto: 2, beta: 0.05 }));
  const s = new Simulator(c); run(s, 0.002); near(s.x[d], 12 - 2.25, 0.02); assert.ok(s.x[d2] < 0.1); });
test('OTA transconductance', () => {
  const c = new Circuit(), [p, n] = rails(c), a = c.node(), o = c.node(), i = c.node(); c.R(p, a, 22e3); c.R(o, 0, 1e4); c.fix(i, () => 0.005); const u = c.add(new D.OTA(i, 0, o, a, p, n)); const s = new Simulator(c); run(s, 0.01); near(s.x[o], u.ia * Math.tanh(0.005 / 2 / VT) * 1e4, 1e-3); near(u.ia, (24 - 1.25) / 22e3, 5e-5); });
test('regulator', () => { const c = new Circuit(), i = c.node(), o = c.node(); c.fix(i, rail(12)); c.add(new D.Regulator(i, o, 0, { v: 5 })); c.R(o, 0, 100); const s = new Simulator(c); run(s, 0.01); near(s.x[o], 5, 0.02); near(s.supplyCurrent(i), 0.05, 0.001); });

test('a chip without power costs no extra work, and still starts and stops cleanly', () => {
  let on = 0; const c = new Circuit(), v = c.node(), a = c.node(), o = c.node(); c.fix(v, () => on ? 12 : 0); c.R(a, 0, 1e5); c.R(o, 0, 1e5);
  c.add(new D.Logic([a], [o], v, 0, i => [!i[0]])); const s = new Simulator(c), run = n => { for (let i = 0; i < n; i++) s.frame(); };
  run(100); const idle = s.refines; run(500); assert.equal(s.refines, idle); on = 1; run(100); assert.ok(s.x[o] > 11.5, `output ${s.x[o]}`); on = 0; run(100); assert.ok(Math.abs(s.x[o]) < 0.05); const off = s.refines; run(500); assert.equal(s.refines, off);
});
