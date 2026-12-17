import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const result = readFileSync(new URL('../web/js/features/exam-result.js', import.meta.url), 'utf8');

test('exam results let a candidate report a problem with the exam', () => {
  assert.match(result, /api\('\/api\/v1\/reports'/);
  assert.match(result, /kind: 'result'/);
  assert.match(result, /targetId: id/);
  assert.match(result, /maxlength: TERMS\.reportNote/);
  assert.match(result, /What went wrong\? \(optional\)/);
  assert.match(result, /Something went wrong with this exam\?/);
  assert.doesNotMatch(result, /innerHTML|insertAdjacentHTML|outerHTML/);
});

test('result reports omit an empty note and keep the form usable after errors', () => {
  assert.match(result, /\.\.\.(note \? \{ note \} : \{\}\)/);
  assert.match(result, /send\.disabled = true/);
  assert.match(result, /send\.disabled = false/);
  assert.match(result, /toast\(r\.status === 0/);
  assert.match(result, /if \(r\.ok\) return details\.replaceChildren\(summary/);
});
