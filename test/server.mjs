// Runs the app locally the way Vercel does: static files plus api/room.js. Needs REDIS_URL.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import * as room from '../api/room.js';

const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8' };
const root = new URL('..', import.meta.url);
const port = process.env.PORT ?? 3000;

createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (url.pathname === '/api/room') {
    const chunks = []; for await (const c of req) chunks.push(c);
    const r = await room[req.method](new Request(url, { method: req.method, headers: req.headers, body: req.method === 'POST' ? Buffer.concat(chunks) : undefined }));
    res.writeHead(r.status, Object.fromEntries(r.headers));
    return res.end(await r.text());
  }
  const file = { '/': 'index.html', '/play.js': 'play.js', '/game.js': 'game.js', '/rules.js': 'rules.js', '/qr.js': 'qr.js' }[url.pathname];
  if (!file) return res.writeHead(404).end();
  res.writeHead(200, { 'Content-Type': TYPES[file.split('.').pop()] });
  res.end(await readFile(new URL(file, root)));
}).listen(port, () => console.log(`http://localhost:${port}`));
