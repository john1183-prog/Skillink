// Regressions from the 27 December 2026 audit (server side).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { boot, DAY } from './helpers/exam.js';
import { ready, attempt, badgeOf, SKILL } from './helpers/credentials.js';
import { backup, parseKey, restore } from '../server/backup.js';
import { revokeBadge } from '../server/credentials/badges.js';
import { createSession, hashPassword, normalizeEmail } from '../server/lib/auth.js';
import { openDb } from '../server/lib/db.js';
import { fileLedger, readLedger } from '../server/lib/ledger.js';

const FAST = { N: 1024, r: 8, p: 1 };
const PASSWORD = 'a long enough password';
const rows = (s, sql, ...p) => s.app.db.prepare(sql).all(...p);
const setPassword = async (s, id) => s.app.db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(await hashPassword(PASSWORD, FAST), id);
const many = (n, fn) => Promise.all(Array.from({ length: n }, (_, i) => fn(i)));
const count = (list, status) => list.filter((r) => r.status === status).length;

test('wrong passwords sent all at once get no more tries than one at a time', async () => {
  const s = await boot();
  try {
    s.user('ann'); await setPassword(s, 'ann');
    s.user('adm', 'admin'); await setPassword(s, 'adm');
    const login = (email, password) => s.call('POST', '/api/v1/auth/login', { body: { email, password } });
    const student = await many(30, () => login('ann@example.com', 'not the password at all'));
    assert.deepEqual([count(student, 401), count(student, 429)], [10, 20]);
    assert.equal((await login('ann@example.com', PASSWORD)).status, 429, 'locked until the window passes');
    const staff = await many(20, () => s.call('POST', '/api/v1/staff/login', { body: { email: 'adm@example.com', password: 'not the password at all' } }));
    assert.deepEqual([count(staff, 401), count(staff, 429)], [5, 15]);
    const cookie = `skillink_sid=${createSession(s.ctx, 'ann', 'test', 'password').token}`;
    const change = await many(20, () => s.call('POST', '/api/v1/me/password', { cookie, body: { password: 'another long password', currentPassword: 'wrong one' } }));
    assert.deepEqual([count(change, 403), count(change, 429)], [10, 10]);
  } finally { s.close(); }
});

test('a right password hands its try back, so normal sign-ins never use up the allowance', async () => {
  const s = await boot({ env: { IP_LOGIN_FAILURES_PER_15_MIN: '3' } });
  try {
    s.user('ann'); await setPassword(s, 'ann');
    for (let i = 0; i < 6; i++) assert.equal((await s.call('POST', '/api/v1/auth/login', { body: { email: 'ann@example.com', password: PASSWORD } })).status, 200);
  } finally { s.close(); }
});

