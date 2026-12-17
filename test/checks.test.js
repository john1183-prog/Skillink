import test from 'node:test';
import assert from 'node:assert/strict';
import { ready, attempt, badgeOf, staff, SKILL } from './helpers/credentials.js';
import { revokeBadge } from '../server/credentials/badges.js';
import { pruneChecks, CHECK_LIMITS } from '../server/checks.js';

// Chat 11: a recruiter checks a passport. What they are shown comes from the same checks as the public page (server/pages/standing.js).
const DAY = 86_400_000;
const rows = (s, sql, ...p) => s.app.db.prepare(sql).all(...p);
const check = (s, who, input) => s.call('POST', '/api/v1/employer/checks', { cookie: s.user(who, 'recruiter'), body: { input } });
const recent = (s, who, q = '') => s.call('GET', `/api/v1/employer/checks${q}`, { cookie: s.user(who, 'recruiter') });
async function world() {
  const s = await ready();
  s.user('ann'); s.app.db.prepare('UPDATE users SET profile = ? WHERE id = ?').run(JSON.stringify({ name: 'Ada Obi' }), 'ann');
  await attempt(s, s.user('ann'), 10);
  const badge = badgeOf(s, 'ann');
  const made = await s.call('POST', '/api/v1/shares', { cookie: s.user('ann'), body: { badgeIds: [badge.id], expiresInDays: 30 } });
  return { s, badge, share: made.json.id, url: `https://skillink.example/p/${made.json.id}` };
}

test('only a recruiter can check a passport or read the list', async () => {
  const { s } = await world();
  try {
    for (const [method, path, body] of [['POST', '/api/v1/employer/checks', { input: 'x' }], ['GET', '/api/v1/employer/checks']]) {
      const guest = await s.call(method, path, { body });
      assert.deepEqual([guest.status, guest.json.error.code], [401, 'unauthorized']);
      for (const role of ['candidate', 'reviewer', 'admin']) {
        const r = await s.call(method, path, { cookie: s.user(`${role}-x`, role), body });
        assert.deepEqual([r.status, r.json.error.code], [403, 'forbidden_role'], `${method} as ${role}`);
      }
    }
  } finally { s.close(); }
});

test('a share link, in a link or as the bare id, shows the passport as the public page does, counts one opening, and is logged', async () => {
  const { s, share, url, badge } = await world();
  try {
    for (const input of [url, share, `  ${url}/  `, `${url}?qr`]) {
      const r = await check(s, 'rec1', input);
      assert.equal(r.status, 200, `${input}: ${r.text}`);
      const p = r.json.passport;
      assert.deepEqual([p.via, p.name, p.verdict], ['link', 'Ada Obi', '1 skill verified']);
      assert.deepEqual([p.badges[0].skillId, p.badges[0].state, p.badges[0].word, p.badges[0].expiresAt], [SKILL, 'valid', 'Verified', badge.expires_at]);
      assert.match(p.badges[0].how, /\u00b7/);
      assert.match(p.badges[0].detail, /^Valid until \d{1,2} \w{3} \d{4}$/, 'the same sentence the public page prints');
      assert.ok(p.notes.some((n) => /not supervised/.test(n)), 'the honest limit is passed on');
    }
    assert.equal(rows(s, 'SELECT * FROM link_opens').length, 4, 'every check counts as an opening, never by whom');
    assert.equal(rows(s, 'SELECT * FROM recruiter_checks').length, 4);
    const text = (await check(s, 'rec1', url)).text;
    assert.ok(!/ann@|user_id|userId|candidate_id/.test(text), 'no address and no id of the person');
  } finally { s.close(); }
});

test('a badge link, badge id or signed code shows that one badge, and hides the name once it is revoked', async () => {
  const { s, badge } = await world();
  try {
    for (const input of [`https://skillink.example/b/${badge.id}`, badge.id, badge.jws, `https://skillink.example/verify?code=${badge.jws}`]) {
      const r = await check(s, 'rec1', input);
      assert.equal(r.status, 200, input.slice(0, 50));
      assert.deepEqual([r.json.passport.via, r.json.passport.name, r.json.passport.verdict], ['badge', 'Ada Obi', 'Python basics: Verified']);
    }
    const bad = badge.jws.slice(0, -4) + (badge.jws.endsWith('AAAA') ? 'BBBB' : 'AAAA');
    assert.equal((await check(s, 'rec1', bad)).json.error.code, 'link_unavailable', 'a code that was changed is refused');
    revokeBadge(s.ctx, { badgeId: badge.id, actor: staff, reason: 'Confirmed answer sharing.' });
    const gone = (await check(s, 'rec1', badge.id)).json.passport;
    assert.deepEqual([gone.name, gone.verdict, gone.badges[0].state], [null, 'Python basics: Revoked', 'revoked']);
    assert.equal(gone.badges[0].word, 'Revoked');
    assert.equal(gone.badges[0].detail, 'Skillink has withdrawn this badge. It no longer counts.');
  } finally { s.close(); }
});

