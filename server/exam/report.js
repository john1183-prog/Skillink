// A candidate reports a question while taking an exam (chat 7b, E70). The engine is not touched: this only files a row in
// `reports` for staff and, when two different people have reported the same question, takes it out of every pool.
import { randomBytes } from 'node:crypto';
import { HttpError } from '../lib/http.js';
import { audit } from '../lib/audit.js';
import { markReported } from '../content/items.js';
import { POLICY } from './policy.js';

export const REPORT_LIMITS = { perAttempt: 3, perDay: 10, note: 1000, distinctToHide: 2 };
const DAY = 86_400_000;

export function reportQuestion(ctx, user, attemptId, body) {
  const { db, now } = ctx;
  const a = typeof attemptId === 'string' && attemptId.length <= 64 ? db.prepare('SELECT id, state, issued_at, deadline_at FROM attempts WHERE id = ? AND user_id = ?').get(attemptId, user.id) : null;
  if (!a) throw new HttpError(404, 'not_found', 'No such attempt.');
  if (!['issued', 'in_progress'].includes(a.state) || now() > a.deadline_at + POLICY.graceMs) throw new HttpError(409, 'attempt_closed', 'This exam has ended, so questions can no longer be reported from it.');
  const itemId = body?.itemId;
  const note = body?.note === undefined ? '' : body.note;
  if (typeof itemId !== 'string' || !db.prepare('SELECT 1 FROM attempt_items WHERE attempt_id = ? AND item_id = ?').get(a.id, itemId)) throw new HttpError(400, 'bad_report', 'Choose a question from this exam.');
  if (typeof note !== 'string' || note.length > REPORT_LIMITS.note) throw new HttpError(400, 'bad_note', `Keep the note to ${REPORT_LIMITS.note} characters or fewer.`);
  db.exec('BEGIN IMMEDIATE');
  try {
    if (db.prepare("SELECT 1 FROM reports WHERE kind = 'question' AND target_id = ? AND reporter_id = ?").get(itemId, user.id)) { db.exec('COMMIT'); return { ok: true, repeat: true }; }
    const t = now();
    const onPaper = db.prepare("SELECT COUNT(*) n FROM reports WHERE kind = 'question' AND reporter_id = ? AND created_at >= ? AND target_id IN (SELECT item_id FROM attempt_items WHERE attempt_id = ?)").get(user.id, a.issued_at, a.id).n;
    const today = db.prepare("SELECT COUNT(*) n FROM reports WHERE kind = 'question' AND reporter_id = ? AND created_at > ?").get(user.id, t - DAY).n;
    if (onPaper >= REPORT_LIMITS.perAttempt || today >= REPORT_LIMITS.perDay) throw new HttpError(429, 'too_many_reports', 'You have sent the most reports we can take for now. A person will read them.');
    db.prepare("INSERT INTO reports (id, kind, target_id, reporter_id, note, created_at) VALUES (?, 'question', ?, ?, ?, ?)").run(randomBytes(16).toString('base64url'), itemId, user.id, note.trim(), t);
    audit(ctx, { actorId: user.id, actorRole: user.role, action: 'report.question', subjectType: 'question', subjectId: itemId });
    const people = db.prepare("SELECT COUNT(DISTINCT reporter_id) n FROM reports WHERE kind = 'question' AND target_id = ? AND state = 'open'").get(itemId).n;
    if (people >= REPORT_LIMITS.distinctToHide) markReported(ctx, itemId, { id: user.id, role: user.role });
    db.exec('COMMIT');
    return { ok: true };
  } catch (err) { db.exec('ROLLBACK'); throw err; }
}
