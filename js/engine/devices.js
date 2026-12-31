// Device models. Convention: stamp() adds conductances to W and the matching currents to b.
import { VT } from './sim.js';

const clampExp = a => a > 80 ? Math.exp(80) * (a - 79) : Math.exp(a);

/** SPICE junction limiter: stops the exponential from overshooting between passes */
function pnjlim(v, old, nvt, vcrit, sim) {
  if (v > vcrit && Math.abs(v - old) > 2 * nvt) {
    sim.limited = true;
    if (old > 0) { const a = 1 + (v - old) / nvt; return a > 0 ? old + nvt * Math.log(a) : vcrit; }
    return nvt * Math.log(Math.max(v / nvt, 1e-3) + 1);
  }
  return v;
}

export class Diode {
  constructor(a, k, { Is = 2.52e-9, n = 1.752, bv = 0, Rs = 0 } = {}) { Object.assign(this, { a, k, Is, nvt: n * VT, bv, Rs }); this.vcrit = this.nvt * Math.log(this.nvt / (1.414 * Is)); this.v = 0; }
  bind(m) { const { a, k } = this; this.saa = m.s(a, a); this.skk = m.s(k, k); this.sak = m.s(a, k); this.ska = m.s(k, a); }
  stamp(x, W, b, sim) {
    let v = x[this.a] - x[this.k];
    if (this.bv && v < Math.min(0, -this.bv + 10 * VT)) { // zener region uses the mirrored limiter
      let r = -(v + this.bv), old = -(this.v + this.bv); r = pnjlim(r, old, VT, VT * 18, sim); v = -(r + this.bv);
    } else v = pnjlim(v, this.v, this.nvt, this.vcrit, sim);
    this.v = v;
    const nv = this.nvt; let i, g;
    if (v > -8 * nv) { const e = this.Is * clampExp(v / nv); i = e - this.Is; g = e / nv; } else { i = -this.Is; g = 0; }
    if (this.bv) { const e = 1e-9 * clampExp(-(v + this.bv) / VT); i -= e; g += e / VT; }
    if (this.Rs) { const f = 1 / (1 + g * this.Rs); if (f < 0.9999) { /* series resistance folded in by a local solve */ return this.stampRs(x, W, b); } }
    g += 1e-12; const q = i - g * v;
    W[this.saa] += g; W[this.skk] += g; W[this.sak] -= g; W[this.ska] -= g; b[this.a] -= q; b[this.k] += q;
  }
  solveRs(v) { // current through diode + Rs for total voltage v
    const nv = this.nvt; let i = this.ri > 0 ? this.ri : 1e-6;
    for (let n = 0; n < 30; n++) { const f = nv * Math.log(i / this.Is + 1) + i * this.Rs - v, d = nv / (i + this.Is) + this.Rs, s = f / d; let j = i - s; if (j <= 0) j = i / 10; if (Math.abs(j - i) < 1e-12 + 1e-9 * i) { i = j; break; } i = j; }
    this.ri = i; return i;
  }
  stampRs(x, W, b) {
    const v = this.v, i = this.solveRs(v), g = 1 / (this.nvt / (i + this.Is) + this.Rs), q = i - g * v;
    W[this.saa] += g; W[this.skk] += g; W[this.sak] -= g; W[this.ska] -= g; b[this.a] -= q; b[this.k] += q;
  }
  current(x) {
    const v = x[this.a] - x[this.k];
    if (this.Rs && v > 0.1) return this.solveRs(v);
    return this.Is * (clampExp(v / this.nvt) - 1) - (this.bv ? 1e-9 * clampExp(-(v + this.bv) / VT) : 0);
  }
}

export class BJT {
  constructor(c, b, e, { npn = true, Is = 1e-14, bf = 200, br = 4, vaf = 80 } = {}) {
    Object.assign(this, { c, bn: b, e, s: npn ? 1 : -1, Is, bf, br, iva: 1 / vaf }); this.vbe = this.vbc = 0; this.vcrit = VT * Math.log(VT / (1.414 * Is));
    this.q1 = this.q2 = 0; this.ih = 0;
  }
  // stored charge: 0.5 ns transit time, 8 pF base-emitter, 4 pF base-collector
  begin(t, h) { this.ih = 1 / h; }
  accept(x) { const s = this.s, vbe = s * (x[this.bn] - x[this.e]), vbc = s * (x[this.bn] - x[this.c]); this.q1 = 5e-10 * this.Is * clampExp(vbe / VT) + 8e-12 * vbe; this.q2 = 4e-12 * vbc; }
  bind(m) { const { c, bn, e } = this; this.i = [m.s(c, c), m.s(c, bn), m.s(c, e), m.s(bn, c), m.s(bn, bn), m.s(bn, e), m.s(e, c), m.s(e, bn), m.s(e, e)]; [this.s0, this.s1, this.s2, this.s3, this.s4, this.s5, this.s6, this.s7, this.s8] = this.i; }
  stamp(x, W, b, sim) {
    const s = this.s, vb = x[this.bn];
    const vbe = this.vbe = pnjlim(s * (vb - x[this.e]), this.vbe, VT, this.vcrit, sim);
    const vbc = this.vbc = pnjlim(s * (vb - x[this.c]), this.vbc, VT, this.vcrit, sim);
    const Is = this.Is;
    let ie = 0, ge = 0, ic = 0, gc = 0;
    if (vbe > -0.5) { const e = Is * clampExp(vbe / VT); ie = e - Is; ge = e / VT; } else ie = -Is;
    if (vbc > -0.5) { const e = Is * clampExp(vbc / VT); ic = e - Is; gc = e / VT; } else ic = -Is;
    let q = 1 - vbc * this.iva, dq = -this.iva; if (q < 0.1) { q = 0.1; dq = 0; }
    const it = (ie - ic) * q, gif = ge * q, gir = -gc * q + (ie - ic) * dq; // d/dvbe, d/dvbc
    const h1 = this.ih, id = (5e-10 * (ie + Is) + 8e-12 * vbe - this.q1) * h1, im = (4e-12 * vbc - this.q2) * h1;
    const gpi = ge / this.bf + (5e-10 * ge + 8e-12) * h1, gmu = gc / this.br + 4e-12 * h1 + 1e-12;
    const ib = ie / this.bf + ic / this.br + id + im, Ic = it - ic / this.br - im;
    // collector current Ic(vbe,vbc), base current ib(vbe,vbc)
    const cbe = gif, cbc = gir - gmu, qc = s * (Ic - cbe * vbe - cbc * vbc), qb = s * (ib - gpi * vbe - gmu * vbc);
    W[this.s1] += cbe + cbc; W[this.s2] -= cbe; W[this.s0] -= cbc;
    W[this.s4] += gpi + gmu; W[this.s5] -= gpi; W[this.s3] -= gmu;
    W[this.s7] -= cbe + cbc + gpi + gmu; W[this.s8] += cbe + gpi; W[this.s6] += cbc + gmu;
    b[this.c] -= qc; b[this.bn] -= qb; b[this.e] += qc + qb;
  }
  currents(x) {
    const s = this.s, vbe = s * (x[this.bn] - x[this.e]), vbc = s * (x[this.bn] - x[this.c]);
    const ie = this.Is * (clampExp(vbe / VT) - 1), ic = this.Is * (clampExp(vbc / VT) - 1), it = (ie - ic) * Math.max(0.1, 1 - vbc * this.iva);
    return { ic: s * (it - ic / this.br), ib: s * (ie / this.bf + ic / this.br) };
  }
}

