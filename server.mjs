// Tiny local web server: serves the app and stores projects in ./projects. Only this computer can reach it.
import http from 'node:http'; import fs from 'node:fs/promises'; import path from 'node:path'; import { fileURLToPath } from 'node:url'; import { spawn } from 'node:child_process';
const ROOT = path.dirname(fileURLToPath(import.meta.url)), PROJ = path.join(ROOT, 'projects'), PORT = +(process.env.PORT || 4173);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };
const OPEN = ['index.html', 'js', 'css', 'icon.svg'];
const safe = n => /^[\w \-().,'&+]{1,80}$/.test(n) && !/^\.+$/.test(n);
http.createServer(async (q, r) => {
  const send = (c, b, t = 'text/plain') => { r.writeHead(c, { 'Content-Type': t + '; charset=utf-8', 'Cache-Control': 'no-cache' });
    r.end(b); };
  try {
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(q.headers.host || '')) return send(403, 'Forbidden');
    const u = decodeURIComponent(new URL(q.url, 'http://localhost').pathname);
    const kind = u.match(/^\/api\/(projects)(\/|$)/)?.[1]; if (kind) {
      if (q.method !== 'GET' && q.headers['x-circuit-builder'] !== '1') return send(403, 'Forbidden'); // other websites cannot set this header
      const dir = kind === 'projects' ? PROJ : path.join(PROJ, kind), name = u.slice(`/api/${kind}/`.length), file = path.join(dir, name + '.json'); await fs.mkdir(dir, { recursive: true });
      if (!name) { const l = []; for (const f of await fs.readdir(dir)) if (f.endsWith('.json')) l.push({ name: f.slice(0, -5), time: (await fs.stat(path.join(dir, f))).mtimeMs }); return send(200, JSON.stringify(l.sort((a, b) => b.time - a.time)), 'application/json'); }
      if (!safe(name)) return send(400, 'That name has characters that cannot be used in a file name.');
      if (q.method === 'GET') return send(200, await fs.readFile(file), 'application/json');
      if (q.method === 'DELETE') { await fs.unlink(file); return send(200, 'ok'); }
      if (q.method === 'PUT') { let b = ''; for await (const c of q) { b += c; if (b.length > 2e7) return send(413, 'Too large'); } JSON.parse(b); await fs.writeFile(file + '.tmp', b); await fs.rename(file + '.tmp', file); return send(200, 'ok'); }
      return send(405, 'Not allowed');
    }
    const rel = path.normalize(u === '/' ? 'index.html' : u.slice(1)); if (!OPEN.includes(rel.split(path.sep)[0])) return send(404, 'Not found');
    send(200, await fs.readFile(path.join(ROOT, rel)), TYPES[path.extname(rel)] ?? 'application/octet-stream');
  } catch (e) { send(e.code === 'ENOENT' ? 404 : 500, e.code === 'ENOENT' ? 'Not found' : 'Server error'); }
}).on('error', e => { if (e.code === 'EADDRINUSE') { console.log('Circuit Builder is already running.'); open(); setTimeout(() => process.exit(), 1500); } else throw e; })
  .listen(PORT, '127.0.0.1', () => { console.log(`Circuit Builder is running at http://localhost:${PORT}\nClose this window to stop it.`); open(); });
function open() { if (process.argv.includes('--open')) spawn('cmd', ['/c', 'start', '', `http://localhost:${PORT}`], { stdio: 'ignore' }); }
