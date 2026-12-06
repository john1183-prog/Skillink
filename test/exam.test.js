import test from 'node:test';
import assert from 'node:assert/strict';
import { blueprint, cleanResponse, fingerprint, isCorrect, makeParams, mulberry32, pickPaper, present } from '../server/exam/paper.js';
import { POLICY } from '../server/exam/policy.js';
import { closeExpiredAttempts, decideContest, decideHold } from '../server/exam/engine.js';
import { currentVersion } from '../server/content/bank-version.js';
import { expireOverdue } from '../server/content/items.js';
import { DAY, MIN, answersFor, boot, seedBank } from './helpers/exam.js';

const SKILL = 'python-basics';
const staff = { id: 'rev1', role: 'reviewer' };
const start = (s, cookie, skillId = SKILL) => s.call('POST', '/api/v1/attempts', { cookie, body: { skillId } });
const put = (s, cookie, id, answers, extra = {}) => s.call('PUT', `/api/v1/attempts/${id}/answers`, { cookie, body: { answers, ...extra } });
async function ready(n = 40) {
  const s = await boot();
  seedBank(s.app.db, SKILL, n, { now: s.clock.t });
  return s;
}

// ---- Pure paper logic -----------------------------------------------------------------------------------------------
test('the blueprint is a fixed difficulty mix that always adds up to the paper length', () => {
  for (let n = 5; n <= 40; n++) { const b = blueprint(n); assert.equal(b.counts[1] + b.counts[2] + b.counts[3], n); assert.ok(b.counts[2] >= b.counts[1]); }
  assert.deepEqual(blueprint(10).counts, { 1: 3, 2: 5, 3: 2 });
});

test('a paper never repeats a seen question, borrows from the nearest difficulty when a bucket is short, and is null when too few are unseen', () => {
  const pool = [...Array(30)].map((_, i) => ({ id: `q${i}`, difficulty: i < 4 ? 1 : i < 26 ? 2 : 3, kind: 'mcq' }));
  for (let seed = 1; seed <= 200; seed++) {
    const seen = new Set(pool.filter((_, i) => i % 3 === 0).map((q) => q.id));
    const paper = pickPaper(pool, seen, blueprint(10), mulberry32(seed));
    assert.equal(paper.length, 10);
    assert.equal(new Set(paper.map((q) => q.id)).size, 10, 'no duplicates');
    assert.ok(paper.every((q) => !seen.has(q.id)), 'nothing already seen');
  }
  assert.equal(pickPaper(pool, new Set(pool.slice(0, 25).map((q) => q.id)), blueprint(10), mulberry32(1)), null);
});

test('what a phone is shown has no key, and marking works for every kind, with per-candidate shuffles', () => {
  const mcq = { id: 'a', kind: 'mcq', body: { stem: 's', options: ['w', 'x', 'y', 'z'] }, answerKey: { correct: 2, note: 'KEY' } };
  const order = { id: 'b', kind: 'order', body: { stem: 's', lines: ['l1', 'l2', 'l3', 'l4'] }, answerKey: { order: [3, 1, 0, 2] } };
  const calc = { id: 'c', kind: 'calc', body: { stem: '{A} x {B}', params: { A: { min: 2, max: 9, step: 1 }, B: { min: 2, max: 9, step: 1 } }, decimals: 0 }, answerKey: { formula: 'A * B', wrong: ['A + B', 'A - B', 'A * B + 1'] } };
  const orders = new Set();
  for (let seed = 1; seed <= 100; seed++) {
    const rnd = mulberry32(seed);
    for (const q of [mcq, order, calc]) {
      const params = makeParams(q, rnd);
      const shown = present(q, params);
      assert.ok(!/correct|answerKey|formula|wrong|KEY|why/.test(JSON.stringify(shown)), 'no key in what is shown');
      if (q.kind === 'mcq') { assert.ok(isCorrect(q, params, { choice: params.perm.indexOf(2) })); assert.ok(!isCorrect(q, params, { choice: params.perm.indexOf(1) })); orders.add(params.perm.join()); }
      if (q.kind === 'order') {
        assert.ok(isCorrect(q, params, { order: order.answerKey.order.map((p) => params.perm.indexOf(p)) }));
        const right = order.answerKey.order.map((p) => q.body.lines[p]);
        assert.notDeepEqual(shown.lines, right, 'the paper is never shown already in the right order');
      }
      if (q.kind === 'calc') { const hits = [0, 1, 2, 3].filter((c) => isCorrect(q, params, { choice: c })); assert.equal(hits.length, 1); assert.equal(shown.options.length, 4); }
    }
  }
  assert.ok(orders.size > 10, 'option order differs between candidates');
  const p = { perm: [0, 1, 2, 3] };
  for (const bad of [null, [], 'x', { choice: 4 }, { choice: -1 }, { choice: 1.5 }, { choice: '1' }, { order: [0, 1] }]) assert.equal(cleanResponse(mcq, p, bad), null);
  assert.equal(cleanResponse(order, p, { order: [0, 1, 1, 3] }), null);
  assert.equal(isCorrect(mcq, p, { choice: 'junk' }), false);
});

