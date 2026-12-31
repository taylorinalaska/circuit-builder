// Draws the workbench. All coordinates are in grid units: 1 unit = one breadboard hole (0.1 inch).
import { PARTS, ledColor, chColors } from '../parts/catalog.js';
import { pinPositions, holes, fullParams, rotate } from '../netlist.js';
import { fmt, short } from '../units.js';

const F = 'px "Segoe UI Variable Text","Segoe UI",system-ui,sans-serif', M = 'px "Cascadia Mono",Consolas,monospace';
const INK = '#dfe5ea', DIM = '#8d99a6', LEAD = '#aab3bb';
const BAND = ['#111', '#7b4a21', '#d22', '#f07c1a', '#f4d21f', '#2a9d3e', '#2563d9', '#8b3fc7', '#888', '#f5f5f5'];
export const WIRE_COLORS = ['#f2c14e', '#4ea8f2', '#6ccf7a', '#e8743b', '#c58bf2', '#f28bb4', '#e6e6e6', '#d9443f', '#2b2f36'];

/** box of a part's body in its own unrotated space */
export function bodyBox(d) {
  switch (d.shape) {
    case 'dip': { const w = d.wide ?? 3; return [-0.5, 0.35 - w, d.pins.length / 2, w - 0.7]; }
    case 'jack': return [-0.5, -3.1, 3, 2.7]; case 'rotary': return [-0.4, -3.6, 8.8, 3.2];
    case 'block': return d.body ?? [d.bx, d.by, d.w, d.h];
    case 'pot': return [0, -4.2, 4, 3.8]; case 'trimmer': return [-0.4, -2.3, 2.8, 2];
    case 'to92': return [-0.6, -2.7, 3.2, 2.4]; case 'to220': return [-0.7, -3.6, 3.4, 3.3];
    case 'opamp': return [0.6, -0.4, 2.8, 2.8]; case 'switch': return [0.4, -0.8, 2.2, 1.3]; case 'spdt': return [0.3, -1.7, 3.4, 1.4]; case 'button': return [0.3, -1.5, 1.4, 1.2];
    case 'flag': return [-1, -1.9, 2, 1.4]; case 'probe': return [0.2, -2, 2, 1.5]; case 'gnd': return [-0.6, 0.35, 1.2, 1]; case 'dmm': case 'battery': return [0, 0, d.w, d.h];
    case 'note': return [0, -0.7, 4, 1.4]; case 'board': return [-1.6, -1.2, d.cols + 2.2, 19.4];
  }
  return [0, 0, 1, 1];
}
/** middle of a flag's text, along its stem */
const flagMid = (w, rot) => (rot || 0) % 2 ? 0.6 + w / 2 : 1.2;
export const knobCenter = d => d.shape === 'pot' ? [2, -2.4, 1.35] : [1, -1.3, 0.75];
export const inverse = (p, x, y) => rotate([x - p.x, y - p.y], -(p.rot || 0));

function bands(v) { if (!(v >= 0.1)) return ['#111']; let e = Math.floor(Math.log10(v)) - 1, n = Math.round(v / 10 ** e); if (n >= 100) { n /= 10; e++; } return [BAND[Math.floor(n / 10)], BAND[n % 10], e >= 0 ? BAND[e] : e === -1 ? '#c9a227' : '#c0c0c0', '#c9a227']; }

export class Renderer {
  constructor(canvas) { this.cv = canvas; this.g = canvas.getContext('2d'); this.view = { x: -4, y: -6, z: 20 }; this.live = {}; this.light = {}; this.readings = {}; }
  resize() { const r = devicePixelRatio || 1, b = this.cv.getBoundingClientRect(); this.w = b.width; this.h = b.height; this.cv.width = Math.max(1, b.width * r); this.cv.height = Math.max(1, b.height * r); this.r = r; }
  toWorld(px, py) { const v = this.view; return [v.x + px / v.z, v.y + py / v.z]; }
  toScreen(x, y) { const v = this.view; return [(x - v.x) * v.z, (y - v.y) * v.z]; }

