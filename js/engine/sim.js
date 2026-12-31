// Time-domain circuit simulator: nodal analysis + Newton iteration.
// Full steps use BDF2 (accurate, no ringing). When something switches inside a step, the step is
// thrown away and replayed in 8 small backward-Euler steps so edges land at the right moment.
import { Matrix } from './solver.js';

export const VT = 0.025852; // thermal voltage at 27 °C
const SUB = 8, MAXLEVEL = 5, BUDGET = 1500, STRAY = 2e-12, GMIN = 1e-12;

export class Circuit {
  constructor() {
    this.n = 1; this.names = ['gnd']; this.inner = []; this.fixed = new Map([[0, () => 0]]);
    this.res = []; this.caps = []; this.inds = []; this.vccs = []; this.devs = [];
    this.probes = new Map(); this.warns = []; this.audio = []; this.scopes = []; this.errors = [];
    this.updaters = new Map(); this.controls = new Map();
    this.part = null; this.k = 0;
  }
  node(name = '') { this.names.push(name); if (this.part) this.inner.push([`${this.part}.${this.inner.filter(q => q[2] === this.part).length}`, this.n, this.part]); return this.n++; }
  key(t) { return `${this.part ?? '_'}.${t}${this.k++}`; }
  R(a, b, ohms) { const r = { a, b, g: 1 / Math.max(ohms, 1e-3), set: null }; this.res.push(r); return r; }
  C(a, b, farads) { const c = { a, b, C: Math.max(farads, 1e-15), v: 0, v2: 0, i: 0, key: this.key('c') }; this.caps.push(c); return c; }
  L(a, b, henry, rs = 0.1) { const l = { a, b, L: Math.max(henry, 1e-9), rs, i: 0, i2: 0, key: this.key('l') }; this.inds.push(l); return l; }
  /** current g*(v(cp)-v(cn)) flows from node a to node b (inside the source) */
  G(a, b, cp, cn, g) { const e = { a, b, cp, cn, g }; this.vccs.push(e); return e; }
  add(dev) { dev.key = this.key(dev.constructor.name); this.devs.push(dev); return dev; }
  /** Hold a node at a known voltage. fn(t) returns volts. */
  fix(node, fn, label) {
    if (this.fixed.has(node)) { const o = this.fixed.get(node); if (node === 0) { if (fn(1) !== 0) this.errors.push(`Short circuit: ${label} is connected directly to ground.`); } else if (Math.abs(o(1) - fn(1)) > 1e-9) this.errors.push(`Short circuit: ${label} is connected directly to ${o.label}.`); return; }
    fn.label = label; this.fixed.set(node, fn);
  }
  probe(name, fn) { let m = this.probes.get(this.part); if (!m) this.probes.set(this.part, m = {}); m[name] = fn; }
  /** fn(x) returns a message while something is wrong, or nothing */
  warn(fn) { this.warns.push({ part: this.part, fn, n: 0 }); }
}

