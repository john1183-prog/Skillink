import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const invitations = readFileSync(new URL('../web/js/features/invitations.js', import.meta.url), 'utf8');
const main = readFileSync(new URL('../web/js/main.js', import.meta.url), 'utf8');
const passport = readFileSync(new URL('../web/js/features/passport.js', import.meta.url), 'utf8');

test('student invitations route and actions use the invitation endpoints', () => {
  assert.match(main, /route\('\/passport\/invitations'/);
  assert.match(invitations, /api\('\/api\/v1\/me\/invites'/);
  assert.match(invitations, /decide\('decline'/);
  assert.match(invitations, /decide\('block'/);
  assert.match(invitations, /method: 'POST'/);
  assert.match(passport, /href: '\/passport\/invitations'/);
  assert.match(invitations, /rel: 'noopener noreferrer', target: '_blank'/);
  assert.doesNotMatch(invitations, /innerHTML|insertAdjacentHTML|outerHTML/);
});

test('only email and HTTPS reply destinations become links', () => {
  assert.match(invitations, /if \(EMAIL\.test\(value\)\)/);
  assert.match(invitations, /if \(value\.startsWith\('https:\/\/'\)\)/);
  assert.match(invitations, /return value;/);
});

test('what a person typed cannot push the screen sideways or add mail headers', async () => {
  const { readFileSync } = await import('node:fs');
  const read = (f) => readFileSync(new URL('../web/' + f, import.meta.url), 'utf8');
  assert.match(read('css/app.css'), /\.invite, \.row \.name, \.link-row b \{ overflow-wrap: anywhere; \}/);
  assert.match(read('js/features/invitations.js'), /'mailto:' \+ encodeURIComponent\(value\)\.replace\('%40', '@'\)/);
  assert.match(read('js/features/invitations.js'), /not kept on this phone/);
});
