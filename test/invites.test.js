import test from 'node:test';
import assert from 'node:assert/strict';
import { DAY } from './helpers/exam.js';
import { ready, attempt, SKILL } from './helpers/credentials.js';
import { INVITE_LIMITS, pruneRecruiting } from '../server/invites.js';

// Chat 11 (E125, E128): invitations. An approved employer invites someone whose profile it has opened; the person decides.
const rows = (s, sql, ...p) => s.app.db.prepare(sql).all(...p);
const employer = (s, owner, state = 'approved', name = 'Acme Ltd', at = Date.now()) => {
  s.user(owner, 'recruiter');
  s.app.db.prepare("INSERT INTO employers (id, state, owner_id, name, website, hiring_for, role_title, created_at, updated_at, decided_at) VALUES (?, ?, ?, ?, 'https://acme.example', 'clerks', 'HR', ?, ?, ?)").run(`emp-${owner}`, state, owner, name, at, at, state === 'approved' ? at : null);
};
async function person(s, id, name, { discoverable = true } = {}) {
  const cookie = s.user(id);
  s.app.db.prepare('UPDATE users SET profile = ? WHERE id = ?').run(JSON.stringify({ name }), id);
  await attempt(s, cookie, 10);
  const ids = rows(s, 'SELECT id FROM badges WHERE user_id = ?', id).map((b) => b.id);
  assert.equal((await s.call('PUT', '/api/v1/me/visibility', { cookie, body: { discoverable, shownBadgeIds: ids } })).status, 200);
  return { id, cookie, handle: rows(s, 'SELECT handle FROM candidate_visibility WHERE user_id = ?', id)[0].handle };
}
const open = (s, who, h) => s.call('GET', `/api/v1/candidates/${h}`, { cookie: s.user(who, 'recruiter') });
const invite = (s, who, h, body) => s.call('POST', `/api/v1/candidates/${h}/invite`, { cookie: s.user(who, 'recruiter'), body });
const GOOD = { roleTitle: 'Data entry clerk', message: 'We liked your SQL badge.', replyTo: 'hr@acme.example' };
const mine = (s, cookie, q = '') => s.call('GET', `/api/v1/me/invites${q}`, { cookie });

test('only an approved employer can invite, and only a candidate can read their invitations', async () => {
  const s = await ready(SKILL);
  try {
    const ann = await person(s, 'ann', 'Ada Obi');
    assert.equal((await s.call('POST', `/api/v1/candidates/${ann.handle}/invite`, { body: GOOD })).status, 401);
    assert.equal((await s.call('POST', `/api/v1/candidates/${ann.handle}/invite`, { cookie: ann.cookie, body: GOOD })).json.error.code, 'forbidden_role');
    employer(s, 'pend', 'pending');
    assert.equal((await invite(s, 'pend', ann.handle, GOOD)).json.error.code, 'employer_not_approved');
    employer(s, 'rec1');
    await open(s, 'rec1', ann.handle);
    assert.equal((await s.call('GET', '/api/v1/me/invites', { cookie: s.user('rec1', 'recruiter') })).json.error.code, 'forbidden_role');
    assert.equal((await s.call('GET', '/api/v1/me/invites')).status, 401);
  } finally { s.close(); }
});

test('an invitation is stored, emailed to the person without ever returning their address, and shown to them', async () => {
  const s = await ready(SKILL);
  try {
    employer(s, 'rec1');
    const ann = await person(s, 'ann', 'Ada Obi');
    await open(s, 'rec1', ann.handle);
    const r = await invite(s, 'rec1', ann.handle, { ...GOOD, message: '  We liked   your\r\nSQL badge.\n\n\n\nCall us.  ' });
    assert.equal(r.status, 201, r.text);
    assert.deepEqual(Object.keys(r.json), ['id']);
    assert.ok(!r.text.includes('ann@example.com'), 'the person\u2019s address is never returned');
    const mail = s.app.mailer.inbox.at(-1);
    assert.deepEqual([mail.to, mail.subject], ['ann@example.com', 'Acme Ltd would like to talk to you on Skillink']);
    assert.ok(mail.text.includes('Data entry clerk') && mail.text.includes('We liked your\nSQL badge.\n\nCall us.') && mail.text.includes('hr@acme.example') && /never pay money/.test(mail.text));
    const list = await mine(s, ann.cookie);
    assert.equal(list.status, 200);
    assert.deepEqual(list.json.items.map((i) => [i.id, i.employerName, i.roleTitle, i.replyTo, i.state]), [[r.json.id, 'Acme Ltd', 'Data entry clerk', 'hr@acme.example', 'sent']]);
    assert.ok(!/emp-rec1|employer_id|employerId|rec1@/.test(list.text), 'the employer\u2019s id and the recruiter\u2019s address stay hidden');
    assert.equal((await open(s, 'rec1', ann.handle)).json.invited, true);
    assert.equal(rows(s, 'SELECT * FROM employer_blocks').length, 0);
  } finally { s.close(); }
});

