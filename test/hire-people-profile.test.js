import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const profile = readFileSync(new URL('../web/js/features/hire-people-profile.js', import.meta.url), 'utf8');
const main = readFileSync(new URL('../web/js/main.js', import.meta.url), 'utf8');

test('recruiter person profile is routed and uses the profile and shortlist endpoints', () => {
  assert.match(main, /route\('\/hire\/people\/:handle'/);
  assert.match(profile, /api\('\/api\/v1\/candidates\/'/);
  assert.match(profile, /api\('\/api\/v1\/shortlist\/'/);
  assert.match(profile, /method: next \? 'PUT' : 'DELETE'/);
  assert.match(profile, /Back to search/);
  assert.match(profile, /Shortlist/);
  assert.doesNotMatch(profile, /innerHTML|insertAdjacentHTML|outerHTML/);
});
