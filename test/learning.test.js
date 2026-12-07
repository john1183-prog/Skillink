import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../server/app.js';
import { loadConfig } from '../server/lib/config.js';
import { loadContent } from '../server/content/load.js';
import { validateCompass, scoreCompass, rerank } from '../web/js/shared/compass.js';

async function boot() {
  const config = loadConfig({ NODE_ENV: 'test', MAIL_DRIVER: 'memory', SERVER_SECRET: 's'.repeat(40) });
  const app = createApp(config, { dbFile: ':memory:', scrypt: { N: 1024, r: 8, p: 1 } });
  const server = http.createServer(app.handler);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = async (path) => { const r = await fetch(base + path); return { status: r.status, json: await r.json() }; };
  return { app, get, close: () => { server.close(); server.closeAllConnections(); app.close(); } };
}

test('the Compass table is valid and knows exactly the careers that exist (a career it forgot would sink to the bottom for ever)', () => {
  const { careers, compass } = loadContent();
  assert.ok(careers.length >= 3, 'the Compass needs at least three careers to rank');
  assert.equal(validateCompass(compass), true);
  assert.deepEqual(Object.keys(compass.careers).sort(), careers.map((c) => c.id).sort());
});

test('every career is the best match for someone: each one wins for a plausible set of answers', () => {
  const { careers, compass } = loadContent();
  const winners = new Set();
  // Everyone who picks the first option throughout, the last throughout, and each interest as their favourite.
  const picks = [compass.questions.map(() => 0), compass.questions.map((q) => q.options.length - 1)];
  for (const interest of compass.interests) picks.push(compass.questions.map((q) => {
    let best = 0, bestPts = -1;
    q.options.forEach((o, i) => { if ((o.points[interest] ?? 0) > bestPts) { best = i; bestPts = o.points[interest] ?? 0; } });
    return best;
  }));
  for (const answers of picks) winners.add(scoreCompass(compass, answers).ranked[0].id);
  for (const c of careers) assert.ok(winners.has(c.id), `${c.id} is never first for any of the probe answer sets`);
});

test('the Compass takes 10 questions with 2 or 3 options each, short enough to answer in 90 seconds', () => {
  const { compass } = loadContent();
  assert.equal(compass.questions.length, 10);
  for (const q of compass.questions) {
    assert.ok(q.text && q.text.length <= 90, `question ${q.id} is too long to read in a few seconds`);
    assert.ok(q.options.length >= 2 && q.options.length <= 3);
    for (const o of q.options) assert.ok(o.text && o.text.length <= 48, `option text too long in ${q.id}`);
  }
});

test('re-ranking keeps the picker as it was when nothing is answered', () => {
  const { careers, compass } = loadContent();
  const ids = careers.map((c) => c.id);
  assert.deepEqual(rerank(ids, scoreCompass(compass, Array(10).fill(null))), ids);
});

test('the catalogue carries the Compass and learning links, and every learning link is https with a review-by date', async () => {
  const s = await boot();
  try {
    const { json } = await s.get('/api/v1/content/catalog');
    assert.equal(validateCompass(json.compass), true);
    for (const sk of json.skills) {
      if (!sk.learn) continue;
      assert.match(sk.learn.url, /^https:\/\//);
      assert.match(sk.learn.reviewBy, /^\d{4}-\d{2}-\d{2}$/);
      assert.ok(sk.learn.label.length >= 3);
    }
    assert.ok(json.skills.some((sk) => sk.learn), 'at least one skill has a free learning link');
  } finally { s.close(); }
});

test('a practice pack says how fresh it is: a version that changes with the pack, and how long a phone may trust it', async () => {
  const s = await boot();
  try {
    const t = Date.now();
    const ins = s.app.db.prepare("INSERT INTO items (id, state, skill_id, kind, body, answer_key, explanation, sources, bank, review_by, author_id, created_at, updated_at) VALUES (?, 'live', 'sql-basics', 'mcq', ?, '{\"correct\":0}', 'w', '[]', 'practice', ?, 'a', ?, ?)");
    const body = (n) => JSON.stringify({ stem: `Q${n}`, options: ['a', 'b', 'c', 'd'] });
    ins.run('p1', body(1), t + 1e9, t, t); ins.run('p2', body(2), t + 1e9, t, t);
    const a = (await s.get('/api/v1/content/practice/sql-basics')).json;
    const again = (await s.get('/api/v1/content/practice/sql-basics')).json;
    assert.equal(a.version, again.version, 'the same pack has the same version');
    assert.match(a.version, /^[0-9a-f]{12}$/);
    assert.equal(a.maxAgeSeconds, 3600);
    // A reported question leaves the pack, and the version moves, so a phone can tell.
    s.app.db.prepare("UPDATE items SET state = 'reported', updated_at = ? WHERE id = 'p2'").run(t + 5);
    const b = (await s.get('/api/v1/content/practice/sql-basics')).json;
    assert.deepEqual(b.items.map((i) => i.id), ['p1']);
    assert.notEqual(b.version, a.version);
    // An empty pack still has a version and an age.
    const empty = (await s.get('/api/v1/content/practice/statistics')).json;
    assert.deepEqual(empty.items, []);
    assert.match(empty.version, /^[0-9a-f]{12}$/);
  } finally { s.close(); }
});

test('a learning link ships only if a person opened it: every link has a checked date before its review-by date', async () => {
  const { readFile } = await import('node:fs/promises');
  const skills = JSON.parse(await readFile(new URL('../content/skills.json', import.meta.url), 'utf8'));
  for (const sk of skills) {
    if (!sk.learn) continue;
    assert.match(sk.learn.checked || '', /^\d{4}-\d{2}-\d{2}$/, `${sk.id}: link has no checked date, so it was never opened`);
    assert.ok(sk.learn.checked < sk.learn.reviewBy, `${sk.id}: checked date must be before the review-by date`);
  }
});
