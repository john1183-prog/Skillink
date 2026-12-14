// A candidate reports a practice question, one of their results, a job listing or a recruiter (chat 10, E111). The target is
// checked the same way for every kind, and every bad target gets the same answer, so this cannot be used to find out which
// ids exist. Exam questions are reported from inside an exam (E70), not here.
import { randomBytes } from 'node:crypto';
import { HttpError } from './lib/http.js';
import { audit } from './lib/audit.js';
import { markReported } from './content/items.js';
import { REPORT_LIMITS } from './exam/report.js';

export const REPORT_KINDS = ['question', 'result', 'listing', 'recruiter'];
const DAY = 86_400_000;
const BAD_TARGET = () => new HttpError(400, 'bad_target', 'Choose something from your own screen to report.');

function targetExists(db, user, kind, id) {
  if (typeof id !== 'string' || id.length < 1 || id.length > 64) return false;
  if (kind === 'question') return Boolean(db.prepare("SELECT 1 FROM items WHERE id = ? AND bank = 'practice' AND state IN ('live', 'overdue')").get(id));
  if (kind === 'result') return Boolean(db.prepare("SELECT 1 FROM attempts WHERE id = ? AND user_id = ? AND state IN ('graded', 'held', 'final', 'contested')").get(id, user.id));
  if (kind === 'listing') return Boolean(db.prepare('SELECT 1 FROM jobs WHERE id = ?').get(id));
  // Only an employer that has looked at this person can be reported, the same rule as a block (E86).
  return Boolean(db.prepare('SELECT 1 FROM employer_views WHERE employer_id = ? AND candidate_id = ?').get(id, user.id));
}

export function createReport(ctx, user, body) {
  const { db, now } = ctx;
  const b = body && typeof body === 'object' ? body : {};
  if (!REPORT_KINDS.includes(b.kind)) throw new HttpError(400, 'bad_kind', 'Choose question, result, listing or recruiter.');
  const note = b.note === undefined ? '' : b.note;
  if (typeof note !== 'string' || note.length > REPORT_LIMITS.note) throw new HttpError(400, 'bad_note', `Keep the note to ${REPORT_LIMITS.note} characters or fewer.`);
  db.exec('BEGIN IMMEDIATE');
  try {
    if (!targetExists(db, user, b.kind, b.targetId)) throw BAD_TARGET();
    const again = db.prepare("SELECT id FROM reports WHERE kind = ? AND target_id = ? AND reporter_id = ? AND state = 'open'").get(b.kind, b.targetId, user.id);
    if (again) { db.exec('COMMIT'); return { id: again.id, repeat: true }; }
    const t = now();
    const today = db.prepare('SELECT COUNT(*) n FROM reports WHERE reporter_id = ? AND created_at > ?').get(user.id, t - DAY).n;
    if (today >= REPORT_LIMITS.perDay) throw new HttpError(429, 'too_many_reports', 'You have sent the most reports we can take for now. A person will read them.');
    const id = randomBytes(16).toString('base64url');
    db.prepare('INSERT INTO reports (id, kind, target_id, reporter_id, note, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(id, b.kind, b.targetId, user.id, note.trim(), t);
    audit(ctx, { actorId: user.id, actorRole: user.role, action: `report.${b.kind}`, subjectType: b.kind, subjectId: b.targetId });
    if (b.kind === 'question') {
      const people = db.prepare("SELECT COUNT(DISTINCT reporter_id) n FROM reports WHERE kind = 'question' AND target_id = ? AND state = 'open'").get(b.targetId).n;
      if (people >= REPORT_LIMITS.distinctToHide) markReported(ctx, b.targetId, { id: user.id, role: user.role });
    }
    db.exec('COMMIT');
    return { id, repeat: false };
  } catch (err) { db.exec('ROLLBACK'); throw err; }
}
