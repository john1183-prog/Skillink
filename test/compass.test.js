import test from 'node:test';
import assert from 'node:assert/strict';
import { validateCompass, scoreCompass, rerank, QUESTION_COUNT, CompassError } from '../web/js/shared/compass.js';
import { rng } from './helpers/rng.js';

// Three interests, ten questions with three options each (option i leans to interest i), four careers.
const INTERESTS = ['build', 'care', 'analyse'];
const table = () => ({
  interests: INTERESTS,
  questions: Array.from({ length: QUESTION_COUNT }, (_, q) => ({
    id: `q${q}`,
    options: INTERESTS.map((it, i) => ({ points: { [it]: 3, ...(i === 2 && q % 2 ? { build: 1 } : {}) } })),
  })),
  careers: {
    electrician: { build: 5, care: 0, analyse: 1 },
    nurse: { build: 0, care: 5, analyse: 2 },
    analyst: { build: 1, care: 0, analyse: 5 },
    support: { build: 2, care: 3, analyse: 2 },
  },
});
const code = (fn) => { try { fn(); } catch (e) { return e instanceof CompassError ? e.code : `other:${e.message}`; } return null; };

test('a good table is accepted, and each fault has its own code', () => {
  assert.equal(code(() => validateCompass(table())), null);
  const t = (edit) => { const x = table(); edit(x); return () => validateCompass(x); };
  assert.equal(code(t((x) => x.questions.pop())), 'bad_question_count');
  assert.equal(code(t((x) => { x.interests = []; })), 'bad_interests');
  assert.equal(code(t((x) => { x.interests = ['a', 'a']; })), 'bad_interests');
  assert.equal(code(t((x) => { x.questions[0].options = [x.questions[0].options[0]]; })), 'bad_options');
  assert.equal(code(t((x) => { x.questions[0].options[0].points = { ghost: 1 }; })), 'unknown_interest');
  assert.equal(code(t((x) => { x.questions[0].options[0].points = { build: 4 }; })), 'bad_points');
  assert.equal(code(t((x) => { x.questions[0].options[0].points = { build: 1.5 }; })), 'bad_points');
  assert.equal(code(t((x) => { x.questions[1].id = 'q0'; })), 'duplicate_question');
  assert.equal(code(t((x) => { x.careers.nurse.care = 6; })), 'bad_weight');
  assert.equal(code(t((x) => { x.careers.nurse.ghost = 1; })), 'unknown_interest');
  assert.equal(code(t((x) => { x.careers = {}; })), 'bad_careers');
  assert.equal(code(() => validateCompass(null)), 'bad_table');
});

test('answers with a build lean put the build careers first, and the score is a share between 0 and 1', () => {
  const r = scoreCompass(table(), Array(QUESTION_COUNT).fill(0));
  assert.equal(r.answered, 10);
  assert.deepEqual(r.ranked.map((c) => c.id), ['electrician', 'support', 'analyst', 'nurse']);
  assert.equal(r.ranked[0].score, 1, 'every point is build, and electrician values build at the maximum');
  assert.ok(r.ranked.every((c) => c.score >= 0 && c.score <= 1));
});

test('hand-worked mix: 6 care answers and 4 analyse answers', () => {
  const answers = [1, 1, 1, 1, 1, 1, 2, 2, 2, 2];
  const r = scoreCompass(table(), answers);
  // care: 6 x 3 = 18; analyse: 4 x 3 = 12; build: 1 point on each odd-numbered analyse question (q7, q9) = 2
  assert.deepEqual(r.profile, { build: 2, care: 18, analyse: 12 });
  const nurse = r.ranked.find((c) => c.id === 'nurse');
  assert.equal(nurse.points, 18 * 5 + 12 * 2);       // 114
  assert.equal(nurse.score, 114 / ((2 + 18 + 12) * 5));
  assert.equal(r.ranked[0].id, 'nurse');
});

test('skipped questions add nothing; skipping everything leaves the picker as it was', () => {
  const some = scoreCompass(table(), [0, null, null, null, null, null, null, null, null, null]);
  assert.equal(some.answered, 1);
  const none = scoreCompass(table(), Array(QUESTION_COUNT).fill(null));
  assert.equal(none.answered, 0);
  assert.ok(none.ranked.every((c) => c.score === 0));
  const picker = ['support', 'nurse', 'electrician', 'analyst'];
  assert.deepEqual(rerank(picker, none), picker);
});

test('bad answers are refused rather than guessed at', () => {
  const ten = (v) => Array(QUESTION_COUNT).fill(v);
  assert.equal(code(() => scoreCompass(table(), ten(3))), 'bad_answer');
  assert.equal(code(() => scoreCompass(table(), ten(-1))), 'bad_answer');
  assert.equal(code(() => scoreCompass(table(), ten(0.5))), 'bad_answer');
  assert.equal(code(() => scoreCompass(table(), ten('0'))), 'bad_answer');
  assert.equal(code(() => scoreCompass(table(), [0, 0])), 'bad_answer');
  assert.equal(code(() => scoreCompass(table(), 'x')), 'bad_answer');
});

test('rerank moves higher scores first, keeps the picker order on ties, and puts careers not in the table last', () => {
  const r = scoreCompass(table(), Array(QUESTION_COUNT).fill(1));
  const out = rerank(['analyst', 'mystery', 'electrician', 'nurse', 'support', 'other'], r);
  assert.deepEqual(out, ['nurse', 'support', 'analyst', 'electrician', 'mystery', 'other']);
  assert.deepEqual(rerank([], r), []);
});

test('property: the order of the questions does not change the ranking', () => {
  const rand = rng(31);
  for (let run = 0; run < 100; run++) {
    const t = table();
    t.questions.forEach((q) => q.options.forEach((o) => { o.points = Object.fromEntries(INTERESTS.filter(() => rand() < 0.6).map((i) => [i, rand.int(4)])); }));
    const answers = Array.from({ length: QUESTION_COUNT }, () => (rand() < 0.2 ? null : rand.int(3)));
    const order = rand.shuffle([...answers.keys()]);
    const t2 = { ...t, questions: order.map((i) => t.questions[i]) };
    assert.deepEqual(scoreCompass(t2, order.map((i) => answers[i])), scoreCompass(t, answers), `run ${run}`);
  }
});
