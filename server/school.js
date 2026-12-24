// Verifying a school address (E140). The sign-in address counts by itself when it is a school's, since its owner already
// proved access to it. The address is never shown to anyone else; only the level it gives is.
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { resignBadge } from './credentials/badges.js';
import { CODE_TTL_MS, MAX_CODE_ATTEMPTS, RESEND_AFTER_MS } from './lib/auth.js';
import { HttpError } from './lib/http.js';
import { note } from './lib/ledger.js';
import { isSchoolEmail } from '../web/js/shared/school.js';

export const identityOf = (user) => (user && (user.school_email || isSchoolEmail(user.email)) ? 'school_email' : 'email');

const hash = (secret, userId, email, code) => createHmac('sha256', secret).update(`school\n${userId}\n${email}\n${code}`).digest('hex');

export function schoolCooldownLeft({ db, now }, userId) {
  const row = db.prepare('SELECT sent_at FROM school_codes WHERE user_id = ?').get(userId);
  return row ? Math.max(0, Math.ceil((RESEND_AFTER_MS - (now() - row.sent_at)) / 1000)) : 0;
}

export function issueSchoolCode({ db, secret, now }, userId, email) {
  const t = now();
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  db.prepare(`INSERT INTO school_codes (user_id, email, code_hash, expires_at, attempts, sent_at) VALUES (?, ?, ?, ?, 0, ?)
    ON CONFLICT(user_id) DO UPDATE SET email = excluded.email, code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0, sent_at = excluded.sent_at`)
    .run(userId, email, hash(secret, userId, email, code), t + CODE_TTL_MS, t);
  return code;
}
export const dropSchoolCode = ({ db }, userId) => db.prepare('DELETE FROM school_codes WHERE user_id = ?').run(userId);

export function verifySchoolCode(ctx, userId, code) {
  const { db, secret, now } = ctx;
  const row = db.prepare('SELECT * FROM school_codes WHERE user_id = ?').get(userId);
  if (!row || now() > row.expires_at) throw new HttpError(410, 'expired', 'That code has expired. Ask for a new one.');
  if (!timingSafeEqual(Buffer.from(row.code_hash), Buffer.from(hash(secret, userId, row.email, code)))) {
    const left = MAX_CODE_ATTEMPTS - row.attempts - 1;
    if (left > 0) db.prepare('UPDATE school_codes SET attempts = attempts + 1 WHERE user_id = ?').run(userId);
    else dropSchoolCode(ctx, userId);
    throw new HttpError(400, 'invalid_code', 'That code is not right.', { attemptsLeft: left });
  }
  dropSchoolCode(ctx, userId);
  // Said only to someone who has just shown they can read that mailbox.
  if (db.prepare('SELECT 1 FROM users WHERE id != ? AND (school_email = ? OR email = ?)').get(userId, row.email, row.email)) {
    throw new HttpError(409, 'school_email_taken', 'That address already belongs to another Skillink account.');
  }
  db.prepare('UPDATE users SET school_email = ? WHERE id = ?').run(row.email, userId);
  syncIdentity(ctx, userId);
}

export function removeSchoolEmail(ctx, userId) {
  dropSchoolCode(ctx, userId);
  if (ctx.db.prepare('UPDATE users SET school_email = NULL WHERE id = ? AND school_email IS NOT NULL').run(userId).changes) note(ctx, 'school', { user: userId });
  syncIdentity(ctx, userId);
}

// Brings every unended badge in line with what its holder has verified, and signs it again. Run on a change, at start and
// hourly, so a restored database or an address that counted before this existed comes right too.
export function syncIdentity(ctx, userId = null) {
  const rows = ctx.db.prepare(`SELECT b.seq, b.identity_level, u.email, u.school_email FROM badges b JOIN users u ON u.id = b.user_id
    WHERE b.expires_at > ? ${userId ? 'AND b.user_id = ?' : ''}`).all(ctx.now() + 1000, ...(userId ? [userId] : []));
  let changed = 0;
  for (const r of rows) {
    const level = identityOf(r);
    if (level !== r.identity_level && resignBadge(ctx, r.seq, { identityLevel: level }, 'identity')) changed++;
  }
  return changed;
}
