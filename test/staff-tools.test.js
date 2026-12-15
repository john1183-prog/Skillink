import test from 'node:test';
import assert from 'node:assert/strict';
import { ready, attempt, badgeOf, SKILL } from './helpers/credentials.js';
import { DAY, MIN } from './helpers/exam.js';
import { ENDPOINTS } from '../server/contract.js';
import { statusList } from '../server/credentials/badges.js';

// Chat 10: the staff queue, revoking, employers, jobs, the audit viewer, reports, and Download / Delete my data.
const J = { 'content-type': 'application/json' };
void J;
const rows = (s, sql, ...p) => s.app.db.prepare(sql).all(...p);
const count = (s, sql, ...p) => s.app.db.prepare(sql).get(...p).n;
const auditN = (s, action) => count(s, 'SELECT COUNT(*) n FROM audit_log WHERE action = ?', action);
const practiceItem = (s, id, author = 'author1', state = 'live') => s.app.db.prepare("INSERT INTO items (id, state, skill_id, kind, body, answer_key, bank, review_by, author_id, created_at, updated_at) VALUES (?, ?, ?, 'mcq', ?, '{\"correct\":0}', 'practice', ?, ?, 1, 1)")
  .run(id, state, SKILL, JSON.stringify({ stem: `Stem of ${id}`, options: ['a', 'b', 'c', 'd'] }), s.clock.t + 300 * DAY, author);
const employer = (s, id = 'emp1', ownerEmail = 'boss@gmail.com') => {
  s.app.db.prepare("INSERT OR IGNORE INTO users (id, email, created_at, last_seen_at, role) VALUES (?, ?, 1, 1, 'recruiter')").run(`own-${id}`, ownerEmail);
  s.app.db.prepare("INSERT INTO employers (id, state, owner_id, name, website, hiring_for, role_title, created_at, updated_at) VALUES (?, 'pending', ?, 'Acme Ltd', 'https://acme.example', 'Analysts', 'Recruiter', ?, ?)").run(id, `own-${id}`, s.clock.t, s.clock.t);
};
const jobBody = (s, over = {}) => ({ title: 'Junior data analyst', company: 'Acme Ltd', applyUrl: 'https://acme.example/jobs/1', requiredSkillIds: [SKILL], expiresAt: s.clock.t + 30 * DAY, ...over });

// Staff sessions end after 30 idle minutes (E106) and these tests move the clock, so a staff member signs in again.
const signInAgain = (s, c) => { c.rev = s.user('rev1', 'reviewer'); c.rev2 = s.user('rev2', 'reviewer'); c.adm = s.user('adm1', 'admin'); };
async function world() {
  const s = await ready();
  const c = { rev: s.user('rev1', 'reviewer'), rev2: s.user('rev2', 'reviewer'), adm: s.user('adm1', 'admin'), ann: s.user('ann'), bob: s.user('bob'), cat: s.user('cat'), rec: s.user('rec9', 'recruiter') };
  return { s, c };
}

// ---- Who may call what ------------------------------------------------------------------------------------------------------------
test('staff routes: a guest, a student, a recruiter and a reviewer who skipped the second step are refused; reviewers cannot reach the administrator routes', async () => {
  const { s, c } = await world();
  try {
    const viaCode = s.user('rev-code', 'reviewer', 'code');
    const reviewerOk = [['GET', '/api/v1/staff/queue'], ['POST', '/api/v1/staff/queue/report/x/decide', {}]];
    const adminOnly = [['GET', '/api/v1/staff/employers'], ['POST', '/api/v1/staff/employers/x/decide', {}], ['GET', '/api/v1/staff/jobs'], ['POST', '/api/v1/staff/jobs', {}], ['PATCH', '/api/v1/staff/jobs/x', {}], ['POST', '/api/v1/staff/jobs/x/expire'], ['GET', '/api/v1/staff/audit'], ['GET', '/api/v1/staff/audit.csv'], ['POST', '/api/v1/staff/badges/x/revoke', { reason: 'abc' }]];
    for (const [m, p, body] of [...reviewerOk, ...adminOnly]) {
      assert.equal((await s.call(m, p, { body })).status, 401, `guest ${m} ${p}`);
      for (const who of ['ann', 'rec', 'cat']) assert.equal((await s.call(m, p, { cookie: c[who], body })).status, 403, `${who} ${m} ${p}`);
      assert.equal((await s.call(m, p, { cookie: viaCode, body })).status, 403, `code session ${m} ${p}`);
    }
    for (const [m, p, body] of adminOnly) assert.equal((await s.call(m, p, { cookie: c.rev, body })).status, 403, `reviewer ${m} ${p}`);
  } finally { s.close(); }
});

