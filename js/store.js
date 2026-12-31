// Saved circuits. The local server keeps them as files; a hosted copy has no server, so they stay in this browser.
export const hosted = host => !/^(localhost|127\.0\.0\.1)$/.test(host);
const PRE = 'cbProj:', reply = (b, status = 200) => new Response(b, { status });
export const server = (n = '', o = {}) => fetch('/api/projects/' + encodeURIComponent(n), { ...o, headers: { 'x-circuit-builder': '1' } });
export const browser = (ls, now = Date.now) => async (n = '', { method = 'GET', body } = {}) => {
  if (!n) { const l = []; for (let i = 0; i < ls.length; i++) { const k = ls.key(i); if (k.startsWith(PRE)) l.push({ name: k.slice(PRE.length), time: JSON.parse(ls.getItem(k)).time }); } return reply(JSON.stringify(l.sort((a, b) => b.time - a.time))); }
  if (method === 'PUT') { try { ls.setItem(PRE + n, JSON.stringify({ time: now(), doc: JSON.parse(body) })); } catch { return reply('This browser has no room left for saved circuits. Delete some, or export them from the Open window.', 507); } return reply('ok'); }
  if (method === 'DELETE') { ls.removeItem(PRE + n); return reply('ok'); }
  const v = ls.getItem(PRE + n); return v ? reply(JSON.stringify(JSON.parse(v).doc)) : reply('Not found', 404);
};
