import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { openDb } from './lib/db.js';
import { createSqlLimiter } from './lib/rate.js';
import { createMailer } from './lib/mail.js';
import { createApi } from './routes.js';
import { logError } from './lib/log.js';
import { SCRYPT } from './lib/auth.js';
import { expireOverdue } from './content/items.js';
import { closeExpiredAttempts } from './exam/engine.js';
import { openSigner, registerKey } from './credentials/keys.js';
import { issueMissing, reissueCompromised } from './credentials/badges.js';
import { pruneShares } from './credentials/shares.js';
import { pruneChecks } from './checks.js';
import { pruneRecruiting } from './invites.js';
import { pruneOld } from './retention.js';
import { syncIdentity } from './school.js';
import { LEDGER_NAME, fileLedger } from './lib/ledger.js';
import { createPages } from './pages/public.js';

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
const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.json', '.webmanifest', '.svg', '.txt']);
const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
};

// Public documents served from the API's table although they live outside /api/: the signed status list and the public keys.
const PUBLIC_DOCS = new Set(['/status/badges.json', '/.well-known/skillink-keys.json']);

// In development the signing secret lives in .data/dev-secret so codes survive a restart.
function devSecret(config) {
  const file = join(config.dataDir, 'dev-secret');
  try {
    return readFileSync(file, 'utf8').trim();
  } catch {
    mkdirSync(config.dataDir, { recursive: true });
    const secret = randomBytes(32).toString('hex');
    writeFileSync(file, secret, { mode: 0o600 });
    return secret;
  }
}

export function createApp(config, { now = Date.now, dbFile, scrypt = SCRYPT, mailer: injectedMailer } = {}) {
  const db = openDb(dbFile ?? join(config.dataDir, 'skillink.db'));
  const mailer = injectedMailer || createMailer(config);
  const limiter = createSqlLimiter(db, now);
  const opened = openSigner(config, { keep: dbFile === undefined });
  const ctx = { db, secret: config.secret || devSecret(config), now, scrypt, signer: opened.signer };
  registerKey(ctx, opened);
  if (dbFile === undefined) ctx.ledger = fileLedger(join(config.dataDir, LEDGER_NAME), now);
  const api = createApi({ ctx, config, mailer, limiter });
  const pages = createPages({ ctx, config }); // /p, /b, /verify, the information pages and the preview image: plain pages with their own errors
  const squeezed = new Map();

  // The review-by job (E43): once at start and then hourly, move live questions past their date to overdue.
  // Failing must never take the server down, so it only logs.
  const runExpiry = () => { try { expireOverdue(ctx); } catch (err) { logError('expiry', err); } };
  runExpiry();
  const expiryTimer = setInterval(runExpiry, 60 * 60 * 1000);
  expiryTimer.unref();
  // Attempts past their deadline and grace window are closed and marked by the server even if the candidate never comes back,
  // and once at start, so a restart after a crash finishes anything that ran out while the server was down (E54).
  const runClosing = () => { try { closeExpiredAttempts(ctx); } catch (err) { logError('closing', err); } };
  runClosing();
  const closingTimer = setInterval(runClosing, 60 * 1000);
  closingTimer.unref();
  // Badges owed (a signing problem never loses a result, so this catches up) and expired share links removed, at start and hourly.
  const runCredentials = () => { try { reissueCompromised(ctx); issueMissing(ctx); syncIdentity(ctx); pruneShares(ctx); pruneChecks(ctx); pruneRecruiting(ctx); } catch (err) { logError('credentials', err); } };
  runCredentials();
  // Its own job, so a fault here never stops badges being issued, and after them, so nothing owed a badge is removed first.
  const runRetention = () => { try { pruneOld(ctx); ctx.ledger?.prune(); } catch (err) { logError('retention', err); } };
  runRetention();
  const retentionTimer = setInterval(runRetention, 24 * 60 * 60 * 1000);
  retentionTimer.unref();
  const credentialsTimer = setInterval(runCredentials, 60 * 60 * 1000);
  credentialsTimer.unref();

  async function sendFile(req, res, file, info, extra = {}) {
    const ext = extname(file);
    const etag = `W/"${info.size}-${Math.floor(info.mtimeMs)}"`;
    const headers = { 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache', ETag: etag, ...SECURITY_HEADERS, ...extra };
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, headers);
      return res.end();
    }
    let body = await readFile(file);
    if (COMPRESSIBLE.has(ext)) {
      const accept = String(req.headers['accept-encoding'] || '');
      const encoding = /\bbr\b/.test(accept) ? 'br' : /\bgzip\b/.test(accept) ? 'gzip' : null;
      headers.Vary = 'Accept-Encoding';
      if (encoding) {
        const key = `${file}|${encoding}|${etag}`;
        if (!squeezed.has(key)) squeezed.set(key, encoding === 'br' ? brotliCompressSync(body) : gzipSync(body));
        body = squeezed.get(key);
        headers['Content-Encoding'] = encoding;
      }
    }
    headers['Content-Length'] = body.length;
    res.writeHead(200, headers);
    res.end(req.method === 'HEAD' ? undefined : body);
  }

  async function serveStatic(req, res, url) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' });
      return res.end();
    }
    let rel;
    try {
      rel = normalize(decodeURIComponent(url.pathname)).replace(/^[/\\]+/, '');
    } catch {
      res.writeHead(400);
      return res.end('Bad request');
    }
    const root = config.webRoot;
    const file = resolve(join(root, rel || 'index.html'));
    if (file !== root && !file.startsWith(root + sep)) {
      res.writeHead(403);
      return res.end('Forbidden');
    }
    let info = await stat(file).catch(() => null);
    if (info && info.isFile()) return sendFile(req, res, file, info);
    if (url.pathname === '/version.json') {
      res.writeHead(200, { 'Content-Type': TYPES['.json'], 'Cache-Control': 'no-cache' });
      return res.end(JSON.stringify({ build: 'dev' })); // only unbuilt runs lack a stamped version.json
    }
    if (extname(rel)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not found'); // a missing asset is a real 404
    }
    const shell = join(root, 'index.html'); // an app route: serve the shell and let the router take over
    info = await stat(shell).catch(() => null);
    if (!info) {
      res.writeHead(404);
      return res.end('Not found');
    }
    // The hidden staff door asks search engines to leave it out of their listings.
    const hidden = /^\/staff(\/|$)/.test(url.pathname) ? { 'X-Robots-Tag': 'noindex, nofollow' } : {};
    return sendFile(req, res, shell, info, hidden);
  }

  async function handler(req, res) {
    // Production is served over HTTPS only: a browser that has been once never tries plain HTTP again.
    if (config.secureCookies) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    try {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname.startsWith('/api/') || PUBLIC_DOCS.has(url.pathname)) return await api(req, res, url);
      if (pages.match(url.pathname)) return await pages.handle(req, res, url);
      return await serveStatic(req, res, url);
    } catch (err) {
      logError('http', err);
      if (!res.headersSent) res.writeHead(500);
      res.end('Server error');
    }
  }

  return { handler, db, ctx, mailer, routes: [...api.routes, ...pages.routes], close: () => { clearInterval(expiryTimer); clearInterval(closingTimer); clearInterval(credentialsTimer); clearInterval(retentionTimer); db.close(); } };
}

// Explicit timeouts, so a slow or stalled connection cannot hold the server open (E16).
export function configureServer(server) {
  server.headersTimeout = 10_000;
  server.requestTimeout = 30_000;
  server.keepAliveTimeout = 5_000;
  return server;
}