// ---- Reports from candidates --------------------------------------------------------------------------------------------------------
test('reports.create: only real, reportable targets; every bad target looks the same; a repeat is safe; two people take a question out of the pack', async () => {
  const { s, c } = await world();
  try {
    practiceItem(s, 'pq1');
    const examQuestion = `item-${SKILL}-1`; // one of the live exam-bank questions the helper seeded
    const post = (cookie, body) => s.call('POST', '/api/v1/reports', { cookie, body });
    assert.equal((await post(undefined, { kind: 'question', targetId: 'pq1' })).status, 401);
    assert.equal((await post(c.rev, { kind: 'question', targetId: 'pq1' })).status, 403);
    assert.equal((await post(c.ann, { kind: 'banana', targetId: 'pq1' })).json.error.code, 'bad_kind');
    assert.equal((await post(c.ann, { kind: 'question', targetId: 'pq1', note: 'x'.repeat(1001) })).json.error.code, 'bad_note');
    const answers = await Promise.all([['question', 'nope'], ['question', examQuestion], ['result', 'nope'], ['listing', 'nope'], ['recruiter', 'nope'], ['question', 42], ['question', null]].map(([kind, targetId]) => post(c.ann, { kind, targetId })));
    assert.ok(answers.every((a) => a.status === 400 && a.json.error.code === 'bad_target' && a.text === answers[0].text), 'exam questions and made-up ids all get one answer');
    const first = await post(c.ann, { kind: 'question', targetId: 'pq1', note: 'The answer key looks wrong.' });
    assert.equal(first.status, 201);
    const again = await post(c.ann, { kind: 'question', targetId: 'pq1' });
    assert.deepEqual([again.status, again.json.id, again.json.repeat], [200, first.json.id, true]);
    assert.equal(count(s, "SELECT COUNT(*) n FROM reports WHERE reporter_id = 'ann'"), 1);
    assert.equal(rows(s, "SELECT state FROM items WHERE id = 'pq1'")[0].state, 'live', 'one person cannot hide a question');
    await post(c.bob, { kind: 'question', targetId: 'pq1' });
    assert.equal(rows(s, "SELECT state FROM items WHERE id = 'pq1'")[0].state, 'reported', 'a second, different person does');
    // A result must be the caller's own; an employer must have viewed the caller; a listing must exist.
    const { a } = await attempt(s, c.ann, 2);
    assert.equal((await post(c.bob, { kind: 'result', targetId: a.id })).json.error.code, 'bad_target');
    assert.equal((await post(c.ann, { kind: 'result', targetId: a.id })).status, 201);
    employer(s); assert.equal((await post(c.ann, { kind: 'recruiter', targetId: 'emp1' })).json.error.code, 'bad_target');
    s.app.db.prepare("INSERT INTO employer_views (employer_id, candidate_id, at) VALUES ('emp1', 'ann', 1)").run();
    assert.equal((await post(c.ann, { kind: 'recruiter', targetId: 'emp1' })).status, 201);
    s.app.db.prepare("INSERT INTO jobs (id, title, company, apply_url, listed_at, expires_at, created_by) VALUES ('job1', 't', 'c', 'https://x.example', 1, ?, 'adm1')").run(s.clock.t + DAY);
    assert.equal((await post(c.ann, { kind: 'listing', targetId: 'job1' })).status, 201);
    // Ten a day, then a pause.
    for (let i = 0; i < 20; i++) { practiceItem(s, `lim${i}`); }
    let last;
    for (let i = 0; i < 20; i++) { last = await post(c.cat, { kind: 'question', targetId: `lim${i}` }); if (last.status === 429) break; }
    assert.equal(last.json.error.code, 'too_many_reports');
    assert.equal(count(s, "SELECT COUNT(*) n FROM reports WHERE reporter_id = 'cat'"), 10);
  } finally { s.close(); }
});