test('a restore repeats a password change, an ended listing and a block made from an invitation', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sk-fix-'));
  const s = await ready(SKILL);
  try {
    const list = join(dir, 'withdrawals.jsonl');
    s.ctx.ledger = fileLedger(list, () => s.clock.t);
    const cookie = s.user('ann'); await setPassword(s, 'ann');
    await attempt(s, cookie, 10);
    s.user('rec', 'recruiter');
    s.app.db.prepare("INSERT INTO employers (id, state, owner_id, name, website, hiring_for, role_title, created_at, updated_at) VALUES ('emp', 'approved', 'rec', 'Acme', 'https://acme.example', 'x', 'y', 1, 1)").run();
    s.app.db.prepare("INSERT INTO invites (id, employer_id, candidate_id, role_title, message, reply_to, state, sent_at) VALUES ('inv', 'emp', 'ann', 'Clerk', '', 'hr@acme.example', 'sent', 1)").run();
    const admin = s.user('adm', 'admin');
    const job = await s.call('POST', '/api/v1/staff/jobs', { cookie: admin, body: { title: 'Clerk', company: 'Acme', applyUrl: 'https://acme.example/apply', requiredSkillIds: [SKILL], expiresAt: new Date(s.clock.t + 30 * DAY).toISOString().slice(0, 10) } });
    assert.equal(job.status, 201, job.text);
    // A password changed before the backup is already in it, and must be left alone.
    const bea = s.user('bea'); await setPassword(s, 'bea');
    const pre = await s.call('POST', '/api/v1/me/password', { cookie: bea, body: { password: 'changed before the backup', currentPassword: PASSWORD } }); assert.equal(pre.status, 200, pre.text);
    s.clock.t += 3_600_000;
    s.app.db.prepare('VACUUM INTO ?').run(join(dir, 'live.db'));
    const file = backup({ dbFile: join(dir, 'live.db'), outDir: join(dir, 'out'), key: parseKey(Buffer.alloc(32, 7).toString('base64')), now: () => s.clock.t });

    s.clock.t += 1000;
    const changed = await s.call('POST', '/api/v1/me/password', { cookie, body: { password: 'a different long password', currentPassword: PASSWORD } });
    assert.equal(changed.status, 200, changed.text);
    assert.equal((await s.call('POST', '/api/v1/invites/inv/block', { cookie })).status, 200);
    assert.equal((await s.call('POST', `/api/v1/staff/jobs/${job.json.job.id}/expire`, { cookie: s.user('adm', 'admin') })).status, 200);
    assert.deepEqual(readLedger(list).map((e) => e.kind).sort(), ['block', 'job', 'password', 'password']);

    const dataDir = join(dir, 'new');
    restore({ backupFile: file, key: parseKey(Buffer.alloc(32, 7).toString('base64')), dataDir, entries: readLedger(list), now: () => s.clock.t });
    const db = openDb(join(dataDir, 'skillink.db'));
    try {
      const one = (sql) => db.prepare(sql).get();
      assert.equal(one("SELECT password_hash FROM users WHERE id = 'ann'").password_hash, null, 'the old password does not come back');
      assert.ok(one("SELECT password_hash FROM users WHERE id = 'bea'").password_hash, 'a password the backup already holds is kept');
      assert.ok(one("SELECT 1 x FROM employer_blocks WHERE candidate_id = 'ann' AND employer_id = 'emp'"), 'the block holds');
      assert.ok(one('SELECT expires_at FROM jobs').expires_at <= s.clock.t, 'the ended listing stays ended');
    } finally { db.close(); }
  } finally { s.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('a check that hid the name keeps it hidden in the list of recent checks', async () => {
  const s = await ready(SKILL);
  try {
    s.user('ann'); s.app.db.prepare('UPDATE users SET profile = ? WHERE id = ?').run(JSON.stringify({ name: 'Ada Obi' }), 'ann');
    await attempt(s, s.user('ann'), 10);
    const badge = badgeOf(s, 'ann');
    revokeBadge(s.ctx, { badgeId: badge.id, actor: { id: 'rev1', role: 'admin' }, reason: 'Test.' });
    const rec = s.user('rec', 'recruiter');
    const r = await s.call('POST', '/api/v1/employer/checks', { cookie: rec, body: { input: `skillink.example/b/${badge.id}` } });
    assert.equal(r.status, 200, `a link without https:// is accepted: ${r.text}`);
    assert.equal(r.json.passport.name, null);
    const list = (await s.call('GET', '/api/v1/employer/checks', { cookie: rec })).json.items;
    assert.deepEqual(list.map((i) => i.candidateName), [null]);
  } finally { s.close(); }
});

test('sync stores only the fields it knows', async () => {
  const s = await boot();
  try {
    const cookie = s.user('ann');
    const r = await s.call('POST', '/api/v1/sync', { cookie, body: { items: [{ id: 'a', type: 'practice_result', at: 5, payload: { examId: 'sql-basics', score: 4, total: 5, filler: 'x'.repeat(1000) } }, { id: 'b', type: 'toString', at: 5, payload: {} }] } });
    assert.deepEqual([r.json.accepted, r.json.rejected], [['a'], ['b']], r.text);
    assert.equal(rows(s, 'SELECT payload FROM sync_items')[0].payload, '{"examId":"sql-basics","score":4,"total":5}');
  } finally { s.close(); }
});

test('one account cannot write without limit, but exam answers and signing out never wait', async () => {
  const s = await boot({ env: { WRITES_PER_USER_PER_10_MIN: '3' } });
  try {
    const cookie = s.user('ann');
    const patch = () => s.call('PATCH', '/api/v1/me', { cookie, body: { profile: { name: 'Ada' } } });
    for (let i = 0; i < 3; i++) assert.equal((await patch()).status, 200);
    assert.equal((await patch()).json.error.code, 'rate_limited');
    assert.equal((await s.call('PUT', '/api/v1/attempts/nope/answers', { cookie, body: { answers: [] } })).status === 429, false);
    assert.equal((await s.call('POST', '/api/v1/auth/logout', { cookie })).status, 200);
  } finally { s.close(); }
});

test('the browser cookie is renewed with the session, not only the server record', async () => {
  const s = await boot();
  try {
    const cookie = s.user('ann');
    const me = () => fetch(`${s.base}/api/v1/me`, { headers: { cookie } });
    assert.equal((await me()).headers.get('set-cookie'), null);
    s.clock.t += 2 * DAY;
    assert.match((await me()).headers.get('set-cookie'), /^skillink_sid=[\w-]{43}; .*Max-Age=7776000/);
  } finally { s.close(); }
});

test('a broken cookie or address is not a server error', async () => {
  const s = await boot();
  try {
    const r = await fetch(`${s.base}/api/v1/me`, { headers: { cookie: 'theme=%E0%A4%A; skillink_sid=none' } });
    assert.equal(r.status, 200);
    assert.equal((await s.call('GET', '/api/v1/badges/%E0%A4%A')).status, 404);
  } finally { s.close(); }
});

test('only one plain address per mailbox is accepted', () => {
  for (const ok of ['ann@example.com', 'a.b+c@uni.edu.ng', "o'neil@example.co.uk", 'ann@bücher.example']) assert.equal(normalizeEmail(ok), ok, ok);
  for (const no of ['<ann@example.com>', '"ann"@example.com', 'ann@example.com.', 'ann@example..com', 'a,b@example.com', 'ann@example.com;x', 'Ann <ann@example.com>', 'ann@[127.0.0.1]']) assert.equal(normalizeEmail(no), null, no);
});
