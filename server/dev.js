// Zero-dependency static dev server with SPA fallback. Seed of the real server (milestone 3).
// Usage: node server/dev.js   (PORT=8080, HOST=127.0.0.1 by default; HOST=0.0.0.0 to test from another device)
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// ROOT=dist serves the built, stamped app (service worker active) instead of web/.
const root = resolve(process.env.ROOT ? process.cwd() + '/' + process.env.ROOT : fileURLToPath(new URL('../web/', import.meta.url)));
const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.HOST || '127.0.0.1';
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.txt': 'text/plain; charset=utf-8',
};

async function send(res, file) {
  const body = await readFile(file);
  res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/api/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: true }));
    }
    const rel = normalize(decodeURIComponent(url.pathname)).replace(/^[/\\]+/, '');
    const file = resolve(join(root, rel || 'index.html'));
    if (file !== root && !file.startsWith(root + sep)) {
      res.writeHead(403);
      return res.end('Forbidden');
    }
    const info = await stat(file).catch(() => null);
    if (info && info.isFile()) return await send(res, file);
    if (url.pathname === '/version.json') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ build: 'dev' })); // dev has no stamped build
    }
    if (extname(rel)) {
      res.writeHead(404);
      return res.end('Not found'); // a missing asset is a real 404
    }
    return await send(res, join(root, 'index.html')); // an app route: serve the shell
  } catch {
    res.writeHead(500);
    res.end('Server error');
  }
});

server.listen(PORT, HOST, () => console.log(`Skillink dev server: http://${HOST}:${PORT}`));
