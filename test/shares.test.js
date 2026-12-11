import test from 'node:test';
import assert from 'node:assert/strict';
import { DAY } from './helpers/exam.js';
import { boot, seedBank } from './helpers/exam.js';
import { SKILL, attempt, badgeOf, ready } from './helpers/credentials.js';
import { SHARE_POLICY, openShare, pruneShares } from '../server/credentials/shares.js';
import { revokeBadge } from '../server/credentials/badges.js';

const make = (s, cookie, badgeIds, expiresInDays = 30) => s.call('POST', '/api/v1/shares', { cookie, body: { badgeIds, expiresInDays } });
const list = async (s, name) => (await s.call('GET', '/api/v1/shares', { cookie: s.user(name) })).json.items;
async function holder(s, name = 'ann', skill = SKILL) { await attempt(s, s.user(name), 10, { skill }); return badgeOf(s, name, skill); }

test('a link names no one: 22 random characters, a path with nothing personal in it, and every id different', async () => {
  const s = await ready();
  try {
    const b = await holder(s, 'zq81-ann');
    const ids = [];
    for (let i = 0; i < 15; i++) {
      const r = await make(s, s.user('zq81-ann'), [b.id], 1 + i);
      assert.equal(r.status, 201);
      assert.match(r.json.id, /^[A-Za-z0-9_-]{22}$/);
      assert.equal(r.json.url, `/p/${r.json.id}`);
      assert.ok(!r.text.includes('zq81') && !r.text.includes('example.com'), 'nothing about the person in the response or the address');
      assert.equal(r.json.expiresAt, s.clock.t + (1 + i) * DAY);
      ids.push(r.json.id);
    }
    assert.equal(new Set(ids).size, 15);
    assert.ok(new Set(ids.map((x) => x[0])).size > 3, 'not a counter');
    assert.ok(ids.every((x) => !x.includes(b.id.slice(0, 8))), 'not derived from the badge id');
  } finally { s.close(); }
});

