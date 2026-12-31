const MULT = { p: 1e-12, n: 1e-9, u: 1e-6, 'µ': 1e-6, 'μ': 1e-6, m: 1e-3, k: 1e3, K: 1e3, M: 1e6, G: 1e9, R: 1 };
/** Reads 4k7, 4.7k, 100n, 2u2, 1M, 47uF, 10 kΩ ... Returns NaN when it makes no sense. */
export function parseValue(s) {
  s = String(s).trim().replace(/\s+/g, '').replace(',', '.');
  let m = s.match(/^([-+]?\d+)([pnuµμmkKMGR])(\d+)(?:F|H|V|A|Hz|Ω|ohms?)?$/i);
  if (m && (MULT[m[2]] ?? MULT[m[2].toLowerCase()])) return parseFloat(`${m[1]}.${m[3]}`) * (MULT[m[2]] ?? MULT[m[2].toLowerCase()]);
  m = s.match(/^([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)([pnuµμmkKMGR]?)(?:F|H|V|A|Hz|Ω|W|s|ohms?)?$/);
  return m ? parseFloat(m[1]) * (m[2] ? MULT[m[2]] : 1) : NaN;
}
export function fmt(v, unit = '', digits = 3) {
  if (!Number.isFinite(v)) return '–'; const a = Math.abs(v); if (a < 1e-15) return '0 ' + unit;
  const S = [[1e9, 'G'], [1e6, 'M'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, 'µ'], [1e-9, 'n'], [1e-12, 'p']];
  const [k, p] = S.find(([k]) => a >= k * 0.99995) ?? S[7];
  return `${+(v / k).toPrecision(digits)} ${p}${unit}`.trim();
}
/** short label as printed on parts: 4k7, 100n */
export function short(v) { return fmt(v, '', 3).replace(' ', ''); }
const NOTES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
export function noteName(f) { if (!(f > 8)) return ''; const n = 69 + 12 * Math.log2(f / 440), r = Math.round(n), c = Math.round((n - r) * 100); return `${NOTES[((r % 12) + 12) % 12]}${Math.floor(r / 12) - 1} ${c >= 0 ? '+' : ''}${c}¢`; }