test('bad input is refused in words, nothing is stored or sent, and nothing can be smuggled into a header', async () => {
  const s = await ready(SKILL);
  try {
    employer(s, 'rec1');
    const ann = await person(s, 'ann', 'Ada Obi');
    await open(s, 'rec1', ann.handle);
    const sentBefore = s.app.mailer.inbox.length;
    const bad = [
      {}, { ...GOOD, roleTitle: '' }, { ...GOOD, roleTitle: 'x'.repeat(101) }, { ...GOOD, roleTitle: 7 }, { ...GOOD, roleTitle: 'Clerk\u0001' },
      { ...GOOD, message: 'm'.repeat(501) }, { ...GOOD, message: 5 }, { ...GOOD, message: 'hi\u0000there' },
      { ...GOOD, replyTo: '' }, { ...GOOD, replyTo: 'no at sign' }, { ...GOOD, replyTo: 'a@b.com\r\nBcc: evil@x.com' }, { ...GOOD, replyTo: 'a@b.com, c@d.com' },
      { ...GOOD, replyTo: 'http://acme.example' }, { ...GOOD, replyTo: 'javascript:alert(1)' }, { ...GOOD, replyTo: 'https://127.0.0.1/x' }, { ...GOOD, replyTo: 'https://u:p@acme.example' },
      { ...GOOD, replyTo: `https://acme.example/${'a'.repeat(200)}` },
    ];
    for (const body of bad) {
      const r = await invite(s, 'rec1', ann.handle, body);
      assert.deepEqual([r.status, r.json.error.code], [400, 'bad_invite'], JSON.stringify(body).slice(0, 70));
      assert.ok(r.json.error.message.length > 10);
    }
    for (const body of [[], 'text', null]) assert.equal((await invite(s, 'rec1', ann.handle, body)).json.error.code, 'bad_json');
    assert.equal(rows(s, 'SELECT * FROM invites').length, 0);
    assert.equal(s.app.mailer.inbox.length, sentBefore);
    const ok = await invite(s, 'rec1', ann.handle, { roleTitle: 'Clerk\r\nBcc: evil@x.com', message: '', replyTo: 'https://acme.example/jobs?x=1' });
    assert.equal(ok.status, 201);
    const mail = s.app.mailer.inbox.at(-1);
    assert.ok(!/[\r\n]/.test(mail.subject) && !mail.subject.includes('Bcc') && mail.to === 'ann@example.com', 'the subject is one line and the role never reaches it');
    assert.ok(mail.text.includes('Clerk Bcc: evil@x.com'), 'a line break in the role becomes a space');
  } finally { s.close(); }
});

test('the rules: open the profile first, one invitation at a time, never again after a no, and a hidden person is not found', async () => {
  const s = await ready(SKILL);
  try {
    employer(s, 'rec1');
    const ann = await person(s, 'ann', 'Ada Obi');
    const dee = await person(s, 'dee', 'Dayo Ali', { discoverable: false });
    assert.equal((await invite(s, 'rec1', ann.handle, GOOD)).json.error.code, 'view_first');
    await open(s, 'rec1', ann.handle);
    const first = await invite(s, 'rec1', ann.handle, GOOD);
    assert.equal(first.status, 201);
    assert.equal((await invite(s, 'rec1', ann.handle, GOOD)).json.error.code, 'already_invited');
    assert.equal((await s.call('POST', `/api/v1/invites/${first.json.id}/decline`, { cookie: ann.cookie })).status, 200);
    assert.equal((await invite(s, 'rec1', ann.handle, GOOD)).json.error.code, 'invite_declined', 'a no is final for that employer');
    const base = await invite(s, 'rec1', 'nobodyhasthis', GOOD);
    assert.equal(base.status, 404);
    for (const h of [dee.handle, 'x', 'a'.repeat(65), '..%2F']) assert.deepEqual((await invite(s, 'rec1', h, GOOD)).json, base.json, h);
    employer(s, 'rec2', 'approved', 'Beta Ltd');
    await open(s, 'rec2', ann.handle);
    assert.equal((await invite(s, 'rec2', ann.handle, { ...GOOD, replyTo: 'jobs@beta.example' })).status, 201, 'another employer is not affected by the no');
  } finally { s.close(); }
});

