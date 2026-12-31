// Moog-style transistor ladder with op-amps: measures how fast the engine runs.
import { Circuit, Simulator } from '../js/engine/sim.js'; import * as D from '../js/engine/devices.js';
export function ladder(os) {
  const c = new Circuit(), p = c.node('+12'), n = c.node('-12'); c.fix(p, t => 12 * Math.min(1, t / .002)); c.fix(n, t => -12 * Math.min(1, t / .002));
  const N = () => c.node(), bias = [N(), N(), N(), N(), N()]; const Q = (a, b, e) => c.add(new D.BJT(a, b, e, { bf: 200 }));
  c.R(p, bias[4], 1500); for (let i = 4; i > 0; i--) c.R(bias[i], bias[i - 1], 390); c.R(bias[0], 0, 390 * 3);
  const t = N(); let a = N(), b = N(); const inn = N(), fb = N(); c.add(new D.Source(inn, 0, t => 0.05 * Math.sign(Math.sin(2 * Math.PI * 110 * t)), 50));
  Q(a, inn, t); Q(b, fb, t); const cv = N(), re = N(); Q(t, cv, re); c.R(re, n, 10000); c.R(cv, 0, 1000);
  for (let i = 0; i < 4; i++) { c.C(a, b, 1e-8); const a2 = N(), b2 = N(); Q(a2, bias[i + (i < 4 ? 1 : 0)], a); Q(b2, bias[i + 1], b); a = a2; b = b2; }
  c.R(p, a, 2200); c.R(p, b, 2200); c.C(a, b, 1e-8);
  const ip = N(), im = N(), o = N(); c.R(b, ip, 1e5); c.R(a, im, 1e5); c.R(ip, 0, 1e6); c.R(im, o, 1e6); c.add(new D.OpAmp(ip, im, o, p, n)); c.R(o, fb, 47e3); c.R(fb, 0, 1000);
  return { c, o, s: new Simulator(c, { oversample: os }) };
}
if (process.argv[1].endsWith('bench.mjs')) for (const os of [1, 2, 4]) {
  const { s, o } = ladder(os); let it = 0; const st = s.stamp; s.stamp = (...a) => { it++; st(...a); };
  for (let i = 0; i < 48000; i++) s.frame(); s.takeStats(); it = 0; s.steps = s.refines = 0; const t = performance.now(); for (let i = 0; i < 48000; i++) s.frame(); const dt = performance.now() - t, r = s.takeStats();
  console.log(`${os}x: 1 s of audio in ${dt.toFixed(0)} ms, ${(it / s.steps).toFixed(2)} passes/step, refined ${s.refines}, failures ${s.nonconv}, out ${r.min[o].toFixed(2)}..${r.max[o].toFixed(2)} V, ops ${s.m.ops}, D ${s.m.D.length} S ${s.m.S.length}`);
}
