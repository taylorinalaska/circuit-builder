// Sparse LU solver that writes its own straight-line JavaScript.
//
// Unknown nodes are split in two groups:
//   static  (S) - rows/columns that only linear parts touch. Eliminated once, whenever a value changes.
//   dynamic (D) - rows/columns that transistors, op-amps etc. touch. Solved on every Newton pass.
// "Fixed" nodes (ground and supply rails) have known voltages and are not unknowns at all.

const CHUNK = 700;

function compile(args, lines, tail = '') {
  if (lines.length <= CHUNK) return new Function(...args, lines.join('\n') + '\n' + tail);
  const parts = [];
  for (let i = 0; i < lines.length; i += CHUNK) parts.push(new Function(...args, lines.slice(i, i + CHUNK).join('\n')));
  const t = tail ? new Function(...args, tail) : null;
  return (...a) => { for (const p of parts) { const r = p(...a); if (r) return r; } return t ? t(...a) : 0; };
}

export class Matrix {
  /** @param {number} n node count including ground (0) @param {Uint8Array} fixed 1 = known voltage */
  constructor(n, fixed) {
    this.n = n; this.fixed = fixed;
    this.entries = new Map(); // key -> {i,j,dyn}
    this.final = false;
  }
  _slot(i, j, dyn) {
    if (i === 0 || j === 0) return 0; // slot 0 is a write-only bin
    const k = i * this.n + j;
    if (this.final) return this.index.get(k);
    const e = this.entries.get(k);
    if (!e) this.entries.set(k, { i, j, dyn }); else if (dyn) e.dyn = true;
    return 0;
  }
  s(i, j) { return this._slot(i, j, true); }   // changes every Newton pass
  g(i, j) { return this._slot(i, j, false); }  // constant until a value is edited

