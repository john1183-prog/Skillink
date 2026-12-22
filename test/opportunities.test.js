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
    assert.deepEqual(Object.keys(r.json.items[0]).sort(), ['applyUrl', 'company', 'expiresAt', 'id', 'postedBy', 'requiredSkillIds', 'title']);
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

const employer = (s, id, state = 'approved') => {
  const cookie = s.user(`own-${id}`, 'recruiter');
  const owner = s.app.db.prepare('SELECT id FROM users WHERE id = ?').get(`own-${id}`);
  s.app.db.prepare("INSERT INTO employers (id, state, owner_id, name, website, hiring_for, role_title, reason, created_at, updated_at) VALUES (?, ?, ?, ?, 'https://acme.example', 'Analysts', 'Recruiter', 'why', 1, 1)")
    .run(id, state, owner.id, `Company ${id}`);
  return cookie;
};
const body = (s, over = {}) => ({ title: 'Junior analyst', applyUrl: 'https://acme.example/j', requiredSkillIds: [SKILL], expiresAt: s.clock.t + 10 * DAY, ...over });
const post = (s, cookie, over) => s.call('POST', '/api/v1/employer/jobs', { cookie, body: body(s, over) });

test('employer listings: only an approved employer posts, under its own name, and the public sees it', async () => {
  const s = await ready();
  try {
    const a = employer(s, 'a');
    const waiting = employer(s, 'w', 'pending');
    const ann = s.user('ann');
    assert.equal((await post(s, undefined)).status, 401);
    assert.equal((await post(s, ann)).status, 403);
    assert.equal((await post(s, waiting)).json.error.code, 'employer_not_approved');
    const made = await post(s, a, { company: 'Some Other Bank' });
    assert.equal(made.status, 201);
    assert.equal(made.json.job.company, 'Company a');
    assert.equal((await post(s, a, { applyUrl: 'http://acme.example/j' })).json.error.code, 'bad_job');
    const [seen] = (await get(s)).json.items;
    assert.deepEqual([seen.company, seen.postedBy], ['Company a', 'employer']);
    assert.equal(s.app.db.prepare("SELECT COUNT(*) n FROM audit_log WHERE action = 'job.created'").get().n, 1);
  } finally { s.close(); }
});

test('employer listings: another employer cannot see, change or end them', async () => {
  const s = await ready();
  try {
    const a = employer(s, 'a');
    const b = employer(s, 'b');
    const { id } = (await post(s, a)).json.job;
    add(s, 'by-staff');
    for (const target of [id, 'by-staff', 'nope']) {
      assert.equal((await s.call('PATCH', `/api/v1/employer/jobs/${target}`, { cookie: b, body: { title: 'Taken over' } })).status, 404, target);
      assert.equal((await s.call('POST', `/api/v1/employer/jobs/${target}/expire`, { cookie: b })).status, 404, target);
    }
    assert.deepEqual((await s.call('GET', '/api/v1/employer/jobs', { cookie: b })).json.items, []);
    assert.equal((await s.call('PATCH', `/api/v1/employer/jobs/${id}`, { cookie: a, body: { company: 'Other' } })).json.error.code, 'bad_job');
    assert.equal((await s.call('PATCH', `/api/v1/employer/jobs/${id}`, { cookie: a, body: { title: 'Data analyst' } })).json.job.title, 'Data analyst');
    assert.equal((await s.call('POST', `/api/v1/employer/jobs/${id}/expire`, { cookie: a })).status, 200);
    assert.deepEqual((await get(s)).json.items.map((j) => j.id), ['by-staff']);
  } finally { s.close(); }
});

test('employer listings: suspension hides them, limits hold, and deleting the account removes them', async () => {
  const s = await ready();
  try {
    const a = employer(s, 'a');
    for (let i = 0; i < 10; i++) assert.equal((await post(s, a)).status, 201);
    assert.equal((await post(s, a)).json.error.code, 'job_limit');
    s.clock.t += DAY + 1;
    for (let i = 0; i < 10; i++) assert.equal((await post(s, a, { expiresAt: s.clock.t + 10 * DAY })).status, 201);
    s.clock.t += DAY + 1;
    assert.equal((await post(s, a, { expiresAt: s.clock.t + 10 * DAY })).json.error.code, 'job_limit', '20 open');
    s.app.db.prepare("UPDATE employers SET state = 'suspended' WHERE id = 'a'").run();
    assert.deepEqual((await get(s)).json.items, []);
    s.app.db.prepare("DELETE FROM users WHERE id = 'own-a'").run();
    assert.equal(s.app.db.prepare('SELECT COUNT(*) n FROM jobs').get().n, 0);
  } finally { s.close(); }
});
