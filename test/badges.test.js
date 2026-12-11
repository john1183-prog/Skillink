import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { DAY, MIN, answersFor, seedBank } from './helpers/exam.js';
import { SKILL, attempt, badgesOf, ready, staff } from './helpers/credentials.js';
import { closeExpiredAttempts, decideContest, decideHold } from '../server/exam/engine.js';
import { BADGE_POLICY, issueForAttempt, issueMissing, revokeBadge, statusList } from '../server/credentials/badges.js';
import { keySet, keysDocument, registerKey } from '../server/credentials/keys.js';
import { STATUS_TYP, generateSigningKey, loadSigner, sign, verify, verifyBadge } from '../server/lib/jws.js';
import { deleteUser } from '../server/lib/auth.js';

const decode = (jws) => JSON.parse(Buffer.from(jws.split('.')[1], 'base64url').toString());
const verdict = (s, jws) => { const r = verifyBadge(jws, keySet(s.ctx), { now: s.clock.t, statusList: statusList(s.ctx).token }); return r.ok ? 'ok' : r.reason; };

test('a pass becomes one signed badge, the result names it, and the token holds nothing about the person', async () => {
  const s = await ready();
  try {
    const me = s.user('zq81-candidate');
    const { a, r } = await attempt(s, me, 10);
    assert.deepEqual([r.state, r.passed], ['final', true]);
    const [b, ...none] = badgesOf(s);
    assert.equal(none.length, 0);
    assert.equal(r.badgeId, b.id);
    assert.equal(b.attempt_id, a.id);
    assert.deepEqual([b.proof_level, b.identity_level, b.bank_version], ['online_quiz_unsupervised', 'email', s.app.db.prepare('SELECT bank_version FROM attempts WHERE id = ?').get(a.id).bank_version]);
    assert.equal(b.expires_at - b.issued_at, BADGE_POLICY.validDays * DAY);
    assert.equal(verdict(s, b.jws), 'ok');
    assert.ok(!b.jws.includes('zq81') && !JSON.stringify(decode(b.jws)).includes('zq81'), 'no user id in the token');
    assert.ok(!JSON.stringify(decode(b.jws)).includes('example.com'), 'no email in the token');
    assert.match(b.id, /^[A-Za-z0-9_-]{22}$/);
    // Asking again, from the result, from the sweep, or from a second tab, never makes a second badge.
    assert.equal((await s.call('GET', `/api/v1/attempts/${a.id}/result`, { cookie: me })).json.badgeId, b.id);
    assert.equal(issueForAttempt(s.ctx, a.id), b.id);
    assert.equal(issueMissing(s.ctx), 0);
    assert.equal(badgesOf(s).length, 1);
    const log = s.app.db.prepare('SELECT * FROM badge_log').all();
    assert.deepEqual(log.map((l) => [l.event, l.badge_seq, l.badge_id]), [['issued', b.seq, b.id]]);
  } finally { s.close(); }
});

test('no badge for a fail, a hold or an upheld hold; a released hold and an overturned contest are issued', async () => {
  const s = await ready();
  try {
    const fail = await attempt(s, s.user('fay'), 2);
    assert.deepEqual([fail.r.passed, fail.r.badgeId], [false, undefined]);
    const held = async (name) => { const x = await attempt(s, s.user(name), 10, { elapsedMs: 300 }); return { ...x, hold: s.app.db.prepare('SELECT * FROM holds WHERE attempt_id = ?').get(x.a.id) }; };
    const h1 = await held('hal');
    assert.deepEqual([h1.r.state, h1.r.badgeId], ['held', undefined]);
    assert.equal(issueMissing(s.ctx), 0, 'a held attempt is not final');
    const h2 = await held('hugh');
    decideHold(s.ctx, { holdId: h2.hold.id, reviewer: staff, decision: 'uphold', reason: 'Answers came faster than reading time.' });
    assert.equal(issueMissing(s.ctx), 0);
    assert.equal(badgesOf(s).length, 0, 'an upheld hold withholds the badge');
    decideHold(s.ctx, { holdId: h1.hold.id, reviewer: staff, decision: 'release', reason: 'Replied and the timing fits a fast reader.' });
    assert.equal(badgesOf(s).length, 1);
    assert.equal(badgesOf(s)[0].attempt_id, h1.a.id);
    // Contest: 5 right fails; a person overturns it; the badge follows.
    const c = await attempt(s, s.user('cat'), 5);
    assert.equal(c.r.badgeId, undefined);
    const k = (await s.call('POST', `/api/v1/attempts/${c.a.id}/contest`, { cookie: s.user('cat'), body: { note: 'Question 3 looks wrong.' } })).json;
    decideContest(s.ctx, { contestId: k.contestId, reviewer: staff, outcome: 'overturned', reason: 'The question was ambiguous; credit given.' });
    assert.equal(badgesOf(s).length, 2);
    assert.equal((await s.call('GET', `/api/v1/attempts/${c.a.id}/result`, { cookie: s.user('cat') })).json.badgeId, badgesOf(s)[1].id);
  } finally { s.close(); }
});