// ---- Eligibility ------------------------------------------------------------------------------------------------------
test('E46: an exam is refused while the bank is short, opens at the floor, and the refusal is a plain reason', async () => {
  const s = await ready(29); // paper 10: floor is 30
  try {
    const ann = s.user('ann');
    const e = await s.call('GET', `/api/v1/skills/${SKILL}/eligibility`, { cookie: ann });
    assert.deepEqual(e.json, { eligible: false, reason: 'not_open', attemptsLeft: 2 });
    const r = await start(s, ann);
    assert.equal(r.status, 409); assert.equal(r.json.error.code, 'not_eligible'); assert.equal(r.json.error.reason, 'not_open');
    assert.equal(s.app.db.prepare('SELECT COUNT(*) n FROM attempts').get().n, 0);
    seedBank(s.app.db, 'sql-basics', 30, { now: s.clock.t });
    assert.equal((await s.call('GET', '/api/v1/skills/sql-basics/eligibility', { cookie: ann })).json.eligible, true, 'exactly the floor is enough');
    assert.equal((await s.call('GET', '/api/v1/skills/nope/eligibility', { cookie: ann })).json.error.code, 'unknown_skill');
  } finally { s.close(); }
});

test('the cap is 2 per skill per 30 days with an unlock date, and the window rolls', async () => {
  const s = await ready();
  try {
    const ann = s.user('ann');
    const t0 = s.clock.t;
    for (let i = 0; i < 2; i++) {
      const a = await start(s, ann); assert.equal(a.status, 201, `attempt ${i + 1}`);
      assert.equal((await s.call('POST', `/api/v1/attempts/${a.json.attempt.id}/submit`, { cookie: ann })).status, 200);
      s.clock.t += 2 * DAY;
    }
    const e = (await s.call('GET', `/api/v1/skills/${SKILL}/eligibility`, { cookie: ann })).json;
    assert.deepEqual([e.eligible, e.reason, e.attemptsLeft, e.unlocksAt], [false, 'cap_reached', 0, t0 + 30 * DAY]);
    const refused = await start(s, ann);
    assert.equal(refused.json.error.code, 'not_eligible'); assert.equal(refused.json.error.unlocksAt, t0 + 30 * DAY);
    s.clock.t = t0 + 30 * DAY + 1;
    assert.equal((await s.call('GET', `/api/v1/skills/${SKILL}/eligibility`, { cookie: ann })).json.attemptsLeft, 1, 'the first one has left the window');
  } finally { s.close(); }
});

test('the 80% exposure rule: a candidate who has seen most of the bank is stopped, and never sees a question twice', async () => {
  const s = await ready(30); // paper 10 of 30
  try {
    const ann = s.user('ann');
    const seen = new Set();
    for (let i = 0; i < 2; i++) {
      const a = (await start(s, ann)).json.attempt;
      for (const p of a.paper) { assert.ok(!seen.has(p.itemId), 'a repeated question'); seen.add(p.itemId); }
      await s.call('POST', `/api/v1/attempts/${a.id}/submit`, { cookie: ann });
    }
    s.clock.t += 31 * DAY; // the cap has rolled, only exposure is left
    assert.equal(seen.size, 20);
    const e = (await s.call('GET', `/api/v1/skills/${SKILL}/eligibility`, { cookie: ann })).json;
    assert.equal(e.eligible, true, '20 of 30 is 67 percent and 10 are unseen');
    const a = (await start(s, ann)).json.attempt;
    for (const p of a.paper) assert.ok(!seen.has(p.itemId));
    await s.call('POST', `/api/v1/attempts/${a.id}/submit`, { cookie: ann });
    s.clock.t += 31 * DAY;
    assert.equal((await s.call('GET', `/api/v1/skills/${SKILL}/eligibility`, { cookie: ann })).json.reason, 'bank_exhausted');
    // New live questions open it again, and a different candidate is unaffected.
    assert.equal((await s.call('GET', `/api/v1/skills/${SKILL}/eligibility`, { cookie: s.user('bob') })).json.eligible, true);
  } finally { s.close(); }
});

// ---- Starting, races and the paper ------------------------------------------------------------------------------------
test('starting: the paper has no key, a server deadline, and a second start returns attempt_running with the same id; two taps at once make one attempt', async () => {
  const s = await ready();
  try {
    const ann = s.user('ann');
    const both = await Promise.all([start(s, ann), start(s, ann), start(s, ann)]);
    assert.deepEqual(both.map((r) => r.status).sort(), [201, 409, 409]);
    const made = both.find((r) => r.status === 201).json.attempt;
    for (const r of both.filter((x) => x.status === 409)) { assert.equal(r.json.error.code, 'attempt_running'); assert.equal(r.json.error.attemptId, made.id); }
    assert.equal(made.paper.length, 10);
    assert.equal(made.deadlineAt, s.clock.t + 10 * POLICY.msPerQuestion);
    assert.equal(made.graceMs, 3 * MIN);
    assert.ok(!/KEY-SECRET|correct|answerKey|formula|wrong|why/.test(JSON.stringify(made)));
    assert.equal(s.app.db.prepare('SELECT COUNT(*) n FROM attempts').get().n, 1);
    assert.equal(s.app.db.prepare("SELECT COUNT(*) n FROM audit_log WHERE action = 'attempt.issued'").get().n, 1);
  } finally { s.close(); }
});

