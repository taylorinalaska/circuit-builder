// Joins a sketch to the circuit. The sketch sees pin numbers and seconds; the circuit sees resistors and voltages.
// core.run(until, port) carries on from where it stopped until circuit time `until`. It may call mode, write, dac and pwm with the exact
// moment inside the step. A pin that switches part way through a step gives its average, so PWM stays accurate at any speed.
const G = { in: 1e-9, out: 1 / 30, up: 1 / 45e3, down: 1 / 45e3, dac: 1 / 100 };

export class Port {
  /** nodes: circuit node of each I/O pin, or -1 for a pin that is not brought out; reset: node that restarts the board when low */
  constructor(nodes, vdd, vss, logic, reset = -1) {
    Object.assign(this, { nodes, vdd, vss, logic, reset }); const z = () => new Float64Array(nodes.length); this.m = nodes.map(() => 'in'); this.g = z().fill(G.in); this.v = z(); this.level = z(); this.last = z(); this.area = z(); this.since = z(); this.drive = z(); this.pw = nodes.map(() => null); this.touched = []; this.waves = []; this.t0 = 0; this.h = 1e-5; this.x = null; this.on = false; this.live = nodes.map((n, i) => i).filter(i => nodes[i] >= 0);
  }
  /** carries on with the pins as another port left them, after a wire was moved */
  adopt(o) { for (const k of ['m', 'g', 'v', 'level', 'last', 'drive', 'pw', 'waves', 'on']) this[k] = o[k]; this.m.forEach((m, i) => { if (m === 'out' && this.nodes[i] > 0) this.noisy?.add(this.nodes[i]); }); }
  clear() { this.m.forEach((m, i) => this.kind(i, 'in')); this.v.fill(0); this.level.fill(0); this.drive.fill(0); this.pw.fill(null); this.waves.length = 0; this.touched.length = 0; }
  bind(m) { this.d = this.live.map(i => m.s(this.nodes[i], this.nodes[i])); }
  // ---- called by the sketch
  sum(w, t) { const p = (t - w.b) / w.T, f = Math.floor(p); return w.T * (f * w.d + Math.min(p - f, w.d)); }
  settle(i, t) { if (!this.touched.includes(i)) { this.touched.push(i); this.area[i] = 0; this.since[i] = this.t0; } t = Math.max(this.since[i], Math.min(t, this.t0 + this.h)); const w = this.pw[i]; this.area[i] += w ? this.logic * (this.sum(w, t) - this.sum(w, this.since[i])) : this.v[i] * (t - this.since[i]); this.since[i] = t; }
  /** an output pin jumps on purpose, so the solver need not look closer at each edge: the average is already exact */
  kind(i, m) { if (this.m[i] === m) return; this.m[i] = m; this.g[i] = G[m]; const k = this.nodes[i]; if (k > 0 && this.noisy) if (m === 'out') this.noisy.add(k); else this.noisy.delete(k); }
  still(i) { if (this.pw[i]) { this.pw[i] = null; this.waves.splice(this.waves.indexOf(i), 1); } }
  mode(i, m, t = this.t0) { this.settle(i, t); this.still(i); this.kind(i, m); this.v[i] = m === 'up' ? this.logic : m === 'out' ? this.level[i] * this.logic : 0; }
  write(i, b, t = this.t0) { this.settle(i, t); this.still(i); this.level[i] = b ? 1 : 0; if (this.m[i] === 'dac') this.kind(i, 'out'); if (this.m[i] === 'out') this.v[i] = b ? this.logic : 0; }
  dac(i, volts, t = this.t0) { this.settle(i, t); this.still(i); this.kind(i, 'dac'); this.v[i] = Math.max(0, Math.min(this.logic, volts)); }
  /** square wave of frequency f that is high for the fraction d */
  pwm(i, f, d, t = this.t0) { d = Math.max(0, Math.min(1, d)); this.settle(i, t); const w = this.pw[i]; if (w && w.T === 1 / f) { w.d = d; return; } if (!w) this.waves.push(i); this.pw[i] = { T: 1 / f, d, b: t }; this.kind(i, 'out'); }
  volts(i) { return this.nodes[i] < 0 ? this.v[i] : this.x ? this.x[this.nodes[i]] - this.x[this.vss] : 0; }
  read(i) { return this.last[i] = this.volts(i) > this.logic * (this.last[i] ? 0.45 : 0.55) ? 1 : 0; }
  analog(i) { return Math.max(0, Math.min(1, this.volts(i) / this.logic)); }
  /** how high a pin is on average, 0 to 1 */
  bright(i) { return !this.on ? 0 : this.pw[i] ? this.pw[i].d : this.m[i] === 'out' ? this.v[i] / this.logic : 0; }
  // ---- called by the circuit
  step(core, t, h, x) {
    this.x = x; this.t0 = t; this.h = h; const v = x[this.vdd] - x[this.vss], was = this.on; this.on = v > this.logic * (was ? 0.7 : 0.85) && (this.reset < 0 || x[this.reset] - x[this.vss] > this.logic * (was ? 0.25 : 0.6));
    if (!this.on) { if (was) { this.clear(); core.reset?.(); } return; }
    const l = this.touched, w = this.waves; for (let k = 0; k < l.length; k++) this.drive[l[k]] = this.v[l[k]]; l.length = 0; core.run(t + h, this);
    for (let k = 0; k < l.length; k++) { const i = l[k]; this.settle(i, t + h); this.drive[i] = this.area[i] / h; } for (let k = 0; k < w.length; k++) { const i = w[k], q = this.pw[i]; if (!l.includes(i)) this.drive[i] = this.logic * (this.sum(q, t + h) - this.sum(q, t)) / h; }
  }
  begin(t, h, bs, x) { if (!this.on) return; const n = x[this.vss], l = this.live; for (let k = 0; k < l.length; k++) { const i = l[k]; bs[this.nodes[i]] += this.g[i] * (n + this.drive[i]); } }
  stamp(x, W) { const l = this.live, on = this.on; for (let k = 0; k < l.length; k++) W[this.d[k]] += on ? this.g[l[k]] : 1e-9; }
}
