// Mouse and keyboard editing of the drawing.
import { PARTS, defaults } from '../parts/catalog.js';
import { pinPositions, holeAt, rotate, netlist, isBoard, fullParams, splitWires, wireHit } from '../netlist.js';
import { prune } from '../panel.js';
import { bodyBox, knobCenter, inverse, WIRE_COLORS } from './draw.js';

const eq = (a, b) => a[0] === b[0] && a[1] === b[1];
const segDist = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0; return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); };

export const isTrackpad = e => !e.deltaMode && (e.deltaX !== 0 || Math.abs(e.deltaY) < 50);

export class Editor {
  /** hooks: changed(structural), param(part), select(), hold(id,on), redraw() */
  constructor(cv, rd, hooks) {
    this.cv = cv; this.rd = rd; this.h = hooks; this.doc = { v: 1, name: 'Untitled', view: 'real', parts: [], wires: [] }; this.undoS = []; this.redoS = []; this.snap = '';
    this.ui = { sel: new Set(), hover: null, hotNet: -1, nets: null, ghost: null, wire: null, spot: null, marquee: null, held: null, warned: new Set(), heat: false }; this.color = 0; this.mouse = [0, 0]; this.wireMode = false;
    this.touches = new Map(); cv.addEventListener('pointerdown', e => { if (!this.pinch(e, 'down')) this.down(e); }); cv.addEventListener('pointermove', e => { if (!this.pinch(e, 'move')) this.move(e); }); for (const t of ['pointerup', 'pointercancel']) cv.addEventListener(t, e => { if (!this.pinch(e, 'up')) this.up(e); }); cv.addEventListener('contextmenu', e => e.preventDefault()); cv.addEventListener('wheel', e => this.wheel(e), { passive: false }); cv.addEventListener('dblclick', e => { if (this.ui.wire) return this.finishWire(); if (this.ui.ghost) return; const pt = this.pos(e), p = this.partAt(pt), d = p && PARTS[p.type]; if (p && !d.click && !d.hold && p.type !== 'dmm' && !(d.turn && this.onKnob(p, pt)) && this.ui.sel.has(p.id)) this.h.editPart(); }); cv.addEventListener('pointerleave', () => { this.ui.hover = null; this.ui.hotNet = -1; this.h.tip(null); });
  }
  load(doc, fit = true) { this.doc = doc; doc.parts = doc.parts.filter(p => PARTS[p.type]); this.ui.sel.clear(); this.cancel(); this.undoS = []; this.redoS = []; this.snap = JSON.stringify(doc); this.refresh(false); if (fit) this.fit(); this.h.select(); }
  refresh(keep = true) { this.ui.nets = netlist(this.doc); this.h.changed(keep); }
  commit() { const s = JSON.stringify(this.doc); if (s === this.snap) return; this.undoS.push(this.snap); if (this.undoS.length > 200) this.undoS.shift(); this.redoS = []; this.snap = s; this.refresh(); }
  /** something changed that the simulator does not need to know, such as the look of the front panel */
  commitLook(quiet) { const s = JSON.stringify(this.doc); if (s === this.snap) return; this.undoS.push(this.snap); if (this.undoS.length > 200) this.undoS.shift(); this.redoS = []; this.snap = s; this.h.looked(quiet); }
  /** a value changed without touching the wiring */
  commitParam(p) { const s = JSON.stringify(this.doc); if (s !== this.snap) { this.undoS.push(this.snap); this.redoS = []; this.snap = s; } this.h.param(p); }
  undo(back = true) { const a = back ? this.undoS : this.redoS, b = back ? this.redoS : this.undoS; if (!a.length) return; b.push(this.snap); this.snap = a.pop(); this.doc = JSON.parse(this.snap); this.ui.sel = new Set([...this.ui.sel].filter(i => this.item(i))); this.cancel(); this.refresh(); this.h.select(); }
  item(id) { return this.doc.parts.find(p => p.id === id) ?? this.doc.wires.find(w => w.id === id); }
  part(id) { return this.doc.parts.find(p => p.id === id); }
  id() { return Math.random().toString(36).slice(2, 9); }
  nextRef(k) { if (!k) return undefined; let n = 1; const u = new Set(this.doc.parts.map(p => p.ref)); while (u.has(k + n)) n++; return k + n; }
  fit() {
    let a = 1e9, b = 1e9, c = -1e9, d = -1e9; const add = (x, y) => { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); };
    for (const p of this.doc.parts) { for (const q of pinPositions(p)) add(...q); const D = PARTS[p.type]; if (p.type === 'note') { const q = fullParams(p); add(p.x + String(q.text).length * 0.4 * q.size, p.y); } if (!D.free || D.body) { const B = bodyBox(D); for (const [x, y] of [[B[0], B[1]], [B[0] + B[2], B[1] + B[3]]]) { const [X, Y] = rotate([x, y], p.rot || 0); add(p.x + X, p.y + Y); } } } for (const w of this.doc.wires) w.pts.forEach(q => add(...q));
    const { rd } = this; if (c < a) { rd.view = { x: -20, y: -12, z: 20 }; return this.h.redraw(); } const z = Math.max(2.5, Math.min(28, Math.min(rd.w / (c - a + 4), rd.h / (d - b + 4)))); rd.view = { z, x: (a + c) / 2 - rd.w / z / 2, y: (b + d) / 2 - rd.h / z / 2 }; this.h.redraw();
  }

  // ---- finding things under the mouse
  pinAt(g) { for (let i = this.doc.parts.length - 1; i >= 0; i--) { const p = this.doc.parts[i], l = pinPositions(p); for (let k = 0; k < l.length; k++) if (eq(l[k], g)) return { p, k }; } return null; }
  wireEndAt(g) { return this.doc.wires.find(w => eq(w.pts[0], g) || eq(w.pts.at(-1), g)); }
  wireBodyAt(g) { return this.doc.wires.find(w => wireHit(w, g)); }
  spotAt(pt) { const g = pt.map(Math.round); if (Math.hypot(pt[0] - g[0], pt[1] - g[1]) > 0.44) return null; return this.pinAt(g) || holeAt(this.doc, ...g) || this.wireEndAt(g) ? g : null; }
  partAt(pt) {
    for (let i = this.doc.parts.length - 1; i >= 0; i--) {
      const p = this.doc.parts[i], d = PARTS[p.type]; if (d.shape === 'board') continue;
      if (d.free && d.body !== true) { const [a, b] = pinPositions(p), wide = { ecap: 0.7, led: 0.7, speaker: 1.3, battery: 1 }[d.shape] ?? 0.45; if (segDist(pt, a, b) < wide && Math.hypot(pt[0] - a[0], pt[1] - a[1]) > 0.42 && Math.hypot(pt[0] - b[0], pt[1] - b[1]) > 0.42) return p; continue; }
      const [x, y] = d.body && d.free ? [pt[0] - p.x, pt[1] - p.y] : inverse(p, ...pt), b = d.shape === 'note' ? [0, -0.7 * p.p.size || -0.7, Math.max(2, (p.p.text || '').length * 0.45 * (p.p.size || 1)), 1.4 * (p.p.size || 1)] : bodyBox(d); if (x > b[0] && y > b[1] && x < b[0] + b[2] && y < b[1] + b[3]) return p;
    } return null;
  }
  wireAt(pt) { for (let i = this.doc.wires.length - 1; i >= 0; i--) { const w = this.doc.wires[i]; for (let k = 1; k < w.pts.length; k++) if (segDist(pt, w.pts[k - 1], w.pts[k]) < 0.25) return w; } return null; }
  boardAt(pt) { return this.doc.parts.find(p => { if (!isBoard(p)) return false; const b = bodyBox(PARTS[p.type]); return pt[0] > p.x + b[0] && pt[0] < p.x + b[0] + b[2] && pt[1] > p.y + b[1] && pt[1] < p.y + b[1] + b[3]; }); }
  handleAt(pt) { // draggable ends
    const near = q => Math.hypot(pt[0] - q[0], pt[1] - q[1]) < 0.5;
    for (const p of this.doc.parts) if (PARTS[p.type].body === true || (this.ui.sel.has(p.id) && PARTS[p.type].free)) { const l = pinPositions(p); for (let k = 0; k < l.length; k++) if (near(l[k]) || (PARTS[p.type].body === true && Math.abs(pt[0] - l[k][0]) < 0.4 && pt[1] < l[k][1] && pt[1] > l[k][1] - 1.5)) return { p, k }; }
    for (const w of this.doc.wires) if (this.ui.sel.has(w.id)) for (let k = 0; k < w.pts.length; k++) if (near(w.pts[k])) return { w, k }; return null;
  }

  // ---- mouse
  pos(e) { const b = this.cv.getBoundingClientRect(); return this.rd.toWorld(e.clientX - b.left, e.clientY - b.top); }
  down(e) {
    this.cv.focus(); const pt = this.pos(e), g = pt.map(Math.round), ui = this.ui; this.cv.setPointerCapture(e.pointerId); this.start = pt; this.startPx = [e.clientX, e.clientY];
    if (e.button === 1 || e.button === 2 || this.space || this.hand) { this.drag = { t: 'pan', x: e.clientX, y: e.clientY, v: { ...this.rd.view }, cancel: e.button === 2, menu: e.button === 2 && !ui.ghost && !ui.wire && !this.wireMode }; this.cv.style.cursor = 'grabbing'; return; }
    if (ui.ghost) { [ui.ghost.x, ui.ghost.y] = g; this.drag = { t: 'place', g }; return this.h.redraw(); }
    if (ui.wire) { this.drag = { t: 'wire2' }; return; }
    if (this.wireMode) { this.startWire(g); return; }
    const hd = this.handleAt(pt); if (hd) { this.drag = { t: 'end', ...hd }; return; }
    const p = this.partAt(pt);
    if (p) {
      const d = PARTS[p.type];
      if (d.turn) { const [cx, cy, r] = knobCenter(d), [x, y] = inverse(p, ...pt); if (Math.hypot(x - cx, y - cy) < r + 0.15) { this.select(p.id, e.shiftKey); this.drag = { t: 'knob', p, y: e.clientY, x: e.clientX, v: fullParams(p)[d.turn], k: d.turn }; return; } }
      if (d.hold) { ui.held = p.id; this.h.hold(p.id, true); this.select(p.id); this.drag = { t: 'hold', p }; if (e.altKey) this.drag = null; else return; }
      if (!ui.sel.has(p.id)) this.select(p.id, e.shiftKey); else if (e.shiftKey) { ui.sel.delete(p.id); this.h.select(); }
      this.drag = { t: 'move', g, last: [0, 0], click: p, orig: JSON.stringify(this.doc) }; return;
    }
    const s = this.spotAt(pt); if (s && !e.shiftKey) { this.startWire(s); return; }
    const w = this.wireAt(pt); if (w) { this.select(w.id, e.shiftKey); this.drag = { t: 'move', g, last: [0, 0], orig: JSON.stringify(this.doc) }; return; }
    const b = this.boardAt(pt); if (b) { const y = pt[1] - b.y; if (y < -0.35 || y > 17.4 || pt[0] < b.x - 0.6 || (y > 8 && y < 9)) { this.select(b.id, e.shiftKey); this.drag = { t: 'move', g, last: [0, 0], orig: JSON.stringify(this.doc) }; return; } }
    if (!e.shiftKey) { this.drag = { t: 'pan', x: e.clientX, y: e.clientY, v: { ...this.rd.view }, clear: true }; this.cv.style.cursor = 'grabbing'; return; } this.drag = { t: 'marquee', base: new Set(ui.sel) };
  }
  move(e) {
    const pt = this.pos(e), g = pt.map(Math.round), ui = this.ui, D = this.drag; this.mouse = pt; this.px = [e.clientX, e.clientY];
    if (D?.t === 'pan') { const v = this.rd.view; v.x = D.v.x - (e.clientX - D.x) / v.z; v.y = D.v.y - (e.clientY - D.y) / v.z; if (Math.hypot(e.clientX - D.x, e.clientY - D.y) > 4) D.cancel = D.clear = D.menu = false; return this.h.redraw(); }
    if (ui.ghost) { const p = ui.ghost, d = PARTS[p.type]; if (D?.t === 'place' && d.free && d.body !== true) { p.x = D.g[0]; p.y = D.g[1]; if (!eq(g, D.g)) p.ends = [[0, 0], [g[0] - p.x, g[1] - p.y]]; } else { p.x = g[0]; p.y = g[1]; } return this.h.redraw(); }
    if (ui.wire) { ui.wire.preview = this.route(g); ui.spot = this.spotAt(pt); return this.h.redraw(); }
    if (D?.t === 'end') { if (D.p) { const p = D.p; p.ends ??= PARTS[p.type].pins.map(n => rotate([n.x, n.y], p.rot || 0)); const o = p.ends[1 - D.k]; if (PARTS[p.type].body === true || p.x + o[0] !== g[0] || p.y + o[1] !== g[1]) p.ends[D.k] = [g[0] - p.x, g[1] - p.y]; } else D.w.pts[D.k] = g; ui.spot = this.spotAt(pt); return this.h.redraw(); }
    if (D?.t === 'knob') { const d = (D.y - e.clientY + (e.clientX - D.x)) / (e.shiftKey ? 1500 : 200); D.p.p[D.k] = +Math.max(0, Math.min(1, D.v + d)).toFixed(4); this.h.param(D.p, true); return this.h.redraw(); }
    if (D?.t === 'move') { const dx = g[0] - D.g[0], dy = g[1] - D.g[1]; if (dx !== D.last[0] || dy !== D.last[1]) { D.moved = true; const keep = this.doc.view; const o = JSON.parse(D.orig); this.doc.parts = o.parts; this.doc.wires = o.wires; this.shift(dx, dy); D.last = [dx, dy]; this.doc.view = keep; } return this.h.redraw(); }
    if (D?.t === 'marquee') { const [a, b] = this.start, x0 = Math.min(a, pt[0]), x1 = Math.max(a, pt[0]), y0 = Math.min(b, pt[1]), y1 = Math.max(b, pt[1]); ui.marquee = [x0, y0, x1, y1]; ui.sel = new Set(D.base); const inn = q => q[0] >= x0 && q[0] <= x1 && q[1] >= y0 && q[1] <= y1; for (const p of this.doc.parts) { if (isBoard(p)) { const c = PARTS[p.type].cols; if (inn([p.x, p.y]) && inn([p.x + c, p.y + 17])) ui.sel.add(p.id); } else if (PARTS[p.type].body === true ? inn([p.x + 2, p.y + 2]) : pinPositions(p).length ? pinPositions(p).every(inn) : inn([p.x, p.y])) ui.sel.add(p.id); } for (const w of this.doc.wires) if (w.pts.every(inn)) ui.sel.add(w.id); return this.h.redraw(); }
    // hovering
    const p = this.partAt(pt), hd = this.handleAt(pt), s = hd ? null : this.spotAt(pt); ui.spot = !p || this.wireMode ? s : null; const old = [ui.hover, ui.hotNet]; ui.hover = p?.id ?? (s && this.pinAt(s)?.p.id) ?? null; let tip = null; const w = !p && !s && this.wireAt(pt); ui.hotNet = -1;
    if (s && !p) { const n = ui.nets?.at(...s) ?? -1, q = this.pinAt(s); if (n >= 0) { ui.hotNet = n; const names = q ? PARTS[q.p.type] : null; tip = { net: n, title: q && !isBoard(q.p) ? `${q.p.ref ?? names.name} ${names.pins[q.k].n}` : '' }; } } else if (w) { ui.hotNet = ui.nets?.wires.get(w.id) ?? -1; tip = { net: ui.hotNet, title: '' }; } else if (p && PARTS[p.type].name) tip = { title: `${p.ref ? p.ref + '  ' : ''}${PARTS[p.type].name}` };
    this.cv.style.cursor = this.space || this.hand ? 'grab' : hd ? 'grab' : p ? (PARTS[p.type].turn && this.onKnob(p, pt) ? 'ns-resize' : PARTS[p.type].hold || PARTS[p.type].click ? 'pointer' : 'move') : s || this.wireMode ? 'crosshair' : w ? 'pointer' : 'default'; this.h.tip(tip, e.clientX, e.clientY); if (old[0] !== ui.hover || old[1] !== ui.hotNet || s) this.h.redraw(); else this.h.redraw();
  }
  /** right-click: pick what is under the pointer, then offer what can be done to it */
  menu(pt, e) { const spot = this.spotAt(pt), it = this.partAt(pt) ?? (spot && this.pinAt(spot)?.p) ?? (spot && !this.wireAt(pt) ? null : this.wireAt(pt)); if (it && !this.ui.sel.has(it.id)) this.select(it.id); this.mouse = pt; this.h.tip(null); this.h.menu(e.clientX, e.clientY, { spot: this.partAt(pt) ? null : spot, item: it?.id ?? null }); }
  /** puts a part with its first pin on this point */
  placeAt(type, g) { this.beginPlace(type); const u = this.ui.ghost, [q] = pinPositions(u); u.x += g[0] - q[0]; u.y += g[1] - q[1]; this.place(); }
  onKnob(p, pt) { const [cx, cy, r] = knobCenter(PARTS[p.type]), [x, y] = inverse(p, ...pt); return Math.hypot(x - cx, y - cy) < r + 0.15; }
  up(e) {
    const D = this.drag, ui = this.ui, pt = this.pos(e), g = pt.map(Math.round); this.drag = null; const moved = this.startPx && Math.hypot(e.clientX - this.startPx[0], e.clientY - this.startPx[1]) > 4;
    if (!D) return; if (D.t === 'pan') { if (D.cancel) this.cancel(); if (D.clear) this.select(null); this.cv.style.cursor = this.space || this.hand ? 'grab' : 'default'; if (D.menu) this.menu(pt, e); return; }
    if (D.t === 'place') return this.place(e.shiftKey);
    if (D.t === 'wire1') { if (moved && !eq(g, ui.wire.pts[0])) this.wireClick(g, pt); return; }
    if (D.t === 'wire2') return this.wireClick(g, pt);
    if (D.t === 'marquee') { ui.marquee = null; this.h.select(); return this.h.redraw(); }
    if (D.t === 'hold') { ui.held = null; this.h.hold(D.p.id, false); return this.h.redraw(); }
    if (D.t === 'knob') return this.commitParam(D.p);
    if (D.t === 'end') { if (D.w && D.w.pts.length === 2 && eq(...D.w.pts)) this.doc.wires.splice(this.doc.wires.indexOf(D.w), 1); else this.junctions(D.p ? [pinPositions(D.p)[D.k]] : [D.w.pts[D.k]]); return this.commit(); }
    if (D.t === 'move') {
      if (D.moved) { this.junctions([...ui.sel].map(i => this.part(i)).filter(Boolean).flatMap(p => isBoard(p) ? [] : pinPositions(p))); return this.commit(); }
      const d = D.click && PARTS[D.click.type]; if (d?.click && !e.shiftKey) { const p = this.part(D.click.id); const q = fullParams(p); p.p[d.click] = d.next ? d.next(q) : +q[d.click] ? 0 : 1; this.commitParam(p); this.h.select(); }
      if (D.click?.type === 'dmm') { const p = this.part(D.click.id), y = pt[1] - p.y; if (y > 2.4) { const o = PARTS.dmm.params[0].opts, i = o.findIndex(q => q[0] === fullParams(p).mode); p.p.mode = o[(i + (e.shiftKey ? o.length - 1 : 1)) % o.length][0]; this.commitParam(p); this.h.select(); } }
    }
  }
  wheel(e) {
    e.preventDefault(); const pt = this.pos(e), p = this.partAt(pt);
    // One gesture keeps one meaning: a trackpad sends many small steps (or sideways ones), a mouse wheel sends big ones.
    if (e.timeStamp - (this.wheelT ?? -1e9) > 250) this.pad = isTrackpad(e); this.wheelT = e.timeStamp;
    if (this.pad && !e.ctrlKey) { this.rd.view.x += e.deltaX / this.rd.view.z; this.rd.view.y += e.deltaY / this.rd.view.z; return this.h.redraw(); }
    if (p && PARTS[p.type].turn && !e.ctrlKey && this.onKnob(p, pt)) { const k = PARTS[p.type].turn; p.p[k] = +Math.max(0, Math.min(1, fullParams(p)[k] - Math.sign(e.deltaY) * (e.shiftKey ? 0.002 : 0.02))).toFixed(4); this.h.param(p, true); clearTimeout(this.wt); this.wt = setTimeout(() => this.commitParam(p), 300); return this.h.redraw(); }
    this.zoomAt(pt, Math.exp(-e.deltaY * (e.ctrlKey && Math.abs(e.deltaY) < 50 ? 0.01 : e.deltaMode ? 0.05 : 0.0014)));
  }
  /** zoom by a factor, keeping the world point pt where it is on screen */
  zoomAt(pt, k) { const v = this.rd.view, z = Math.max(2.5, Math.min(70, v.z * k)); v.x = pt[0] - (pt[0] - v.x) * v.z / z; v.y = pt[1] - (pt[1] - v.y) * v.z / z; v.z = z; this.h.redraw(); }
  /** zoom buttons and keys: bring the selected parts to the middle, otherwise stay on the middle of the view */
  zoomStep(k) {
    const { rd } = this, l = [...this.ui.sel].flatMap(i => { const p = this.part(i); return p ? (isBoard(p) || !pinPositions(p).length ? [] : pinPositions(p)) : this.item(i)?.pts ?? []; });
    if (l.length && k > 1) { const m = i => (Math.min(...l.map(q => q[i])) + Math.max(...l.map(q => q[i]))) / 2; rd.view.x = m(0) - rd.w / rd.view.z / 2; rd.view.y = m(1) - rd.h / rd.view.z / 2; }
    this.zoomAt(rd.toWorld(rd.w / 2, rd.h / 2), k);
  }
  pan(dx, dy) { const v = this.rd.view; v.x += dx / v.z; v.y += dy / v.z; this.h.redraw(); }
  /** two fingers on a touch screen: drag to move, spread to zoom */
  pinch(e, what) {
    if (e.pointerType !== 'touch') return false; const t = this.touches, two = () => { const [a, b] = [...t.values()], r = this.cv.getBoundingClientRect(); return { x: (a[0] + b[0]) / 2 - r.left, y: (a[1] + b[1]) / 2 - r.top, d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1 }; };
    if (what === 'up') { t.delete(e.pointerId); const was = this.pinching; if (!t.size) this.pinching = null; return !!was; }
    if (what === 'move' && !t.has(e.pointerId)) return false; t.set(e.pointerId, [e.clientX, e.clientY]);
    if (what === 'down') { if (t.size < 2) return false; if (t.size === 2) { this.undoDrag(); const o = two(); this.pinching = { ...o, w: this.rd.toWorld(o.x, o.y), z: this.rd.view.z }; } return true; }
    if (!this.pinching) return false; if (t.size < 2) return true; const n = two(), P = this.pinching, v = this.rd.view; v.z = Math.max(2.5, Math.min(70, P.z * n.d / P.d)); v.x = P.w[0] - n.x / v.z; v.y = P.w[1] - n.y / v.z; this.h.redraw(); return true;
  }
  /** a second finger landed: drop whatever the first one had started */
  undoDrag() { const D = this.drag; this.drag = null; if (!D) return; if (D.t === 'move' || D.t === 'end') { this.doc = JSON.parse(this.snap); this.refresh(); } if (D.t === 'knob') this.commitParam(D.p); if (D.t === 'hold') { this.ui.held = null; this.h.hold(D.p.id, false); } if (D.t === 'wire1') this.ui.wire = null; this.ui.marquee = null; }
  select(id, add) { const s = this.ui.sel; if (!add) s.clear(); if (id) s.add(id); this.h.select(); this.h.redraw(); }

  // ---- placing parts
  beginPlace(type) { this.cancel(); const d = PARTS[type], [x, y] = this.mouse.map(Math.round); this.ui.ghost = { id: 'ghost', type, x, y, rot: 0, p: { ...defaults(d), ...(this.last?.[type] ?? {}) }, ends: d.free ? d.pins.map(n => [n.x, n.y]) : undefined }; this.ui.sel.clear(); this.h.select(); this.h.redraw(); }
  place(again) {
    const p = { ...this.ui.ghost, id: this.id(), ref: this.nextRef(PARTS[this.ui.ghost.type].ref), p: { ...this.ui.ghost.p } }; if (p.type === 'probe') { const used = new Set(this.doc.parts.filter(q => q.type === 'probe').map(q => +q.p.ch)); p.p.ch = [1, 2, 3, 4].find(c => !used.has(c)) ?? 1; }
    if (isBoard(p)) this.doc.parts.unshift(p); else this.doc.parts.push(p); if (!isBoard(p)) this.junctions(pinPositions(p)); const t = p.type; this.ui.ghost = null; this.ui.sel = new Set([p.id]); this.commit(); this.h.select(); if (!again) this.h.placed?.(p); if (again) { const r = p.rot, en = p.ends; this.beginPlace(t); this.ui.ghost.rot = r; if (en) this.ui.ghost.ends = structuredClone(en); }
  }
  rotate() {
    const ui = this.ui, turn = p => { if (PARTS[p.type].body === true) return; if (p.ends) { const o = p.ends[0]; p.ends = p.ends.map(q => { const [x, y] = rotate([q[0] - o[0], q[1] - o[1]], 1); return [o[0] + x, o[1] + y]; }); } else p.rot = ((p.rot || 0) + 1) % 4; };
    if (ui.ghost) { turn(ui.ghost); return this.h.redraw(); } const l = [...ui.sel].map(i => this.part(i)).filter(p => p && !isBoard(p)); if (!l.length) return;
    if (l.length === 1) turn(l[0]); else { const c = [Math.round(l.reduce((s, p) => s + p.x, 0) / l.length), Math.round(l.reduce((s, p) => s + p.y, 0) / l.length)], r = q => { const [x, y] = rotate([q[0] - c[0], q[1] - c[1]], 1); return [c[0] + x, c[1] + y]; }; for (const p of l) { [p.x, p.y] = r([p.x, p.y]); turn(p); } for (const w of this.doc.wires) if (ui.sel.has(w.id)) w.pts = w.pts.map(r); } this.commit(); this.h.redraw();
  }
  shift(dx, dy) { // move the selection; attached wires follow
    const sel = this.ui.sel, moved = new Set(), parts = new Set(), boards = this.doc.parts.filter(p => sel.has(p.id) && isBoard(p)); for (const id of sel) { const p = this.part(id); if (p) parts.add(p); }
    const onB = q => boards.some(b => { const B = bodyBox(PARTS[b.type]); return q[0] >= b.x + B[0] && q[0] <= b.x + B[0] + B[2] && q[1] >= b.y + B[1] && q[1] <= b.y + B[1] + B[3]; });
    if (boards.length) for (const p of this.doc.parts) if (!isBoard(p) && pinPositions(p).some(onB)) parts.add(p);
    const still = this.doc.parts.filter(p => !parts.has(p)); for (const p of parts) if (!isBoard(p)) for (const q of pinPositions(p)) moved.add(q + ''); for (const p of still) for (const q of pinPositions(p)) if (!holeAt(this.doc, ...q)) moved.delete(q + '');
    const go = q => moved.has(q + '') && !holeAt(this.doc, ...q) || onB(q), add = q => [q[0] + dx, q[1] + dy];
    const ws = this.doc.wires.map(w => [w, sel.has(w.id) ? [true, true] : [go(w.pts[0]), go(w.pts.at(-1))]]);
    for (const p of parts) { p.x += dx; p.y += dy; if (PARTS[p.type].body === true && parts.size === 1) p.ends = (p.ends ?? PARTS[p.type].pins.map(n => [n.x, n.y])).map(([x, y]) => [x - dx, y - dy]); }
    for (const [w, [a, b]] of ws) { if (a && b) w.pts = w.pts.map(add); else if (a || b) { const l = a ? w.pts : [...w.pts].reverse(), o = l[0], n = l[1], was = [o[0] === n[0], o[1] === n[1]]; l[0] = add(o); if (was[0] || was[1]) { if (l.length === 2) { if (l[0][0] !== n[0] && l[0][1] !== n[1]) l.splice(1, 0, was[1] ? [n[0], l[0][1]] : [l[0][0], n[1]]); } else l[1] = was[1] ? [n[0], l[0][1]] : [l[0][0], n[1]]; } w.pts = a ? l : l.reverse(); } }
  }
  nudge(dx, dy) { if (!this.ui.sel.size) return; this.shift(dx, dy); this.commit(); this.h.redraw(); }

  // ---- wires
  startWire(g) { this.ui.wire = { pts: [g], preview: [g, g], color: WIRE_COLORS[this.color % 7] }; this.drag = { t: 'wire1' }; this.h.redraw(); }
  route(g) { const w = this.ui.wire, a = w.pts.at(-1); if (eq(a, g)) return [...w.pts, g]; const board = holeAt(this.doc, ...a) || holeAt(this.doc, ...g); if (a[0] === g[0] || a[1] === g[1] || (board && this.doc.view !== 'symbols')) return [...w.pts, g]; const h = (Math.abs(g[0] - a[0]) >= Math.abs(g[1] - a[1])) !== !!w.flip; return [...w.pts, h ? [g[0], a[1]] : [a[0], g[1]], g]; }
  wireClick(g, pt) { const w = this.ui.wire; if (eq(g, w.pts[0]) && w.pts.length === 1) return this.cancel(); const end = this.spotAt(pt) ?? (this.wireBodyAt(g) ? g : null); w.pts = this.route(g); w.preview = w.pts; if (end) this.finishWire(); this.h.redraw(); }
  finishWire() {
    const w = this.ui.wire; this.ui.wire = null; const pts = w.pts.filter((p, i) => !i || !eq(p, w.pts[i - 1])).filter((p, i, a) => !i || i === a.length - 1 || !((a[i - 1][0] === p[0] && p[0] === a[i + 1][0]) || (a[i - 1][1] === p[1] && p[1] === a[i + 1][1]))); if (pts.length < 2) return this.h.redraw();
    this.junctions([pts[0], pts.at(-1)]); this.doc.wires.push({ id: this.id(), pts, color: this.autoColor(pts) ?? w.color }); this.color++; this.commit(); this.h.redraw();
  }
  autoColor(pts) { const n = this.ui.nets; for (const q of [pts[0], pts.at(-1)]) { const k = n?.at(...q); if (k === 0) return '#2b2f36'; if (k > 0) for (const p of this.doc.parts) { const i = n.pins.get(p.id)?.indexOf(k); if (i >= 0) { if (p.type === 'v+12' || (p.type === 'euro-power' && i === 0) || p.type === 'psu') return '#d9443f'; if (p.type === 'v-12' || (p.type === 'euro-power' && i === 2)) return '#4ea8f2'; if (p.type === 'v+5' || (p.type === 'euro-power' && i === 3)) return '#e8743b'; } } } return null; }
  /** a pin or wire end dropped onto the middle of a wire joins it there */
  junctions(points) { splitWires(this.doc, points, () => this.id()); }

  // ---- clipboard, delete, keys
  cancel() { const u = this.ui; u.ghost = u.wire = u.spot = u.marquee = null; this.wireMode = false; this.drag = null; this.h.mode?.(); this.h.redraw(); }
  remove() { const s = this.ui.sel; if (!s.size) return; this.doc.parts = this.doc.parts.filter(p => !s.has(p.id)); this.doc.wires = this.doc.wires.filter(w => !s.has(w.id)); s.clear(); prune(this.doc); this.commit(); this.h.select(); this.h.redraw(); }
  copy() { const s = this.ui.sel, parts = this.doc.parts.filter(p => s.has(p.id)), pins = new Set(parts.filter(p => !isBoard(p)).flatMap(p => pinPositions(p).map(String))); const wires = this.doc.wires.filter(w => s.has(w.id) || (pins.has(w.pts[0] + '') && pins.has(w.pts.at(-1) + ''))); if (parts.length || wires.length) this.clip = JSON.stringify({ parts, wires }); }
  paste() { if (!this.clip) return; const c = JSON.parse(this.clip), all = [...c.parts.map(p => [p.x, p.y]), ...c.wires.flatMap(w => w.pts)], x = Math.min(...all.map(q => q[0])), y = Math.min(...all.map(q => q[1])), dx = Math.round(this.mouse[0]) - x, dy = Math.round(this.mouse[1]) - y; this.ui.sel.clear(); for (const p of c.parts) { p.id = this.id(); p.x += dx; p.y += dy; p.ref = this.nextRef(PARTS[p.type].ref); isBoard(p) ? this.doc.parts.unshift(p) : this.doc.parts.push(p); this.ui.sel.add(p.id); } for (const w of c.wires) { w.id = this.id(); w.pts = w.pts.map(q => [q[0] + dx, q[1] + dy]); this.doc.wires.push(w); this.ui.sel.add(w.id); } this.commit(); this.h.select(); this.h.redraw(); }
  duplicate() { const m = this.mouse, s = [...this.ui.sel].map(i => this.part(i)).find(Boolean); this.copy(); if (s) this.mouse = [s.x + 2, s.y + 4]; this.paste(); this.mouse = m; }
}