test('a badge is issued when the server closes an overdue attempt', async () => {
  const s = await ready();
  try {
    const me = s.user('ann');
    const a = (await s.call('POST', '/api/v1/attempts', { cookie: me, body: { skillId: SKILL } })).json.attempt;
    await s.call('PUT', `/api/v1/attempts/${a.id}/answers`, { cookie: me, body: { answers: answersFor(s.app.db, a.id, 10) } });
    s.clock.t += 5 * 60 * MIN;
    assert.equal(closeExpiredAttempts(s.ctx), 1);
    assert.equal(badgesOf(s).length, 1);
  } finally { s.close(); }
});

test('a signing problem never loses a result: the sweep issues the badge when signing works again', async () => {
  const s = await ready();
  try {
    const me = s.user('ann');
    const signer = s.ctx.signer;
    s.ctx.signer = null;
    const { a, r } = await attempt(s, me, 10);
    assert.deepEqual([r.state, r.passed, r.badgeId], ['final', true, undefined]);
    assert.equal(badgesOf(s).length, 0);
    s.ctx.signer = signer;
    const p = (await s.call('GET', '/api/v1/passport', { cookie: me })).json;
    assert.equal(p.skills.length, 1, 'reading the passport catches up');
    assert.equal(badgesOf(s)[0].attempt_id, a.id);
    assert.equal((await s.call('GET', `/api/v1/attempts/${a.id}/result`, { cookie: me })).json.badgeId, p.skills[0].badge.id);
  } finally { s.close(); }
});

test('expiry: valid, expiring in the last 60 days, then expired and no longer verifying', async () => {
  const s = await ready();
  try {
    const me = s.user('ann');
    const { r } = await attempt(s, me, 10);
    const b = badgesOf(s)[0];
    // A session lasts weeks, so after the clock jumps ahead a fresh one is made for the same person.
    const state = async () => (await s.call('GET', '/api/v1/passport', { cookie: s.user('ann') })).json.skills[0];
    assert.deepEqual([(await state()).state, (await state()).badge.status], ['verified', 'valid']);
    s.clock.t = b.expires_at - 59 * DAY;
    assert.deepEqual([(await state()).state, verdict(s, b.jws)], ['expiring', 'ok']);
    s.clock.t = b.expires_at - 1000;
    assert.equal(verdict(s, b.jws), 'ok');
    s.clock.t = b.expires_at;
    assert.deepEqual([(await state()).state, (await state()).badge.status, verdict(s, b.jws)], ['expired', 'expired', 'expired']);
    assert.equal(r.badgeId, b.id);
  } finally { s.close(); }
});

test('renewal: a new pass supersedes the old badge, which stops verifying, and the passport shows the new one', async () => {
  const s = await ready();
  try {
    const me = s.user('ann');
    await attempt(s, me, 10);
    s.clock.t += DAY;
    await attempt(s, me, 10);
    const [old, fresh] = badgesOf(s);
    assert.equal(old.superseded_by, fresh.id);
    assert.equal(fresh.superseded_by, null);
    assert.equal(verdict(s, old.jws), 'revoked');
    assert.equal(verdict(s, fresh.jws), 'ok');
    assert.deepEqual(s.app.db.prepare('SELECT event, badge_id FROM badge_log ORDER BY seq').all().map((l) => l.event), ['issued', 'superseded', 'issued']);
    const p = (await s.call('GET', '/api/v1/passport', { cookie: me })).json;
    assert.deepEqual(p.skills.map((x) => x.badge.id), [fresh.id]);
    assert.equal((await s.call('GET', `/api/v1/badges/${old.id}`, { cookie: me })).json.status, 'superseded');
    assert.equal(fresh.expires_at, fresh.issued_at + BADGE_POLICY.validDays * DAY, 'the new term starts at the new pass');
  } finally { s.close(); }
});

