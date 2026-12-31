// Runs the simulator off the main thread, paced by the sound card.
import { build, carry } from './engine/build.js';
let doc = { parts: [], wires: [] }, powered = false, rate = 48000, B = null, port = null, queued = 0, lastPull = 0, os = 4, auto = true, sel = null, recording = null, lastErr = '';
const keys = { note: 0, gate: 0 }, file = { data: null, rate: 48000 }; let held = {}, cores = new Map();
const TARGET = 2600, BLOCK = 256, BATCH = 8; let calm = 0, asleep = false;
let fir, hist, hp = 0, dc = [0, 0], ld = [0, 0], fade = 0, scopeBuf = [], scopeN = 0, load = 0, tState = 0, slow = 0, fast = 0, behind = 0, clock = performance.now();

function makeFir() { const n = 16 * os + 1, f = new Float64Array(n); let s = 0; for (let i = 0; i < n; i++) { const x = i - (n - 1) / 2, a = 0.92 / os, w = 0.42 - 0.5 * Math.cos(2 * Math.PI * i / (n - 1)) + 0.08 * Math.cos(4 * Math.PI * i / (n - 1)); f[i] = (x ? Math.sin(Math.PI * a * x) / (Math.PI * x) : a) * w; s += f[i]; } fir = os === 1 ? new Float64Array([1]) : f.map(v => v / s); hist = [new Float64Array(fir.length), new Float64Array(fir.length)]; hp = 0; }

/** sends the scope samples collected so far; a few blocks travel together */
function flush() { if (scopeN && B?.active.length) { const data = scopeBuf.map(b => b.slice(0, scopeN)); postMessage({ type: 'scope', ch: B.active, data, dt: B.sim.h }, data.map(d => d.buffer)); } scopeN = 0; }

function rebuild(keep) {
  flush();
  if (!keep) cores.clear(); else for (const id of cores.keys()) if (!doc.parts.some(p => p.id === id)) cores.delete(id);
  const old = keep && B?.sim ? B : null; let r;
  try { r = build(doc, { powered, rate, oversample: os, keys, file, cores }); } catch (e) { console.error(e); r = { errors: ['This circuit could not be simulated: ' + e.message] }; }
  if (r.errors.length) { B = null; postMessage({ type: 'errors', errors: r.errors }); lastErr = 'x'; return; }
  B = r; if (lastErr) { lastErr = ''; } postMessage({ type: 'errors', errors: [] });
  if (old) carry(old, B);
  for (const id in held) B.c.updaters.get(id)?.({ held: true });
  makeFir(); fade = Math.min(fade, 0.3);
  B.chans = [null, null, null, null]; for (const s of B.c.scopes) B.chans[s.ch] = s.node;
  B.active = B.chans.map((n, i) => n === null ? -1 : i).filter(i => i >= 0); scopeBuf = B.active.map(() => new Float32Array(BLOCK * os * BATCH)); scopeN = 0;
  const { audio } = B.c, active = B.active, nodes = active.map(i => B.chans[i]);
  B.sim.onStep = x => {
    let l = 0, r = 0; for (let i = 0; i < audio.length; i++) { const a = audio[i], z = x[a.ref]; l += (x[a.l] - z) * a.gain; r += (x[a.r] - z) * a.gain; }
    hist[0][hp] = l; hist[1][hp] = r; if (++hp >= hist[0].length) hp = 0;
    for (let i = 0; i < nodes.length; i++) scopeBuf[i][scopeN] = x[nodes[i]]; scopeN++;
  };
  for (const m of B.c.meters) Object.assign(m, { sum: 0, sq: 0, n: 0, last: 0, t0: 0, t1: 0, zc: 0, mean: 0 });
}
const conv = c => { const h = hist[c], n = fir.length; let s = 0, k = hp; for (let i = 0; i < n; i++) { s += fir[i] * h[k]; if (++k >= n) k = 0; } return s; };
const limit = v => { const a = Math.abs(v); return a < 0.8 ? v : Math.sign(v) * (0.8 + 0.19 * Math.tanh((a - 0.8) / 0.19)); };