test('the daily limit: 20 for a new employer, 50 after 30 days, and the day starts fresh', async () => {
  const s = await ready(SKILL);
  try {
    employer(s, 'recNew'); employer(s, 'recOld', 'approved', 'Old Co', Date.now() - 31 * DAY);
    const ann = await person(s, 'ann', 'Ada Obi');
    const fill = (emp, n) => { for (let i = 0; i < n; i++) { const id = `f-${emp}-${i}`; s.app.db.prepare("INSERT INTO users (id, email, created_at, last_seen_at, role) VALUES (?, ?, 1, 1, 'candidate')").run(id, `${id}@example.com`); s.app.db.prepare("INSERT INTO invites (id, state, employer_id, candidate_id, role_title, message, reply_to, sent_at) VALUES (?, 'sent', ?, ?, 'x', '', 'a@b.co', ?)").run(`inv-${id}`, emp, id, Date.now() - 1000); } };
    fill('emp-recNew', INVITE_LIMITS.perDayNew); fill('emp-recOld', INVITE_LIMITS.perDayNew);
    await open(s, 'recNew', ann.handle); await open(s, 'recOld', ann.handle);
    const stop = await invite(s, 'recNew', ann.handle, GOOD);
    assert.deepEqual([stop.status, stop.json.error.code], [429, 'invite_limit']);
    assert.equal((await invite(s, 'recOld', ann.handle, GOOD)).status, 201, 'an employer older than 30 days has a higher limit');
    s.clock.t += DAY + 1000;
    assert.equal((await invite(s, 'recNew', ann.handle, GOOD)).status, 201, 'the next day starts fresh');
  } finally { s.close(); }
});

test('if the email fails the invitation still stands in the app', async () => {
  const s = await ready(SKILL);
  try {
    employer(s, 'rec1');
    const ann = await person(s, 'ann', 'Ada Obi');
    await open(s, 'rec1', ann.handle);
    s.app.mailer.send = async () => { throw new Error('provider refused'); };
    const r = await invite(s, 'rec1', ann.handle, GOOD);
    assert.equal(r.status, 201);
    assert.equal((await mine(s, ann.cookie)).json.items.length, 1);
  } finally { s.close(); }
});

test('the person\u2019s side: newest first and paged, only their own, decline is final and safe to repeat, block takes them out of that employer\u2019s reach', async () => {
  const s = await ready(SKILL);
  try {
    employer(s, 'rec1'); employer(s, 'rec2', 'approved', 'Beta Ltd');
    const ann = await person(s, 'ann', 'Ada Obi'); const bob = await person(s, 'bob', 'Bola Eze');
    await open(s, 'rec1', ann.handle); await open(s, 'rec2', ann.handle); await open(s, 'rec1', bob.handle);
    const a1 = (await invite(s, 'rec1', ann.handle, GOOD)).json.id;
    s.clock.t += 1000;
    const a2 = (await invite(s, 'rec2', ann.handle, { ...GOOD, replyTo: 'jobs@beta.example' })).json.id;
    const b1 = (await invite(s, 'rec1', bob.handle, GOOD)).json.id;
    assert.deepEqual((await mine(s, ann.cookie)).json.items.map((i) => i.id), [a2, a1], 'newest first');
    assert.deepEqual((await mine(s, bob.cookie)).json.items.map((i) => i.id), [b1], 'only their own');
    const ins = s.app.db.prepare("INSERT INTO invites (id, state, employer_id, candidate_id, role_title, message, reply_to, sent_at) VALUES (?, 'sent', 'emp-rec2', 'bob', 'x', '', 'a@b.co', ?)");
    for (let i = 0; i < 24; i++) ins.run(`bulk-${String(i).padStart(2, '0')}`, 1000 + i);
    const p1 = (await mine(s, bob.cookie)).json; assert.equal(p1.items.length, INVITE_LIMITS.page); assert.ok(p1.next);
    const p2 = (await mine(s, bob.cookie, `?cursor=${p1.next}`)).json; assert.equal(p2.items.length, 5); assert.equal(p2.next, null);
    assert.equal(new Set([...p1.items, ...p2.items].map((i) => i.id)).size, 25);
    assert.equal((await mine(s, bob.cookie, '?cursor=abc')).json.error.code, 'bad_cursor');
    const decline = (who, id) => s.call('POST', `/api/v1/invites/${id}/decline`, { cookie: who });
    const unknown = await decline(bob.cookie, 'inv_doesnotexist');
    assert.equal(unknown.status, 404);
    assert.deepEqual((await decline(bob.cookie, a1)).json, unknown.json, 'someone else\u2019s invitation looks like none at all');
    assert.equal((await decline(ann.cookie, a1)).status, 200); assert.equal((await decline(ann.cookie, a1)).status, 200);
    assert.equal(rows(s, 'SELECT state FROM invites WHERE id = ?', a1)[0].state, 'declined');
    assert.equal(rows(s, 'SELECT * FROM employer_blocks').length, 0, 'a no is not a block');
    const block = await s.call('POST', `/api/v1/invites/${a2}/block`, { cookie: ann.cookie });
    assert.equal(block.status, 200);
    assert.equal((await s.call('POST', `/api/v1/invites/${a2}/block`, { cookie: ann.cookie })).status, 200);
    assert.deepEqual(rows(s, 'SELECT state FROM invites WHERE id = ?', a2).map((r) => r.state), ['blocked']);
    assert.deepEqual(rows(s, 'SELECT candidate_id, employer_id FROM employer_blocks').map((r) => ({ ...r })), [{ candidate_id: 'ann', employer_id: 'emp-rec2' }]);
    assert.equal((await open(s, 'rec2', ann.handle)).json.error.code, 'not_found');
    assert.equal((await invite(s, 'rec2', ann.handle, GOOD)).json.error.code, 'not_found');
    assert.ok(!(await s.call('GET', '/api/v1/candidates', { cookie: s.user('rec2', 'recruiter') })).json.items.some((i) => i.handle === ann.handle));
    assert.equal((await open(s, 'rec1', ann.handle)).status, 200, 'another employer still sees them');
  } finally { s.close(); }
});

