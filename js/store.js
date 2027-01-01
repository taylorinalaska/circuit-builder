// Saved circuits. The local server keeps them as files; a hosted copy has no server, so they stay in this browser.
export const hosted = host => !/^(localhost|127\.0\.0\.1)$/.test(host);
const reply = (b, status = 200) => new Response(b, { status });
/** kind: projects, or another folder the server keeps */
const pre = 'cbProj:';
export const serverFor = kind => (n = '', o = {}) => fetch(`/api/${kind}/` + encodeURIComponent(n), { ...o, headers: { 'x-circuit-builder': '1' } });
export const browser = (ls, now = Date.now) => async (n = '', { method = 'GET', body } = {}) => {
  if (!n) { const l = []; for (let i = 0; i < ls.length; i++) { const k = ls.key(i); if (k.startsWith(pre)) l.push({ name: k.slice(pre.length), time: JSON.parse(ls.getItem(k)).time }); } return reply(JSON.stringify(l.sort((a, b) => b.time - a.time))); }
  if (method === 'PUT') { try { ls.setItem(pre + n, JSON.stringify({ time: now(), doc: JSON.parse(body) })); } catch { return reply('This browser has no room left for saved circuits. Delete some, or use More, then Export to a file.', 507); } return reply('ok'); }
  if (method === 'DELETE') { ls.removeItem(pre + n); return reply('ok'); }
  const v = ls.getItem(pre + n); return v ? reply(JSON.stringify(JSON.parse(v).doc)) : reply('Not found', 404);
};
