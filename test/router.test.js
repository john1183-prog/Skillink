import test from 'node:test';
import assert from 'node:assert/strict';
import { compile, matchRoute } from '../web/js/core/router.js';

const routes = ['/', '/learn', '/exams/practice/:id', '*'].map((pattern) => ({ pattern, ...compile(pattern) }));

test('matches static routes, with or without a trailing slash', () => {
  assert.equal(matchRoute(routes, '/').route.pattern, '/');
  assert.equal(matchRoute(routes, '/learn').route.pattern, '/learn');
  assert.equal(matchRoute(routes, '/learn/').route.pattern, '/learn');
});

test('extracts and decodes params', () => {
  const hit = matchRoute(routes, '/exams/practice/rl%20circuit');
  assert.equal(hit.route.pattern, '/exams/practice/:id');
  assert.deepEqual(hit.params, { id: 'rl circuit' });
});

test('falls through to the catch-all', () => {
  assert.equal(matchRoute(routes, '/nope').route.pattern, '*');
  assert.equal(matchRoute(routes, '/exams/practice').route.pattern, '*');
});

test('returns null when nothing matches and there is no catch-all', () => {
  assert.equal(matchRoute(routes.slice(0, 3), '/nope'), null);
});
