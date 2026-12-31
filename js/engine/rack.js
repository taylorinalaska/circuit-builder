// Patch cables between panel jacks, and the test gear beside the panel: keys, clock, LFO, a voltage knob, a simple synth voice and the speakers.
import { Source } from './devices.js';

export const GEAR = {
  '@cv': { name: 'KEYS CV', dir: 'out', tip: 'Pitch from the Keys panel, 1 V per octave' }, '@gate': { name: 'KEYS GATE', dir: 'out', tip: '10 V while a key is held' },
  '@clock': { name: 'CLOCK', dir: 'out', tip: '10 V pulses, four per beat' }, '@lfo': { name: 'LFO', dir: 'out', tip: 'Slow sine wave, −5 to +5 V' }, '@volts': { name: 'VOLTS', dir: 'out', tip: 'A steady voltage' },
  '@pitch': { name: 'VOICE 1V/OCT', dir: 'in', tip: 'Pitch of a ready-made synth voice, so you can hear a sequencer without building an oscillator' }, '@trig': { name: 'VOICE GATE', dir: 'in', tip: 'Starts a note on the voice. With nothing plugged in, the voice sounds all the time.' },
  '@spk': { name: 'SPEAKER', dir: 'in', tip: 'Listen to any jack' },
  '@seq.clk': { name: 'SEQ CLOCK', dir: 'in', tip: 'Each pulse moves the sequencer one step. With nothing plugged in it follows the TEMPO knob of the test gear.' }, '@seq.cv': { name: 'SEQ CV', dir: 'out', tip: 'The pitch set by the knob of this step, 1 V per octave, in semitones' }, '@seq.gate': { name: 'SEQ GATE', dir: 'out', tip: '10 V for the first half of each step' },
  '@vco.voct': { name: 'VCO 1V/OCT', dir: 'in', tip: 'Pitch. Each volt adds an octave to the TUNE knob.' }, '@vco.saw': { name: 'VCO SAW', dir: 'out', tip: 'Bright and buzzy, 10 V peak to peak' }, '@vco.sq': { name: 'VCO SQUARE', dir: 'out', tip: 'Hollow, 10 V peak to peak' }, '@vco.tri': { name: 'VCO TRI', dir: 'out', tip: 'Soft, 10 V peak to peak' },
  '@env.gate': { name: 'ENV GATE', dir: 'in', tip: 'Rises while this is high, falls when it goes low' }, '@env.out': { name: 'ENV OUT', dir: 'out', tip: '0 to 5 V. Made to open a VCA or a filter.' },
  '@vca.in': { name: 'VCA IN', dir: 'in', tip: 'The sound to make louder or quieter' }, '@vca.cv': { name: 'VCA CV', dir: 'in', tip: 'Loudness: 0 V is silent, 5 V is full. With nothing plugged in it stays fully open.' }, '@vca.out': { name: 'VCA OUT', dir: 'out', tip: 'The sound after the volume change' },
};
export const BENCH = { bpm: 120, lfo: 0.5, volts: 1, level: 0.5, s1: 0, s2: 0.25, s3: 0.5833, s4: 1, tune: 130.8, attack: 0.005, release: 0.25, vca: 0.8 };
/** 'part:pin' or '@gear' */
export const plugOf = e => { const i = e.lastIndexOf(':'); return e[0] === '@' ? null : [e.slice(0, i), +e.slice(i + 1)]; };

