// Cases the first retention and restore tests did not reach: results that went through a reviewer, and records made after a backup.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DAY } from './helpers/exam.js';
import { attempt, badgesOf, ready } from './helpers/credentials.js';
import { RETENTION_MS, pruneOld } from '../server/retention.js';
import { backup, restore } from '../server/backup.js';
import { decideContest, decideHold, openContest, replyToHold } from '../server/exam/engine.js';
import { fileLedger, readLedger } from '../server/lib/ledger.js';
import { deleteUser } from '../server/lib/auth.js';
import { revokeBadge } from '../server/credentials/badges.js';
import { createShare, revokeShare } from '../server/credentials/shares.js';
import { putVisibility } from '../server/credentials/visibility.js';
import { openDb } from '../server/lib/db.js';

const n = (s, table, where = '1') => s.app.db.prepare(`SELECT COUNT(*) n FROM ${table} WHERE ${where}`).get().n;
const user = (id) => ({ id, role: 'candidate' });
const REVIEWER = { id: 'rev', role: 'reviewer' };

test('results that were held, released, upheld or challenged are removed after 24 months, and open ones are not', async () => {
  const s = await ready();
  try {
    for (const [who, right, opts] of [['released', 10, { elapsedMs: 300 }], ['upheld', 10, { elapsedMs: 300 }], ['waiting', 10, { elapsedMs: 300 }], ['challenged', 2], ['arguing', 2]]) await attempt(s, s.user(who), right, opts);
    const of = (who) => s.app.db.prepare('SELECT id FROM attempts WHERE user_id = ?').get(who).id;
    const hold = (who) => s.app.db.prepare('SELECT id FROM holds WHERE attempt_id = ?').get(of(who)).id;
    replyToHold(s.ctx, user('released'), of('released'), 'I knew these.');
    decideHold(s.ctx, { holdId: hold('released'), reviewer: REVIEWER, decision: 'release', reason: 'Fine on review.' });
    decideHold(s.ctx, { holdId: hold('upheld'), reviewer: REVIEWER, decision: 'uphold', reason: 'Too fast to be read.' });
    openContest(s.ctx, user('challenged'), of('challenged'), 'Question two is wrong.');
    decideContest(s.ctx, { contestId: s.app.db.prepare('SELECT id FROM contests').get().id, reviewer: REVIEWER, outcome: 'upheld', reason: 'The question is right.' });
    openContest(s.ctx, user('arguing'), of('arguing'), 'Please look again.');
    const old = Date.now() - RETENTION_MS - 2 * DAY;
    s.app.db.prepare('UPDATE attempts SET issued_at = ?, final_at = CASE WHEN final_at IS NULL THEN NULL ELSE ? END').run(old, old);
    s.app.db.prepare('UPDATE badges SET issued_at = ?, expires_at = ?').run(old - DAY, old);
    s.clock.t = Date.now();
    const gone = pruneOld(s.ctx);
    assert.deepEqual(s.app.db.prepare('SELECT user_id FROM attempts ORDER BY user_id').all().map((r) => r.user_id), ['arguing', 'waiting']);
    assert.deepEqual([gone.attempts, gone.badges, n(s, 'holds'), n(s, 'contests')], [3, 1, 1, 1]);
  } finally { s.close(); }
});

test('a restore copes with accounts and records that did not exist yet when the backup was made', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sk-after-'));
  const s = await ready();
  try {
    const list = join(dir, 'w.jsonl');
    s.ctx.ledger = fileLedger(list, () => s.clock.t);
    const dbFile = join(dir, 'live.db');
    s.app.db.prepare('VACUUM INTO ?').run(dbFile);
    const key = Buffer.alloc(32, 3);
    const file = backup({ dbFile, outDir: join(dir, 'out'), key });
    s.user('late');
    await attempt(s, s.user('later'), 10);
    const badge = badgesOf(s)[0];
    const share = createShare(s.ctx, user('later'), { badgeIds: [badge.id], expiresInDays: 30 }, 'https://skillink.example');
    putVisibility(s.ctx, user('later'), { discoverable: true, shownBadgeIds: [badge.id] });
    s.app.db.prepare("INSERT INTO employers (id, owner_id, name, website, hiring_for, role_title, state, created_at, updated_at) VALUES ('emp', 'late', 'A', 'https://a.example', 'x', 'y', 'approved', 1, 1)").run();
    s.ctx.ledger.note('block', { user: 'later', employer: 'emp' });
    s.ctx.ledger.note('suspend', { employer: 'emp' });
    revokeShare(s.ctx, user('later'), share.id);
    revokeBadge(s.ctx, { badgeId: badge.id, actor: REVIEWER, reason: 'Shared answers.' });
    deleteUser(s.ctx, 'late');
    deleteUser(s.ctx, 'later');
    assert.ok(readLedger(list).length >= 6);
    restore({ backupFile: file, key, dataDir: join(dir, 'new'), entries: readLedger(list), now: () => s.clock.t });
    const db = openDb(join(dir, 'new', 'skillink.db'));
    try { assert.equal(db.prepare('SELECT COUNT(*) n FROM users WHERE id IN (?, ?)').get('late', 'later').n, 0); } finally { db.close(); }
  } finally { s.close(); rmSync(dir, { recursive: true, force: true }); }
});
