import test from 'node:test';
import assert from 'node:assert/strict';
import { boot } from './helpers/exam.js';
import { decideEmployer, listEmployers } from '../server/staff/employers.js';

// Chat 11: the recruiter's own employer record. Join, read, edit (E108), and what each state allows (E117).
const JOIN = { name: 'Acme Ltd', website: 'https://acme.example', hiringFor: 'data entry staff', roleTitle: 'HR manager' };
const rows = (s, sql, ...p) => s.app.db.prepare(sql).all(...p);
const post = (s, who, body) => s.call('POST', '/api/v1/employer', { cookie: s.user(who, 'recruiter'), body });
const get = (s, who) => s.call('GET', '/api/v1/employer', { cookie: s.user(who, 'recruiter') });
const patch = (s, who, body) => s.call('PATCH', '/api/v1/employer', { cookie: s.user(who, 'recruiter'), body });
const ADMIN = { id: 'adm1', role: 'admin' };
const setState = (s, who, state, reason = 'Because we said so.') => s.app.db.prepare('UPDATE employers SET state = ?, reason = ? WHERE owner_id = ?').run(state, reason, who);

test('only a recruiter can join, read or edit; guests are asked to sign in and students are refused', async () => {
  const s = await boot();
  try {
    for (const [method, body] of [['POST', JOIN], ['GET', undefined], ['PATCH', { name: 'X Ltd' }]]) {
      const guest = await s.call(method, '/api/v1/employer', { body });
      assert.deepEqual([guest.status, guest.json.error.code], [401, 'unauthorized'], method);
      for (const role of ['candidate', 'reviewer', 'admin']) {
        const r = await s.call(method, '/api/v1/employer', { cookie: s.user(`${role}-x`, role), body });
        assert.deepEqual([r.status, r.json.error.code], [403, 'forbidden_role'], `${method} as ${role}`);
      }
    }
    assert.equal(rows(s, 'SELECT * FROM employers').length, 0);
  } finally { s.close(); }
});

test('a new recruiter has no employer; joining makes a pending one and the account call says so', async () => {
  const s = await boot();
  try {
    assert.deepEqual((await get(s, 'rec1')).json, { employer: null });
    assert.deepEqual((await s.call('GET', '/api/v1/me', { cookie: s.user('rec1', 'recruiter') })).json.employer, null);
    const made = await post(s, 'rec1', { ...JOIN, name: '  Acme   Ltd ' });
    assert.equal(made.status, 201);
    assert.deepEqual([made.json.employer.state, Object.keys(made.json.employer).sort()], ['pending', ['id', 'state']]);
    const mine = (await get(s, 'rec1')).json.employer;
    assert.deepEqual(mine, { id: made.json.employer.id, state: 'pending', name: 'Acme Ltd', website: 'https://acme.example', hiringFor: 'data entry staff', roleTitle: 'HR manager', cacNumber: null });
    assert.deepEqual((await s.call('GET', '/api/v1/me', { cookie: s.user('rec1', 'recruiter') })).json.employer, { id: mine.id, state: 'pending' });
    assert.equal('employer' in (await s.call('GET', '/api/v1/me', { cookie: s.user('stu1') })).json, false, 'a student account never gets an employer key');
    assert.equal('employer' in (await s.call('GET', '/api/v1/me')).json, false);
  } finally { s.close(); }
});

test('joining twice is refused and the first record stands; two recruiters never see each other', async () => {
  const s = await boot();
  try {
    await post(s, 'rec1', JOIN);
    const again = await post(s, 'rec1', { ...JOIN, name: 'Other Ltd' });
    assert.deepEqual([again.status, again.json.error.code], [409, 'already_joined']);
    await post(s, 'rec2', { ...JOIN, name: 'Beta Ltd', website: 'https://beta.example' });
    assert.equal((await get(s, 'rec1')).json.employer.name, 'Acme Ltd');
    assert.equal((await get(s, 'rec2')).json.employer.name, 'Beta Ltd');
    assert.equal(rows(s, 'SELECT * FROM employers').length, 2);
  } finally { s.close(); }
});

