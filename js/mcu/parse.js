// Reads the part of C++ that Arduino sketches use and turns it into a tree. compile.js turns the tree into JavaScript.
export class SketchError extends Error { constructor(line, msg) { super(msg); this.line = line; } }
const fail = (line, msg) => { throw new SketchError(line, msg); };

// ---------- types
const int = (bits, signed = true, name) => ({ k: 'int', bits, signed, name });
export const T = { void: { k: 'void' }, bool: { k: 'bool' }, char: int(8, true, 'char'), i8: int(8), u8: int(8, false), i16: int(16), u16: int(16, false), i32: int(32), u32: int(32, false), i64: int(64), u64: int(64, false), float: { k: 'float' }, str: { k: 'str' }, String: { k: 'String' }, any: { k: 'any' }, auto: { k: 'auto' } };
export const ptr = to => to === T.char ? T.str : { k: 'ptr', to }, arr = (of, n) => ({ k: 'arr', of, n });

// ---------- tokens
const OPS = ['<<=', '>>=', '...', '->', '++', '--', '<<', '>>', '<=', '>=', '==', '!=', '&&', '||', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '::', ...'+-*/%&|^~!<>=?:;,.(){}[]#'];
const ESC = { n: 10, r: 13, t: 9, 0: 0, a: 7, b: 8, f: 12, v: 11 };
function lexLine(s, line) {
  const out = []; let i = 0; const chars = q => { let r = ''; i++; for (;;) { if (i >= s.length) fail(line, `A ${q} is missing its partner on this line.`); const c = s[i++]; if (c === q) return r; if (c !== '\\') { r += c; continue; } const e = s[i++]; if (e === 'x') { const m = /^[0-9a-f]{1,2}/i.exec(s.slice(i)); i += m?.[0].length ?? 0; r += String.fromCharCode(parseInt(m?.[0] ?? '0', 16)); } else r += e in ESC ? String.fromCharCode(ESC[e]) : e; } };
  while (i < s.length) {
    const c = s[i]; if (/\s/.test(c)) { i++; continue; } let m;
    if ((m = /^[A-Za-z_]\w*/.exec(s.slice(i)))) { i += m[0].length; out.push({ t: 'id', v: m[0], line }); }
    else if ((m = /^(0[xX][\da-fA-F']+|0[bB][01']+|(\d[\d']*\.?\d*|\.\d+)([eE][-+]?\d+)?)([uUlLfF]*)/.exec(s.slice(i)))) { i += m[0].length; const b = m[1].replace(/'/g, ''), hex = /^0[xb]/i.test(b), suf = m[4].toLowerCase(), f = !hex && /[.eE]/.test(b) || (!hex && suf.includes('f')); out.push({ t: 'num', v: f ? parseFloat(b) : hex ? Number(b) : /^0\d+$/.test(b) ? parseInt(b, 8) : Number(b), f, hex, suf, line }); }
    else if (c === '"') out.push({ t: 'str', v: chars('"'), line }); else if (c === "'") { const v = chars("'"); out.push({ t: 'chr', v: v.charCodeAt(0) || 0, line }); }
    else { const o = OPS.find(o => s.startsWith(o, i)); if (!o) fail(line, `"${c}" is not expected here.`); i += o.length; out.push({ t: 'op', v: o, line }); }
  }
  return out;
}
function strip(src) { // comments become blanks, line numbers stay
  let o = '', i = 0; while (i < src.length) { const c = src[i], d = src[i + 1]; if (c === '/' && d === '/') { while (i < src.length && src[i] !== '\n') i++; } else if (c === '/' && d === '*') { i += 2; while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) { if (src[i] === '\n') o += '\n'; i++; } i += 2; o += ' '; } else if (c === '"' || c === "'") { o += c; i++; while (i < src.length && src[i] !== c && src[i] !== '\n') { if (src[i] === '\\') o += src[i++]; o += src[i++]; } if (src[i] === c) o += src[i++]; } else { o += c; i++; } } return o;
}
export const LIBS = new Set(['Arduino', 'SPI', 'EEPROM', 'Servo', 'ESP32Servo', 'TimerOne', 'IntervalTimer', 'math', 'cmath', 'stdint', 'cstdint', 'stdlib', 'cstdlib', 'string', 'cstring', 'stdio', 'cstdio', 'algorithm', 'limits', 'climits', 'avr/pgmspace', 'avr/io', 'avr/interrupt', 'pgmspace', 'driver/dac', 'driver/ledc', 'freertos/FreeRTOS', 'freertos/task', 'esp_timer', 'pico/stdlib', 'hardware/pwm', 'hardware/adc', 'stdbool', 'stddef']);
export function tokens(src, defs) {
  const macros = new Map(Object.entries(defs).map(([k, v]) => [k, { body: lexLine(String(v), 0) }])), out = [], lines = strip(src.replace(/\r/g, '')).split('\n'), ifs = [];
  const expand = (l, hide = []) => { const o = []; for (let i = 0; i < l.length; i++) { const t = l[i], m = t.t === 'id' && !hide.includes(t.v) && macros.get(t.v); if (!m || (m.args && l[i + 1]?.v !== '(')) { o.push(t); continue; } let body = m.body; if (m.args) { const a = [[]]; let d = 0; for (i += 1; i < l.length; i++) { const q = l[i]; if (q.t === 'op' && q.v === '(' && d++ === 0) continue; if (q.t === 'op' && q.v === ')' && --d === 0) break; if (q.t === 'op' && q.v === ',' && d === 1) a.push([]); else a.at(-1).push(q); } body = body.flatMap(b => { const k = b.t === 'id' ? m.args.indexOf(b.v) : -1; return k < 0 ? [b] : expand(a[k] ?? [], hide); }); } o.push(...expand(body.map(b => ({ ...b, line: t.line })), [...hide, t.v])); } return o; };
  const test = (l, line) => { const t = []; for (let i = 0; i < l.length; i++) if (l[i].v === 'defined') { const p = l[i + 1]?.v === '(', n = l[i + (p ? 2 : 1)]?.v; t.push({ t: 'num', v: macros.has(n) ? 1 : 0 }); i += p ? 3 : 1; } else t.push(l[i]); const e = expand(t).map(q => q.t === 'id' ? { t: 'num', v: q.v === 'true' ? 1 : 0 } : q); let i = 0; const LV = [['||'], ['&&'], ['==', '!='], ['<', '>', '<=', '>='], ['+', '-'], ['*', '/', '%']], F = { '||': (a, b) => a || b, '&&': (a, b) => a && b, '==': (a, b) => a === b, '!=': (a, b) => a !== b, '<': (a, b) => a < b, '>': (a, b) => a > b, '<=': (a, b) => a <= b, '>=': (a, b) => a >= b, '+': (a, b) => a + b, '-': (a, b) => a - b, '*': (a, b) => a * b, '/': (a, b) => Math.trunc(a / b), '%': (a, b) => a % b }; const un = () => { const q = e[i++]; if (!q) fail(line, 'This #if is not finished.'); if (q.v === '!') return +!un(); if (q.v === '-') return -un(); if (q.v === '(') { const v = go(0); i++; return v; } return +q.v; }, go = k => { if (k === LV.length) return un(); let a = go(k + 1); while (e[i]?.t === 'op' && LV[k].includes(e[i].v)) { const f = F[e[i++].v]; a = +f(a, go(k + 1)); } return a; }; return !!go(0); };
  for (let n = 0; n < lines.length; n++) {
    const line = n + 1; let s = lines[n]; const live = () => ifs.every(f => f.on); if (/^\s*#/.test(s)) {
      while (/\\\s*$/.test(s) && n + 1 < lines.length) s = s.replace(/\\\s*$/, ' ') + lines[++n]; const m = /^\s*#\s*(\w+)\s*(.*)$/.exec(s), k = m?.[1], r = m?.[2].trim() ?? '';
      if (k === 'ifdef' || k === 'ifndef') { const on = macros.has(r.split(/\s/)[0]) === (k === 'ifdef'); ifs.push({ on, was: on }); } else if (k === 'if') { const on = live() ? test(lexLine(r, line), line) : false; ifs.push({ on, was: on }); } else if (k === 'elif' || k === 'else' || k === 'endif') { const f = ifs.at(-1); if (!f) fail(line, `#${k} has no matching #if.`); if (k === 'endif') ifs.pop(); else { f.on = !f.was && (k === 'else' || (f.on = true, ifs.slice(0, -1).every(q => q.on) && test(lexLine(r, line), line))); f.was ||= f.on; } }
      else if (!live()) continue; else if (k === 'define') { const d = /^(\w+)(\(([^)]*)\))?\s*(.*)$/.exec(r); if (!d) fail(line, 'This #define has no name.'); macros.set(d[1], { args: d[2] ? d[3].split(',').map(a => a.trim()).filter(Boolean) : null, body: lexLine(d[4], line) }); } else if (k === 'undef') macros.delete(r); else if (k === 'include') { const f = /[<"]([^>"]+)[>"]/.exec(r)?.[1] ?? '', b = f.replace(/\.h(pp)?$/, ''); if (!LIBS.has(b)) fail(line, `The library ${f} is not built in. Available: SPI, EEPROM, Servo, TimerOne and the standard Arduino functions.`); } else if (k === 'error') fail(line, r.replace(/"/g, '')); else if (!['pragma', 'warning', 'line'].includes(k)) fail(line, `#${k} is not supported.`);
      continue;
    }
    if (live()) out.push(...lexLine(s, line));
  }
  if (ifs.length) fail(lines.length, 'An #if has no matching #endif.'); const o = expand(out); o.push({ t: 'end', v: 'the end of the sketch', line: lines.length }); return o;
}