  frame(doc, ui) {
    const { g, view: v } = this; this.doc = doc; this.ui = ui; this.real = doc.view !== 'symbols';
    g.setTransform(this.r, 0, 0, this.r, 0, 0); g.fillStyle = '#20262c'; g.fillRect(0, 0, this.w, this.h);
    g.setTransform(this.r * v.z, 0, 0, this.r * v.z, -v.x * v.z * this.r, -v.y * v.z * this.r); g.lineCap = g.lineJoin = 'round';
    this.grid();
    const parts = doc.parts.filter(p => PARTS[p.type]), over = [];
    for (const p of parts) if (PARTS[p.type].shape === 'board') this.board(p, ui.sel.has(p.id));
    for (const p of parts) { const s = PARTS[p.type].shape; if (s === 'board') continue; if (s === 'dmm' || s === 'battery' || s === 'probe') over.push(p); else if (s === 'dip' || s === 'block' || s === 'note') this.part(p); }
    if (!this.real) this.wires(doc, ui);
    for (const p of parts) { const s = PARTS[p.type].shape; if (!['board', 'dmm', 'battery', 'probe', 'dip', 'block', 'note'].includes(s)) this.part(p); }
    if (this.real) this.wires(doc, ui);
    this.dots(doc);
    for (const p of over) this.part(p);
    this.overlay(ui);
  }
  grid() {
    const { g, view: v } = this; if (v.z < 9) return; const x1 = v.x + this.w / v.z, y1 = v.y + this.h / v.z, s = v.z < 14 ? 2 : 1, d = 1.4 / v.z; g.fillStyle = '#39434c';
    for (let x = Math.ceil(v.x / s) * s; x < x1; x += s) for (let y = Math.ceil(v.y / s) * s; y < y1; y += s) g.fillRect(x - d / 2, y - d / 2, d, d);
  }
  board(p, sel) {
    const { g } = this, c = PARTS[p.type].cols, z = this.view.z, K = this.real ? ['#ece7da', '#d9d3c3', '#d3cdbd', '#4b4a45', '#8f8a7c'] : ['#2d343b', '#262c32', '#3a434b', '#59646e', '#8d99a6']; g.save(); g.translate(p.x, p.y);
    g.fillStyle = 'rgba(0,0,0,.35)'; g.beginPath(); g.roundRect(-1.45, -1, c + 2.1, 19.3, 0.5); g.fill();
    g.fillStyle = K[0]; g.beginPath(); g.roundRect(-1.6, -1.2, c + 2.2, 19.4, 0.5); g.fill(); if (sel) { g.strokeStyle = '#ffb224'; g.lineWidth = 0.18; g.stroke(); }
    g.fillStyle = K[1]; g.fillRect(-1.6, 8.15, c + 2.2, 0.7); g.fillStyle = K[2]; g.fillRect(-1.6, 1.85, c + 2.2, 0.08); g.fillRect(-1.6, 15.1, c + 2.2, 0.08);
    g.lineWidth = 0.1; for (const [y, k] of [[-0.6, '#d9443f'], [1.55, '#3b74c9'], [15.45, '#d9443f'], [17.6, '#3b74c9']]) { g.strokeStyle = k; g.beginPath(); g.moveTo(0.4, y); g.lineTo(c - 1.4, y); g.stroke(); }
    if (z > 7) { g.fillStyle = K[3]; const s = 0.34; for (const h of holes(c).list) g.fillRect(h.x - s / 2, h.y - s / 2, s, s); }
    if (z > 13) { g.fillStyle = K[4]; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '0.52' + F; for (let i = 0; i < c; i++) if (i === 0 || (i + 1) % 5 === 0) { g.fillText(i + 1, i, 2.35); g.fillText(i + 1, i, 14.72); }
      'jihgf'.split('').forEach((l, i) => g.fillText(l, -0.95, 3 + i)); 'edcba'.split('').forEach((l, i) => g.fillText(l, -0.95, 10 + i)); g.font = 'bold 0.7' + F; for (const [y, t, k] of [[0, '+', '#d9443f'], [1, '−', '#3b74c9'], [16, '+', '#d9443f'], [17, '−', '#3b74c9']]) { g.fillStyle = k; g.fillText(t, -0.95, y); } }
    g.restore();
  }
  volt(n) { const a = this.live.avg; return a && n >= 0 && n < a.length ? a[n] : null; }
  wires(doc, ui) {
    const { g } = this, nets = ui.nets;
    for (const w of doc.wires) {
      const sel = ui.sel.has(w.id), hot = ui.hotNet > 0 && nets?.wires.get(w.id) === ui.hotNet; let c = w.color || '#f2c14e'; if (!this.real && c === '#2b2f36') c = '#9aa5b0';
      if (ui.heat) { const v = this.volt(nets?.wires.get(w.id)); if (v !== null) { const a = Math.min(1, Math.abs(v) / 12), q = Math.round(120 + 135 * a), d = Math.round(120 - 50 * a); c = Math.abs(v) < 0.05 ? '#777f87' : v > 0 ? `rgb(${q},${d},${d - 10})` : `rgb(${d - 10},${d + 20},${q})`; } }
      const path = () => { g.beginPath(); g.moveTo(...w.pts[0]); if (this.real && w.pts.length === 2 && !this.ortho(w.pts)) { const [[a, b], [e, f]] = w.pts, L = Math.hypot(e - a, f - b), k = Math.min(1.2, L * 0.06); g.quadraticCurveTo((a + e) / 2 - (f - b) / L * k, (b + f) / 2 + (e - a) / L * k, e, f); } else for (const q of w.pts.slice(1)) g.lineTo(...q); g.stroke(); };
      if (sel || hot) { g.strokeStyle = sel ? '#ffb224' : 'rgba(255,255,255,.55)'; g.lineWidth = this.real ? 0.62 : 0.42; path(); }
      if (this.real) { g.strokeStyle = 'rgba(0,0,0,.45)'; g.lineWidth = 0.42; path(); } g.strokeStyle = c; g.lineWidth = this.real ? 0.28 : 0.15; path();
      if (this.real) { g.fillStyle = '#cfd6dc'; for (const q of [w.pts[0], w.pts.at(-1)]) { g.beginPath(); g.arc(...q, 0.16, 0, 7); g.fill(); } }
      if (sel) this.handles(w.pts);
    }
  }
  ortho(p) { return p[0][0] === p[1][0] || p[0][1] === p[1][1]; }
  dots(doc) { const n = new Map(); for (const w of doc.wires) for (const q of [w.pts[0], w.pts.at(-1)]) n.set(q + '', (n.get(q + '') || 0) + 1); for (const p of doc.parts) if (PARTS[p.type]) for (const q of pinPositions(p)) if (n.has(q + '')) n.set(q + '', n.get(q + '') + 1); this.g.fillStyle = '#f0f3f5'; for (const [k, c] of n) if (c > 2) { this.g.beginPath(); this.g.arc(...k.split(',').map(Number), 0.22, 0, 7); this.g.fill(); } }
  handles(l) { const { g } = this; for (const q of l) { g.beginPath(); g.arc(...q, 0.36, 0, 7); g.fillStyle = 'rgba(255,178,36,.35)'; g.fill(); g.strokeStyle = '#ffb224'; g.lineWidth = 0.09; g.stroke(); } }
  text(t, x, y, { size = 0.75, color = INK, align = 'center', mono = false, bold = false, rot = 0, bg } = {}) { const { g } = this; g.save(); g.translate(x, y); if (rot) g.rotate(rot); g.font = (bold ? '600 ' : '') + size + (mono ? M : F); g.textAlign = align; g.textBaseline = 'middle'; if (bg) { const w = g.measureText(t).width; g.fillStyle = bg; g.beginPath(); g.roundRect((align === 'left' ? 0 : align === 'right' ? -w : -w / 2) - 0.15, -size * 0.62, w + 0.3, size * 1.24, 0.15); g.fill(); } g.fillStyle = color; g.fillText(t, 0, 0.04); g.restore(); }