test('views and invitations are swept after 12 months, as the inventory promises, and go with the account', async () => {
  const s = await ready(SKILL);
  try {
    employer(s, 'rec1');
    const ann = await person(s, 'ann', 'Ada Obi');
    const now = s.clock.t;
    s.app.db.prepare("INSERT INTO employer_views (employer_id, candidate_id, at) VALUES ('emp-rec1', 'ann', ?), ('emp-rec1', 'ann', ?)").run(now - 366 * DAY, now - 10 * DAY);
    const ins = s.app.db.prepare("INSERT INTO invites (id, state, employer_id, candidate_id, role_title, message, reply_to, sent_at) VALUES (?, 'declined', 'emp-rec1', 'ann', 'x', '', 'a@b.co', ?)");
    ins.run('old', now - 366 * DAY); ins.run('new', now - 10 * DAY);
    pruneRecruiting(s.ctx);
    assert.deepEqual(rows(s, 'SELECT at FROM employer_views').map((r) => r.at), [now - 10 * DAY]);
    assert.deepEqual(rows(s, 'SELECT id FROM invites').map((r) => r.id), ['new']);
    s.app.db.prepare("DELETE FROM users WHERE id = 'ann'").run();
    assert.equal(rows(s, 'SELECT * FROM invites').length + rows(s, 'SELECT * FROM employer_views').length, 0, 'the person deleted their account');
    assert.ok(ann.handle);
  } finally { s.close(); }
});

test('exports: the person gets the invitations they received, the employer the ones it sent, in its own words and nothing about the person', async () => {
  const s = await ready(SKILL);
  try {
    employer(s, 'rec1');
    const ann = await person(s, 'ann', 'Ada Obi');
    await open(s, 'rec1', ann.handle);
    await invite(s, 'rec1', ann.handle, GOOD);
    const theirs = (await s.call('GET', '/api/v1/me/export', { cookie: ann.cookie })).json;
    assert.deepEqual(theirs.invites.map((i) => [i.employer, i.role, i.state]), [['Acme Ltd', 'Data entry clerk', 'sent']]);
    const ours = await s.call('GET', '/api/v1/me/export', { cookie: s.user('rec1', 'recruiter') });
    assert.deepEqual(ours.json.invitesSent.map((i) => [i.roleTitle, i.message, i.replyTo]), [['Data entry clerk', 'We liked your SQL badge.', 'hr@acme.example']]);
    assert.ok(!/ann@|Ada Obi|"ann"/.test(JSON.stringify(ours.json.invitesSent)), 'nothing about who was invited, nor how they answered');
  } finally { s.close(); }
});
