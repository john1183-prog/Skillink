// The staff queue (chat 10): reports, holds and contests in one place. Every decision needs a written reason, and a
// decision on a hold or a contest goes through the exam engine's own functions, so the rules (and the audit rows) are
// the ones already tested there. Nothing here shows an email address or a name.
import { note } from '../lib/ledger.js';
import { HttpError } from '../lib/http.js';
import { audit } from '../lib/audit.js';
import { decide as decideItem } from '../content/items.js';
import { decideContest, decideHold } from '../exam/engine.js';
import { decideEmployer } from './employers.js';

export const DAY = 86_400_000;
// Staff aim to decide a hold or a contest within 14 days of its opening, the same length as the candidate's window to
// contest (E55, E107). It is shown, never enforced: a late item is marked late, nothing happens to the result.
export const DECIDE_WITHIN_MS = 14 * DAY;
export const KINDS = ['report', 'hold', 'contest'];
export const REPORT_DECISIONS = { question: ['retire', 'keep'], result: ['resolved', 'no_action'], listing: ['expire', 'no_action'], recruiter: ['suspend', 'no_action'] };
const PAGE = 20;
const reasonOf = (r) => (typeof r === 'string' && r.trim().length >= 3 && r.trim().length <= 1000 ? r.trim() : null);
const json = (s, d = null) => { try { return JSON.parse(s); } catch { return d; } };

function cursorOf(c) {
  if (c === undefined || c === null || c === '') return null;
  const m = /^(\d{1,15}):([A-Za-z0-9_-]{1,64})$/.exec(String(c));
  if (!m) throw new HttpError(400, 'bad_cursor', 'That page marker is not valid. Start again from the first page.');
  return { at: Number(m[1]), id: m[2] };
}

function attemptFacts(db, attemptId) {
  const a = db.prepare('SELECT id, skill_id, state, score, passed, bank_version, signals, issued_at, submitted_at FROM attempts WHERE id = ?').get(attemptId);
  if (!a) return null;
  return { attemptId: a.id, skillId: a.skill_id, state: a.state, score: a.score, passed: a.passed === null ? null : a.passed === 1, bankVersion: a.bank_version, signals: json(a.signals, {}), submittedAt: a.submitted_at };
}

function reportTarget(db, r) {
  if (r.kind === 'question') {
    const i = db.prepare('SELECT id, skill_id, state, bank, kind, body, author_id FROM items WHERE id = ?').get(r.target_id);
    if (!i) return null;
    const stem = String(json(i.body, {}).stem || '').slice(0, 300);
    return { skillId: i.skill_id, state: i.state, bank: i.bank, itemKind: i.kind, stem, authorId: i.author_id };
  }
  if (r.kind === 'result') return attemptFacts(db, r.target_id);
  if (r.kind === 'listing') {
    const j = db.prepare('SELECT id, title, company, expires_at FROM jobs WHERE id = ?').get(r.target_id);
    return j ? { title: j.title, company: j.company, expiresAt: j.expires_at } : null;
  }
  const e = db.prepare('SELECT id, name, state FROM employers WHERE id = ?').get(r.target_id);
  return e ? { name: e.name, state: e.state } : null;
}

export function queueCounts({ db }) {
  const n = (sql) => db.prepare(sql).get().n;
  return { report: n("SELECT COUNT(DISTINCT kind || ':' || target_id) n FROM reports WHERE state = 'open'"), hold: n("SELECT COUNT(*) n FROM holds WHERE state = 'open'"), contest: n("SELECT COUNT(*) n FROM contests WHERE state = 'open'") };
}