// ---- The queue -----------------------------------------------------------------------------------------------------------------------
test('a report queue item: one row per target with the count, decided once for all, with a reason, and never by the question\u2019s author', async () => {
  const { s, c } = await world();
  try {
    practiceItem(s, 'pq1', 'rev1'); practiceItem(s, 'pq2', 'author2');
    for (const who of ['ann', 'bob']) for (const id of ['pq1', 'pq2']) await s.call('POST', '/api/v1/reports', { cookie: c[who], body: { kind: 'question', targetId: id, note: `from ${who}` } });
    const q = (await s.call('GET', '/api/v1/staff/queue?kind=report', { cookie: c.rev })).json;
    assert.equal(q.items.length, 2);
    assert.deepEqual(q.items.map((i) => i.reporters), [2, 2]);
    assert.equal(q.counts.report, 2);
    const mine = q.items.find((i) => i.targetId === 'pq1');
    assert.equal(mine.youAreAuthor, true);
    assert.equal(q.items.find((i) => i.targetId === 'pq2').youAreAuthor, false);
    assert.ok(!JSON.stringify(q).includes('@') && !JSON.stringify(q).includes('"ann"'), 'no email and no reporter id in the queue');
    const decide = (cookie, id, body) => s.call('POST', `/api/v1/staff/queue/report/${id}/decide`, { cookie, body });
    assert.equal((await decide(c.rev, mine.id, { decision: 'keep', reason: 'Looks fine to me.' })).json.error.code, 'reviewer_is_author');
    assert.equal((await decide(c.rev2, mine.id, { decision: 'keep', reason: '  ' })).json.error.code, 'reason_required');
    assert.equal((await decide(c.rev2, mine.id, { decision: 'delete', reason: 'because' })).json.error.code, 'bad_decision');
    assert.equal((await decide(c.rev2, mine.id, { decision: 'keep', reason: 'The key is right; checked against the source.' })).status, 200);
    assert.equal(rows(s, "SELECT state FROM items WHERE id = 'pq1'")[0].state, 'live', 'keep puts a hidden question back');
    assert.equal(count(s, "SELECT COUNT(*) n FROM reports WHERE target_id = 'pq1' AND state = 'decided'"), 2, 'both reports are closed');
    assert.equal((await decide(c.rev2, mine.id, { decision: 'keep', reason: 'again' })).json.error.code, 'bad_transition');
    const other = q.items.find((i) => i.targetId === 'pq2');
    assert.equal((await decide(c.rev, other.id, { decision: 'retire', reason: 'The wording is ambiguous.' })).status, 200);
    assert.equal(rows(s, "SELECT state FROM items WHERE id = 'pq2'")[0].state, 'retired');
    assert.equal(auditN(s, 'report.decided'), 2, 'one audit row for each decision, however many reports it closed');
    assert.equal((await s.call('GET', '/api/v1/staff/queue?kind=report', { cookie: c.rev })).json.items.length, 0);
    const done = (await s.call('GET', '/api/v1/staff/queue?kind=report&state=decided', { cookie: c.rev })).json.items;
    assert.deepEqual(done.map((d) => d.decision).sort(), ['keep', 'retire']);
    assert.equal((await s.call('GET', '/api/v1/staff/queue?kind=nope', { cookie: c.rev })).json.error.code, 'bad_kind');
    assert.equal((await s.call('GET', '/api/v1/staff/queue?cursor=x%27%3B', { cookie: c.rev })).json.error.code, 'bad_cursor');
  } finally { s.close(); }
});

test('listing and recruiter reports: expire the listing, suspend the employer (administrators only)', async () => {
  const { s, c } = await world();
  try {
    employer(s); s.app.db.prepare("UPDATE employers SET state = 'approved' WHERE id = 'emp1'").run();
    s.app.db.prepare("INSERT INTO employer_views (employer_id, candidate_id, at) VALUES ('emp1', 'ann', 1)").run();
    s.app.db.prepare("INSERT INTO jobs (id, title, company, apply_url, listed_at, expires_at, created_by) VALUES ('job1', 't', 'c', 'https://x.example', ?, ?, 'adm1')").run(s.clock.t - DAY, s.clock.t + DAY);
    await s.call('POST', '/api/v1/reports', { cookie: c.ann, body: { kind: 'listing', targetId: 'job1' } });
    await s.call('POST', '/api/v1/reports', { cookie: c.ann, body: { kind: 'recruiter', targetId: 'emp1', note: 'Asked for money.' } });
    const items = (await s.call('GET', '/api/v1/staff/queue', { cookie: c.rev })).json.items;
    const listing = items.find((i) => i.reportKind === 'listing'); const rec = items.find((i) => i.reportKind === 'recruiter');
    assert.equal((await s.call('POST', `/api/v1/staff/queue/report/${rec.id}/decide`, { cookie: c.rev, body: { decision: 'suspend', reason: 'Asked students for money.' } })).json.error.code, 'forbidden_role');
    assert.equal((await s.call('POST', `/api/v1/staff/queue/report/${listing.id}/decide`, { cookie: c.rev, body: { decision: 'expire', reason: 'The link is dead.' } })).status, 200);
    assert.ok(rows(s, "SELECT expires_at FROM jobs WHERE id = 'job1'")[0].expires_at <= s.clock.t, 'the listing has ended');
    assert.equal((await s.call('POST', `/api/v1/staff/queue/report/${rec.id}/decide`, { cookie: c.adm, body: { decision: 'suspend', reason: 'Asked students for money.' } })).status, 200);
    assert.equal(rows(s, "SELECT state, reason FROM employers WHERE id = 'emp1'")[0].state, 'suspended');
    assert.equal((await s.call('POST', `/api/v1/staff/queue/report/${rec.id}/decide`, { cookie: c.adm, body: { decision: 'no_action', reason: 'again' } })).json.error.code, 'bad_transition');
  } finally { s.close(); }
});

