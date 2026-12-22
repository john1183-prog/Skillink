// The public list of opportunities (chat 12): listings that are still open, entered by staff or posted by an employer that
// is approved today (a suspension hides them at once). Anyone may read it, so no ids of who entered a listing are in it. Matching against the passport happens on the phone (jobMatch).
import { HttpError } from './lib/http.js';
import { loadContent } from './content/load.js';

export const OPPORTUNITY_LIMITS = { page: 20, max: 50 };

export function listOpenJobs({ db, now }, query = {}) {
  const m = typeof query.cursor === 'string' ? /^(\d{1,15}):([A-Za-z0-9_-]{1,64})$/.exec(query.cursor) : null;
  if (query.cursor !== undefined && !m) throw new HttpError(400, 'bad_cursor', 'That page marker is not valid.');
  const limit = Math.min(Math.max(Number.parseInt(query.limit, 10) || OPPORTUNITY_LIMITS.page, 1), OPPORTUNITY_LIMITS.max);
  // Open means it ends after now, and later than the millisecond it was listed in (the same rule as the staff list).
  const rows = db.prepare(`SELECT id, title, company, apply_url, required_skill_ids, listed_at, expires_at, employer_id FROM jobs
    WHERE (employer_id IS NULL OR employer_id IN (SELECT id FROM employers WHERE state = 'approved')) AND expires_at > MAX(listed_at + 1, ?) ${m ? 'AND (listed_at < ? OR (listed_at = ? AND id < ?))' : ''} ORDER BY listed_at DESC, id DESC LIMIT ?`)
    .all(now(), ...(m ? [Number(m[1]), Number(m[1]), m[2]] : []), limit + 1);
  const page = rows.slice(0, limit);
  // A listing that asks for a skill no longer in the catalogue is left out: "You have 4 of 6" could not be honest about it.
  const known = new Set(loadContent().skills.map((s) => s.id));
  return {
    items: page.map((r) => ({ id: r.id, title: r.title, company: r.company, applyUrl: r.apply_url, requiredSkillIds: JSON.parse(r.required_skill_ids), expiresAt: r.expires_at, postedBy: r.employer_id ? 'employer' : 'skillink' }))
      .filter((j) => j.requiredSkillIds.length && j.requiredSkillIds.every((id) => known.has(id))),
    next: rows.length > limit ? `${page.at(-1).listed_at}:${page.at(-1).id}` : null,
  };
}