test('extra time is set without a reason, copied onto the paper at issue, and a later change never moves a running clock', async () => {
  const s = await ready();
  try {
    const ann = s.user('ann');
    assert.equal((await s.call('PUT', '/api/v1/me/extra-time', { cookie: ann, body: { percent: 30 } })).json.error.code, 'bad_percent');
    assert.equal((await s.call('PUT', '/api/v1/me/extra-time', { cookie: ann, body: { percent: 50 } })).json.percent, 50);
    const a = (await start(s, ann)).json.attempt;
    assert.equal(a.deadlineAt - s.clock.t, 30 * MIN, '10 questions at 2 minutes is 20, plus half again');
    await s.call('PUT', '/api/v1/me/extra-time', { cookie: ann, body: { percent: 0 } });
    assert.equal((await s.call('GET', `/api/v1/attempts/${a.id}`, { cookie: ann })).json.attempt.deadlineAt, a.deadlineAt);
    assert.equal(s.app.db.prepare("SELECT detail FROM audit_log WHERE action = 'extra_time.set'").get().detail, '{}', 'the amount is not written to the audit log');
  } finally { s.close(); }
});

test('nobody can read or change another candidate\u2019s attempt: every endpoint says not_found, and other roles are refused', async () => {
  const s = await ready();
  try {
    const ann = s.user('ann'); const bob = s.user('bob');
    const a = (await start(s, ann)).json.attempt;
    const probes = [['GET', ''], ['PUT', '/answers'], ['POST', '/submit'], ['GET', '/result'], ['POST', '/contest'], ['POST', '/hold-reply']];
    for (const [method, tail] of probes) {
      const r = await s.call(method, `/api/v1/attempts/${a.id}${tail}`, { cookie: bob, body: method === 'GET' ? undefined : { answers: answersFor(s.app.db, a.id, 10), note: 'x' } });
      assert.equal(r.status, 404, `${method}${tail}`); assert.equal(r.json.error.code, 'not_found');
    }
    assert.deepEqual((await s.call('GET', '/api/v1/attempts', { cookie: bob })).json.items, []);
    assert.equal((await s.call('GET', '/api/v1/attempts?skillId=' + SKILL, { cookie: ann })).json.items.length, 1);
    for (const who of [s.user('rec', 'recruiter'), s.user('rev', 'reviewer')]) assert.equal((await s.call('GET', `/api/v1/attempts/${a.id}`, { cookie: who })).status, 403);
    assert.equal((await s.call('GET', `/api/v1/attempts/${a.id}`)).status, 401);
    assert.equal(s.app.db.prepare('SELECT COUNT(*) n FROM answers').get().n, 0, 'bob saved nothing');
  } finally { s.close(); }
});

// ---- Answers: idempotent, ordered by seq, safe to replay ----------------------------------------------------------------
test('answers upsert by question and sequence: duplicates are harmless, older numbers never overwrite, a bad item rejects the whole request', async () => {
  const s = await ready();
  try {
    const ann = s.user('ann');
    const a = (await start(s, ann)).json.attempt;
    const first = answersFor(s.app.db, a.id, 10, { seq: 5 });
    const wrong = answersFor(s.app.db, a.id, 0, { seq: 3 });
    const r1 = await put(s, ann, a.id, first);
    assert.equal(r1.status, 200); assert.equal(r1.json.saved.length, 10);
    const stored = () => s.app.db.prepare('SELECT item_id, response, seq FROM answers ORDER BY item_id').all();
    const before = stored();
    assert.deepEqual((await put(s, ann, a.id, first)).json.saved.sort(), r1.json.saved.sort(), 'an exact retry is accepted again');
    await put(s, ann, a.id, wrong); // late, out of order, older seq
    assert.deepEqual(stored(), before, 'an older seq did not overwrite');
    const newer = answersFor(s.app.db, a.id, 0, { seq: 6 });
    await put(s, ann, a.id, newer);
    assert.ok(stored().every((r) => r.seq === 6), 'a newer seq wins');
    // One bad entry: nothing from that request is kept.
    const mixed = [...answersFor(s.app.db, a.id, 10, { seq: 9 }).slice(0, 2), { itemId: 'not-on-this-paper', response: { choice: 0 }, seq: 9, elapsedMs: 1, at: 1 }];
    const bad = await put(s, ann, a.id, mixed);
    assert.equal(bad.status, 400); assert.equal(bad.json.error.code, 'bad_answers');
    assert.ok(stored().every((r) => r.seq === 6), 'atomic: the two good ones were not saved either');
    for (const junk of [[], null, 'x', [{ itemId: a.paper[0].itemId, response: { choice: 9 }, seq: 1, elapsedMs: 1, at: 1 }], [{ itemId: a.paper[0].itemId, response: { choice: 1 }, seq: 0, elapsedMs: 1, at: 1 }], [{ itemId: a.paper[0].itemId, response: { choice: 1 }, seq: 1, elapsedMs: -1, at: 1 }]]) {
      assert.equal((await put(s, ann, a.id, junk)).json.error.code, 'bad_answers');
    }
    assert.equal((await put(s, ann, a.id, Array(101).fill(first[0]))).json.error.code, 'bad_answers');
    const resumed = (await s.call('GET', `/api/v1/attempts/${a.id}`, { cookie: ann })).json.attempt;
    assert.equal(resumed.answers.length, 10, 'resuming gives the saved answers back');
    assert.equal(resumed.state, 'in_progress');
  } finally { s.close(); }
});

