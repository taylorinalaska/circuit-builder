// The window that shows, saves and prints the generated schematic.
import { makeDiagram, diagramSvg } from '../diagram.js';

const $ = id => document.getElementById(id); let scale = 1, natural = [1, 1], svg = '', name = '';
const el = () => $('sheet').firstElementChild;
/** zoom, keeping the sheet point under (px, py) in place */
function setScale(s, px = $('sheet').clientWidth / 2, py = $('sheet').clientHeight / 2) {
  const b = $('sheet'), k = Math.max(0.15, Math.min(6, s)) / scale, x = (b.scrollLeft + px) * k - px, y = (b.scrollTop + py) * k - py; scale *= k;
  el().setAttribute('width', natural[0] * scale); el().setAttribute('height', natural[1] * scale); b.scrollLeft = x; b.scrollTop = y;
}
const fit = () => setScale(Math.min(1.8, ($('sheet').clientWidth - 4) / natural[0], ($('sheet').clientHeight - 4) / natural[1]));
export function download(blob, file) { const a = document.createElement('a'), u = URL.createObjectURL(blob); a.href = u; a.download = file; a.click(); setTimeout(() => URL.revokeObjectURL(u), 10000); }
const save = (blob, ext) => download(blob, name + '.' + ext);
export async function svgPng(svg, w, h) {
  const img = new Image(), u = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })); img.src = u; await img.decode();
  const k = Math.min(1, 8000 / Math.max(w, h)), c = document.createElement('canvas'); c.width = w * k; c.height = h * k; c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(u); return new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('the picture was too large')), 'image/png'));
}
export function showDiagram(doc, fail) {
  let d; try { d = makeDiagram(doc); svg = diagramSvg(d); } catch (e) { console.error(e); return fail('The diagram could not be drawn: ' + e.message); }
  if (!d.symbols.length) return fail('Connect some parts first, then press Diagram.');
  name = (doc.name || 'circuit').replace(/[\\/:*?"<>|]/g, '-') + ' diagram'; $('sheet').innerHTML = svg; natural = [+el().getAttribute('width'), +el().getAttribute('height')]; scale = 1; $('diaMsg').textContent = '';
  if (!$('dia').open) $('dia').showModal(); fit(); $('sheet').focus();
}
$('dIn').onclick = () => setScale(scale * 1.3); $('dOut').onclick = () => setScale(scale / 1.3); $('dFit').onclick = fit; $('dClose').onclick = () => $('dia').close(); $('dPrint').onclick = () => print();
$('dSvg').onclick = () => save(new Blob([svg], { type: 'image/svg+xml' }), 'svg'); $('dPng').onclick = async () => { try { save(await svgPng(svg, natural[0] * 2.5, natural[1] * 2.5), 'png'); } catch (e) { $('diaMsg').textContent = 'Not saved: ' + e.message; } };
$('sheet').addEventListener('wheel', e => { if (!e.ctrlKey) return; e.preventDefault(); const r = $('sheet').getBoundingClientRect(); setScale(scale * Math.exp(-e.deltaY * (Math.abs(e.deltaY) < 50 ? 0.01 : 0.002)), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
let drag = null; $('sheet').onpointerdown = e => { if (e.pointerType !== 'mouse' || e.button) return; drag = [e.clientX, e.clientY, $('sheet').scrollLeft, $('sheet').scrollTop]; $('sheet').setPointerCapture(e.pointerId); $('sheet').style.cursor = 'grabbing'; e.preventDefault(); $('sheet').focus(); };
$('sheet').onpointermove = e => { if (drag) { $('sheet').scrollLeft = drag[2] - e.clientX + drag[0]; $('sheet').scrollTop = drag[3] - e.clientY + drag[1]; } }; $('sheet').onpointerup = $('sheet').onpointercancel = () => { drag = null; $('sheet').style.cursor = ''; };
$('dia').addEventListener('keydown', e => { if (e.ctrlKey || e.metaKey) return; if (e.key === '+' || e.key === '=') setScale(scale * 1.3); else if (e.key === '-') setScale(scale / 1.3); else if (e.key.toLowerCase() === 'f') fit(); });