/** Square-law FET, used for JFETs and MOSFETs (channel only) */
export class FET {
  constructor(d, g, s, { n = true, vto = -1.5, beta = 1e-3, lambda = 0.01 } = {}) { Object.assign(this, { d, gn: g, sn: s, p: n ? 1 : -1, vto, beta, lambda }); this.vg = 0; }
  bind(m) { const { d, gn, sn } = this; this.dd = m.s(d, d); this.dg = m.s(d, gn); this.ds = m.s(d, sn); this.sd = m.s(sn, d); this.sg = m.s(sn, gn); this.ss = m.s(sn, sn); m.s(gn, gn); }
  eval(vgs, vds) {
    const vt = vgs - this.vto, k = this.beta, sw = 0.03; // sw: soft turn-on in volts
    const ov = vt > 20 * sw ? vt : sw * Math.log1p(Math.exp(Math.max(-60, vt / sw))), dov = vt > 20 * sw ? 1 : 1 / (1 + Math.exp(-Math.max(-60, vt / sw)));
    const l = 1 + this.lambda * vds;
    if (vds < ov) { this.i = k * vds * (2 * ov - vds) * l; this.gm = 2 * k * vds * l * dov; this.gd = 2 * k * (ov - vds) * l + this.lambda * k * vds * (2 * ov - vds); }
    else { this.i = k * ov * ov * l; this.gm = 2 * k * ov * l * dov; this.gd = this.lambda * k * ov * ov; }
  }
  stamp(x, W, b, sim) {
    const p = this.p; let vd = p * x[this.d], vs = p * x[this.sn], vg = p * x[this.gn];
    const rev = vd < vs; const lo = rev ? vd : vs; let vgs = vg - lo; const vds = Math.abs(vd - vs);
    if (Math.abs(vgs - this.vg) > 1.5 && vgs > this.vto - 1) { vgs = this.vg + Math.sign(vgs - this.vg) * 1.5; if (vgs < this.vto - 1) vgs = this.vto - 0.9; sim.limited = true; }
    this.vg = vgs; this.eval(vgs, vds);
    const { i, gm } = this, gd = this.gd + 1e-10, q = p * (i - gm * vgs - gd * vds);
    if (!rev) { W[this.dd] += gd; W[this.dg] += gm; W[this.ds] -= gd + gm; W[this.sd] -= gd; W[this.sg] -= gm; W[this.ss] += gd + gm; b[this.d] -= q; b[this.sn] += q; }
    else { W[this.ss] += gd; W[this.sg] += gm; W[this.sd] -= gd + gm; W[this.ds] -= gd; W[this.dg] -= gm; W[this.dd] += gd + gm; b[this.sn] -= q; b[this.d] += q; }
  }
  current(x) { const p = this.p, vd = p * x[this.d], vs = p * x[this.sn], r = vd < vs; this.eval(p * x[this.gn] - Math.min(vd, vs), Math.abs(vd - vs)); return p * (r ? -this.i : this.i); }
}