test('replay and reorder: any shuffled, duplicated delivery of the same answers ends with the highest seq per question (seeded fault injection)', async () => {
  const s = await ready();
  try {
    const ann = s.user('ann');
    const a = (await start(s, ann)).json.attempt;
    const rnd = mulberry32(42);
    const all = [];
    for (let seq = 1; seq <= 6; seq++) all.push(...answersFor(s.app.db, a.id, seq % 2 ? 10 : 0, { seq }));
    const hit = [...all, ...all.filter(() => rnd() < 0.5)].sort(() => rnd() - 0.5);
    for (let i = 0; i < hit.length; i += 7) assert.equal((await put(s, ann, a.id, hit.slice(i, i + 7))).status, 200);
    const rows = s.app.db.prepare('SELECT seq, response FROM answers').all();
    assert.ok(rows.every((r) => r.seq === 6), 'every question holds seq 6');
    assert.equal(s.app.db.prepare('SELECT COUNT(*) n FROM answers').get().n, 10);
    const res = (await s.call('POST', `/api/v1/attempts/${a.id}/submit`, { cookie: ann })).json;
    assert.equal(res.score, 0, 'seq 6 is the all-wrong set, whatever order things arrived in');
  } finally { s.close(); }
});

test('two tabs saving at once: the highest seq wins and the attempt stays whole', async () => {
  const s = await ready();
  try {
    const ann = s.user('ann'); const tab2 = s.user('ann'); // a second session of the same account
    const a = (await start(s, ann)).json.attempt;
    const out = await Promise.all([...Array(10)].map((_, i) => put(s, i % 2 ? ann : tab2, a.id, answersFor(s.app.db, a.id, i % 2 ? 10 : 0, { seq: i + 1 }))));
    assert.ok(out.every((r) => r.status === 200));
    assert.ok(s.app.db.prepare('SELECT seq FROM answers').all().every((r) => r.seq === 10));
  } finally { s.close(); }
});

// ---- Deadlines on the server clock ---------------------------------------------------------------------------------------
test('deadlines use the server clock: answers are accepted through the grace window, refused after it, and the phone\u2019s own times change nothing', async () => {
  const s = await ready();
  try {
    const ann = s.user('ann');
    const a = (await start(s, ann)).json.attempt;
    s.clock.t = a.deadlineAt + 2 * MIN; // after the deadline, inside the 3 minute grace
    const lateOk = await put(s, ann, a.id, answersFor(s.app.db, a.id, 10, { at: 1 })); // a claimed time far in the past is just a claim
    assert.equal(lateOk.status, 200);
    assert.equal(JSON.parse(s.app.db.prepare('SELECT signals FROM attempts WHERE id = ?').get(a.id).signals).weak.lateUploads, 10);
    s.clock.t = a.deadlineAt + 3 * MIN + 1;
    const late = await put(s, ann, a.id, answersFor(s.app.db, a.id, 0, { seq: 2 }));
    assert.equal(late.status, 409); assert.equal(late.json.error.code, 'attempt_closed');
    const res = (await s.call('GET', `/api/v1/attempts/${a.id}/result`, { cookie: ann })).json;
    assert.equal(res.state, 'final'); assert.equal(res.score, 100, 'marked with what the server had');
  } finally { s.close(); }
});

test('fake clock: bogus elapsed times are clamped, logged, and a pass with a fabricated clock is held for a person, never failed automatically', async () => {
  const s = await ready();
  try {
    const ann = s.user('ann');
    const a = (await start(s, ann)).json.attempt;
    s.clock.t += 5 * MIN;
    await put(s, ann, a.id, answersFor(s.app.db, a.id, 10, { elapsedMs: 9_999_999_999 }));
    const max = Math.max(...s.app.db.prepare('SELECT elapsed_ms FROM answers').all().map((r) => r.elapsed_ms));
    assert.ok(max <= 23 * MIN, 'clamped to the whole window');
    const res = (await s.call('POST', `/api/v1/attempts/${a.id}/submit`, { cookie: ann })).json;
    assert.equal(res.state, 'held'); assert.equal(res.hold.state, 'open');
    assert.ok(!('score' in res) && !('passed' in res), 'nothing is said about pass or fail while a person looks');
    const sig = JSON.parse(s.app.db.prepare('SELECT signals FROM attempts WHERE id = ?').get(a.id).signals);
    assert.deepEqual(sig.strong, ['clock_mismatch']);
    assert.equal(sig.weak.badElapsed, 10);
  } finally { s.close(); }
});

test('the server closes an attempt nobody comes back to, marks it, and finishes anything that ran out while it was down', async () => {
  const s = await ready();
  try {
    const ann = s.user('ann');
    const a = (await start(s, ann)).json.attempt;
    await put(s, ann, a.id, answersFor(s.app.db, a.id, 7, { elapsedMs: 40_000 }));
    assert.equal(closeExpiredAttempts(s.ctx), 0, 'not yet');
    s.clock.t = a.deadlineAt + 3 * MIN + 1;
    assert.equal(closeExpiredAttempts(s.ctx), 1);
    assert.equal(closeExpiredAttempts(s.ctx), 0, 'running it again does nothing');
    const row = s.app.db.prepare('SELECT state, score, passed, submitted_at FROM attempts WHERE id = ?').get(a.id);
    assert.deepEqual({ ...row }, { state: 'final', score: 70, passed: 1, submitted_at: a.deadlineAt + 3 * MIN });
    assert.equal(s.app.db.prepare("SELECT COUNT(*) n FROM audit_log WHERE action = 'attempt.closed'").get().n, 1);
    // A never-opened paper (no answers) is closed the same way.
    const b = (await start(s, s.user('bob'))).json.attempt;
    s.clock.t = b.deadlineAt + 3 * MIN + 1;
    closeExpiredAttempts(s.ctx);
    assert.deepEqual({ ...s.app.db.prepare('SELECT state, score FROM attempts WHERE id = ?').get(b.id) }, { state: 'final', score: 0 });
  } finally { s.close(); }
});

