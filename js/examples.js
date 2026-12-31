// Ready-made circuits. Coordinates are in grid units.
import { PARTS } from './parts/catalog.js';
import { pinPositions, splitWires } from './netlist.js';

function sheet(view, fn) {
  const doc = { v: 1, view, parts: [], wires: [] }; let n = 0; const count = {}, id = () => 'e' + n++;
  const add = (type, x, y, p = {}, rot = 0) => { const k = PARTS[type].ref, q = { id: id(), type, x, y, rot, p }; if (k) q.ref = k + (count[k] = (count[k] || 0) + 1); doc.parts.push(q); return q; };
  const two = (type, a, b, p = {}) => { const q = add(type, a[0], a[1], p); q.ends = [[0, 0], [b[0] - a[0], b[1] - a[1]]]; return q; };
  const PAL = ['#f2c14e', '#6ccf7a', '#c58bf2', '#4ea8f2', '#f28bb4', '#e8743b']; let c = 0;
  const wire = (...a) => { const color = typeof a.at(-1) === 'string' ? a.pop() : view === 'real' ? PAL[c++ % PAL.length] : '#a9c4d6'; doc.wires.push({ id: id(), pts: a, color }); };
  fn({ add, two, wire, R: (a, b, r) => two('resistor', a, b, { r }), C: (a, b, v) => two('capacitor', a, b, { c: v }), E: (a, b, v) => two('ecap', a, b, { c: v }), gnd: (x, y, rot = 0) => add('gnd', x, y, {}, rot), label: (t, x, y, rot = 0) => add('label', x, y, { text: t }, rot), note: (t, x, y, size = 1) => add('note', x, y, { text: t, size }), opamp: (x, y, m = 'TL07x') => add('opamp', x, y, { m }) });
  splitWires(doc, [...doc.parts.filter(p => PARTS[p.type].shape !== 'board').flatMap(pinPositions), ...doc.wires.flatMap(w => [w.pts[0], w.pts.at(-1)])].map(q => [...q]), id); return doc;
}
const RED = '#d9443f', BLK = '#2b2f36';