/** Op-amp: input offset, gain-bandwidth, slew rate, rail limits, output resistance and current limit. */
export class OpAmp {
  constructor(ip, im, out, vp, vn, o = {}) {
    Object.assign(this, { ip, im, out, vp, vn, gbw: 3e6, sr: 13e6, A0: 2e5, hiM: 1.5, loM: 1.5, ro: 60, imax: 0.026, vos: 0, vmin: 3 }, o);
    this.v = 0; this.reg = 0; this.lreg = 0; this.i = 0; this.k = 2 * Math.PI * this.gbw / this.sr; this.go = 1 / this.ro; this.h = 1e-6;
  }
  bind(m) { const { ip, im, out, vp, vn } = this; this.sp = m.s(out, ip); this.sm = m.s(out, im); this.so = m.s(out, out); this.svp = m.s(out, vp); this.svn = m.s(out, vn); m.s(ip, ip); m.s(im, im); this.po = m.s(vp, out); this.no = m.s(vn, out); }
  begin(t, h) { this.h = h; this.v0 = this.v * (1 - Math.min(0.5, 2 * Math.PI * this.gbw / this.A0 * h)); }
  stamp(x, W, b, sim) {
    const xp = x[this.vp], xn = x[this.vn], xo = x[this.out];
    if (xp - xn < this.vmin) { this.E = 0; W[this.so] += 1e-4; this.off = true; return; }
    this.off = false;
    let hi = xp - this.hiM, lo = xn + this.loM; if (hi < lo) hi = lo = (hi + lo) / 2;
    const swing = this.h * this.sr, k = this.k, w = Math.min(0.15, (hi - lo) / 4);
    let vd = x[this.ip] - x[this.im] + this.vos;
    let a = k * vd, rt = Math.sqrt(1 + a * a), u = this.v0 + swing * a / rt;
    let reg = u > hi || (a > 4) ? 1 : u < lo || (a < -4) ? -1 : 0;
    const old = this.reg;
    if (old && reg === -old) { // jumped straight across the linear region: look at the middle first
      let s = ((hi + lo) / 2 - this.v0) / swing; s = s > 0.9 ? 0.9 : s < -0.9 ? -0.9 : s; a = s / Math.sqrt(1 - s * s); reg = 0; sim.limited = true;
    } else if (!old && reg) { // leaving the linear region: stop at its edge once
      let s = ((reg > 0 ? hi - w : lo + w) - this.v0) / swing; s = s > 0.9 ? 0.9 : s < -0.9 ? -0.9 : s; a = s / Math.sqrt(1 - s * s); sim.limited = true;
    }
    this.reg = reg; const vdE = a / k; rt = Math.sqrt(1 + a * a); u = this.v0 + swing * a / rt;
    let du = swing * k / (rt * rt * rt), E, dh = 0, dl = 0;
    if (u >= hi + w) { E = hi; du = 0; dh = 1; } else if (u > hi - w) { const z = (hi + w - u); E = hi - z * z / (4 * w); const s = z / (2 * w); du *= s; dh = 1 - s; }
    else if (u <= lo - w) { E = lo; du = 0; dl = 1; } else if (u < lo + w) { const z = (u - lo + w); E = lo + z * z / (4 * w); const s = z / (2 * w); du *= s; dl = 1 - s; }
    else E = u;
    this.E = E;
    const go = this.go; let r = go * (E - xo) / this.imax;
    // same idea for the current limit: never leap from one saturated end to the other
    let rg = r > 1.5 ? 1 : r < -1.5 ? -1 : 0; const ol = this.lreg;
    if (ol && rg === -ol) { r = 0; rg = 0; sim.limited = true; } else if (!ol && rg) { r = 1.2 * rg; sim.limited = true; }
    this.lreg = rg; const xoE = E - r * this.imax / go;
    const rr = Math.sqrt(1 + r * r * r * r), f = 1 / Math.sqrt(rr), i = this.imax * r * f;
    const g = go * f / rr + 1e-6; // slope of the soft current limit
    // i flows into the output node: di = g*(dE - dxo)
    const gE = g * du, gh = g * dh, gl = g * dl;
    W[this.sp] -= gE; W[this.sm] += gE; W[this.so] += g; W[this.svp] -= gh; W[this.svn] -= gl;
    b[this.out] += i - gE * (vdE - this.vos) + g * xoE - gh * xp - gl * xn;
    const rail = i > 0 ? this.vp : this.vn, rs = i > 0 ? this.po : this.no; // current comes out of the matching rail
    W[rs] -= g; b[rail] -= i + g * xoE; this.i = i;
  }
  accept() { if (this.off) this.v = 0; else this.v = this.E; }
  current() { return this.off ? 0 : this.i || 0; }
  state() { return this.v; } restore(v) { this.v = v; }
}

/** Transconductance amp core: Iout = Iabc * tanh(vd / 2VT). The bias pin sits two junctions above V-. */
export class OTA {
  constructor(ip, im, out, abc, vp, vn) { Object.assign(this, { ip, im, out, abc, vp, vn }); this.vb = 0; this.nvt = 2 * VT; this.i = this.ia = 0; this.Is = 1e-15; this.vcrit = 1.0; this.vd = 0; }
  bind(m) {
    const { ip, im, out, abc, vp, vn } = this; this.oi = m.s(out, ip); this.om = m.s(out, im); this.oa = m.s(out, abc); this.on = m.s(out, vn); this.oo = m.s(out, out); this.op = m.s(out, vp);
    this.aa = m.s(abc, abc); this.an = m.s(abc, vn); this.na = m.s(vn, abc); this.nn = m.s(vn, vn); m.s(ip, ip); m.s(im, im);
  }
  stamp(x, W, b, sim) {
    const xn = x[this.vn], xp = x[this.vp], xo = x[this.out];
    const vb = this.vb = pnjlim(x[this.abc] - xn, this.vb, this.nvt, this.vcrit, sim);
    const e = this.Is * clampExp(vb / this.nvt), ia = Math.max(0, e - this.Is), ga = e / this.nvt + 1e-12;
    W[this.aa] += ga; W[this.an] -= ga; W[this.na] -= ga; W[this.nn] += ga; const qa = ia - ga * vb; b[this.abc] -= qa; b[this.vn] += qa;
    if (xp - xn < 2) return;
    let vd = x[this.ip] - x[this.im]; const th = Math.tanh(vd / (2 * VT)), gmv = (1 - th * th) / (2 * VT);
    // output compliance: current fades out near the rail it is pushing towards
    const up = th >= 0, z = (up ? xp - 0.7 - xo : xo - xn - 0.7) / 0.1, s = z > 40 ? 1 : z < -40 ? 0 : 1 / (1 + Math.exp(-z)), ds = s * (1 - s) / 0.1;
    const i = ia * th * s, gd = ia * gmv * s, gb = ga * th * s, gz = Math.abs(ia * th * ds) + 1e-9 * 0;
    W[this.oi] -= gd; W[this.om] += gd; W[this.oa] -= gb; W[this.on] += gb; W[this.oo] += gz;
    W[up ? this.op : this.on] -= gz;
    b[this.out] += i - gd * vd - gb * vb + gz * (xo - (up ? xp : xn));
    b[up ? this.vp : this.vn] -= i; this.i = i; this.ia = ia;
  }
}

/** One 2164 cell: current in (virtual ground), current out, gain falls 20 dB per 0.66 V */
export class VCA {
  constructor(i, o, c, gnd, vp, vn) { Object.assign(this, { i, o, c, gnd, vp, vn }); }
  bind(m) { const { i, o, c, gnd } = this; this.ii = m.g(i, i); this.ig = m.g(i, gnd); this.oi = m.s(o, i); this.og = m.s(o, gnd); this.oc = m.s(o, c); this.oo = m.s(o, o); m.s(i, i); m.s(c, c); }
  stamp(x, W, b) {
    const gn = x[this.gnd]; if (x[this.vp] - gn < 3) return;
    const G = 0.02, IM = 1.6e-3, K = -Math.LN10 / 0.66;
    let a = K * (x[this.c] - gn), da = K; if (a > 2.3026) { a = 2.3026; da = 0; }
    const gain = Math.exp(a), vi = x[this.i] - gn, r = G * vi / IM, d = Math.sqrt(1 + r * r * r * r), sq = Math.sqrt(d);
    const cur = gain * IM * r / sq, gi = gain * G / (sq * d), gc = cur * da;
    W[this.oi] -= gi; W[this.og] += gi + gc; W[this.oc] -= gc; W[this.oo] += 1e-7;
    b[this.o] += cur - gi * vi - gc * (x[this.c] - gn);
  }
}

