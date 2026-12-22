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

test('a profile uses the app’s words and coming back keeps the search', async () => {
  const { readFileSync } = await import('node:fs');
  const read = (f) => readFileSync(new URL('../web/js/features/' + f, import.meta.url), 'utf8');
  assert.match(readFileSync(new URL('../web/js/ui/kit.js', import.meta.url), 'utf8'), /revoked: 'Revoked'/);
  assert.match(read('hire-shortlist.js'), /BADGE_WORD/);
  assert.match(read('hire-people.js'), /if \(kept && kept\.user === store\.get\(\)\.user\?\.id\) restore\(kept\);/);
  assert.doesNotMatch(read('hire-people-profile.js'), /will be kept|Connect and try again\.'\), links/);
});

test('profile invitation form uses the built endpoint and bounded fields', () => {
  assert.match(profile, /\/api\/v1\/candidates\/' \+ encodeURIComponent\(candidate\.handle\) \+ '\/invite/);
  assert.match(profile, /maxlength: '100'/);
  assert.match(profile, /maxlength: '500'/);
  assert.match(profile, /maxlength: '200'/);
  assert.match(profile, /Cancel/);
  assert.match(profile, /if \(message\.value\.trim\(\)\) body\.message/);
  assert.match(profile, /Invitation sent/);
  assert.doesNotMatch(profile, /innerHTML|insertAdjacentHTML|outerHTML/);
});

test('the screen reads "invited" where the server puts it, beside the candidate', () => {
  assert.match(profile, /const \{ candidate, shortlisted, invited \} = r\.data;/);
  assert.doesNotMatch(profile, /candidate\.invited/);
});
