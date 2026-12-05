import test from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex, GraphError } from '../web/js/shared/graph.js';
import { assess, jobMatch, statesFor } from '../web/js/shared/assess.js';
import { rng, randomGraph } from './helpers/rng.js';

const sk = (id, importance = 3, prereqs = []) => ({ id, importance, prereqs });
const code = (fn) => { try { fn(); } catch (e) { return e instanceof GraphError ? e.code : `other:${e.message}`; } return null; };

test('a valid graph builds, and each fault has its own error code', () => {
  assert.equal(buildIndex([sk('a'), sk('b', 2, ['a'])]).byId.size, 2);
  assert.equal(code(() => buildIndex([sk('a'), sk('a')])), 'duplicate_skill');
  assert.equal(code(() => buildIndex([sk('a', 3, ['zzz'])])), 'unknown_prereq');
  assert.equal(code(() => buildIndex([sk('a', 3, ['a'])])), 'cycle', 'a skill cannot need itself');
  assert.equal(code(() => buildIndex([sk('a', 0)])), 'bad_importance');
  assert.equal(code(() => buildIndex([sk('a', 6)])), 'bad_importance');
  assert.equal(code(() => buildIndex([sk('a', 2.5)])), 'bad_importance');
  assert.equal(code(() => buildIndex([sk('')])), 'bad_id');
  assert.equal(code(() => buildIndex('nope')), 'bad_graph');
  assert.equal(code(() => buildIndex([{ id: 'a', importance: 3, prereqs: 'b' }])), 'bad_prereqs');
});

test('a cycle is reported with the path that forms it', () => {
  try { buildIndex([sk('a', 3, ['c']), sk('b', 3, ['a']), sk('c', 3, ['b'])]); assert.fail('no throw'); }
  catch (e) { assert.equal(e.code, 'cycle'); assert.deepEqual([...new Set(e.path)].sort(), ['a', 'b', 'c']); assert.equal(e.path[0], e.path.at(-1)); }
});

test('property: any back edge added to a random acyclic graph is detected as a cycle', () => {
  const rand = rng(101);
  for (let run = 0; run < 150; run++) {
    const g = randomGraph(rand, 5 + rand.int(40));
    buildIndex(g);
    const low = rand.int(g.length - 1), high = low + 1 + rand.int(g.length - low - 1);
    g[low] = { ...g[low], prereqs: [...g[low].prereqs, g[high].id] }; // an earlier skill now needs a later one
    // It is a cycle only if the later skill already depends, directly or not, on the earlier one; check by brute force.
    const need = (id, seen = new Set()) => g.find((s) => s.id === id).prereqs.flatMap((p) => (seen.has(p) ? [] : (seen.add(p), [p, ...need(p, seen)])));
    const isCycle = need(g[high].id).includes(g[low].id) || g[high].id === g[low].id;
    assert.equal(code(() => buildIndex(g)), isCycle ? 'cycle' : null, `run ${run}`);
  }
});

test('the roadmap puts prerequisites first and breaks ties by importance, then by id', () => {
  const idx = buildIndex([sk('intro', 2), sk('circuits', 5, ['intro']), sk('c', 4), sk('signals', 3, ['circuits']), sk('a', 4)]);
  const r = assess(idx, ['signals', 'circuits', 'intro', 'c', 'a'], {});
  // available first: c(4), a(4), intro(2) -> a before c on the tie; after intro, circuits(5) jumps ahead of the rest
  assert.deepEqual(r.order, ['a', 'c', 'intro', 'circuits', 'signals']);
  assert.equal(r.next, 'a');
});

test('prerequisites order the list but never lock a skill', () => {
  const idx = buildIndex([sk('a'), sk('b', 3, ['a'])]);
  const r = assess(idx, ['a', 'b'], { b: 'verified' }); // b verified although a is not: the exam is open
  assert.deepEqual(r.gap, ['a']);
  assert.equal(r.coverage.count, 1);
});

test('order runs through a prerequisite that is not itself required', () => {
  const idx = buildIndex([sk('base'), sk('mid', 5, ['base']), sk('top', 5, ['mid'])]);
  assert.deepEqual(assess(idx, ['top', 'base'], {}).order, ['base', 'top']);
});

test('the order does not change when skills are verified, so the roadmap never reshuffles', () => {
  const rand = rng(7);
  const g = randomGraph(rand, 30);
  const idx = buildIndex(g);
  const req = g.map((s) => s.id);
  const base = assess(idx, req, {}).order;
  for (let i = 0; i < 40; i++) {
    const states = Object.fromEntries(req.filter(() => rand() < 0.5).map((id) => [id, rand.pick(['verified', 'expiring', 'expired', 'practising', 'ready'])]));
    assert.deepEqual(assess(idx, req, states).order, base);
  }
});

test('property: results are identical when the inputs are shuffled', () => {
  const rand = rng(2026);
  for (let run = 0; run < 100; run++) {
    const g = randomGraph(rand, 3 + rand.int(60));
    const req = g.filter(() => rand() < 0.6).map((s) => s.id);
    const states = Object.fromEntries(req.filter(() => rand() < 0.4).map((id) => [id, 'verified']));
    const a = assess(buildIndex(g), req, states);
    const b = assess(buildIndex(rand.shuffle(g.map((s) => ({ ...s, prereqs: rand.shuffle(s.prereqs) })))), rand.shuffle(req), states);
    assert.deepEqual(a, b, `run ${run}`);
  }
});

