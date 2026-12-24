// Badges (chat 8). A badge is a row the app reads and a signed token a third party can check. It is made from an attempt that is
// final and passed (E54), once (a unique index), and a failed signing never loses a result: the sweep issues it later.
// The token carries no name, email or user id (E78); the pages bind the name from the database.
import { note } from '../lib/ledger.js';
import { identityOf } from '../school.js';
import { randomBytes } from 'node:crypto';
import { audit } from '../lib/audit.js';
import { HttpError } from '../lib/http.js';
import { logError } from '../lib/log.js';
import { loadContent } from '../content/load.js';
import { badgeStatus } from '../../web/js/shared/states.js';
import { makeStatusList, sign } from '../lib/jws.js';
import { logBadge } from './log.js';

const DAY = 86_400_000;
export const BADGE_POLICY = { validDays: 365, statusRefreshMs: 20 * 60 * 1000 };
const STATE = { valid: 'verified', expiring: 'expiring', expired: 'expired', revoked: 'revoked' };
const newId = () => randomBytes(16).toString('base64url');
const statusOf = (b, t) => badgeStatus({ expiresAt: b.expires_at, revokedAt: b.revoked_at, supersededBy: b.superseded_by }, t);
const view = (b, t) => ({ id: b.id, status: statusOf(b, t), proofLevel: b.proof_level, identityLevel: b.identity_level, issuedAt: b.issued_at, expiresAt: b.expires_at });

function claims(b, skill) {
  return {
    jti: b.id,
    iss: 'Skillink',
    exp: Math.floor(b.expiresAt / 1000),
    vc: {
      type: ['VerifiableCredential', 'OpenBadgeCredential'],
      issuer: { name: 'Skillink' },
      credentialSubject: {
        achievement: { id: `skillink:skill:${b.skillId}`, name: skill?.name ?? b.skillId, criteria: 'Passed the Skillink exam for this skill.' },
        proofLevel: b.proofLevel, identityLevel: b.identityLevel, bankVersion: b.bankVersion,
      },
      credentialStatus: { type: 'BitstringStatusListEntry', statusPurpose: 'revocation', statusListIndex: b.seq, statusListCredential: '/status/badges.json' },
    },
  };
}