test('holds and contests: oldest first, a 14-day clock, no names, reading is logged, and decisions use the engine\u2019s rules', async () => {
  const { s, c } = await world();
  try {
    const h = await attempt(s, c.ann, 10, { elapsedMs: 300 });
    assert.equal(h.r.state, 'held');
    s.clock.t += 2 * DAY;
    const f = await attempt(s, c.bob, 2);
    assert.equal((await s.call('POST', `/api/v1/attempts/${f.a.id}/contest`, { cookie: c.bob, body: { note: 'Question 3 looks wrong.' } })).status, 201);
    s.clock.t += 13 * DAY;
    signInAgain(s, c);
    const holds = (await s.call('GET', '/api/v1/staff/queue?kind=hold', { cookie: c.rev })).json;
    assert.equal(holds.items.length, 1);
    const hold = holds.items[0];
    assert.equal(hold.signal, 'impossible_pace');
    assert.equal(hold.late, true, 'a hold open for 15 days is late');
    assert.ok(hold.daysLeft <= 0 && hold.decideBy === hold.openedAt + 14 * DAY);
    const contests = (await s.call('GET', '/api/v1/staff/queue?kind=contest', { cookie: c.rev })).json;
    assert.equal(contests.items[0].late, false);
    assert.equal(contests.items[0].daysLeft, 1);
    assert.ok(!/@|example\.com|"ann"|"bob"/.test(JSON.stringify([holds, contests])), 'no email, name or user id');
    assert.equal(holds.counts.hold + contests.counts.contest, 2);
    assert.equal(auditN(s, 'queue.read'), 2, 'reading holds and contests is logged');
    const d = (kind, id, body, cookie = c.rev) => s.call('POST', `/api/v1/staff/queue/${kind}/${id}/decide`, { cookie, body });
    assert.equal((await d('hold', hold.id, { decision: 'uphold', reason: '' })).json.error.code, 'reason_required');
    assert.equal((await d('hold', hold.id, { decision: 'upheld', reason: 'ok ok' })).json.error.code, 'bad_decision', 'contest words do not work on a hold');
    assert.equal((await d('hold', hold.id, { decision: 'release', reason: 'The candidate replied and the timing fits.' })).status, 200);
    assert.equal(badgeOf(s, 'ann') !== undefined, true, 'a released hold issues the badge');
    assert.equal((await d('hold', hold.id, { decision: 'release', reason: 'again please' })).json.error.code, 'bad_transition');
    const con = contests.items[0];
    assert.equal((await d('contest', con.id, { decision: 'overturned', reason: 'The question was ambiguous.' })).status, 200);
    assert.equal(rows(s, 'SELECT passed FROM attempts WHERE id = ?', f.a.id)[0].passed, 1);
    assert.equal((await d('nonsense', 'x', { decision: 'x', reason: 'abc' })).status, 404);
    assert.equal((await d('hold', 'nope', { decision: 'release', reason: 'abc' })).status, 404);
  } finally { s.close(); }
});

// ---- Revoking a badge --------------------------------------------------------------------------------------------------------------
test('revoking a badge: an administrator, with a reason; the signed list and the public page change at once; it can be done once', async () => {
  const { s, c } = await world();
  try {
    const { r } = await attempt(s, c.cat, 10);
    assert.equal(r.passed, true);
    const b = badgeOf(s, 'cat');
    const post = (cookie, body) => s.call('POST', `/api/v1/staff/badges/${b.id}/revoke`, { cookie, body });
    assert.equal((await post(c.rev, { reason: 'cheated' })).status, 403);
    assert.equal((await post(c.adm, { reason: ' ' })).json.error.code, 'reason_required');
    assert.equal((await s.call('POST', '/api/v1/staff/badges/nope/revoke', { cookie: c.adm, body: { reason: 'cheated here' } })).status, 404);
    const before = statusList(s.ctx).token;
    assert.equal((await post(c.adm, { reason: 'Answers were shared in a group chat.' })).status, 200);
    assert.notEqual(statusList(s.ctx).token, before, 'the signed list changed');
    assert.equal((await post(c.adm, { reason: 'again, please' })).json.error.code, 'already_revoked');
    assert.equal(auditN(s, 'badge.revoked'), 1);
    const page = await fetch(`${s.base}/b/${b.id}`);
    assert.match(await page.text(), /Revoked/);
    // The owner reads the reason (E112).
    const mine = (await s.call('GET', `/api/v1/badges/${b.id}`, { cookie: c.cat })).json;
    assert.match(JSON.stringify(mine), /Answers were shared in a group chat\./);
    assert.ok(!JSON.stringify((await s.call('GET', '/api/v1/passport', { cookie: c.cat })).json).includes('Answers were shared'), 'the passport list stays short; the reason is one tap away');
    assert.ok(!(await (await fetch(`${s.base}/b/${b.id}`)).text()).includes('Answers were shared'), 'the public page never shows the reason');
  } finally { s.close(); }
});