test('bad input is refused in words and nothing is stored', async () => {
  const s = await boot();
  try {
    const bad = [
      {},
      { ...JOIN, name: '' }, { ...JOIN, name: 'A' }, { ...JOIN, name: 'x'.repeat(121) }, { ...JOIN, name: 42 }, { ...JOIN, name: 'Acme\u0001Ltd' },
      { ...JOIN, website: '' }, { ...JOIN, website: 'acme.example' }, { ...JOIN, website: 'http://acme.example' }, { ...JOIN, website: 'javascript:alert(1)' },
      { ...JOIN, website: 'https://localhost' }, { ...JOIN, website: 'https://127.0.0.1' }, { ...JOIN, website: 'https://u:p@acme.example' }, { ...JOIN, website: `https://acme.example/${'a'.repeat(200)}` },
      { ...JOIN, hiringFor: '' }, { ...JOIN, hiringFor: 'y'.repeat(201) }, { ...JOIN, roleTitle: '' }, { ...JOIN, roleTitle: 'z'.repeat(101) },
      { ...JOIN, cacNumber: '!!' }, { ...JOIN, cacNumber: 'R'.repeat(21) }, { ...JOIN, cacNumber: 7 },
    ];
    for (const [i, body] of bad.entries()) {
      const r = await post(s, `rec${i}`, body);
      assert.deepEqual([r.status, r.json.error.code], [400, 'bad_employer'], JSON.stringify(body).slice(0, 80));
      assert.ok(r.json.error.message.length > 10);
    }
    for (const body of [[], 'text', null]) assert.equal((await post(s, 'rec-json', body)).json.error.code, 'bad_json', 'the platform\u2019s own answer for a body that is not an object');
    assert.equal(rows(s, 'SELECT * FROM employers').length, 0);
  } finally { s.close(); }
});

test('a free-mail address needs a CAC number and a work address does not', async () => {
  const s = await boot();
  try {
    s.user('free1', 'recruiter'); s.app.db.prepare("UPDATE users SET email = 'boss@Gmail.com' WHERE id = 'free1'").run();
    const no = await post(s, 'free1', JOIN);
    assert.deepEqual([no.status, no.json.error.code], [400, 'cac_required']);
    const yes = await post(s, 'free1', { ...JOIN, cacNumber: ' rc 123456 ' });
    assert.equal(yes.status, 201);
    assert.equal((await get(s, 'free1')).json.employer.cacNumber, 'RC 123456');
    assert.equal((await patch(s, 'free1', { cacNumber: '' })).json.error.code, 'cac_required', 'the number cannot be taken away again');
    assert.equal((await post(s, 'work1', JOIN)).status, 201, 'example.com is a company address in this test');
    assert.equal((await get(s, 'work1')).json.employer.cacNumber, null);
  } finally { s.close(); }
});

test('while pending an edit is saved and the employer stays pending; nothing to change is refused', async () => {
  const s = await boot();
  try {
    await post(s, 'rec1', JOIN);
    const r = await patch(s, 'rec1', { hiringFor: 'accounts clerks', name: 'Acme Limited' });
    assert.equal(r.status, 200);
    assert.deepEqual([r.json.employer.state, r.json.employer.hiringFor, r.json.employer.name], ['pending', 'accounts clerks', 'Acme Limited']);
    for (const body of [{}, { name: 'Acme Limited' }, { unknown: 'x' }, { website: 'http://no.example' }]) {
      const x = await patch(s, 'rec1', body);
      assert.deepEqual([x.status, x.json.error.code], [400, 'bad_employer'], JSON.stringify(body));
    }
    assert.equal((await patch(s, 'rec1', [])).json.error.code, 'bad_json');
    assert.equal((await get(s, 'rec1')).json.employer.name, 'Acme Limited');
    assert.equal((await patch(s, 'nobody', { name: 'Zed Ltd' })).json.error.code, 'no_employer');
  } finally { s.close(); }
});

test('E108: a recruiter\u2019s edit moves needs_info back to pending, and the staff queue shows it', async () => {
  const s = await boot();
  try {
    const id = (await post(s, 'rec1', JOIN)).json.employer.id;
    assert.equal(listEmployers(s.ctx, ADMIN, { state: 'pending' }).items.length, 1, 'the queue is no longer empty');
    await decideEmployer(s.ctx, ADMIN, id, { decision: 'needs_info', reason: 'Send a CAC number or a company website that loads.' }, s.app.mailer);
    const waiting = (await get(s, 'rec1')).json.employer;
    assert.deepEqual([waiting.state, waiting.reason], ['needs_info', 'Send a CAC number or a company website that loads.']);
    assert.deepEqual((await s.call('GET', '/api/v1/me', { cookie: s.user('rec1', 'recruiter') })).json.employer, { id, state: 'needs_info', reason: waiting.reason });
    assert.equal((await patch(s, 'rec1', { name: 'Acme Ltd' })).json.error.code, 'bad_employer', 'sending back the same thing does not count as a reply');
    assert.equal((await get(s, 'rec1')).json.employer.state, 'needs_info');
    const back = await patch(s, 'rec1', { website: 'https://www.acme.example' });
    assert.equal(back.json.employer.state, 'pending');
    assert.equal(back.json.employer.reason, undefined, 'a pending employer shows no reason');
    assert.equal(listEmployers(s.ctx, ADMIN, { state: 'pending' }).items[0].website, 'https://www.acme.example');
    assert.equal(listEmployers(s.ctx, ADMIN, { state: 'needs_info' }).items.length, 0);
  } finally { s.close(); }
});