// Issues the badge for one attempt that is final and passed. Safe to call twice: the second call returns the first badge.
// Returns the badge id, or null when there is nothing to issue (not passed, not final, or no signer here).
export function issueForAttempt(ctx, attemptId) {
  const { db, now, signer } = ctx;
  const a = db.prepare("SELECT * FROM attempts WHERE id = ? AND state = 'final' AND passed = 1").get(attemptId);
  if (!a) return null;
  const had = db.prepare('SELECT id FROM badges WHERE attempt_id = ?').get(a.id);
  if (had) return had.id;
  if (!signer) return null;
  const skill = loadContent().skills.find((s) => s.id === a.skill_id);
  const t = now();
  const id = newId();
  db.exec('BEGIN IMMEDIATE');
  try {
    const again = db.prepare('SELECT id FROM badges WHERE attempt_id = ?').get(a.id);
    if (again) { db.exec('ROLLBACK'); return again.id; }
    const b = { id, skillId: a.skill_id, proofLevel: a.proof_level, identityLevel: identityOf(db.prepare('SELECT email, school_email FROM users WHERE id = ?').get(a.user_id)), bankVersion: a.bank_version, expiresAt: t + BADGE_POLICY.validDays * DAY };
    b.seq = Number(db.prepare('INSERT INTO badges (id, user_id, skill_id, attempt_id, proof_level, identity_level, bank_version, issued_at, expires_at, key_id, jws) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, a.user_id, a.skill_id, a.id, b.proofLevel, b.identityLevel, b.bankVersion, t, b.expiresAt, signer.keyId, '').lastInsertRowid);
    db.prepare('UPDATE badges SET jws = ? WHERE seq = ?').run(sign(claims(b, skill), signer, t), b.seq);
    // A renewal supersedes the earlier badge for this skill. If a newer pass already has its badge (a late sweep), this one is the old one.
    const others = db.prepare('SELECT b.seq, b.id, x.final_at FROM badges b JOIN attempts x ON x.id = b.attempt_id WHERE b.user_id = ? AND b.skill_id = ? AND b.seq != ? AND b.revoked_at IS NULL AND b.superseded_by IS NULL').all(a.user_id, a.skill_id, b.seq);
    let renewed = false;
    for (const o of others) {
      const newer = o.final_at > a.final_at;
      const [oldSeq, oldId, byId] = newer ? [b.seq, id, o.id] : [o.seq, o.id, id];
      db.prepare('UPDATE badges SET superseded_by = ? WHERE seq = ?').run(byId, oldSeq);
      logBadge(ctx, { badgeSeq: oldSeq, badgeId: oldId, event: 'superseded', actorRole: 'system', reason: 'renewed' });
      audit(ctx, { actorId: null, actorRole: 'system', action: 'badge.superseded', subjectType: 'badge', subjectId: oldId, detail: { by: byId } });
      renewed = renewed || !newer;
    }
    logBadge(ctx, { badgeSeq: b.seq, badgeId: id, event: 'issued', actorRole: 'system' });
    audit(ctx, { actorId: null, actorRole: 'system', action: 'badge.issued', subjectType: 'badge', subjectId: id, detail: { skillId: a.skill_id, renewal: renewed } });
    db.exec('COMMIT');
    return id;
  } catch (err) { db.exec('ROLLBACK'); throw err; }
}

// A signing problem must never undo a result, so callers on the exam path use this: it logs and moves on, and the sweep tries again.
export function issueSafely(ctx, attemptId) {
  try { return issueForAttempt(ctx, attemptId); } catch (err) { logError('badge', err); return null; }
}

// Issues every badge that is owed: at start, hourly, and before the passport is read. Oldest result first, so renewals chain in order.
export function issueMissing(ctx, userId = null) {
  const sql = `SELECT a.id FROM attempts a LEFT JOIN badges b ON b.attempt_id = a.id WHERE a.state = 'final' AND a.passed = 1 AND b.seq IS NULL ${userId ? 'AND a.user_id = ?' : ''} ORDER BY a.final_at, a.id`;
  const ids = (userId ? ctx.db.prepare(sql).all(userId) : ctx.db.prepare(sql).all()).map((r) => r.id);
  let n = 0;
  for (const id of ids) if (issueSafely(ctx, id)) n++;
  return n;
}

// Signs a badge again from its database row, keeping its id, position and dates, so a withdrawn one stays withdrawn.
// `changes` alters what it says. Returns false when there is no usable signer or the badge has ended.
export function resignBadge(ctx, seq, changes, reason) {
  const { db, now, signer } = ctx;
  if (!signer || !db.prepare('SELECT 1 FROM signing_keys WHERE key_id = ? AND retired_at IS NULL AND compromised_at IS NULL').get(signer.keyId)) return false;
  const r = db.prepare('SELECT * FROM badges WHERE seq = ? AND expires_at > ?').get(seq, now() + 1000);
  if (!r) return false;
  const b = { id: r.id, seq: r.seq, skillId: r.skill_id, proofLevel: r.proof_level, identityLevel: r.identity_level, bankVersion: r.bank_version, expiresAt: r.expires_at, ...changes };
  const jws = sign(claims(b, loadContent().skills.find((s) => s.id === b.skillId)), signer, now());
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare('UPDATE badges SET jws = ?, key_id = ?, identity_level = ? WHERE seq = ?').run(jws, signer.keyId, b.identityLevel, r.seq);
    audit(ctx, { actorId: null, actorRole: 'system', action: 'badge.reissued', subjectType: 'badge', subjectId: r.id, detail: { reason } });
    db.exec('COMMIT');
  } catch (err) { db.exec('ROLLBACK'); throw err; }
  return true;
}

// After a key leak: every unended badge signed by a compromised key is signed again. Does nothing until the server holds
// a key that is not compromised or retired.
export function reissueCompromised(ctx) {
  const rows = ctx.db.prepare('SELECT b.seq FROM badges b JOIN signing_keys k ON k.key_id = b.key_id WHERE k.compromised_at IS NOT NULL ORDER BY b.seq').all();
  return rows.filter((r) => resignBadge(ctx, r.seq, {}, 'key_compromised')).length;
}

export function badgeIdForAttempt(ctx, a) {
  const had = ctx.db.prepare('SELECT id FROM badges WHERE attempt_id = ?').get(a.id);
  if (had) return had.id;
  return a.state === 'final' && a.passed ? issueSafely(ctx, a.id) : null;
}

export function passportOf(ctx, user) {
  issueMissing(ctx, user.id);
  const t = ctx.now();
  const rows = ctx.db.prepare('SELECT * FROM badges WHERE user_id = ? AND superseded_by IS NULL ORDER BY issued_at DESC, seq DESC').all(user.id);
  const seen = new Set();
  const skills = [];
  for (const b of rows) {
    if (seen.has(b.skill_id)) continue;
    seen.add(b.skill_id);
    const badge = view(b, t);
    skills.push({ skillId: b.skill_id, state: STATE[badge.status], badge });
  }
  return { skills, readiness: { verified: skills.filter((s) => s.state === 'verified' || s.state === 'expiring').length, total: loadContent().skills.length } };
}

// Owner only: another person's badge is not_found, exactly like one that does not exist.
export function badgeOf(ctx, user, id) {
  const b = typeof id === 'string' && id.length <= 64 ? ctx.db.prepare('SELECT * FROM badges WHERE id = ? AND user_id = ?').get(id, user.id) : null;
  if (!b) throw new HttpError(404, 'not_found', 'We could not find that badge.');
  const t = ctx.now();
  const v = view(b, t);
  return {
    badge: { ...v, skillId: b.skill_id, bankVersion: b.bank_version, ...(b.revoked_at ? { revokedAt: b.revoked_at, revokeReason: b.revoke_reason } : {}), ...(b.superseded_by ? { supersededBy: b.superseded_by } : {}) },
    status: v.status,
    jws: b.jws,
  };
}

// Staff revoke (the route arrives with the reports queue in chat 10; the logic and its tests live here).
export function revokeBadge(ctx, { badgeId, actor, reason }) {
  const why = typeof reason === 'string' && reason.trim().length >= 3 && reason.trim().length <= 1000 ? reason.trim() : null;
  if (!why) throw new HttpError(400, 'reason_required', 'Write the reason for this decision.');
  const { db, now } = ctx;
  db.exec('BEGIN IMMEDIATE');
  try {
    const b = db.prepare('SELECT seq, id, revoked_at FROM badges WHERE id = ?').get(badgeId);
    if (!b) throw new HttpError(404, 'not_found', 'No such badge.');
    if (b.revoked_at !== null) throw new HttpError(409, 'already_revoked', 'This badge is already revoked.');
    db.prepare('UPDATE badges SET revoked_at = ?, revoke_reason = ? WHERE seq = ?').run(now(), why, b.seq);
    logBadge(ctx, { badgeSeq: b.seq, badgeId: b.id, event: 'revoked', actorRole: actor.role, reason: why });
    audit(ctx, { actorId: actor.id, actorRole: actor.role, action: 'badge.revoked', subjectType: 'badge', subjectId: b.id });
    note(ctx, 'badge', { badge: b.id });
    db.exec('COMMIT');
    return { ok: true };
  } catch (err) { db.exec('ROLLBACK'); throw err; }
}

// The signed list of revoked, superseded and erased positions (E37). Rebuilt when the log or the highest position changes, and at
// least every 20 minutes, so a list that a verifier fetches always has most of its hour left.
export function statusList(ctx) {
  if (!ctx.signer) throw new HttpError(503, 'signing_unavailable', 'Badges cannot be checked right now. Try again later.');
  const { db, now, signer } = ctx;
  const t = now();
  const last = db.prepare('SELECT COALESCE(MAX(seq), 0) AS n FROM badge_log').get().n;
  const maxSeq = db.prepare("SELECT COALESCE((SELECT seq FROM sqlite_sequence WHERE name = 'badges'), 0) AS n").get().n;
  const c = ctx.statusCache;
  if (c && c.last === last && c.maxSeq === maxSeq && t >= c.builtAt && t - c.builtAt < BADGE_POLICY.statusRefreshMs) return c;
  const revokedSeqs = db.prepare("SELECT DISTINCT badge_seq AS s FROM badge_log WHERE event IN ('superseded', 'revoked', 'erased')").all().map((r) => r.s);
  const token = makeStatusList({ revokedSeqs, maxSeq, signer, now: t });
  ctx.statusCache = { token, builtAt: t, last, maxSeq, expiresAt: t + 60 * 60 * 1000 };
  return ctx.statusCache;
}