/** Unbuffered CMOS inverter (4069UB), good for linear use */
export class Inverter {
  constructor(i, o, vp, vn) { Object.assign(this, { i, o, vp, vn }); }
  bind(m) { const { i, o, vp, vn } = this; this.oi = m.s(o, i); this.oo = m.s(o, o); this.op = m.s(o, vp); this.on = m.s(o, vn); m.s(i, i); }
  stamp(x, W, b) {
    const p = x[this.vp], n = x[this.vn], vdd = p - n; if (vdd < 2) { W[this.oo] += 1e-6; return; }
    const mid = (p + n) / 2, half = vdd / 2, A = 30, a = A * (x[this.i] - mid) / half, th = Math.tanh(a), E = mid - half * th, dE = -A * (1 - th * th), g = vdd / 9000;
    W[this.oi] -= g * dE; W[this.oo] += g; b[this.o] += g * (E - dE * x[this.i]);
  }
}

/** On/off conductance driven by a function of the previous solution, e.g. analog switches */
export class Switch {
  constructor(a, b, ctl, { ron = 100, on = false } = {}) { Object.assign(this, { a, bn: b, ctl, g: 1 / ron, on }); }
  bind(m) { const { a, bn } = this; this.aa = m.s(a, a); this.bb = m.s(bn, bn); this.ab = m.s(a, bn); this.ba = m.s(bn, a); }
  stamp(x, W) { const g = this.on ? this.g : 1e-11; W[this.aa] += g; W[this.bb] += g; W[this.ab] -= g; W[this.ba] -= g; }
  event(x) { return this.ctl(x, this.on) !== this.on; }
  accept(x) { this.on = this.ctl(x, this.on); }
  current(x) { return (this.on ? this.g : 0) * (x[this.a] - x[this.bn]); }
  state() { return this.on; } restore(v) { this.on = v; }
}

/**
 * CMOS logic chip. fn(inputs, state, edge) -> outputs. Inputs are read after each step and outputs change on the next,
 * with the late part of the step made up so oscillators keep their exact pitch.
 */
export class Logic {
  constructor(ins, outs, vdd, vss, fn, { schmitt = false, init = {}, ttl = false, ron = 1, ths = null } = {}) {
    Object.assign(this, { ins, outs, vdd, vss, fn, schmitt, st: init, ttl, ron, ths }); // ths: { input: [high, low] } as fractions of the supply
    this.lv = new Uint8Array(ins.length); this.q = new Float64Array(outs.length); this.fix = new Float64Array(outs.length); this.vprev = new Float64Array(ins.length); this.tmp = new Uint8Array(ins.length); this.H = 1; this.first = true;
    // each input's thresholds: volts + share of the supply
    const n = ins.length; this.hi = new Float64Array(n); this.lo = new Float64Array(n); this.off = ttl ? [1.5, 1.3] : [0, 0]; for (let k = 0; k < n; k++) [this.hi[k], this.lo[k]] = ths?.[k] ?? (ttl ? [0, 0] : schmitt ? [0.59, 0.39] : [0.51, 0.49]);
  }
  bind(m) { this.so = this.outs.map(o => m.s(o, o)); for (const i of this.ins) m.g(i, i); }
  begin(t, h, bs, x) {
    const n = x[this.vss], v = x[this.vdd] - n, g = this.g = v > 2 ? v / (5000 * this.ron) : 1e-7, late = h > 0.9 * this.H ? 0.3 / h : 0; // spread over a few full steps so the scope never shows it
    for (let k = 0; k < this.outs.length; k++) {
      const o = this.outs[k], q = this.q[k]; if (Number.isNaN(q)) continue;
      bs[o] += g * (n + v * (q + this.fix[k] * late)); const i = g * (n + v * q - x[o]); bs[q > 0.5 ? this.vdd : this.vss] -= i;
    }
  }
  stamp(x, W) { for (let k = 0; k < this.so.length; k++) W[this.so[k]] += Number.isNaN(this.q[k]) ? 1e-10 : this.g; }
  event(x) {
    const n = x[this.vss], s = x[this.vdd] - n; if (s < 2) return !this.first; if (this.first) return true; // first: no supply yet, so only losing or gaining it is an event
    const { ins, lv, hi, lo, off } = this; for (let k = 0; k < ins.length; k++) { const v = x[ins[k]]; if (lv[k] ? v < n + (off[1] + lo[k] * s) : v > n + (off[0] + hi[k] * s)) return true; }
    return false;
  }
  accept(x, h, t, sim) {
    this.H = sim.h; if (h > 0.9 * this.H) for (let k = 0; k < this.fix.length; k++) { const v = this.fix[k]; if (v) this.fix[k] = v > 1e-18 || v < -1e-18 ? v * 0.7 : 0; } // stop at zero: the tiniest numbers are very slow to work with
    if (x[this.vdd] - x[this.vss] < 2) { for (let k = 0; k < this.ins.length; k++) this.vprev[k] = x[this.ins[k]]; this.q.fill(0); this.first = true; return; }
    const n = x[this.vss], s = x[this.vdd] - n, { off } = this; let ch = this.first, f = 1;
    for (let k = 0; k < this.ins.length; k++) {
      const v = x[this.ins[k]], o = this.lv[k], hi = n + (off[0] + this.hi[k] * s), lo = n + (off[1] + this.lo[k] * s), nw = o ? (v < lo ? 0 : 1) : (v > hi ? 1 : 0); this.tmp[k] = o;
      if (nw !== o) { ch = true; this.lv[k] = nw; const p = this.vprev[k], d = v - p; if (d) f = Math.min(1, Math.max(0, ((o ? lo : hi) - p) / d)); }
      this.vprev[k] = v;
    }
    if (!ch) return;
    const r = this.fn(this.lv, this.st, (i) => this.lv[i] && !this.tmp[i] && !this.first);
    for (let k = 0; k < this.outs.length; k++) { const nq = r[k] === null ? NaN : +r[k], o = this.q[k]; if (!this.first && !Number.isNaN(nq) && !Number.isNaN(o)) this.fix[k] += (1 - f) * (nq - o) * h; this.q[k] = nq; }
    this.first = false;
  }
  state() { return { lv: [...this.lv], q: [...this.q], st: structuredClone(this.st) }; }
  restore(s) { this.lv.set(s.lv); this.q.set(s.q.map(v => v ?? NaN)); this.st = s.st; this.first = false; }
}

