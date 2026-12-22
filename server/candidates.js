// The approved recruiter's search, one profile and shortlist (chat 11, E125). Only people who chose to be discoverable and have not
// blocked this employer ever appear; a person who is hidden, blocked or unknown gets the same answer. Badges come from the same checks
// as the public page (server/pages/standing.js), and by default only badges that count today are listed.
import { HttpError } from './lib/http.js';
import { loadContent } from './content/load.js';
import { identityLabel, proofLabel } from '../web/js/shared/badges.js';
import { COUNTS, WORD, createStanding, skillName } from './pages/standing.js';

const DAY = 86_400_000;
// maxDepth: one search never reaches past its first 100 people (narrow it to see others); missesPerDay: guesses at a handle that is hidden, blocked or unknown.
export const CANDIDATE_LIMITS = { searchesPerDay: 200, viewsNew: 60, viewsAfter30Days: 150, newForDays: 30, page: 20, maxSkills: 10, maxDepth: 100, missesPerDay: 100 };
const PROOF_RANK = ['online_quiz_unsupervised'];
const IDENTITY_RANK = ['email', 'school_email'];
const HANDLE = /^[A-Za-z0-9_-]{1,64}$/;
const notFound = () => new HttpError(404, 'not_found', 'We could not find that person.');
// A guess at a handle that is not there counts against the employer; enough of them and the answer changes, so a guessing script learns nothing and is stopped.
export const missed = (employer, limiter) => (limiter.allow(`miss:employer:${employer.id}`, CANDIDATE_LIMITS.missesPerDay, DAY) ? notFound() : new HttpError(429, 'lookup_limit', 'Too many of those people could not be found. Try again tomorrow.'));
const badQuery = (m) => new HttpError(400, 'bad_query', m);

// The employer behind a recruiter, if (and only if) it is approved.
export function approvedEmployer(db, user) {
  const e = db.prepare('SELECT * FROM employers WHERE owner_id = ?').get(user.id);
  if (!e) throw new HttpError(403, 'employer_not_approved', 'Join as an employer first. You can search once we have approved you.');
  if (e.state !== 'approved') throw new HttpError(403, 'employer_not_approved', 'Your employer has not been approved yet, so you cannot search for people or post jobs. Your status page says where it stands.');
  return e;
}

// A person this employer may see: discoverable, and has not blocked this employer.
const visibleSql = `SELECT cv.user_id, cv.handle, cv.shown_badge_ids FROM candidate_visibility cv 
  WHERE cv.discoverable = 1 AND NOT EXISTS (SELECT 1 FROM employer_blocks b WHERE b.candidate_id = cv.user_id AND b.employer_id = ?)`;
const visibleRows = (db, employerId) => db.prepare(visibleSql).all(employerId);
export const visibleCandidate = (db, employerId, handle) => (typeof handle === 'string' && HANDLE.test(handle) ? db.prepare(`${visibleSql} AND cv.handle = ?`).get(employerId, handle) : undefined);

// The badges this person chose to show, each with where it stands today.
function shown(db, row, run) {
  let ids = [];
  try { ids = JSON.parse(row.shown_badge_ids); } catch { /* none */ }
  if (!Array.isArray(ids) || !ids.length) return [];
  const marks = ids.map(() => '?').join(',');
  return db.prepare(`SELECT * FROM badges WHERE user_id = ? AND id IN (${marks}) ORDER BY issued_at DESC, id`).all(row.user_id, ...ids).map((b) => ({ b, state: run(b).state }));
}
const short = ({ b, state }) => ({ skillId: b.skill_id, proofLevel: b.proof_level, identityLevel: b.identity_level, status: state });
const rank = (list, v) => list.indexOf(v);

function throttle(limiter, key, limit, message, code) {
  if (!limiter.allow(key, limit, DAY)) throw new HttpError(429, code, message);
}