// ---- Employers ---------------------------------------------------------------------------------------------------------------------
test('employer verification: the moves, the reasons, the email, the audit row, and no owner email on screen', async () => {
  const { s, c } = await world();
  try {
    employer(s, 'emp1', 'boss@gmail.com');
    const list = (await s.call('GET', '/api/v1/staff/employers?state=pending', { cookie: c.adm })).json;
    assert.equal(list.items.length, 1);
    assert.equal(list.items[0].ownerEmailDomain, 'gmail.com');
    assert.ok(!JSON.stringify(list).includes('boss@'), 'the owner address is not shown');
    assert.equal(auditN(s, 'employers.read'), 1);
    assert.equal((await s.call('GET', '/api/v1/staff/employers?state=weird', { cookie: c.adm })).json.error.code, 'bad_state');
    const d = (body, id = 'emp1') => s.call('POST', `/api/v1/staff/employers/${id}/decide`, { cookie: c.adm, body });
    assert.equal((await d({ decision: 'suspend', reason: 'Not allowed yet.' })).json.error.code, 'bad_transition', 'a pending employer cannot be suspended');
    assert.equal((await d({ decision: 'needs_info' })).json.error.code, 'reason_required');
    assert.equal((await d({ decision: 'dance', reason: 'abc' })).json.error.code, 'bad_decision');
    assert.equal((await d({ decision: 'needs_info', reason: 'Send a CAC number or a company email.' })).json.employer.state, 'needs_info');
    const mail = s.app.mailer.inbox.at(-1);
    assert.deepEqual([mail.to, /waiting for more information/.test(mail.subject), /CAC number/.test(mail.text)], ['boss@gmail.com', true, true]);
    const ok = (await d({ decision: 'approve' })).json;
    assert.deepEqual([ok.employer.state, ok.emailed], ['approved', true]);
    assert.equal((await d({ decision: 'suspend', reason: 'Reported twice for asking students for money.' })).json.employer.state, 'suspended');
    assert.equal((await d({ decision: 'reinstate' })).json.employer.state, 'approved');
    assert.equal((await d({ decision: 'approve' })).json.error.code, 'bad_transition');
    assert.equal((await d({ decision: 'approve' }, 'nope')).status, 404);
    assert.equal(auditN(s, 'employer.decided'), 4);
    const last = JSON.parse(rows(s, "SELECT detail FROM audit_log WHERE action = 'employer.decided' ORDER BY seq")[2].detail);
    assert.deepEqual([last.from, last.to], ['approved', 'suspended']);
  } finally { s.close(); }
});

// ---- Jobs --------------------------------------------------------------------------------------------------------------------------
test('job entry: checked fields, https only, catalogue skills, 180 days at most, an edit, and ending a listing', async () => {
  const { s, c } = await world();
  try {
    const post = (body) => s.call('POST', '/api/v1/staff/jobs', { cookie: c.adm, body });
    const ok = await post(jobBody(s));
    assert.equal(ok.status, 201);
    assert.equal(ok.json.job.live, true);
    const bads = [
      { title: 'x' }, { title: 'a\nb c' }, { title: '\u202eevil' }, { company: '' }, { applyUrl: 'http://acme.example/x' }, { applyUrl: 'javascript:alert(1)' }, { applyUrl: 'https://user:pw@acme.example/' },
      { applyUrl: 'https://127.0.0.1/x' }, { applyUrl: 'https://localhost/x' }, { applyUrl: 'https://acme.example/ x' }, { applyUrl: 'https://acme.example/' + 'a'.repeat(500) }, { applyUrl: 42 },
      { requiredSkillIds: [] }, { requiredSkillIds: ['no-such-skill'] }, { requiredSkillIds: [SKILL, SKILL] }, { requiredSkillIds: 'python-basics' },
      { expiresAt: s.clock.t - DAY }, { expiresAt: s.clock.t + 10 * MIN }, { expiresAt: s.clock.t + 181 * DAY }, { expiresAt: 'soon' }, { expiresAt: '2020-01-01' },
    ];
    for (const over of bads) { const r = await post(jobBody(s, over)); assert.equal(r.json?.error?.code, 'bad_job', JSON.stringify(over)); }
    assert.equal((await post({})).json.error.code, 'bad_job');
    const id = ok.json.job.id;
    const patch = (body) => s.call('PATCH', `/api/v1/staff/jobs/${id}`, { cookie: c.adm, body });
    assert.equal((await patch({})).json.error.code, 'bad_job');
    assert.equal((await patch({ title: 'Senior data analyst' })).json.job.title, 'Senior data analyst');
    assert.equal((await patch({ applyUrl: 'http://x.example' })).json.error.code, 'bad_job');
    const list = (await s.call('GET', '/api/v1/staff/jobs?state=live', { cookie: c.adm })).json.items;
    assert.deepEqual(list.map((j) => j.id), [id]);
    assert.equal((await s.call('POST', `/api/v1/staff/jobs/${id}/expire`, { cookie: c.adm })).status, 200);
    assert.equal((await s.call('POST', `/api/v1/staff/jobs/${id}/expire`, { cookie: c.adm })).status, 200);
    assert.equal(auditN(s, 'job.expired'), 1, 'a second tap writes no second row');
    assert.equal((await patch({ title: 'Too late' })).json.error.code, 'job_expired');
    assert.equal((await s.call('PATCH', '/api/v1/staff/jobs/nope', { cookie: c.adm, body: { title: 'abc' } })).status, 404);
    assert.equal((await s.call('GET', '/api/v1/staff/jobs?state=expired', { cookie: c.adm })).json.items.length, 1);
    assert.deepEqual([auditN(s, 'job.created'), auditN(s, 'job.updated')], [1, 1]);
    const dated = await post(jobBody(s, { expiresAt: new Date(s.clock.t + 20 * DAY).toISOString().slice(0, 10) }));
    assert.equal(dated.status, 201);
    assert.equal(new Date(dated.json.job.expiresAt).toISOString().slice(11), '23:59:59.999Z');
  } finally { s.close(); }
});