export function buildRack(c, doc, nets) {
  const cables = doc.patch ?? [], used = new Set(cables.flatMap(w => [w.a, w.b])), node = new Map(), q = c.bench = { ...BENCH, ...doc.bench }; c.part = '@rack'; c.k = 0;
  const on = () => c.powered, at = e => node.get(e) ?? (() => { const p = plugOf(e); return p ? nets.pins.get(p[0])?.[p[1]] : undefined; })();
  for (const e of used) if (GEAR[e]) node.set(e, c.node(e));
  const out = (e, fn, r = 1000) => { if (used.has(e)) c.add(new Source(node.get(e), 0, (t, h) => on() ? fn(t, h) : 0, r)); };
  let v = c.keys.note / 12, ph = null, lp = 0, last = 0; const tick = (t, h) => { v = c.keys.note / 12; ph ??= t * q.bpm / 15; if (last) { ph += (t - last) * q.bpm / 15; lp += (t - last) * q.lfo; } else lp = t * q.lfo; last = t; };
  if (used.size) c.ticks.push(tick);
  out('@cv', () => v, 1); out('@gate', () => c.keys.gate ? 10 : 0); out('@clock', t => ((ph ?? 0) + (last ? (t - last) * q.bpm / 15 : 0)) % 1 < 0.5 ? 10 : 0); out('@lfo', () => 5 * Math.sin(6.283185307 * lp), 100); out('@volts', () => +q.volts, 1);
  for (const e of ['@pitch', '@trig', '@spk']) if (used.has(e)) c.R(node.get(e), 0, 1e5);
  if (used.has('@spk')) { const a = { l: node.get('@spk'), r: node.get('@spk'), ref: 0, gain: q.level / 5 }; c.audio.push(a); c.spk = a; }
  if (used.has('@pitch') || used.has('@trig')) { // saw through a low-pass that opens with the envelope
    const o = c.node('voice'), p = node.get('@pitch'), g = node.get('@trig'); let z = 0, env = 0, up = false, y1 = 0, y2 = 0;
    c.ticks.push((t, h) => { const x = c.sim.x, f = Math.min(8000, 65.406 * 2 ** Math.max(-3, Math.min(8, p ? x[p] : 0))), hi = g ? x[g] > (up ? 1 : 2) : true; z = (z + f * h) % 1; if (hi && !up) env = Math.max(env, 0.02); up = hi; const to = hi ? (env < 0.98 && !c.vhold ? 1 : 0.55) : 0; if (env > 0.97) c.vhold = true; if (!hi) c.vhold = false; env += (to - env) * (1 - Math.exp(-h / (to === 1 ? 0.0015 : hi ? 0.12 : 0.06))); const k = 1 - Math.exp(-6.28 * h * (200 + 5000 * env * env)); y1 += ((2 * z - 1) * 3 - y1) * k; y2 += (y1 - y2) * k; });
    c.add(new Source(o, 0, () => on() ? y2 * env : 0, 50)); c.R(o, 0, 1e5); const a = { l: o, r: o, ref: 0, gain: q.level / 3 }; c.audio.push(a); c.voice = a;
  }
  modules(c, q, used, node, out, on, () => ph ?? 0);
  for (const w of cables) { const a = at(w.a), b = at(w.b); if (a !== undefined && b !== undefined && a !== b) c.R(a, b, 0.5); }
  c.setBench = b => { Object.assign(q, b); if (c.spk) c.spk.gain = q.level / 5; if (c.voice) c.voice.gain = q.level / 3; };
  c.part = null;
}

/** The small test modules: a 4-step sequencer, a VCO, an envelope and a VCA. They are formulas, not circuits, and one with no cable costs nothing. */
function modules(c, q, used, node, out, on, phase) {
  const has = k => [...used].some(e => e.startsWith(`@${k}.`)), v = e => { const n = node.get(e); return n ? c.sim.x[n] : 0; }, z = c.rack = c.keys.rack ??= { step: -1, hi: false, ph: 0, env: 0 }; // kept while cables are moved
  for (const e of used) if (e[0] === '@' && e.includes('.') && GEAR[e].dir === 'in') c.R(node.get(e), 0, 1e5);
  if (has('seq')) {
    const own = !used.has('@seq.clk'); c.ticks.push(() => { if (!on()) { z.step = -1; z.hi = false; return; } if (own) { const p = phase(); z.step = Math.floor(p) % 4; z.hi = p % 1 < 0.5; return; } const h = v('@seq.clk') > (z.hi ? 1 : 2); if (h && !z.hi) z.step = (z.step + 1) % 4; z.hi = h; });
    out('@seq.cv', () => Math.round(12 * q['s' + (Math.max(0, z.step) + 1)]) / 12, 1); out('@seq.gate', () => z.hi ? 10 : 0);
  }
  if (has('vco')) {
    c.ticks.push((t, h) => { z.d = Math.min(0.45, q.tune * 2 ** Math.max(-6, Math.min(8, v('@vco.voct'))) * h); z.ph = (z.ph + z.d) % 1; });
    const soft = p => { const d = z.d || 1e-9; if (p < d) { p /= d; return p + p - p * p - 1; } if (p > 1 - d) { p = (p - 1) / d; return p * p + p + p + 1; } return 0; }; // rounds each jump off over two steps, so high notes stay clean
    out('@vco.saw', () => 5 * (2 * z.ph - 1 - soft(z.ph))); out('@vco.sq', () => 5 * ((z.ph < 0.5 ? 1 : -1) + soft(z.ph) - soft((z.ph + 0.5) % 1))); out('@vco.tri', () => 5 * (1 - 4 * Math.abs(z.ph - 0.5)));
  }
  if (has('env')) { let up = false; c.ticks.push((t, h) => { up = v('@env.gate') > (up ? 1 : 2); z.env += ((up ? 1.02 : 0) - z.env) * (1 - Math.exp(-4 * h / (up ? q.attack : q.release))); if (z.env > 1) z.env = 1; else if (z.env < 1e-6) z.env = 0; }); out('@env.out', () => 5 * z.env); }
  if (has('vca')) { const open = !used.has('@vca.cv'); let g = 0; c.ticks.push((t, h) => { g += (q.vca * (open ? 1 : Math.max(0, Math.min(1, v('@vca.cv') / 5))) - g) * (1 - Math.exp(-h / 0.0005)); }); out('@vca.out', () => g * v('@vca.in')); }
}
