// The exam bank. Server only: nothing in this file is ever turned into a response for a phone or a public page.
// Chat 5 builds papers from it. A question is in the pool only while it is live AND its review-by date is ahead,
// so a late expiry job can never let a stale question through.
export function examPool({ db, now }, skillId) {
  return db.prepare("SELECT id, kind, difficulty, body, answer_key FROM items WHERE skill_id = ? AND bank = 'exam' AND state = 'live' AND review_by > ?").all(skillId, now())
    .map((r) => ({ id: r.id, kind: r.kind, difficulty: r.difficulty, body: JSON.parse(r.body), answerKey: JSON.parse(r.answer_key) }));
}
