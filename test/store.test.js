import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../web/js/core/store.js';

test('set merges a partial and notifies subscribers', () => {
  const s = createStore({ a: 1, b: 2 });
  const seen = [];
  s.subscribe((state) => seen.push(state));
  s.set({ b: 3 });
  assert.deepEqual(s.get(), { a: 1, b: 3 });
  assert.equal(seen.length, 1);
});

test('set accepts a function of the current state', () => {
  const s = createStore({ n: 1 });
  s.set((state) => ({ n: state.n + 1 }));
  assert.equal(s.get().n, 2);
});

test('unsubscribe stops notifications', () => {
  const s = createStore({ n: 0 });
  let calls = 0;
  const off = s.subscribe(() => { calls += 1; });
  s.set({ n: 1 });
  off();
  s.set({ n: 2 });
  assert.equal(calls, 1);
});
