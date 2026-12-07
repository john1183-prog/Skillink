import test from 'node:test';
import assert from 'node:assert/strict';
import { prepare, isCorrect, pickSession, evidence, nextStep, READY } from '../web/js/shared/practice.js';

const mcq = (id, difficulty = 1) => ({ id, kind: 'mcq', difficulty, stem: `Q ${id}`, options: ['a', 'b', 'c', 'd'], correct: 2, why: 'because', sources: ['s'] });

test('multiple choice, predict and spot-the-bug share one shape and mark by the chosen number', () => {
  for (const kind of ['mcq', 'predict', 'spot_bug']) {
    const q = prepare({ ...mcq('x'), kind, code: 'print(1)' }, 1);
    assert.equal(q.kind, kind); assert.equal(q.code, 'print(1)');
    assert.equal(isCorrect(q, 2), true); assert.equal(isCorrect(q, 1), false);
    assert.equal(isCorrect(q, null), false); assert.equal(isCorrect(q, undefined), false);
  }
});

test('a calculation gets fresh numbers from its seed, the same numbers for the same seed, and one right option among four', () => {
  const item = { id: 'c', kind: 'calc', difficulty: 1, stem: 'Add {a} and {b}.', params: { a: { min: 1, max: 9, step: 1 }, b: { min: 1, max: 9, step: 1 } }, unit: 'units', decimals: 0, formula: 'a + b', wrong: ['a - b', 'a * b', 'a + b + 1'], why: 'w', sources: [] };
  const one = prepare(item, 7), again = prepare(item, 7);
  assert.deepEqual(one, again);
  assert.equal(one.options.length, 4); assert.equal(new Set(one.options).size, 4);
  const stems = new Set([1, 2, 3, 4, 5, 6, 7, 8].map((s) => prepare(item, s).stem));
  assert.ok(stems.size > 1, 'different seeds should give different numbers');
  const [, a, b] = /Add (\d+) and (\d+)/.exec(one.stem).map(Number);
  assert.equal(one.options[one.correct], `${a + b} units`);
});

test('an order question is right only when every line is placed where the key says', () => {
  const q = prepare({ id: 'o', kind: 'order', difficulty: 1, stem: 'Order', lines: ['third', 'first', 'second'], order: [1, 2, 0], why: 'w', sources: [] }, 1);
  assert.equal(isCorrect(q, [1, 2, 0]), true);
  assert.equal(isCorrect(q, [0, 1, 2]), false);
  assert.equal(isCorrect(q, [1, 2]), false);
  assert.equal(isCorrect(q, [1, 2, 0, 0]), false);
  assert.equal(isCorrect(q, 'nope'), false);
});

test('a session offers unseen questions first, then ones answered wrong, then the oldest right ones, easiest first', () => {
  const items = ['a', 'b', 'c', 'd', 'e', 'f'].map((id, i) => mcq(id, 1 + (i % 3)));
  const history = [{ id: 'a', ok: true, at: 1 }, { id: 'b', ok: false, at: 2 }, { id: 'c', ok: true, at: 3 }];
  const ids = pickSession(items, history, 4, 1).map((i) => i.id);
  assert.equal(ids.length, 4);
  assert.deepEqual(new Set(ids.slice(0, 3)).size, 3);
  for (const unseen of ['d', 'e', 'f']) assert.ok(ids.includes(unseen), `${unseen} is unseen so it comes first`);
  assert.ok(ids.includes('b'), 'then the one answered wrong');
  assert.ok(!ids.includes('a') && !ids.includes('c'));
});

test('a session never repeats a question and shrinks to the bank when the bank is small', () => {
  const items = [mcq('a'), mcq('b')];
  const ids = pickSession(items, [], 5, 3).map((i) => i.id);
  assert.deepEqual(ids.sort(), ['a', 'b']);
  assert.deepEqual(pickSession([], [], 5, 3), []);
});

test('evidence: nothing answered is not started, some is practising, ready needs 10 answers at 80% or better in the last 10', () => {
  assert.deepEqual(evidence([]), { practised: false, ready: false, answered: 0, accuracy: null });
  const log = (oks) => oks.map((ok, i) => ({ id: `q${i}`, ok, at: i }));
  assert.equal(evidence(log([true, true, true])).practised, true);
  assert.equal(evidence(log([true, true, true])).ready, false, 'only 3 answers');
  assert.equal(evidence(log(Array(10).fill(true))).ready, true);
  assert.equal(evidence(log([false, false, ...Array(8).fill(true)])).ready, true, '8 of the last 10 is 80%');
  assert.equal(evidence(log([false, false, false, ...Array(7).fill(true)])).ready, false, '7 of 10 is not enough');
  // Only the last 10 count: early mistakes are forgiven once they are behind you.
  assert.equal(evidence(log([false, false, false, false, ...Array(10).fill(true)])).ready, true);
  assert.equal(READY.window, 10); assert.equal(READY.accuracy, 0.8);
});

test('ruling 10: the next step is an exam in progress, then practice in progress, then a badge about to expire, then the next skill', () => {
  const all = { exam: { skillId: 'e' }, practice: { skillId: 'p' }, expiring: 'x', next: 'n' };
  assert.deepEqual(nextStep(all), { kind: 'exam', skillId: 'e' });
  assert.deepEqual(nextStep({ ...all, exam: null }), { kind: 'practice', skillId: 'p' });
  assert.deepEqual(nextStep({ ...all, exam: null, practice: null }), { kind: 'renew', skillId: 'x' });
  assert.deepEqual(nextStep({ ...all, exam: null, practice: null, expiring: null }), { kind: 'next', skillId: 'n' });
  assert.equal(nextStep({}), null);
  assert.equal(nextStep({ exam: null, practice: null, expiring: null, next: null }), null);
});
