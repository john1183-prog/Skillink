import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const screen = readFileSync(new URL('../web/js/features/hire-people.js', import.meta.url), 'utf8');
const routes = readFileSync(new URL('../web/js/main.js', import.meta.url), 'utf8');
const home = readFileSync(new URL('../web/js/features/hire.js', import.meta.url), 'utf8');

test('approved recruiter Find people screen uses the candidate search contract', () => {
  assert.match(routes, /route\('\/hire\/people', \(\) => import\('\.\/features\/hire-people\.js'\), \['recruiter'\]\)/);
  assert.match(screen, /api\('\/api\/v1\/candidates\?/);
  assert.match(screen, /params\.set\('career'/);
  assert.match(screen, /params\.set\('skills'/);
  assert.match(screen, /params\.set\('minIdentity'/);
  assert.match(screen, /params\.set\('cursor'/);
  assert.match(screen, /params\.set\('limit', '20'\)/);
  assert.match(screen, /Show more people/);
  assert.match(screen, /first 100 people/);
  assert.match(screen, /They must have all of these/);
  assert.match(screen, /Name not given/);
  assert.doesNotMatch(screen, /innerHTML|insertAdjacentHTML|outerHTML/);
});

test('approved recruiter home links to Find people and search errors explain the approval route', () => {
  assert.match(home, /href: '\/hire\/people'/);
  assert.match(home, /Find people/);
  assert.match(screen, /employer_not_approved/);
  assert.match(screen, /See where your approval stands/);
  assert.match(screen, /You seem to be offline/);
});

test('the screen searches on opening, reports a failure under the list and gives approved employers their tabs', () => {
  const tabs = readFileSync(new URL('../web/js/ui/tabbar.js', import.meta.url), 'utf8');
  assert.match(screen, /search\(false\); \/\/ someone who opens/);
  assert.match(screen, /results,\s+listError,\s+moreWrap/);
  assert.match(tabs, /employerState === 'approved' \? 'hirer' : 'recruiter'/);
  assert.match(tabs, /'\/hire\/people', 'People'/);
});
