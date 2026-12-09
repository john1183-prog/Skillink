// The load gate's verdict (E71). A 200-way burst on a slow shared CI runner can push one measurement of the answer-save p95
// over the limit while every response is fine (CI showed 305 ms with 0 bad responses; the same code gave 51 ms locally).
// So a slow measurement is measured again, and the gate fails only when two measurements in a row are slow. A bad response is
// a correctness failure, not noise, and fails at once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { LIMIT_MS, loadVerdict, needsAnother } from '../tools/gate-rules.mjs';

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

test('two slow measurements in a row fail, and say both numbers', () => {
  assert.equal(needsAnother([run(305), run(180)]), false, 'two is the most that are taken');
  const v = loadVerdict([run(305), run(180)]);
  assert.equal(v.ok, false);
  assert.match(v.why, /305/);
  assert.match(v.why, /180/);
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
