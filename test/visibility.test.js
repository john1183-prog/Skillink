import test from 'node:test';
import assert from 'node:assert/strict';
import { DAY } from './helpers/exam.js';
import { attempt, badgeOf, ready } from './helpers/credentials.js';
import { revokeBadge } from '../server/credentials/badges.js';

const get = (s, name) => s.call('GET', '/api/v1/me/visibility', { cookie: s.user(name) });
const put = (s, name, body) => s.call('PUT', '/api/v1/me/visibility', { cookie: s.user(name), body });
const rows = (s, sql, ...args) => s.app.db.prepare(sql).all(...args);
function employer(s, id, ownerId, name = 'Acme Ltd') {
  s.user(ownerId, 'recruiter');
  s.app.db.prepare('INSERT INTO employers (id, owner_id, name, website, hiring_for, role_title, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1, 1)').run(id, ownerId, name, 'https://acme.example', 'engineers', 'HR lead');
}
const viewed = (s, employerId, candidateId, at) => s.app.db.prepare('INSERT INTO employer_views (employer_id, candidate_id, at) VALUES (?, ?, ?)').run(employerId, candidateId, at);

test('nobody is discoverable until they say so, and reading the setting creates nothing', async () => {
  const s = await ready();
  try {
    const r = await get(s, 'ann');
    assert.deepEqual([r.status, r.json], [200, { discoverable: false, shownBadgeIds: [], blockedEmployerIds: [] }]);
    assert.equal(rows(s, 'SELECT * FROM candidate_visibility').length, 0, 'no row, so no handle, until the person chooses');
    assert.equal((await s.call('GET', '/api/v1/me/visibility')).status, 401);
    assert.equal((await s.call('GET', '/api/v1/me/visibility', { cookie: s.user('rec1', 'recruiter') })).status, 403);
  } finally { s.close(); }
});

test('turning it on shows chosen current badges only, keeps one handle, and records the change', async () => {
  const s = await ready();
  try {
    await attempt(s, s.user('zq81-ann'), 10); const b = badgeOf(s, 'zq81-ann');
    const bob = (await attempt(s, s.user('bob'), 10), badgeOf(s, 'bob'));
    const on = await put(s, 'zq81-ann', { discoverable: true, shownBadgeIds: [b.id] });
    assert.deepEqual([on.status, on.json], [200, { discoverable: true, shownBadgeIds: [b.id], blockedEmployerIds: [] }]);
    const row = rows(s, 'SELECT * FROM candidate_visibility')[0];
    assert.match(row.handle, /^sk-[abcdefghjkmnpqrstuvwxyz23456789]{8}$/);
    assert.ok(!row.handle.includes('zq81'), 'the handle says nothing about the person');
    await put(s, 'zq81-ann', { discoverable: false, shownBadgeIds: [] });
    await put(s, 'zq81-ann', { discoverable: true, shownBadgeIds: [b.id] });
    assert.deepEqual(rows(s, 'SELECT handle FROM candidate_visibility').map((x) => x.handle), [row.handle], 'the handle stays the same');
    assert.deepEqual((await get(s, 'zq81-ann')).json.shownBadgeIds, [b.id]);
    const code = async (body) => (await put(s, 'zq81-ann', body)).json.error?.code ?? 'ok';
    assert.equal(await code({ discoverable: 'yes', shownBadgeIds: [] }), 'bad_badges');
    assert.equal(await code({ discoverable: true }), 'bad_badges');
    assert.equal(await code({ discoverable: true, shownBadgeIds: [bob.id] }), 'bad_badges', 'not their badge');
    assert.equal(await code({ discoverable: true, shownBadgeIds: ['A'.repeat(22)] }), 'bad_badges');
    revokeBadge(s.ctx, { badgeId: b.id, actor: { id: 'rev1', role: 'reviewer' }, reason: 'Confirmed answer sharing.' });
    assert.equal(await code({ discoverable: true, shownBadgeIds: [b.id] }), 'bad_badges', 'a revoked badge cannot be offered');
    assert.deepEqual(rows(s, "SELECT detail FROM audit_log WHERE action = 'visibility.changed'").map((x) => JSON.parse(x.detail)), [{ discoverable: true, badges: 1 }, { discoverable: false, badges: 0 }, { discoverable: true, badges: 1 }]);
    assert.ok(!JSON.stringify(rows(s, "SELECT detail FROM audit_log WHERE action = 'visibility.changed'")).includes(row.handle));
  } finally { s.close(); }
});