/** 555 timer; the threshold divider is made of real resistors in the part definition */
export class Timer555 {
  constructor(p, cmos) { Object.assign(this, p); this.cmos = cmos; this.q = 0; this.fix = this.late = 0; this.H = 1; this.pv = [0, 0]; this.dg = cmos ? 1 / 25 : 1 / 12; }
  bind(m) { const { out, dis, gnd, vcc } = this; this.oo = m.s(out, out); this.dd = m.s(dis, dis); this.dn = m.s(dis, gnd); this.nd = m.s(gnd, dis); this.nn = m.s(gnd, gnd); this.ov = m.s(out, vcc); this.og = m.s(out, gnd); }
  next(x) {
    const g = x[this.gnd]; if (x[this.vcc] - g < 2) return 0; if (x[this.rst] - g < 0.7) return 0;
    if (x[this.trg] < x[this.mid]) return 1; if (x[this.thr] > x[this.cv]) return 0; return this.q;
  }
  stamp(x, W, b) {
    const on = x[this.vcc] - x[this.gnd] > 2, G = on ? 1 / 12 : 1e-7, drop = this.cmos ? 0.05 : 1.3; W[this.oo] += G;
    if (this.q && on) { W[this.ov] -= G; b[this.out] -= G * (drop - this.late * (x[this.vcc] - x[this.gnd] - drop)); } else { W[this.og] -= G; b[this.out] += G * (on ? 0.05 + this.late * (x[this.vcc] - x[this.gnd] - drop) : 0); }
    if (on && !this.q) { const d = this.dg; W[this.dd] += d; W[this.nn] += d; W[this.dn] -= d; W[this.nd] -= d; } else W[this.dd] += 1e-11;
  }
  event(x) { return this.next(x) !== this.q; }
  begin(t, h) { this.late = h > 0.9 * this.H ? this.fix * 0.3 / h : 0; }
  accept(x, h, t, sim) {
    const n = this.next(x); this.H = sim.h; if (h > 0.9 * this.H) this.fix = Math.abs(this.fix) > 1e-18 ? this.fix * 0.7 : 0;
    if (n !== this.q) { const v = n ? x[this.trg] - x[this.mid] : x[this.thr] - x[this.cv], p = this.pv[n], d = v - p, f = d ? Math.min(1, Math.max(0, -p / d)) : 1; this.fix += (1 - f) * (n - this.q) * h; this.q = n; }
    this.pv[1] = x[this.trg] - x[this.mid]; this.pv[0] = x[this.thr] - x[this.cv];
  }
  state() { return this.q; } restore(v) { this.q = v; }
}

/** CEM3340 / AS3340 VCO, following the equations in the Curtis datasheet */
export class VCO3340 {
  constructor(p) { Object.assign(this, p); this.up = 1; this.ie = 0; this.syncT = 0; this.ph = 0; this.vs = 0; this.i14 = 0; this.tri = 0; this.saw = 0; this.pul = 0; this.flip = 0; this.hEv = 1; }
  bind(m) { for (const k of ['p1', 'p2', 'p15', 'p13', 'p10', 'p8', 'p4', 'p7', 'p14', 'p11']) this['s' + k] = m.s(this[k], this[k]); this.s10t = m.s(this.p10, this.p11); }
  begin(t, h, bs, x) {
    const g = x[this.gnd], vcc = x[this.vcc] - g, vee = x[this.vee]; this.on = vcc > 6 && vee - g < -2; if (!this.on) return;
    bs[this.p1] += (vee + 3.0) * 10; bs[this.p2] += (vee + 22 * VT) * 10;
    bs[this.p15] += g * 1e-1; bs[this.p13] += g * 1e-1;
    const i1 = 10 * (vee + 3.0 - x[this.p1]), i2 = 10 * (vee + 22 * VT - x[this.p2]), ic = Math.max(0, 1e-1 * (x[this.p15] - g)), ir = Math.max(0, 1e-1 * (x[this.p13] - g));
    this.i14 = i1 > 1e-9 ? Math.max(0, i2) * (1 - ic / i1) : 0; bs[this.p14] += this.i14;
    this.ie = Math.min(6e-4, ir * Math.exp(Math.max(-50, Math.min(20, -(x[this.p14] - g) / VT))));
    bs[this.p7] -= 0; bs[this.p7] += this.ie / 4;
    bs[this.p11] += (this.up ? this.ie : -this.ie) + this.flip * Math.min(1, this.hEv / h) * this.ie;
    bs[this.p8] += 1e-2 * (g + this.saw); bs[this.p4] += 1e-3 * (this.pul ? x[this.vcc] - 1.3 : 0);
    this.th = vcc / 3;
  }
  stamp(x, W, b) {
    if (!this.on) { W[this.sp15] += 1e-6; W[this.sp13] += 1e-6; W[this.sp11] += 1e-7; return; }
    W[this.sp1] += 10; W[this.sp2] += 10; W[this.sp15] += 1e-1; W[this.sp13] += 1e-1; W[this.sp8] += 1e-2; W[this.sp4] += this.pul ? 1e-3 : 1e-9;
    W[this.sp10] += 1e-2; W[this.s10t] -= 1e-2; W[this.sp11] += 1e-11; W[this.sp14] += 1e-9; W[this.sp7] += 1e-9;
  }
  event(x) {
    if (!this.on) return false; const v = x[this.p11] - x[this.gnd]; if (this.up ? v > this.th : v < 0) return true;
    return (this.pulse(x, this.sawOf(v)) !== this.pul) || (x[this.p6] - this.vs < -1);
  }
  sawOf(v) { return this.up ? v : 2 * this.th - v; }
  pulse(x, saw) { return x[this.p5] - x[this.gnd] > saw / 2 ? 1 : 0; }
  accept(x, h) {
    this.hEv = h; if (!this.on) { this.vs = x[this.p6]; return; }
    const v = x[this.p11] - x[this.gnd], pv = this.pv ?? 0; this.flip = 0;
    if (this.up && v >= this.th) { this.up = 0; this.flip = -2 * Math.min(1, (v - this.th) / Math.max(1e-9, v - pv)); }
    else if (!this.up && v <= 0) { this.up = 1; this.flip = 2 * Math.min(1, -v / Math.max(1e-9, pv - v)); }
    const s = x[this.p6]; if (s - this.vs < -1) { this.up ^= 1; this.vs = s; } else this.vs += (s - this.vs) * 0.3; // hard sync: falling edge reverses the triangle
    this.pv = v; this.saw = Math.max(0, this.sawOf(v)); this.pul = this.pulse(x, this.saw);
  }
  state() { return this.up; } restore(v) { this.up = v; }
}

