import test from 'node:test';
import assert from 'node:assert/strict';
import { DAY } from './helpers/exam.js';
import { ready, attempt, badgeOf, SKILL, staff } from './helpers/credentials.js';
import { revokeBadge } from '../server/credentials/badges.js';
import { CANDIDATE_LIMITS } from '../server/candidates.js';

// Chat 11 (E125): an approved recruiter's search, one profile and shortlist. Only people who chose to be discoverable and have not blocked this employer.
const SQL = 'sql-basics';
const rows = (s, sql, ...p) => s.app.db.prepare(sql).all(...p);
const employer = (s, owner, state = 'approved', name = 'Acme Ltd', at = Date.now()) => {
  s.user(owner, 'recruiter');
  s.app.db.prepare("INSERT INTO employers (id, state, owner_id, name, website, hiring_for, role_title, reason, created_at, updated_at, decided_at) VALUES (?, ?, ?, ?, 'https://acme.example', 'clerks', 'HR', ?, ?, ?, ?)")
    .run(`emp-${owner}`, state, owner, name, state === 'approved' || state === 'pending' ? null : 'A reason.', at, at, state === 'approved' ? at : null);
};
const search = (s, who, q = '') => s.call('GET', `/api/v1/candidates${q}`, { cookie: s.user(who, 'recruiter') });
const open = (s, who, handle) => s.call('GET', `/api/v1/candidates/${handle}`, { cookie: s.user(who, 'recruiter') });
const handleOf = (s, id) => rows(s, 'SELECT handle FROM candidate_visibility WHERE user_id = ?', id)[0]?.handle;
// A person with a passed exam in each skill, a name, and (unless told otherwise) discoverable with all their badges shown.
async function person(s, id, name, { skills = [SKILL], discoverable = true, show = true } = {}) {
  const cookie = s.user(id);
  s.app.db.prepare('UPDATE users SET profile = ? WHERE id = ?').run(JSON.stringify({ name }), id);
  for (const skill of skills) await attempt(s, cookie, 10, { skill });
  const ids = rows(s, 'SELECT id FROM badges WHERE user_id = ? ORDER BY seq', id).map((b) => b.id);
  const r = await s.call('PUT', '/api/v1/me/visibility', { cookie, body: { discoverable, shownBadgeIds: show ? ids : [] } });
  assert.equal(r.status, 200, r.text);
  return { id, cookie, ids, handle: handleOf(s, id) };
}

test('only an approved employer can search: everyone else is refused, and told why when it is a recruiter', async () => {
  const s = await ready(SKILL, SQL);
  try {
    assert.equal((await s.call('GET', '/api/v1/candidates')).status, 401);
    assert.equal((await s.call('GET', '/api/v1/candidates', { cookie: s.user('stu') })).json.error.code, 'forbidden_role');
    assert.equal((await search(s, 'norec')).json.error.code, 'employer_not_approved', 'a recruiter who has not joined');
    for (const state of ['pending', 'needs_info', 'not_approved', 'suspended']) {
      employer(s, `rec-${state}`, state);
      const r = await search(s, `rec-${state}`);
      assert.deepEqual([r.status, r.json.error.code], [403, 'employer_not_approved'], state);
      assert.equal((await open(s, `rec-${state}`, 'whatever')).json.error.code, 'employer_not_approved');
    }
  } finally { s.close(); }
});

