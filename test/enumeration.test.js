import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../server/app.js';
import { loadConfig } from '../server/lib/config.js';

test('asking for a code gives the same answer for a known and an unknown email', async () => {
  const config = loadConfig({ NODE_ENV: 'test', MAIL_DRIVER: 'memory', SERVER_SECRET: 's'.repeat(40) });
  const app = createApp(config, { dbFile: ':memory:', scrypt: { N: 1024, r: 8, p: 1 } });
  const server = http.createServer(app.handler);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const ask = async (email) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/v1/auth/request`, { method: 'POST', headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' }, body: JSON.stringify({ email, door: 'recruiter' }) });
    return { status: res.status, body: await res.json() };
  };
  try {
    app.db.prepare("INSERT INTO users (id, email, created_at, last_seen_at, role) VALUES ('u1', 'known@example.com', 1, 1, 'recruiter')").run();
    const known = await ask('known@example.com');
    const unknown = await ask('nobody@example.com');
    assert.deepEqual(known, unknown);
    assert.equal(app.mailer.inbox.length, 2, 'a code is emailed either way');
  } finally { server.close(); server.closeAllConnections(); app.close(); }
});