export function listQueue(ctx, actor, { kind = 'report', state = 'open', cursor, limit = PAGE } = {}) {
  const { db, now } = ctx;
  if (!KINDS.includes(kind)) throw new HttpError(400, 'bad_kind', 'Choose reports, holds or contests.');
  if (!['open', 'decided'].includes(state)) throw new HttpError(400, 'bad_state', 'Choose open or decided.');
  const cur = cursorOf(cursor);
  const n = Math.min(Math.max(Number.parseInt(limit, 10) || PAGE, 1), 50);
  const t = now();
  const open = state === 'open';
  let rows;
  let items;
  if (kind === 'report') {
    // One row per target: several people reporting the same thing is one piece of work, shown with a count.
    rows = db.prepare(`SELECT r.*, (SELECT COUNT(*) FROM reports x WHERE x.kind = r.kind AND x.target_id = r.target_id AND x.state = r.state) AS reporters
      FROM reports r WHERE r.state = ? AND r.id = (SELECT x.id FROM reports x WHERE x.kind = r.kind AND x.target_id = r.target_id AND x.state = r.state ORDER BY ${open ? 'x.created_at' : 'x.decided_at DESC, x.created_at'}, x.id LIMIT 1)
      ${cur ? `AND (${open ? 'r.created_at' : 'r.decided_at'} ${open ? '>' : '<'} ? OR (${open ? 'r.created_at' : 'r.decided_at'} = ? AND r.id > ?))` : ''}
      ORDER BY ${open ? 'r.created_at ASC' : 'r.decided_at DESC'}, r.id ASC LIMIT ?`).all(...[state, ...(cur ? [cur.at, cur.at, cur.id] : []), n + 1]);
    items = rows.map((r) => {
      const target = reportTarget(db, r);
      const mine = target && target.authorId === actor.id;
      if (target) delete target.authorId;
      return { kind: 'report', id: r.id, reportKind: r.kind, targetId: r.target_id, note: r.note, reporters: r.reporters, at: r.created_at, target, youAreAuthor: Boolean(mine), choices: REPORT_DECISIONS[r.kind], decision: r.decision, reason: r.reason, decidedAt: r.decided_at };
    });
    rows = rows.map((r) => ({ at: open ? r.created_at : r.decided_at, id: r.id }));
  } else {
    const table = kind === 'hold' ? 'holds' : 'contests';
    const when = open ? 'opened_at' : 'decided_at';
    const raw = db.prepare(`SELECT * FROM ${table} WHERE state = ? ${cur ? `AND (${when} ${open ? '>' : '<'} ? OR (${when} = ? AND id > ?))` : ''} ORDER BY ${when} ${open ? 'ASC' : 'DESC'}, id ASC LIMIT ?`).all(...[state, ...(cur ? [cur.at, cur.at, cur.id] : []), n + 1]);
    items = raw.map((r) => {
      const base = { kind, id: r.id, openedAt: r.opened_at, decideBy: r.opened_at + DECIDE_WITHIN_MS, late: open && t > r.opened_at + DECIDE_WITHIN_MS, daysLeft: Math.ceil((r.opened_at + DECIDE_WITHIN_MS - t) / DAY), ...attemptFacts(db, r.attempt_id) };
      if (kind === 'hold') return { ...base, signal: r.signal, candidateReply: r.candidate_reply, repliedAt: r.replied_at, decision: r.decision, reason: r.reason, decidedAt: r.decided_at, choices: ['release', 'uphold'] };
      const hold = db.prepare("SELECT decision, reason FROM holds WHERE attempt_id = ? AND state = 'decided' ORDER BY decided_at DESC LIMIT 1").get(r.attempt_id);
      return { ...base, note: r.note, priorHold: hold ? { decision: hold.decision, reason: hold.reason } : null, decision: r.outcome, reason: r.reason, decidedAt: r.decided_at, choices: ['upheld', 'overturned'] };
    });
    rows = raw.map((r) => ({ at: r[when], id: r.id }));
  }
  const more = rows.length > n;
  const page = items.slice(0, n);
  // A staff read of a hold or a contest is itself recorded, with ids only (the inventory promises it).
  if (kind !== 'report' && page.length) audit(ctx, { actorId: actor.id, actorRole: actor.role, action: 'queue.read', subjectType: kind, subjectId: 'list', detail: { ids: page.map((p) => p.id), state } });
  return { items: page, next: more ? `${rows[n - 1].at}:${rows[n - 1].id}` : null, counts: queueCounts(ctx), now: t };
}