// ---------- tree
const QUAL = new Set(['const', 'static', 'volatile', 'inline', 'extern', 'constexpr', 'register', 'mutable', 'PROGMEM', 'IRAM_ATTR', 'DRAM_ATTR', 'FASTRUN', 'DMAMEM', 'FLASHMEM', 'ICACHE_RAM_ATTR', 'virtual', 'explicit', 'typename', 'struct', 'class', 'enum', 'override', 'final', 'noexcept']);
const BIN = [['||'], ['&&'], ['|'], ['^'], ['&'], ['==', '!='], ['<', '>', '<=', '>='], ['<<', '>>'], ['+', '-'], ['*', '/', '%']], ASG = new Set(['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>=']);
export function parse(toks, board, classes) {
  const I = board.int === 16 ? T.i16 : T.i32, U = board.int === 16 ? T.u16 : T.u32;
  const types = new Map(Object.entries({ void: T.void, bool: T.bool, boolean: T.bool, char: T.char, byte: T.u8, word: T.u16, int: I, unsigned: U, signed: I, long: T.i32, short: T.i16, float: T.float, double: T.float, String: T.String, auto: T.auto, size_t: U, uint: U, int8_t: T.i8, uint8_t: T.u8, int16_t: T.i16, uint16_t: T.u16, int32_t: T.i32, uint32_t: T.u32, int64_t: T.i64, uint64_t: T.u64, uint_fast8_t: T.u8, uint_fast16_t: T.u16, uint_fast32_t: T.u32, time_t: T.i64, intptr_t: T.i32, uintptr_t: T.u32, TickType_t: T.u32, BaseType_t: T.i32, UBaseType_t: T.u32, TaskHandle_t: T.any, hw_timer_t: T.any, repeating_timer_t: T.any, repeating_timer: T.any, portMUX_TYPE: T.any, __FlashStringHelper: T.char, esp_err_t: T.i32, absolute_time_t: T.i64 }));
  for (const c of classes) types.set(c, { k: 'obj', name: c }); let p = 0; const lam = []; const peek = (n = 0) => toks[Math.min(p + n, toks.length - 1)], is = (v, n = 0) => peek(n).v === v && peek(n).t !== 'str' && peek(n).t !== 'chr' && peek(n).t !== 'end', eat = v => is(v) && (p++, true), line = () => peek().line, show = t => t.t === 'str' ? 'this text' : t.t === 'end' ? t.v : `"${t.v}"`;
  const need = (v, why) => { if (!eat(v)) { const prev = toks[p - 1]; if (v === ';' || v === ')') fail(prev?.line ?? line(), `Expected "${v}" ${prev ? 'after ' + show(prev) : 'here'}${why ? ' ' + why : ''}.`); fail(line(), `Expected "${v}" but found ${show(peek())}.`); } }, name = () => { const t = peek(); if (t.t !== 'id') fail(t.line, `Expected a name but found ${show(t)}.`); p++; return t.v; };
  const isType = (n = 0) => { let i = n; while (peek(i).t === 'id' && QUAL.has(peek(i).v)) i++; if (peek(i).v === 'std' && peek(i + 1).v === '::') i += 2; return peek(i).t === 'id' && (types.has(peek(i).v) || peek(i).v === 'template'); };
  function baseType() {
    const q = { l: line() }; let t = null, uns = null, longs = 0, kw = null; for (;;) { const k = peek(); if (k.t !== 'id') break; if (k.v === 'template') fail(k.line, 'Templates are not supported.'); if (QUAL.has(k.v)) { if (k.v === 'struct' || k.v === 'class' || k.v === 'enum') kw = k.v; q[k.v] = true; p++; continue; } if (k.v === 'std' && is('::', 1)) { p += 2; continue; } if (k.v === 'unsigned' || k.v === 'signed') { uns = k.v === 'unsigned'; p++; continue; } if (k.v === 'long') { longs++; p++; continue; } if ((longs || uns !== null) && k.v === 'int') { t ??= I; p++; continue; } if (t || longs) break; if (!types.has(k.v)) break; t = types.get(k.v); p++; if (t.of) t = t.of; if (is('<')) fail(k.line, 'Templates are not supported.'); }
    if (longs) t = longs > 1 ? T.i64 : t === T.float ? T.float : T.i32; if (uns !== null) { t ??= I; if (t.k === 'int') t = uns ? { 8: T.u8, 16: T.u16, 32: T.u32, 64: T.u64 }[t.bits] : t === T.char ? T.i8 : t; } if (!t) fail(line(), `${show(peek())} is not a type this app knows.`); q.t = t; q.const = q.const || q.constexpr; return q;
  }
  /** pointers, name, array sizes, parameters after a base type */
  function declarator(q, anon) {
    let t = q.t, ref = false; const l = line(); for (;;) { if (eat('*')) { t = ptr(t); while (eat('const') || eat('volatile')); } else if (eat('&')) { ref = true; if (is('&')) p++; } else if (is('const') || is('volatile') || (peek().t === 'id' && QUAL.has(peek().v))) p++; else break; }
    if (is('(') && is('*', 1)) { p += 2; const n = peek().t === 'id' ? name() : null, dims = []; while (eat('[')) { dims.push(is(']') ? null : expr()); need(']'); } need(')'); need('('); const ps = params(); t = { k: 'fn', ret: t, params: ps }; for (const d of dims.reverse()) t = arr(t, d); return { t, n, l }; }
    let n = null; if (peek().t === 'id' && !(anon && (is(',') || is(')')))) n = name(); let owner = null; if (n && is('::') ) { p++; owner = n; n = eat('~') ? '~' + name() : name(); } const dims = []; while (is('[')) { p++; dims.push(is(']') ? null : expr()); need(']'); } for (const d of dims.reverse()) t = arr(t, d); return { t, n, l, ref, owner, const: q.const };
  }
  function params() { const l = []; if (eat(')')) return l; if (is('void') && is(')', 1)) { p += 2; return l; } do { const q = baseType(), d = declarator(q, true); if (d.t.k === 'arr') d.t = ptr(d.t.of); if (d.ref && d.const && d.t.k !== 'struct') d.ref = false; if (eat('=')) d.def = assign(); l.push(d); } while (eat(',')); need(')'); return l; }
  function initList() { const l = line(); need('{'); const items = []; while (!is('}')) { if (is('.') && peek(1).t === 'id') { p++; const f = name(); need('='); items.push({ f, e: init() }); } else if (is('[')) fail(line(), 'Lists with numbered places are not supported.'); else items.push({ e: init() }); if (!eat(',')) break; } need('}'); return { k: 'list', items, l }; }
  const init = () => is('{') ? initList() : assign();
  function declRest(q, first) { const ds = []; let d = first ?? declarator(q); for (;;) { if (!d.n) fail(line(), `Expected a name but found ${show(peek())}.`); if (eat('=')) d.init = init(); else if (is('{')) d.init = initList(); else if (is('(')) { p++; d.args = args(); } ds.push(d); if (!eat(',')) break; d = declarator(q); } need(';'); return { k: 'decl', ds, static: q.static, const: q.const, l: q.l }; }
  function args() { const l = []; if (eat(')')) return l; do l.push(init()); while (eat(',')); need(')'); return l; }
  // expressions
  const expr = () => { let e = assign(); while (is(',')) { const l = line(); p++; e = { k: 'comma', a: e, b: assign(), l }; } return e; };
  const assign = () => { const a = cond(), t = peek(); if (t.t === 'op' && ASG.has(t.v)) { p++; return { k: 'asg', op: t.v, a, b: init(), l: t.line }; } return a; };
  const cond = () => { const a = binary(0); if (!is('?')) return a; const l = line(); p++; const b = assign(); need(':'); return { k: 'cond', a, b, c: assign(), l }; };
  const binary = k => { if (k === BIN.length) return unary(); let a = binary(k + 1); while (peek().t === 'op' && BIN[k].includes(peek().v)) { const t = peek(); p++; a = { k: 'bin', op: t.v, a, b: binary(k + 1), l: t.line }; } return a; };
  function typeName() { const q = baseType(), d = declarator(q, true); return d.t; }
  function unary() {
    const t = peek(), l = t.line; if (t.t === 'op') { if (t.v === '++' || t.v === '--') { p++; return { k: 'inc', op: t.v, a: unary(), pre: true, l }; } if ('+-!~*&'.includes(t.v)) { p++; return { k: 'un', op: t.v, a: unary(), l }; } if (t.v === '(' && isType(1)) { const s = p; p++; const c = typeName(); if (eat(')')) return is('{') ? { k: 'cast', t: c, a: initList(), l } : { k: 'cast', t: c, a: unary(), l }; p = s; } }
    if (t.t === 'id') { if (t.v === 'sizeof') { p++; if (is('(') && isType(1)) { p++; const c = typeName(); need(')'); return { k: 'sizeof', t: c, l }; } return { k: 'sizeof', a: unary(), l }; } if (/^(static|reinterpret|const|dynamic)_cast$/.test(t.v)) { p++; need('<'); const c = typeName(); need('>'); need('('); const a = expr(); need(')'); return postfix({ k: 'cast', t: c, a, l }); } if (t.v === 'new' || t.v === 'delete') fail(l, `"${t.v}" is not supported. Use a fixed array or object instead.`); }
    return postfix(primary());
  }
  function postfix(e) { for (;;) { const t = peek(), l = t.line; if (t.t !== 'op') return e; if (t.v === '(') { p++; e = { k: 'call', f: e, args: args(), l }; } else if (t.v === '[') { p++; e = { k: 'idx', a: e, i: expr(), l }; need(']'); } else if (t.v === '.' || t.v === '->') { p++; e = { k: 'mem', a: e, n: name(), arrow: t.v === '->', l }; } else if (t.v === '++' || t.v === '--') { p++; e = { k: 'inc', op: t.v, a: e, l }; } else return e; } }
  function primary() {
    const t = peek(), l = t.line; if (t.t === 'num') { p++; return { k: 'num', v: t.v, f: t.f, hex: t.hex, suf: t.suf, l }; } if (t.t === 'chr') { p++; return { k: 'chr', v: t.v, l }; } if (t.t === 'str') { let v = ''; while (peek().t === 'str') v += toks[p++].v; return { k: 'str', v, l }; }
    if (eat('(')) { const e = expr(); need(')'); return { k: 'par', a: e, l }; } if (is('[')) { p++; while (!is(']') && peek().t !== 'end') p++; need(']'); const ps = eat('(') ? params() : []; while (peek().t === 'id' && QUAL.has(peek().v)) p++; if (eat('->')) typeName(); return { k: 'lam', ps, body: block(), l }; }
    if (t.t === 'id') { if (t.v === 'this') { p++; return { k: 'this', l }; } if (types.has(t.v) || (t.v === 'std' && is('::', 1))) { if (t.v === 'std') { p += 2; return primary(); } const u = types.get(t.v); if (is('::', 1)) { p += 2; return { k: 'id', n: t.v + '::' + name(), l }; } if (is('(', 1) || (is('{', 1))) { p++; return is('{') ? { k: 'make', t: u, list: initList(), l } : (p++, { k: 'make', t: u, args: args(), l }); } if (t.v === 'unsigned' || t.v === 'long') { const q = baseType(); if (eat('(')) return { k: 'make', t: q.t, args: args(), l }; } fail(l, `The type "${t.v}" cannot be used here.`); } p++; return { k: 'id', n: t.v, l }; }
    fail(l, `${show(t)} is not expected here.`);
  }
  // statements
  function block() { const l = line(); need('{'); const s = []; while (!is('}')) { if (peek().t === 'end') fail(l, 'This "{" has no matching "}".'); s.push(stmt()); } p++; return { k: 'block', s, l }; }
  function stmt() {
    const t = peek(), l = t.line; if (is('{')) return block(); if (eat(';')) return { k: 'block', s: [], l };
    if (t.t === 'id') switch (t.v) {
      case 'if': { p++; eat('constexpr'); need('('); const c = expr(); need(')'); const a = stmt(); return { k: 'if', c, a, b: eat('else') ? stmt() : null, l }; }
      case 'while': { p++; need('('); const c = expr(); need(')'); return { k: 'while', c, body: stmt(), l }; }
      case 'do': { p++; const body = stmt(); if (!eat('while')) fail(line(), 'Expected "while" after this "do" block.'); need('('); const c = expr(); need(')'); need(';'); return { k: 'do', c, body, l }; }
      case 'for': { p++; need('('); let a = null; if (isType()) { const q = baseType(), d = declarator(q); if (eat(':')) { const e = expr(); need(')'); return { k: 'each', d, e, body: stmt(), l }; } a = declRest(q, d); } else if (!eat(';')) { a = { k: 'expr', e: expr(), l }; need(';'); } const c = is(';') ? null : expr(); need(';'); const u = is(')') ? null : expr(); need(')'); return { k: 'for', a, c, u, body: stmt(), l }; }
      case 'switch': { p++; need('('); const e = expr(); need(')'); need('{'); const s = []; while (!is('}')) { if (peek().t === 'end') fail(l, 'This "switch" has no closing "}".'); if (eat('case')) { const v = cond(); need(':'); s.push({ k: 'case', v, l: line() }); } else if (is('default') && is(':', 1)) { p += 2; s.push({ k: 'case', v: null, l: line() }); } else s.push(stmt()); } p++; return { k: 'switch', e, s, l }; }
      case 'break': case 'continue': p++; need(';'); return { k: t.v, l }; case 'return': { p++; const e = is(';') ? null : init(); need(';'); return { k: 'return', e, l }; }
      case 'goto': case 'try': case 'throw': case 'asm': case '__asm__': fail(l, `"${t.v}" is not supported.`); break; case 'typedef': case 'using': case 'enum': case 'struct': case 'class': { const d = typeDef(); if (d !== undefined) return d ?? { k: 'block', s: [], l }; }
    }
    if (isType()) { const s = p; const q = baseType(); if (peek().t === 'id' && is('(', 1) && (is(')', 2) || (isType(2) && peek(3).t === 'id'))) fail(l, `The function "${peek().v}" starts inside another function. A "}" is missing above it.`); if ((!is('(') || is('*', 1)) && !is('{') && !is('::') && !is('.')) return declRest(q); p = s; } const e = expr(); need(';'); return { k: 'expr', e, l };
  }
  /** typedef, using, enum, struct and class. Returns undefined when it is only a variable of such a type. */
  function typeDef() {
    const l = line(); if (eat('using')) { if (eat('namespace')) { name(); need(';'); return null; } const n = name(); need('='); types.set(n, typeName()); need(';'); return null; }
    if (eat('typedef')) { if ((is('struct') || is('enum') || is('class')) && (is('{', 1) || is('{', 2) || is(':', 2))) { const d = typeDef.body(true); const n = name(); types.set(n, d.type); if (d.node.k === 'class' && !d.node.n) { d.node.n = n; d.type.name = n; } need(';'); return d.node; } const d = declarator(baseType()); let t = d.t; if (is('(')) { p++; t = { k: 'fn', ret: t, params: params() }; } types.set(d.n, t); need(';'); return null; }
    let i = 1; if (is('class', 1) || is('struct', 1)) i++; if (peek(i).t === 'id') i++; if (!is('{', i) && !is(':', i) && !is(';', i)) return undefined; if (is(';', i)) { p += i + 1; const n = toks[p - 2].v; if (!types.has(n)) types.set(n, { k: 'struct', name: n }); return null; }
    const d = typeDef.body(); if (!is(';')) { const v = declRest({ t: d.type, l }); return { k: 'group', s: [d.node, v], l }; } need(';'); return d.node;
  }
  typeDef.body = () => {
    const l = line(), kw = name(); if (kw === 'enum') { const cls = eat('class') || eat('struct'), n = peek().t === 'id' ? name() : null; let type = I; if (eat(':')) type = baseType().t; if (n) types.set(n, type); need('{'); const items = []; while (!is('}')) { const m = name(); items.push([m, eat('=') ? cond() : null]); if (!eat(',')) break; } need('}'); return { type, node: { k: 'enum', n, cls, items, type, l } }; }
    const n = peek().t === 'id' ? name() : null; let base = null; if (eat(':')) { while (is('public') || is('private') || is('protected') || is('virtual')) p++; const b = name(); base = types.get(b); if (base?.k !== 'struct') fail(l, `"${b}" is not a class defined above.`); if (is(',')) fail(line(), 'A class can only extend one other class here.'); }
    const type = (n && types.get(n)?.k === 'struct' && types.get(n)) || { k: 'struct', name: n }; if (n) types.set(n, type); const node = { k: 'class', n, type, base, fields: [], methods: [], inner: [], l }; type.node = node; need('{');
    while (!is('}')) {
      if (peek().t === 'end') fail(l, 'This class has no closing "}".'); if ((is('public') || is('private') || is('protected')) && is(':', 1)) { p += 2; continue; } if (eat(';')) continue; if (is('friend') || is('operator')) fail(line(), 'Operators and friends of a class are not supported.'); if (is('~') || (is('virtual') && is('~', 1))) { while (!is('{') && !is(';')) p++; if (is('{')) block(); else p++; continue; }
      if ((is('enum') || is('struct') || is('class') || is('typedef') || is('using'))) { const d = typeDef(); if (d !== undefined) { if (d) node.inner.push(d); continue; } } let i = 0; while (peek(i).v === 'explicit' || peek(i).v === 'constexpr') i++; if (is(n, i) && is('(', i + 1)) { p += i + 1; node.methods.push(func({ t: T.void, l: line() }, { n, t: T.void, l: line() }, true)); continue; }
      const q = baseType(); if (is('operator')) fail(line(), 'Operators of a class are not supported.'); const d = declarator(q); if (is('(')) { const f = func(q, d); if (f.body) node.methods.push(f); else node.methods.push({ ...f, proto: true }); } else node.fields.push({ ...declRest(q, d) });
    } p++; return { type, node };
  };
  function func(q, d, ctor) { need('('); const ps = params(); while (peek().t === 'id' && QUAL.has(peek().v)) p++; const f = { k: 'func', n: d.n, owner: d.owner, ret: d.t, ps, ctor, static: q.static, l: d.l, inits: [] }; if (eat('=')) { p++; need(';'); return f; } if (eat(';')) return f; if (eat(':')) do { const n = name(); if (is('{')) f.inits.push([n, [initList()], line()]); else { need('('); f.inits.push([n, args(), line()]); } } while (eat(',')); f.body = block(); return f; }
  const top = []; while (peek().t !== 'end') {
    const l = line(); if (eat(';')) continue; if (is('ISR') && is('(', 1)) fail(l, 'Timer registers are not simulated. Use the TimerOne library instead: Timer1.initialize(microseconds) and Timer1.attachInterrupt(function).'); if (is('namespace')) fail(l, 'Namespaces are not supported.'); if (is('extern') && peek(1).t === 'str') fail(l, 'extern "C" is not supported.');
    if (['typedef', 'using', 'enum', 'struct', 'class'].includes(peek().v)) { const d = typeDef(); if (d !== undefined) { if (d) top.push(d); continue; } }
    if (peek().t === 'id' && types.get(peek().v)?.k === 'struct' && is('::', 1) && is(peek().v, 2)) { const n = name(); p += 2; top.push(func({ t: T.void }, { n, owner: n, t: T.void, l }, true)); continue; }
    if (!isType()) { if (peek().t === 'id' && is('(', 1)) fail(l, `"${peek().v}" is outside any function, or its return type (such as void) is missing.`); if (is('}')) fail(l, 'There is one "}" too many before here.'); fail(l, `${show(peek())} is not a type this app knows, or is not expected here.`); }
    const q = baseType(), d = declarator(q); if (d.n && is('(') && (is(')', 1) || isType(1))) { const f = func(q, d); if (f.body) top.push(f); else top.push({ ...f, k: 'proto' }); } else top.push(declRest(q, d));
  }
  return { top, types, I, U };
}
