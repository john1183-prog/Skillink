import test from 'node:test';
import assert from 'node:assert/strict';
import { ready, attempt, SKILL } from './helpers/credentials.js';
import { CANDIDATE_LIMITS } from '../server/candidates.js';

// Chat 11 gate: scripts that try to enumerate the people who opted in are stopped within a stated number of requests, and learn nothing on the way.
// Each scraper below is an approved, brand-new employer: the most a legitimate-looking account is allowed.
const rows = (s, sql, ...p) => s.app.db.prepare(sql).all(...p);
async function world(n) {
  const s = await ready(SKILL);
  s.user('rec1', 'recruiter');
  s.app.db.prepare("INSERT INTO employers (id, state, owner_id, name, website, hiring_for, role_title, created_at, updated_at, decided_at) VALUES ('emp-rec1', 'approved', 'rec1', 'Acme Ltd', 'https://acme.example', 'clerks', 'HR', ?, ?, ?)").run(Date.now(), Date.now(), Date.now());
  const handles = [];
  for (let i = 0; i < n; i++) {
    const id = `p${String(i).padStart(2, '0')}`; const cookie = s.user(id);
    s.app.db.prepare('UPDATE users SET profile = ? WHERE id = ?').run(JSON.stringify({ name: `Person ${i}` }), id);
    await attempt(s, cookie, 10);
    const ids = rows(s, 'SELECT id FROM badges WHERE user_id = ?', id).map((b) => b.id);
    await s.call('PUT', '/api/v1/me/visibility', { cookie, body: { discoverable: true, shownBadgeIds: ids } });
    handles.push(rows(s, 'SELECT handle FROM candidate_visibility WHERE user_id = ?', id)[0].handle);
  }
  const as = (method, path) => s.call(method, path, { cookie: s.user('rec1', 'recruiter') });
  return { s, handles, as };
}

test('guessing handles: 100 wrong guesses look alike and teach nothing, the 101st is stopped, and real lookups still work', async () => {
  const { s, handles, as } = await world(3);
  try {
    const guesses = [...Array.from({ length: 40 }, (_, i) => String(i + 1)), ...Array.from({ length: 30 }, (_, i) => `p${String(i).padStart(2, '0')}`), ...Array.from({ length: 30 }, (_, i) => `${'a'.repeat(21)}${String.fromCharCode(97 + (i % 26))}`)];
    assert.equal(guesses.length, CANDIDATE_LIMITS.missesPerDay);
    const first = await as('GET', `/api/v1/candidates/${guesses[0]}`);
    assert.equal(first.status, 404);
    let requests = 1;
    for (const g of guesses.slice(1)) { const r = await as('GET', `/api/v1/candidates/${g}`); requests++; assert.deepEqual(r.json, first.json, `${g} must look like every other miss`); }
    const stopped = await as('GET', '/api/v1/candidates/one-more-guess'); requests++;
    assert.deepEqual([stopped.status, stopped.json.error.code], [429, 'lookup_limit']);
    assert.equal(requests, CANDIDATE_LIMITS.missesPerDay + 1, 'stopped on the 101st request');
    assert.equal((await as('GET', `/api/v1/candidates/${handles[0]}`)).status, 200, 'someone who really has a handle is not locked out by guesses');
    assert.ok(handles.every((h) => /^sk-[abcdefghjkmnpqrstuvwxyz23456789]{8}$/.test(h)), 'handles are random (about 40 bits), not an id or a counter');
    // 31^8 handles and 100 wrong guesses a day: with 10,000 people opted in, one lucky guess takes about 850,000 days of guessing.
    assert.equal(new Set(handles).size, handles.length);
    s.clock.t += 86_400_000 + 1000;
    assert.equal((await as('GET', '/api/v1/candidates/another-guess')).status, 404, 'the next day starts fresh');
  } finally { s.close(); }
});

test('paging through search reaches only the first people of a query, and the day\u2019s searches run out', async () => {
  const { s, as } = await world(25);
  const was = { ...CANDIDATE_LIMITS };
  try {
    CANDIDATE_LIMITS.maxDepth = 20; // the real cap is 100; the same rule with fewer people to create
    const seen = new Set(); let url = '/api/v1/candidates?limit=10'; let pages = 0; let capped = false;
    while (url && pages < 10) {
      const r = (await as('GET', url)).json; pages++;
      r.items.forEach((i) => seen.add(i.handle)); capped = r.capped;
      url = r.next ? `/api/v1/candidates?limit=10&cursor=${r.next}` : null;
    }
    assert.equal(pages, 2); assert.equal(seen.size, 20); assert.equal(capped, true, 'the response says there were more, so a person knows to narrow it');
    assert.equal((await as('GET', '/api/v1/candidates?limit=21')).json.error.code, 'bad_query');
    assert.equal((await as('GET', '/api/v1/candidates?limit=1000')).json.error.code, 'bad_query');
    let requests = pages + 2; let last;
    while (requests < 500) { last = await as('GET', '/api/v1/candidates?limit=1'); requests++; if (last.status === 429) break; }
    assert.deepEqual([last.status, last.json.error.code], [429, 'search_limit']);
    assert.equal(requests, CANDIDATE_LIMITS.searchesPerDay + 1, 'stopped on the 201st search');
  } finally { Object.assign(CANDIDATE_LIMITS, was); s.close(); }
});

test('opening every profile a search found is stopped at the day\u2019s view limit, and a refused view is not logged', async () => {
  const { s, handles, as } = await world(12);
  const was = { ...CANDIDATE_LIMITS };
  try {
    CANDIDATE_LIMITS.viewsNew = 8; // the real number is 60 for a new employer
    let opened = 0; let stop;
    for (const h of handles) { const r = await as('GET', `/api/v1/candidates/${h}`); if (r.status === 429) { stop = r; break; } assert.equal(r.status, 200); opened++; }
    assert.equal(opened, 8);
    assert.deepEqual([stop.status, stop.json.error.code], [429, 'view_limit']);
    assert.equal(rows(s, 'SELECT * FROM employer_views').length, 8);
    assert.equal((await as('GET', `/api/v1/candidates/${handles[0]}`)).status, 200, 'someone already opened today is free to open again');
  } finally { Object.assign(CANDIDATE_LIMITS, was); s.close(); }
});

test('nothing a scraper receives holds an address or an account id, and there is no bulk route to find', async () => {
  const { s, handles, as } = await world(4);
  try {
    const bodies = [(await as('GET', '/api/v1/candidates')).text, (await as('GET', `/api/v1/candidates/${handles[0]}`)).text, (await as('GET', '/api/v1/shortlist')).text];
    for (const b of bodies) assert.ok(!/@|user_id|userId|candidate_id|"id"/.test(b), b.slice(0, 120));
    for (const path of ['/api/v1/candidates/all', '/api/v1/candidates.csv', '/api/v1/candidates/export', '/api/v1/export', '/api/v1/users', '/api/v1/people', '/api/v1/candidates?limit=0&all=1']) {
      const r = await as('GET', path);
      assert.ok(r.status !== 200 || (r.json.items ?? []).length <= CANDIDATE_LIMITS.page, `${path} must not hand over a list`);
    }
    for (const method of ['POST', 'PUT', 'DELETE']) assert.notEqual((await as(method, '/api/v1/candidates')).status, 200, `${method} on the search route`);
  } finally { s.close(); }
});
