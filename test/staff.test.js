import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../server/app.js';
import { loadConfig } from '../server/lib/config.js';
import { createSession, hashPassword } from '../server/lib/auth.js';
import { HttpError } from '../server/lib/http.js';
import { staffSession } from '../server/lib/guards.js';

// The hidden staff door (E25): a password step that emails a code, then a code step that starts a session
// marked `via = staff`. Staff endpoints accept only that kind of session.
const FAST = { N: 1024, r: 8, p: 1 };
const SITE = { 'sec-fetch-site': 'same-origin' };
const PASS = 'a long staff passphrase';
const MIN = 60_000;

async function boot(env = {}) {
  const clock = { t: 1_800_000_000_000 };
  const config = loadConfig({ NODE_ENV: 'test', MAIL_DRIVER: 'memory', SERVER_SECRET: 's'.repeat(40), ...env });
  const app = createApp(config, { dbFile: ':memory:', scrypt: FAST, now: () => clock.t });
  const server = http.createServer(app.handler);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, body, { cookie, headers = SITE } = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let data = null; try { data = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, data, headers: res.headers };
  };
  const addUser = async (id, role, password = PASS) => {
    const hash = password ? await hashPassword(password, FAST) : null;
    app.db.prepare('INSERT INTO users (id, email, created_at, last_seen_at, role, password_hash) VALUES (?, ?, 1, 1, ?, ?)').run(id, `${id}@example.com`, role, hash);
    return `${id}@example.com`;
  };
  const lastCode = () => app.mailer.inbox.at(-1).subject.match(/\d{6}/)[0];
  return { app, call, addUser, lastCode, clock, close: () => { server.close(); server.closeAllConnections(); app.close(); } };
}

test('password step: right password for a staff account emails a code and sets no cookie', async () => {
  const s = await boot();
  try {
    const email = await s.addUser('rev1', 'reviewer');
    const r = await s.call('POST', '/api/v1/staff/login', { email, password: PASS });
    assert.equal(r.status, 200);
    assert.deepEqual(r.data, { ok: true, step: 'code' });
    assert.equal(r.headers.get('set-cookie'), null, 'no session until the code step');
    assert.equal(s.app.mailer.inbox.length, 1);
    assert.equal(s.app.mailer.inbox[0].to, email);
    assert.match(s.app.mailer.inbox[0].subject, /staff code: \d{6}/);
  } finally { s.close(); }
});

test('password step: wrong password, unknown email, a non-staff account and an account with no password all look identical and send nothing', async () => {
  const s = await boot();
  try {
    const staff = await s.addUser('rev1', 'reviewer');
    const cand = await s.addUser('cand1', 'candidate');
    const rec = await s.addUser('rec1', 'recruiter');
    const nopw = await s.addUser('rev2', 'admin', null);
    const tries = [
      { email: staff, password: 'not the right passphrase' },
      { email: 'nobody@example.com', password: PASS },
      { email: cand, password: PASS }, // the correct password, but not a staff account
      { email: rec, password: PASS },
      { email: nopw, password: PASS },
      { email: staff, password: '' },
      { email: '', password: PASS },
      { email: staff },
    ];
    let first = null;
    for (const body of tries) {
      const r = await s.call('POST', '/api/v1/staff/login', body);
      assert.equal(r.status, 401, JSON.stringify(body));
      assert.equal(r.data.error.code, 'invalid_credentials');
      first ??= JSON.stringify(r.data);
      assert.equal(JSON.stringify(r.data), first, 'the body never differs');
      assert.equal(r.headers.get('set-cookie'), null);
    }
    assert.equal(s.app.mailer.inbox.length, 0, 'a code is emailed only after a correct staff password');
    assert.equal(s.app.db.prepare('SELECT COUNT(*) AS n FROM staff_codes').get().n, 0);
  } finally { s.close(); }
});