function parseQuery(q) {
  const content = loadContent();
  const known = new Set(content.skills.map((s) => s.id));
  const out = { career: null, skills: [], minProof: 0, minIdentity: 0, limit: CANDIDATE_LIMITS.page, cursor: null };
  if (q.career !== undefined) {
    out.career = content.careers.find((c) => c.id === q.career);
    if (!out.career) throw badQuery('That career is not one we know.');
  }
  if (q.skills !== undefined) {
    out.skills = [...new Set(String(q.skills).split(',').map((s) => s.trim()).filter(Boolean))];
    if (out.skills.length > CANDIDATE_LIMITS.maxSkills || out.skills.some((s) => !known.has(s))) throw badQuery(`Choose up to ${CANDIDATE_LIMITS.maxSkills} skills from the list.`);
  }
  if (q.minProof !== undefined) { out.minProof = rank(PROOF_RANK, q.minProof); if (out.minProof < 0) throw badQuery('That proof level is not one we know.'); }
  if (q.minIdentity !== undefined) { out.minIdentity = rank(IDENTITY_RANK, q.minIdentity); if (out.minIdentity < 0) throw badQuery('That identity level is not one we know.'); }
  if (q.limit !== undefined) {
    const n = Number(q.limit);
    if (!Number.isInteger(n) || n < 1 || n > CANDIDATE_LIMITS.page) throw badQuery(`Ask for 1 to ${CANDIDATE_LIMITS.page} people at a time.`);
    out.limit = n;
  }
  if (q.cursor !== undefined) {
    const m = /^(\d{1,3}):(\d{1,15}):([A-Za-z0-9_-]{1,64})$/.exec(String(q.cursor));
    if (!m) throw new HttpError(400, 'bad_cursor', 'That page marker is not valid.');
    out.cursor = { matched: Number(m[1]), latest: Number(m[2]), handle: m[3] };
  }
  return out;
}

export function searchCandidates(ctx, employer, query, limiter) {
  throttle(limiter, `search:employer:${employer.id}`, CANDIDATE_LIMITS.searchesPerDay, 'You have searched a lot today. Try again tomorrow.', 'search_limit');
  const q = parseQuery(query);
  const { checker, nameOf: cleanNameOf } = createStanding(ctx);
  const run = checker();
  const items = [];
  for (const row of visibleRows(ctx.db, employer.id)) {
    const good = shown(ctx.db, row, run).filter((x) => COUNTS.has(x.state) && rank(PROOF_RANK, x.b.proof_level) >= q.minProof && rank(IDENTITY_RANK, x.b.identity_level) >= q.minIdentity);
    if (!good.length) continue; // nothing that counts today: not listed
    const held = new Set(good.map((x) => x.b.skill_id));
    if (q.skills.length && !q.skills.every((s) => held.has(s))) continue;
    if (q.career && !q.career.required.some((s) => held.has(s))) continue;
    const matched = q.career ? q.career.required.filter((s) => held.has(s)).length : q.skills.length || held.size;
    items.push({ handle: row.handle, name: cleanNameOf(row.user_id) || null, matched, latest: Math.max(...good.map((x) => x.b.issued_at)), shownBadges: good.map(short) });
  }
  items.sort((a, b) => b.matched - a.matched || b.latest - a.latest || (a.handle < b.handle ? -1 : 1));
  const after = q.cursor ? items.findIndex((i) => i.matched === q.cursor.matched && i.latest === q.cursor.latest && i.handle === q.cursor.handle) + 1 : 0;
  if (q.cursor && after === 0) throw new HttpError(400, 'bad_cursor', 'That page marker is not valid any more. Search again.');
  const reach = Math.min(items.length, CANDIDATE_LIMITS.maxDepth);
  const page = items.slice(after, Math.min(after + q.limit, reach));
  const last = page.at(-1);
  return { items: page.map(({ latest, ...i }) => i), next: page.length && after + page.length < reach ? `${last.matched}:${last.latest}:${last.handle}` : null, capped: items.length > CANDIDATE_LIMITS.maxDepth };
}