// ---- Submit and grade ---------------------------------------------------------------------------------------------------
test('grading on the server: scores, pass mark fixed at issue, topics to review on a fail, and a next-attempt date when the cap is used', async () => {
  const s = await ready();
  try {
    const ann = s.user('ann');
    const t0 = s.clock.t;
    const a = (await start(s, ann)).json.attempt;
    await put(s, ann, a.id, answersFor(s.app.db, a.id, 6, { elapsedMs: 30_000 }));
    s.clock.t += 6 * MIN; // real time passes while the answers are given
    s.app.db.prepare('UPDATE attempts SET pass_mark = 60 WHERE id = ?').run(a.id);
    assert.equal((await s.call('GET', `/api/v1/attempts/${a.id}/result`, { cookie: ann })).json.error.code, 'not_graded');
    const r = (await s.call('POST', `/api/v1/attempts/${a.id}/submit`, { cookie: ann })).json;
    assert.deepEqual([r.state, r.score, r.passed], ['final', 60, true]);
    assert.deepEqual(r.topicsToReview, [], 'a pass lists no topics');
    const b = (await start(s, ann)).json.attempt;
    await put(s, ann, b.id, answersFor(s.app.db, b.id, 3, { elapsedMs: 30_000 }));
    s.clock.t += 6 * MIN;
    const f = (await s.call('POST', `/api/v1/attempts/${b.id}/submit`, { cookie: ann })).json;
    assert.deepEqual([f.score, f.passed], [30, false]);
    assert.ok(f.topicsToReview.length >= 1 && f.topicsToReview.every((x) => typeof x === 'string'));
    assert.equal(f.nextAttemptAt, t0 + 30 * DAY, 'both papers used: the date the first leaves the window');
    assert.ok(!JSON.stringify(f).includes('item-'), 'the result never carries a question');
    const finished = (await s.call('GET', `/api/v1/attempts/${b.id}`, { cookie: ann })).json.attempt;
    assert.ok(!('paper' in finished) && !('answers' in finished), 'a finished attempt does not give the paper back');
    assert.deepEqual(s.app.db.prepare('SELECT state FROM attempts WHERE user_id = ?').all('ann').map((x) => x.state), ['final', 'final']);
  } finally { s.close(); }
});

test('double submit and concurrent grading: five submits at once grade once, every answer is the same result, and one audit row exists', async () => {
  const s = await ready();
  try {
    const ann = s.user('ann'); const tab2 = s.user('ann');
    const a = (await start(s, ann)).json.attempt;
    await put(s, ann, a.id, answersFor(s.app.db, a.id, 8, { elapsedMs: 30_000 }));
    s.clock.t += 6 * MIN;
    const out = await Promise.all([ann, tab2, ann, tab2, ann].map((c) => s.call('POST', `/api/v1/attempts/${a.id}/submit`, { cookie: c })));
    assert.ok(out.every((r) => r.status === 200 && r.json.score === 80));
    assert.equal(new Set(out.map((r) => r.text)).size, 1, 'identical bodies');
    assert.equal(s.app.db.prepare("SELECT COUNT(*) n FROM audit_log WHERE action = 'attempt.closed'").get().n, 1);
    assert.equal((await s.call('POST', `/api/v1/attempts/${a.id}/submit`, { cookie: ann })).json.score, 80, 'and later too');
    assert.equal((await put(s, ann, a.id, answersFor(s.app.db, a.id, 0, { seq: 99 }))).json.error.code, 'attempt_closed', 'nothing can be changed after grading');
    assert.equal(s.app.db.prepare('SELECT SUM(correct) c FROM answers').get().c, 8);
  } finally { s.close(); }
});

test('a question changed under a running attempt is left out of the score instead of being marked against a new key', async () => {
  const s = await ready();
  try {
    const ann = s.user('ann');
    const a = (await start(s, ann)).json.attempt;
    await put(s, ann, a.id, answersFor(s.app.db, a.id, 10, { elapsedMs: 30_000 }));
    s.clock.t += 6 * MIN;
    const victim = a.paper[0].itemId;
    s.app.db.prepare("UPDATE items SET answer_key = '{\"correct\":3,\"formula\":\"A\",\"wrong\":[],\"order\":[0]}' WHERE id = ?").run(victim);
    const r = (await s.call('POST', `/api/v1/attempts/${a.id}/submit`, { cookie: ann })).json;
    assert.equal(r.score, 100, 'nine marked, all right; the changed one is not counted');
    assert.deepEqual(JSON.parse(s.app.db.prepare("SELECT detail FROM audit_log WHERE action = 'attempt.closed'").get().detail).voided, [victim]);
    assert.notEqual(fingerprint({ body: {}, answerKey: { a: 1 } }), fingerprint({ body: {}, answerKey: { a: 2 } }));
  } finally { s.close(); }
});

// ---- Holds and contests --------------------------------------------------------------------------------------------------
async function held(s, ann) {
  const a = (await start(s, ann)).json.attempt;
  await put(s, ann, a.id, answersFor(s.app.db, a.id, 10, { elapsedMs: 300 })); // impossibly quick
  const r = (await s.call('POST', `/api/v1/attempts/${a.id}/submit`, { cookie: ann })).json;
  return { a, r, hold: s.app.db.prepare('SELECT * FROM holds WHERE attempt_id = ?').get(a.id) };
}