function closeReports(ctx, actor, rep, decision, reason) {
  const { db, now } = ctx;
  db.exec('BEGIN IMMEDIATE');
  try {
    const open = db.prepare("SELECT id FROM reports WHERE kind = ? AND target_id = ? AND state = 'open'").all(rep.kind, rep.target_id);
    if (!open.length) throw new HttpError(409, 'bad_transition', 'This report has already been decided.');
    db.prepare("UPDATE reports SET state = 'decided', decision = ?, reason = ?, decided_by = ?, decided_at = ? WHERE kind = ? AND target_id = ? AND state = 'open'").run(decision, reason, actor.id, now(), rep.kind, rep.target_id);
    audit(ctx, { actorId: actor.id, actorRole: actor.role, action: 'report.decided', subjectType: rep.kind, subjectId: rep.target_id, detail: { decision, reports: open.map((o) => o.id) } });
    db.exec('COMMIT');
  } catch (err) { db.exec('ROLLBACK'); throw err; }
}

async function decideReport(ctx, actor, id, { decision, reason }, mailer) {
  const { db, now } = ctx;
  const rep = db.prepare('SELECT * FROM reports WHERE id = ?').get(id);
  if (!rep) throw new HttpError(404, 'not_found', 'No such report.');
  if (!REPORT_DECISIONS[rep.kind].includes(decision)) throw new HttpError(400, 'bad_decision', `Decision must be ${REPORT_DECISIONS[rep.kind].join(' or ')}.`);
  const why = reasonOf(reason);
  if (!why) throw new HttpError(400, 'reason_required', 'Write the reason for this decision.');
  if (rep.state !== 'open') throw new HttpError(409, 'bad_transition', 'This report has already been decided.');
  let emailed;
  if (rep.kind === 'question') {
    const item = db.prepare('SELECT id, state, bank, author_id FROM items WHERE id = ?').get(rep.target_id);
    if (!item) throw new HttpError(404, 'not_found', 'That question no longer exists.');
    // Whoever wrote a question never decides what happens to it, including dismissing a report against it (E42).
    if (item.author_id === actor.id) throw new HttpError(403, 'reviewer_is_author', 'You wrote this question, so someone else must decide this report.');
    if (decision === 'retire' && item.state !== 'retired') decideItem(ctx, { itemId: item.id, reviewer: actor, decision: 'retire', note: why });
    if (decision === 'keep' && item.state === 'reported') decideItem(ctx, { itemId: item.id, reviewer: actor, decision: 'approve', bank: item.bank, note: why });
  } else if (rep.kind === 'listing' && decision === 'expire') {
    if (db.prepare('SELECT 1 FROM jobs WHERE id = ? AND expires_at > ?').get(rep.target_id, now())) note(ctx, 'job', { job: rep.target_id });
    db.prepare('UPDATE jobs SET expires_at = MAX(listed_at + 1, ?) WHERE id = ? AND expires_at > ?').run(now(), rep.target_id, now());
  } else if (rep.kind === 'recruiter' && decision === 'suspend') {
    if (actor.role !== 'admin') throw new HttpError(403, 'forbidden_role', 'Only an administrator can suspend an employer.');
    const e = db.prepare('SELECT state FROM employers WHERE id = ?').get(rep.target_id);
    // The same step as on the Employers screen: the audit row, the withdrawal list and the email with the reason.
    if (e && e.state === 'approved') ({ emailed } = await decideEmployer(ctx, actor, rep.target_id, { decision: 'suspend', reason: why }, mailer));
  }
  closeReports(ctx, actor, rep, decision, why);
  return { ok: true, ...(emailed === undefined ? {} : { emailed }) };
}

export function decideQueue(ctx, actor, kind, id, body, mailer) {
  if (!KINDS.includes(kind)) throw new HttpError(404, 'not_found', 'No such queue.');
  const { decision, reason } = body && typeof body === 'object' ? body : {};
  if (kind === 'hold') return decideHold(ctx, { holdId: id, reviewer: actor, decision, reason });
  if (kind === 'contest') return decideContest(ctx, { contestId: id, reviewer: actor, outcome: decision, reason });
  return decideReport(ctx, actor, id, { decision, reason }, mailer);
}