test('what each state allows: approved keeps its identity fixed, suspended and not approved are closed', async () => {
  const s = await boot();
  try {
    await post(s, 'rec1', JOIN);
    setState(s, 'rec1', 'approved', null);
    assert.equal((await get(s, 'rec1')).json.employer.reason, undefined);
    const ok = await patch(s, 'rec1', { hiringFor: 'cashiers', roleTitle: 'Head of people' });
    assert.deepEqual([ok.status, ok.json.employer.state, ok.json.employer.roleTitle], [200, 'approved', 'Head of people']);
    for (const body of [{ name: 'Evil Corp' }, { website: 'https://evil.example' }, { cacNumber: 'RC999999' }]) {
      const r = await patch(s, 'rec1', body);
      assert.deepEqual([r.status, r.json.error.code], [409, 'locked'], JSON.stringify(body));
    }
    assert.equal((await get(s, 'rec1')).json.employer.name, 'Acme Ltd');
    for (const state of ['suspended', 'not_approved']) {
      setState(s, 'rec1', state, 'A written reason.');
      const r = await patch(s, 'rec1', { hiringFor: 'anything' });
      assert.deepEqual([r.status, r.json.error.code], [409, 'closed'], state);
      assert.equal((await get(s, 'rec1')).json.employer.reason, 'A written reason.', 'the reason is shown in this state');
    }
  } finally { s.close(); }
});

test('every recruiter write is audited without names, emails or values, and attempts are limited', async () => {
  const s = await boot();
  try {
    const id = (await post(s, 'rec1', JOIN)).json.employer.id;
    await patch(s, 'rec1', { hiringFor: 'accounts clerks', roleTitle: 'Owner' });
    const log = rows(s, "SELECT * FROM audit_log WHERE action LIKE 'employer.%' AND action != 'employer.decided' ORDER BY seq");
    assert.deepEqual(log.map((r) => [r.action, r.actor_role, r.subject_id]), [['employer.created', 'recruiter', id], ['employer.updated', 'recruiter', id]]);
    assert.deepEqual(JSON.parse(log[1].detail), { fields: ['hiringFor', 'roleTitle'], from: 'pending', to: 'pending' });
    assert.ok(!log.map((r) => r.detail).join('').match(/accounts|Owner|Acme|@/), 'no values in the log');
    let last;
    for (let i = 0; i < 25; i++) last = await patch(s, 'rec1', {});
    assert.deepEqual([last.status, last.json.error.code], [429, 'too_many_attempts']);
    assert.equal((await get(s, 'rec1')).status, 200, 'reading is never limited');
  } finally { s.close(); }
});

test('Download my data holds a recruiter\u2019s own employer record and the audit rows about it, and nothing of another employer', async () => {
  const s = await boot();
  try {
    await post(s, 'rec1', JOIN);
    await post(s, 'rec2', { ...JOIN, name: 'Beta Ltd', website: 'https://beta.example' });
    await patch(s, 'rec1', { hiringFor: 'accounts clerks' });
    const r = await s.call('GET', '/api/v1/me/export', { cookie: s.user('rec1', 'recruiter') });
    assert.equal(r.status, 200);
    assert.deepEqual([r.json.employer.name, r.json.employer.state, r.json.employer.hiringFor], ['Acme Ltd', 'pending', 'accounts clerks']);
    assert.ok(r.text.includes('employer.created') && r.text.includes('employer.updated'), 'the log rows about their employer are included');
    assert.ok(!r.text.includes('Beta Ltd') && !r.text.includes('rec2'), 'nothing of another employer or recruiter');
  } finally { s.close(); }
});