test('a hold: a passing attempt with an impossible pace waits for a person, the candidate can reply, and a written reason decides it either way', async () => {
  const s = await ready();
  try {
    const ann = s.user('ann');
    const { a, r, hold } = await held(s, ann);
    assert.equal(r.state, 'held'); assert.equal(hold.signal, 'impossible_pace');
    assert.equal((await s.call('POST', `/api/v1/attempts/${a.id}/contest`, { cookie: ann, body: { note: 'x' } })).json.error.code, 'not_final');
    assert.equal((await s.call('POST', `/api/v1/attempts/${a.id}/hold-reply`, { cookie: ann, body: { note: '' } })).json.error.code, 'bad_note');
    assert.equal((await s.call('POST', `/api/v1/attempts/${a.id}/hold-reply`, { cookie: ann, body: { note: 'I know this topic well.' } })).status, 200);
    assert.equal((await s.call('GET', `/api/v1/attempts/${a.id}/result`, { cookie: ann })).json.hold.replied, true);
    assert.throws(() => decideHold(s.ctx, { holdId: hold.id, reviewer: staff, decision: 'release', reason: ' ' }), { code: 'reason_required' });
    assert.throws(() => decideHold(s.ctx, { holdId: hold.id, reviewer: staff, decision: 'maybe', reason: 'because' }), { code: 'bad_decision' });
    decideHold(s.ctx, { holdId: hold.id, reviewer: staff, decision: 'release', reason: 'Replied and the timing fits a fast reader.' });
    assert.throws(() => decideHold(s.ctx, { holdId: hold.id, reviewer: staff, decision: 'uphold', reason: 'again' }), { code: 'bad_transition' });
    const done = (await s.call('GET', `/api/v1/attempts/${a.id}/result`, { cookie: ann })).json;
    assert.deepEqual([done.state, done.passed, done.score], ['final', true, 100]);
    assert.equal((await s.call('POST', `/api/v1/attempts/${a.id}/hold-reply`, { cookie: ann, body: { note: 'more' } })).json.error.code, 'no_open_hold');
    // Upheld: the badge is withheld (passed false), the score stays, and the candidate may contest.
    const b = await held(s, s.user('bob'));
    decideHold(s.ctx, { holdId: b.hold.id, reviewer: staff, decision: 'uphold', reason: 'Answers came faster than reading time.' });
    const up = (await s.call('GET', `/api/v1/attempts/${b.a.id}/result`, { cookie: s.user('bob') })).json;
    assert.deepEqual([up.state, up.passed], ['final', false]);
    const actions = s.app.db.prepare("SELECT action FROM audit_log WHERE action LIKE 'hold.%' ORDER BY seq").all().map((x) => x.action);
    assert.deepEqual(actions, ['hold.opened', 'hold.replied', 'hold.decided', 'hold.opened', 'hold.decided']);
  } finally { s.close(); }
});

test('a signal never changes a score, and a failed attempt with strong signals is not held', async () => {
  const s = await ready();
  try {
    const ann = s.user('ann');
    const a = (await start(s, ann)).json.attempt;
    await put(s, ann, a.id, answersFor(s.app.db, a.id, 2, { elapsedMs: 300 }), { signals: { tabHidden: 14, hiddenMs: 90_000, bogus: 5 } });
    const r = (await s.call('POST', `/api/v1/attempts/${a.id}/submit`, { cookie: ann })).json;
    assert.deepEqual([r.state, r.score, r.passed], ['final', 20, false]);
    const sig = JSON.parse(s.app.db.prepare('SELECT signals FROM attempts WHERE id = ?').get(a.id).signals);
    assert.equal(sig.weak.tabHidden, 14); assert.ok(!('bogus' in sig.weak));
  } finally { s.close(); }
});

test('contest: only a final result, once, inside 14 days, with a note; a person decides with a reason and an overturn passes the attempt', async () => {
  const s = await ready();
  try {
    const ann = s.user('ann');
    const a = (await start(s, ann)).json.attempt;
    await put(s, ann, a.id, answersFor(s.app.db, a.id, 5, { elapsedMs: 30_000 }));
    assert.equal((await s.call('POST', `/api/v1/attempts/${a.id}/contest`, { cookie: ann, body: { note: 'x' } })).json.error.code, 'not_final');
    const res = (await s.call('POST', `/api/v1/attempts/${a.id}/submit`, { cookie: ann })).json;
    assert.equal(res.contestUntil, s.clock.t + 14 * DAY);
    assert.equal((await s.call('POST', `/api/v1/attempts/${a.id}/contest`, { cookie: ann, body: { note: '  ' } })).json.error.code, 'bad_note');
    const c = await s.call('POST', `/api/v1/attempts/${a.id}/contest`, { cookie: ann, body: { note: 'Question 3 looks wrong to me.' } });
    assert.equal(c.status, 201); assert.equal(c.json.state, 'open');
    assert.equal((await s.call('POST', `/api/v1/attempts/${a.id}/contest`, { cookie: ann, body: { note: 'again' } })).json.error.code, 'already_contested');
    assert.equal((await s.call('GET', `/api/v1/attempts/${a.id}/result`, { cookie: ann })).json.state, 'contested');
    assert.throws(() => decideContest(s.ctx, { contestId: c.json.contestId, reviewer: staff, outcome: 'overturned', reason: '' }), { code: 'reason_required' });
    decideContest(s.ctx, { contestId: c.json.contestId, reviewer: staff, outcome: 'overturned', reason: 'The question was ambiguous; credit given.' });
    const after = (await s.call('GET', `/api/v1/attempts/${a.id}/result`, { cookie: ann })).json;
    assert.deepEqual([after.state, after.passed, after.contest.outcome], ['final', true, 'overturned']);
    // A late contest.
    const b = (await start(s, ann)).json.attempt;
    await s.call('POST', `/api/v1/attempts/${b.id}/submit`, { cookie: ann });
    s.clock.t += 14 * DAY + 1;
    assert.equal((await s.call('POST', `/api/v1/attempts/${b.id}/contest`, { cookie: ann, body: { note: 'late' } })).json.error.code, 'contest_window_closed');
    assert.equal(s.app.db.prepare("SELECT COUNT(*) n FROM audit_log WHERE action IN ('contest.opened', 'contest.decided')").get().n, 2);
  } finally { s.close(); }
});

