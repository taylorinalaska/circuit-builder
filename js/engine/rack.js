// Patch cables between panel jacks, and the test gear beside the panel: keys, clock, LFO, a voltage knob, a simple synth voice and the speakers.
import { Source } from './devices.js';

export const GEAR = {
  '@cv': { name: 'KEYS CV', dir: 'out', tip: 'Pitch from the Keys panel, 1 V per octave' }, '@gate': { name: 'KEYS GATE', dir: 'out', tip: '10 V while a key is held' },
  '@clock': { name: 'CLOCK', dir: 'out', tip: '10 V pulses, four per beat' }, '@lfo': { name: 'LFO', dir: 'out', tip: 'Slow sine wave, −5 to +5 V' }, '@volts': { name: 'VOLTS', dir: 'out', tip: 'A steady voltage' },
  '@pitch': { name: 'VOICE 1V/OCT', dir: 'in', tip: 'Pitch of a ready-made synth voice, so you can hear a sequencer without building an oscillator' }, '@trig': { name: 'VOICE GATE', dir: 'in', tip: 'Starts a note on the voice. With nothing plugged in, the voice sounds all the time.' },
  '@spk': { name: 'SPEAKER', dir: 'in', tip: 'Listen to any jack' },
};
export const BENCH = { bpm: 120, lfo: 0.5, volts: 1, level: 0.5 };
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
  for (const w of cables) { const a = at(w.a), b = at(w.b); if (a !== undefined && b !== undefined && a !== b) c.R(a, b, 0.5); }
  c.setBench = b => { Object.assign(q, b); if (c.spk) c.spk.gain = q.level / 5; if (c.voice) c.voice.gain = q.level / 3; };
  c.part = null;
}
