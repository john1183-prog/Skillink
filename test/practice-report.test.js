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

// Native replaceChildren turns a null into the text "null": a guest has no report button, so it must be left out of the list.
test('the feedback never hands a missing report button to replaceChildren', () => {
  assert.match(practice, /\.\.\.\[nextBtn, reportButton\]\.filter\(Boolean\)/);
  assert.doesNotMatch(practice, /nextBtn, reportButton\)/);
});