test('search lists only people who chose it, have not blocked this employer and have a badge that counts today', async () => {
  const s = await ready(SKILL, SQL);
  try {
    employer(s, 'rec1');
    const ann = await person(s, 'ann', 'Ada Obi');
    await person(s, 'bob', 'Bola Eze', { skills: [SKILL, SQL] });
    await person(s, 'cat', 'Chi Nwosu');                                   // will block Acme
    await person(s, 'dee', 'Dayo Ali', { discoverable: false });         // never said yes
    await person(s, 'eve', 'Efe Bello', { show: false });                  // discoverable, shows nothing
    const rev = await person(s, 'fay', 'Fatima Musa');                      // her only badge is revoked
    const old = await person(s, 'gus', 'Gus Okon');                         // her only badge has ended
    await s.call('POST', '/api/v1/me/blocks', { cookie: s.user('cat'), body: { employerId: 'emp-rec1' } }).catch(() => {});
    s.app.db.prepare("INSERT OR IGNORE INTO employer_views (employer_id, candidate_id, at) VALUES ('emp-rec1', 'cat', 1)").run();
    assert.equal((await s.call('POST', '/api/v1/me/blocks', { cookie: s.user('cat'), body: { employerId: 'emp-rec1' } })).status, 200);
    revokeBadge(s.ctx, { badgeId: rev.ids[0], actor: staff, reason: 'Confirmed answer sharing.' });
    s.app.db.prepare('UPDATE badges SET issued_at = ?, expires_at = ? WHERE id = ?').run(Date.now() - 3 * DAY, Date.now() - DAY, old.ids[0]);
    const r = await search(s, 'rec1');
    assert.equal(r.status, 200, r.text);
    assert.deepEqual(r.json.items.map((i) => i.name).sort(), ['Ada Obi', 'Bola Eze']);
    const ada = r.json.items.find((i) => i.name === 'Ada Obi');
    assert.deepEqual(Object.keys(ada).sort(), ['handle', 'matched', 'name', 'shownBadges']);
    assert.deepEqual(ada.shownBadges, [{ skillId: SKILL, proofLevel: 'online_quiz_unsupervised', identityLevel: 'email', status: 'valid' }]);
    assert.equal(ada.handle, ann.handle);
    assert.ok(!/@|user_id|userId|"id"/.test(r.text), 'no address and no account id');
    assert.equal(r.json.next, null);
    assert.equal((await search(s, 'rec1')).json.items.length, 2, 'searching is not a view');
    assert.equal(rows(s, "SELECT * FROM employer_views WHERE employer_id = 'emp-rec1' AND candidate_id != 'cat'").length, 0);
  } finally { s.close(); }
});

test('filters: skills mean all of them, a career means any of its required skills, identity and proof raise the bar, bad ones are refused', async () => {
  const s = await ready(SKILL, SQL);
  try {
    employer(s, 'rec1');
    await person(s, 'ann', 'Ada Obi');
    await person(s, 'bob', 'Bola Eze', { skills: [SKILL, SQL] });
    const names = async (q) => (await search(s, 'rec1', q)).json.items.map((i) => `${i.name}:${i.matched}`);
    assert.deepEqual(await names(`?skills=${SKILL},${SQL}`), ['Bola Eze:2']);
    assert.deepEqual((await names(`?skills=${SKILL}`)).sort(), ['Ada Obi:1', 'Bola Eze:1']);
    assert.deepEqual(await names('?career=data-analyst'), ['Bola Eze:2', 'Ada Obi:1'], 'ranked by how many required skills they hold');
    assert.deepEqual(await names('?minIdentity=school_email'), []);
    s.app.db.prepare("UPDATE badges SET identity_level = 'school_email' WHERE user_id = 'ann'").run();
    assert.deepEqual(await names('?minIdentity=school_email'), ['Ada Obi:1']);
    assert.deepEqual((await names('?minProof=online_quiz_unsupervised')).length, 2);
    for (const q of ['?career=nope', `?skills=${SKILL},made-up`, `?skills=${Array.from({ length: 11 }, (_, i) => `s${i}`).join(',')}`, '?minProof=x', '?minIdentity=x', '?limit=0', '?limit=21', '?limit=abc']) {
      const r = await search(s, 'rec1', q);
      assert.deepEqual([r.status, r.json.error.code], [400, 'bad_query'], q);
    }
    assert.equal((await search(s, 'rec1', '?cursor=abc')).json.error.code, 'bad_cursor');
    assert.equal((await search(s, 'rec1', '?cursor=1:1:gone')).json.error.code, 'bad_cursor');
  } finally { s.close(); }
});

test('search pages without repeating or missing anyone', async () => {
  const s = await ready(SKILL);
  try {
    employer(s, 'rec1');
    for (const id of ['p1', 'p2', 'p3', 'p4', 'p5']) await person(s, id, `Person ${id}`);
    const seen = []; let cursor = null; let pages = 0;
    do {
      const r = (await search(s, 'rec1', `?limit=2${cursor ? `&cursor=${cursor}` : ''}`)).json;
      assert.ok(r.items.length <= 2); seen.push(...r.items.map((i) => i.handle)); cursor = r.next; pages++;
    } while (cursor && pages < 6);
    assert.equal(pages, 3);
    assert.equal(new Set(seen).size, 5);
  } finally { s.close(); }
});

