// Pure paper logic: the blueprint, picking unseen questions, what a phone is shown, and marking. No database, no clock.
// The marking functions need the answer key, so this module is only ever imported by server code.
import { createHash } from 'node:crypto';
import { instantiate, mulberry32 } from '../../web/js/shared/expr.js';
import { POLICY } from './policy.js';

export function blueprint(length) {
  const easy = Math.round(POLICY.mix[0][1] * length);
  const hard = Math.round(POLICY.mix[2][1] * length);
  return { length, counts: { 1: easy, 2: length - easy - hard, 3: hard } };
}

const shuffle = (arr, rnd) => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};

// Unseen questions only, by the difficulty mix. A short bucket is filled from the nearest difficulty, never with a
// question the candidate has already seen. Returns null when there are not enough unseen questions for a paper.
export function pickPaper(pool, seen, bp, rnd) {
  const unseen = pool.filter((q) => !seen.has(q.id));
  if (unseen.length < bp.length) return null;
  const chosen = [];
  const left = [];
  for (const d of [1, 2, 3]) {
    const bucket = shuffle(unseen.filter((q) => q.difficulty === d), rnd);
    chosen.push(...bucket.slice(0, bp.counts[d]));
    left.push(...bucket.slice(bp.counts[d]));
  }
  const need = bp.length - chosen.length;
  if (need > 0) chosen.push(...shuffle(left, rnd).sort((a, b) => Math.abs(a.difficulty - 2) - Math.abs(b.difficulty - 2)).slice(0, need));
  return shuffle(chosen, rnd);
}

// A fingerprint of the question as it was when the paper was issued. If it differs at marking time the question was
// changed under the candidate, and it is left out of the score rather than marked against a different key.
export const fingerprint = (q) => createHash('sha256').update(JSON.stringify([q.body, q.answerKey])).digest('hex').slice(0, 16);

const isPerm = (a, n) => Array.isArray(a) && a.length === n && new Set(a).size === n && a.every((x) => Number.isInteger(x) && x >= 0 && x < n);
const sameList = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

// Per-attempt randomness: option and line order differ for every candidate, calculation numbers are fresh.
export function makeParams(q, rnd) {
  if (q.kind === 'calc') return { seed: Math.floor(rnd() * 2 ** 31) };
  const n = q.kind === 'order' ? q.body.lines.length : q.body.options.length;
  let perm = shuffle([...Array(n).keys()], rnd);
  if (q.kind === 'order') for (let t = 0; t < 20 && sameList(perm.map((k) => q.body.lines[k]), q.answerKey.order.map((p) => q.body.lines[p])); t++) perm = shuffle(perm, rnd);
  return { perm };
}

const calcOf = (q, params) => instantiate({ ...q.body, formula: q.answerKey.formula, wrong: q.answerKey.wrong }, params.seed);

// What the phone sees. Never a key, never an explanation.
export function present(q, params) {
  if (q.kind === 'calc') { const c = calcOf(q, params); return { stem: c.stem, options: c.options }; }
  if (q.kind === 'order') return { stem: q.body.stem, lines: params.perm.map((k) => q.body.lines[k]) };
  return { stem: q.body.stem, ...(q.body.code ? { code: q.body.code } : {}), options: params.perm.map((k) => q.body.options[k]) };
}

// Checks the shape of a response and returns the clean version, or null. Sizes come from the question as issued.
export function cleanResponse(q, params, r) {
  if (!r || typeof r !== 'object' || Array.isArray(r)) return null;
  if (q.kind === 'order') return isPerm(r.order, params.perm.length) ? { order: r.order } : null;
  return Number.isInteger(r.choice) && r.choice >= 0 && r.choice <= 3 ? { choice: r.choice } : null;
}

export function isCorrect(q, params, r) {
  if (!cleanResponse(q, params, r)) return false;
  if (q.kind === 'calc') return r.choice === calcOf(q, params).correct;
  if (q.kind === 'order') return sameList(r.order.map((k) => params.perm[k]), q.answerKey.order);
  return params.perm[r.choice] === q.answerKey.correct;
}
export { mulberry32 };
