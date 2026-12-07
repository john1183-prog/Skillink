import test from 'node:test';
import assert from 'node:assert/strict';
import { roadmap } from '../web/js/shared/roadmap.js';
import { loadContent } from '../server/content/load.js';

const { skills, careers } = loadContent();
const catalog = { skills, careers: careers.map((c) => ({ ...c, preferred: c.preferred ?? [] })) };
const right = (n) => Array.from({ length: n }, (_, i) => ({ id: `q${i}`, ok: true, at: i }));

test('a new learner sees every required skill in learning order, none started, 0 percent, with the most important free skill next', () => {
  const r = roadmap(catalog, 'data-analyst', {}, Date.now());
  assert.deepEqual(r.skills.map((s) => s.id).slice(0, 2), ['python-basics', 'sql-basics']);
  assert.ok(r.skills.every((s) => s.state === 'not_started'));
  assert.equal(r.coverage.percent, 0);
  assert.equal(r.next, 'python-basics');
  assert.deepEqual(r.preferred.map((s) => s.id), ['ml-basics']);
});

test('practice moves a skill to practising and then ready, but never counts as verified: only a badge does', () => {
  const t = Date.now();
  const some = roadmap(catalog, 'data-analyst', { 'python-basics': right(3) }, t);
  assert.equal(some.states['python-basics'], 'practising');
  const done = roadmap(catalog, 'data-analyst', { 'python-basics': right(12) }, t);
  assert.equal(done.states['python-basics'], 'ready');
  assert.equal(done.coverage.count, 0, 'ready is advice; coverage counts verified skills only');
  assert.equal(done.next, 'python-basics', 'the next step does not skip a skill that is only ready');
  const badge = { expiresAt: t + 200 * 86_400_000 };
  const verified = roadmap(catalog, 'data-analyst', {}, t, { 'python-basics': badge });
  assert.equal(verified.states['python-basics'], 'verified');
  assert.equal(verified.coverage.count, 1);
  assert.notEqual(verified.next, 'python-basics');
});

test('an unknown career gives nothing, and a badge belonging to another skill changes nothing here', () => {
  assert.equal(roadmap(catalog, 'astronaut', {}, 1), null);
  const r = roadmap(catalog, 'it-support', {}, 1, { 'python-basics': { expiresAt: 9e15 } });
  assert.equal(r.coverage.count, 0);
});

test('every career in the catalogue builds a roadmap whose order covers exactly its required skills', () => {
  for (const c of catalog.careers) {
    const r = roadmap(catalog, c.id, {}, 1);
    assert.deepEqual(r.skills.map((s) => s.id).sort(), [...c.required].sort());
  }
});