// ---- The audit viewer and its export ------------------------------------------------------------------------------------------------
test('audit viewer: administrators only, filters, pages, and reading it is logged; the CSV export neutralises formulas', async () => {
  const { s, c } = await world();
  try {
    for (let i = 0; i < 7; i++) await s.call('POST', '/api/v1/staff/jobs', { cookie: c.adm, body: jobBody(s, { title: `Listing number ${i}` }) });
    const hostile = ['=HYPERLINK("http://evil.example","click")', '+1+1', '-2+3', '@SUM(A1)', '\tTAB', "'=already"];
    employer(s);
    for (const [i, reason] of hostile.entries()) { s.app.db.prepare("UPDATE employers SET state = 'pending' WHERE id = 'emp1'").run(); await s.call('POST', '/api/v1/staff/employers/emp1/decide', { cookie: c.adm, body: { decision: 'not_approved', reason: `${reason}` } }); void i; }
    const p1 = (await s.call('GET', '/api/v1/staff/audit?action=job.created&limit=3', { cookie: c.adm })).json;
    assert.equal(p1.items.length, 3);
    assert.ok(p1.next);
    const p2 = (await s.call('GET', `/api/v1/staff/audit?action=job.created&limit=50&cursor=${p1.next}`, { cookie: c.adm })).json;
    assert.equal(p2.items.length, 4);
    assert.equal(p2.next, null);
    assert.ok(p1.items[0].seq > p1.items[2].seq && p1.items[2].seq > p2.items[0].seq, 'newest first, no overlap');
    assert.equal(auditN(s, 'audit.read'), 1, 'only the first page of a search is logged');
    assert.equal((await s.call('GET', '/api/v1/staff/audit?action=a%27%3B--', { cookie: c.adm })).json.error.code, 'bad_filter');
    assert.equal((await s.call('GET', '/api/v1/staff/audit?cursor=abc', { cookie: c.adm })).json.error.code, 'bad_cursor');
    const bySubject = (await s.call('GET', '/api/v1/staff/audit?subjectType=employer&subjectId=emp1', { cookie: c.adm })).json.items;
    assert.equal(bySubject.length, hostile.length);
    const csv = await s.call('GET', '/api/v1/staff/audit.csv?subjectType=employer', { cookie: c.adm });
    assert.equal(csv.status, 200);
    const text = csv.text;
    // A cell may start with a formula character only if it was given a leading apostrophe.
    for (const line of text.split('\r\n').slice(1).filter(Boolean)) {
      const m = line.match(/"(?:[^"]|"")*"|[^,]*/g).filter((x) => x !== '');
      for (const cell of m) assert.doesNotMatch(cell.replace(/^"/, ''), /^[=+\-@\t\r]/, `unsafe cell: ${cell.slice(0, 40)}`);
    }
    assert.match(text, /HYPERLINK/, 'the text is still there, only defused');
    assert.equal(auditN(s, 'audit.exported'), 1);
  } finally { s.close(); }
});

// ---- Download and delete my data -------------------------------------------------------------------------------------------------------
test('Download my data: the caller\u2019s own records only, no secrets, a file download, five a day', async () => {
  const { s, c } = await world();
  try {
    s.app.db.prepare("UPDATE users SET password_hash = 'scrypt$SECRETHASH' WHERE id = 'cat'").run();
    await attempt(s, c.cat, 10); await attempt(s, c.ann, 10);
    const b = badgeOf(s, 'cat');
    s.app.db.prepare("INSERT INTO share_links (id, user_id, badge_ids, created_at, expires_at) VALUES ('L1', 'cat', ?, ?, ?)").run(JSON.stringify([b.id]), s.clock.t, s.clock.t + DAY);
    s.app.db.prepare("INSERT INTO sync_items (user_id, id, type, payload, client_at, received_at) VALUES ('cat', 'p1', 'practice_result', '{\"examId\":\"e\",\"score\":3,\"total\":5}', 1, 1)").run();
    assert.equal((await s.call('GET', '/api/v1/me/export')).status, 401);
    const res = await fetch(`${s.base}/api/v1/me/export`, { headers: { cookie: c.cat } });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-disposition'), /attachment; filename="skillink-my-data\.json"/);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const text = await res.text();
    const data = JSON.parse(text);
    assert.equal(data.account.email, 'cat@example.com');
    assert.deepEqual(data.exams.map((e) => e.passed), [true]);
    assert.equal(data.exams[0].answers.length, 10);
    assert.deepEqual(data.badges.map((x) => x.id), [b.id]);
    assert.equal(data.shareLinks[0].id, 'L1');
    assert.equal(data.practice[0].payload.score, 3);
    for (const forbidden of ['ann@example.com', 'SECRETHASH', c.cat.split('=')[1], 'KEY-SECRET', 'password_hash']) assert.ok(!text.includes(forbidden), `must not contain ${forbidden}`);
    assert.equal(data.account.hasPassword, true);
    for (let i = 0; i < 4; i++) assert.equal((await s.call('GET', '/api/v1/me/export', { cookie: c.cat })).status, 200);
    assert.equal((await s.call('GET', '/api/v1/me/export', { cookie: c.cat })).json.error.code, 'too_many_exports');
  } finally { s.close(); }
});

test('Download my data also works for a recruiter, and brings the employer record', async () => {
  const { s, c } = await world();
  try {
    employer(s, 'emp1', 'boss@gmail.com');
    const owner = s.user('own-emp1', 'recruiter');
    const res = await s.call('GET', '/api/v1/me/export', { cookie: owner });
    assert.equal(res.status, 200);
    assert.equal(res.json.account.role, 'recruiter');
    assert.equal(res.json.employer.name, 'Acme Ltd');
    assert.deepEqual(res.json.exams, []);
    assert.ok(!res.text.includes('ann@example.com'));
    assert.equal((await s.call('GET', '/api/v1/me/export', { cookie: c.rev })).status, 200, 'a staff account can download its own record too');
  } finally { s.close(); }
});

test('Delete my data: nothing is left that is keyed to the person, and every table that names a person is covered', async () => {
  const { s, c } = await world();
  try {
    await attempt(s, c.cat, 10);
    const b = badgeOf(s, 'cat');
    s.app.db.prepare("INSERT INTO share_links (id, user_id, badge_ids, created_at, expires_at) VALUES ('L1', 'cat', ?, ?, ?)").run(JSON.stringify([b.id]), s.clock.t, s.clock.t + DAY);
    s.app.db.prepare("INSERT INTO sync_items (user_id, id, type, payload, client_at, received_at) VALUES ('cat', 'p1', 'practice_result', '{}', 1, 1)").run();
    s.app.db.prepare("INSERT INTO candidate_visibility (user_id, handle, updated_at) VALUES ('cat', 'sk-abcdefgh', 1)").run();
    practiceItem(s, 'pq1'); await s.call('POST', '/api/v1/reports', { cookie: c.cat, body: { kind: 'question', targetId: 'pq1', note: 'wrong' } });
    employer(s); s.app.db.prepare("INSERT INTO employer_views (employer_id, candidate_id, at) VALUES ('emp1', 'cat', 1)").run();
    assert.equal((await s.call('DELETE', '/api/v1/me', { cookie: c.cat })).status, 200);
    const personColumns = ['user_id', 'candidate_id', 'owner_id'];
    let checked = 0;
    for (const { name } of rows(s, "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")) {
      for (const col of rows(s, `PRAGMA table_info(${name})`).map((x) => x.name).filter((x) => personColumns.includes(x))) {
        assert.equal(count(s, `SELECT COUNT(*) n FROM ${name} WHERE ${col} = 'cat'`), 0, `${name}.${col}`);
        checked++;
      }
    }
    assert.ok(checked >= 10, `checked ${checked} columns`);
    assert.equal(count(s, "SELECT COUNT(*) n FROM reports WHERE reporter_id IS NOT NULL AND reporter_id = 'cat'"), 0);
    assert.equal(rows(s, "SELECT reporter_id FROM reports WHERE target_id = 'pq1'")[0].reporter_id, null, 'the report stays for staff, without the person');
    assert.equal((await s.call('GET', '/api/v1/me', { cookie: c.cat })).json.user, null);
  } finally { s.close(); }
});

// ---- Every staff action leaves a trail ----------------------------------------------------------------------------------------------
// The list below must cover every staff or admin endpoint that is not a plain read. A new one added to the contract without
// an entry here fails this test, so nobody can ship a staff action that skips the audit log.
const PROVEN_ELSEWHERE = { 'import.csv': 'test/content-routes.test.js', 'review.decide': 'test/content-routes.test.js' };
test('the audit-completeness gate: every staff write and every read of personal data writes an audit row', async () => {
  const writes = ENDPOINTS.filter((e) => ['staff', 'admin'].includes(e.who) && e.method !== 'GET' && e.built);
  const reads = ENDPOINTS.filter((e) => ['staff', 'admin'].includes(e.who) && e.method === 'GET' && e.built);
  const { s, c } = await world();
  try {
    // fixtures: a reported question, a hold, a contest, a badge, an employer, a job
    practiceItem(s, 'pq1', 'author1');
    for (const who of ['ann', 'bob']) await s.call('POST', '/api/v1/reports', { cookie: c[who], body: { kind: 'question', targetId: 'pq1' } });
    const hold = await attempt(s, c.ann, 10, { elapsedMs: 300 });
    const lost = await attempt(s, c.bob, 2);
    await s.call('POST', `/api/v1/attempts/${lost.a.id}/contest`, { cookie: c.bob, body: { note: 'Please look again.' } });
    await attempt(s, c.cat, 10);
    signInAgain(s, c);
    const badge = badgeOf(s, 'cat');
    employer(s);
    const job = (await s.call('POST', '/api/v1/staff/jobs', { cookie: c.adm, body: jobBody(s) })).json.job;
    const jobsAfterCreate = auditN(s, 'job.created');
    const id = (sql) => rows(s, sql)[0].id;
    const calls = {
      'queue.decide': () => s.call('POST', `/api/v1/staff/queue/report/${id("SELECT id FROM reports WHERE state = 'open' LIMIT 1")}/decide`, { cookie: c.rev, body: { decision: 'retire', reason: 'Confirmed wrong.' } }),
      'badges.revoke': () => s.call('POST', `/api/v1/staff/badges/${badge.id}/revoke`, { cookie: c.adm, body: { reason: 'Shared answers.' } }),
      'employers.decide': () => s.call('POST', '/api/v1/staff/employers/emp1/decide', { cookie: c.adm, body: { decision: 'approve' } }),
      'jobs.create': () => s.call('POST', '/api/v1/staff/jobs', { cookie: c.adm, body: jobBody(s, { title: 'Another listing' }) }),
      'jobs.patch': () => s.call('PATCH', `/api/v1/staff/jobs/${job.id}`, { cookie: c.adm, body: { company: 'Acme Two' } }),
      'jobs.expire': () => s.call('POST', `/api/v1/staff/jobs/${job.id}/expire`, { cookie: c.adm }),
    };
    const known = new Set([...Object.keys(calls), ...Object.keys(PROVEN_ELSEWHERE)]);
    assert.deepEqual(writes.map((e) => e.id).filter((x) => !known.has(x)), [], 'a staff write has no audit test: add it to this list');
    for (const [name, call] of Object.entries(calls)) {
      const before = count(s, 'SELECT COUNT(*) n FROM audit_log');
      const res = await call();
      assert.equal(res.status, 200 + (name === 'jobs.create' ? 1 : 0) - 0, `${name} answered ${res.status} ${res.text.slice(0, 120)}`);
      assert.ok(count(s, 'SELECT COUNT(*) n FROM audit_log') > before, `${name} wrote no audit row`);
    }
    // Decisions on a hold and a contest go through the same route.
    for (const [kind, table] of [['hold', 'holds'], ['contest', 'contests']]) {
      const before = count(s, 'SELECT COUNT(*) n FROM audit_log');
      const body = kind === 'hold' ? { decision: 'release', reason: 'Fits a fast reader.' } : { decision: 'upheld', reason: 'The question was fine.' };
      assert.equal((await s.call('POST', `/api/v1/staff/queue/${kind}/${id(`SELECT id FROM ${table} WHERE state = 'open' LIMIT 1`)}/decide`, { cookie: c.rev, body })).status, 200);
      assert.ok(count(s, 'SELECT COUNT(*) n FROM audit_log') > before, `${kind} decision wrote no audit row`);
    }
    void hold; void jobsAfterCreate;
    // Reads that show personal data or the trail itself.
    const personal = { 'queue.list': ['/api/v1/staff/queue?kind=hold', '/api/v1/staff/queue?kind=contest'], 'employers.list': ['/api/v1/staff/employers'], 'audit.list': ['/api/v1/staff/audit'], 'audit.csv': ['/api/v1/staff/audit.csv'] };
    // A fresh hold and contest so the reads have something to show.
    await attempt(s, s.user('dee'), 10, { elapsedMs: 300 });
    const lost2 = await attempt(s, s.user('eve'), 2);
    await s.call('POST', `/api/v1/attempts/${lost2.a.id}/contest`, { cookie: s.user('eve'), body: { note: 'Again.' } });
    signInAgain(s, c);
    for (const [name, paths] of Object.entries(personal)) {
      for (const p of paths) {
        const before = count(s, 'SELECT COUNT(*) n FROM audit_log');
        const res = await s.call('GET', p, { cookie: c.adm });
        assert.equal(res.status, 200, p);
        const shown = name !== 'queue.list' || JSON.parse(res.text).items.length > 0;
        if (shown) assert.ok(count(s, 'SELECT COUNT(*) n FROM audit_log') > before, `${p} is a read of personal data or of the trail and wrote no audit row`);
      }
    }
    const known2 = new Set([...Object.keys(personal), 'review.next', 'items.list', 'items.mine', 'content.report', 'jobs.staffList']);
    assert.deepEqual(reads.map((e) => e.id).filter((x) => !known2.has(x)), [], 'a staff read has not been classified: personal data (logged) or plain (listed here)');
  } finally { s.close(); }
});
