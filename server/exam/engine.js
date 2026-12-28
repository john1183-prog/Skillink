// The exam engine (chat 5). Attempts that are fair, safe and retry-proof. Nothing here knows about HTTP beyond HttpError.
// Rules that hold everywhere in this file:
//  - the server clock (ctx.now) decides every deadline; the phone's clock is only ever a claim;
//  - a record that is not the caller's is not_found, because every lookup is scoped by owner in the query;
//  - there is never an await between BEGIN and COMMIT, so one process cannot interleave two writers, and BEGIN IMMEDIATE
//    makes a second process wait for the first;
//  - the answer key stays in this module: what leaves it is built by present() and by the result views below.
import { randomBytes, randomInt } from 'node:crypto';
import { audit } from '../lib/audit.js';
import { HttpError } from '../lib/http.js';
import { loadContent } from '../content/load.js';
import { contentReport, expireOverdue } from '../content/items.js';
import { examPool } from '../content/exam-bank.js';
import { currentVersion } from '../content/bank-version.js';
import { badgeIdForAttempt, issueSafely } from '../credentials/badges.js';
import { canMove } from '../../web/js/shared/states.js';
import { POLICY, TOPIC_LABELS } from './policy.js';
import { blueprint, cleanResponse, fingerprint, isCorrect, makeParams, mulberry32, pickPaper, present } from './paper.js';

const RUNNING = ['issued', 'in_progress'];
const newAttemptId = () => randomBytes(16).toString('base64url');
const json = (s) => JSON.parse(s);
const text = (v, min, max) => (typeof v === 'string' && v.trim().length >= min && v.trim().length <= max ? v.trim() : null);

function skillOrThrow(skillId) {
  const skill = loadContent().skills.find((s) => s.id === skillId);
  if (!skill) throw new HttpError(404, 'unknown_skill', 'There is no such skill.');
  return skill;
}
// Throws if a chain of moves is not allowed by the state machine in the design lock (section 6).
function path(...states) { for (let i = 1; i < states.length; i++) if (!canMove('attempt', states[i - 1], states[i])) throw new Error(`illegal attempt move ${states[i - 1]} -> ${states[i]}`); }
const mergeSignals = (raw, patch) => {
  const s = json(raw || '{}');
  s.weak = { ...(s.weak || {}) };
  for (const [k, v] of Object.entries(patch.weak || {})) s.weak[k] = patch.max ? Math.max(s.weak[k] || 0, v) : (s.weak[k] || 0) + v;
  if (patch.strong) s.strong = [...new Set([...(s.strong || []), ...patch.strong])];
  return JSON.stringify(s);
};

// ---- Eligibility ------------------------------------------------------------------------------------------------
function assess(ctx, user, skill) {
  const { db, now } = ctx;
  const t = now();
  const used = db.prepare('SELECT issued_at FROM attempts WHERE user_id = ? AND skill_id = ? AND issued_at > ? ORDER BY issued_at').all(user.id, skill.id, t - POLICY.capWindowMs);
  const out = { eligible: false, attemptsLeft: Math.max(0, POLICY.capAttempts - used.length) };
  const running = db.prepare(`SELECT id FROM attempts WHERE user_id = ? AND skill_id = ? AND state IN ('issued', 'in_progress')`).get(user.id, skill.id);
  if (running) return { ...out, reason: 'attempt_running', attemptId: running.id };
  // E46: a skill whose exam bank is short of the 3 times floor is never opened.
  if (contentReport(ctx).skills.find((s) => s.skillId === skill.id)?.status === 'short') return { ...out, reason: 'not_open' };
  if (used.length >= POLICY.capAttempts) return { ...out, reason: 'cap_reached', unlocksAt: used[used.length - POLICY.capAttempts].issued_at + POLICY.capWindowMs };
  const pool = examPool(ctx, skill.id);
  const seen = new Set(db.prepare('SELECT DISTINCT ai.item_id FROM attempt_items ai JOIN attempts a ON a.id = ai.attempt_id WHERE a.user_id = ? AND a.skill_id = ?').all(user.id, skill.id).map((r) => r.item_id));
  const seenShare = pool.length ? pool.filter((q) => seen.has(q.id)).length / pool.length : 1;
  const unseen = pool.filter((q) => !seen.has(q.id)).length;
  if (seenShare >= POLICY.exposureStop || unseen < skill.paper) return { ...out, reason: 'bank_exhausted' };
  return { ...out, eligible: true, pool, seen };
}
const MESSAGES = {
  attempt_running: 'You already have an exam open for this skill. Continue it.',
  not_open: 'This exam is not open yet. We are still preparing its questions. Practice in the meantime.',
  cap_reached: 'You have used both attempts for this skill in the last 30 days. You can try again on the date shown.',
  bank_exhausted: 'You have already seen most of the questions for this skill. New ones are added regularly, so check back soon.',
};