test('a sweep that runs late does not let an older pass supersede a newer one', async () => {
  const s = await ready();
  try {
    const me = s.user('ann');
    const signer = s.ctx.signer;
    s.ctx.signer = null;
    const older = await attempt(s, me, 10); // signing is down: no badge yet for the older pass
    s.ctx.signer = signer;
    s.clock.t += DAY;
    const newer = await attempt(s, me, 10);
    assert.equal(badgesOf(s).length, 1);
    issueMissing(s.ctx);
    const [forNewer, forOlder] = badgesOf(s);
    assert.equal(forNewer.attempt_id, newer.a.id);
    assert.equal(forOlder.attempt_id, older.a.id);
    assert.equal(forOlder.superseded_by, forNewer.id, 'the later pass wins even though its badge was made first');
    assert.equal(forNewer.superseded_by, null);
    assert.deepEqual([verdict(s, forNewer.jws), verdict(s, forOlder.jws)], ['ok', 'revoked']);
  } finally { s.close(); }
});

test('revocation flips verification at once, is logged, needs a reason, cannot be repeated and is not undone by the sweep', async () => {
  const s = await ready();
  try {
    const me = s.user('ann');
    await attempt(s, me, 10);
    const b = badgesOf(s)[0];
    const before = statusList(s.ctx).token;
    assert.throws(() => revokeBadge(s.ctx, { badgeId: b.id, actor: staff, reason: ' ' }), { code: 'reason_required' });
    assert.throws(() => revokeBadge(s.ctx, { badgeId: 'nope', actor: staff, reason: 'cheated' }), { code: 'not_found' });
    assert.deepEqual(revokeBadge(s.ctx, { badgeId: b.id, actor: staff, reason: 'Confirmed answer sharing.' }), { ok: true });
    assert.throws(() => revokeBadge(s.ctx, { badgeId: b.id, actor: staff, reason: 'again' }), { code: 'already_revoked' });
    assert.notEqual(statusList(s.ctx).token, before, 'the list is rebuilt when the log changes');
    assert.equal(verdict(s, b.jws), 'revoked');
    const p = (await s.call('GET', '/api/v1/passport', { cookie: me })).json;
    assert.deepEqual([p.skills[0].state, p.skills[0].badge.status], ['revoked', 'revoked']);
    assert.equal(issueMissing(s.ctx), 0);
    assert.equal(badgesOf(s).length, 1, 'a revoked badge is not issued again');
    assert.deepEqual(s.app.db.prepare("SELECT event, actor_role FROM badge_log WHERE event = 'revoked'").all().map((x) => [x.event, x.actor_role]), [['revoked', 'reviewer']]);
    assert.equal(s.app.db.prepare("SELECT COUNT(*) n FROM audit_log WHERE action = 'badge.revoked'").get().n, 1);
  } finally { s.close(); }
});

test('the issue, renewal and revoke log is insert-only', async () => {
  const s = await ready();
  try {
    await attempt(s, s.user('ann'), 10);
    const db = s.app.db;
    assert.throws(() => db.prepare("UPDATE badge_log SET event = 'revoked'").run(), /insert_only/);
    assert.throws(() => db.prepare("UPDATE badge_log SET reason = 'x' WHERE seq = 1").run(), /insert_only/);
    assert.throws(() => db.prepare('DELETE FROM badge_log').run(), /insert_only/);
    assert.throws(() => db.prepare('DELETE FROM badge_log WHERE seq = 1').run(), /insert_only/);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM badge_log').get().n, 1);
    assert.throws(() => db.prepare("INSERT INTO badge_log (at, badge_seq, badge_id, event, actor_role) VALUES (1, 1, 'x', 'unrevoked', 'system')").run(), /CHECK/);
    // Only a row older than 24 months may ever go.
    db.prepare("INSERT INTO badge_log (at, badge_seq, badge_id, event, actor_role) VALUES (?, 99, 'old', 'issued', 'system')").run(Date.now() - 800 * DAY);
    assert.equal(db.prepare("DELETE FROM badge_log WHERE badge_id = 'old'").run().changes, 1);
  } finally { s.close(); }
});

