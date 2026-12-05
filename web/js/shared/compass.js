// Compass (design lock, ruling 1): ten questions score a curated career-by-interest table and re-rank the career
// picker. Deterministic, offline, no model. All the arithmetic is on whole numbers, so the answer does not depend on
// the order of the questions, and a tie is broken by the career id, never by chance.

export const QUESTION_COUNT = 10;
export const MAX_POINTS = 3; // most an answer can give one interest
export const MAX_WEIGHT = 5; // most a career can value one interest

export class CompassError extends Error {
  constructor(code) { super(code); this.name = 'CompassError'; this.code = code; }
}
const fail = (code) => { throw new CompassError(code); };
const whole = (n, max) => Number.isInteger(n) && n >= 0 && n <= max;
const plain = (o) => o !== null && typeof o === 'object' && !Array.isArray(o);

// table: { interests: [id], questions: [{ id, options: [{ points: { interest: 0..3 } }] }],
//          careers: { careerId: { interest: 0..5 } } }
export function validateCompass(table) {
  if (!plain(table)) fail('bad_table');
  const { interests, questions, careers } = table;
  if (!Array.isArray(interests) || interests.length === 0 || interests.some((i) => typeof i !== 'string' || i === '') || new Set(interests).size !== interests.length) fail('bad_interests');
  if (!Array.isArray(questions) || questions.length !== QUESTION_COUNT) fail('bad_question_count');
  const known = new Set(interests);
  const seen = new Set();
  for (const q of questions) {
    if (!plain(q) || typeof q.id !== 'string' || q.id === '') fail('bad_question');
    if (seen.has(q.id)) fail('duplicate_question');
    seen.add(q.id);
    if (!Array.isArray(q.options) || q.options.length < 2) fail('bad_options');
    for (const o of q.options) {
      if (!plain(o) || !plain(o.points)) fail('bad_options');
      for (const [interest, pts] of Object.entries(o.points)) {
        if (!known.has(interest)) fail('unknown_interest');
        if (!whole(pts, MAX_POINTS)) fail('bad_points');
      }
    }
  }
  if (!plain(careers) || Object.keys(careers).length === 0) fail('bad_careers');
  for (const weights of Object.values(careers)) {
    if (!plain(weights)) fail('bad_careers');
    for (const [interest, w] of Object.entries(weights)) {
      if (!known.has(interest)) fail('unknown_interest');
      if (!whole(w, MAX_WEIGHT)) fail('bad_weight');
    }
  }
  return true;
}

// answers: one entry per question, the chosen option's number or null for a skipped question.
// Returns { answered, profile, ranked: [{ id, points, score }] } with ranked best first. score is between 0 and 1:
// the share of the person's points that fall on interests the career values at the maximum.
export function scoreCompass(table, answers) {
  validateCompass(table);
  if (!Array.isArray(answers) || answers.length !== QUESTION_COUNT) fail('bad_answer');
  const profile = Object.fromEntries(table.interests.map((i) => [i, 0]));
  let answered = 0;
  answers.forEach((a, q) => {
    if (a === null) return;
    const options = table.questions[q].options;
    if (!Number.isInteger(a) || a < 0 || a >= options.length) fail('bad_answer');
    answered++;
    for (const [interest, pts] of Object.entries(options[a].points)) profile[interest] += pts;
  });
  const total = Object.values(profile).reduce((x, y) => x + y, 0);
  const ranked = Object.entries(table.careers)
    .map(([id, weights]) => {
      let points = 0;
      for (const [interest, w] of Object.entries(weights)) points += profile[interest] * w;
      return { id, points, score: total === 0 ? 0 : points / (total * MAX_WEIGHT) };
    })
    .sort((a, b) => b.points - a.points || (a.id < b.id ? -1 : 1));
  return { answered, profile, ranked };
}

// Re-order the picker: a higher score first, the picker's own order on a tie, careers the table does not know last.
// With nothing answered the picker is returned as it was.
export function rerank(pickerIds, result) {
  if (result.answered === 0 || result.ranked.every((c) => c.points === 0)) return [...pickerIds];
  const points = new Map(result.ranked.map((c) => [c.id, c.points]));
  return pickerIds
    .map((id, i) => ({ id, i, p: points.get(id) ?? -1 }))
    .sort((a, b) => b.p - a.p || a.i - b.i)
    .map((c) => c.id);
}