test('coverage is weighted by importance; a badge about to expire still counts, an expired one does not', () => {
  const idx = buildIndex([sk('a', 5), sk('b', 3), sk('c', 1), sk('d', 1)]);
  const r = assess(idx, ['a', 'b', 'c', 'd'], { a: 'verified', b: 'expiring', c: 'expired', d: 'practising' });
  assert.equal(r.coverage.count, 2);
  assert.equal(r.coverage.total, 4);
  assert.equal(r.coverage.weight, 8);
  assert.equal(r.coverage.weightTotal, 10);
  assert.equal(r.coverage.percent, 80);
  assert.deepEqual(r.renew, ['b']);
  assert.deepEqual([...r.gap].sort(), ['c', 'd'], 'expired and practising are still to do');
});

test('percent never shows 100 before everything is verified', () => {
  const ids = Array.from({ length: 200 }, (_, i) => `s${i}`);
  const idx = buildIndex(ids.map((id) => sk(id, 1)));
  const states = Object.fromEntries(ids.slice(1).map((id) => [id, 'verified']));
  assert.equal(assess(idx, ids, states).coverage.percent, 99);
  assert.equal(assess(idx, ids, { ...states, s0: 'verified' }).coverage.percent, 100);
});

test('nothing required means nothing to be ready for: zero coverage, no next step', () => {
  const r = assess(buildIndex([sk('a')]), [], {});
  assert.deepEqual([r.order, r.gap, r.next, r.coverage.percent], [[], [], null, 0]);
});

test('unknown required skills and duplicates are handled: unknown fails closed, duplicates count once', () => {
  const idx = buildIndex([sk('a')]);
  assert.equal(code(() => assess(idx, ['a', 'ghost'], {})), 'unknown_skill');
  assert.equal(assess(idx, ['a', 'a'], {}).coverage.total, 1);
});

test('property: verifying one more skill never lowers coverage, and never grows the gap', () => {
  const rand = rng(99);
  for (let run = 0; run < 150; run++) {
    const g = randomGraph(rand, 2 + rand.int(50));
    const idx = buildIndex(g);
    const req = g.filter(() => rand() < 0.7).map((s) => s.id);
    if (!req.length) continue;
    const states = Object.fromEntries(req.filter(() => rand() < 0.4).map((id) => [id, 'verified']));
    const before = assess(idx, req, states);
    const add = rand.pick(req);
    const after = assess(idx, req, { ...states, [add]: 'verified' });
    assert.ok(after.coverage.weight * before.coverage.weightTotal >= before.coverage.weight * after.coverage.weightTotal, `run ${run}`);
    assert.ok(after.coverage.count >= before.coverage.count);
    assert.ok(after.gap.length <= before.gap.length);
  }
});

test('states other than the known ones count as not verified, so a typo cannot award coverage', () => {
  const idx = buildIndex([sk('a')]);
  for (const bad of ['Verified', 'valid', '', null, undefined, 1, {}]) assert.equal(assess(idx, ['a'], { a: bad }).coverage.count, 0);
});

test('job match is coverage of the required skills; preferred skills are reported but never move the number', () => {
  const idx = buildIndex([sk('a', 4), sk('b', 4), sk('p', 1), sk('q', 1)]);
  const m = jobMatch(idx, { required: ['a', 'b'], preferred: ['p', 'q'] }, { a: 'verified', p: 'verified' });
  assert.equal(m.percent, 50);
  assert.deepEqual(m.missing, ['b']);
  assert.deepEqual(m.preferred, { count: 1, total: 2 });
  assert.equal(jobMatch(idx, { required: ['a', 'b'] }, { a: 'verified' }).preferred.total, 0);
  assert.equal(code(() => jobMatch(idx, { required: ['a'], preferred: ['ghost'] }, {})), 'unknown_skill');
});

test('statesFor turns evidence into states with the same rules as skillState', () => {
  const now = 1_000_000_000_000;
  const out = statesFor(['a', 'b', 'c', 'd'], {
    a: { badge: { expiresAt: now + 90 * 86_400_000 } },
    b: { badge: { expiresAt: now + 5 * 86_400_000 } },
    c: { practised: true },
  }, now);
  assert.deepEqual(out, { a: 'verified', b: 'expiring', c: 'practising', d: 'not_started' });
});

test('speed: a 100-skill gap and roadmap computes in under 5 ms (median of 200 runs)', () => {
  const rand = rng(5);
  const g = randomGraph(rand, 100, 4);
  const idx = buildIndex(g);
  const req = g.map((s) => s.id);
  const states = Object.fromEntries(req.filter(() => rand() < 0.3).map((id) => [id, 'verified']));
  for (let i = 0; i < 30; i++) assess(idx, req, states); // warm up
  const times = [];
  for (let i = 0; i < 200; i++) { const t = process.hrtime.bigint(); assess(idx, req, states); times.push(Number(process.hrtime.bigint() - t) / 1e6); }
  times.sort((x, y) => x - y);
  console.log(`# assess(100 skills): median ${times[100].toFixed(3)} ms, p95 ${times[190].toFixed(3)} ms`);
  assert.ok(times[100] < 5, `median ${times[100]} ms`);
});
