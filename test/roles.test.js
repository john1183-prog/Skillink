import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp, configureServer } from '../server/app.js';
import { loadConfig } from '../server/lib/config.js';
import { createSession, hashPassword, passwordProblem } from '../server/lib/auth.js';

const FAST = { N: 1024, r: 8, p: 1 };
const SITE = { 'sec-fetch-site': 'same-origin' };

async function boot(env = {}, { dbFile = ':memory:', clock = { t: 1_800_000_000_000 } } = {}) {
  const config = loadConfig({ NODE_ENV: 'test', MAIL_DRIVER: 'memory', SERVER_SECRET: 's'.repeat(40), ...env });
  const app = createApp(config, { dbFile, scrypt: FAST, now: () => clock.t });
  const server = http.createServer(app.handler);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, body, { cookie, headers = SITE, raw } = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...headers },
      body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
    });
    const text = await res.text();
    let data = null; try { data = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, data, headers: res.headers };
  };
  const addUser = async (id, role, password) => {
    const hash = password ? await hashPassword(password, FAST) : null;
    app.db.prepare('INSERT INTO users (id, email, created_at, last_seen_at, role, password_hash) VALUES (?, ?, 1, 1, ?, ?)').run(id, `${id}@example.com`, role, hash);
    return `skillink_sid=${createSession({ db: app.db, now: () => clock.t }, id, 'test').token}`;
  };
  const codeFor = async (email, door) => {
    clock.t += 60_000;
    const r = await call('POST', '/api/v1/auth/request', { email, door });
    assert.equal(r.status, 200);
    return app.mailer.inbox.at(-1).subject.match(/\d{6}/)[0];
  };
  return { app, base, call, addUser, codeFor, clock, close: () => { server.close(); server.closeAllConnections(); app.close(); } };
}

test('a new account takes its role from the door; an existing account keeps its role', async () => {
  const s = await boot();
  try {
    let r = await s.call('POST', '/api/v1/auth/verify', { email: 'rec@example.com', code: await s.codeFor('rec@example.com', 'recruiter') });
    assert.equal(r.data.user.role, 'recruiter');
    r = await s.call('POST', '/api/v1/auth/verify', { email: 'stu@example.com', code: await s.codeFor('stu@example.com') });
    assert.equal(r.data.user.role, 'candidate');
    r = await s.call('POST', '/api/v1/auth/verify', { email: 'rec@example.com', code: await s.codeFor('rec@example.com', 'student') });
    assert.equal(r.data.user.role, 'recruiter', 'the wrong door still works and keeps the role');
    assert.equal(r.data.isNew, false);
    const cookie = `skillink_sid=${(await s.call('POST', '/api/v1/auth/verify', { email: 'stu@example.com', code: await s.codeFor('stu@example.com', 'recruiter') })).headers.get('set-cookie').split(';')[0].split('=')[1]}`;
    assert.equal((await s.call('GET', '/api/v1/me', undefined, { cookie })).data.user.role, 'candidate', 'a candidate stays a candidate at the recruiter door');
  } finally { s.close(); }
});

test('staff accounts cannot sign in through the public doors, and the answers look like any failure', async () => {
  const s = await boot();
  try {
    await s.addUser('staff1', 'reviewer', 'a long staff passphrase');
    const login = await s.call('POST', '/api/v1/auth/login', { email: 'staff1@example.com', password: 'a long staff passphrase' });
    assert.equal(login.status, 401);
    assert.equal(login.data.error.code, 'invalid_credentials');
    const verify = await s.call('POST', '/api/v1/auth/verify', { email: 'staff1@example.com', code: await s.codeFor('staff1@example.com', 'student') });
    assert.equal(verify.status, 400);
    assert.equal(verify.data.error.code, 'invalid_code');
  } finally { s.close(); }
});

test('sync is for candidates only', async () => {
  const s = await boot();
  try {
    const cand = await s.addUser('c1', 'candidate');
    const rec = await s.addUser('r1', 'recruiter');
    const rev = await s.addUser('v1', 'reviewer');
    const adm = await s.addUser('a1', 'admin');
    assert.equal((await s.call('POST', '/api/v1/sync', { items: [] }, { cookie: cand })).status, 200);
    for (const cookie of [rec, rev, adm]) {
      const r = await s.call('POST', '/api/v1/sync', { items: [] }, { cookie });
      assert.equal(r.status, 403);
      assert.equal(r.data.error.code, 'forbidden_role');
    }
    assert.equal((await s.call('POST', '/api/v1/sync', { items: [] })).status, 401);
  } finally { s.close(); }
});