  part(p, ghost) {
    const { g, ui } = this, d = PARTS[p.type], q = fullParams(p), pos = pinPositions(p), sel = !ghost && ui.sel.has(p.id); g.save(); if (ghost) g.globalAlpha = 0.65;
    if (d.free && d.body !== true) this.lead2(p, d, q, pos, sel);
    else if (d.body === true) this[d.shape](p, d, q, pos, sel);
    else {
      g.save(); g.translate(p.x, p.y); g.rotate((p.rot || 0) * Math.PI / 2);
      if (sel) { const b = bodyBox(d); g.strokeStyle = '#ffb224'; g.lineWidth = 0.12; g.beginPath(); g.roundRect(b[0] - 0.25, b[1] - 0.25, b[2] + 0.5, b[3] + 0.5, 0.3); g.stroke(); }
      (this['s_' + d.shape] ?? this.s_block).call(this, p, d, q, -(p.rot || 0) * Math.PI / 2); g.restore();
      if ((sel || ui.hover === p.id) && (d.shape === 'dip' || d.pins.length === 3) && !ghost) this.pinNames(p, d, pos);
    }
    if (!ghost && ui.warned?.has(p.id)) { const c = this.center(p, d, pos); g.fillStyle = '#ff5a4d'; g.beginPath(); g.moveTo(c[0], c[1] - 0.8); g.lineTo(c[0] + 0.8, c[1] + 0.6); g.lineTo(c[0] - 0.8, c[1] + 0.6); g.closePath(); g.fill(); this.text('!', c[0], c[1] + 0.12, { size: 0.95, bold: true, color: '#fff' }); }
    g.restore();
  }
  center(p, d, pos) { if (d.free && d.body !== true) return [(pos[0][0] + pos[1][0]) / 2, (pos[0][1] + pos[1][1]) / 2]; const b = bodyBox(d), [x, y] = rotate([b[0] + b[2] / 2, b[1] + b[3] / 2], p.rot || 0); return [p.x + x, p.y + y]; }
  pinNames(p, d, pos) {
    const r = p.rot || 0; d.pins.forEach((n, i) => { const top = n.y < 0, out = d.shape === 'dip' ? (top ? -0.45 : 0.45) : 0.45, [ox, oy] = rotate([0, out], r), x = pos[i][0] + ox, y = pos[i][1] + oy; const vert = r % 2 === 0; const t = d.shape === 'dip' ? `${i + 1} ${n.n}` : n.n; const before = vert ? oy < 0 : ox < 0;
      this.text(t, x, y, { size: 0.58, mono: true, bg: 'rgba(15,18,22,.88)', color: '#ffd9a0', rot: vert ? Math.PI / 2 : 0, align: before ? 'right' : 'left' }); });
  }

