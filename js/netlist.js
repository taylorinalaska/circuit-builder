// Works out which points of the drawing are electrically joined.
import { PARTS, boardHoles, defaults } from './parts/catalog.js';

const ROT = [([x, y]) => [x, y], ([x, y]) => [-y, x], ([x, y]) => [-x, -y], ([x, y]) => [y, -x]];
export const rotate = (pt, r) => ROT[((r % 4) + 4) % 4](pt);
/** grid position of every pin of a placed part */
export function pinPositions(p) {
  const d = PARTS[p.type]; if (d.free && p.ends) return p.ends.map(([x, y]) => [p.x + x, p.y + y]);
  return d.pins.map(q => { const [x, y] = rotate([q.x, q.y], p.rot || 0); return [p.x + x, p.y + y]; });
}
const holeCache = new Map();
export function holes(cols) { if (!holeCache.has(cols)) { const l = boardHoles(cols), m = new Map(l.map(h => [h.x + ',' + h.y, h])); holeCache.set(cols, { list: l, map: m }); } return holeCache.get(cols); }
export const isBoard = p => PARTS[p.type]?.shape === 'board';
export function holeAt(doc, x, y) { for (const p of doc.parts) if (isBoard(p)) { const h = holes(PARTS[p.type].cols).map.get((x - p.x) + ',' + (y - p.y)); if (h) return { board: p, s: h.s }; } return null; }

export function netlist(doc) {
  const par = [], ids = new Map();
  const find = i => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; };
  const get = k => { let i = ids.get(k); if (i === undefined) { i = par.length; par.push(i); ids.set(k, i); } return i; };
  const join = (a, b) => { a = find(a); b = find(b); if (a !== b) par[Math.max(a, b)] = Math.min(a, b); };
  const gnd = get('gnd'), boards = doc.parts.filter(isBoard);
  const at = (x, y) => { for (const b of boards) { const h = holes(PARTS[b.type].cols).map.get((x - b.x) + ',' + (y - b.y)); if (h) return get(b.id + ':' + h.s); } return get(x + ',' + y); };
  let hasGnd = false; const pins = new Map(), labels = new Map(), use = new Map();
  const touch = i => { use.set(i, (use.get(i) || 0) + 1); return i; };
  for (const p of doc.parts) {
    const d = PARTS[p.type]; if (!d) continue;
    const l = pinPositions(p).map(([x, y]) => touch(at(x, y))); pins.set(p.id, l);
    d.pins.forEach((q, i) => { if (q.gnd) { join(gnd, l[i]); hasGnd = true; } });
    if (p.type === 'label') { const t = (p.p.text || '').trim().toLowerCase(); if (t) { const k = labels.get(t); if (k !== undefined) join(k, l[0]); else labels.set(t, l[0]); } }
  }
  const wires = new Map();
  for (const w of doc.wires) { const a = touch(at(...w.pts[0])), b = touch(at(...w.pts[w.pts.length - 1])); join(a, b); wires.set(w.id, a); }
  if (!hasGnd) { const b = doc.parts.find(p => PARTS[p.type]?.battery); if (b) join(gnd, pins.get(b.id)[1]); }
  // number the nets, ground first
  const num = new Map([[find(gnd), 0]]), n = i => { i = find(i); if (!num.has(i)) num.set(i, num.size); return num.get(i); };
  const out = { pins: new Map(), wires: new Map(), at: (x, y) => { const h = boards.length ? holeAt(doc, x, y) : null, i = ids.get(h ? h.board.id + ':' + h.s : x + ',' + y); return i === undefined ? -1 : num.get(find(i)) ?? -1; }, uses: [] };
  for (const [k, l] of pins) out.pins.set(k, l.map(n)); for (const [k, i] of wires) out.wires.set(k, n(i));
  for (const [i, c] of use) out.uses[n(i)] = (out.uses[n(i)] || 0) + c;
  out.count = num.size; return out;
}

export const fullParams = p => ({ ...defaults(PARTS[p.type]), ...p.p });

const same = (a, b) => a[0] === b[0] && a[1] === b[1];
const onSeg = (p, a, b) => (a[0] === b[0] && p[0] === a[0] && (p[1] - a[1]) * (p[1] - b[1]) < 0) || (a[1] === b[1] && p[1] === a[1] && (p[0] - a[0]) * (p[0] - b[0]) < 0);
/** where a point sits inside a wire (not at its ends): [index of next vertex, already a corner?] */
export function wireHit(w, g) { for (let i = 1; i < w.pts.length; i++) { if (i < w.pts.length - 1 && same(g, w.pts[i])) return [i, true]; if (onSeg(g, w.pts[i - 1], w.pts[i])) return [i, false]; } return null; }
/** Pins or wire ends that touch the middle of a wire join it there. */
export function splitWires(doc, points, newId) {
  for (const g of points) { if (holeAt(doc, ...g)) continue; for (const w of [...doc.wires]) { const h = wireHit(w, g); if (!h) continue; doc.wires.push({ id: newId(), color: w.color, pts: [[...g], ...w.pts.slice(h[1] ? h[0] + 1 : h[0])] }); w.pts = [...w.pts.slice(0, h[0]), [...g]]; } }
}
