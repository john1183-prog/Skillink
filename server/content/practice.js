// The practice bank, the only content a phone may hold. It is public, and answers go with it on purpose.
// This file reads bank = 'practice' and nothing else, and it never imports the exam bank (a test checks both).
import { loadContent } from './load.js';

export const publicCatalog = () => {
  const { skills, careers } = loadContent();
  return {
    skills: skills.map(({ id, name, summary, importance, prereqs, paper }) => ({ id, name, summary, importance, prereqs, paper })),
    careers: careers.map(({ id, name, summary, required, preferred }) => ({ id, name, summary, required, preferred: preferred ?? [] })),
  };
};

// Reported questions are hidden here too, because a reported question may simply be wrong. A question that is only
// overdue for its review stays, and the reviewers' queue shows it (E45).
export function practicePack({ db }, skillId) {
  const rows = db.prepare("SELECT id, kind, difficulty, body, answer_key, explanation, sources FROM items WHERE skill_id = ? AND bank = 'practice' AND state IN ('live', 'overdue') ORDER BY difficulty, id").all(skillId);
  return {
    skillId,
    items: rows.map((r) => {
      const body = JSON.parse(r.body);
      const key = JSON.parse(r.answer_key);
      return { id: r.id, kind: r.kind, difficulty: r.difficulty, ...body, ...key, why: r.explanation, sources: JSON.parse(r.sources) };
    }),
  };
}
