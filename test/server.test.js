import { generateSigningKey } from '../server/lib/jws.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../server/app.js';
import { loadConfig } from '../server/lib/config.js';
import { createMailer } from '../server/lib/mail.js';
import { deviceLabel, hashPassword, normalizeEmail, passwordProblem } from '../server/lib/auth.js';

async function boot(env = {}, options = {}) {
  let t = 1_700_000_000_000;
  const config = loadConfig({ NODE_ENV: 'test', MAIL_DRIVER: 'memory', SERVER_SECRET: 's'.repeat(40), DEV_INBOX: '1', ...env });
  const scrypt = options.scrypt === 'default' ? undefined : (options.scrypt || { N: 1024, r: 8, p: 1 });
  const app = createApp(config, { now: () => t, dbFile: ':memory:', scrypt });
  const server = http.createServer(app.handler);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const client = () => {
    let cookie = '';
    return {
      get cookie() { return cookie; },
      async call(method, path, body, headers = {}) {
        const res = await fetch(base + path, {
          method,
          headers: { 'sec-fetch-site': 'same-origin', ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...headers },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
        const set = res.headers.get('set-cookie');
        if (set) {
          const pair = set.split(';')[0];
          cookie = pair.endsWith('=') ? '' : pair;
        }
        const text = await res.text();
        let data = null;
        try { data = JSON.parse(text); } catch { /* not JSON */ }
        return { status: res.status, data, headers: res.headers, text };
      },
    };
  };
  const lastCode = () => app.mailer.inbox.at(-1).subject.match(/\d{6}/)[0];
  async function signIn(c, email = 'ada@example.com') {
    await c.call('POST', '/api/v1/auth/request', { email });
    return c.call('POST', '/api/v1/auth/verify', { email, code: lastCode() });
  }
  return {
    app, base, client, lastCode, signIn, advance: (ms) => { t += ms; },
    close: () => { server.close(); server.closeAllConnections(); app.close(); },
  };
}

test('sign in with an email code, then stay signed in', async () => {
  const s = await boot();
  try {
    const c = s.client();
    assert.equal((await c.call('GET', '/api/v1/me')).data.user, null, 'a guest is a normal answer');
    const res = await s.signIn(c);
    assert.equal(res.status, 200);
    assert.equal(res.data.isNew, true);
    assert.match(res.headers.get('set-cookie'), /HttpOnly; SameSite=Lax/);
    const me = await c.call('GET', '/api/v1/me');
    assert.equal(me.data.user.email, 'ada@example.com');
    const again = await s.signIn(s.client());
    assert.equal(again.data.isNew, false, 'the second sign-in finds the same account');
  } finally { s.close(); }
});

test('the code email carries the code in the subject and expires', async () => {
  const s = await boot();
  try {
    const c = s.client();
    await c.call('POST', '/api/v1/auth/request', { email: 'a@b.co' });
    assert.match(s.app.mailer.inbox[0].subject, /^Your Skillink code: \d{6}$/);
    s.advance(10 * 60 * 1000 + 1000);
    const res = await c.call('POST', '/api/v1/auth/verify', { email: 'a@b.co', code: s.lastCode() });
    assert.equal(res.status, 410);
    assert.equal(res.data.error.code, 'expired');
  } finally { s.close(); }
});

test('five wrong codes burn the code', async () => {
  const s = await boot();
  try {
    const c = s.client();
    await c.call('POST', '/api/v1/auth/request', { email: 'a@b.co' });
    const real = s.lastCode();
    const wrong = real === '111111' ? '222222' : '111111';
    let last;
    for (let i = 0; i < 5; i++) last = await c.call('POST', '/api/v1/auth/verify', { email: 'a@b.co', code: wrong });
    assert.equal(last.data.error.attemptsLeft, 0);
    const good = await c.call('POST', '/api/v1/auth/verify', { email: 'a@b.co', code: real });
    assert.equal(good.status, 410, 'even the right code no longer works');
  } finally { s.close(); }
});

test('asking again too soon is a cooldown, and too often is rate limited', async () => {
  const s = await boot();
  try {
    const c = s.client();
    assert.equal((await c.call('POST', '/api/v1/auth/request', { email: 'a@b.co' })).status, 200);
    const soon = await c.call('POST', '/api/v1/auth/request', { email: 'a@b.co' });
    assert.equal(soon.status, 429);
    assert.equal(soon.data.error.code, 'cooldown');
    for (let i = 0; i < 4; i++) {
      s.advance(31_000);
      assert.equal((await c.call('POST', '/api/v1/auth/request', { email: 'a@b.co' })).status, 200);
    }
    s.advance(31_000);
    const sixth = await c.call('POST', '/api/v1/auth/request', { email: 'a@b.co' });
    assert.equal(sixth.data.error.code, 'rate_limited');
  } finally { s.close(); }
});

test('the answer does not reveal whether an account exists', async () => {
  const s = await boot();
  try {
    await s.signIn(s.client(), 'known@example.com');
    const known = await s.client().call('POST', '/api/v1/auth/request', { email: 'known@example.com' });
    const fresh = await s.client().call('POST', '/api/v1/auth/request', { email: 'fresh@example.com' });
    assert.deepEqual(known.data, fresh.data);
  } finally { s.close(); }
});

test('rejects bad emails and malformed codes', async () => {
  const s = await boot();
  try {
    const c = s.client();
    assert.equal((await c.call('POST', '/api/v1/auth/request', { email: 'nope' })).data.error.code, 'invalid_email');
    assert.equal((await c.call('POST', '/api/v1/auth/verify', { email: 'a@b.co', code: '12' })).data.error.code, 'invalid_code');
    assert.equal((await c.call('POST', '/api/v1/auth/request', 'x')).status, 400);
  } finally { s.close(); }
});

test('logout, device list and revoking another device', async () => {
  const s = await boot();
  try {
    const phone = s.client();
    const laptop = s.client();
    await s.signIn(phone);
    s.advance(31_000);
    await s.signIn(laptop);
    const list = await phone.call('GET', '/api/v1/sessions');
    assert.equal(list.data.sessions.length, 2);
    const other = list.data.sessions.find((x) => !x.current);
    assert.equal((await phone.call('DELETE', '/api/v1/sessions/' + other.id)).status, 200);
    assert.equal((await laptop.call('GET', '/api/v1/me')).data.user, null, 'the revoked device is signed out');
    assert.equal((await phone.call('POST', '/api/v1/auth/logout')).status, 200);
    assert.equal((await phone.call('GET', '/api/v1/me')).data.user, null);
  } finally { s.close(); }
});

test('sessions expire after 90 days', async () => {
  const s = await boot();
  try {
    const c = s.client();
    await s.signIn(c);
    s.advance(91 * 24 * 60 * 60 * 1000);
    assert.equal((await c.call('GET', '/api/v1/me')).data.user, null);
  } finally { s.close(); }
});

test('sync needs sign-in, validates items and is safe to retry', async () => {
  const s = await boot();
  try {
    const c = s.client();
    const item = { id: 'r1', type: 'practice_result', payload: { examId: 'rl-circuit', score: 3, total: 3 }, at: 1 };
    assert.equal((await c.call('POST', '/api/v1/sync', { items: [item] })).status, 401);
    await s.signIn(c);
    const bad = { id: 'x1', type: 'unknown', payload: {}, at: 1 };
    const first = await c.call('POST', '/api/v1/sync', { items: [item, bad] });
    assert.deepEqual(first.data, { accepted: ['r1'], rejected: ['x1'] });
    const second = await c.call('POST', '/api/v1/sync', { items: [item] });
    assert.deepEqual(second.data.accepted, ['r1']);
    assert.equal(s.app.db.prepare('SELECT count(*) AS n FROM sync_items').get().n, 1);
  } finally { s.close(); }
});

test('deleting my data removes the account, sessions and synced items', async () => {
  const s = await boot();
  try {
    const c = s.client();
    await s.signIn(c);
    await c.call('POST', '/api/v1/sync', { items: [{ id: 'r1', type: 'practice_result', payload: { examId: 'a', score: 1, total: 2 }, at: 1 }] });
    assert.equal((await c.call('DELETE', '/api/v1/me')).status, 200);
    for (const table of ['users', 'sessions', 'sync_items']) {
      assert.equal(s.app.db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n, 0, table);
    }
    assert.equal((await c.call('GET', '/api/v1/me')).data.user, null);
  } finally { s.close(); }
});

test('profile updates are validated', async () => {
  const s = await boot();
  try {
    const c = s.client();
    await s.signIn(c);
    const ok = await c.call('PATCH', '/api/v1/me', { profile: { name: ' Ada ', institution: 'FUTA', level: '300L' } });
    assert.deepEqual(ok.data.user.profile, { name: 'Ada', institution: 'FUTA', level: '300L' });
    assert.equal((await c.call('PATCH', '/api/v1/me', { profile: { level: '999L' } })).status, 400);
    assert.equal((await c.call('PATCH', '/api/v1/me', { profile: { name: 'x'.repeat(101) } })).status, 400);
    assert.equal((await c.call('GET', '/api/v1/me')).data.user.profile.name, 'Ada');
  } finally { s.close(); }
});

test('cross-site writes are refused', async () => {
  const s = await boot();
  try {
    const res = await s.client().call('POST', '/api/v1/auth/request', { email: 'a@b.co' }, { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' });
    assert.equal(res.status, 403);
    assert.equal(s.app.mailer.inbox.length, 0);
  } finally { s.close(); }
});

test('serves the app shell for routes, 404s missing assets, compresses, and blocks traversal', async () => {
  const s = await boot();
  try {
    const c = s.client();
    const home = await c.call('GET', '/');
    assert.equal(home.status, 200);
    assert.match(home.headers.get('content-type'), /text\/html/);
    assert.match(home.headers.get('content-security-policy'), /default-src 'self'/);
    assert.match((await c.call('GET', '/exams/practice/rl-circuit')).text, /<div id="app">/);
    assert.equal((await c.call('GET', '/js/missing.js')).status, 404);
    assert.equal((await c.call('GET', '/api/nope')).status, 404);
    const raw = (path) => new Promise((resolve) => {
      http.get(s.base + path, { headers: { 'Accept-Encoding': 'gzip' } }, (res) => { res.resume(); res.on('end', () => resolve(res)); });
    });
    assert.equal((await raw('/js/main.js')).headers['content-encoding'], 'gzip');
    assert.notEqual((await raw('/%2e%2e/package.json')).statusCode, 200);
  } finally { s.close(); }
});

test('the Resend driver posts the right request and surfaces failures', async () => {
  const calls = [];
  const config = { mail: { driver: 'resend', resendKey: 'key123', from: 'Skillink <login@example.com>' } };
  const ok = createMailer(config, { fetchImpl: async (url, init) => { calls.push({ url, init }); return { ok: true, status: 200 }; } });
  await ok.send({ to: 'a@b.co', subject: 'Hi', text: 'Body' });
  assert.equal(calls[0].url, 'https://api.resend.com/emails');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer key123');
  assert.deepEqual(JSON.parse(calls[0].init.body), { from: 'Skillink <login@example.com>', to: ['a@b.co'], subject: 'Hi', text: 'Body' });
  const bad = createMailer(config, { fetchImpl: async () => ({ ok: false, status: 403 }) });
  await assert.rejects(() => bad.send({ to: 'a@b.co', subject: 's', text: 't' }), /403/);
});

test('production refuses unsafe settings', () => {
  assert.throws(() => loadConfig({ NODE_ENV: 'production' }), /SERVER_SECRET/);
  const base = { NODE_ENV: 'production', SERVER_SECRET: 'x'.repeat(40) };
  assert.throws(() => loadConfig(base), /mail driver/);
  assert.throws(() => loadConfig({ ...base, RESEND_API_KEY: 'k' }), /MAIL_FROM/);
  assert.throws(() => loadConfig({ ...base, RESEND_API_KEY: 'k', MAIL_FROM: 'a@b.co', DEV_INBOX: '1' }), /DEV_INBOX/);
  const mailed = { ...base, RESEND_API_KEY: 'k', MAIL_FROM: 'a@b.co' };
  assert.throws(() => loadConfig(mailed), /SKILLINK_SIGNING_KEY/, 'a server without a signing key could not issue a badge');
  const SKILLINK_SIGNING_KEY = JSON.stringify(generateSigningKey().privateJwk);
  assert.throws(() => loadConfig({ ...mailed, SKILLINK_SIGNING_KEY, PUBLIC_URL: 'http://skillink.example' }), /PUBLIC_URL/);
  assert.throws(() => loadConfig({ ...mailed, SKILLINK_SIGNING_KEY, PUBLIC_URL: 'https://skillink.example/some/path' }), /PUBLIC_URL/);
  const ok = loadConfig({ ...mailed, SKILLINK_SIGNING_KEY, PUBLIC_URL: 'https://skillink.example/' });
  assert.equal(ok.secureCookies, true);
  assert.equal(ok.publicUrl, 'https://skillink.example');
  assert.equal(loadConfig({ ...mailed, SKILLINK_SIGNING_KEY }).publicUrl, '', 'the address is optional: links are then returned as paths');
});

test('email and device label helpers', () => {
  assert.equal(normalizeEmail('  Ada@Example.COM '), 'ada@example.com');
  assert.equal(normalizeEmail('nope'), null);
  assert.equal(normalizeEmail('a@b'), null);
  assert.equal(deviceLabel('Mozilla/5.0 (Linux; Android 14) AppleWebKit Chrome/130 Mobile Safari/537'), 'Chrome on Android');
  assert.equal(deviceLabel(''), 'Browser on device');
});

const PW = 'correct horse battery';

test('set a password right after a code, then sign in with it', async () => {
  const s = await boot({}, { scrypt: 'default' });
  try {
    const c = s.client();
    await s.signIn(c);
    assert.equal((await c.call('GET', '/api/v1/me')).data.user.hasPassword, false);
    const set = await c.call('POST', '/api/v1/me/password', { password: PW });
    assert.equal(set.status, 200);
    assert.equal(set.data.user.hasPassword, true);
    const stored = s.app.db.prepare('SELECT password_hash FROM users').get().password_hash;
    assert.match(stored, /^scrypt\$32768\$8\$3\$/);
    assert.ok(!stored.includes(PW), 'only a hash is stored');
    const other = s.client();
    const login = await other.call('POST', '/api/v1/auth/login', { email: 'ADA@example.com', password: PW });
    assert.equal(login.status, 200);
    assert.equal(login.data.user.hasPassword, true);
    assert.equal((await other.call('GET', '/api/v1/me')).data.user.email, 'ada@example.com');
    assert.ok(!login.text.includes('scrypt'), 'the hash never leaves the server');
  } finally { s.close(); }
});

test('a wrong password and an unknown email look the same', async () => {
  const s = await boot();
  try {
    const c = s.client();
    await s.signIn(c);
    await c.call('POST', '/api/v1/me/password', { password: PW });
    const wrong = await s.client().call('POST', '/api/v1/auth/login', { email: 'ada@example.com', password: 'not the password' });
    const unknown = await s.client().call('POST', '/api/v1/auth/login', { email: 'nobody@example.com', password: PW });
    const noPassword = await (async () => {
      const d = s.client();
      await s.signIn(d, 'codeonly@example.com');
      return s.client().call('POST', '/api/v1/auth/login', { email: 'codeonly@example.com', password: PW });
    })();
    for (const r of [wrong, unknown, noPassword]) assert.equal(r.status, 401);
    assert.deepEqual(wrong.data, unknown.data);
    assert.deepEqual(wrong.data, noPassword.data);
  } finally { s.close(); }
});

test('password rules: length and the obvious bad choices', () => {
  assert.equal(passwordProblem('short', 'a@b.co'), 'too_short');
  assert.equal(passwordProblem('a1b2c3d4e5f6g7', 'a@b.co'), 'too_short', '14 characters is one short');
  assert.equal(passwordProblem('passwordpassword', 'a@b.co'), 'too_common');
  assert.equal(passwordProblem('aaaaaaaaaaaaaaaa', 'a@b.co'), 'too_common');
  assert.equal(passwordProblem('abcdabcdabcdabcd', 'a@b.co'), 'too_common');
  assert.equal(passwordProblem('1234567890123456', 'a@b.co'), 'too_common');
  assert.equal(passwordProblem('adalovelace.countess', 'adalovelace.countess@example.com'), 'same_as_email');
  assert.equal(passwordProblem('x'.repeat(129), 'a@b.co'), 'too_long');
  assert.equal(passwordProblem(PW, 'a@b.co'), null);
  assert.equal(passwordProblem('pass phrase with spaces', 'a@b.co'), null);
});

test('the server rejects weak passwords and needs a session', async () => {
  const s = await boot();
  try {
    const c = s.client();
    assert.equal((await c.call('POST', '/api/v1/me/password', { password: PW })).status, 401);
    await s.signIn(c);
    const weak = await c.call('POST', '/api/v1/me/password', { password: 'passwordpassword' });
    assert.equal(weak.status, 400);
    assert.equal(weak.data.error.reason, 'too_common');
    assert.equal(s.app.db.prepare('SELECT password_hash FROM users').get().password_hash, null);
  } finally { s.close(); }
});

test('changing a password needs the current one, except right after a code', async () => {
  const s = await boot();
  try {
    const phone = s.client();
    await s.signIn(phone);
    await phone.call('POST', '/api/v1/me/password', { password: PW });
    const laptop = s.client();
    await laptop.call('POST', '/api/v1/auth/login', { email: 'ada@example.com', password: PW });
    const next = 'another long passphrase';
    assert.equal((await laptop.call('POST', '/api/v1/me/password', { password: next })).data.error.code, 'wrong_current_password');
    assert.equal((await laptop.call('POST', '/api/v1/me/password', { password: next, currentPassword: 'wrong' })).status, 403);
    const changed = await laptop.call('POST', '/api/v1/me/password', { password: next, currentPassword: PW });
    assert.equal(changed.status, 200);
    assert.equal((await phone.call('GET', '/api/v1/me')).data.user, null, 'other devices are signed out');
    assert.equal((await s.client().call('POST', '/api/v1/auth/login', { email: 'ada@example.com', password: PW })).status, 401);
    assert.equal((await s.client().call('POST', '/api/v1/auth/login', { email: 'ada@example.com', password: next })).status, 200);

    // Forgot password: a fresh code session may set a new one without the old.
    s.advance(31_000);
    const recovery = s.client();
    await s.signIn(recovery);
    assert.equal((await recovery.call('POST', '/api/v1/me/password', { password: 'brand new passphrase' })).status, 200);
    // ...but not once that session is older than 15 minutes.
    s.advance(16 * 60 * 1000);
    assert.equal((await recovery.call('POST', '/api/v1/me/password', { password: 'yet another passphrase' })).status, 403);
  } finally { s.close(); }
});

test('ten wrong passwords lock sign-in for a while, and success resets the count', async () => {
  const s = await boot();
  try {
    const c = s.client();
    await s.signIn(c);
    await c.call('POST', '/api/v1/me/password', { password: PW });
    const login = (password) => s.client().call('POST', '/api/v1/auth/login', { email: 'ada@example.com', password });
    for (let i = 0; i < 9; i++) assert.equal((await login('nope nope nope')).status, 401);
    assert.equal((await login(PW)).status, 200, 'the tenth try can still succeed, and clears the count');
    for (let i = 0; i < 10; i++) await login('nope nope nope');
    const locked = await login(PW);
    assert.equal(locked.status, 429);
    assert.equal(locked.data.error.code, 'too_many_attempts');
    s.advance(16 * 60 * 1000);
    assert.equal((await login(PW)).status, 200);
  } finally { s.close(); }
});

test('hashes made with older settings are upgraded on the next sign-in', async () => {
  const s = await boot({}, { scrypt: { N: 1024, r: 8, p: 1 } });
  try {
    await s.signIn(s.client());
    s.app.db.prepare('UPDATE users SET password_hash = ?').run(await hashPassword(PW, { N: 512, r: 8, p: 1 }));
    assert.match(s.app.db.prepare('SELECT password_hash FROM users').get().password_hash, /^scrypt\$512\$/);
    assert.equal((await s.client().call('POST', '/api/v1/auth/login', { email: 'ada@example.com', password: PW })).status, 200);
    assert.match(s.app.db.prepare('SELECT password_hash FROM users').get().password_hash, /^scrypt\$1024\$8\$1\$/);
    assert.equal((await s.client().call('POST', '/api/v1/auth/login', { email: 'ada@example.com', password: PW })).status, 200);
  } finally { s.close(); }
});

test('over HTTPS the browser is told to keep to it, and staff are told where to get help', async () => {
  for (const [env, expected] of [[{ SECURE_COOKIES: '1' }, 'max-age=31536000'], [{}, null]]) {
    const s = await boot({ ...env, SUPPORT_EMAIL: 'help@skillink.example' });
    try {
      for (const path of ['/', '/api/health', '/verify/how']) assert.equal((await s.client().call('GET', path)).headers.get('strict-transport-security'), expected, path);
      await s.client().call('POST', '/api/v1/auth/request', { email: 'ada@example.com' });
      assert.match(s.app.mailer.inbox.at(-1).text, /Need help\? Write to help@skillink\.example\./);
    } finally { await s.close(); }
  }
});