test('a profile: what the person chose to show, today\u2019s standing, and one logged view a day however often it is opened', async () => {
  const s = await ready(SKILL, SQL);
  try {
    employer(s, 'rec1');
    const bob = await person(s, 'bob', 'Bola Eze', { skills: [SKILL, SQL] });
    const r = await open(s, 'rec1', bob.handle);
    assert.equal(r.status, 200, r.text);
    assert.deepEqual([r.json.candidate.handle, r.json.candidate.name, r.json.candidate.identityLevel, r.json.shortlisted, r.json.invited], [bob.handle, 'Bola Eze', 'email', false, false]);
    assert.deepEqual(r.json.candidate.badges.map((b) => [b.skillId, b.status, b.word]).sort(), [[SKILL, 'valid', 'Verified'], [SQL, 'valid', 'Verified']]);
    assert.ok(r.json.candidate.badges.every((b) => b.how && b.expiresAt));
    assert.ok(!/@|user_id|userId/.test(r.text));
    await open(s, 'rec1', bob.handle); await open(s, 'rec1', bob.handle);
    assert.equal(rows(s, "SELECT * FROM employer_views WHERE employer_id = 'emp-rec1' AND candidate_id = 'bob'").length, 1, 'the same person, the same day: one row');
    s.clock.t += DAY + 1000; await open(s, 'rec1', bob.handle);
    assert.equal(rows(s, "SELECT * FROM employer_views WHERE candidate_id = 'bob'").length, 2, 'a new day is a new view');
    const seenBy = (await s.call('GET', '/api/v1/me/views', { cookie: bob.cookie })).json.items;
    assert.equal(seenBy[0].employerName, 'Acme Ltd', 'the person sees which employer looked, never who');
    revokeBadge(s.ctx, { badgeId: bob.ids[0], actor: staff, reason: 'Confirmed answer sharing.' });
    assert.ok((await open(s, 'rec1', bob.handle)).json.candidate.badges.some((b) => b.status === 'revoked'), 'a revoked badge is shown as revoked, not hidden');
  } finally { s.close(); }
});

test('hidden, blocked, unknown and malformed handles all get the same answer', async () => {
  const s = await ready(SKILL);
  try {
    employer(s, 'rec1');
    const dee = await person(s, 'dee', 'Dayo Ali', { discoverable: false });
    const cat = await person(s, 'cat', 'Chi Nwosu');
    s.app.db.prepare("INSERT INTO employer_views (employer_id, candidate_id, at) VALUES ('emp-rec1', 'cat', 1)").run();
    await s.call('POST', '/api/v1/me/blocks', { cookie: cat.cookie, body: { employerId: 'emp-rec1' } });
    const base = await open(s, 'rec1', 'nobodyhasthishandle');
    assert.equal(base.status, 404);
    for (const h of [dee.handle, cat.handle, 'x', 'a'.repeat(65), 'has space', '..%2F..', '%00']) {
      const r = await open(s, 'rec1', h);
      assert.deepEqual(r.json, base.json, h);
      assert.equal(r.status, 404);
    }
    assert.equal(rows(s, "SELECT * FROM employer_views WHERE candidate_id IN ('dee') ").length, 0, 'nothing is logged for a person who could not be seen');
  } finally { s.close(); }
});

test('the daily limit: 60 new people for a new employer, 150 after 30 days, repeats are free, and the limit is the employer\u2019s own', async () => {
  const s = await ready(SKILL);
  try {
    employer(s, 'recNew'); employer(s, 'recOld', 'approved', 'Old Co', Date.now() - 31 * DAY); employer(s, 'recOther');
    const ann = await person(s, 'ann', 'Ada Obi');
    const fill = (emp, n) => { const ins = s.app.db.prepare('INSERT INTO employer_views (employer_id, candidate_id, at) VALUES (?, ?, ?)'); for (let i = 0; i < n; i++) { s.app.db.prepare('INSERT INTO users (id, email, created_at, last_seen_at, role) VALUES (?, ?, 1, 1, ?)').run(`v-${emp}-${i}`, `v-${emp}-${i}@example.com`, 'candidate'); ins.run(emp, `v-${emp}-${i}`, Date.now() - 1000); } };
    fill('emp-recNew', CANDIDATE_LIMITS.viewsNew); fill('emp-recOld', CANDIDATE_LIMITS.viewsNew);
    const stop = await open(s, 'recNew', ann.handle);
    assert.deepEqual([stop.status, stop.json.error.code], [429, 'view_limit']);
    assert.equal(rows(s, "SELECT * FROM employer_views WHERE candidate_id = 'ann'").length, 0, 'a refused view is not logged');
    assert.equal((await open(s, 'recOld', ann.handle)).status, 200, 'an employer older than 30 days has a higher limit');
    assert.equal((await open(s, 'recOther', ann.handle)).status, 200, 'another employer is not affected');
    s.app.db.prepare("INSERT INTO employer_views (employer_id, candidate_id, at) VALUES ('emp-recNew', 'ann', ?)").run(Date.now() - 500);
    s.app.db.prepare("DELETE FROM employer_views WHERE employer_id = 'emp-recNew' AND candidate_id = 'v-emp-recNew-0'").run();
    assert.equal((await open(s, 'recNew', ann.handle)).status, 200, 'someone already viewed today does not count again');
    fill('emp-recOld2', 0);
    s.clock.t += DAY + 1000;
    assert.equal((await open(s, 'recNew', ann.handle)).status, 200, 'the next day starts fresh');
  } finally { s.close(); }
});