test('code step: refuses without a password step first, with the same answer as a wrong code', async () => {
  const s = await boot();
  try {
    const email = await s.addUser('rev1', 'reviewer');
    const none = await s.call('POST', '/api/v1/staff/verify', { email, code: '123456' });
    const unknown = await s.call('POST', '/api/v1/staff/verify', { email: 'nobody@example.com', code: '123456' });
    await s.call('POST', '/api/v1/staff/login', { email, password: PASS });
    const wrong = await s.call('POST', '/api/v1/staff/verify', { email, code: s.lastCode() === '123456' ? '654321' : '123456' });
    for (const r of [none, unknown, wrong]) {
      assert.equal(r.status, 400);
      assert.equal(r.data.error.code, 'invalid_code');
      assert.equal(r.headers.get('set-cookie'), null);
    }
    assert.deepEqual(none.data, unknown.data);
    assert.deepEqual(none.data, wrong.data, 'nothing in the answer shows whether a password step happened');
  } finally { s.close(); }
});

test('code step: the right code starts a staff session, once', async () => {
  const s = await boot();
  try {
    const email = await s.addUser('adm1', 'admin');
    await s.call('POST', '/api/v1/staff/login', { email, password: PASS });
    const code = s.lastCode();
    const r = await s.call('POST', '/api/v1/staff/verify', { email, code });
    assert.equal(r.status, 200);
    assert.equal(r.data.ok, true);
    assert.equal(r.data.user.role, 'admin');
    const cookie = r.headers.get('set-cookie').split(';')[0];
    assert.match(r.headers.get('set-cookie'), /HttpOnly/i);
    assert.equal(s.app.db.prepare('SELECT via FROM sessions').get().via, 'staff');
    assert.equal((await s.call('GET', '/api/v1/me', undefined, { cookie })).data.user.role, 'admin');
    const again = await s.call('POST', '/api/v1/staff/verify', { email, code });
    assert.equal(again.status, 400, 'a used code is gone');
    assert.equal(again.headers.get('set-cookie'), null);
  } finally { s.close(); }
});

test('a code from a public door cannot be used at /staff/verify, and a staff code cannot be used at a public door', async () => {
  const s = await boot();
  try {
    const email = await s.addUser('rev1', 'reviewer');
    const cand = await s.addUser('cand1', 'candidate');
    // Public codes, for the staff account and for an ordinary one.
    for (const to of [email, cand]) {
      s.clock.t += MIN;
      assert.equal((await s.call('POST', '/api/v1/auth/request', { email: to })).status, 200);
      const r = await s.call('POST', '/api/v1/staff/verify', { email: to, code: s.lastCode() });
      assert.equal(r.status, 400, `public code for ${to}`);
      assert.equal(r.data.error.code, 'invalid_code');
      assert.equal(r.headers.get('set-cookie'), null);
    }
    assert.equal(s.app.db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n, 0);
    // A staff code at the public door.
    s.clock.t += MIN;
    await s.call('POST', '/api/v1/staff/login', { email, password: PASS });
    const staffCode = s.lastCode();
    const pub = await s.call('POST', '/api/v1/auth/verify', { email, code: staffCode });
    assert.equal(pub.status === 400 || pub.status === 410, true);
    assert.equal(pub.headers.get('set-cookie'), null);
    // And the staff code still works at its own door: the public attempt did not burn or confuse it.
    assert.equal((await s.call('POST', '/api/v1/staff/verify', { email, code: staffCode })).status, 200);
  } finally { s.close(); }
});

test('code step: a code dies after 5 wrong tries, even if the right one comes next', async () => {
  const s = await boot();
  try {
    const email = await s.addUser('rev1', 'reviewer');
    await s.call('POST', '/api/v1/staff/login', { email, password: PASS });
    const right = s.lastCode();
    const wrong = right === '000000' ? '000001' : '000000';
    for (let i = 0; i < 5; i += 1) assert.equal((await s.call('POST', '/api/v1/staff/verify', { email, code: wrong })).status, 400);
    const r = await s.call('POST', '/api/v1/staff/verify', { email, code: right });
    assert.equal(r.status, 400);
    assert.equal(r.headers.get('set-cookie'), null);
  } finally { s.close(); }
});

test('code step: a code expires after 10 minutes', async () => {
  const s = await boot();
  try {
    const email = await s.addUser('rev1', 'reviewer');
    await s.call('POST', '/api/v1/staff/login', { email, password: PASS });
    s.clock.t += 10 * MIN + 1000;
    const r = await s.call('POST', '/api/v1/staff/verify', { email, code: s.lastCode() });
    assert.equal(r.status, 400);
    assert.equal(r.data.error.code, 'invalid_code');
  } finally { s.close(); }
});