/** AS3320 / CEM3320 four-pole filter. Figures from the ALFA RPAR datasheet: IREF 63 uA, cell gain 1 at 0 V and 3 at most,
 *  60 mV per decade (rising voltage lowers the frequency), buffers with 50 ohm output that sink 0.5 mA, resonance gm 1 mmho at 100 uA. */
export class VCF3320 {
  constructor(p) { Object.assign(this, p); this.vi = [0, 0, 0, 0]; this.vo = [0, 0, 0, 0]; this.gain = 0; this.ir = 0; }
  bind(m) {
    this.k = [0, 1, 2, 3].map(j => { const i = this.in[j], c = this.cap[j], o = this.out[j]; return { ii: m.s(i, i), ci: m.s(c, i), cv: m.s(c, this.fc), cc: m.s(c, c), oc: m.s(o, c), oo: m.s(o, o) }; });
    const i = this.in[0]; this.qv = m.s(i, this.vres); this.qr = m.s(i, this.ires); this.rr = m.s(this.ires, this.ires);
  }
  stamp(x, W, b, sim) {
    const g = x[this.gnd], vcc = x[this.vcc] - g, on = this.on = vcc > 6 && x[this.vee] - g < -1.5;
    if (!on) { for (const k of this.k) { W[k.ii] += 1e-6; W[k.cc] += 1e-9; W[k.oo] += 1e-6; } W[this.rr] += 1e-6; this.gain = this.ir = 0; return; }
    const IREF = 63e-6, IS = 5e-4, VC = 0.06 / Math.LN10, fc = x[this.fc] - g;
    const a = Math.exp(Math.max(-30, Math.min(30, -fc / VC))), t = (a / 3) ** 4, A = a / (1 + t) ** 0.25, dA = -A / (1 + t) / VC; this.gain = A;
    for (let j = 0; j < 4; j++) {
      const k = this.k[j], i = this.in[j], c = this.cap[j], o = this.out[j];
      // input: a junction that carries IREF with the pin at 0 V
      const v = this.vi[j] = pnjlim(x[i] - g, this.vi[j], VT, 0.12, sim), ii = IREF * clampExp(v / VT), gi = ii / VT + 1e-12;
      W[k.ii] += gi; b[i] -= ii - gi * (v + g);
      // cell: A * (IREF - input current) into the capacitor, fading out at the ends of the swing
      const d = IREF - ii, up = d >= 0, xc = x[c] - g, z = (up ? vcc - 2.5 - xc : xc - 0.5) / 0.05, s = z > 40 ? 1 : z < -40 ? 0 : 1 / (1 + Math.exp(-z)), ds = s * (1 - s) / 0.05;
      const cur = A * d * s, gz = Math.abs(A * d * ds) + 1e-6 * A, dv = dA * d * s, dg = A * gi * s;
      W[k.ci] += dg; W[k.cv] -= dv; W[k.cc] += gz; b[c] += cur + dg * (v + g) - dv * x[this.fc] + gz * x[c] - 1e-6 * A * (xc - 0.42 * vcc);
      // buffer: emitter follower with a 0.5 mA pull-down
      const w = this.vo[j] = pnjlim(x[c] - x[o], this.vo[j], VT, 0.1, sim), e = IS * clampExp(w / VT), go = e / VT + 1e-9, q = e - IS - go * w;
      W[k.oc] -= go; W[k.oo] += go; b[o] += q;
    }
    // resonance: a current pulled out of stage 1 in proportion to VRES and the current into IRES
    const u = (x[this.ires] - g) / 0.005, sp = u > 40 ? u : Math.log1p(Math.exp(Math.max(-60, u))), ir = 5e-6 * sp, gr = 1e-3 / (1 + Math.exp(Math.max(-60, Math.min(60, -u)))) + 1e-9; this.ir = ir;
    W[this.rr] += gr; b[this.ires] -= ir - gr * x[this.ires];
    const vr = x[this.vres] - g, th = Math.tanh(vr / 0.1), gv = ir * (1 - th * th) / 0.1, gq = gr * th, i = this.in[0];
    W[this.qv] += gv; W[this.qr] += gq; b[i] -= ir * th - gv * x[this.vres] - gq * x[this.ires];
  }
}

/** AS3310 / CEM3310 ADSR. Figures from the ALFA RPAR datasheet: asymptote 7 V, peak 5 V, 60 mV per decade (negative voltage is slower),
 *  gate threshold 2.3 V, trigger 1.3 V above its resting level, 400 nA op-amp input current, buffer that sinks 0.56 mA. */