export class Simulator {
  constructor(circuit, { rate = 48000, oversample = 4 } = {}) {
    const c = this.c = circuit; this.n = c.n;
    this.rate = rate; this.os = oversample; this.h = 1 / (rate * oversample); this.t = 0;
    const isFixed = this.isFixed = new Uint8Array(c.n); for (const k of c.fixed.keys()) isFixed[k] = 1;
    this.fixedList = [...c.fixed].filter(([k]) => k);
    const N = c.n;
    for (const k of ['x', 'xp', 'xn', 'y', 'b', 'bs']) this[k] = new Float64Array(N);
    const m = this.m = new Matrix(N, isFixed);
    this._bind(m); m.finalize(); this._bind(m);
    this.W = new Float64Array(m.size);
    this.levels = Array.from({ length: MAXLEVEL + 1 }, (_, i) => ({ h: this.h / SUB ** i, A: new Float64Array(m.size), dirty: true, bdf: i === 0 }));
    // group devices per class so each loop calls only one kind of function (keeps the JIT fast)
    const groups = new Map(); for (const d of c.devs) { const k = d.constructor; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(d); }
    const loop = (name, arg) => {
      const gs = [...groups].filter(([k]) => k.prototype[name]).map(([, l]) => l);
      const body = gs.map((_, i) => `for(let i=0,l=g[${i}],n=l.length;i<n;i++)l[i].${name}(${arg});`).join('\n');
      const f = new Function('g', arg || '_', body); return (...a) => f(gs, ...a);
    };
    this.begin = loop('begin', 't,h,bs,x'); this.stamp = loop('stamp', 'x,W,b,sim'); this.accept = loop('accept', 'x,h,t,sim');
    this.eventDevs = c.devs.filter(d => d.event);
    this.smoothDevs = c.devs.filter(d => d.rough);
    this.nonconv = 0; this.steps = 0; this.refines = 0; this.ramps = new Set(); this.fresh = 1;
    this.src = new Float64Array(N); this.tol = 1e-3;
    this.stats = { n: 0, sum: new Float64Array(N), sq: new Float64Array(N), min: new Float64Array(N).fill(1e9), max: new Float64Array(N).fill(-1e9) };
  }
  _bind(m) {
    const c = this.c, four = e => { e.s = [m.g(e.a, e.a), m.g(e.b, e.b), m.g(e.a, e.b), m.g(e.b, e.a)]; };
    c.res.forEach(four); c.caps.forEach(four); c.inds.forEach(four);
    for (const e of c.vccs) e.s = [m.g(e.a, e.cp), m.g(e.b, e.cn), m.g(e.a, e.cn), m.g(e.b, e.cp)];
    for (const d of c.devs) d.bind?.(m);
    this.diag = Array.from({ length: c.n }, (_, i) => i && !this.isFixed[i] ? m.g(i, i) : 0);
  }
  _factor(L) {
    const A = L.A, h = L.h, k = L.bdf ? 1.5 : 1; A.fill(0);
    const put = (s, g) => { A[s[0]] += g; A[s[1]] += g; A[s[2]] -= g; A[s[3]] -= g; };
    for (const r of this.c.res) put(r.s, r.g);
    for (const c of this.c.caps) put(c.s, k * c.C / h);
    for (const l of this.c.inds) put(l.s, 1 / (k * l.L / h + l.rs));
    for (const e of this.c.vccs) put(e.s, e.g);
    for (let i = 1; i < this.n; i++) if (this.diag[i]) A[this.diag[i]] += GMIN + STRAY / h;
    this.m.factorStatic(A); L.dirty = false;
  }
  /** call after changing any resistor/capacitor/gain value */
  touch() { for (const l of this.levels) l.dirty = true; }
  setR(r, ohms, smooth = true) { const g = 1 / Math.max(ohms, 1e-3); if (smooth && this.t > 0) { r.target = g; this.ramps.add(r); } else { r.g = g; r.target = undefined; this.ramps.delete(r); this.touch(); } }

