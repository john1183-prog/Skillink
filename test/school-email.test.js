import test from 'node:test';
import assert from 'node:assert/strict';
import { attempt, badgesOf, ready } from './helpers/credentials.js';
import { isSchoolEmail } from '../web/js/shared/school.js';
import { keySet } from '../server/credentials/keys.js';
import { statusList } from '../server/credentials/badges.js';
import { verifyBadge } from '../server/lib/jws.js';

const URL_ = '/api/v1/me/school-email';
const codeFor = (s, to) => /(\d{6})/.exec(s.app.mailer.inbox.filter((m) => m.to === to).at(-1).subject)[1];
const level = (s, b) => { const r = verifyBadge(b.jws, keySet(s.ctx), { now: s.clock.t, statusList: statusList(s.ctx).token }); assert.equal(r.ok, true, r.reason); return r.payload.vc.credentialSubject.identityLevel; };
async function verify(s, cookie, email) {
  await s.call('POST', URL_, { cookie, body: { email } });
  return s.call('POST', `${URL_}/verify`, { cookie, body: { code: codeFor(s, email) } });
}

test('only school endings count', () => {
  for (const ok of ['a@futa.edu.ng', 'a@student.futa.edu.ng', 'a@mit.edu', 'a@ox.ac.uk', 'a@uni.edu.gh']) assert.equal(isSchoolEmail(ok), true, ok);
  for (const no of ['a@gmail.com', 'a@edu.ng', 'a@futa.edu.ng.evil.com', 'a@notedu.ng', 'a@school.ng', 'edu.ng']) assert.equal(isSchoolEmail(no), false, no);
});

test('a verified school address raises the level on old and new badges, and removing it lowers it again', async () => {
  const s = await ready('python-basics', 'sql-basics');
  try {
    const ann = s.user('ann');
    await attempt(s, ann, 10);
    const before = badgesOf(s)[0];
    assert.equal(level(s, before), 'email');
    const done = await verify(s, ann, 'ann@futa.edu.ng');
    assert.equal(done.status, 200, done.text);
    assert.equal(done.json.user.schoolEmail, 'ann@futa.edu.ng');
    assert.equal(done.json.user.identityLevel, 'school_email');
    const after = badgesOf(s)[0];
    assert.deepEqual([after.id, after.seq, after.issued_at, after.expires_at], [before.id, before.seq, before.issued_at, before.expires_at]);
    assert.equal(level(s, after), 'school_email');
    await attempt(s, ann, 10, { skill: 'sql-basics' });
    assert.equal(level(s, badgesOf(s)[1]), 'school_email');
    assert.equal((await s.call('DELETE', URL_, { cookie: ann })).status, 200);
    assert.deepEqual(badgesOf(s).map((b) => level(s, b)), ['email', 'email']);
  } finally { s.close(); }
});

test('wrong codes run out, a non-school address is refused, and one address serves one account', async () => {
  const s = await ready();
  try {
    const ann = s.user('ann'), bob = s.user('bob');
    assert.equal((await s.call('POST', URL_, { cookie: ann, body: { email: 'ann@gmail.com' } })).json.error.code, 'not_school_email');
    await s.call('POST', URL_, { cookie: ann, body: { email: 'a@futa.edu.ng' } });
    const wrong = codeFor(s, 'a@futa.edu.ng') === '000000' ? '111111' : '000000';
    for (let i = 4; i >= 0; i--) assert.equal((await s.call('POST', `${URL_}/verify`, { cookie: ann, body: { code: wrong } })).json.error.attemptsLeft, i);
    assert.equal((await s.call('POST', `${URL_}/verify`, { cookie: ann, body: { code: codeFor(s, 'a@futa.edu.ng') } })).status, 410);
    s.clock.t += 60_000;
    assert.equal((await verify(s, ann, 'a@futa.edu.ng')).status, 200);
    s.clock.t += 60_000;
    const taken = await verify(s, bob, 'a@futa.edu.ng');
    assert.equal(taken.json.error.code, 'school_email_taken');
    assert.equal(s.app.db.prepare("SELECT school_email FROM users WHERE id = 'bob'").get().school_email, null);
    assert.equal((await s.call('POST', URL_, { cookie: bob, body: { email: 'b@futa.edu.ng' } })).status, 200);
    assert.equal((await s.call('POST', URL_, { cookie: bob, body: { email: 'b@futa.edu.ng' } })).status, 429, 'cooldown');
  } finally { s.close(); }
});

test('signing in with a school address is enough on its own', async () => {
  const s = await ready();
  try {
    const cookie = s.user('uni');
    s.app.db.prepare("UPDATE users SET email = 'uni@futa.edu.ng' WHERE id = 'uni'").run();
    await attempt(s, cookie, 10);
    assert.equal(level(s, badgesOf(s)[0]), 'school_email');
  } finally { s.close(); }
});
