import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { inspect } from 'node:util';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../server/app.js';
import { loadConfig } from '../server/lib/config.js';

// Runs `fn` while capturing what the server writes with console.error, the way the console would print it.
async function captureErrors(fn) {
  const lines = [];
  const original = console.error;
  console.error = (...args) => lines.push(args.map((a) => (typeof a === 'string' ? a : inspect(a, { depth: 4 }))).join(' '));
  try { await fn(); } finally { console.error = original; }
  return lines.join('\n');
}

async function boot(mailer) {
  const config = loadConfig({ NODE_ENV: 'test', MAIL_DRIVER: 'memory', SERVER_SECRET: 's'.repeat(40), DEV_INBOX: '1' });
  const app = createApp(config, { dbFile: ':memory:', scrypt: { N: 1024, r: 8, p: 1 }, mailer });
  const server = http.createServer(app.handler);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (path, body) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' }, body: JSON.stringify(body) });
  return { base, post, close: () => { server.close(); server.closeAllConnections(); app.close(); } };
}

test('a failing mail provider never puts the address in the logs', async () => {
  const mailer = { inbox: [], send: async ({ to }) => { throw new Error(`provider refused ${to}`); } };
  const s = await boot(mailer);
  try {
    let status;
    const logged = await captureErrors(async () => { status = (await s.post('/api/v1/auth/request', { email: 'ada@example.com' })).status; });
    assert.equal(status, 502);
    assert.ok(logged.length > 0, 'the failure is still logged');
    assert.doesNotMatch(logged, /ada@example\.com/);
  } finally { s.close(); }
});

test('an unexpected error in a handler never puts personal data in the logs', async () => {
  const mailer = { send: async () => {} };
  Object.defineProperty(mailer, 'inbox', { get() { throw new Error('boom for grace@example.com code 123456'); } });
  const s = await boot(mailer);
  try {
    let status;
    const logged = await captureErrors(async () => { status = (await fetch(s.base + '/api/dev/inbox')).status; });
    assert.equal(status, 500);
    assert.ok(logged.length > 0, 'the failure is still logged');
    assert.doesNotMatch(logged, /grace@example\.com|123456/);
  } finally { s.close(); }
});

test('server code writes errors only through server/lib/log.js', () => {
  const root = fileURLToPath(new URL('../server/', import.meta.url));
  const offenders = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (p.endsWith('.js') && !p.endsWith(join('lib', 'log.js'))) {
        readFileSync(p, 'utf8').split('\n').forEach((line, i) => {
          if (/console\.(error|warn)\(/.test(line)) offenders.push(`${p.slice(root.length)}:${i + 1}`);
        });
      }
    }
  };
  walk(root);
  assert.deepEqual(offenders, [], 'use logError from server/lib/log.js instead');
});

test('scrub hides emails, long tokens and six-digit codes but keeps ordinary text', async () => {
  const { scrub, logError } = await import('../server/lib/log.js');
  assert.equal(scrub('to ada@example.com failed'), 'to [email] failed');
  assert.equal(scrub('code 123456 sent'), 'code [code] sent');
  assert.equal(scrub(`session ${'a'.repeat(43)} ended`), 'session [token] ended');
  assert.equal(scrub('Mail provider answered 502'), 'Mail provider answered 502');
  const out = [];
  logError('x', new Error('bad ada@example.com'), (l) => out.push(l));
  assert.match(out[0], /^\[x\] Error: bad \[email\]/);
});