export class EG3310 {
  constructor(p) { Object.assign(this, p); this.q = 0; this.on = false; this.hi = 0; this.w = 0; this.gain = 0; this.held = 0; }
  bind(m) { const { cap, iin, vcs, vca, vcd, vcr, atk, fo, vp } = this; this.ii = m.s(iin, iin); this.is = m.s(iin, vcs); this.cc = m.s(cap, cap); this.ci = m.s(cap, iin); this.cs = m.s(cap, vcs); this.ca = m.s(cap, vca); this.cd = m.s(cap, vcd); this.cr = m.s(cap, vcr); this.ck = m.s(cap, atk); this.ff = m.s(fo, fo); this.fc = m.s(fo, cap); this.pp = m.s(vp, vp); }
  live(x) { return x[this.vcc] - x[this.gnd] > 8 && x[this.vee] - x[this.gnd] < -3.5; }
  /** flip-flop: gate low or reaching the peak resets it, a trigger sets it */
  next(x) { if (!this.live(x) || x[this.gate] - x[this.gnd] < 2.3) return 0; if (x[this.env] >= x[this.vp]) return 0; return x[this.set] - x[this.vee] > 0.6 ? 1 : this.q; }
  stamp(x, W, b, sim) {
    this.on = this.live(x); const g = x[this.gnd];
    if (!this.on) { W[this.ii] += 1e-9; W[this.cc] += 1e-9; W[this.ff] += 1e-6; W[this.pp] += 1e-6; this.gain = 0; return; }
    const VC = 0.06 / Math.LN10, G = 0.1, IB = 4e-7, vz = Math.min(7, x[this.vcc] - g - 1), sus = !this.q && this.hi;
    // attack peak divider, and the attack output, which sinks into its 1.3 k resistor during attack
    W[this.pp] += 3.5e-4; b[this.vp] += 3.5e-4 * (g + vz * 5 / 7); if (this.q) b[this.atk] -= 0.8 / 1300;
    // op-amp holds IIN at the voltage the envelope is heading for
    const vt = this.q ? g + vz : sus ? x[this.vcs] : g, I = G * (x[this.iin] - vt) - IB;
    W[this.ii] += G; if (sus) W[this.is] -= G; else b[this.iin] += G * vt;
    // the current into IIN is scaled and sent to the capacitor
    const E = n => Math.exp(Math.max(-30, Math.min(1.1, (x[n] - g) / VC))), dE = (n, e) => (x[n] - g) / VC < 1.1 ? e / VC : 0;
    const charge = I < 0, dn = sus ? this.vcd : this.vcr, e1 = E(charge ? this.vca : dn), e2 = charge ? E(this.atk) : 0, A = this.gain = e1 + e2;
    const xc = x[this.cap], z = (charge ? x[this.vcc] - 1 - xc : xc - x[this.vee] - 1) / 0.05, s = z > 40 ? 1 : z < -40 ? 0 : 1 / (1 + Math.exp(-z)), ds = s * (1 - s) / 0.05;
    const cur = -A * I * s, gi = A * G * s, gz = Math.abs(A * I * ds) + 1e-13, d1 = -I * s * dE(charge ? this.vca : dn, e1), d2 = charge ? -I * s * dE(this.atk, e2) : 0;
    W[this.ci] += gi; if (sus) W[this.cs] -= gi; W[this.cc] += gz; W[charge ? this.ca : sus ? this.cd : this.cr] -= d1; if (charge) W[this.ck] -= d2;
    b[this.cap] += cur + gi * x[this.iin] - (sus ? gi * x[this.vcs] : 0) + gz * xc - d1 * x[charge ? this.vca : dn] - (charge ? d2 * x[this.atk] : 0);
    // buffer
    const IS = 5.6e-4, w = this.w = pnjlim(xc - x[this.fo], this.w, VT, 0.1, sim), e = IS * clampExp(w / VT), go = e / VT + 1e-9;
    W[this.fc] -= go; W[this.ff] += go; b[this.fo] += e - IS - go * w;
  }
  event(x) { return this.next(x) !== this.q || +(x[this.gate] - x[this.gnd] >= 2.3) !== this.hi; }
  accept(x, h) { this.q = this.next(x); this.hi = +(x[this.gate] - x[this.gnd] >= 2.3); this.held = x[this.set] - x[this.vee] > 0.6 && this.live(x) ? this.held + h : 0; }
  state() { return [this.q, this.hi]; } restore(v) { [this.q, this.hi] = v; }
}

/** PT2399: samples pin 15 into memory and plays it back from OP2 */
export class PT2399 {
  constructor(p) { Object.assign(this, p); this.buf = new Float32Array(8192); this.w = 0; this.ph = 0; this.o = 0; this.y = 0; this.s = 0; }
  bind(m) { const k = this; k.sr = m.s(k.ref, k.ref); k.srv = m.s(k.ref, k.vcc); k.so = m.s(k.o2, k.o2); k.sv = m.s(k.vco, k.vco); k.si = m.s(k.i2, k.i2); k.s1 = m.s(k.o1, k.o1); }
  begin(t, h, bs, x) {
    this.on = x[this.vcc] - x[this.gnd] > 3.5; if (!this.on) return; const r = x[this.vcc] / 2;
    bs[this.vco] += 2.5e-3; bs[this.o2] += (r + this.o) / 100; bs[this.i2] += r * 1e-3; bs[this.o1] += r * 1e-3;
  }
  stamp(x, W) { if (!this.on) { W[this.sr] += 1e-6; W[this.so] += 1e-6; W[this.sv] += 1e-6; W[this.si] += 1e-6; W[this.s1] += 1e-6; return; } W[this.sr] += 2e-3; W[this.srv] -= 1e-3; W[this.sv] += 1e-3; W[this.so] += 1e-2; W[this.si] += 1e-3; W[this.s1] += 1e-3; }
  accept(x, h) {
    if (!this.on) return;
    const i = 1e-3 * (2.5 - x[this.vco]), R = i > 1e-6 ? x[this.vco] / i : 1e5; // external resistor on pin 6
    const td = Math.min(1.2, 0.0297 + 11.3e-6 * R); this.td = td; const r = x[this.vcc] / 2; this.s += (x[this.inp] - r - this.s) * Math.min(1, h * 2e5);
    const N = this.buf.length; this.ph += h * N / td;
    while (this.ph >= 1) { this.ph -= 1; const q = this.buf[this.w]; this.last = q; this.buf[this.w] = Math.max(-1.9, Math.min(1.9, this.s)); this.w = (this.w + 1) % N; }
    this.o += ((this.last || 0) - this.o) * Math.min(1, h * 1.2e5);
  }
}