export function eligibility(ctx, user, skillId) {
  const skill = skillOrThrow(skillId);
  closeExpiredAttempts(ctx, user.id);
  expireOverdue(ctx);
  const { eligible, reason, unlocksAt, attemptsLeft, attemptId } = assess(ctx, user, skill);
  return { eligible, ...(reason ? { reason } : {}), ...(unlocksAt ? { unlocksAt } : {}), attemptsLeft, ...(attemptId ? { attemptId } : {}) };
}

// ---- Starting ---------------------------------------------------------------------------------------------------
const paperRows = (db, id) => db.prepare('SELECT ai.position, ai.item_id, ai.params, i.kind, i.body, i.answer_key FROM attempt_items ai JOIN items i ON i.id = ai.item_id WHERE ai.attempt_id = ? ORDER BY ai.position').all(id);
const asQuestion = (r) => ({ id: r.item_id, kind: r.kind, body: json(r.body), answerKey: json(r.answer_key) });

// What a running attempt looks like to its owner: the paper with no key, the saved answers, and the clocks.
function runningView(ctx, a) {
  const rows = paperRows(ctx.db, a.id);
  const answers = ctx.db.prepare('SELECT item_id, response, seq FROM answers WHERE attempt_id = ?').all(a.id);
  return {
    id: a.id, skillId: a.skill_id, state: a.state, issuedAt: a.issued_at, deadlineAt: a.deadline_at, graceMs: POLICY.graceMs, serverNow: ctx.now(),
    paper: rows.map((r) => ({ position: r.position, itemId: r.item_id, kind: r.kind, body: present(asQuestion(r), json(r.params)) })),
    answers: answers.map((r) => ({ itemId: r.item_id, response: json(r.response), seq: r.seq })),
  };
}

// Bank scraping cannot be stopped outright by a small bank, so it is made visible (E57): when more than half of a skill's
// live bank has been served to anyone inside 24 hours, staff get one audit row a day and can add or rotate questions.
function watchExposure({ db }, skillId, poolSize, t) {
  const served = db.prepare('SELECT COUNT(DISTINCT ai.item_id) n FROM attempt_items ai JOIN attempts a ON a.id = ai.attempt_id WHERE a.skill_id = ? AND a.issued_at > ?').get(skillId, t - 86_400_000).n;
  if (served / poolSize < POLICY.exposureWatch) return;
  if (db.prepare("SELECT 1 FROM audit_log WHERE action = 'bank.exposure_high' AND subject_id = ? AND at > ?").get(skillId, t - 86_400_000)) return;
  db.prepare('INSERT INTO audit_log (at, actor_id, actor_role, action, subject_type, subject_id, detail) VALUES (?, NULL, ?, ?, ?, ?, ?)').run(t, 'system', 'bank.exposure_high', 'skill', skillId, JSON.stringify({ served, pool: poolSize }));
}