test('password step: a new password step replaces the code, and asking again too fast is refused with a wait', async () => {
  const s = await boot();
  try {
    const email = await s.addUser('rev1', 'reviewer');
    await s.call('POST', '/api/v1/staff/login', { email, password: PASS });
    const first = s.lastCode();
    const quick = await s.call('POST', '/api/v1/staff/login', { email, password: PASS });
    assert.equal(quick.status, 429);
    assert.equal(quick.data.error.code, 'cooldown');
    assert.equal(s.app.mailer.inbox.length, 1, 'no second email inside the cooldown');
    s.clock.t += MIN;
    await s.call('POST', '/api/v1/staff/login', { email, password: PASS });
    const second = s.lastCode();
    if (second !== first) assert.equal((await s.call('POST', '/api/v1/staff/verify', { email, code: first })).status, 400, 'the old code is replaced');
    assert.equal((await s.call('POST', '/api/v1/staff/verify', { email, code: second })).status, 200);
  } finally { s.close(); }
});

test('password step: five wrong passwords lock that email for 15 minutes, even for the right password', async () => {
  const s = await boot();
  try {
    const email = await s.addUser('rev1', 'reviewer');
    for (let i = 0; i < 5; i += 1) assert.equal((await s.call('POST', '/api/v1/staff/login', { email, password: `wrong ${i}` })).status, 401);
    const locked = await s.call('POST', '/api/v1/staff/login', { email, password: PASS });
    assert.equal(locked.status, 429);
    assert.equal(locked.data.error.code, 'too_many_attempts');
    assert.equal(s.app.mailer.inbox.length, 0);
    s.clock.t += 16 * MIN;
    assert.equal((await s.call('POST', '/api/v1/staff/login', { email, password: PASS })).status, 200);
  } finally { s.close(); }
});

test('password step: the lock counts unknown emails too, so it does not reveal which accounts exist', async () => {
  const s = await boot();
  try {
    for (let i = 0; i < 5; i += 1) await s.call('POST', '/api/v1/staff/login', { email: 'ghost@example.com', password: `wrong ${i}` });
    const r = await s.call('POST', '/api/v1/staff/login', { email: 'ghost@example.com', password: PASS });
    assert.equal(r.status, 429);
    assert.equal(r.data.error.code, 'too_many_attempts');
  } finally { s.close(); }
});

test('staff doors are write-only, same-site, and capped at 4 KB', async () => {
  const s = await boot();
  try {
    const email = await s.addUser('rev1', 'reviewer');
    const cross = await s.call('POST', '/api/v1/staff/login', { email, password: PASS }, { headers: {} });
    assert.equal(cross.status, 403);
    assert.equal(cross.data.error.code, 'cross_site');
    assert.equal((await s.call('GET', '/api/v1/staff/login')).status, 405);
    assert.equal((await s.call('GET', '/api/v1/staff/verify')).status, 405);
    const big = await s.call('POST', '/api/v1/staff/login', { email, password: PASS, pad: 'x'.repeat(5000) });
    assert.equal(big.status, 413);
    assert.equal(s.app.mailer.inbox.length, 0);
  } finally { s.close(); }
});

test('a staff session ends after 12 hours; an ordinary one still lasts 90 days', async () => {
  const s = await boot();
  try {
    const email = await s.addUser('rev1', 'reviewer');
    await s.call('POST', '/api/v1/staff/login', { email, password: PASS });
    const v = await s.call('POST', '/api/v1/staff/verify', { email, code: s.lastCode() });
    const staffCookie = v.headers.get('set-cookie').split(';')[0];
    await s.addUser('cand1', 'candidate');
    const candCookie = `skillink_sid=${createSession({ db: s.app.db, now: () => s.clock.t }, 'cand1', 'test').token}`;
    // Busy all day: a request every 20 minutes keeps it past the 30-minute idle limit (E107), but never past 12 hours.
    for (let i = 0; i < 33; i++) { s.clock.t += 20 * MIN; await s.call('GET', '/api/v1/me', undefined, { cookie: staffCookie }); }
    assert.equal((await s.call('GET', '/api/v1/me', undefined, { cookie: staffCookie })).data.user.role, 'reviewer'); // 11 hours in
    s.clock.t += 20 * MIN; await s.call('GET', '/api/v1/me', undefined, { cookie: staffCookie });
    s.clock.t += 20 * MIN; await s.call('GET', '/api/v1/me', undefined, { cookie: staffCookie });
    s.clock.t += 21 * MIN; // just over 12 hours after sign-in, though it was used 20 minutes ago
    assert.equal((await s.call('GET', '/api/v1/me', undefined, { cookie: staffCookie })).data.user, null);
    assert.equal((await s.call('GET', '/api/v1/me', undefined, { cookie: candCookie })).data.user.role, 'candidate');
  } finally { s.close(); }
});