  /** Solve one step of size L.h from the present state into xn. Returns 0 when it converged. */
  _solve(L, t1, maxit) {
    if (L.dirty) this._factor(L);
    const { m, x, xp, xn, y, b, bs, W, n } = this, { A, h, bdf } = L, D = m.D, rows = m.dynRows, nd = D.length;
    bs.fill(0);
    if (bdf) for (const c of this.c.caps) { const i = c.C / h * (2 * c.v - 0.5 * c.v2); bs[c.a] += i; bs[c.b] -= i; }
    else for (const c of this.c.caps) { const i = c.C / h * c.v; bs[c.a] += i; bs[c.b] -= i; }
    for (const l of this.c.inds) { const i = (bdf ? l.L / h * (2 * l.i - 0.5 * l.i2) : l.L / h * l.i) / ((bdf ? 1.5 : 1) * l.L / h + l.rs); bs[l.a] -= i; bs[l.b] += i; }
    const st = STRAY / h; for (let i = 1; i < n; i++) bs[i] += st * x[i];
    if (bdf && !this.fresh) for (let i = 0; i < n; i++) xn[i] = 2 * x[i] - xp[i]; else xn.set(x);
    for (const [k, fn] of this.fixedList) { y[k] = xn[k] = fn(t1); }
    y[0] = xn[0] = 0;
    this.begin(t1, h, bs, x);
    m.forwardStatic(A, bs, xn);
    let bad = nd ? 1 : 0;
    const d0 = m.d0, size = m.size, dense = !bdf && L.h < this.h / 60;
    for (let it = 0; it < maxit && bad; it++) {
      for (let i = d0; i < size; i++) W[i] = A[i];
      for (let i = 0; i < rows.length; i++) { const r = rows[i]; b[r] = bs[r]; }
      this.limited = false;
      this.stamp(xn, W, b, this);
      if (dense ? m.solveDense(W, b, xn, y) : m.solveDynamic(W, b, xn, y, m.pivots)) return 2;
      let d = 0;
      for (let i = 0; i < nd; i++) { const k = D[i], e = Math.abs(y[k] - xn[k]); if (!(e <= d)) d = e; xn[k] = y[k]; }
      if (!(d < 1e6)) return 2;
      if (d < this.tol && !this.limited) bad = 0;
    }
    if (!nd) for (const r of rows) b[r] = bs[r];
    m.backStatic(A, bs, y);
    for (let i = 0, S = m.S; i < S.length; i++) xn[S[i]] = y[S[i]];
    return bad;
  }
  _commit(L, t1) {
    const { x, xp, xn } = this, h = L.h;
    for (const c of this.c.caps) {
      const v = xn[c.a] - xn[c.b];
      if (L.bdf) { c.i = c.C / h * (1.5 * v - 2 * c.v + 0.5 * c.v2); c.v2 = c.v; } else { c.i = c.C / h * (v - c.v); c.pv = c.v; }
      c.v = v;
    }
    for (const l of this.c.inds) {
      const v = xn[l.a] - xn[l.b], k = l.L / h; let i;
      if (L.bdf) { i = (v + k * (2 * l.i - 0.5 * l.i2)) / (1.5 * k + l.rs); l.i2 = l.i; } else { i = (v + k * l.i) / (k + l.rs); l.pi = l.i; }
      l.i = i;
    }
    xp.set(x); x.set(xn); this.t = t1;
    this.accept(x, h, t1, this);
  }
  step() {
    const t0 = this.t, L = this.levels[0], t1 = t0 + this.h;
    if (this.ramps.size && (this.steps & 31) === 0) { for (const r of this.ramps) { r.g *= Math.pow(r.target / r.g, 0.25); if (Math.abs(r.target / r.g - 1) < 1e-4) { r.g = r.target; this.ramps.delete(r); } } this.touch(); }
    this.steps++;
    let redo = this.fresh === 1 || this._solve(L, t1, 12);
    if (!redo) {
      const { x, xp, xn } = this, D = this.m.D;
      if (!this.fresh) for (let i = 0; i < D.length; i++) { const k = D[i], e = xn[k] - 2 * x[k] + xp[k]; if ((e > 1 || e < -1) && !this.c.noisy?.has(k)) { redo = 1; break; } } // a noise source jumps every step, with no edge to find
      if (!redo) for (let i = 0; i < this.eventDevs.length; i++) if (this.eventDevs[i].event(xn)) { redo = 1; break; }
    }
    if (!redo) { this._commit(L, t1); this.fresh = 0; return; }
    this.refines++; this.work = 0;
    this._refine(1, t0);
    this.t = t1;
    // rebuild two-point history so the next full step starts with the slope we have right now
    const r = SUB;
    for (const c of this.c.caps) c.v2 = c.v - r * (c.v - c.pv);
    for (const l of this.c.inds) l.i2 = l.i - r * (l.i - l.pi);
    this.fresh = 2;
  }
  _refine(level, t0) {
    const L = this.levels[level];
    for (let k = 1; k <= SUB; k++) {
      const t1 = t0 + k * L.h, last = level === MAXLEVEL || this.work > BUDGET; this.work++;
      const bad = this._solve(L, t1, last ? 50 : 25);
      if (bad && !last) { this._refine(level + 1, t0 + (k - 1) * L.h); for (const c of this.c.caps) c.pv = c.v - (c.v - c.pv) * SUB; for (const l of this.c.inds) l.pi = l.i - (l.i - l.pi) * SUB; continue; }
      if (bad) { this.nonconv++; if (bad === 2 || !this.xn.every(Number.isFinite)) this.xn.set(this.x); }
      this._commit(L, t1);
    }
  }
  /** current delivered by a fixed supply node, in amps */
  supplyCurrent(node) {
    let i = 0; const { x } = this, m = this.m;
    this.stamp(x, this._probeW(), this.b2 ||= new Float64Array(this.n), this);
    const W = this.W2, b = this.b2, L = this.levels[0], A = L.A;
    for (const e of (this.rowCache ||= new Map()).get(node) ?? this._row(node)) i += (e.dyn ? W[e.s] : 0) * x[e.j];
    i -= b[node];
    for (const r of this.c.res) { if (r.a === node) i += r.g * (x[r.a] - x[r.b]); else if (r.b === node) i += r.g * (x[r.b] - x[r.a]); }
    for (const c of this.c.caps) { if (c.a === node) i += c.i; else if (c.b === node) i -= c.i; }
    for (const l of this.c.inds) { if (l.a === node) i += l.i; else if (l.b === node) i -= l.i; }
    for (const e of this.c.vccs) { const q = e.g * (x[e.cp] - x[e.cn]); if (e.a === node) i += q; if (e.b === node) i -= q; }
    this.src.fill(0); this.begin(this.t, this.h, this.src, x); i -= this.src[node];
    return i;
  }
  _row(node) { const l = []; for (const e of this.m.entries.values()) if (e.i === node) l.push({ j: e.j, dyn: e.dyn, s: this.m.index.get(e.i * this.n + e.j) }); this.rowCache.set(node, l); return l; }
  _probeW() { (this.W2 ||= new Float64Array(this.m.size)).fill(0); this.b2?.fill(0); return this.W2; }

