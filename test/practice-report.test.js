import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const practice = readFileSync(new URL('../web/js/features/practice.js', import.meta.url), 'utf8');

test('practice feedback lets signed-in candidates report a question safely', () => {
  assert.match(practice, /api\('\/api\/v1\/reports'/);
  assert.match(practice, /kind: 'question'/);
  assert.match(practice, /role === 'candidate'/);
  assert.doesNotMatch(practice, /innerHTML|insertAdjacentHTML|outerHTML/);
});