  finalize() {
    const { n, fixed } = this;
    const unk = []; for (let i = 1; i < n; i++) if (!fixed[i]) { unk.push(i); this._slot(i, i, false); }
    const isDyn = new Uint8Array(n);
    for (const e of this.entries.values()) if (e.dyn) {
      if (!fixed[e.i]) isDyn[e.i] = 1;
      if (!fixed[e.j] && !fixed[e.i]) isDyn[e.j] = 1;
    }
    const rows = new Map(), cols = new Map();
    for (const i of unk) { rows.set(i, new Set()); cols.set(i, new Set()); }
    for (const e of this.entries.values()) if (!fixed[e.i] && !fixed[e.j]) { rows.get(e.i).add(e.j); cols.get(e.j).add(e.i); }

    // Markowitz ordering on the diagonal, static nodes first.
    const eliminate = (set) => {
      const left = new Set(set), steps = [];
      while (left.size) {
        let best = -1, cost = Infinity;
        for (const k of left) { const c = (rows.get(k).size - 1) * (cols.get(k).size - 1); if (c < cost) { cost = c; best = k; if (!c) break; } }
        left.delete(best);
        const U = [...rows.get(best)].filter(j => j !== best), L = [...cols.get(best)].filter(i => i !== best);
        for (const i of L) { const r = rows.get(i); r.delete(best); for (const j of U) if (!r.has(j)) { r.add(j); cols.get(j).add(i); this._slot(i, j, false); } }
        for (const j of U) cols.get(j).delete(best);
        steps.push({ k: best, L, U });
      }
      return steps;
    };
    const S = unk.filter(i => !isDyn[i]), D = unk.filter(i => isDyn[i]);
    const sSteps = eliminate(S), dSteps = eliminate(D);

    // Slot numbering: bin, static zone, then the zone that is restored each Newton pass.
    this.index = new Map();
    const inDyn = e => fixed[e.i] || (isDyn[e.i] && (fixed[e.j] || isDyn[e.j]));
    let c = 1;
    for (const [k, e] of this.entries) if (!inDyn(e)) this.index.set(k, c++);
    this.d0 = c;
    for (const [k, e] of this.entries) if (inDyn(e)) this.index.set(k, c++);
    this.size = c; this.final = true;
    this.D = Int32Array.from(D); this.S = Int32Array.from(S);
    this.dynRows = Int32Array.from([...D, ...Array.from({ length: n - 1 }, (_, i) => i + 1).filter(i => fixed[i])]);
    const at = (i, j) => this.index.get(i * n + j);
    const fixCols = rowset => [...this.entries.values()].filter(e => rowset.has(e.i) && fixed[e.j]);

    // --- static part
    let L = [];
    for (const { k, L: li, U } of sSteps) {
      L.push(`p=1/A[${at(k, k)}];A[${at(k, k)}]=p;`);
      for (const i of li) { L.push(`l=A[${at(i, k)}]*p;A[${at(i, k)}]=l;`); for (const j of U) L.push(`A[${at(i, j)}]-=l*A[${at(k, j)}];`); }
    }
    // p and l cross chunk borders, so keep them on a scratch object there
    if (L.length > CHUNK) L = L.map(s => s.replace(/\bp\b/g, 'R[0]').replace(/\bl\b/g, 'R[1]')); else L.unshift('let p,l;');
    const fs = compile(['A', 'R'], L), R = new Float64Array(2);
    this.factorStatic = A => fs(A, R);
    const F = [];
    for (const e of fixCols(new Set(S))) F.push(`b[${e.i}]-=A[${at(e.i, e.j)}]*x[${e.j}];`);
    for (const { k, L: li } of sSteps) for (const i of li) F.push(`b[${i}]-=A[${at(i, k)}]*b[${k}];`);
    this.forwardStatic = compile(['A', 'b', 'x'], F);
    const B = [];
    for (const { k, U } of [...sSteps].reverse()) B.push(`y[${k}]=(b[${k}]${U.map(j => `-A[${at(k, j)}]*y[${j}]`).join('')})*A[${at(k, k)}];`);
    this.backStatic = compile(['A', 'b', 'y'], B);

    // --- dynamic part
    const fix = fixCols(new Set(D));
    const used = new Set(), P = [];
    const small = this.size - this.d0 < 420;
    const w = (i, j) => { const s = at(i, j); used.add(s); return small ? `w${s}` : `W[${s}]`; };
    const bb = i => small ? `b${i}` : `b[${i}]`, yy = i => small ? `y${i}` : `y[${i}]`;
    for (const e of fix) P.push(`${bb(e.i)}-=${w(e.i, e.j)}*x[${e.j}];`);
    for (const { k, L: li, U } of dSteps) {
      const p = small ? `p${k}` : `P[${k}]`;
      P.push(`if(!(${w(k, k)}>1e-16||${w(k, k)}<-1e-16))return 1;${small ? 'const ' : ''}${p}=1/${w(k, k)};`);
      for (const i of li) {
        P.push(`${w(i, k)}*=${p};`);
        for (const j of U) P.push(`${w(i, j)}-=${w(i, k)}*${w(k, j)};`);
        P.push(`${bb(i)}-=${w(i, k)}*${bb(k)};`);
      }
    }
    for (const { k, U } of [...dSteps].reverse()) P.push(`${small ? 'const ' : ''}${yy(k)}=(${bb(k)}${U.map(j => `-${w(k, j)}*${yy(j)}`).join('')})*${small ? `p${k}` : `P[${k}]`};`);
    if (small) {
      const head = [...used].map(s => `w${s}=W[${s}]`).concat(D.map(i => `b${i}=b[${i}]`));
      if (head.length) P.unshift('let ' + head.join(',') + ';');
      for (const i of D) P.push(`y[${i}]=y${i};`);
      this.solveDynamic = new Function('W', 'b', 'x', 'y', 'P', P.join('\n') + '\nreturn 0;');
    } else this.solveDynamic = compile(['W', 'b', 'x', 'y', 'P'], P, 'return 0;');
    this.pivots = new Float64Array(n);
    this.fixD = fix.map(e => [e.i, e.j, at(e.i, e.j)]);
    this.denseMap = [];
    D.forEach((i, r) => D.forEach((j, q) => { const s = at(i, j); if (s) this.denseMap.push([r, q, s]); }));
    this.ops = P.length;
  }

  /** Slow but robust: dense elimination with row swaps, used only when a step is in trouble. */
  solveDense(W, b, x, y) {
    const D = this.D, m = D.length, w = m + 1, M = this._dense ||= new Float64Array(m * w);
    M.fill(0);
    for (const [r, q, s] of this.denseMap) M[r * w + q] = W[s];
    for (let r = 0; r < m; r++) M[r * w + m] = b[D[r]];
    if (m) { const row = this._row ||= new Map([...D].map((d, r) => [d, r])); for (const [i, j, s] of this.fixD) M[row.get(i) * w + m] -= W[s] * x[j]; }
    for (let k = 0; k < m; k++) {
      let p = k, best = Math.abs(M[k * w + k]);
      for (let r = k + 1; r < m; r++) { const v = Math.abs(M[r * w + k]); if (v > best) { best = v; p = r; } }
      if (!(best > 1e-30)) return 1;
      if (p !== k) for (let q = k; q < w; q++) { const t = M[k * w + q]; M[k * w + q] = M[p * w + q]; M[p * w + q] = t; }
      for (let r = k + 1; r < m; r++) { const l = M[r * w + k] / M[k * w + k]; if (l) for (let q = k; q < w; q++) M[r * w + q] -= l * M[k * w + q]; }
    }
    for (let k = m - 1; k >= 0; k--) { let v = M[k * w + m]; for (let q = k + 1; q < m; q++) v -= M[k * w + q] * y[D[q]]; y[D[k]] = v / M[k * w + k]; }
    return 0;
  }
}