  // --- two-lead parts
  lead2(p, d, q, [[x1, y1], [x2, y2]], sel) {
    const { g } = this, L = Math.hypot(x2 - x1, y2 - y1) || 0.01, a = Math.atan2(y2 - y1, x2 - x1), real = this.real, m = L / 2;
    const BL = { resistor: real ? 2.1 : 2.4, cap: real ? 1.1 : 0.5, ecap: real ? 1.5 : 0.5, inductor: 2.4, ldr: 1.8, battery: real ? 3 : 0.7, speaker: 2.2, diode: 1.5, zener: 1.5, led: real ? 1.3 : 1.3 }[d.shape] ?? 1.5, k = Math.min(1, L * 0.86 / BL), b = BL * k / 2;
    g.save(); g.translate(x1, y1); g.rotate(a); if (sel) { g.strokeStyle = 'rgba(255,178,36,.4)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(m - b, 0); g.lineTo(m + b, 0); g.stroke(); }
    g.strokeStyle = real ? LEAD : INK; g.lineWidth = real ? 0.13 : 0.13; g.beginPath(); g.moveTo(0, 0); g.lineTo(m - b, 0); g.moveTo(m + b, 0); g.lineTo(L, 0); g.stroke();
    g.translate(m, 0); g.scale(k, k); this[(real ? 'r_' : 'y_') + d.shape]?.(p, d, q, BL / 2, a); g.restore();
    if (real && this.view.z > 9) { g.fillStyle = '#e4e8ea'; for (const e of [[x1, y1], [x2, y2]]) { g.beginPath(); g.arc(...e, 0.13, 0, 7); g.fill(); } }
    const mx = (x1 + x2) / 2, my = (y1 + y2) / 2, up = Math.abs(Math.cos(a)) > 0.7, t = d.tag?.(q) ?? '', off = { ecap: 1.35, cap: 1.1, battery: 1.5, speaker: 1.8, led: 1.2 }[d.shape] ?? 0.95;
    if (this.view.z > 11) { const dark = this.real && this.onBoard(mx, my), o = { size: 0.66, color: dark ? '#4a463c' : INK, bg: dark ? 'rgba(236,231,218,.8)' : undefined }; if (up) this.text(`${p.ref ?? ''} ${t}`.trim(), mx, my - off, o); else { this.text(p.ref ?? '', mx + off - 0.25, my - (t ? 0.38 : 0), { ...o, align: 'left' }); if (t) this.text(t, mx + off - 0.25, my + 0.42, { ...o, align: 'left' }); } }
    if (sel) this.handles([[x1, y1], [x2, y2]]);
  }
  onBoard(x, y) { return this.doc.parts.some(p => { const d = PARTS[p.type]; return d?.shape === 'board' && x > p.x - 1.6 && x < p.x + d.cols + 0.6 && y > p.y - 1.2 && y < p.y + 18.2; }); }
  box(x, y, w, h, r, f, s) { const { g } = this; g.beginPath(); g.roundRect(x, y, w, h, r); if (f) { g.fillStyle = f; g.fill(); } if (s) { g.strokeStyle = s; g.lineWidth = 0.13; g.stroke(); } }
  line(...pts) { const { g } = this; g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(...p) : g.moveTo(...p)); g.stroke(); }
  r_resistor(p, d, q, b) { this.box(-b, -0.38, 2 * b, 0.76, 0.3, '#d8b98a'); bands(q.r).forEach((c, i) => { this.g.fillStyle = c; this.g.fillRect([-0.7, -0.35, 0, 0.55][i], -0.38, 0.17, 0.76); }); }
  y_resistor(p, d, q, b) { const l = [[-b, 0]]; for (let i = 0; i < 6; i++) l.push([-b + (i + 0.5) * b / 3, i % 2 ? 0.42 : -0.42]); l.push([b, 0]); this.line(...l); }
  r_cap(p, d, q, b) { const film = q.c >= 1e-8; if (film) this.box(-b, -0.5, 2 * b, 1, 0.12, '#b8372e'); else { this.g.fillStyle = '#d8923a'; this.g.beginPath(); this.g.ellipse(0, 0, b, 0.5, 0, 0, 7); this.g.fill(); } }
  y_cap() { this.g.lineWidth = 0.18; this.line([-0.25, -0.7], [-0.25, 0.7]); this.line([0.25, -0.7], [0.25, 0.7]); }
  r_ecap(p, d, q, b) { const { g } = this; g.fillStyle = '#26354f'; g.beginPath(); g.arc(0, 0, b, 0, 7); g.fill(); g.fillStyle = '#c9d3dc'; g.beginPath(); g.arc(0, 0, b, -0.75, 0.75); g.closePath(); g.fill(); g.fillStyle = '#99a5b0'; g.beginPath(); g.arc(0, 0, b * 0.62, 0, 7); g.fill(); g.strokeStyle = '#26354f'; g.lineWidth = 0.13; this.line([b * 0.72, -0.17], [b * 0.72, 0.17]); g.strokeStyle = '#fff'; g.lineWidth = 0.1; this.line([-b * 0.95, 0], [-b * 0.68, 0]); this.line([-b * 0.81, -0.14], [-b * 0.81, 0.14]); }
  y_ecap() { const { g } = this; g.lineWidth = 0.18; this.line([-0.25, -0.7], [-0.25, 0.7]); g.beginPath(); g.arc(1.15, 0, 0.95, Math.PI - 0.8, Math.PI + 0.8); g.stroke(); g.lineWidth = 0.1; this.line([-0.85, -0.6], [-0.45, -0.6]); this.line([-0.65, -0.8], [-0.65, -0.4]); }
  r_inductor(p, d, q, b) { this.box(-b, -0.42, 2 * b, 0.84, 0.4, '#5f8f6a'); } y_inductor(p, d, q, b) { const { g } = this; g.beginPath(); for (let i = 0; i < 4; i++) g.arc(-b + (i + 0.5) * b / 2, 0, b / 4, Math.PI, 0); g.stroke(); }
  r_ldr() { const { g } = this; g.fillStyle = '#c96f3c'; g.beginPath(); g.arc(0, 0, 0.85, 0, 7); g.fill(); g.strokeStyle = '#f3dcc2'; g.lineWidth = 0.1; this.line([-0.5, -0.4], [0.5, -0.4], [0.5, 0], [-0.5, 0], [-0.5, 0.4], [0.5, 0.4]); } y_ldr() { this.g.beginPath(); this.g.arc(0, 0, 0.9, 0, 7); this.g.stroke(); this.box(-0.6, -0.25, 1.2, 0.5, 0, null, INK); }
  r_speaker() { const { g } = this; for (const [r, c] of [[1.5, '#30353c'], [1.2, '#454c55'], [0.5, '#22262b']]) { g.fillStyle = c; g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill(); } } y_speaker() { this.box(-1.1, -0.4, 2.2, 0.6, 0, null, INK); this.line([-0.7, -0.4], [-1.3, -1.3], [1.3, -1.3], [0.7, -0.4]); }
  r_diode(p, d, q, b) { const big = p.type.startsWith('1n400') || p.type === '1n5817'; this.box(-b, big ? -0.45 : -0.32, 2 * b, big ? 0.9 : 0.64, 0.15, big ? '#2a2d31' : '#c8633a'); this.g.fillStyle = big ? '#c9ced3' : '#1b1b1b'; this.g.fillRect(b - 0.42, big ? -0.45 : -0.32, 0.22, big ? 0.9 : 0.64); }
  y_diode(p, d, q, b) { const { g } = this; g.fillStyle = g.strokeStyle; g.beginPath(); g.moveTo(-0.5, -0.55); g.lineTo(-0.5, 0.55); g.lineTo(0.5, 0); g.closePath(); g.fill(); this.line([-b, 0], [b, 0]); g.lineWidth = 0.18; this.line([0.5, -0.55], [0.5, 0.55]); }
  r_zener(p, d, q, b) { this.box(-b, -0.32, 2 * b, 0.64, 0.15, '#a9b7c4'); this.g.fillStyle = '#1b1b1b'; this.g.fillRect(b - 0.42, -0.32, 0.22, 0.64); } y_zener(p, d, q, b) { this.y_diode(p, d, q, b); this.line([0.5, -0.55], [0.25, -0.75]); this.line([0.5, 0.55], [0.75, 0.75]); }
  glow(p, q) { const i = this.light[p.id] ?? 0, a = Math.min(1, Math.pow(i / 0.015, 0.45)); if (a > 0.02) { const { g } = this, r = 1 + 2.6 * a, c = ledColor(q), w = g.createRadialGradient(0, 0, 0.2, 0, 0, r); w.addColorStop(0, c); w.addColorStop(1, c + '00'); g.save(); g.globalAlpha *= a * 0.75; g.fillStyle = w; g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill(); g.restore(); } return a; }
  r_led(p, d, q) { const { g } = this, a = this.glow(p, q); g.fillStyle = ledColor(q); g.globalAlpha *= 0.45 + 0.55 * a; g.beginPath(); g.arc(0, 0, 0.78, 0.5, 2 * Math.PI - 0.5); g.closePath(); g.fill(); g.fillStyle = 'rgba(255,255,255,' + (0.25 + 0.65 * a) + ')'; g.beginPath(); g.arc(-0.15, -0.15, 0.3, 0, 7); g.fill(); }
  y_led(p, d, q, b) { const { g } = this; this.glow(p, q); g.strokeStyle = ledColor(q); this.y_diode(p, d, q, b); g.lineWidth = 0.09; for (const o of [0, 0.45]) { this.line([o - 0.1, -0.75], [o + 0.35, -1.25]); this.line([o + 0.35, -1.25], [o + 0.12, -1.18]); this.line([o + 0.35, -1.25], [o + 0.3, -1]); } }