test('Seen by lists employers by name and day, once each, and never a person or an id of one', async () => {
  const s = await ready();
  try {
    s.user('ann'); s.user('bob');
    employer(s, 'emp-1', 'owner-aaa', 'Acme Ltd'); employer(s, 'emp-2', 'owner-bbb', 'Beta Works');
    viewed(s, 'emp-1', 'ann', s.clock.t - 3 * DAY); viewed(s, 'emp-1', 'ann', s.clock.t - DAY); viewed(s, 'emp-2', 'ann', s.clock.t - 2 * DAY);
    viewed(s, 'emp-2', 'bob', s.clock.t - DAY); viewed(s, 'emp-1', 'ann', s.clock.t - 400 * DAY);
    const r = await s.call('GET', '/api/v1/me/views', { cookie: s.user('ann') });
    assert.deepEqual(r.json.items, [
      { employerId: 'emp-1', employerName: 'Acme Ltd', at: s.clock.t - DAY, blocked: false },
      { employerId: 'emp-2', employerName: 'Beta Works', at: s.clock.t - 2 * DAY, blocked: false },
    ]);
    assert.ok(!r.text.includes('owner-aaa') && !r.text.includes('owner-bbb') && !r.text.includes('bob'), 'no person on either side');
    assert.equal((await s.call('GET', '/api/v1/me/views')).status, 401);
  } finally { s.close(); }
});

test('blocking works only for an employer the person was shown, undoes cleanly, and probing gets one answer', async () => {
  const s = await ready();
  try {
    s.user('ann'); s.user('bob');
    employer(s, 'emp-1', 'owner-aaa'); employer(s, 'emp-2', 'owner-bbb', 'Beta Works');
    viewed(s, 'emp-1', 'ann', s.clock.t - DAY); viewed(s, 'emp-2', 'bob', s.clock.t - DAY);
    const block = (name, employerId) => s.call('POST', '/api/v1/me/blocks', { cookie: s.user(name), body: { employerId } });
    const shown = await block('ann', 'emp-1');
    assert.deepEqual([shown.status, shown.json], [200, { ok: true }]);
    assert.equal((await block('ann', 'emp-1')).status, 200, 'twice is fine');
    assert.equal(rows(s, 'SELECT * FROM employer_blocks').length, 1);
    const probe = await block('ann', 'emp-2'); const nothing = await block('ann', 'no-such-employer'); const odd = await block('ann', 42);
    assert.deepEqual([probe.status, probe.json], [404, nothing.json], 'an employer that exists but was never shown looks the same as one that does not exist');
    assert.deepEqual([odd.status, odd.json.error.code], [404, 'unknown_employer']);
    assert.equal(rows(s, 'SELECT * FROM employer_blocks').length, 1);
    assert.deepEqual([(await get(s, 'ann')).json.blockedEmployerIds, (await s.call('GET', '/api/v1/me/views', { cookie: s.user('ann') })).json.items[0].blocked], [['emp-1'], true]);
    assert.deepEqual((await get(s, 'bob')).json.blockedEmployerIds, [], 'another person is not affected');
    const off = await s.call('DELETE', '/api/v1/me/blocks/emp-1', { cookie: s.user('bob') });
    assert.equal(off.status, 200);
    assert.equal(rows(s, 'SELECT * FROM employer_blocks').length, 1, 'bob cannot lift ann’s block');
    assert.equal((await s.call('DELETE', '/api/v1/me/blocks/emp-1', { cookie: s.user('ann') })).status, 200);
    assert.equal((await s.call('DELETE', '/api/v1/me/blocks/emp-1', { cookie: s.user('ann') })).status, 200, 'undoing twice is fine');
    assert.equal(rows(s, 'SELECT * FROM employer_blocks').length, 0);
    assert.deepEqual(rows(s, "SELECT action FROM audit_log WHERE action LIKE 'block.%' ORDER BY seq").map((x) => x.action), ['block.created', 'block.removed']);
  } finally { s.close(); }
});