export function startAttempt(ctx, user, skillId) {
  const skill = skillOrThrow(skillId);
  closeExpiredAttempts(ctx, user.id);
  expireOverdue(ctx);
  const { db, now } = ctx;
  db.exec('BEGIN IMMEDIATE');
  try {
    const e = assess(ctx, user, skill); // checked again inside the lock, so two taps or two tabs cannot both start one
    if (!e.eligible) {
      const extra = { reason: e.reason, ...(e.unlocksAt ? { unlocksAt: e.unlocksAt } : {}), ...(e.attemptId ? { attemptId: e.attemptId } : {}) };
      throw new HttpError(409, e.reason === 'attempt_running' ? 'attempt_running' : 'not_eligible', MESSAGES[e.reason], extra);
    }
    const seed = randomInt(1, 2 ** 31 - 1);
    const rnd = mulberry32(seed);
    const bp = blueprint(skill.paper);
    const picked = pickPaper(e.pool, e.seen, bp, rnd);
    if (!picked) throw new HttpError(409, 'not_eligible', MESSAGES.bank_exhausted, { reason: 'bank_exhausted' });
    const t = now();
    const pct = db.prepare('SELECT extra_time_pct FROM users WHERE id = ?').get(user.id)?.extra_time_pct ?? 0;
    const base = skill.paper * POLICY.msPerQuestion;
    const extra = Math.round((base * pct) / 100);
    const id = newAttemptId();
    const version = currentVersion(ctx, skill.id);
    db.prepare('INSERT INTO attempts (id, user_id, skill_id, bank_version, blueprint, pass_mark, extra_time_ms, issued_at, deadline_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, user.id, skill.id, version, JSON.stringify({ ...bp, seed, msPerQuestion: POLICY.msPerQuestion }), POLICY.passMark, extra, t, t + base + extra);
    const ins = db.prepare('INSERT INTO attempt_items (attempt_id, position, item_id, params) VALUES (?, ?, ?, ?)');
    picked.forEach((q, i) => ins.run(id, i + 1, q.id, JSON.stringify({ ...makeParams(q, rnd), h: fingerprint(q) })));
    watchExposure(ctx, skill.id, e.pool.length, t);
    audit(ctx, { actorId: user.id, actorRole: user.role, action: 'attempt.issued', subjectType: 'attempt', subjectId: id, detail: { skillId: skill.id, bankVersion: version, items: picked.map((q) => q.id), extraTime: pct > 0 } });
    db.exec('COMMIT');
    return runningView(ctx, db.prepare('SELECT * FROM attempts WHERE id = ?').get(id));
  } catch (err) { db.exec('ROLLBACK'); throw err; }
}

// ---- Reading ----------------------------------------------------------------------------------------------------
function own(ctx, user, id) {
  const a = typeof id === 'string' && id.length <= 64 ? ctx.db.prepare('SELECT * FROM attempts WHERE id = ? AND user_id = ?').get(id, user.id) : null;
  if (!a) throw new HttpError(404, 'not_found', 'No such attempt.');
  return a;
}
// An attempt past its deadline and grace window is closed by the server the next time anyone looks at it.
function fresh(ctx, user, id) {
  let a = own(ctx, user, id);
  if (RUNNING.includes(a.state) && ctx.now() > a.deadline_at + POLICY.graceMs) { finishAttempt(ctx, a.id, { id: null, role: 'system' }); a = own(ctx, user, id); }
  return a;
}
const hidden = (a) => a.state === 'held' || a.state === 'graded' || RUNNING.includes(a.state) || a.state === 'submitted';
const summary = (a) => ({ id: a.id, skillId: a.skill_id, state: a.state, ...(hidden(a) ? {} : { score: a.score, passed: Boolean(a.passed) }), ...(a.final_at ? { finalAt: a.final_at } : {}) });

export function getAttempt(ctx, user, id) {
  const a = fresh(ctx, user, id);
  if (RUNNING.includes(a.state)) return { attempt: runningView(ctx, a) };
  // Once it is over the paper is not given back, so questions cannot be collected from finished attempts.
  return { attempt: { ...summary(a), issuedAt: a.issued_at, ...(a.submitted_at ? { submittedAt: a.submitted_at } : {}) } };
}

export function listAttempts(ctx, user, { skillId, limit = 20, cursor } = {}) {
  closeExpiredAttempts(ctx, user.id);
  const n = Math.min(Math.max(Number.parseInt(limit, 10) || 20, 1), 50);
  const where = ['user_id = ?'];
  const args = [user.id];
  if (skillId) { where.push('skill_id = ?'); args.push(String(skillId).slice(0, 64)); }
  if (cursor) {
    let c; try { c = json(Buffer.from(cursor, 'base64url').toString('utf8')); } catch { throw new HttpError(400, 'bad_cursor', 'That page marker is not valid.'); }
    if (!Number.isInteger(c?.t) || typeof c?.i !== 'string') throw new HttpError(400, 'bad_cursor', 'That page marker is not valid.');
    where.push('(issued_at, id) < (?, ?)'); args.push(c.t, c.i);
  }
  const rows = ctx.db.prepare(`SELECT * FROM attempts WHERE ${where.join(' AND ')} ORDER BY issued_at DESC, id DESC LIMIT ?`).all(...args, n + 1);
  const page = rows.slice(0, n);
  const last = page[page.length - 1];
  return { items: page.map(summary), next: rows.length > n && last ? Buffer.from(JSON.stringify({ t: last.issued_at, i: last.id })).toString('base64url') : null };
}

// ---- Saving answers (idempotent, E53) ---------------------------------------------------------------------------
export function saveAnswers(ctx, user, id, body) {
  const { db, now } = ctx;
  const a = fresh(ctx, user, id);
  if (!RUNNING.includes(a.state)) throw new HttpError(409, 'attempt_closed', 'This exam has ended. Your saved answers were marked. Open the result.');
  const list = body?.answers;
  if (!Array.isArray(list) || list.length < 1 || list.length > POLICY.maxAnswersPerRequest) throw new HttpError(400, 'bad_answers', `Send between 1 and ${POLICY.maxAnswersPerRequest} answers.`);
  const paper = new Map(paperRows(db, a.id).map((r) => [r.item_id, r]));
  const window = a.deadline_at + POLICY.graceMs - a.issued_at;
  const clean = [];
  for (const x of list) {
    const row = x && typeof x.itemId === 'string' ? paper.get(x.itemId) : null;
    if (!row) throw new HttpError(400, 'bad_answers', 'An answer is for a question that is not on this paper.');
    const response = cleanResponse(asQuestion(row), json(row.params), x.response);
    if (!response) throw new HttpError(400, 'bad_answers', 'An answer is not in the right shape.');
    if (!Number.isInteger(x.seq) || x.seq < 1 || x.seq > 2_000_000_000 || !Number.isInteger(x.elapsedMs) || x.elapsedMs < 0 || !Number.isFinite(x.at)) throw new HttpError(400, 'bad_answers', 'An answer needs a whole sequence number, a time spent and a time.');
    clean.push({ itemId: x.itemId, response: JSON.stringify(response), seq: x.seq, elapsed: Math.min(x.elapsedMs, window), clamped: x.elapsedMs > window, at: Math.trunc(x.at) });
  }
  const phone = {};
  for (const [k, cap] of [['tabHidden', 10_000], ['hiddenMs', 86_400_000]]) { const v = body.signals?.[k]; if (Number.isInteger(v) && v >= 0) phone[k] = Math.min(v, cap); }
  db.exec('BEGIN IMMEDIATE');
  try {
    const cur = db.prepare('SELECT state, deadline_at FROM attempts WHERE id = ?').get(a.id);
    if (!RUNNING.includes(cur.state)) throw new HttpError(409, 'attempt_closed', 'This exam has ended. Your saved answers were marked. Open the result.');
    const t = now();
    if (t > cur.deadline_at + POLICY.graceMs) throw new HttpError(409, 'attempt_closed', 'This exam has ended. Your saved answers were marked. Open the result.');
    const weak = { seqConflicts: 0, badElapsed: 0, lateUploads: 0 };
    const get = db.prepare('SELECT response, seq FROM answers WHERE attempt_id = ? AND item_id = ?');
    const insert = db.prepare('INSERT INTO answers (attempt_id, item_id, response, elapsed_ms, seq, client_at, received_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
    const update = db.prepare('UPDATE answers SET response = ?, elapsed_ms = ?, seq = ?, client_at = ?, received_at = ?, correct = NULL WHERE attempt_id = ? AND item_id = ?');
    for (const c of clean) {
      if (c.clamped) weak.badElapsed++;
      if (t > cur.deadline_at) weak.lateUploads++;
      const old = get.get(a.id, c.itemId);
      if (!old) insert.run(a.id, c.itemId, c.response, c.elapsed, c.seq, c.at, t);
      else if (c.seq > old.seq) update.run(c.response, c.elapsed, c.seq, c.at, t, a.id, c.itemId); // an older or equal seq never overwrites
      else if (c.seq === old.seq && c.response !== old.response) weak.seqConflicts++;
    }
    const signals = mergeSignals(mergeSignals(db.prepare('SELECT signals FROM attempts WHERE id = ?').get(a.id).signals, { weak }), { weak: phone, max: true });
    db.prepare("UPDATE attempts SET signals = ?, state = 'in_progress', started_at = COALESCE(started_at, ?) WHERE id = ?").run(signals, t, a.id);
    db.exec('COMMIT');
    return { saved: [...new Set(clean.map((c) => c.itemId))], serverNow: t, deadlineAt: cur.deadline_at };
  } catch (err) { db.exec('ROLLBACK'); throw err; }
}

// ---- Closing and grading, in one transaction (E54) --------------------------------------------------------------
const median = (xs) => { const s = [...xs].sort((p, q) => p - q); return s.length ? s[Math.floor(s.length / 2)] : 0; };

// Returns true if this call closed the attempt, false if it was already closed (so repeating a submit is harmless).
export function finishAttempt(ctx, id, actor) {
  const { db, now } = ctx;
  db.exec('BEGIN IMMEDIATE');
  try {
    const a = db.prepare('SELECT * FROM attempts WHERE id = ?').get(id);
    if (!a || !RUNNING.includes(a.state)) { db.exec('COMMIT'); return false; }
    const t = now();
    const end = Math.min(t, a.deadline_at + POLICY.graceMs); // the clock stops at the end of the grace window
    const answers = new Map(db.prepare('SELECT * FROM answers WHERE attempt_id = ?').all(id).map((r) => [r.item_id, r]));
    let right = 0;
    let total = 0;
    const byKind = {};
    const voided = [];
    for (const r of paperRows(db, id)) {
      const params = json(r.params);
      const q = asQuestion(r);
      if (fingerprint(q) !== params.h) { voided.push(r.item_id); continue; } // changed under the candidate: not marked against a new key
      total++;
      const ans = answers.get(r.item_id);
      const ok = ans ? isCorrect(q, params, json(ans.response)) : false;
      if (ans) db.prepare('UPDATE answers SET correct = ? WHERE attempt_id = ? AND item_id = ?').run(ok ? 1 : 0, id, r.item_id);
      byKind[r.kind] ??= { n: 0, right: 0 };
      byKind[r.kind].n++;
      if (ok) { right++; byKind[r.kind].right++; }
    }
    const score = total ? Math.round((100 * right) / total) : 0;
    const passed = score >= a.pass_mark;
    const strong = [];
    const given = [...answers.values()];
    if (given.length >= POLICY.strongPaceMinAnswered && median(given.map((r) => r.elapsed_ms)) < POLICY.strongPaceMs) strong.push('impossible_pace');
    if (given.reduce((sum, r) => sum + r.elapsed_ms, 0) > (end - a.issued_at) * 1.5 + 60_000) strong.push('clock_mismatch');
    const weak = byKind && Object.entries(byKind).map(([k, v]) => [k, v.right / v.n]).filter(([, acc]) => acc < POLICY.passMark / 100).sort((p, q) => p[1] - q[1]).map(([k]) => TOPIC_LABELS[k]);
    const topics = weak.length ? weak : Object.entries(byKind).filter(([, v]) => v.right < v.n).map(([k]) => TOPIC_LABELS[k]);
    const held = passed && strong.length > 0;
    const to = held ? 'held' : 'final';
    path(a.state, 'submitted', 'graded', to);
    let next = null;
    if (!passed) {
      const used = db.prepare('SELECT issued_at FROM attempts WHERE user_id = ? AND skill_id = ? AND issued_at > ? ORDER BY issued_at').all(a.user_id, a.skill_id, t - POLICY.capWindowMs);
      if (used.length >= POLICY.capAttempts) next = used[used.length - POLICY.capAttempts].issued_at + POLICY.capWindowMs;
    }
    db.prepare('UPDATE attempts SET state = ?, submitted_at = ?, graded_at = ?, final_at = ?, score = ?, passed = ?, topics_to_review = ?, next_attempt_at = ?, signals = ? WHERE id = ?')
      .run(to, end, t, held ? null : t, score, passed ? 1 : 0, JSON.stringify(topics), next, mergeSignals(a.signals, { strong }), id);
    const holdId = held ? randomBytes(16).toString('base64url') : null;
    if (held) db.prepare("INSERT INTO holds (id, attempt_id, state, signal, opened_at) VALUES (?, ?, 'open', ?, ?)").run(holdId, id, strong.join(','), t);
    audit(ctx, { actorId: actor.id, actorRole: actor.role, action: 'attempt.closed', subjectType: 'attempt', subjectId: id, detail: { by: actor.id ? 'candidate' : 'server', to, passed, voided } });
    if (held) audit(ctx, { actorId: null, actorRole: 'system', action: 'hold.opened', subjectType: 'attempt', subjectId: id, detail: { holdId, signal: strong } });
    db.exec('COMMIT');
    if (to === 'final' && passed) issueSafely(ctx, id); // E54: the badge comes from a result that is final and passed
    return true;
  } catch (err) { db.exec('ROLLBACK'); throw err; }
}

// Closes every attempt past its deadline and grace window. Runs at start, every minute, and before any read of a candidate's attempts.
export function closeExpiredAttempts(ctx, userId) {
  const t = ctx.now();
  const rows = userId
    ? ctx.db.prepare("SELECT id FROM attempts WHERE user_id = ? AND state IN ('issued', 'in_progress') AND deadline_at + ? < ?").all(userId, POLICY.graceMs, t)
    : ctx.db.prepare("SELECT id FROM attempts WHERE state IN ('issued', 'in_progress') AND deadline_at + ? < ?").all(POLICY.graceMs, t);
  let n = 0;
  for (const r of rows) if (finishAttempt(ctx, r.id, { id: null, role: 'system' })) n++;
  return n;
}

export function submitAttempt(ctx, user, id) {
  const a = own(ctx, user, id);
  finishAttempt(ctx, a.id, { id: user.id, role: user.role });
  return resultOf(ctx, own(ctx, user, id));
}

// ---- Results ------------------------------------------------------------------------------------------------------
function resultOf(ctx, a) {
  const hold = ctx.db.prepare('SELECT state, candidate_reply, decision FROM holds WHERE attempt_id = ?').get(a.id);
  const contest = ctx.db.prepare('SELECT state, outcome FROM contests WHERE attempt_id = ?').get(a.id);
  const shown = !hidden(a);
  const badgeId = shown ? badgeIdForAttempt(ctx, a) : null;
  return {
    state: a.state,
    ...(shown ? { passed: Boolean(a.passed), score: a.score } : {}),
    ...(badgeId ? { badgeId } : {}),
    topicsToReview: shown && !a.passed ? json(a.topics_to_review) : [],
    ...(shown && a.next_attempt_at ? { nextAttemptAt: a.next_attempt_at } : {}),
    ...(hold && hold.state === 'open' ? { hold: { state: 'open', replied: Boolean(hold.candidate_reply) } } : {}),
    // A score above the pass mark that a person decided not to count has to say so.
    ...(shown && !a.passed && hold?.decision === 'uphold' ? { notCounted: true } : {}),
    ...(contest ? { contest: { state: contest.state, ...(contest.outcome ? { outcome: contest.outcome } : {}) } } : {}),
    ...(a.state === 'final' && !contest ? { contestUntil: a.final_at + POLICY.contestWindowMs } : {}),
  };
}
export function attemptResult(ctx, user, id) {
  const a = fresh(ctx, user, id);
  if (RUNNING.includes(a.state)) throw new HttpError(409, 'not_graded', 'This exam is still open. Submit it to see the result.');
  return resultOf(ctx, a);
}

// ---- Contests and holds -------------------------------------------------------------------------------------------
export function openContest(ctx, user, id, note) {
  const { db, now } = ctx;
  const a = fresh(ctx, user, id);
  const n = text(note, 1, 1000);
  if (!n) throw new HttpError(400, 'bad_note', 'Write what you want a person to look at (up to 1000 characters).');
  db.exec('BEGIN IMMEDIATE');
  try {
    const cur = db.prepare('SELECT state, final_at FROM attempts WHERE id = ?').get(a.id);
    if (db.prepare('SELECT 1 FROM contests WHERE attempt_id = ?').get(a.id)) throw new HttpError(409, 'already_contested', 'This result has already been contested.');
    if (cur.state !== 'final') throw new HttpError(409, 'not_final', 'You can contest a result once it is final.');
    const t = now();
    if (t > cur.final_at + POLICY.contestWindowMs) throw new HttpError(409, 'contest_window_closed', 'The 14 days to contest this result have passed.');
    path('final', 'contested');
    const cid = randomBytes(16).toString('base64url');
    db.prepare("INSERT INTO contests (id, attempt_id, state, note, opened_at) VALUES (?, ?, 'open', ?, ?)").run(cid, a.id, n, t);
    db.prepare("UPDATE attempts SET state = 'contested' WHERE id = ?").run(a.id);
    audit(ctx, { actorId: user.id, actorRole: user.role, action: 'contest.opened', subjectType: 'attempt', subjectId: a.id, detail: { contestId: cid } });
    db.exec('COMMIT');
    return { contestId: cid, state: 'open' };
  } catch (err) { db.exec('ROLLBACK'); throw err; }
}

export function replyToHold(ctx, user, id, note) {
  const a = own(ctx, user, id);
  const n = text(note, 1, 1000);
  if (!n) throw new HttpError(400, 'bad_note', 'Write your reply (up to 1000 characters).');
  const r = ctx.db.prepare("UPDATE holds SET candidate_reply = ?, replied_at = ? WHERE attempt_id = ? AND state = 'open'").run(n, ctx.now(), a.id);
  if (!r.changes) throw new HttpError(409, 'no_open_hold', 'Nothing is waiting for a reply on this attempt.');
  audit(ctx, { actorId: user.id, actorRole: user.role, action: 'hold.replied', subjectType: 'attempt', subjectId: a.id });
  return { ok: true };
}

// Staff decisions. Routes for these arrive with the reports queue in chat 10; the logic and its tests live here.
export function decideHold(ctx, { holdId, reviewer, decision, reason }) {
  const { db, now } = ctx;
  if (!['release', 'uphold'].includes(decision)) throw new HttpError(400, 'bad_decision', 'Decision must be release or uphold.');
  const why = text(reason, 3, 1000);
  if (!why) throw new HttpError(400, 'reason_required', 'Write the reason for this decision.');
  db.exec('BEGIN IMMEDIATE');
  try {
    const h = db.prepare('SELECT * FROM holds WHERE id = ?').get(holdId);
    if (!h) throw new HttpError(404, 'not_found', 'No such hold.');
    if (h.state !== 'open') throw new HttpError(409, 'bad_transition', 'This hold has already been decided.');
    const a = db.prepare('SELECT * FROM attempts WHERE id = ?').get(h.attempt_id);
    path('held', 'final');
    const t = now();
    db.prepare("UPDATE holds SET state = 'decided', decision = ?, reason = ?, decided_by = ?, decided_at = ? WHERE id = ?").run(decision, why, reviewer.id, t, holdId);
    let next = null;
    if (decision === 'uphold') {
      const used = db.prepare('SELECT issued_at FROM attempts WHERE user_id = ? AND skill_id = ? AND issued_at > ? ORDER BY issued_at').all(a.user_id, a.skill_id, t - POLICY.capWindowMs);
      if (used.length >= POLICY.capAttempts) next = used[used.length - POLICY.capAttempts].issued_at + POLICY.capWindowMs;
    }
    db.prepare("UPDATE attempts SET state = 'final', final_at = ?, passed = ?, next_attempt_at = ? WHERE id = ?").run(t, decision === 'release' ? 1 : 0, next, a.id);
    audit(ctx, { actorId: reviewer.id, actorRole: reviewer.role, action: 'hold.decided', subjectType: 'attempt', subjectId: a.id, detail: { holdId, decision } });
    db.exec('COMMIT');
    if (decision === 'release') issueSafely(ctx, a.id);
    return { ok: true };
  } catch (err) { db.exec('ROLLBACK'); throw err; }
}

export function decideContest(ctx, { contestId, reviewer, outcome, reason }) {
  const { db, now } = ctx;
  if (!['upheld', 'overturned'].includes(outcome)) throw new HttpError(400, 'bad_decision', 'Decision must be upheld or overturned.');
  const why = text(reason, 3, 1000);
  if (!why) throw new HttpError(400, 'reason_required', 'Write the reason for this decision.');
  db.exec('BEGIN IMMEDIATE');
  try {
    const c = db.prepare('SELECT * FROM contests WHERE id = ?').get(contestId);
    if (!c) throw new HttpError(404, 'not_found', 'No such contest.');
    if (c.state !== 'open') throw new HttpError(409, 'bad_transition', 'This contest has already been decided.');
    path('contested', 'final');
    const t = now();
    db.prepare("UPDATE contests SET state = 'decided', outcome = ?, reason = ?, decided_by = ?, decided_at = ? WHERE id = ?").run(outcome, why, reviewer.id, t, contestId);
    db.prepare("UPDATE attempts SET state = 'final', passed = CASE WHEN ? = 'overturned' THEN 1 ELSE passed END, next_attempt_at = CASE WHEN ? = 'overturned' THEN NULL ELSE next_attempt_at END WHERE id = ?").run(outcome, outcome, c.attempt_id);
    audit(ctx, { actorId: reviewer.id, actorRole: reviewer.role, action: 'contest.decided', subjectType: 'attempt', subjectId: c.attempt_id, detail: { contestId, outcome } });
    db.exec('COMMIT');
    if (outcome === 'overturned') issueSafely(ctx, c.attempt_id);
    return { ok: true };
  } catch (err) { db.exec('ROLLBACK'); throw err; }
}

// ---- Extra time (E56) -----------------------------------------------------------------------------------------------
export const getExtraTime = ({ db }, user) => ({ percent: db.prepare('SELECT extra_time_pct FROM users WHERE id = ?').get(user.id)?.extra_time_pct ?? 0, options: POLICY.extraTimeOptions });
export function setExtraTime(ctx, user, percent) {
  if (!POLICY.extraTimeOptions.includes(percent)) throw new HttpError(400, 'bad_percent', 'Choose 0, 25, 50 or 100 percent.');
  ctx.db.prepare('UPDATE users SET extra_time_pct = ? WHERE id = ?').run(percent, user.id);
  audit(ctx, { actorId: user.id, actorRole: user.role, action: 'extra_time.set', subjectType: 'user', subjectId: user.id }); // the amount is not written down
  return getExtraTime(ctx, user);
}
