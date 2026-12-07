// The practice bank, the only content a phone may hold. It is public, and answers go with it on purpose.
// This file reads bank = 'practice' and nothing else, and it never imports the exam bank (a test checks both).
import { createHash } from 'node:crypto';
import { loadContent } from './load.js';

// A phone may trust a pack for this long before it asks again (E61). A question that is reported leaves the next
// pack at once, so it reaches a phone that is online within the hour, and a phone that is offline when it is
// reported keeps it only until it next connects.
export const PACK_MAX_AGE_SECONDS = 3600;

export const publicCatalog = () => {
  const { skills, careers, compass } = loadContent();
  return {
    skills: skills.map(({ id, name, summary, importance, prereqs, paper, learn }) => ({ id, name, summary, importance, prereqs, paper, ...(learn ? { learn } : {}) })),
    careers: careers.map(({ id, name, summary, required, preferred, work }) => ({ id, name, summary, required, preferred: preferred ?? [], work: work ?? [] })),
    compass,
  };
};

// Reported questions are hidden here too, because a reported question may simply be wrong. A question that is only
// overdue for its review stays, and the reviewers' queue shows it (E45).
export function practicePack({ db }, skillId) {
  const rows = db.prepare("SELECT id, kind, difficulty, body, answer_key, explanation, sources, updated_at FROM items WHERE skill_id = ? AND bank = 'practice' AND state IN ('live', 'overdue') ORDER BY difficulty, id").all(skillId);
  // The version moves whenever a question is added, changed or removed, so a phone can tell a stale pack from a fresh one.
  const version = createHash('sha256').update(rows.map((r) => `${r.id}:${r.updated_at}`).join('|')).digest('hex').slice(0, 12);
  return {
    skillId,
    version,
    maxAgeSeconds: PACK_MAX_AGE_SECONDS,
    items: rows.map((r) => {
      const body = JSON.parse(r.body);
      const key = JSON.parse(r.answer_key);
      return { id: r.id, kind: r.kind, difficulty: r.difficulty, ...body, ...key, why: r.explanation, sources: JSON.parse(r.sources) };
    }),
  };
}