test('every badge ever issued verifies; superseded and revoked ones fail as revoked; a tampered one fails', async () => {
  const s = await ready(SKILL, 'sql-basics');
  try {
    for (const [name, skills] of [['ann', [SKILL, 'sql-basics']], ['bob', [SKILL]], ['cy', ['sql-basics']]]) {
      for (const k of skills) { await attempt(s, s.user(name), 10, { skill: k }); s.clock.t += 2 * DAY; }
    }
    await attempt(s, s.user('bob'), 10); // a renewal
    revokeBadge(s.ctx, { badgeId: badgesOf(s).find((b) => b.skill_id === 'sql-basics').id, actor: staff, reason: 'Confirmed answer sharing.' });
    const rows = badgesOf(s);
    assert.ok(rows.length >= 5);
    for (const b of rows) {
      const live = b.revoked_at === null && b.superseded_by === null;
      assert.equal(verdict(s, b.jws), live ? 'ok' : 'revoked', `${b.id} ${live ? 'should verify' : 'should not verify'}`);
    }
    const live = rows.find((b) => b.revoked_at === null && b.superseded_by === null);
    const [h, p, sig] = live.jws.split('.');
    const body = decode(live.jws);
    const forge = (over) => `${h}.${Buffer.from(JSON.stringify({ ...body, ...over })).toString('base64url')}.${sig}`;
    assert.equal(verdict(s, forge({ exp: body.exp + 99999 })), 'bad_signature');
    assert.equal(verdict(s, forge({ jti: 'someone-elses' })), 'bad_signature');
    const none = `${Buffer.from(JSON.stringify({ alg: 'none', typ: 'vc+jwt', kid: JSON.parse(Buffer.from(h, 'base64url')).kid })).toString('base64url')}.${p}.`;
    assert.notEqual(verdict(s, none), 'ok');
    const other = generateSigningKey();
    const forged = sign({ ...body, jti: live.id }, loadSigner(other.privateJwk), s.clock.t);
    assert.equal(verdict(s, forged), 'unknown_key', 'a key that is not in our list vouches for nothing');
  } finally { s.close(); }
});

test('the status list is rebuilt when a badge is issued, and reused for at most 20 minutes otherwise', async () => {
  const s = await ready();
  try {
    const l0 = statusList(s.ctx);
    assert.equal(statusList(s.ctx), l0, 'no change: the same list');
    await attempt(s, s.user('ann'), 10);
    const l1 = statusList(s.ctx);
    assert.notEqual(l1.token, l0.token, 'a new badge needs a list that reaches its position');
    assert.equal(verdict(s, badgesOf(s)[0].jws), 'ok');
    s.clock.t += 19 * MIN;
    assert.equal(statusList(s.ctx), l1);
    s.clock.t += 2 * MIN;
    const l2 = statusList(s.ctx);
    assert.notEqual(l2.token, l1.token, 'refreshed, so a verifier always gets a list with most of its hour left');
    assert.equal(verify(l2.token, keySet(s.ctx), { now: s.clock.t, typ: STATUS_TYP }).ok, true);
    assert.ok(l2.expiresAt - s.clock.t >= 59 * MIN);
  } finally { s.close(); }
});

test('deleting an account stops its badges verifying and leaves a log row that names no one', async () => {
  const s = await ready();
  try {
    const me = s.user('gone-user-77');
    await attempt(s, me, 10);
    const b = badgesOf(s)[0];
    deleteUser(s.ctx, 'gone-user-77');
    assert.equal(badgesOf(s).length, 0);
    assert.equal(verdict(s, b.jws), 'revoked', 'a copy of the token, anywhere, now fails');
    const log = s.app.db.prepare('SELECT * FROM badge_log ORDER BY seq').all();
    assert.deepEqual(log.map((l) => l.event), ['issued', 'erased']);
    assert.ok(!JSON.stringify(log).includes('gone-user-77'));
    assert.equal(log[1].reason, 'account_deleted');
  } finally { s.close(); }
});

