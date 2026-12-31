// Device models for control-voltage and sequencer chips.
import { Switch } from './devices.js';

/** Pulls a timing capacitor down whenever src.st.k changes, and lets go when it is empty (CD4538) */
export class Discharge extends Switch {
  constructor(a, b, vdd, src) { super(a, b, null, { ron: 60 }); this.vdd = vdd; this.src = src; this.k = src.st.k; }
  next(x) { return this.on ? x[this.a] - x[this.bn] > 0.03 * (x[this.vdd] - x[this.bn]) : this.src.st.k !== this.k; }
  event(x) { return this.next(x) !== this.on; }
  accept(x) { const n = this.next(x); if (n && !this.on) this.k = this.src.st.k; this.on = n; }
  state() { return [this.on, this.k]; } restore(v) { [this.on, this.k] = v; }
}

/** CD4046 oscillator. The capacitor between pins 6 and 7 is charged one way, then the other, by currents set at pins 11 and 12:
 *  the highest frequency is about 1/(R1 C1) and it falls in a straight line with the voltage on pin 9. */
export class VCO4046 {
  constructor(p) { Object.assign(this, p); this.s = 0; this.i = 0; this.over = 0; this.on = false; }
  bind(m) { const { c1, c2, r1, r2, out, sf } = this; this.a = m.s(c1, c1); this.b = m.s(c2, c2); this.p = m.s(r1, r1); this.q = m.s(r2, r2); this.o = m.s(out, out); this.f = m.s(sf, sf); }
  begin(t, h, bs, x) {
    const n = this.v0 = x[this.vss], v = this.v = x[this.vdd] - n; this.on = v > 2.5; if (!this.on) return;
    const G = 0.02, vi = Math.max(0, Math.min(v, x[this.vin] - n)); this.run = x[this.inh] - n < v / 2;
    bs[this.r1] += G * (n + vi); bs[this.r2] += G * (n + v); bs[this.sf] += 1e-4 * (n + Math.max(0, vi - 1.5)); bs[this.out] += v / 5000 * (n + (this.s ? v : 0));
    this.i = this.run ? Math.max(0, G * (n + vi - x[this.r1])) + Math.max(0, G * (n + v - x[this.r2])) : 0; const lo = this.s ? this.c2 : this.c1, hi = this.s ? this.c1 : this.c2;
    bs[lo] += 0.3 * n; bs[hi] += this.i;
  }
  stamp(x, W) { if (!this.on) { for (const k of ['a', 'b', 'p', 'q', 'o', 'f']) W[this[k]] += 1e-7; return; } W[this.p] += 0.02; W[this.q] += 0.02; W[this.f] += 1e-4; W[this.o] += this.v / 5000; W[this.s ? this.b : this.a] += 0.3; W[this.s ? this.a : this.b] += 1e-10; }
  past(x) { return x[this.s ? this.c1 : this.c2] - this.v0 - (this.v / 2 - 0.65 - this.over); }
  event(x) { return this.on && this.past(x) > 0; }
  accept(x) { if (!this.on) return; const p = this.past(x); if (p > 0) { this.over = Math.min(p, this.v / 8); this.s ^= 1; } } // start the next half early by the time this one ran late
  state() { return this.s; } restore(v) { this.s = v; }
}

/** AD633: W = (X1 − X2)(Y1 − Y2)/10 + Z */
export class Multiplier {
  constructor(p) { Object.assign(this, p); }
  bind(m) { const { x1, x2, y1, y2, z, w } = this; [this.a, this.b, this.c, this.d, this.e, this.o] = [x1, x2, y1, y2, z, w].map(k => m.s(w, k)); for (const k of [x1, x2, y1, y2, z]) m.s(k, k); }
  stamp(x, W, b) {
    const hi = x[this.vp] - 1.5, lo = x[this.vn] + 1.5, g = 0.02; if (hi - lo < 4) { W[this.o] += 1e-6; return; }
    const X = x[this.x1] - x[this.x2], Y = x[this.y1] - x[this.y2], z = x[this.z], e = X * Y / 10 + z; W[this.o] += g;
    if (e > hi || e < lo) { b[this.w] += g * (e > hi ? hi : lo); return; }
    const gx = g * Y / 10, gy = g * X / 10; W[this.a] -= gx; W[this.b] += gx; W[this.c] -= gy; W[this.d] += gy; W[this.e] -= g; b[this.w] += g * (e - z) - gx * X - gy * Y;
  }
}

/** DAC0800: two outputs that share a sink current of IREF × 255/256 according to the 8 input bits */
export class DAC0800 {
  constructor(p) { Object.assign(this, p); this.code = 0; this.iref = 0; }
  bind(m) { const { ref, com, io, no } = this; this.rr = m.s(ref, ref); this.rc = m.s(ref, com); m.s(com, com); this.k = [io, no].map(o => ({ o, r: m.s(o, ref), c: m.s(o, com), s: m.s(o, o) })); }
  read(x) { const t = x[this.vlc] + 1.4; let n = 0; for (const b of this.bits) n = n * 2 + (x[b] > t ? 1 : 0); return n; }
  stamp(x, W, b) {
    const G = 0.05, on = x[this.vp] - x[this.vn] > 8, v = x[this.ref] - x[this.com], g = on && v > 0 ? G : 1e-9; W[this.rr] += g; W[this.rc] -= g; this.iref = g * v;
    for (let j = 0; j < 2; j++) {
      const k = this.k[j], f = (j ? 255 - this.code : this.code) / 256, z = (x[k.o] - x[this.vn] - 2.5) / 0.1, s = z > 40 ? 1 : z < -40 ? 0 : 1 / (1 + Math.exp(-z)), i = f * this.iref, d = i * s * (1 - s) / 0.1 + 1e-10;
      W[k.r] += g * f * s; W[k.c] -= g * f * s; W[k.s] += d; b[k.o] += d * x[k.o]; b[this.vn] += i * s;
    }
  }
  event(x) { return this.read(x) !== this.code; }
  accept(x) { this.code = this.read(x); }
  state() { return this.code; } restore(v) { this.code = v; }
}
