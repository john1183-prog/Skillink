// Invitations (chat 11, E125, E128). An approved employer invites someone whose profile it has opened; the person decides. The person's
// address is used to send the email and is never returned. A decline is final for that employer; a block also takes the person out of
// that employer's search. Views and invites are swept after 12 months, as the personal-data inventory says.
import { randomBytes } from 'node:crypto';
import { HttpError } from './lib/http.js';
import { logError } from './lib/log.js';
import { CANDIDATE_LIMITS, missed, visibleCandidate } from './candidates.js';
import { note } from './lib/ledger.js';

const DAY = 86_400_000;
export const INVITE_LIMITS = { perDayNew: 20, perDayAfter30Days: 50, keepDays: 365, page: 20 };
const bad = (message) => new HttpError(400, 'bad_invite', message);
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f]/; // anything but a newline: the words end up in an email

function roleTitle(v) {
  const s = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
  if (!s || s.length > 100 || CONTROL.test(s)) throw bad('Say the role in 1 to 100 characters of plain text.');
  return s;
}
function message(v) {
  if (v === undefined || v === null || v === '') return '';
  if (typeof v !== 'string') throw bad('The message must be plain text.');
  const s = v.replace(/\r\n?/g, '\n').replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (s.length > 500 || CONTROL.test(s)) throw bad('Keep the message to 500 characters of plain text.');
  return s;
}
const EMAIL = /^[^\s@<>()[\]\\,;:"]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;
function replyTo(v) {
  const s = typeof v === 'string' ? v.trim() : '';
  const fail = () => bad('Give an email address, or a web address starting with https://, where they can reply.');
  if (!s || s.length > 200 || /\s/.test(s) || CONTROL.test(s)) throw fail(); // no space and no line break: nothing can be added to a header
  if (EMAIL.test(s)) return s;
  let u;
  try { u = new URL(s); } catch { throw fail(); }
  if (u.protocol !== 'https:' || u.username || u.password || !u.hostname.includes('.') || /^[\d.]+$/.test(u.hostname)) throw fail();
  return s;
}

export async function createInvite(ctx, employer, handle, input, limiter, mailer) {
  const { db, now } = ctx;
  const row = visibleCandidate(db, employer.id, handle);
  if (!row) throw missed(employer, limiter); // hidden, blocked, unknown: one answer, and guessing is limited
  const b = input && typeof input === 'object' && !Array.isArray(input) ? input : null;
  if (!b) throw bad('Send the role, a message and where to reply.');
  const f = { roleTitle: roleTitle(b.roleTitle), message: message(b.message), replyTo: replyTo(b.replyTo) };
  if (!db.prepare('SELECT 1 FROM employer_views WHERE employer_id = ? AND candidate_id = ?').get(employer.id, row.user_id)) throw new HttpError(409, 'view_first', 'Open their profile first, then invite them.');
  const t = now();
  const id = `inv_${randomBytes(9).toString('base64url')}`;
  db.exec('BEGIN IMMEDIATE');
  try {
    const states = db.prepare('SELECT state FROM invites WHERE employer_id = ? AND candidate_id = ?').all(employer.id, row.user_id).map((r) => r.state);
    if (states.includes('sent')) throw new HttpError(409, 'already_invited', 'You have already invited this person. Wait for their answer.');
    if (states.length) throw new HttpError(409, 'invite_declined', 'This person said no to an invitation from you, so you cannot invite them again.');
    const raised = t - (employer.decided_at ?? employer.created_at) >= CANDIDATE_LIMITS.newForDays * DAY;
    const cap = raised ? INVITE_LIMITS.perDayAfter30Days : INVITE_LIMITS.perDayNew;
    if (db.prepare('SELECT COUNT(*) AS n FROM invites WHERE employer_id = ? AND sent_at > ?').get(employer.id, t - DAY).n >= cap) throw new HttpError(429, 'invite_limit', 'You have sent as many invitations as one day allows. Try again tomorrow.');
    db.prepare("INSERT INTO invites (id, state, employer_id, candidate_id, role_title, message, reply_to, sent_at) VALUES (?, 'sent', ?, ?, ?, ?, ?, ?)").run(id, employer.id, row.user_id, f.roleTitle, f.message, f.replyTo, t);
    db.exec('COMMIT');
  } catch (err) { db.exec('ROLLBACK'); throw err; }
  const to = db.prepare('SELECT email FROM users WHERE id = ?').get(row.user_id)?.email;
  if (to && mailer) {
    try {
      await mailer.send({
        to, subject: `${employer.name} would like to talk to you on Skillink`,
        text: `${employer.name} found your Skillink passport and would like to talk to you about a role: ${f.roleTitle}.\n\n${f.message ? `Their message:\n${f.message}\n\n` : ''}To reply, use: ${f.replyTo}\n\nYou do not have to reply. In Skillink, open your Passport and then Invitations to say no or to block this employer. Skillink has not checked this offer: never pay money to get a job.\n`,
      });
    } catch (err) { logError('invite-mail', err); } // the invitation is in the app either way
  }
  return { id };
}

export function listInvites(ctx, user, query = {}) {
  const m = typeof query.cursor === 'string' ? /^(\d{1,15}):([A-Za-z0-9_-]{1,64})$/.exec(query.cursor) : null;
  if (query.cursor !== undefined && !m) throw new HttpError(400, 'bad_cursor', 'That page marker is not valid.');
  const rows = ctx.db.prepare(`SELECT i.id, i.state, i.role_title, i.message, i.reply_to, i.sent_at, e.name FROM invites i JOIN employers e ON e.id = i.employer_id
    WHERE i.candidate_id = ? ${m ? 'AND (i.sent_at < ? OR (i.sent_at = ? AND i.id < ?))' : ''} ORDER BY i.sent_at DESC, i.id DESC LIMIT ?`)
    .all(user.id, ...(m ? [Number(m[1]), Number(m[1]), m[2]] : []), INVITE_LIMITS.page + 1);
  const page = rows.slice(0, INVITE_LIMITS.page);
  return {
    items: page.map((r) => ({ id: r.id, employerName: r.name, roleTitle: r.role_title, message: r.message, replyTo: r.reply_to, sentAt: r.sent_at, state: r.state })),
    next: rows.length > INVITE_LIMITS.page ? `${page.at(-1).sent_at}:${page.at(-1).id}` : null,
  };
}

// 'declined' says no to this invitation (final for this employer); 'blocked' also takes the person out of the employer's search.
export function decideInvite(ctx, user, id, how) {
  const { db, now } = ctx;
  const inv = typeof id === 'string' ? db.prepare('SELECT * FROM invites WHERE id = ? AND candidate_id = ?').get(id, user.id) : null;
  if (!inv) throw new HttpError(404, 'not_found', 'We could not find that invitation.');
  const t = now();
  db.exec('BEGIN IMMEDIATE');
  try {
    if (how === 'blocked') {
      if (inv.state !== 'blocked') db.prepare("UPDATE invites SET state = 'blocked', decided_at = ? WHERE id = ?").run(t, id);
      const added = db.prepare('INSERT OR IGNORE INTO employer_blocks (candidate_id, employer_id, at) VALUES (?, ?, ?)').run(user.id, inv.employer_id, t).changes;
      if (added) note(ctx, 'block', { user: user.id, employer: inv.employer_id });
    } else if (inv.state === 'sent') db.prepare("UPDATE invites SET state = 'declined', decided_at = ? WHERE id = ?").run(t, id);
    db.exec('COMMIT');
  } catch (err) { db.exec('ROLLBACK'); throw err; }
  return { ok: true };
}

export function pruneRecruiting({ db, now }) {
  const cut = now() - INVITE_LIMITS.keepDays * DAY;
  db.prepare('DELETE FROM employer_views WHERE at < ?').run(cut);
  db.prepare('DELETE FROM invites WHERE sent_at < ?').run(cut);
}