export function getCandidate(ctx, employer, handle, limiter) {
  const { db, now } = ctx;
  const t = now();
  const row = visibleCandidate(db, employer.id, handle);
  if (!row) throw missed(employer, limiter);
  // A view is logged once a day per person, and only new people count towards the day's limit.
  if (!db.prepare('SELECT 1 FROM employer_views WHERE employer_id = ? AND candidate_id = ? AND at > ?').get(employer.id, row.user_id, t - DAY)) {
    const raised = t - (employer.decided_at ?? employer.created_at) >= CANDIDATE_LIMITS.newForDays * DAY;
    const cap = raised ? CANDIDATE_LIMITS.viewsAfter30Days : CANDIDATE_LIMITS.viewsNew;
    const used = db.prepare('SELECT COUNT(DISTINCT candidate_id) AS n FROM employer_views WHERE employer_id = ? AND at > ?').get(employer.id, t - DAY).n;
    if (used >= cap) throw new HttpError(429, 'view_limit', 'You have opened as many profiles as one day allows. Try again tomorrow.');
    db.prepare('INSERT INTO employer_views (employer_id, candidate_id, at) VALUES (?, ?, ?)').run(employer.id, row.user_id, t);
  }
  const { checker, nameOf: cleanNameOf } = createStanding(ctx);
  const badges = shown(db, row, checker());
  const counting = badges.filter((x) => COUNTS.has(x.state));
  const identity = counting.reduce((best, x) => (rank(IDENTITY_RANK, x.b.identity_level) > rank(IDENTITY_RANK, best) ? x.b.identity_level : best), 'email');
  return {
    candidate: {
      handle: row.handle, name: cleanNameOf(row.user_id) || null, identityLevel: identity,
      badges: badges.map(({ b, state }) => ({ skillId: b.skill_id, skill: skillName(b.skill_id), proofLevel: b.proof_level, identityLevel: b.identity_level, status: state, word: WORD[state], how: `${proofLabel(b.proof_level)} \u00b7 ${identityLabel(b.identity_level)}`, expiresAt: b.expires_at })),
    },
    shortlisted: !!db.prepare('SELECT 1 FROM shortlist_entries WHERE employer_id = ? AND candidate_id = ?').get(employer.id, row.user_id),
    invited: !!db.prepare("SELECT 1 FROM invites WHERE employer_id = ? AND candidate_id = ? AND state = 'sent'").get(employer.id, row.user_id),
  };
}

export function addShortlist(ctx, employer, handle, limiter) {
  const row = visibleCandidate(ctx.db, employer.id, handle);
  if (!row) throw missed(employer, limiter);
  ctx.db.prepare('INSERT OR IGNORE INTO shortlist_entries (employer_id, candidate_id, added_at) VALUES (?, ?, ?)').run(employer.id, row.user_id, ctx.now());
  return { ok: true };
}

export function removeShortlist(ctx, employer, handle) {
  const row = typeof handle === 'string' && HANDLE.test(handle) ? ctx.db.prepare('SELECT user_id FROM candidate_visibility WHERE handle = ?').get(handle) : null;
  if (row) ctx.db.prepare('DELETE FROM shortlist_entries WHERE employer_id = ? AND candidate_id = ?').run(employer.id, row.user_id);
  return { ok: true }; // asking twice, or for someone who has gone, is fine
}

// `changed` is true for any badge that is not plainly valid today: the entry has no record of how it stood when it was added.
export function listShortlist(ctx, employer) {
  const { checker, nameOf: cleanNameOf } = createStanding(ctx);
  const run = checker();
  const marks = ctx.db.prepare('SELECT candidate_id FROM shortlist_entries WHERE employer_id = ? ORDER BY added_at DESC, candidate_id').all(employer.id).map((r) => r.candidate_id);
  const visible = new Map(visibleRows(ctx.db, employer.id).map((r) => [r.user_id, r]));
  return {
    items: marks.filter((id) => visible.has(id)).map((id) => {
      const row = visible.get(id);
      return { handle: row.handle, name: cleanNameOf(id) || null, badges: shown(ctx.db, row, run).map(({ b, state }) => ({ skillId: b.skill_id, status: state, changed: state !== 'valid' })) };
    }),
  };
}
