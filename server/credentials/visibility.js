// Visibility, Seen by and blocks (chat 8, candidate side). Off by default: nobody is discoverable until the person says so,
// and recruiters see a handle, never a user id (E22). An employer is shown by name and day, never a person.
import { note } from '../lib/ledger.js';
import { randomBytes } from 'node:crypto';
import { audit } from '../lib/audit.js';
import { HttpError } from '../lib/http.js';
import { badgeStatus } from '../../web/js/shared/states.js';

const DAY = 86_400_000;
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'; // no 0 o 1 l i, so a handle reads aloud without mistakes
const VIEWS_KEPT_DAYS = 365;
const newHandle = () => 'sk-' + Array.from(randomBytes(8), (b) => ALPHABET[b % ALPHABET.length]).join('');

export function getVisibility({ db }, user) {
  const r = db.prepare('SELECT discoverable, shown_badge_ids FROM candidate_visibility WHERE user_id = ?').get(user.id);
  const blocked = db.prepare('SELECT employer_id FROM employer_blocks WHERE candidate_id = ?').all(user.id).map((x) => x.employer_id);
  return { discoverable: Boolean(r?.discoverable), shownBadgeIds: r ? JSON.parse(r.shown_badge_ids) : [], blockedEmployerIds: blocked };
}

export function putVisibility(ctx, user, body) {
  const { db, now } = ctx;
  const ids = Array.isArray(body?.shownBadgeIds) ? [...new Set(body.shownBadgeIds)] : null;
  if (typeof body?.discoverable !== 'boolean' || !ids || ids.length > 50 || ids.some((x) => typeof x !== 'string' || x.length > 64)) {
    throw new HttpError(400, 'bad_badges', 'Choose which of your current badges employers may see.');
  }
  const t = now();
  for (const id of ids) {
    const b = db.prepare('SELECT * FROM badges WHERE id = ? AND user_id = ?').get(id, user.id);
    if (!b || !['valid', 'expiring'].includes(badgeStatus({ expiresAt: b.expires_at, revokedAt: b.revoked_at, supersededBy: b.superseded_by }, t))) {
      throw new HttpError(400, 'bad_badges', 'Choose which of your current badges employers may see.');
    }
  }
  const had = db.prepare('SELECT 1 FROM candidate_visibility WHERE user_id = ?').get(user.id);
  if (had) db.prepare('UPDATE candidate_visibility SET discoverable = ?, shown_badge_ids = ?, updated_at = ? WHERE user_id = ?').run(body.discoverable ? 1 : 0, JSON.stringify(ids), t, user.id);
  else {
    for (let tries = 0; ; tries++) {
      try { db.prepare('INSERT INTO candidate_visibility (user_id, discoverable, handle, shown_badge_ids, updated_at) VALUES (?, ?, ?, ?, ?)').run(user.id, body.discoverable ? 1 : 0, newHandle(), JSON.stringify(ids), t); break; }
      catch (err) { if (tries > 5 || !/UNIQUE/.test(String(err.message))) throw err; }
    }
  }
  note(ctx, 'visibility', { user: user.id, discoverable: body.discoverable, shown: ids });
  audit(ctx, { actorId: user.id, actorRole: user.role, action: 'visibility.changed', subjectType: 'user', subjectId: user.id, detail: { discoverable: body.discoverable, badges: ids.length } });
  return getVisibility(ctx, user);
}

export function listViews({ db, now }, user) {
  const blocked = new Set(db.prepare('SELECT employer_id FROM employer_blocks WHERE candidate_id = ?').all(user.id).map((x) => x.employer_id));
  const rows = db.prepare('SELECT e.id AS employerId, e.name AS employerName, MAX(v.at) AS at FROM employer_views v JOIN employers e ON e.id = v.employer_id WHERE v.candidate_id = ? AND v.at > ? GROUP BY e.id ORDER BY at DESC LIMIT 50')
    .all(user.id, now() - VIEWS_KEPT_DAYS * DAY);
  return { items: rows.map((r) => ({ ...r, blocked: blocked.has(r.employerId) })), next: null };
}

// Only an employer the person was shown can be blocked, so an id cannot be used to probe which employers exist.
export function blockEmployer(ctx, user, employerId) {
  const { db, now } = ctx;
  const seen = typeof employerId === 'string' && db.prepare('SELECT 1 FROM employer_views WHERE candidate_id = ? AND employer_id = ?').get(user.id, employerId);
  if (!seen) throw new HttpError(404, 'unknown_employer', 'We could not find that employer in your list.');
  const added = db.prepare('INSERT OR IGNORE INTO employer_blocks (candidate_id, employer_id, at) VALUES (?, ?, ?)').run(user.id, employerId, now()).changes;
  if (added) note(ctx, 'block', { user: user.id, employer: employerId });
  if (added) audit(ctx, { actorId: user.id, actorRole: user.role, action: 'block.created', subjectType: 'employer', subjectId: employerId }); // one row however many taps
  return { ok: true };
}

export function unblockEmployer(ctx, user, employerId) {
  const r = ctx.db.prepare('DELETE FROM employer_blocks WHERE candidate_id = ? AND employer_id = ?').run(user.id, typeof employerId === 'string' ? employerId : '');
  if (r.changes) audit(ctx, { actorId: user.id, actorRole: user.role, action: 'block.removed', subjectType: 'employer', subjectId: employerId });
  return { ok: true };
}
