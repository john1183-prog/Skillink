import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('the staff queue can request decided items and keeps user text out of markup', () => {
  const queue = read('web/js/features/staff-queue.js');
  assert.match(queue, /state=decided/);
  assert.match(queue, /\['open', 'Waiting'\], \['decided', 'Decided'\]/);
  assert.match(queue, /class: 'staff-queue-state-tabs'/);
  assert.doesNotMatch(queue, /innerHTML|insertAdjacentHTML|outerHTML/);
});

test('every decision offered by the queue has a display label', () => {
  const queue = read('web/js/features/staff-queue.js');
  const server = read('server/staff/queue.js');
  const match = queue.match(/const LABELS = \{([^}]+)\}/);
  assert.ok(match, 'LABELS map exists');
  const labels = new Set([...match[1].matchAll(/(?:^|,)\s*([a-z_]+):/g)].map((m) => m[1]));
  const required = ['retire', 'keep', 'resolved', 'no_action', 'expire', 'suspend', 'release', 'uphold', 'upheld', 'overturned'];
  for (const key of required) assert.ok(labels.has(key), `missing LABELS entry: ${key}`);
  for (const key of ['retire', 'keep', 'resolved', 'no_action', 'expire', 'suspend']) assert.ok(server.includes(`'${key}'`), `server decision missing: ${key}`);
});
