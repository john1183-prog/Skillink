// Employer verification (chat 10, E108). An administrator decides, with a written reason for everything except approving or
// reinstating. The recruiter is emailed the reason. Reading the list is logged, because it shows who is hiring and who they are.
import { note } from '../lib/ledger.js';
import { HttpError } from '../lib/http.js';
import { audit } from '../lib/audit.js';
import { logError } from '../lib/log.js';
import { CONTACT_EMAIL } from '../pages/copy.js';

// decision -> [states it may start from, state it ends in]
export const EMPLOYER_MOVES = {
  approve: [['pending', 'needs_info', 'not_approved'], 'approved'],
  needs_info: [['pending'], 'needs_info'],
  not_approved: [['pending', 'needs_info'], 'not_approved'],
  suspend: [['approved'], 'suspended'],
  reinstate: [['suspended'], 'approved'],
};
const NO_REASON = new Set(['approve', 'reinstate']);
const WORDS = { approved: 'approved', needs_info: 'waiting for more information', not_approved: 'not approved', suspended: 'suspended' };
const view = (e, db) => ({
  id: e.id, state: e.state, name: e.name, website: e.website, hiringFor: e.hiring_for, roleTitle: e.role_title, cacNumber: e.cac_number,
  ownerEmailDomain: String(db.prepare('SELECT email FROM users WHERE id = ?').get(e.owner_id)?.email || '').split('@')[1] || '',
  reason: e.reason, decidedAt: e.decided_at, createdAt: e.created_at, updatedAt: e.updated_at,
});

export function listEmployers(ctx, actor, { state, cursor, limit = 20 } = {}) {
  const { db } = ctx;
  if (state !== undefined && state !== '' && !['pending', 'needs_info', 'approved', 'suspended', 'not_approved'].includes(state)) throw new HttpError(400, 'bad_state', 'Choose a state from the list.');
  const after = cursor ? /^(\d{1,15}):([A-Za-z0-9_-]{1,64})$/.exec(String(cursor)) : null;
  if (cursor && !after) throw new HttpError(400, 'bad_cursor', 'That page marker is not valid. Start again from the first page.');
  const n = Math.min(Math.max(Number.parseInt(limit, 10) || 20, 1), 50);
  const rows = db.prepare(`SELECT * FROM employers WHERE ${state ? 'state = ?' : "state IN ('pending', 'needs_info', 'approved', 'suspended', 'not_approved')"}
    ${after ? 'AND (created_at > ? OR (created_at = ? AND id > ?))' : ''} ORDER BY created_at, id LIMIT ?`).all(...(state ? [state] : []), ...(after ? [Number(after[1]), Number(after[1]), after[2]] : []), n + 1);
  const page = rows.slice(0, n);
  if (page.length) audit(ctx, { actorId: actor.id, actorRole: actor.role, action: 'employers.read', subjectType: 'employer', subjectId: 'list', detail: { ids: page.map((e) => e.id), state: state || 'all' } });
  const counts = Object.fromEntries(db.prepare('SELECT state, COUNT(*) n FROM employers GROUP BY state').all().map((r) => [r.state, r.n]));
  return { items: page.map((e) => view(e, db)), next: rows.length > n ? `${page[n - 1].created_at}:${page[n - 1].id}` : null, counts };
}

export async function decideEmployer(ctx, actor, id, body, mailer) {
  const { db, now } = ctx;
  const decision = body && body.decision;
  if (!Object.hasOwn(EMPLOYER_MOVES, decision)) throw new HttpError(400, 'bad_decision', 'Decision must be approve, needs_info, not_approved, suspend or reinstate.');
  const why = typeof body.reason === 'string' && body.reason.trim().length >= 3 && body.reason.trim().length <= 1000 ? body.reason.trim() : null;
  if (!why && !NO_REASON.has(decision)) throw new HttpError(400, 'reason_required', 'Write the reason for this decision. The recruiter will read it.');
  let emailTo;
  let updated;
  db.exec('BEGIN IMMEDIATE');
  try {
    const e = db.prepare('SELECT * FROM employers WHERE id = ?').get(typeof id === 'string' ? id : '');
    if (!e) throw new HttpError(404, 'not_found', 'No such employer.');
    const [from, to] = EMPLOYER_MOVES[decision];
    if (!from.includes(e.state)) throw new HttpError(409, 'bad_transition', `An employer that is ${e.state.replace('_', ' ')} cannot be moved that way.`);
    const t = now();
    db.prepare('UPDATE employers SET state = ?, reason = ?, decided_by = ?, decided_at = ?, updated_at = ? WHERE id = ?').run(to, why, actor.id, t, t, e.id);
    if (to === 'suspended') note(ctx, 'suspend', { employer: e.id });
    audit(ctx, { actorId: actor.id, actorRole: actor.role, action: 'employer.decided', subjectType: 'employer', subjectId: e.id, detail: { decision, from: e.state, to, reason: why } });
    emailTo = db.prepare('SELECT email FROM users WHERE id = ?').get(e.owner_id)?.email;
    updated = view(db.prepare('SELECT * FROM employers WHERE id = ?').get(e.id), db);
    db.exec('COMMIT');
  } catch (err) { db.exec('ROLLBACK'); throw err; }
  // The decision stands even if the email does not go: the screen is told, and the reason is on the recruiter's own screen too.
  let emailed = false;
  if (emailTo && mailer) {
    try {
      await mailer.send({ to: emailTo, subject: `Your Skillink employer account is ${WORDS[updated.state]}`, text: `Your employer account on Skillink is now ${WORDS[updated.state]}.${why ? `\n\nReason: ${why}` : ''}\n\nQuestions? Write to ${CONTACT_EMAIL}.` });
      emailed = true;
    } catch (err) { logError('employer-mail', err); }
  }
  return { employer: updated, emailed };
}