test('the keys document has public halves only, and a new key retires the old one for anything issued later', async () => {
  const s = await ready();
  try {
    const doc = keysDocument(s.ctx);
    assert.equal(doc.keys.length, 1);
    assert.equal(doc.keys[0].kid, s.ctx.signer.keyId);
    assert.ok(!JSON.stringify(doc).includes('"d"'), 'no private part');
    assert.ok(!('retiredAt' in doc.keys[0]));
    const old = s.ctx.signer;
    const second = generateSigningKey();
    const t0 = s.clock.t;
    const token = sign({ jti: 'x', exp: Math.floor(t0 / 1000) + 99, vc: { credentialStatus: { statusListIndex: 0 } } }, old, t0);
    s.clock.t += 5000;
    registerKey(s.ctx, { signer: loadSigner(second.privateJwk), publicJwk: second.publicJwk });
    const keys = keySet(s.ctx);
    assert.equal(keysDocument(s.ctx).keys.find((k) => k.kid === old.keyId).retiredAt, s.clock.t);
    assert.equal(verify(token, keys, { now: s.clock.t, typ: 'vc+jwt' }).ok, true, 'issued before the retirement: still good');
    s.clock.t += 5000;
    const late = sign({ jti: 'y', exp: Math.floor(s.clock.t / 1000) + 99, vc: {} }, old, s.clock.t);
    assert.equal(verify(late, keys, { now: s.clock.t, typ: 'vc+jwt' }).reason, 'key_window', 'a retired key cannot sign anything new');
    assert.throws(() => registerKey(s.ctx, { signer: old, publicJwk: { kty: 'OKP', crv: 'Ed25519', x: JSON.parse(s.app.db.prepare('SELECT public_key FROM signing_keys WHERE key_id = ?').get(old.keyId).public_key).x } }), /retired/);
  } finally { s.close(); }
});

test('the public documents are served with the right headers, and the private key is nowhere in them', async () => {
  const s = await ready();
  try {
    await attempt(s, s.user('ann'), 10);
    for (const path of ['/.well-known/skillink-keys.json', '/status/badges.json']) {
      const res = await fetch(s.base + path);
      const text = await res.text();
      assert.equal(res.status, 200);
      assert.match(res.headers.get('content-type'), /application\/json/);
      assert.equal(res.headers.get('cache-control'), 'public, max-age=300');
      assert.equal(res.headers.get('access-control-allow-origin'), '*');
      assert.ok(!text.includes(crypto.createHash('sha256').update('x').digest('base64url')));
    }
    const list = (await (await fetch(s.base + '/status/badges.json')).json()).statusList;
    const r = verifyBadge(badgesOf(s)[0].jws, keySet(s.ctx), { now: s.clock.t, statusList: list });
    assert.equal(r.ok, true, 'a verifier needs nothing but these two documents and the token');
    assert.equal((await fetch(s.base + '/status/badges.json', { method: 'POST', headers: { 'sec-fetch-site': 'same-origin' } })).status, 405);
    assert.equal((await fetch(s.base + '/status/badgesXjson')).status, 200, 'unknown paths fall through to the app shell, never to the list');
  } finally { s.close(); }
});

test('passport and badge endpoints are the owner’s alone, and a stranger gets the answer a missing badge gets', async () => {
  const s = await ready();
  try {
    const ann = s.user('ann'); const bob = s.user('bob');
    await attempt(s, ann, 10);
    const b = badgesOf(s)[0];
    assert.equal((await s.call('GET', '/api/v1/passport')).status, 401);
    assert.equal((await s.call('GET', '/api/v1/passport', { cookie: s.user('rec1', 'recruiter') })).status, 403);
    const empty = (await s.call('GET', '/api/v1/passport', { cookie: bob })).json;
    assert.deepEqual(empty.skills, []);
    assert.equal(empty.readiness.verified, 0);
    const mine = await s.call('GET', `/api/v1/badges/${b.id}`, { cookie: ann });
    assert.equal(mine.status, 200);
    assert.equal(mine.json.jws, b.jws);
    assert.equal(mine.json.badge.skillId, SKILL);
    const theirs = await s.call('GET', `/api/v1/badges/${b.id}`, { cookie: bob });
    const nobody = await s.call('GET', '/api/v1/badges/' + 'A'.repeat(22), { cookie: bob });
    assert.equal(theirs.status, 404);
    assert.deepEqual(theirs.json, nobody.json, 'the same answer as a badge that does not exist');
    assert.ok(!theirs.text.includes(b.jws));
  } finally { s.close(); }
});
