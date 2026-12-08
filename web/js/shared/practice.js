// Practice logic (design lock, chat 6). Pure functions over plain data, so the phone and the tests give the same
// answer. Practice is graded on the phone because it never awards a badge; exams are graded by the server.
import { instantiate, mulberry32 } from './expr.js';

// "Ready" is advice, never a gate (ruling 2): 8 of the last 10 answers right, with at least 10 answers given (E60).
export const READY = { window: 10, accuracy: 0.8 };
export const LOG_LIMIT = 60;

// A pack item becomes a question to show. Calculations get fresh numbers from the seed.
export function prepare(item, seed) {
  const base = { id: item.id, kind: item.kind, difficulty: item.difficulty, why: item.why ?? '', sources: item.sources ?? [] };
  if (item.kind === 'calc') {
    const q = instantiate({ stem: item.stem, params: item.params, formula: item.formula, wrong: item.wrong, unit: item.unit, decimals: item.decimals }, seed);
    return { ...base, stem: q.stem, options: q.options, correct: q.correct };
  }
  if (item.kind === 'order') return { ...base, stem: item.stem, lines: item.lines, order: item.order };
  return { ...base, stem: item.stem, ...(item.code ? { code: item.code } : {}), options: item.options, correct: item.correct };
}

// An order response lists the shown lines in the order the person placed them.
export function isCorrect(q, response) {
  if (q.kind === 'order') {
    return Array.isArray(response) && response.length === q.order.length && response.every((v, i) => v === q.order[i]);
  }
  return Number.isInteger(response) && response === q.correct;
}

// Unseen questions first, then ones last answered wrong, then the ones answered right longest ago. Within a group,
// easier first, then a seeded shuffle so two sessions are not identical. Never repeats a question.
export function pickSession(items, history, size, seed) {
  const last = new Map();
  for (const h of history) last.set(h.id, h);
  const rnd = mulberry32(seed >>> 0);
  const rank = (it) => {
    const h = last.get(it.id);
    return h === undefined ? 0 : h.ok ? 2 : 1;
  };
  return items
    .map((it) => ({ it, r: rank(it), age: last.get(it.id)?.at ?? 0, j: rnd() }))
    .sort((a, b) => a.r - b.r || (a.r === 2 ? a.age - b.age : 0) || a.it.difficulty - b.it.difficulty || a.j - b.j)
    .slice(0, size)
    .map((x) => x.it);
}

// Evidence for the skill state (states.js): from the answer log only, never from what the person says.
export function evidence(log) {
  const answered = log.length;
  if (answered === 0) return { practised: false, ready: false, answered: 0, accuracy: null };
  const recent = log.slice(-READY.window);
  const right = recent.filter((h) => h.ok).length;
  return {
    practised: true,
    ready: answered >= READY.window && right / recent.length >= READY.accuracy,
    answered,
    accuracy: right / recent.length,
  };
}

// Ruling 10: one button, chosen in this order.
export function nextStep({ exam = null, practice = null, expiring = null, next = null } = {}) {
  if (exam) return { kind: 'exam', skillId: exam.skillId, ...(exam.attemptId ? { attemptId: exam.attemptId } : {}) };
  if (practice) return { kind: 'practice', skillId: practice.skillId };
  if (expiring) return { kind: 'renew', skillId: expiring };
  if (next) return { kind: 'next', skillId: next };
  return null;
}
