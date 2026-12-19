import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const visibility = readFileSync(new URL('../web/js/features/visibility.js', import.meta.url), 'utf8');

test('Seen by rows let a candidate report an employer who viewed them', () => {
  assert.match(visibility, /api\('\/api\/v1\/reports'/);
  assert.match(visibility, /kind: 'recruiter'/);
  assert.match(visibility, /targetId: e\.employerId/);
  assert.match(visibility, /maxlength: 1000/);
  assert.match(visibility, /What happened\? \(optional\)/);
  assert.match(visibility, /Send report/);
  assert.match(visibility, /Cancel/);
  assert.match(visibility, /Thanks\. A person will read your report\./);
  assert.doesNotMatch(visibility, /innerHTML|insertAdjacentHTML|outerHTML/);
});

test('recruiter report controls stay separate from Block and can show only one form', () => {
  assert.match(visibility, /e\.blocked \? 'Unblock' : 'Block'/);
  assert.match(visibility, /if \(openReport && openReport !== slot\) openReport\.replaceChildren\(\)/);
  assert.match(visibility, /send\.disabled = true/);
  assert.match(visibility, /send\.disabled = false/);
  assert.match(visibility, /toast\(r\.status === 0/);\n  assert.match(visibility, /openReport = null; return/);\n  assert.match(visibility, /this employer, \$\{e\.employerName\}/);
});
