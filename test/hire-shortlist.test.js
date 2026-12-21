import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const shortlist = readFileSync(new URL('../web/js/features/hire-shortlist.js', import.meta.url), 'utf8');
const main = readFileSync(new URL('../web/js/main.js', import.meta.url), 'utf8');

test('recruiter shortlist is routed and supports listing and removal', () => {
  assert.match(main, /route\('\/hire\/shortlist'/);
  assert.match(shortlist, /api\('\/api\/v1\/shortlist'/);
  assert.match(shortlist, /api\('\/api\/v1\/shortlist\/'/);
  assert.match(shortlist, /method: 'DELETE'/);
  assert.match(shortlist, /Name not given/);
  assert.match(shortlist, /One of these badges is not valid any more/);
  assert.doesNotMatch(shortlist, /innerHTML|insertAdjacentHTML|outerHTML/);
});

test('an ending badge is not called invalid on the shortlist', async () => {
  const { readFileSync } = await import('node:fs');
  const screen = readFileSync(new URL('../web/js/features/hire-shortlist.js', import.meta.url), 'utf8');
  assert.match(screen, /b\.changed && b\.status !== 'expiring' && b\.status !== 'unchecked'/);
});