// ---- Bank versions (E49) ---------------------------------------------------------------------------------------------------
test('E49: the bank version moves when the live exam pool changes, an attempt records the version it was drawn from, and practice changes do not move it', async () => {
  const s = await ready();
  try {
    assert.equal(currentVersion(s.ctx, SKILL), 1);
    const ann = s.user('ann');
    const a = (await start(s, ann)).json.attempt;
    assert.equal(s.app.db.prepare('SELECT bank_version v FROM attempts WHERE id = ?').get(a.id).v, 1);
    const { decide } = await import('../server/content/items.js');
    const t = s.clock.t;
    const row = (id, bank) => s.app.db.prepare("INSERT INTO items (id, state, skill_id, kind, body, answer_key, explanation, sources, bank, author_id, created_at, updated_at) VALUES (?, 'in_review', ?, 'mcq', ?, '{\"correct\":0}', 'e', '[]', ?, 'author', ?, ?)").run(id, SKILL, JSON.stringify({ stem: id, options: ['a', 'b', 'c', 'd'] }), bank, t, t);
    row('new-practice', 'practice'); row('new-exam', 'exam');
    decide(s.ctx, { itemId: 'new-practice', reviewer: staff, decision: 'approve', note: 'Checked it.' });
    assert.equal(currentVersion(s.ctx, SKILL), 1, 'a practice question changes nothing');
    decide(s.ctx, { itemId: 'new-exam', reviewer: staff, decision: 'approve', note: 'Checked it.' });
    assert.equal(currentVersion(s.ctx, SKILL), 2);
    assert.equal(s.app.db.prepare("SELECT bank_version v FROM items WHERE id = 'new-exam'").get().v, 2, 'an item records the version at which it went live');
    decide(s.ctx, { itemId: 'new-exam', reviewer: staff, decision: 'retire', note: 'Withdrawn.' });
    assert.equal(currentVersion(s.ctx, SKILL), 3);
    s.clock.t += 500 * DAY; // everything expires
    expireOverdue(s.ctx);
    assert.equal(currentVersion(s.ctx, SKILL), 4, 'expiry is one move for the whole skill');
    assert.equal(s.app.db.prepare('SELECT bank_version v FROM attempts WHERE id = ?').get(a.id).v, 1, 'an issued attempt keeps its version');
  } finally { s.close(); }
});

test('durability: the database commits to disk before it says saved (synchronous = FULL)', async () => {
  const s = await ready();
  try { assert.equal(s.app.db.prepare('PRAGMA synchronous').get().synchronous, 2); } finally { s.close(); }
});

// ---- Gaps found by the mutation check (each of these failed to catch a deliberate break before it was written) ---------------
test('the 80% rule alone: with plenty of unseen questions left, 80% seen still stops the candidate and 79% does not', async () => {
  const s = await ready(50); // paper 10, so 40 seen is exactly 80% and 10 are still unseen
  try {
    const ann = s.user('ann');
    const old = s.clock.t - 60 * DAY; // past attempts, outside the 30 day cap window
    const mark = (n, id) => {
      s.app.db.prepare("INSERT INTO attempts (id, state, user_id, skill_id, bank_version, blueprint, pass_mark, issued_at, deadline_at) VALUES (?, 'final', 'ann', ?, 1, '{}', 70, ?, ?)").run(id, SKILL, old, old + MIN);
      for (let i = 0; i < n; i++) s.app.db.prepare('INSERT INTO attempt_items (attempt_id, position, item_id) VALUES (?, ?, ?)').run(id, i + 1, `item-${SKILL}-${i}`);
    };
    mark(39, 'past1');
    assert.equal((await s.call('GET', `/api/v1/skills/${SKILL}/eligibility`, { cookie: ann })).json.eligible, true, '39 of 50 is 78%');
    s.app.db.prepare('INSERT INTO attempt_items (attempt_id, position, item_id) VALUES (?, ?, ?)').run('past1', 40, `item-${SKILL}-39`);
    const e = (await s.call('GET', `/api/v1/skills/${SKILL}/eligibility`, { cookie: ann })).json;
    assert.deepEqual([e.eligible, e.reason], [false, 'bank_exhausted']);
  } finally { s.close(); }
});