test('an unknown, dead, malformed or made-up input all get the same answer and leave nothing behind', async () => {
  const { s, share, badge } = await world();
  try {
    s.clock.t += 31 * DAY; // the 30 day link has ended
    const same = await check(s, 'rec1', 'https://skillink.example/p/nonexistentnonexistent');
    for (const input of [share, 'https://skillink.example/p/' + share, 'not a link', '', '   ', 'x'.repeat(2200), 'https://skillink.example/other', 'https://skillink.example/p/short', 'a.b.c', 'a'.repeat(22), 42, null, { x: 1 }]) {
      const r = await check(s, 'rec1', input);
      assert.equal(r.status, 404, String(input).slice(0, 40));
      assert.deepEqual(r.json, same.json, `${String(input).slice(0, 40)} must look like every other dead link`);
    }
    assert.equal(same.json.error.code, 'link_unavailable');
    assert.equal(rows(s, 'SELECT * FROM recruiter_checks').length, 0, 'a failed check is not kept');
    assert.equal(rows(s, 'SELECT * FROM link_opens').length, 0);
    assert.ok(badge.id);
  } finally { s.close(); }
});

test('recent checks: newest first, the name is read now, paged, and only your own', async () => {
  const { s, url } = await world();
  try {
    await check(s, 'rec1', url); s.clock.t += 1000; await check(s, 'rec1', url); await check(s, 'rec2', url);
    const r = await recent(s, 'rec1');
    assert.equal(r.status, 200);
    assert.equal(r.json.items.length, 2);
    assert.deepEqual(r.json.items.map((i) => [i.candidateName, i.badgeCount]), [['Ada Obi', 1], ['Ada Obi', 1]]);
    assert.ok(r.json.items[0].at > r.json.items[1].at, 'newest first');
    assert.equal((await recent(s, 'rec2')).json.items.length, 1);
    s.app.db.prepare('UPDATE users SET profile = ? WHERE id = ?').run(JSON.stringify({ name: 'Ada Eze' }), 'ann');
    assert.equal((await recent(s, 'rec1')).json.items[0].candidateName, 'Ada Eze', 'a changed name is never stale');
    const ins = s.app.db.prepare("INSERT INTO recruiter_checks (recruiter_id, candidate_id, badge_count, at) VALUES ((SELECT id FROM users WHERE email = 'rec3@example.com'), 'ann', 0, ?)");
    s.user('rec3', 'recruiter'); for (let i = 0; i < 25; i++) ins.run(1000 + i);
    const p1 = (await recent(s, 'rec3')).json; assert.equal(p1.items.length, CHECK_LIMITS.page); assert.ok(p1.next);
    const p2 = (await recent(s, 'rec3', `?cursor=${p1.next}`)).json; assert.equal(p2.items.length, 5); assert.equal(p2.next, null);
    assert.equal(new Set([...p1.items, ...p2.items].map((i) => i.at)).size, 25, 'no row twice, none missed');
    assert.equal((await recent(s, 'rec3', '?cursor=abc')).json.error.code, 'bad_cursor');
  } finally { s.close(); }
});

test('sixty attempts an hour, failures included, and reading is never limited', async () => {
  const { s, url } = await world();
  try {
    let last;
    for (let i = 0; i < CHECK_LIMITS.perHour; i++) last = await check(s, 'rec1', i % 2 ? url : `https://skillink.example/p/${'z'.repeat(22)}`);
    assert.ok([200, 404].includes(last.status));
    const over = await check(s, 'rec1', url);
    assert.deepEqual([over.status, over.json.error.code], [429, 'too_many_checks']);
    assert.equal((await check(s, 'rec2', url)).status, 200, 'another recruiter is not affected');
    assert.equal((await recent(s, 'rec1')).status, 200);
  } finally { s.close(); }
});

test('the list goes when either account goes, old rows are swept after 12 months, and the export holds only your own', async () => {
  const { s, url } = await world();
  try {
    await check(s, 'rec1', url); await check(s, 'rec2', url);
    const ex = (await s.call('GET', '/api/v1/me/export', { cookie: s.user('rec1', 'recruiter') })).json;
    assert.deepEqual(ex.checks.map((c) => Object.keys(c).sort()), [['at', 'badgeCount']]);
    assert.equal(rows(s, 'SELECT * FROM recruiter_checks').length, 2);
    s.app.db.prepare('UPDATE recruiter_checks SET at = ? WHERE recruiter_id = (SELECT id FROM users WHERE email = ?)').run(s.clock.t - 366 * DAY, 'rec2@example.com');
    pruneChecks(s.ctx);
    assert.equal(rows(s, 'SELECT * FROM recruiter_checks').length, 1, 'older than 12 months is swept');
    s.app.db.prepare("DELETE FROM users WHERE id = 'ann'").run();
    assert.equal(rows(s, 'SELECT * FROM recruiter_checks').length, 0, 'the person deleted their account');
    await check(s, 'rec3', 'a'.repeat(22));
    s.user('ann2'); assert.equal(rows(s, 'SELECT * FROM recruiter_checks').length, 0);
  } finally { s.close(); }
});
