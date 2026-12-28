// A recruiter checks a passport (chat 11): paste a share link or a badge code and see what the public page shows, then keep a short
// list of recent checks. No employer approval is needed: checking a passport needs no account at all, this only adds the list.
import { HttpError } from './lib/http.js';
import { openShare } from './credentials/shares.js';
import { identityLabel, proofLabel } from '../web/js/shared/badges.js';
import { COUNTS, PROOF_NOTE, WORD, createStanding, detailPlain, skillName, verdict } from './pages/standing.js';

const ID = /^[A-Za-z0-9_-]{22}$/;
const HOUR = 3_600_000;
export const CHECK_LIMITS = { perHour: 60, keepDays: 365, page: 20 };
const gone = () => new HttpError(404, 'link_unavailable', 'We could not find a passport for that. Check that you copied all of it, or ask the person to share it again.');

// A link to a passport or a badge, a badge id, or a signed badge code. Anything else is null, and the answer is the same as for a dead link.
function parse(input) {
  let s = typeof input === 'string' ? input.replace(/\s+/g, '') : '';
  if (!s || s.length > 2100) return null;
  // A link with or without https:// in front, as the public verify page accepts it.
  const link = /\/([pb])\/([A-Za-z0-9_-]{22})\/?(?=[?#]|$)/.exec(s);
  if (link) return { id: link[2], kind: link[1] === 'p' ? 'share' : 'badge' };
  const q = /[?&]code=([^&#]*)/.exec(s);
  if (q) try { s = decodeURIComponent(q[1]).replace(/\s+/g, ''); } catch { return null; }
  if (s.length <= 2048 && /^[\w-]+\.[\w-]+\.[\w-]+$/.test(s)) return { jws: s };
  return ID.test(s) ? { id: s, kind: 'either' } : null;
}

function resolve(ctx, p) {
  const row = (id) => ctx.db.prepare('SELECT * FROM badges WHERE id = ?').get(id);
  if (p.jws) {
    let jti;
    try { jti = JSON.parse(Buffer.from(p.jws.split('.')[1], 'base64url').toString('utf8')).jti; } catch { return null; }
    const b = typeof jti === 'string' && ID.test(jti) ? row(jti) : null;
    return b && b.jws === p.jws ? { badges: [b], userId: b.user_id, via: 'badge' } : null;
  }
  if (p.kind !== 'badge') {
    const live = openShare(ctx, p.id); // a live link is counted as opened, never by whom
    if (live) return { badges: live.badges, userId: live.userId, via: 'link' };
    if (p.kind === 'share') return null;
  }
  const b = row(p.id);
  return b ? { badges: [b], userId: b.user_id, via: 'badge' } : null;
}

export function createCheck(ctx, user, input, limiter) {
  const { db, now } = ctx;
  if (!limiter.allow(`check:user:${user.id}`, CHECK_LIMITS.perHour, HOUR)) throw new HttpError(429, 'too_many_checks', 'You have made a lot of checks. Wait a while and try again.');
  const p = parse(input?.input);
  const found = p && resolve(ctx, p);
  if (!found || !found.badges.length) throw gone();
  const { checker, nameOf } = createStanding(ctx);
  const run = checker();
  const rows = found.badges.map((b) => ({ b, ...run(b) }));
  // The same rule as the public pages: a passport link shows the name the person chose to share; a lone badge hides it once it is revoked or could not be checked.
  const named = found.via === 'link' || !['revoked', 'unchecked'].includes(rows[0].state);
  const name = named ? nameOf(found.userId) : '';
  const counted = rows.filter((x) => COUNTS.has(x.state)).length;
  db.prepare('INSERT INTO recruiter_checks (recruiter_id, candidate_id, badge_count, at, named) VALUES (?, ?, ?, ?, ?)').run(user.id, found.userId, counted, now(), named ? 1 : 0);
  return {
    passport: {
      via: found.via, name: name || null,
      verdict: found.via === 'badge' ? `${skillName(rows[0].b.skill_id)}: ${WORD[rows[0].state]}` : verdict(rows.map((x) => x.state)),
      badges: rows.map(({ b, state }) => ({ skillId: b.skill_id, skill: skillName(b.skill_id), state, word: WORD[state], detail: detailPlain(state, b.expires_at), how: `${proofLabel(b.proof_level)} \u00b7 ${identityLabel(b.identity_level)}`, expiresAt: b.expires_at })),
      notes: [...new Set(rows.map((x) => PROOF_NOTE[x.b.proof_level]).filter(Boolean))],
    },
  };
}

export function listChecks(ctx, user, query = {}) {
  const { db } = ctx;
  const m = typeof query.cursor === 'string' ? /^(\d{1,15}):(\d{1,15})$/.exec(query.cursor) : null;
  if (query.cursor !== undefined && !m) throw new HttpError(400, 'bad_cursor', 'That page marker is not valid.');
  const rows = db.prepare(`SELECT id, candidate_id, badge_count, at, named FROM recruiter_checks WHERE recruiter_id = ? ${m ? 'AND (at < ? OR (at = ? AND id < ?))' : ''} ORDER BY at DESC, id DESC LIMIT ?`)
    .all(user.id, ...(m ? [Number(m[1]), Number(m[1]), Number(m[2])] : []), CHECK_LIMITS.page + 1);
  const { nameOf } = createStanding(ctx);
  const page = rows.slice(0, CHECK_LIMITS.page);
  return { items: page.map((r) => ({ at: r.at, candidateName: (r.named && nameOf(r.candidate_id)) || null, badgeCount: r.badge_count })), next: rows.length > CHECK_LIMITS.page ? `${page.at(-1).at}:${page.at(-1).id}` : null };
}

export function pruneChecks({ db, now }) {
  db.prepare('DELETE FROM recruiter_checks WHERE at < ?').run(now() - CHECK_LIMITS.keepDays * 86_400_000);
}