function block() {
  const out = new Float32Array(BLOCK * 2), t0 = performance.now();
  if (B && !asleep) {
    const { sim } = B, meters = B.c.meters; if (scopeN >= BLOCK * os * BATCH) flush();
    for (let i = 0; i < BLOCK; i++) {
      sim.frame(); fade = Math.min(1, fade + 1 / 4000);
      for (let c = 0; c < 2; c++) { const v = conv(c); dc[c] += (v - dc[c]) * 0.0007; ld[c] = limit(v - dc[c]); out[2 * i + c] = ld[c] * fade; }
      for (let k = 0; k < meters.length; k++) { const m = meters[k], v = sim.x[m.a] - sim.x[m.b]; m.sum += v; m.sq += v * v; m.n++; if (m.mode === 'hz') { const h = m.hy ?? 0.02; if (m.up ? v < m.mean - h : v > m.mean + h) { m.up = !m.up; if (m.up) { if (!m.zc++) m.t0 = sim.t; m.t1 = sim.t; } } } }
    }
  }
  const el = performance.now() - t0; load += (el / (BLOCK / rate * 1000) - load) * 0.03;
  if (recording) { recording.push(out.slice()); }
  return out;
}
function quality() { if (!auto || !B || asleep) return; if (load > 0.8) slow++; else slow = 0; if (load < 0.33) fast++; else fast = 0; if (slow > 60 && os > 1) { os /= 2; slow = 0; load /= 2; rebuild(true); } else if (fast > 400 && os < 4) { os *= 2; fast = 0; load *= 2; rebuild(true); } }
function state() {
  if (asleep) return; const now = performance.now(); if (now - tState < 33) return; flush(); const dt = now - tState; tState = now; if (!B) { postMessage({ type: 'state', load, os }); return; }
  const { sim, c } = B, x = sim.x, st = sim.takeStats();
  // with the power off and nothing moving for ten seconds there is nothing to work out until the next change
  if (powered || !st.max.every((v, i) => v - st.min[i] < 1e-3)) calm = now; else if (now - calm > 10000) { asleep = true; load = 0; }
  const meters = c.meters.map(m => {
    if (m.n >= rate * 0.12) { const avg = m.sum / m.n, rms = Math.sqrt(m.sq / m.n); const ac = Math.sqrt(Math.max(0, m.sq / m.n - avg * avg)); if (m.mode === 'hz') { m.mean += (avg - m.mean) * 0.5; m.hy = Math.max(0.005, ac * 0.3); if (m.zc > 1) { m.out = (m.zc - 1) / (m.t1 - m.t0); m.idle = 0; m.zc = 1; m.t0 = m.t1; } else if ((m.idle = (m.idle ?? 0) + 1) > 20) m.out = 0; } else m.out = m.mode === 'vac' || m.mode === 'aac' ? m.conv(ac) : m.conv(avg); m.sum = m.sq = m.n = 0; }
    return { part: m.part, v: m.out ?? 0 };
  });
  const lights = c.lights.map(l => { l.a = (l.a ?? 0) + (l.fn(x) - (l.a ?? 0)) * 0.5; return [l.part, l.a]; });
  for (const { core } of c.mcus) if (core.port) for (const [n, i] of core.loose) st.avg[n] = st.min[n] = st.max[n] = core.port.bright(i) * core.port.logic;
  const mcus = c.mcus.map(({ part, core }) => { const o = core.out; core.out = ''; return { part, out: o, err: core.err, up: !!core.port?.on }; }); const warnings = []; for (const w of c.warns) { const m = w.fn(x); w.n = m ? Math.min(12, w.n + 1) : Math.max(0, w.n - 1); if (m) w.msg = m; if (w.n > 6) warnings.push({ part: w.part, msg: w.msg }); }
  let probe = null; if (sel && c.probes.has(sel)) { const o = c.probes.get(sel); probe = {}; const a = B.pa ??= {}; for (const k in o) { const v = o[k](x), key = sel + k; a[key] = key in a && typeof v === 'number' ? a[key] + (v - a[key]) * 0.25 : v; probe[k] = a[key]; } }
  postMessage({ type: 'state', t: sim.t, load, os, fail: sim.nonconv, avg: st.avg, rms: st.rms, min: st.min, max: st.max, meters, lights, warnings, step: powered ? c.rack?.step ?? -1 : -1, sel, probe, mcus, pins: sel ? B.nets.pins.get(sel) : null });
}
function pump() { // called when the sound card wants more
  const t0 = performance.now(); while (queued < TARGET && performance.now() - t0 < 25) { const o = block(); queued += BLOCK; port.postMessage(o, [o.buffer]); quality(); } state();
}
setInterval(() => { // no sound card yet: keep time with the clock
  const now = performance.now(); if (port && now - lastPull < 300) { clock = now; return; }
  let n = 0; if (now - clock > 200) clock = now - 50; while (clock < now && n++ < 12 && performance.now() - now < 25) { block(); clock += BLOCK / rate * 1000; quality(); } state();
}, 10);
onmessage = e => {
  const m = e.data; asleep = false; calm = performance.now();
  if (m.type === 'load') { const keep = m.keep; doc = m.doc; if (m.powered !== undefined) powered = m.powered; if (!keep) held = {}; rebuild(keep); }
  else if (m.type === 'power') { powered = m.on; if (powered) { fade = 0; } rebuild(false); }
  else if (m.type === 'param') { const p = doc.parts.find(p => p.id === m.id); if (!p) return; p.p = m.p; const up = B?.c.updaters.get(m.id); if (!up || up(m.full) !== true) rebuild(true); }
  else if (m.type === 'hold') { if (m.on) held[m.id] = 1; else delete held[m.id]; B?.c.updaters.get(m.id)?.({ held: m.on }); }
  else if (m.type === 'bench') { doc.bench = { ...doc.bench, ...m.bench }; B?.c.setBench(m.bench); }
  else if (m.type === 'note') { if (m.note !== undefined) keys.note = m.note; keys.gate = m.gate; }
  else if (m.type === 'serial') cores.get(m.id)?.core.type(m.text);
  else if (m.type === 'restart') { cores.delete(m.id); rebuild(true); }
  else if (m.type === 'select') sel = m.id;
  else if (m.type === 'file') { file.data = m.data; file.rate = m.rate; }
  else if (m.type === 'audio') { port = m.port; rate = m.rate; port.onmessage = q => { queued = q.data; lastPull = performance.now(); pump(); }; rebuild(true); }
  else if (m.type === 'quality') { auto = m.os === 'auto'; os = auto ? 4 : +m.os; slow = fast = 0; rebuild(true); }
  else if (m.type === 'record') { if (m.on) recording = []; else { const r = recording ?? []; recording = null; const d = new Float32Array(r.length * BLOCK * 2); r.forEach((b, i) => d.set(b, i * BLOCK * 2)); postMessage({ type: 'recorded', data: d, rate }, [d.buffer]); } }
};
