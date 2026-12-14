// Shared by the badge, share and visibility tests: an app with exam banks, a way to pass an exam, and the badges made.
import { MIN, answersFor, boot, seedBank } from './exam.js';

export const SKILL = 'python-basics';
export const staff = { id: 'rev1', role: 'reviewer' };

export async function ready(...skills) {
  const s = await boot();
  for (const k of skills.length ? skills : [SKILL]) seedBank(s.app.db, k, 40, { now: s.clock.t });
  return s;
}
// Starts, answers (the first `right` of ten correctly) and submits. The clock moves before submitting, because answers that
// took longer than the clock allows would be held as a clock_mismatch.
export async function attempt(s, cookie, right, { skill = SKILL, elapsedMs = 30_000 } = {}) {
  const start = await s.call('POST', '/api/v1/attempts', { cookie, body: { skillId: skill } });
  if (!start.json?.attempt) throw new Error(`the attempt did not start: ${start.status} ${start.text.slice(0, 200)}`);
  const a = start.json.attempt;
  await s.call('PUT', `/api/v1/attempts/${a.id}/answers`, { cookie, body: { answers: answersFor(s.app.db, a.id, right, { elapsedMs }) } });
  s.clock.t += 6 * MIN;
  return { a, r: (await s.call('POST', `/api/v1/attempts/${a.id}/submit`, { cookie })).json };
}
export const badgesOf = (s) => s.app.db.prepare('SELECT * FROM badges ORDER BY seq').all();
export const badgeOf = (s, userId, skill = SKILL) => s.app.db.prepare('SELECT * FROM badges WHERE user_id = ? AND skill_id = ? ORDER BY seq DESC').get(userId, skill);