  /** advance one audio sample and collect statistics */
  frame() {
    for (let i = 0; i < this.os; i++) { this.step(); this.onStep?.(this.x); }
    const { x, stats: s, n } = this; s.n++;
    for (let i = 1; i < n; i++) { const v = x[i]; s.sum[i] += v; s.sq[i] += v * v; if (v < s.min[i]) s.min[i] = v; if (v > s.max[i]) s.max[i] = v; }
  }
  takeStats() {
    const s = this.stats, k = 1 / Math.max(1, s.n);
    const r = { avg: s.sum.map(v => v * k), rms: s.sq.map(v => Math.sqrt(v * k)), min: s.min.slice(), max: s.max.slice() };
    if (!s.n) { r.min.fill(0); r.max.fill(0); }
    s.n = 0; s.sum.fill(0); s.sq.fill(0); s.min.fill(1e9); s.max.fill(-1e9); return r;
  }
  /** keep charge and chip state when the user edits a running circuit */
  save() {
    const o = { t: this.t, caps: {}, inds: {}, devs: {} };
    for (const c of this.c.caps) o.caps[c.key] = c.v; for (const l of this.c.inds) o.inds[l.key] = l.i;
    for (const d of this.c.devs) if (d.state) o.devs[d.key] = [d.constructor.name, d.state()];
    return o;
  }
  restore(o) {
    this.t = o.t;
    for (const c of this.c.caps) if (c.key in o.caps) c.v = c.v2 = c.pv = o.caps[c.key];
    for (const l of this.c.inds) if (l.key in o.inds) l.i = l.i2 = l.pi = o.inds[l.key];
    for (const d of this.c.devs) { const s = o.devs[d.key]; if (s && s[0] === d.constructor.name) d.restore?.(s[1]); }
    this.fresh = 1;
  }
}
