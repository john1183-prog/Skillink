// Share links (chat 8). A link is 16 random bytes, never derived from a person or a counter, and it names nothing: the page
// that opens it (chat 9) reads who and what from the database. Opens are counted and never attributed.
import { note } from '../lib/ledger.js';
import { randomBytes } from 'node:crypto';
import { audit } from '../lib/audit.js';
import { HttpError } from '../lib/http.js';
import { badgeStatus, linkStatus } from '../../web/js/shared/states.js';

const DAY = 86_400_000;
export const SHARE_POLICY = { minDays: 1, maxDays: 90, maxBadges: 20, maxActive: 20, keepAfterExpiryDays: 30 };
const ID = /^[A-Za-z0-9_-]{22}$/;

const activeCount = ({ db, now }, userId) => db.prepare('SELECT COUNT(*) AS n FROM share_links WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ?').get(userId, now()).n;
const shareable = (b, t) => ['valid', 'expiring'].includes(badgeStatus({ expiresAt: b.expires_at, revokedAt: b.revoked_at, supersededBy: b.superseded_by }, t));

export function createShare(ctx, user, body, publicUrl = '') {
  const { db, now } = ctx;
  const ids = Array.isArray(body?.badgeIds) ? [...new Set(body.badgeIds)] : [];
  if (!ids.length || ids.length > SHARE_POLICY.maxBadges || ids.some((x) => typeof x !== 'string' || x.length > 64)) {
    throw new HttpError(400, 'no_badges', 'Choose at least one of your current badges to share.');
  }
  const days = body.expiresInDays;
  if (!Number.isInteger(days) || days < SHARE_POLICY.minDays || days > SHARE_POLICY.maxDays) {
    throw new HttpError(400, 'bad_expiry', `Choose how long the link lasts: from ${SHARE_POLICY.minDays} to ${SHARE_POLICY.maxDays} days.`);
  }
  const t = now();
  // Someone else's badge, a made-up id and a badge that is no longer current all get the same answer.
  const rows = ids.map((id) => db.prepare('SELECT * FROM badges WHERE id = ? AND user_id = ?').get(id, user.id));
  if (rows.some((b) => !b || !shareable(b, t))) throw new HttpError(400, 'no_badges', 'Choose at least one of your current badges to share.');
  if (activeCount(ctx, user.id) >= SHARE_POLICY.maxActive) throw new HttpError(409, 'too_many_links', `You have ${SHARE_POLICY.maxActive} links open. Revoke one you no longer need, then make a new one.`);
  const id = randomBytes(16).toString('base64url');
  const expiresAt = t + days * DAY;
  db.prepare('INSERT INTO share_links (id, user_id, badge_ids, created_at, expires_at) VALUES (?, ?, ?, ?, ?)').run(id, user.id, JSON.stringify(ids), t, expiresAt);
  audit(ctx, { actorId: user.id, actorRole: user.role, action: 'share.created', subjectType: 'share', subjectId: id, detail: { badges: ids.length, days } });
  return { id, url: `${publicUrl}/p/${id}`, expiresAt };
}

export function listShares(ctx, user) {
  const t = ctx.now();
  const rows = ctx.db.prepare('SELECT * FROM share_links WHERE user_id = ? ORDER BY created_at DESC, id LIMIT 50').all(user.id);
  const opens = ctx.db.prepare('SELECT COUNT(*) AS n, MAX(at) AS last FROM link_opens WHERE link_id = ?');
  return {
    items: rows.map((l) => {
      const o = opens.get(l.id);
      return { id: l.id, badgeIds: JSON.parse(l.badge_ids), createdAt: l.created_at, expiresAt: l.expires_at, status: l.revoked_at !== null ? 'revoked' : linkStatus({ expiresAt: l.expires_at, revokedAt: null }, t), opens: o.n, ...(o.last ? { lastOpenAt: o.last } : {}) };
    }),
    next: null,
  };
}

// One tap, and it is final: the link stops working at once. Revoking twice is fine; a link that is not yours is not_found.
export function revokeShare(ctx, user, id) {
  const { db, now } = ctx;
  const own = typeof id === 'string' && id.length <= 64 ? db.prepare('SELECT revoked_at FROM share_links WHERE id = ? AND user_id = ?').get(id, user.id) : null;
  if (!own) throw new HttpError(404, 'not_found', 'We could not find that link.');
  if (own.revoked_at === null) {
    db.prepare('UPDATE share_links SET revoked_at = ? WHERE id = ? AND user_id = ?').run(now(), id, user.id);
    note(ctx, 'share', { share: id });
    audit(ctx, { actorId: user.id, actorRole: user.role, action: 'share.revoked', subjectType: 'share', subjectId: id });
  }
  return { ok: true };
}

// What the public page (chat 9) calls. Unknown, expired and revoked links all give null, so the page cannot tell them apart
// and has nothing to show but its generic "this link is not available" page. A live link is counted as opened (never by whom).
export function openShare(ctx, id, { count = true } = {}) {
  const { db, now } = ctx;
  if (typeof id !== 'string' || !ID.test(id)) return null;
  const l = db.prepare('SELECT * FROM share_links WHERE id = ?').get(id);
  const t = now();
  if (!l || linkStatus({ expiresAt: l.expires_at, revokedAt: l.revoked_at }, t) !== 'active') return null;
  if (count) db.prepare('INSERT INTO link_opens (link_id, at) VALUES (?, ?)').run(id, t);
  const badges = JSON.parse(l.badge_ids).map((bid) => db.prepare('SELECT * FROM badges WHERE id = ? AND user_id = ?').get(bid, l.user_id)).filter(Boolean);
  return { expiresAt: l.expires_at, userId: l.user_id, badges }; // userId is for the page to look up the display name; it is never printed
}

// Retention (personal-data.md): a link and its open times are removed 30 days after it expires.
export function pruneShares({ db, now }) {
  return db.prepare('DELETE FROM share_links WHERE expires_at < ?').run(now() - SHARE_POLICY.keepAfterExpiryDays * DAY).changes;
}
