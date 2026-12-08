import test from 'node:test';
import assert from 'node:assert/strict';
import { POLICY } from '../server/exam/policy.js';
import { TERMS, clock, counts, mergeServer, markCrossed, markSent, minutesFor, orderResponse, pendingOf, phaseAt, retryDelay, setAnswer, spoken, statusOf } from '../web/js/shared/exam.js';

const run = () => ({ paper: [{ itemId: 'a' }, { itemId: 'b' }, { itemId: 'c' }], answers: {}, marked: [] });

test('the numbers the screens show are the numbers the server uses', () => {
  assert.equal(TERMS.msPerQuestion, POLICY.msPerQuestion); assert.equal(TERMS.graceMs, POLICY.graceMs); assert.equal(TERMS.passMark, POLICY.passMark);
  assert.equal(TERMS.capAttempts, POLICY.capAttempts); assert.equal(TERMS.capDays * 86_400_000, POLICY.capWindowMs); assert.equal(TERMS.contestDays * 86_400_000, POLICY.contestWindowMs);
  assert.deepEqual(TERMS.extraTimeOptions, POLICY.extraTimeOptions); assert.equal(TERMS.maxAnswersPerRequest, POLICY.maxAnswersPerRequest);
});

test('time: phases switch exactly at the deadline and at the end of the grace window, and the clock reads like a clock', () => {
  assert.deepEqual([1000, 1001, 1180, 1181].map((t) => phaseAt(t, 1000, 180)), ['running', 'grace', 'grace', 'over']);
  assert.deepEqual([0, 1, 59_001, 600_000, 3_600_000, 4_500_000].map(clock), ['0:00', '0:01', '1:00', '10:00', '1:00:00', '1:15:00']);
  assert.equal(minutesFor(10, 0), 20); assert.equal(minutesFor(10, 50), 30); assert.equal(minutesFor(10, 100), 40);
});

test('the timer is announced only when it crosses 10, 5 and 1 minutes', () => {
  assert.equal(markCrossed(601_000, 599_000), 600_000); assert.equal(markCrossed(301_000, 300_000), 300_000); assert.equal(markCrossed(61_000, 59_000), 60_000);
  assert.equal(markCrossed(599_000, 598_000), null); assert.equal(markCrossed(1_200_000, 1_199_000), null);
  assert.equal(spoken(600_000), '10 minutes left'); assert.equal(spoken(60_000), 'One minute left');
});

test('answers: every change gets a higher sequence number, only unsent ones wait, and an acknowledged one stops waiting', () => {
  const r = run();
  setAnswer(r, 'a', { choice: 1 }, 1500.4, 10); setAnswer(r, 'a', { choice: 2 }, 3000, 20); setAnswer(r, 'b', { choice: 0 }, 900, 30);
  assert.equal(r.answers.a.seq, 2); assert.deepEqual(pendingOf(r).map((x) => [x.itemId, x.seq]), [['a', 2], ['b', 1]]);
  const sent = pendingOf(r); setAnswer(r, 'a', { choice: 3 }, 3500, 40); markSent(r, sent);
  assert.deepEqual(pendingOf(r).map((x) => [x.itemId, x.seq]), [['a', 3]], 'a newer answer made while uploading still waits');
  assert.ok(Number.isInteger(r.answers.a.elapsedMs) && r.answers.a.elapsedMs >= 0);
});

test('merging what the server holds: newer wins, an answer newer on the phone stays waiting, an equal one counts as sent', () => {
  const r = run(); setAnswer(r, 'a', { choice: 1 }, 1, 1); setAnswer(r, 'a', { choice: 2 }, 1, 2); setAnswer(r, 'b', { choice: 0 }, 1, 3);
  mergeServer(r, [{ itemId: 'a', response: { choice: 9 }, seq: 1 }, { itemId: 'b', response: { choice: 0 }, seq: 1 }, { itemId: 'c', response: { choice: 3 }, seq: 4 }]);
  assert.deepEqual(r.answers.a.response, { choice: 2 }); assert.deepEqual(pendingOf(r).map((x) => x.itemId), ['a']);
  assert.deepEqual(r.answers.c.response, { choice: 3 }); assert.equal(r.answers.c.sent, 4);
});

test('review status and counts', () => {
  const r = run(); setAnswer(r, 'a', { choice: 1 }, 1, 1); r.marked.push('a', 'c');
  assert.deepEqual(['a', 'b', 'c'].map((i) => statusOf(r, i)), ['marked', 'open', 'marked']); assert.deepEqual(counts(r), { total: 3, answered: 1, marked: 2 });
});

test('an order answer needs every line placed once; a retry waits longer each time up to 30 seconds', () => {
  assert.equal(orderResponse([2, 0], 3), null); assert.equal(orderResponse([2, 0, 0], 3), null); assert.deepEqual(orderResponse([2, 0, 1], 3), { order: [2, 0, 1] });
  assert.deepEqual([1, 2, 3, 4, 5, 9].map(retryDelay), [2000, 4000, 8000, 16_000, 30_000, 30_000]);
});