export const EXAMPLES = [
  { id: 'drone', name: 'Drone box (breadboard)', text: 'Two CD40106 oscillators and two knobs. The classic first synth.', make: () => sheet('real', ({ add, two, wire, R, C, note }) => {
    add('breadboard-half', 0, 0); add('battery', -6, -4).ends = [[7, 4], [7, 5]];
    add('40106', 8, 10); wire([8, 6], [8, 0], RED); wire([14, 13], [14, 17], BLK); wire([28, 1], [28, 17], BLK);
    C([8, 14], [8, 17], 1e-7); R([9, 11], [16, 11], 1e4); add('pot', 11, 21, { r: 1e5, pos: 0.4 }, 2); wire([8, 12], [11, 21]); wire([16, 14], [9, 21]);
    C([10, 14], [10, 17], 1e-7); R([11, 12], [18, 12], 1e4); add('pot', 19, 21, { r: 1e5, pos: 0.55 }, 2); wire([10, 12], [19, 21]); wire([18, 14], [17, 21]);
    wire([9, 13], [18, 4]); wire([11, 13], [20, 4]); R([18, 6], [22, 6], 1e5); R([20, 5], [22, 5], 1e5); R([22, 3], [22, 1], 22e3);
    add('audio-out', 34, 8, { gain: 0.8 }); wire([22, 7], [34, 8]); wire([37, 8], [27, 1], BLK); add('probe', 22, 4, { ch: 1 });
    note('Turn on the power, then turn the two knobs.', 0, -3.4, 1.3);
  }) },
  { id: 'lfo', name: 'Triangle and square LFO', text: 'Two op-amps, a rate knob and a blinking LED.', make: () => sheet('symbols', ({ add, two, wire, R, C, gnd, opamp, note }) => {
    opamp(8, 2); wire([8, 2], [6, 2]); gnd(6, 2); wire([12, 3], [13, 3]); wire([13, 3], [13, 6]); R([12, 6], [8, 6], 22e4); wire([13, 6], [12, 6]);
    wire([13, 3], [13, 1]); R([13, 1], [16, 1], 1e4); add('pot', 16, 1, { r: 1e6, pos: 0.3 }); wire([18, 1], [20, 1]); wire([20, 1], [22, 1]);
    opamp(22, 1); wire([22, 3], [21, 3]); gnd(21, 3); wire([21, 1], [21, -2], [22, -2]); C([22, -2], [24, -2], 1e-6); wire([24, -2], [27, -2], [27, 2]); wire([26, 2], [27, 2]);
    wire([27, 2], [27, 9], [20, 9]); R([20, 9], [16, 9], 1e5); wire([16, 9], [8, 9], [8, 4]);
    wire([13, 1], [13, -3]); R([13, -3], [13, -7], 2200); two('led', [13, -7], [10, -7]); wire([10, -7], [8, -7]); gnd(8, -7);
    add('probe', 27, 2, { ch: 1 }); add('probe', 13, 3, { ch: 2 }); wire([27, 2], [31, 2]); add('label', 31, 2, { text: 'TRI' }, 1); note('Slow oscillator: watch it on the scope at 200 ms/div', 5, -11, 1.3);
  }) },
  { id: 'vco', name: 'AS3340 VCO with keyboard', text: 'Datasheet oscillator, 1 V per octave. Open the Keys panel to play it.', make: () => sheet('symbols', ({ add, wire, R, C, gnd, note }) => {
    add('as3340', 10, 10); wire([10, 10], [10, 11], [6, 11]); R([6, 11], [6, 15], 29400); wire([6, 15], [6, 18], [12, 18]); wire([11, 10], [11, 13], [9, 13]); R([9, 13], [9, 17], 5600); wire([9, 17], [9, 18]); wire([12, 10], [12, 18]); R([12, 18], [12, 22], 820); add('v-12', 12, 22, {}, 2);
    wire([13, 10], [13, 15], [24, 15]); R([18, 15], [18, 19], 1e4); gnd(18, 19); wire([17, 10], [17, 11], [32, 11]);
    wire([14, 10], [14, 27], [25, 27], [25, 25]); add('pot', 23, 25, { r: 1e5, pos: 0.6 }); gnd(23, 25); R([27, 25], [31, 25], 15e4); add('v+12', 31, 25); note('Pulse width', 23, 20);
    wire([10, 7], [10, 5]); add('v+12', 10, 5); wire([11, 7], [11, 1], [6, 1]); R([2, 1], [6, 1], 1e5); add('keyboard', -8, 1); wire([-8, 1], [-8, 3], [2, 3], [2, 1]); wire([8, 1], [8, -1]); R([8, -1], [8, -5], 36e4); add('v+12', 8, -5);
    add('pot', -2, -6, { r: 1e5, pos: 0.5 }); add('v-12', -2, -6, {}, 2); add('v+12', 2, -6, {}, 2); wire([0, -6], [0, -1.0 * 2]); R([0, -2], [4, -2], 1e6); wire([4, -2], [6, -2], [6, 1]); note('Tune', -1, -10.8);
    wire([12, 7], [12, -2]); R([12, -2], [12, -6], 1800); gnd(12, -6, 2); wire([13, 7], [13, 0], [15, 0]); R([15, 0], [19, 0], 1.5e6); add('v+12', 19, 0); gnd(14, 7, 2); wire([15, 7], [15, 4], [16, 4]); C([16, 4], [19, 4], 1e-9); wire([19, 4], [20, 4]); gnd(20, 4);
    wire([16, 7], [16, 6], [26, 6]); add('label', 26, 6, { text: 'TRI' }, 1); add('label', 24, 15, { text: 'PULSE' }); add('audio-out', 32, 11, { gain: 0.5 }); add('probe', 27, 11, { ch: 1 }); add('probe', 22, 6, { ch: 2 }); note('Move the audio wire from SAW to TRI or PULSE to hear the others', -2, 31, 1.2);
  }) },
  { id: 'lpg', name: 'Low-pass gate', text: 'A vactrol plucks a saw wave. Play the gate from the Keys panel.', make: () => sheet('symbols', ({ add, wire, R, C, gnd, opamp, note }) => {
    add('fgen', 0, 12, { wave: 'saw', f: 110, amp: 10 }); add('keyboard', 2, 3); add('vactrol', 11, 8); wire([3, 3], [3, 8], [5, 8]); R([5, 8], [9, 8], 470); wire([9, 8], [11, 8]); gnd(11, 5, 2);
    wire([0, 12], [0, 14], [17, 14], [17, 8], [15, 8]); wire([15, 5], [15, 3], [26, 3]); C([19, 3], [19, 7], 4.7e-9); gnd(19, 7); R([22, 3], [22, 7], 1e5); gnd(22, 7);
    opamp(26, 1); wire([26, 1], [26, -2], [31, -2], [31, 2]); wire([30, 2], [31, 2]); wire([31, 2], [36, 2]); add('audio-out', 36, 2, { gain: 0.5 }); add('probe', 33, 2, { ch: 1 }); note('Open Keys and tap a note: the LED inside the vactrol opens the gate', 0, -5, 1.2);
  }) },
  { id: 'filter', name: 'OTA low-pass filter', text: 'LM13700 state-variable filter with cutoff and resonance knobs.', make: () => sheet('symbols', ({ add, wire, R, C, gnd, label, note }) => {
    add('lm13700', 20, 20); wire([24, 20], [24, 22], [26, 22]); wire([26, 22], [26, 20]); wire([25, 20], [25, 25]); add('v-12', 25, 25, {}, 2); wire([26, 22], [29, 22]); C([29, 22], [32, 22], 4.7e-9); gnd(32, 22); wire([27, 20], [35, 20]); label('BP', 33, 20); R([35, 20], [35, 24], 1e4); add('v-12', 35, 24, {}, 2);
    wire([24, 17], [24, 14], [26, 14]); wire([26, 14], [26, 17]); wire([26, 14], [29, 14]); C([29, 14], [32, 14], 4.7e-9); gnd(32, 14); wire([27, 17], [44, 17]); label('LP', 36, 17); R([40, 17], [40, 21], 1e4); add('v-12', 40, 21, {}, 2); wire([25, 17], [25, 11]); add('v+12', 25, 11);
    gnd(23, 17, 2); wire([22, 17], [22, 11]); R([22, 11], [22, 7], 1000); gnd(22, 7, 2); R([18, 11], [22, 11], 1e5); label('BP', 18, 11, 3);
    wire([20, 17], [20, 14], [18, 14]); R([18, 14], [14, 14], 15e3); label('CUT', 14, 14, 3); wire([20, 20], [20, 22], [18, 22]); R([18, 22], [14, 22], 15e3); label('CUT', 14, 22, 3);
    wire([22, 20], [22, 26]); R([22, 26], [22, 30], 1000); gnd(22, 30); R([18, 26], [22, 26], 1e5); label('IN', 18, 26, 3); wire([23, 20], [23, 33], [30, 33]); R([27, 33], [27, 37], 1000); gnd(27, 37); R([30, 33], [34, 33], 1e5); label('LP', 34, 33, 1);
    wire([30, 33], [30, 40]); R([30, 40], [30, 44], 47e3); wire([30, 44], [30, 46], [38, 46], [38, 43]); add('pot', 36, 43, { r: 1e4, pos: 0.85 }); label('BP', 36, 43, 2); gnd(40, 43); note('Resonance', 36.2, 38);
    add('pot', 2, 20, { r: 1e5, pos: 0.12, taper: 'lin' }); add('v-12', 2, 20, {}, 2); add('v+12', 6, 20, {}, 2); wire([4, 20], [4, 25], [8, 25]); label('CUT', 8, 25, 1); note('Cutoff', 2.6, 15);
    add('fgen', 0, 33, { wave: 'saw', f: 55, amp: 8 }); wire([0, 33], [0, 35], [6, 35]); label('IN', 6, 35, 1); add('audio-out', 44, 17, { gain: 0.4 }); add('probe', 42, 17, { ch: 1 }); note('Sweep the Cutoff knob', 0, 9, 1.4);
  }) },
  { id: 'vcf', name: 'AS3320 low-pass filter', text: 'Four-pole filter with cutoff and resonance knobs, from the datasheet circuit.', make: () => sheet('symbols', ({ add, two, wire, R, C, E, gnd, label, note }) => {
    add('as3320', 26, 20);
    [['IN1', 26, 22, 3], ['IN2', 27, 24, 3], ['OUT2', 31, 28, 1], ['OUT1', 32, 26, 1], ['VRES', 33, 24, 1], ['IRES', 34, 22, 1]].forEach(([t, x, y, r]) => { wire([x, 20], [x, y]); label(t, x, y, r); });
    [['IN4', 26, 15, 3], ['IN3', 27, 13, 3], ['OUT3', 29, 9, 3], ['CUT', 32, 11, 1], ['OUT4', 34, 15, 1]].forEach(([t, x, y, r]) => { wire([x, 17], [x, y]); label(t, x, y, r); });
    wire([28, 20], [28, 26]); gnd(28, 26); wire([29, 20], [29, 29]); C([29, 29], [25, 29], 1.5e-10); gnd(25, 29); wire([30, 20], [30, 32]); C([30, 32], [26, 32], 1.5e-10); gnd(26, 32);
    wire([28, 17], [28, 11]); C([28, 11], [24, 11], 1.5e-10); gnd(24, 11); wire([33, 17], [33, 13]); C([33, 13], [37, 13], 1.5e-10); gnd(37, 13);
    wire([30, 17], [30, 6]); add('v+12', 30, 6); wire([31, 17], [31, 8]); R([31, 8], [35, 8], 1500); add('v-12', 35, 8, {}, 1);
    [['IN', 1, -14, 10], ['OUT1', 2, 2, 10], ['OUT2', 3, -14, 26], ['OUT3', 4, 2, 26]].forEach(([from, n, x, y]) => { label(from, x, y, 3); R([x, y], [x + 4, y], 91e3); wire([x + 4, y], [x + 9, y]); label('IN' + n, x + 9, y, 1); R([x + 5, y], [x + 5, y - 4], 1e5); label('OUT' + n, x + 5, y - 4); if (n > 1) { R([x + 8, y], [x + 8, y + 4], 18e4); add('v-12', x + 8, y + 4, {}, 2); } });
    add('fgen', 46, 8, { wave: 'saw', f: 55, amp: 5 }); label('IN', 46, 8, 2); add('pot', 46, 16, { r: 1e5, pos: 0.55, taper: 'lin' }); add('v+12', 46, 16, {}, 2); gnd(50, 16); wire([48, 16], [48, 20]); R([48, 20], [52, 20], 15e4); wire([52, 20], [56, 20]); label('CUT', 56, 20, 1); R([54, 20], [54, 24], 1800); gnd(54, 24); note('Cutoff', 46.6, 11);
    add('pot', 46, 31, { r: 1e5, pos: 0.4, taper: 'lin' }); gnd(46, 31); add('v+12', 50, 31, {}, 2); wire([48, 31], [48, 35]); R([48, 35], [52, 35], 1e5); label('IRES', 52, 35, 1); note('Resonance', 46.2, 26);
    label('OUT4', 26, 40, 3); E([26, 40], [30, 40], 1e-6); wire([30, 40], [42, 40]); R([33, 40], [33, 44], 51e3); label('VRES', 33, 44, 2); add('probe', 38, 40, { ch: 1 }); add('audio-out', 42, 40, { gain: 0.4 });
    note('Turn up Resonance, then sweep Cutoff', -14, 0, 1.4);
  }) },
  { id: 'adsr', name: 'AS3310 envelope and VCA', text: 'Play the gate from the Keys panel. Four knobs shape each note through a V2164.', make: () => sheet('symbols', ({ add, two, wire, R, C, gnd, label, opamp, note }) => {
    add('probe', 86, 35, { ch: 2 }); add('keyboard', 4, 22); wire([5, 22], [5, 26]); wire([5, 26], [9, 26]); label('GATE', 9, 26, 1); R([7, 26], [7, 30], 1e4); gnd(7, 30);
    add('as3310', 20, 20); wire([20, 20], [20, 22]); C([20, 22], [16, 22], 3.9e-8); gnd(16, 22); wire([21, 20], [21, 24]); label('ENV', 21, 24, 3); wire([23, 20], [23, 26]); label('GATE', 23, 26, 3); wire([24, 20], [24, 29]); C([24, 29], [20, 29], 3e-9); label('GATE', 20, 29, 3);
    wire([25, 20], [25, 26]); R([25, 26], [29, 26], 470); add('v-12', 29, 26, {}, 1); wire([26, 20], [26, 23]); gnd(26, 23); wire([27, 20], [27, 22]); C([27, 22], [31, 22], 1e-8); gnd(31, 22);
    wire([21, 17], [21, 13]); label('ATTACK', 21, 13, 3); wire([22, 17], [22, 15]); gnd(22, 15, 2); wire([23, 17], [23, 11]); label('RELEASE', 23, 11, 3); wire([24, 17], [24, 9]); label('DECAY', 24, 9, 3);
    wire([25, 17], [25, 7]); add('v+12', 25, 7); wire([26, 17], [26, 11]); R([26, 11], [30, 11], 24e3); label('ENV', 30, 11, 1); wire([27, 17], [27, 14]); label('SUSTAIN', 27, 14, 1);
    [['ATTACK', 0.35, 38], ['DECAY', 0.6, 54], ['RELEASE', 0.6, 70]].forEach(([t, pos, x]) => { add('pot', x, 10, { r: 1e4, pos, taper: 'lin' }); gnd(x, 10); add('v-12', x + 4, 10, {}, 2); wire([x + 2, 10], [x + 2, 14]); R([x + 2, 14], [x + 6, 14], 24e3); wire([x + 6, 14], [x + 9, 14]); label(t, x + 9, 14, 1); R([x + 7, 14], [x + 7, 18], 470); gnd(x + 7, 18); note(t[0] + t.slice(1).toLowerCase(), x + 0.6, 5); });
    add('pot', 86, 10, { r: 1e4, pos: 0.8, taper: 'lin' }); gnd(86, 10); add('v+5', 90, 10, {}, 2); wire([88, 10], [88, 14]); label('SUSTAIN', 88, 14, 1); note('Sustain', 86.6, 5);
    label('ENV', 38, 30, 3); wire([38, 30], [42, 30]); add('probe', 40, 30, { ch: 1 }); R([42, 30], [46, 30], 1e5); wire([46, 30], [50, 30]); R([47, 30], [47, 34], 24e4); add('v-12', 47, 34, {}, 2); opamp(50, 30); gnd(50, 32); wire([49, 30], [49, 26]); R([49, 26], [53, 26], 47e3); wire([53, 26], [55, 26], [55, 31]); wire([54, 31], [55, 31]); wire([55, 31], [58, 31]); label('VC', 58, 31, 1);
    add('v2164', 66, 30); wire([66, 27], [66, 25]); add('v+12', 66, 25); wire([73, 27], [73, 25]); add('v-12', 73, 25); gnd(73, 30); add('fgen', 60, 38, { wave: 'saw', f: 110, amp: 10 }); wire([60, 38], [60, 41], [67, 41], [67, 38]); R([67, 34], [67, 38], 3e4); wire([67, 30], [67, 34]); wire([68, 30], [68, 43]); label('VC', 68, 43, 3);
    wire([69, 30], [69, 34], [78, 34]); opamp(78, 34); gnd(78, 36); wire([76, 34], [76, 30]); R([76, 30], [80, 30], 3e4); wire([80, 30], [83, 30], [83, 35]); wire([82, 35], [83, 35]); wire([83, 35], [90, 35]); add('audio-out', 90, 35, { gain: 0.5 });
    note('Open Keys and hold a note. Knobs turn right for longer times.', 4, 0, 1.5);
  }) },
  { id: 'seq', name: 'Four-step sequencer', text: 'CD4017 steps through four knobs and plays a 555.', make: () => sheet('symbols', ({ add, two, wire, R, C, gnd, label, opamp, note }) => {
    add('4017', 10, 10); wire([11, 7], [11, 4], [16, 4], [16, 7]); add('fgen', 6, 2, { wave: 'square', f: 5, amp: 12, off: 6 }); wire([12, 7], [12, 3], [6, 3], [6, 2]); gnd(13, 7, 2); wire([10, 7], [10, 6], [8, 6]); add('v+12', 8, 6); gnd(17, 10); note('Tempo: click the generator', 11, -1);
    wire([11, 10], [11, 12], [6, 12]); label('S2', 6, 12, 3); wire([12, 10], [12, 14], [6, 14]); label('S1', 6, 14, 3); wire([13, 10], [13, 14], [20, 14]); label('S3', 20, 14, 1); wire([16, 10], [16, 12], [20, 12]); label('S4', 20, 12, 1);
    [0.55, 0.8, 0.45, 0.65].forEach((pos, i) => { const x = i * 8; add('pot', x, 24, { r: 1e5, pos }); gnd(x, 24); label('S' + (i + 1), x + 4, 24, 2); wire([x + 2, 24], [x + 2, 27]); two('1n4148', [x + 2, 27], [x + 2, 30]); }); wire([2, 30], [40, 30]); R([36, 30], [36, 34], 1e6); gnd(36, 34);
    opamp(40, 28); wire([40, 28], [40, 25], [45, 25], [45, 29]); wire([44, 29], [45, 29]); wire([45, 29], [47, 29], [47, 20], [55, 20], [55, 27]);
    add('ne555', 52, 30); gnd(52, 30); wire([53, 30], [53, 33], [50, 33]); wire([50, 33], [50, 35]); wire([54, 30], [54, 35]); R([54, 35], [50, 35], 47e3); C([50, 35], [50, 38], 2.2e-8); gnd(50, 38); wire([54, 27], [54, 22], [49, 22], [49, 33], [50, 33]); wire([52, 27], [52, 26]); add('v+12', 52, 26); wire([55, 30], [58, 30]); add('v+12', 58, 30);
    wire([54, 35], [63, 35]); add('audio-out', 63, 35, { gain: 0.2 }); add('probe', 59, 35, { ch: 1 }); add('probe', 46, 29, { ch: 2 }); note('Each knob sets one note (higher voltage = lower pitch here)', 0, 40, 1.3);
  }) },
  { id: 'echo', name: 'PT2399 echo', text: 'Beeps from a CD4093 into a digital delay, wired as in the datasheet.', make: () => sheet('symbols', ({ add, wire, R, C, E, gnd, note }) => {
    add('fgen', -27, 16, { wave: 'square', f: 0.7, amp: 5, off: 2.5, duty: 0.1 }); wire([-27, 16], [-27, 17], [-20, 17], [-20, 14]); add('4093', -20, 14); wire([-19, 14], [-19, 20]); C([-19, 20], [-19, 23], 1e-7); gnd(-19, 23); R([-19, 20], [-15, 20], 22e3); wire([-15, 20], [-15, 16]); wire([-15, 16], [-18, 16], [-18, 14]); gnd(-14, 14); wire([-20, 11], [-20, 9]); add('v+5', -20, 9);
    wire([-15, 16], [-10, 16]); R([-10, 16], [-10, 12], 47e3); wire([-10, 12], [-6, 12]); R([-8, 12], [-8, 16], 1e4); gnd(-8, 16); E([-3, 12], [-6, 12], 4.7e-6); R([1, 12], [-3, 12], 15e3);
    add('pt2399', 10, 20); wire([10, 20], [10, 22], [6, 22]); add('v+5', 6, 22, {}, 3); wire([11, 20], [11, 24], [8, 24]); E([8, 24], [8, 27], 4.7e-5); gnd(8, 27); wire([12, 20], [13, 20]); gnd(12, 20); wire([15, 20], [15, 23]); R([15, 23], [15, 27], 1000); add('pot', 15, 28, { r: 5e4, pos: 0.4 }, 2); wire([15, 27], [15, 28]); gnd(13, 28, 2); note('Time', 12, 33.2); wire([16, 20], [16, 22], [19, 22]); C([19, 22], [22, 22], 1e-7); gnd(22, 22); wire([17, 20], [24, 20]); C([24, 20], [27, 20], 1e-7); gnd(27, 20);
    wire([10, 17], [10, 15], [6, 15]); wire([11, 17], [11, 9], [6, 9]); wire([6, 15], [6, 13]); C([6, 13], [6, 11], 5.6e-10); wire([6, 11], [6, 9]); R([6, 15], [2, 15], 1e4); R([6, 9], [2, 9], 1e4); wire([2, 15], [1, 15]); wire([1, 15], [1, 9]); wire([1, 9], [2, 9]); C([1, 15], [1, 18], 3.9e-9); gnd(1, 18);
    wire([17, 17], [20, 17]); wire([16, 17], [16, 15], [20, 15]); C([20, 17], [20, 15], 1e-7); wire([15, 17], [15, 13], [20, 13]); wire([14, 17], [14, 11], [22, 11]); C([20, 13], [20, 11], 1e-7); R([22, 11], [26, 11], 1e4); wire([13, 17], [13, 8], [22, 8]); R([22, 8], [26, 8], 1e4); wire([12, 17], [12, 5], [22, 5]); R([22, 5], [26, 5], 15e3); C([20, 8], [20, 5], 5.6e-10); wire([26, 11], [27, 11]); wire([27, 11], [27, 5], [26, 5]); wire([26, 8], [27, 8]); C([27, 11], [27, 14], 3.3e-9); gnd(27, 14);
    wire([20, 5], [20, 2], [22, 2]); R([22, 2], [26, 2], 5600); C([26, 2], [26, -1], 1e-8); gnd(26, -1, 2); wire([26, 2], [28, 2]); E([28, 2], [31, 2], 1e-5); add('pot', 35, 2, { r: 5e4, pos: 0.7 }, 2); gnd(35, 2, 2); note('Repeats', 31.6, 7.2); wire([33, 2], [33, -4], [8, -4]); R([8, -4], [4, -4], 18e3); E([1, -4], [4, -4], 4.7e-6); wire([1, -4], [1, 9]);
    wire([11, 9], [11, -8], [34, -8]); E([34, -8], [37, -8], 1e-5); wire([37, -8], [41, -8]); add('audio-out', 41, -8, { gain: 2 }); add('probe', 39, -8, { ch: 1 });
  }) },
];
