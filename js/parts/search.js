// Finding parts by name, by what they are for, or by value: "tl072", "op amp", "knob", "10k", "100n", "47k pot".
import { PARTS } from './catalog.js';
import { parseValue, fmt } from '../units.js';

/** the parts most circuits need, shown first */
export const COMMON = ['gnd', 'v+12', 'v-12', 'resistor', 'capacitor', 'ecap', 'pot', '1n4148', 'led', '2n3904', 'tl072', 'jack', 'audio-out', 'probe'];
const ALSO = { pot: 'knob dial variable resistor', trimmer: 'trimpot preset', gnd: 'gnd earth 0v', 'audio-out': 'speaker sound hear headphones', probe: 'oscilloscope waveform', dmm: 'voltmeter ammeter ohmmeter dmm', psu: 'power supply', 'euro-power': 'power supply 12v', label: 'wire name tag connect', note: 'comment', jack: 'socket input output', spdt: 'toggle', switch: 'toggle', toggle3: 'toggle', ecap: 'polarised polarized', capacitor: 'ceramic film', keyboard: 'keys midi notes', fgen: 'oscillator test tone lfo', as3340: 'oscillator', as3320: 'filter', as3310: 'envelope', lm13700: 'vca vcf', v2164: 'vca' };
const flat = s => s.toLowerCase().replace(/[^a-z0-9+.]/g, '');
const KINDS = [['resistor', 'r', 'Ω'], ['pot', 'r', 'Ω'], ['trimmer', 'r', 'Ω'], ['capacitor', 'c', 'F'], ['ecap', 'c', 'F'], ['inductor', 'l', 'H']];

/** parts with their value already set: [{ id, k, v, name }] */
export function byValue(q) {
  const w = q.trim().split(/\s+/).filter(Boolean); if (/^(ohms?|Ω|[pnuµmkM]?F|[pnuµmkM]?H|[kM]Ω?)$/i.test(w[1] ?? '')) w.splice(0, 2, w[0] + w[1]);
  const at = w.findIndex(t => /^(\d+\.?\d*|\.\d+)(([pnuµkKMR]|m(?=H))(\d{0,2})(F|H|Ω|ohms?)?|Ω|ohms?)$/i.test(t) && !(/[a-z]\d+$/i.test(t) && Object.keys(PARTS).some(id => id.startsWith(t.toLowerCase())))); if (at < 0) return [];
  const t = w[at], v = parseValue(t.replace(/f$/, 'F').replace(/h$/, 'H')), u = /h$/i.test(t) ? 'H' : /f$/i.test(t) || /[pnuµ]/i.test(t) ? 'F' : 'Ω', rest = w.filter((_, i) => i !== at); if (!(v > 0)) return [];
  return KINDS.filter(([id, , unit]) => unit === u && (id === 'ecap' ? v >= 4.7e-7 : id === 'capacitor' ? v < 2.3e-5 : id === 'pot' || id === 'trimmer' ? v >= 100 && v <= 1e7 : true) && rest.every(r => hay(PARTS[id]).includes(r.toLowerCase())))
    .sort((a, b) => u === 'F' && v >= 1e-6 ? (b[0] === 'ecap') - (a[0] === 'ecap') : 0).map(([id, k, unit]) => ({ id, k, v, name: `${PARTS[id].name} ${fmt(v, unit)}` }));
}
const hay = p => `${p.name} ${p.id} ${flat(p.name)} ${ALSO[p.id] ?? ''}`.toLowerCase();
/** ids of matching parts, closest match first */
export function byName(q) {
  const t = q.trim().toLowerCase(), words = t.split(/\s+/), f = flat(t); if (!t) return []; const l = [];
  for (const p of Object.values(PARTS)) {
    const h = hay(p), more = `${h} ${p.cat} ${p.desc ?? ''}`.toLowerCase(), n = p.name.toLowerCase(), starts = w => h.split(/[^a-z0-9+.]+/).some(x => x.startsWith(w));
    const s = p.id === t || n === t ? 0 : f && (flat(p.name).startsWith(f) || p.id.startsWith(t)) ? 1 : words.every(starts) ? 2 : words.every(w => h.includes(w)) ? 3 : words.every(w => p.cat.toLowerCase().includes(w)) ? 4 : words.every(w => more.includes(w)) ? 5 : 9;
    if (s < 9) l.push([s, COMMON.includes(p.id) ? 0 : 1, l.length, p.id]);
  }
  return l.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]).map(x => x[3]);
}
