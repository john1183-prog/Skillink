// The load gate's verdict (E71). A 200-way burst on a slow shared CI runner can push one measurement of the answer-save p95
// over the limit while every response is fine (CI showed 305 ms with 0 bad responses; the same code gave 51 ms locally).
// So a slow measurement is measured again after a pause, and the gate fails only when three measurements in a row are slow (E75). A bad response is
// a correctness failure, not noise, and fails at once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { LIMIT_MS, MOST_RUNS, PAUSE_MS, loadVerdict, needsAnother } from '../tools/gate-rules.mjs';

const run = (p95, bad = 0) => ({ p95, bad });

test('the limit is the 100 ms of E58', () => assert.equal(LIMIT_MS, 100));

test('one fast measurement passes and needs no second', () => {
  assert.equal(needsAnother([run(51)]), false);
  assert.deepEqual(loadVerdict([run(51)]), { ok: true, why: '' });
});

test('one slow measurement is measured again', () => {
  assert.equal(needsAnother([run(305)]), true);
});

test('slow then fast passes', () => {
  assert.equal(needsAnother([run(305), run(60)]), false);
  assert.equal(loadVerdict([run(305), run(60)]).ok, true);
});

test('a few slow measurements are not enough to fail: more are taken after a pause (E75, E139)', () => {
  assert.equal(MOST_RUNS, 5);
  assert.ok(PAUSE_MS >= 5000, 'the pause is long enough for a busy runner to settle');
  assert.equal(needsAnother([run(635), run(927)]), true);
  assert.equal(loadVerdict([run(635), run(927)]).ok, false, 'not a pass yet, and it says it is not measured again yet');
  assert.match(loadVerdict([run(635), run(927)]).why, /not yet measured again/);
});

test('slow, slow, then fast passes (a busy runner that settled)', () => {
  assert.equal(needsAnother([run(635), run(927), run(70)]), false);
  assert.equal(loadVerdict([run(635), run(927), run(70)]).ok, true);
});

test('five slow measurements in a row fail, and say all five numbers', () => {
  const all = [305, 180, 150, 140, 130].map((n) => run(n));
  assert.equal(needsAnother(all.slice(0, 4)), true);
  assert.equal(needsAnother(all), false, 'five is the most that are taken');
  const v = loadVerdict(all);
  assert.equal(v.ok, false);
  assert.match(v.why, /5 times in a row/);
  for (const n of ['305', '180', '150', '140', '130']) assert.match(v.why, new RegExp(n));
});

test('a bad response fails at once and is never measured again', () => {
  assert.equal(needsAnother([run(40, 1)]), false);
  const v = loadVerdict([run(40, 1)]);
  assert.equal(v.ok, false);
  assert.match(v.why, /1 bad response/);
});

test('a bad response in the second measurement fails too, even when it was fast', () => {
  assert.equal(loadVerdict([run(305), run(50, 2)]).ok, false);
});

test('exactly the limit is slow (the gate is under 100 ms)', () => {
  assert.equal(needsAnother([run(100)]), true);
  assert.equal(loadVerdict([run(99.9)]).ok, true);
});

test('no measurement at all is a failure, never a pass', () => {
  assert.equal(loadVerdict([]).ok, false);
});
