import test from 'node:test';
import assert from 'node:assert/strict';
import { ready, SKILL } from './helpers/credentials.js';
import { DAY } from './helpers/exam.js';

const add = (s, id, over = {}) => {
  const j = { listed: s.clock.t, expires: s.clock.t + 10 * DAY, skills: [SKILL], ...over };
  s.app.db.prepare("INSERT INTO jobs (id, title, company, apply_url, required_skill_ids, listed_at, expires_at, created_by) VALUES (?, 'Junior analyst', 'Acme Ltd', 'https://acme.example/j', ?, ?, ?, 'staff-secret-id')")
    .run(id, JSON.stringify(j.skills), j.listed, j.expires);
};
const get = (s, q = '') => s.call('GET', `/api/v1/jobs${q}`);

test('opportunities: anyone reads open listings, newest first, with only the public fields', async () => {
  const s = await ready();
  try {
    add(s, 'old', { listed: s.clock.t - DAY });
    add(s, 'new');
    const r = await get(s);
    assert.equal(r.status, 200);
    assert.deepEqual(r.json.items.map((j) => j.id), ['new', 'old']);
    assert.deepEqual(Object.keys(r.json.items[0]).sort(), ['applyUrl', 'company', 'expiresAt', 'id', 'requiredSkillIds', 'title']);
    assert.equal(r.json.next, null);
    assert.ok(!JSON.stringify(r.json).includes('staff-secret-id'));
  } finally { s.close(); }
});

test('opportunities: a listing hides itself when its time comes, and one ended as it began never shows', async () => {
  const s = await ready();
  try {
    add(s, 'short', { expires: s.clock.t + DAY });
    add(s, 'ended-at-once', { expires: s.clock.t + 1 });
    assert.deepEqual((await get(s)).json.items.map((j) => j.id), ['short']);
    s.clock.t += DAY;
    assert.deepEqual((await get(s)).json.items, []);
  } finally { s.close(); }
});

test('opportunities: paging reaches every listing once, ties included, and a bad page marker is refused', async () => {
  const s = await ready();
  try {
    for (let i = 0; i < 55; i++) add(s, `job-${String(i).padStart(2, '0')}`, { listed: s.clock.t - Math.floor(i / 3) });
    const seen = [];
    let q = '';
    for (;;) {
      const { json } = await get(s, q);
      seen.push(...json.items.map((j) => j.id));
      if (!json.next) break;
      q = `?cursor=${encodeURIComponent(json.next)}`;
    }
    assert.equal(seen.length, 55);
    assert.equal(new Set(seen).size, 55);
    assert.equal((await get(s)).json.items.length, 20);
    assert.equal((await get(s, '?limit=500')).json.items.length, 50);
    for (const bad of ['', 'x', '1:', ':a', "1:a' OR 1=1"]) {
      assert.equal((await get(s, `?cursor=${encodeURIComponent(bad)}`)).json.error.code, 'bad_cursor', bad);
    }
  } finally { s.close(); }
});

test('opportunities: a listing asking for a skill that left the catalogue is not shown', async () => {
  const s = await ready();
  try {
    add(s, 'gone', { skills: [SKILL, 'retired-skill'] });
    add(s, 'fine');
    assert.deepEqual((await get(s)).json.items.map((j) => j.id), ['fine']);
  } finally { s.close(); }
});