/** Bucket-brigade delay driven by its real two-phase clock pins */
export class BBD {
  constructor(p, stages) { Object.assign(this, p); this.b = new Float32Array(stages / 2); this.w = 0; this.c = 0; this.o1 = this.o2 = 0; }
  bind(m) { this.s1 = m.s(this.out1, this.out1); this.s2 = m.s(this.out2, this.out2); }
  begin(t, h, bs) { bs[this.out1] += this.o1 * 1e-3; bs[this.out2] += this.o2 * 1e-3; }
  stamp(x, W) { W[this.s1] += 1e-3; W[this.s2] += 1e-3; }
  event(x) { return (x[this.cp1] > x[this.cp2] ? 1 : 0) !== this.c && x[this.vdd] > 3; }
  accept(x) {
    const c = x[this.cp1] > x[this.cp2] ? 1 : 0, vdd = x[this.vdd] - x[this.gnd]; if (vdd < 3) { this.o1 = this.o2 = 0; return; } if (c === this.c) return; this.c = c;
    if (c) { let v = x[this.inp] - x[this.gnd], m = vdd * 0.5; v = m + (vdd * 0.42) * Math.tanh((v - m) / (vdd * 0.42)); this.o1 = this.b[this.w]; this.b[this.w] = v; this.w = (this.w + 1) % this.b.length; } else this.o2 = this.o1;
  }
}

/** Linear regulator. adj=true regulates out-to-adj (LM317 style) */
export class Regulator {
  constructor(i, o, g, { v = 5, drop = 2, neg = false, imax = 1.5 } = {}) { Object.assign(this, { i, o, gnd: g, v, drop, p: neg ? -1 : 1, imax }); }
  bind(m) { const { i, o, gnd } = this; this.oo = m.s(o, o); this.oi = m.s(o, i); this.og = m.s(o, gnd); this.io = m.s(i, o); this.ii = m.s(i, i); this.ig = m.s(i, gnd); m.s(gnd, gnd); }
  stamp(x, W, b) {
    const p = this.p, vi = p * x[this.i], vo = p * x[this.o], vg = p * x[this.gnd], G = 20;
    const reg = vg + this.v < vi - this.drop, E = reg ? vg + this.v : vi - this.drop, z = G * (E - vo) / 0.02;
    // only sources current: smooth ramp from 0
    const e = z > 40 ? z : Math.log1p(Math.exp(Math.max(-50, z))), de = z > 40 ? 1 : 1 / (1 + Math.exp(-Math.max(-50, z))), i = Math.min(this.imax, 0.02 * e), g = i >= this.imax ? 1e-3 : G * de + 1e-9;
    const col = reg ? 'g' : 'i', q = i - g * (reg ? vg : vi) + g * vo;
    W[this.oo] += g; W[this['o' + col]] -= g; W[this.io] -= g; W[this['i' + col]] += g; b[this.o] += p * q; b[this.i] -= p * q; this.cur = i;
  }
}

/** Adjustable shunt reference (TL431): cathode sinks current when ref exceeds 2.495 V */
export class Shunt431 {
  constructor(k, r, a, vref = 2.495) { Object.assign(this, { k, r, a, vref, on: Math.min(1.8, vref * 0.7) }); }
  bind(m) { const { k, r, a } = this; this.kk = m.s(k, k); this.kr = m.s(k, r); this.ka = m.s(k, a); this.ak = m.s(a, k); this.ar = m.s(a, r); this.aa = m.s(a, a); m.s(r, r); }
  stamp(x, W, b) {
    const vr = x[this.r] - x[this.a] - this.vref, vk = x[this.k] - x[this.a], gm = 2, z = vr / 0.002, s = z > 30 ? z : Math.log1p(Math.exp(Math.max(-40, z))), ds = z > 30 ? 1 : 1 / (1 + Math.exp(-Math.max(-40, z)));
    const c = 1 / (1 + Math.exp(-(vk - this.on) / 0.05)), i = gm * 0.002 * s * c + 1e-6 * vk, gr = gm * ds * c, gk = gm * 0.002 * s * c * (1 - c) / 0.05 + 1e-6, q = i - gr * (vr + this.vref) - gk * vk;
    W[this.kr] += gr; W[this.ka] -= gr + gk; W[this.kk] += gk; W[this.ar] -= gr; W[this.aa] += gr + gk; W[this.ak] -= gk; b[this.k] -= q; b[this.a] += q; this.i = i;
  }
}

/** Voltage source with series resistance whose value is computed each step: fn(t, h) -> volts */
export class Source {
  constructor(p, n, fn, rout = 50) { Object.assign(this, { p, nn: n, fn, g: 1 / rout }); this.E = 0; }
  bind(m) { const { p, nn } = this; this.a = m.s(p, p); this.d = m.s(nn, nn); this.b = m.s(p, nn); this.c = m.s(nn, p); }
  begin(t, h, bs) { const e = this.E = this.fn(t, h), i = e * this.g; bs[this.p] += i; bs[this.nn] -= i; }
  stamp(x, W) { const g = this.g; W[this.a] += g; W[this.d] += g; W[this.b] -= g; W[this.c] -= g; }
  current(x) { return this.g * (this.E - (x[this.p] - x[this.nn])); }
}

/** Resistor whose value follows something slow (LED light on an LDR, for example) */
export class SlowR {
  constructor(a, b, target, { up = 0.003, down = 0.05, r = 1e7 } = {}) { Object.assign(this, { a, bn: b, target, up, down, r }); }
  bind(m) { const { a, bn } = this; this.aa = m.s(a, a); this.bb = m.s(bn, bn); this.ab = m.s(a, bn); this.ba = m.s(bn, a); }
  stamp(x, W) { const g = 1 / this.r; W[this.aa] += g; W[this.bb] += g; W[this.ab] -= g; W[this.ba] -= g; }
  accept(x, h) { const t = Math.log(this.target(x)), l = Math.log(this.r); this.r = Math.exp(l + (t - l) * (1 - Math.exp(-h / (t < l ? this.up : this.down)))); }
  state() { return this.r; } restore(v) { this.r = v; }
}

/** Idle current a chip draws from its supply */
export class Quiescent {
  constructor(p, n, i) { Object.assign(this, { p, nn: n, i }); }
  begin(t, h, bs, x) { const i = this.i * Math.max(0, Math.min(1, (x[this.p] - x[this.nn]) / 5)); bs[this.p] -= i; bs[this.nn] += i; }
}
