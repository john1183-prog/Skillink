import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MACHINES, canMove, isTerminal, states, badgeStatus, linkStatus, skillState, EXPIRING_DAYS } from '../web/js/shared/states.js';

const DAY = 86_400_000;

test('every move names a real state, and every state can be reached from the start', () => {
  for (const [name, m] of Object.entries(MACHINES)) {
    const all = new Set(states(name));
    assert.ok(all.has(m.start), `${name}: start exists`);
    const seen = new Set([m.start]);
    const queue = [m.start];
    while (queue.length) {
      for (const to of m.moves[queue.shift()]) {
        assert.ok(all.has(to), `${name}: ${to} is a state`);
        if (!seen.has(to)) { seen.add(to); queue.push(to); }
      }
    }
    assert.deepEqual([...seen].sort(), [...all].sort(), `${name}: all states reachable`);
  }
});

test('the paths in section 6 are allowed', () => {
  const path = (machine, ...s) => s.slice(1).forEach((to, i) => assert.ok(canMove(machine, s[i], to), `${machine}: ${s[i]} to ${to}`));
  path('attempt', 'issued', 'in_progress', 'submitted', 'graded', 'final');
  path('attempt', 'graded', 'held', 'final');
  path('attempt', 'final', 'contested', 'final');
  path('question', 'draft', 'in_review', 'approved', 'live', 'overdue', 'in_review', 'approved', 'live', 'retired');
  path('question', 'live', 'reported', 'in_review', 'draft');
  path('employer', 'pending', 'needs_info', 'approved', 'suspended');
  path('employer', 'pending', 'not_approved');
  path('invite', 'sent', 'declined');
  path('invite', 'sent', 'blocked');
});

test('moves the lock does not allow are refused', () => {
  assert.equal(canMove('attempt', 'final', 'graded'), false);
  assert.equal(canMove('attempt', 'in_progress', 'final'), false, 'nothing skips grading');
  assert.equal(canMove('question', 'in_review', 'live'), false, 'a question is approved into one bank first');
  assert.equal(canMove('question', 'draft', 'approved'), false, 'review cannot be skipped');
  assert.equal(canMove('employer', 'approved', 'pending'), false);
  assert.equal(canMove('employer', 'not_approved', 'approved'), false);
  assert.equal(canMove('invite', 'blocked', 'sent'), false);
  assert.equal(canMove('nope', 'a', 'b'), false);
  assert.equal(canMove('attempt', 'nope', 'final'), false);
  assert.deepEqual(['retired', 'not_approved', 'blocked', 'decided'].map((s, i) => isTerminal(['question', 'employer', 'invite', 'review_case'][i], s)), [true, true, true, true]);
});

test('badge status follows the clock, with revoke and renewal winning', () => {
  const expiresAt = 1_000 * DAY;
  assert.equal(badgeStatus({ expiresAt }, expiresAt - (EXPIRING_DAYS * DAY + 1)), 'valid');
  assert.equal(badgeStatus({ expiresAt }, expiresAt - EXPIRING_DAYS * DAY), 'expiring', '60 days left is expiring');
  assert.equal(badgeStatus({ expiresAt }, expiresAt - 1), 'expiring');
  assert.equal(badgeStatus({ expiresAt }, expiresAt), 'expired');
  assert.equal(badgeStatus({ expiresAt, revokedAt: 5 }, expiresAt + DAY), 'revoked', 'revoked beats expired');
  assert.equal(badgeStatus({ expiresAt, supersededBy: 'b2' }, expiresAt - DAY), 'superseded');
});

test('share links are active until they expire or are revoked', () => {
  assert.equal(linkStatus({ expiresAt: 100 }, 99), 'active');
  assert.equal(linkStatus({ expiresAt: 100 }, 100), 'expired');
  assert.equal(linkStatus({ expiresAt: 100, revokedAt: 1 }, 50), 'revoked');
});

test('a skill state comes from evidence, never from self-declaring', () => {
  const now = 500 * DAY;
  const badge = (expiresAt, extra = {}) => ({ expiresAt, ...extra });
  assert.equal(skillState({}, now), 'not_started');
  assert.equal(skillState({ practised: true }, now), 'practising');
  assert.equal(skillState({ practised: true, ready: true }, now), 'ready');
  assert.equal(skillState({ badge: badge(now + 200 * DAY) }, now), 'verified', 'an exam can be taken with no practice');
  assert.equal(skillState({ badge: badge(now + 10 * DAY) }, now), 'expiring');
  assert.equal(skillState({ badge: badge(now - 1) }, now), 'expired');
  assert.equal(skillState({ practised: true, ready: true, badge: badge(now + 200 * DAY, { revokedAt: 1 }) }, now), 'ready', 'a revoked badge falls back to practice evidence');
  assert.equal(skillState({ badge: badge(now + 200 * DAY, { supersededBy: 'x' }) }, now), 'not_started');
});

test('the shared file stays browser-safe: no imports and no Node globals', () => {
  const src = readFileSync(new URL('../web/js/shared/states.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /^\s*import\s|require\(|process\.|node:/m);
});
