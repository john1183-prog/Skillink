import test from 'node:test';
import assert from 'node:assert/strict';
import { DAY } from './helpers/exam.js';
import { attempt, badgesOf, ready } from './helpers/credentials.js';
import { issueMissing } from '../server/credentials/badges.js';
import { RETENTION_MS, pruneOld } from '../server/retention.js';

const n = (s, table) => s.app.db.prepare(`SELECT COUNT(*) n FROM ${table}`).get().n;
// Ages rows relative to the machine's clock, which is what the insert-only triggers read.
const at = (s) => { s.clock.t = Date.now(); };
const OLD = () => Date.now() - RETENTION_MS - 2 * DAY;
const YOUNG = () => Date.now() - RETENTION_MS + 2 * DAY;

test('a result goes after 24 months, but not while its badge is kept, and no badge is made twice', async () => {
  const s = await ready();
  try {
    await attempt(s, s.user('pass'), 10);
    await attempt(s, s.user('fail'), 2);
    at(s);
    s.app.db.prepare('UPDATE attempts SET final_at = ?').run(OLD());
    assert.equal(pruneOld(s.ctx).attempts, 1, 'only the failed one: the other still has a badge');
    assert.equal(n(s, 'badges'), 1);
    assert.equal(n(s, 'attempt_items'), 10, 'the paper and answers went with the attempt');
    s.app.db.prepare('UPDATE badges SET issued_at = ?, expires_at = ?').run(OLD() - DAY, OLD());
    const gone = pruneOld(s.ctx);
    assert.deepEqual([gone.badges, gone.attempts, n(s, 'attempts'), n(s, 'answers')], [1, 1, 0, 0]);
    assert.equal(issueMissing(s.ctx), 0);
    assert.equal(badgesOf(s).length, 0);
  } finally { s.close(); }
});

test('nothing younger than 24 months and nothing waiting for a person is removed', async () => {
  const s = await ready();
  try {
    await attempt(s, s.user('fay'), 2);
    await attempt(s, s.user('hal'), 10, { elapsedMs: 300 });
    at(s);
    s.app.db.prepare("UPDATE attempts SET final_at = ? WHERE state = 'final'").run(YOUNG());
    s.app.db.prepare("UPDATE attempts SET issued_at = ? WHERE state = 'held'").run(OLD());
    s.app.db.prepare("INSERT INTO reports (id, state, kind, target_id, created_at) VALUES ('open', 'open', 'question', 'q', ?)").run(OLD());
    s.app.db.prepare("INSERT INTO reports (id, state, kind, target_id, decision, reason, created_at, decided_at) VALUES ('old', 'decided', 'question', 'q', 'keep', 'fine', ?, ?), ('new', 'decided', 'question', 'q', 'keep', 'fine', ?, ?)").run(OLD(), OLD(), OLD(), YOUNG());
    for (const t of [OLD(), YOUNG()]) s.app.db.prepare("INSERT INTO audit_log (at, actor_role, action, subject_type, subject_id) VALUES (?, 'system', 'x', 'y', 'z')").run(t);
    const before = n(s, 'audit_log');
    const gone = pruneOld(s.ctx);
    assert.deepEqual([gone.attempts, gone.reports, gone.auditLog, gone.badges, gone.badgeLog], [0, 1, 1, 0, 0]);
    assert.deepEqual([n(s, 'attempts'), n(s, 'reports'), n(s, 'audit_log')], [2, 2, before - 1]);
  } finally { s.close(); }
});

test('a replaced badge is kept while its replacement still points from it, however the dates fall', async () => {
  const s = await ready();
  try {
    const me = s.user('ann');
    await attempt(s, me, 10);
    s.clock.t += 40 * DAY;
    await attempt(s, me, 10);
    at(s);
    const [first, second] = badgesOf(s);
    assert.equal(first.superseded_by, second.id);
    const end = s.app.db.prepare('UPDATE badges SET issued_at = ?, expires_at = ? WHERE seq = ?');
    // The replacement ended long ago but the replaced one did not: the pointer must still resolve.
    end.run(OLD() - DAY, OLD(), second.seq);
    end.run(YOUNG() - DAY, YOUNG(), first.seq);
    assert.equal(pruneOld(s.ctx).badges, 0);
    end.run(OLD() - DAY, OLD(), first.seq);
    assert.equal(pruneOld(s.ctx).badges, 2);
  } finally { s.close(); }
});