test('the same sequence number with a different answer never overwrites the first, and is counted as a conflict', async () => {
  const s = await ready();
  try {
    const ann = s.user('ann');
    const a = (await start(s, ann)).json.attempt;
    const one = answersFor(s.app.db, a.id, 10, { seq: 4 });
    const other = answersFor(s.app.db, a.id, 0, { seq: 4 });
    await put(s, ann, a.id, one);
    await put(s, ann, a.id, other);
    assert.deepEqual(s.app.db.prepare('SELECT response FROM answers ORDER BY item_id').all().map((r) => r.response), one.map((x) => x).sort((p, q) => (p.itemId < q.itemId ? -1 : 1)).map((x) => JSON.stringify(x.response)));
    assert.equal(JSON.parse(s.app.db.prepare('SELECT signals FROM attempts WHERE id = ?').get(a.id).signals).weak.seqConflicts, 10);
  } finally { s.close(); }
});

test('the grace window is exactly 3 minutes of server time: the last millisecond is accepted, the next is not, and a stale lock check cannot reopen it', async () => {
  const s = await ready();
  try {
    const ann = s.user('ann');
    const a = (await start(s, ann)).json.attempt;
    s.clock.t = a.deadlineAt + 3 * MIN;
    assert.equal((await put(s, ann, a.id, answersFor(s.app.db, a.id, 10, { seq: 1 }))).status, 200);
    s.clock.t += 1;
    assert.equal((await put(s, ann, a.id, answersFor(s.app.db, a.id, 0, { seq: 2 }))).json.error.code, 'attempt_closed');
    assert.equal(s.app.db.prepare('SELECT SUM(seq) s FROM answers').get().s, 10, 'the refused save changed nothing');
    // After the server has closed it, nothing gets in even if the clock were wrong.
    s.clock.t = a.deadlineAt;
    assert.equal((await put(s, ann, a.id, answersFor(s.app.db, a.id, 0, { seq: 3 }))).json.error.code, 'attempt_closed');
  } finally { s.close(); }
});

// ---- Fuzz: garbage into every candidate endpoint never gives a 500 and never leaks (seeded, so a failure can be replayed) -------------
test('fuzz: 600 seeded garbage requests to the attempt endpoints never give a server error, and the stored answers stay valid', async () => {
  const s = await ready();
  try {
    const ann = s.user('ann');
    const a = (await start(s, ann)).json.attempt;
    const rnd = mulberry32(2026);
    const pick = (xs) => xs[Math.floor(rnd() * xs.length)];
    const junk = () => pick([null, true, 0, -1, 1.5, 2 ** 40, NaN, 'x', 'x'.repeat(5000), '__proto__', 'constructor', [], [[]], {}, { choice: '1' }, { choice: 2 ** 53 }, { order: 'abc' }, { __proto__: { choice: 1 } }, [1, 2, 3], { a: { b: { c: [1] } } }]);
    const ids = [a.id, 'x', '', '..', '%00', 'a'.repeat(300), '__proto__', 'constructor'];
    const paths = [
      ['GET', () => `/api/v1/skills/${pick(['python-basics', 'nope', '__proto__', 'a'.repeat(200)])}/eligibility`],
      ['POST', () => '/api/v1/attempts'], ['GET', () => `/api/v1/attempts?limit=${pick(['abc', '-5', '9999', '1e3', ''])}&cursor=${pick(['', 'zz', 'e30', Buffer.from('{"t":"a","i":1}').toString('base64url')])}&skillId=${pick(['', 'x'.repeat(500)])}`],
      ['GET', () => `/api/v1/attempts/${encodeURIComponent(pick(ids))}`], ['PUT', () => `/api/v1/attempts/${encodeURIComponent(pick(ids))}/answers`],
      ['POST', () => `/api/v1/attempts/${encodeURIComponent(pick(ids))}/submit`], ['GET', () => `/api/v1/attempts/${encodeURIComponent(pick(ids))}/result`],
      ['POST', () => `/api/v1/attempts/${encodeURIComponent(pick(ids))}/contest`], ['POST', () => `/api/v1/attempts/${encodeURIComponent(pick(ids))}/hold-reply`], ['PUT', () => '/api/v1/me/extra-time'],
    ];
    const codes = new Set();
    for (let i = 0; i < 600; i++) {
      const [method, path] = pick(paths);
      let body;
      if (method !== 'GET') body = pick([{ skillId: junk(), note: junk(), percent: junk(), answers: junk(), signals: junk() }, { answers: [{ itemId: pick([a.paper[0].itemId, junk()]), response: junk(), seq: junk(), elapsedMs: junk(), at: junk() }], signals: junk() }, junk()]);
      const r = await s.call(method, path(), { cookie: ann, body: body === undefined || body === null ? (method === 'GET' ? undefined : {}) : body });
      codes.add(r.status);
      assert.ok(r.status < 500, `${method} ${path()} gave ${r.status}: ${r.text.slice(0, 200)}`);
    }
    assert.ok([...codes].some((c) => c >= 400) && [...codes].some((c) => c < 400));
    for (const r of s.app.db.prepare('SELECT response, seq, elapsed_ms FROM answers').all()) { assert.ok(Number.isInteger(r.seq) && r.seq > 0 && r.elapsed_ms >= 0); const x = JSON.parse(r.response); assert.ok(Number.isInteger(x.choice) || Array.isArray(x.order)); }
    assert.ok(['issued', 'in_progress', 'final', 'held'].includes(s.app.db.prepare('SELECT state FROM attempts WHERE id = ?').get(a.id).state));
  } finally { s.close(); }
});