  // --- parts with a fixed footprint
  legs(d, y = -0.4) { this.g.strokeStyle = LEAD; this.g.lineWidth = 0.2; for (const n of d.pins) this.line([n.x, n.y], [n.x, n.y < 0 ? n.y - y : n.y + y]); }
  s_dip(p, d, q, un) {
    const { g } = this, w = d.pins.length / 2, W = d.wide ?? 3, m = -W / 2; this.legs(d, -0.42); this.box(-0.5, 0.35 - W, w, W - 0.7, 0.12, '#17191d'); g.strokeStyle = '#3a4048'; g.lineWidth = 0.07; g.stroke(); g.fillStyle = '#343a42'; g.beginPath(); g.arc(-0.5, m, 0.35, -Math.PI / 2, Math.PI / 2); g.fill(); g.beginPath(); g.arc(-0.05, -0.72, 0.13, 0, 7); g.fill();
    const flip = (p.rot || 0) === 2 ? Math.PI : 0; this.text(d.chip, w / 2 - 0.4, m - 0.12, { size: Math.min(0.85, w * 1.45 / d.chip.length), mono: true, bold: true, rot: flip, color: '#e2e6ea' }); if (this.view.z > 13) this.text(p.ref ?? '', w / 2 - 0.4, m + 0.68, { size: 0.5, rot: flip, color: DIM });
    if (d.board) { const a = Math.min(1, this.light[p.id] ?? 0), x = w - 1.6, y = m; g.fillStyle = a > 0.02 ? `rgba(90,255,130,${0.25 + 0.75 * a})` : '#2c3a31'; g.beginPath(); g.arc(x, y, 0.28, 0, 7); g.fill(); if (a > 0.1) { g.fillStyle = `rgba(90,255,130,${0.25 * a})`; g.beginPath(); g.arc(x, y, 0.7, 0, 7); g.fill(); } }
    if (d.board && this.view.z > 17) d.pins.forEach(n => this.text(n.n.split(' ')[0], n.x, n.y < 0 ? 1.75 - W : -1.7, { size: 0.36, mono: true, color: '#aab4bd', rot: flip - Math.PI / 2 }));
    if (this.view.z > 24) d.pins.forEach((n, i) => this.text(i + 1, n.x, n.y < 0 ? 0.6 - W : -0.6, { size: 0.32, mono: true, color: '#77828d', rot: flip }));
  }
  s_block(p, d, q, un) {
    const { g } = this, b = bodyBox(d); if (d.body) { g.strokeStyle = LEAD; g.lineWidth = 0.2; for (const n of d.pins) this.line([n.x, n.y], [n.x < 2 ? 0.5 : 3.5, n.y < 0 ? n.y + 0.4 : n.y - 0.4]); this.box(...b, 0.25, d.color, '#4a525c'); this.text(d.label, b[0] + b[2] / 2, b[1] + b[3] / 2, { size: 0.58, bold: true, rot: un }); return; }
    this.legs(d, -1); this.box(...b, 0.3, d.color, 'rgba(255,255,255,.18)'); const cx = b[0] + b[2] / 2; this.text(d.label, cx, b[1] + 0.62, { size: 0.62, bold: true }); if (d.sub) this.text(d.sub(q), cx, b[1] + 1.35, { size: 0.55, color: '#c9d2da' });
    if (this.view.z > 11) for (const n of d.pins) this.text(n.n, n.x, b[1] + b[3] - 0.38, { size: n.n.length > 4 ? 0.36 : 0.44, mono: true, color: '#ffd9a0' });
  }
  s_pot(p, d, q, un) {
    const { g } = this, [cx, cy, r] = knobCenter(d); this.legs(d, -0.7); this.box(0, -4.2, 4, 3.8, 0.5, '#2f3740', '#4d5863'); const a0 = Math.PI * 0.75, a = a0 + q.pos * Math.PI * 1.5; g.lineWidth = 0.16; g.strokeStyle = '#59646f'; g.beginPath(); g.arc(cx, cy, r + 0.28, a0, a0 + Math.PI * 1.5); g.stroke(); g.strokeStyle = '#ffb224'; g.beginPath(); g.arc(cx, cy, r + 0.28, a0, a); g.stroke();
    g.fillStyle = '#14171a'; g.beginPath(); g.arc(cx, cy, r, 0, 7); g.fill(); g.strokeStyle = '#ffe2a8'; g.lineWidth = 0.2; this.line([cx + Math.cos(a) * r * 0.35, cy + Math.sin(a) * r * 0.35], [cx + Math.cos(a) * r * 0.88, cy + Math.sin(a) * r * 0.88]);
    if (this.view.z > 9) this.text(`${p.ref ?? ''} ${d.tag(q)}`, 2, -0.72, { size: 0.5, rot: (p.rot || 0) === 2 ? Math.PI : 0 });
  }
  s_trimmer(p, d, q) { const { g } = this, [cx, cy, r] = knobCenter(d), a = Math.PI * 0.75 + q.pos * Math.PI * 1.5; this.legs(d, -0.4); this.box(-0.4, -2.3, 2.8, 2, 0.15, '#2f62b5'); g.fillStyle = '#e8eaec'; g.beginPath(); g.arc(cx, cy, r, 0, 7); g.fill(); g.strokeStyle = '#30353c'; g.lineWidth = 0.22; this.line([cx - Math.cos(a) * r * 0.5, cy - Math.sin(a) * r * 0.5], [cx + Math.cos(a) * r * 0.85, cy + Math.sin(a) * r * 0.85]); if (this.view.z > 11) this.text(`${p.ref ?? ''} ${short(q.r)}`, 1, -2.75, { size: 0.55, color: INK, bg: 'rgba(20,24,28,.6)' }); }
  s_to92(p, d, q, un) {
    const { g } = this, real = this.real, z = this.view.z;
    if (real || !d.sym) { this.legs(d, -0.6); g.fillStyle = '#1a1c20'; g.beginPath(); g.moveTo(-0.45, -0.5); g.lineTo(2.45, -0.5); g.lineTo(2.45, -1.3); g.arc(1, -1.3, 1.45, 0, Math.PI, true); g.closePath(); g.fill(); g.strokeStyle = '#3a4048'; g.lineWidth = 0.07; g.stroke(); if (z > 10) this.text(d.tag(), 1, -1.35, { size: 0.55, mono: true, rot: (p.rot || 0) === 2 ? Math.PI : 0 }); if (z > 18) d.pins.forEach(n => this.text(n.n[0], n.x, -0.75, { size: 0.4, mono: true, color: '#ffd9a0', rot: un })); return; }
    const at = k => { const n = d.pins.find(n => n.n === k); return [n.x, n.y]; }; g.strokeStyle = INK; g.lineWidth = 0.13; const bj = d.sym === 'npn' || d.sym === 'pnp', [c, b, e] = bj ? ['C', 'B', 'E'] : ['D', 'G', 'S'], L = at(e)[0] < at(c)[0] ? -1 : 1, X = 1;
    g.beginPath(); g.arc(X, -1.6, 1.05, 0, 7); g.stroke(); const bar = -1.25; g.lineWidth = 0.2; this.line([X - 0.55, bar], [X + 0.55, bar]); g.lineWidth = 0.13; this.line([X, bar], [at(b)[0], 0]);
    const E = [X + L * 0.95, -2.05], C = [X - L * 0.95, -2.05]; this.line([X + L * 0.3, bar], E, [at(e)[0], -1.1], at(e)); this.line([X - L * 0.3, bar], C, [at(c)[0], -1.1], at(c)); g.fillStyle = INK;
    const [f, t] = d.sym.endsWith('p') ? [E, [X + L * 0.3, bar]] : [[X + L * 0.3, bar], E], an = Math.atan2(t[1] - f[1], t[0] - f[0]), mx = (f[0] + t[0]) / 2, my = (f[1] + t[1]) / 2; g.beginPath(); g.moveTo(mx + Math.cos(an) * 0.28, my + Math.sin(an) * 0.28); g.lineTo(mx + Math.cos(an + 2.5) * 0.28, my + Math.sin(an + 2.5) * 0.28); g.lineTo(mx + Math.cos(an - 2.5) * 0.28, my + Math.sin(an - 2.5) * 0.28); g.fill();
    if (z > 10) this.text(`${p.ref ?? ''} ${d.tag()}`, 1, (p.rot || 0) % 2 ? -4.3 : -3.05, { size: 0.55, rot: un }); if (z > 16) d.pins.forEach(n => this.text(n.n, n.x + 0.3, -0.3, { size: 0.36, mono: true, color: '#ffd9a0', rot: un }));
  }
  s_to220(p, d, q, un) { this.legs(d, -0.6); this.box(-0.7, -3.6, 3.4, 1, 0.1, '#9aa4ad'); this.g.fillStyle = '#20262c'; this.g.beginPath(); this.g.arc(1, -3.1, 0.28, 0, 7); this.g.fill(); this.box(-0.7, -2.6, 3.4, 2.2, 0.1, '#1a1c20'); this.text(d.tag(), 1, -1.7, { size: 0.75, mono: true, bold: true }); if (this.view.z > 14) d.pins.forEach(n => this.text(n.n, n.x, -0.7, { size: 0.32, mono: true, color: '#ffd9a0' })); }
  s_opamp(p, d, q, un) { const { g } = this; g.strokeStyle = INK; g.lineWidth = 0.13; this.line([0, 0], [0.6, 0]); this.line([0, 2], [0.6, 2]); this.line([3.4, 1], [4, 1]); const man = q.pwr === 'pins'; if (man) { this.line([2, -1], [2, 0.16]); this.line([2, 3], [2, 1.84]); } g.beginPath(); g.moveTo(0.6, -0.65); g.lineTo(0.6, 2.65); g.lineTo(3.4, 1); g.closePath(); g.fillStyle = '#2d3741'; g.fill(); g.stroke(); this.text('−', 1, 0, { size: 0.8, rot: un }); this.text('+', 1, 2, { size: 0.8, rot: un }); if (this.view.z > 10) this.text(q.m, 1.65, 1, { size: 0.45, mono: true, color: DIM, rot: un }); if (this.view.z > 10) this.text(p.ref ?? '', 3.1, -0.1, { size: 0.55, rot: un }); }
  dot(x, y) { this.g.fillStyle = INK; this.g.beginPath(); this.g.arc(x, y, 0.14, 0, 7); this.g.fill(); }
  s_switch(p, d, q, un) { const { g } = this; this.box(0.4, -0.8, 2.2, 1.3, 0.2, '#2f3740'); g.strokeStyle = INK; g.lineWidth = 0.15; this.line([0, 0], [0.8, 0]); this.line([2.2, 0], [3, 0]); g.strokeStyle = +q.on ? '#7dff8a' : '#ffb224'; g.lineWidth = 0.22; this.line([0.8, 0], +q.on ? [2.2, 0] : [2, -0.65]); this.dot(0.8, 0); this.dot(2.2, 0); this.text(p.ref ?? '', 1.5, -1.15, { size: 0.5, rot: un }); }
  s_spdt(p, d, q, un) { const { g } = this; this.legs(d, -0.6); this.box(0.3, -1.7, 3.4, 1.4, 0.2, '#2f3740'); g.strokeStyle = '#ffb224'; g.lineWidth = 0.24; this.line([2, -0.6], +q.on === 2 ? [2, -1.45] : [+q.on ? 3.2 : 0.8, -1.35]); this.dot(2, -0.6); this.dot(0.8, -1.35); this.dot(3.2, -1.35); this.text(p.ref ?? '', 2, -2.1, { size: 0.5, rot: un }); }
  s_jack(p, d, q, un) {
    const { g } = this, plug = this.doc.patch?.some(w => w.a === p.id + ':0' || w.b === p.id + ':0'); this.legs(d, -0.6); this.box(-0.5, -3.1, 3, 2.7, 0.25, '#2f3740', '#4d5863');
    for (const [r, c] of [[1, '#c3cad1'], [0.68, '#8d99a6'], [0.42, '#0d0f11']]) { g.fillStyle = c; g.beginPath(); g.arc(1, -1.75, r, 0, 7); g.fill(); } if (plug) { g.fillStyle = '#ffb224'; g.beginPath(); g.arc(1, -1.75, 0.4, 0, 7); g.fill(); }
    if (this.view.z > 9) this.text(`${p.ref ?? ''} ${d.tag(q)}`.trim(), 1, (p.rot || 0) === 2 ? -3.6 : -3.55, { size: 0.55, rot: un }); if (this.view.z > 20) ['T', 'S', '⏚'].forEach((t, i) => this.text(t, i, -0.62, { size: 0.36, mono: true, color: '#ffd9a0', rot: un }));
  }
  s_rotary(p, d, q, un) {
    const { g } = this; this.legs(d, -0.5); this.box(-0.4, -3.6, 8.8, 3.2, 0.3, '#2f3740', '#4d5863'); const a = i => Math.PI * (0.75 + (i - 1) * 1.5 / 7), cx = 4, cy = -2.05; g.fillStyle = '#14171a'; g.beginPath(); g.arc(cx, cy, 0.85, 0, 7); g.fill();
    for (let i = 1; i <= q.ways; i++) { g.fillStyle = i === +q.on ? '#ffb224' : '#77828d'; g.beginPath(); g.arc(cx + Math.cos(a(i)) * 1.2, cy + Math.sin(a(i)) * 1.2, 0.13, 0, 7); g.fill(); } g.strokeStyle = '#ffe2a8'; g.lineWidth = 0.2; this.line([cx, cy], [cx + Math.cos(a(+q.on)) * 0.75, cy + Math.sin(a(+q.on)) * 0.75]);
    if (this.view.z > 9) { this.text(p.ref ?? '', 0.8, -2.9, { size: 0.55, rot: un }); this.text(String(q.on), 7.2, -2.5, { size: 1.1, bold: true, rot: un, color: '#ffdc9b' }); } if (this.view.z > 14) d.pins.forEach(n => this.text(n.n, n.x, -0.68, { size: 0.34, mono: true, color: '#ffd9a0', rot: un }));
  }
  s_button(p, d, q, un) { this.legs(d, -0.5); this.box(0.3, -1.5, 1.4, 1.2, 0.15, '#3b434c'); this.g.fillStyle = this.ui.held === p.id ? '#ffb224' : '#d9443f'; this.g.beginPath(); this.g.arc(1, -0.9, 0.42, 0, 7); this.g.fill(); }
  s_flag(p, d, q, un) { const { g } = this, t = d.tag(q), c = d.color; g.strokeStyle = c; g.lineWidth = 0.15; this.line([0, 0], [0, -0.6]); g.save(); g.font = '600 0.68' + M; const w = g.measureText(t).width + 0.6; g.translate(0, -flagMid(w, p.rot)); g.rotate(un); this.box(-w / 2, -0.55, w, 1.1, 0.25, '#14181c', c); this.text(t, 0, 0, { size: 0.68, mono: true, bold: true, color: c }); g.restore(); this.g.fillStyle = c; this.g.beginPath(); this.g.arc(0, 0, 0.17, 0, 7); this.g.fill(); }
  s_probe(p, d, q, un) { const { g } = this, c = d.colorOf(q); g.strokeStyle = c; g.lineWidth = 0.2; this.line([0, 0], [0.6, -0.8]); g.save(); g.translate(1.2, -1.25); g.rotate(un); this.box(-0.95, -0.5, 1.9, 1, 0.5, c); this.text(d.tag(q), 0, 0, { size: 0.62, bold: true, color: '#101316' }); g.restore(); g.fillStyle = c; g.beginPath(); g.arc(0, 0, 0.2, 0, 7); g.fill(); }
  s_gnd() { const { g } = this; g.strokeStyle = INK; g.lineWidth = 0.15; this.line([0, 0], [0, 0.55]); this.line([-0.6, 0.55], [0.6, 0.55]); this.line([-0.36, 0.85], [0.36, 0.85]); this.line([-0.13, 1.15], [0.13, 1.15]); }
  s_note(p, d, q) { this.text(q.text, 0, 0, { size: 0.8 * q.size, align: 'left', color: '#c9d2da', bold: q.size > 1.4 }); }
  leads(p, d, r, b, xs) {
    const { g } = this; [[r, '#e2483d', xs[0]], [b, '#0d0f11', xs[1]]].forEach(([t, c, x]) => { const sx = p.x + x, sy = p.y + d.h; g.beginPath(); g.moveTo(sx, sy); g.bezierCurveTo(sx, sy + 2, t[0], t[1] - 2.6, t[0], t[1]); g.strokeStyle = 'rgba(255,255,255,.25)'; g.lineWidth = 0.32; g.stroke(); g.strokeStyle = c; g.lineWidth = 0.24; g.stroke(); g.lineWidth = 0.42; this.line([t[0], t[1] - 0.5], [t[0], t[1] - 1.3]); g.strokeStyle = '#d9dee2'; g.lineWidth = 0.14; this.line(t, [t[0], t[1] - 0.5]); });
  }
  battery(p, d, q, [r, b], sel) { this.leads(p, d, r, b, [1, 3]); this.box(p.x, p.y, 4, 3, 0.25, '#23272d', sel ? '#fff' : '#454c55'); this.box(p.x, p.y + 2.1, 4, 0.9, 0.2, '#c98b2f'); this.text(fmt(q.v, 'V'), p.x + 2, p.y + 1.05, { size: 1, bold: true }); this.text('+', p.x + 1, p.y + 2.55, { size: 0.85, bold: true, color: '#111' }); this.text('−', p.x + 3, p.y + 2.55, { size: 0.85, bold: true, color: '#111' }); this.handles([r, b]); }
  dmm(p, d, q, [r, b], sel) {
    const { g } = this; this.leads(p, d, r, b, [1.2, 3.8]);
    this.box(p.x, p.y, d.w, d.h, 0.45, '#e0a526', sel ? '#fff' : '#8f6712'); this.box(p.x + 0.35, p.y + 0.4, d.w - 0.7, 1.9, 0.15, '#c3cfb4', '#3c4238'); const t = this.readings[p.id] ?? '----'; this.text(t, p.x + d.w - 0.55, p.y + 1.2, { size: t.length > 9 ? 0.65 : t.length > 7 ? 0.76 : 0.95, mono: true, bold: true, color: '#1b211a', align: 'right' }); this.text(d.params[0].opts.find(o => o[0] === q.mode)?.[1] ?? '', p.x + 0.55, p.y + 2.02, { size: 0.4, color: '#38402f', align: 'left' });
    this.text('click to change mode', p.x + d.w / 2, p.y + 2.9, { size: 0.42, color: '#4b370a' }); g.fillStyle = '#e2483d'; g.beginPath(); g.arc(p.x + 1.2, p.y + 3.55, 0.2, 0, 7); g.fill(); g.fillStyle = '#111'; g.beginPath(); g.arc(p.x + 3.8, p.y + 3.55, 0.2, 0, 7); g.fill(); this.handles([r, b]);
  }
  overlay(ui) {
    const { g } = this; if (ui.ghost) this.part(ui.ghost, true);
    if (ui.wire) { g.strokeStyle = ui.wire.color; g.lineWidth = 0.24; g.setLineDash([0.4, 0.3]); this.line(...ui.wire.preview); g.setLineDash([]); }
    for (const [x, y, t] of ui.marks ?? []) { const k = Math.max(1, 13 / this.view.z); g.strokeStyle = '#36c5ff'; g.lineWidth = 0.16 * k; g.beginPath(); g.arc(x, y, 0.6 * k, 0, 7); g.stroke(); g.fillStyle = '#36c5ff'; g.beginPath(); g.arc(x + 1.15 * k, y - 1.15 * k, 0.72 * k, 0, 7); g.fill(); this.text(t, x + 1.15 * k, y - 1.15 * k, { size: 0.95 * k, bold: true, color: '#08202b' }); }
    if (ui.spot) { g.strokeStyle = '#ffb224'; g.lineWidth = 0.12; g.beginPath(); g.arc(...ui.spot, 0.42, 0, 7); g.stroke(); }
    if (ui.marquee) { const [a, b, c, d] = ui.marquee; g.fillStyle = 'rgba(255,178,36,.1)'; g.strokeStyle = '#ffb224'; g.lineWidth = 1 / this.view.z; g.fillRect(a, b, c - a, d - b); g.strokeRect(a, b, c - a, d - b); }
  }
  /** small picture for the parts list */
  icon(type, cv) { const d = PARTS[type], r = devicePixelRatio || 1, W = 34, H = 26; cv.width = W * r; cv.height = H * r; const old = [this.g, this.view, this.real, this.ui, this.doc]; this.g = cv.getContext('2d'); this.real = true; this.ui = { sel: new Set() }; this.doc = { parts: [] };
    let b = d.free && d.body !== true ? [0, -1, d.pins[1].x, 2] : bodyBox(d); if (d.shape === 'board') { this.g.scale(r, r); this.g.fillStyle = '#ece7da'; this.g.fillRect(3, 5, 28, 16); this.g.fillStyle = '#55534c'; for (let x = 0; x < 9; x++) for (let y = 0; y < 4; y++) this.g.fillRect(5 + x * 3, 7 + y * 3.5 + (y > 1 ? 1 : 0), 1.2, 1.2); } else { b = [b[0], b[1], b[2], b[3]]; if (!d.free) { const y1 = Math.max(0.2, b[1] + b[3]), x0 = Math.min(b[0], 0), x1 = Math.max(b[0] + b[2], ...d.pins.map(n => n.x)); b = [x0, Math.min(b[1], ...d.pins.map(n => n.y)), x1 - x0, 0]; b[3] = y1 - b[1]; } if (d.body === true) b = [0, 0, d.w, d.h]; const z = Math.min(W / (b[2] + 0.5), H / (b[3] + 0.5), 11); this.view = { z: Math.min(z, 8.5) }; this.g.lineCap = 'round'; this.g.setTransform(z * r, 0, 0, z * r, (W / 2 - (b[0] + b[2] / 2) * z) * r, (H / 2 - (b[1] + b[3] / 2) * z) * r); this.part({ id: '', type, x: 0, y: 0, p: d.shape === 'note' ? { text: 'Text' } : {}, ends: d.free ? d.pins.map(n => [n.x, n.y]) : undefined }); }
    [this.g, this.view, this.real, this.ui, this.doc] = old; }
}