test('with PUBLIC_URL set the link is a full address, built from the setting and never from the request', async () => {
  const s = await boot({ env: { PUBLIC_URL: 'https://skillink.example/' } });
  try {
    seedBank(s.app.db, SKILL, 40, { now: s.clock.t });
    const b = await holder(s);
    const r = await s.call('POST', '/api/v1/shares', { cookie: s.user('ann'), body: { badgeIds: [b.id], expiresInDays: 7 }, });
    assert.equal(r.json.url, `https://skillink.example/p/${r.json.id}`);
    const res = await fetch(s.base + '/api/v1/shares', { method: 'POST', headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', host: 'evil.example', 'x-forwarded-host': 'evil.example', cookie: s.user('ann') }, body: JSON.stringify({ badgeIds: [b.id], expiresInDays: 7 }) });
    assert.ok(!(await res.text()).includes('evil.example'));
  } finally { s.close(); }
});

test('what can be shared: only the caller’s own current badges, for 1 to 90 whole days', async () => {
  const s = await ready(SKILL, 'sql-basics');
  try {
    const b = await holder(s, 'ann'); const other = await holder(s, 'bob');
    const ann = () => s.user('ann');
    const code = async (body) => (await s.call('POST', '/api/v1/shares', { cookie: ann(), body })).json.error?.code ?? 'ok';
    assert.equal(await code({}), 'no_badges');
    assert.equal(await code({ badgeIds: [], expiresInDays: 7 }), 'no_badges');
    assert.equal(await code({ badgeIds: b.id, expiresInDays: 7 }), 'no_badges');
    assert.equal(await code({ badgeIds: [5], expiresInDays: 7 }), 'no_badges');
    assert.equal(await code({ badgeIds: [...Array(SHARE_POLICY.maxBadges + 1)].map((_, i) => `id${i}`), expiresInDays: 7 }), 'no_badges');
    for (const bad of [0, 91, 1.5, -3, '7', null, undefined, NaN]) assert.equal(await code({ badgeIds: [b.id], expiresInDays: bad }), 'bad_expiry', String(bad));
    for (const good of [1, 90]) assert.equal(await code({ badgeIds: [b.id], expiresInDays: good }), 'ok');
    // Someone else's badge and a made-up one get exactly the same answer, so ids cannot be probed.
    const theirs = await make(s, ann(), [other.id]); const made = await make(s, ann(), ['A'.repeat(22)]);
    assert.deepEqual([theirs.status, theirs.json], [400, made.json]);
    assert.equal((await make(s, ann(), [b.id, other.id])).json.error.code, 'no_badges', 'one foreign badge spoils the whole request');
    // A revoked badge, a superseded badge and an expired badge are not shared.
    const bob = () => s.user('bob');
    revokeBadge(s.ctx, { badgeId: other.id, actor: { id: 'rev1', role: 'reviewer' }, reason: 'Confirmed answer sharing.' });
    assert.equal((await make(s, bob(), [other.id])).json.error.code, 'no_badges');
    await attempt(s, ann(), 10); const renewed = badgeOf(s, 'ann');
    assert.equal((await make(s, ann(), [b.id])).json.error.code, 'no_badges', 'the old badge is superseded');
    assert.equal((await make(s, ann(), [renewed.id])).status, 201);
    s.clock.t = renewed.expires_at + 1;
    assert.equal((await make(s, s.user('ann'), [renewed.id])).json.error.code, 'no_badges', 'expired');
    // Roles: a guest and a recruiter cannot make links.
    assert.equal((await s.call('POST', '/api/v1/shares', { body: { badgeIds: [b.id], expiresInDays: 7 } })).status, 401);
    assert.equal((await s.call('POST', '/api/v1/shares', { cookie: s.user('rec1', 'recruiter'), body: { badgeIds: [b.id], expiresInDays: 7 } })).status, 403);
  } finally { s.close(); }
});

test('the list shows newest first with a status and a count of opens, never who opened', async () => {
  const s = await ready();
  try {
    const b = await holder(s);
    const first = (await make(s, s.user('ann'), [b.id], 7)).json;
    s.clock.t += 1000;
    const second = (await make(s, s.user('ann'), [b.id], 30)).json;
    let items = await list(s, 'ann');
    assert.deepEqual(items.map((i) => i.id), [second.id, first.id]);
    assert.deepEqual(items.map((i) => [i.status, i.opens, 'lastOpenAt' in i]), [['active', 0, false], ['active', 0, false]]);
    assert.deepEqual(items[1].badgeIds, [b.id]);
    openShare(s.ctx, first.id); s.clock.t += 5000; openShare(s.ctx, first.id);
    items = await list(s, 'ann');
    const f = items.find((i) => i.id === first.id);
    assert.deepEqual([f.opens, f.lastOpenAt], [2, s.clock.t]);
    assert.deepEqual(Object.keys(s.app.db.prepare('SELECT * FROM link_opens').get()), ['link_id', 'at'], 'an open records a time and nothing else');
    s.clock.t += 8 * DAY;
    items = await list(s, 'ann');
    assert.deepEqual(items.map((i) => i.status), ['active', 'expired']);
    assert.deepEqual(await list(s, 'nobody'), [], 'another person sees none of these');
  } finally { s.close(); }
});

test('revoking is one call, takes effect at once, can be repeated, and only the owner can do it', async () => {
  const s = await ready();
  try {
    const b = await holder(s);
    const link = (await make(s, s.user('ann'), [b.id])).json;
    assert.ok(openShare(s.ctx, link.id));
    const bob = s.user('bob');
    const stranger = await s.call('DELETE', `/api/v1/shares/${link.id}`, { cookie: bob });
    const nothing = await s.call('DELETE', '/api/v1/shares/' + 'A'.repeat(22), { cookie: bob });
    assert.deepEqual([stranger.status, stranger.json], [404, nothing.json], 'no sign that the link exists');
    assert.ok(openShare(s.ctx, link.id), 'still live');
    assert.equal((await s.call('DELETE', `/api/v1/shares/${link.id}`)).status, 401);
    const gone = await s.call('DELETE', `/api/v1/shares/${link.id}`, { cookie: s.user('ann') });
    assert.deepEqual([gone.status, gone.json], [200, { ok: true }]);
    assert.equal(openShare(s.ctx, link.id), null, 'the very next open fails');
    assert.equal((await s.call('DELETE', `/api/v1/shares/${link.id}`, { cookie: s.user('ann') })).status, 200);
    assert.equal(s.app.db.prepare("SELECT COUNT(*) n FROM audit_log WHERE action = 'share.revoked'").get().n, 1, 'one row, however many taps');
    assert.deepEqual((await list(s, 'ann')).map((i) => i.status), ['revoked']);
  } finally { s.close(); }
});

test('an unknown, malformed, expired or revoked link gives one answer, so nothing can tell them apart; a live one counts an open', async () => {
  const s = await ready(SKILL, 'sql-basics');
  try {
    const py = await holder(s, 'ann', SKILL); const sql = await holder(s, 'ann', 'sql-basics');
    const ann = () => s.user('ann');
    const live = (await make(s, ann(), [py.id], 10)).json;
    const gone = (await make(s, ann(), [py.id], 10)).json;
    const short = (await make(s, ann(), [py.id], 1)).json;
    await s.call('DELETE', `/api/v1/shares/${gone.id}`, { cookie: ann() });
    const out = openShare(s.ctx, live.id);
    assert.deepEqual(out.badges.map((b) => b.id), [py.id], 'only the badges chosen for this link, not the other one the person holds');
    assert.ok(!JSON.stringify(out).includes(sql.id));
    assert.equal(s.app.db.prepare('SELECT COUNT(*) n FROM link_opens').get().n, 1);
    assert.equal(openShare(s.ctx, live.id, { count: false }).expiresAt, live.expiresAt);
    assert.equal(s.app.db.prepare('SELECT COUNT(*) n FROM link_opens').get().n, 1, 'a look that is not an open is not counted');
    s.clock.t = short.expiresAt - 1;
    assert.ok(openShare(s.ctx, short.id), 'the last millisecond');
    s.clock.t = short.expiresAt;
    const before = s.app.db.prepare('SELECT COUNT(*) n FROM link_opens').get().n;
    const answers = [openShare(s.ctx, short.id), openShare(s.ctx, gone.id), openShare(s.ctx, 'A'.repeat(22)), openShare(s.ctx, 'short'), openShare(s.ctx, '../../etc/passwd'), openShare(s.ctx, undefined), openShare(s.ctx, 5)];
    assert.deepEqual(answers, answers.map(() => null));
    assert.equal(s.app.db.prepare('SELECT COUNT(*) n FROM link_opens').get().n, before, 'nothing that failed was counted');
    // A badge revoked after the link was made is still shown to the page, as revoked, so the page can say so.
    revokeBadge(s.ctx, { badgeId: py.id, actor: { id: 'rev1', role: 'reviewer' }, reason: 'Confirmed answer sharing.' });
    assert.equal(openShare(s.ctx, live.id).badges[0].revoked_at !== null, true);
  } finally { s.close(); }
});

test('at most 20 links are open at once; revoking or expiring one makes room', async () => {
  const s = await ready();
  try {
    const b = await holder(s);
    const ids = [];
    for (let i = 0; i < SHARE_POLICY.maxActive; i++) ids.push((await make(s, s.user('ann'), [b.id], 2)).json.id);
    const over = await make(s, s.user('ann'), [b.id]);
    assert.deepEqual([over.status, over.json.error.code], [409, 'too_many_links']);
    await s.call('DELETE', `/api/v1/shares/${ids[0]}`, { cookie: s.user('ann') });
    assert.equal((await make(s, s.user('ann'), [b.id], 90)).status, 201);
    assert.equal((await make(s, s.user('ann'), [b.id])).status, 409);
    s.clock.t += 3 * DAY;
    assert.equal((await make(s, s.user('ann'), [b.id])).status, 201, 'expired links no longer count');
  } finally { s.close(); }
});

test('a link and its open times are removed 30 days after it expires, and not before', async () => {
  const s = await ready();
  try {
    const b = await holder(s);
    const link = (await make(s, s.user('ann'), [b.id], 1)).json;
    const keep = (await make(s, s.user('ann'), [b.id], 90)).json;
    openShare(s.ctx, link.id);
    s.clock.t = link.expiresAt + 29 * DAY;
    assert.equal(pruneShares(s.ctx), 0);
    s.clock.t = link.expiresAt + 30 * DAY + 1;
    assert.equal(pruneShares(s.ctx), 1);
    assert.deepEqual([s.app.db.prepare('SELECT COUNT(*) n FROM share_links').get().n, s.app.db.prepare('SELECT COUNT(*) n FROM link_opens').get().n], [1, 0]);
    assert.ok(s.app.db.prepare('SELECT 1 FROM share_links WHERE id = ?').get(keep.id));
  } finally { s.close(); }
});