test('two hundred searches a day, and then it stops', async () => {
  const s = await ready(SKILL);
  try {
    employer(s, 'rec1'); employer(s, 'rec2');
    let last;
    for (let i = 0; i < CANDIDATE_LIMITS.searchesPerDay; i++) last = await search(s, 'rec1');
    assert.equal(last.status, 200);
    const over = await search(s, 'rec1');
    assert.deepEqual([over.status, over.json.error.code], [429, 'search_limit']);
    assert.equal((await search(s, 'rec2')).status, 200, 'another employer is not affected');
    s.clock.t += DAY + 1000;
    assert.equal((await search(s, 'rec1')).status, 200);
  } finally { s.close(); }
});

test('shortlist: add, list, remove, twice is fine, hidden people cannot be added, and a change in a badge shows', async () => {
  const s = await ready(SKILL, SQL);
  try {
    employer(s, 'rec1'); employer(s, 'rec2', 'approved', 'Beta Ltd');
    const ann = await person(s, 'ann', 'Ada Obi');
    const dee = await person(s, 'dee', 'Dayo Ali', { discoverable: false });
    const put = (who, h) => s.call('PUT', `/api/v1/shortlist/${h}`, { cookie: s.user(who, 'recruiter') });
    assert.equal((await put('rec1', ann.handle)).status, 200); assert.equal((await put('rec1', ann.handle)).status, 200);
    assert.equal((await put('rec1', dee.handle)).json.error.code, 'not_found');
    assert.equal((await put('rec1', 'made-up-handle')).json.error.code, 'not_found');
    const list = () => s.call('GET', '/api/v1/shortlist', { cookie: s.user('rec1', 'recruiter') });
    assert.deepEqual((await list()).json.items, [{ handle: ann.handle, name: 'Ada Obi', badges: [{ skillId: SKILL, status: 'valid', changed: false }] }]);
    assert.equal((await s.call('GET', '/api/v1/shortlist', { cookie: s.user('rec2', 'recruiter') })).json.items.length, 0, 'each employer has its own list');
    assert.equal((await open(s, 'rec1', ann.handle)).json.shortlisted, true);
    revokeBadge(s.ctx, { badgeId: ann.ids[0], actor: staff, reason: 'Confirmed answer sharing.' });
    assert.deepEqual((await list()).json.items[0].badges, [{ skillId: SKILL, status: 'revoked', changed: true }], 'the list tells the truth about a badge that changed');
    await s.call('PUT', '/api/v1/me/visibility', { cookie: ann.cookie, body: { discoverable: false, shownBadgeIds: [] } });
    assert.equal((await list()).json.items.length, 0, 'a person who turns discoverable off leaves the list');
    await s.call('PUT', '/api/v1/me/visibility', { cookie: ann.cookie, body: { discoverable: true, shownBadgeIds: [] } });
    assert.equal((await list()).json.items.length, 1, 'and is back when they return');
    const del = (h) => s.call('DELETE', `/api/v1/shortlist/${h}`, { cookie: s.user('rec1', 'recruiter') });
    assert.equal((await del(ann.handle)).status, 200); assert.equal((await del(ann.handle)).status, 200); assert.equal((await del('made-up-handle')).status, 200);
    assert.equal((await list()).json.items.length, 0);
    await put('rec1', ann.handle);
    await s.call('POST', '/api/v1/me/blocks', { cookie: ann.cookie, body: { employerId: 'emp-rec1' } }).catch(() => {});
    s.app.db.prepare("INSERT OR IGNORE INTO employer_views (employer_id, candidate_id, at) VALUES ('emp-rec1', 'ann', 1)").run();
    await s.call('POST', '/api/v1/me/blocks', { cookie: ann.cookie, body: { employerId: 'emp-rec1' } });
    assert.equal((await list()).json.items.length, 0, 'a block takes the person off the list');
  } finally { s.close(); }
});