test('passwords need 15 or more characters', () => {
  assert.equal(passwordProblem('a1b2c3d4e5f6g7'), 'too_short');
  assert.equal(passwordProblem('correct horse battery'), null);
});

test('a write that names its origin as same-site is the only kind accepted', async () => {
  const s = await boot();
  try {
    const body = { email: 'x@example.com' };
    const none = await s.call('POST', '/api/v1/auth/request', body, { headers: {} });
    assert.equal(none.status, 403); assert.equal(none.data.error.code, 'cross_site');
    assert.equal((await s.call('POST', '/api/v1/auth/request', body, { headers: { origin: 'https://evil.test' } })).status, 403);
    assert.equal((await s.call('POST', '/api/v1/auth/request', body, { headers: { 'sec-fetch-site': 'cross-site' } })).status, 403);
    assert.equal((await s.call('POST', '/api/v1/auth/request', body, { headers: { 'sec-fetch-site': 'same-site' } })).status, 403, 'a sibling subdomain is not us');
    assert.equal((await s.call('POST', '/api/v1/auth/request', { email: 'o@example.com' }, { headers: { origin: s.base } })).status, 200, 'an Origin that matches the host is accepted when there is no Sec-Fetch-Site');
    assert.equal((await s.call('POST', '/api/v1/auth/request', body, { headers: SITE })).status, 200);
  } finally { s.close(); }
});

test('body caps: 4 KB for sign-in, 64 KB for sync', async () => {
  const s = await boot();
  try {
    const big = (n) => JSON.stringify({ email: 'a@example.com', pad: 'x'.repeat(n) });
    assert.equal((await s.call('POST', '/api/v1/auth/request', undefined, { raw: big(5000), headers: { ...SITE, 'content-type': 'application/json' } })).status, 413);
    assert.notEqual((await s.call('POST', '/api/v1/auth/request', undefined, { raw: big(500), headers: { ...SITE, 'content-type': 'application/json' } })).status, 413);
    const cand = await s.addUser('c1', 'candidate');
    const pad = (n) => JSON.stringify({ items: [], pad: 'x'.repeat(n) });
    assert.equal((await s.call('POST', '/api/v1/sync', undefined, { cookie: cand, raw: pad(70_000), headers: { ...SITE, 'content-type': 'application/json' } })).status, 413);
    assert.equal((await s.call('POST', '/api/v1/sync', undefined, { cookie: cand, raw: pad(60_000), headers: { ...SITE, 'content-type': 'application/json' } })).status, 200);
  } finally { s.close(); }
});

test('the extra security headers are sent, and the server has explicit timeouts', async () => {
  const s = await boot();
  try {
    const r = await s.call('GET', '/');
    assert.equal(r.headers.get('cross-origin-opener-policy'), 'same-origin');
    assert.equal(r.headers.get('cross-origin-resource-policy'), 'same-origin');
    assert.match(r.headers.get('permissions-policy'), /camera=\(\)/);
    assert.match(r.headers.get('permissions-policy'), /microphone=\(\)/);
    assert.match(r.headers.get('permissions-policy'), /geolocation=\(\)/);
    const server = http.createServer();
    configureServer(server);
    assert.equal(server.headersTimeout, 10_000);
    assert.equal(server.requestTimeout, 30_000);
    assert.equal(server.keepAliveTimeout, 5_000);
    server.close();
  } finally { s.close(); }
});

test('rate limits survive a restart', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'skillink-rate-'));
  const clock = { t: 1_800_000_000_000 };
  try {
    const file = join(dir, 'app.db');
    const env = { IP_REQUESTS_PER_HOUR: '2' };
    let s = await boot(env, { dbFile: file, clock });
    assert.equal((await s.call('POST', '/api/v1/auth/request', { email: 'a@example.com' })).status, 200);
    assert.equal((await s.call('POST', '/api/v1/auth/request', { email: 'b@example.com' })).status, 200);
    assert.equal((await s.call('POST', '/api/v1/auth/request', { email: 'c@example.com' })).data.error.code, 'rate_limited');
    s.close();
    s = await boot(env, { dbFile: file, clock });
    assert.equal((await s.call('POST', '/api/v1/auth/request', { email: 'd@example.com' })).data.error.code, 'rate_limited', 'still limited after a restart');
    clock.t += 61 * 60_000;
    assert.equal((await s.call('POST', '/api/v1/auth/request', { email: 'e@example.com' })).status, 200, 'and free again after the hour');
    s.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