test('staffSession accepts only a reviewer or admin whose session came through the staff door', () => {
  const mk = (role, via) => ({ via, user: { role } });
  assert.equal(staffSession(mk('reviewer', 'staff')).user.role, 'reviewer');
  assert.equal(staffSession(mk('admin', 'staff'), 'admin').user.role, 'admin');
  const refused = (fn, status, code) => assert.throws(fn, (e) => e instanceof HttpError && e.status === status && e.code === code);
  refused(() => staffSession(null), 401, 'unauthorized');
  refused(() => staffSession(mk('admin', 'code')), 403, 'forbidden_role');
  refused(() => staffSession(mk('admin', 'password')), 403, 'forbidden_role');
  refused(() => staffSession(mk('reviewer', 'code')), 403, 'forbidden_role');
  refused(() => staffSession(mk('candidate', 'staff')), 403, 'forbidden_role');
  refused(() => staffSession(mk('recruiter', 'staff')), 403, 'forbidden_role');
  refused(() => staffSession(mk('reviewer', 'staff'), 'admin'), 403, 'forbidden_role');
});

test('deleting a staff account removes its pending staff code', async () => {
  const s = await boot();
  try {
    const email = await s.addUser('rev1', 'reviewer');
    await s.call('POST', '/api/v1/staff/login', { email, password: PASS });
    assert.equal(s.app.db.prepare('SELECT COUNT(*) AS n FROM staff_codes').get().n, 1);
    s.app.db.prepare('DELETE FROM users WHERE id = ?').run('rev1');
    assert.equal(s.app.db.prepare('SELECT COUNT(*) AS n FROM staff_codes').get().n, 0);
  } finally { s.close(); }
});

test('a successful staff sign-in is written to the audit log with ids only, and a failed one writes nothing', async () => {
  const s = await boot();
  try {
    const email = await s.addUser('adm1', 'admin');
    await s.call('POST', '/api/v1/staff/login', { email: 'ghost@example.com', password: PASS });
    await s.call('POST', '/api/v1/staff/login', { email, password: 'wrong wrong wrong' });
    await s.call('POST', '/api/v1/staff/verify', { email, code: '123456' });
    assert.equal(s.app.db.prepare('SELECT COUNT(*) AS n FROM audit_log').get().n, 0, 'attackers cannot fill the log');
    await s.call('POST', '/api/v1/staff/login', { email, password: PASS });
    await s.call('POST', '/api/v1/staff/verify', { email, code: s.lastCode() });
    const rows = s.app.db.prepare('SELECT * FROM audit_log').all();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].action, 'staff.sign_in');
    assert.equal(rows[0].actor_id, 'adm1');
    assert.equal(rows[0].actor_role, 'admin');
    assert.equal(JSON.stringify(rows[0]).includes('@'), false, 'no email in the log');
  } finally { s.close(); }
});

test('the hidden door asks search engines not to list it, and the shell elsewhere does not', async () => {
  const s = await boot();
  try {
    for (const path of ['/staff', '/staff/home']) {
      const r = await s.call('GET', path);
      assert.equal(r.status, 200);
      assert.match(r.headers.get('x-robots-tag'), /noindex/);
    }
    assert.equal((await s.call('GET', '/')).headers.get('x-robots-tag'), null);
    assert.equal((await s.call('GET', '/staffing')).headers.get('x-robots-tag'), null, 'only /staff and below');
  } finally { s.close(); }
});
