import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { attempt, badgesOf, ready } from './helpers/credentials.js';
import { boot } from './helpers/exam.js';
import { createApp } from '../server/app.js';
import { loadConfig } from '../server/lib/config.js';
import { backup, parseKey, restore } from '../server/backup.js';
import { revokeBadge, statusList } from '../server/credentials/badges.js';
import { keySet, markCompromised } from '../server/credentials/keys.js';
import { createShare, revokeShare } from '../server/credentials/shares.js';
import { putVisibility } from '../server/credentials/visibility.js';
import { deleteUser } from '../server/lib/auth.js';
import { fileLedger, note, readLedger } from '../server/lib/ledger.js';
import { openDb } from '../server/lib/db.js';
import { verifyBadge } from '../server/lib/jws.js';

const KEY = parseKey(Buffer.alloc(32, 7).toString('base64'));

test('a restored backup does not undo a deletion, a withdrawal or a compromised key', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sk-bak-'));
  const s = await ready();
  const dbFile = join(dir, 'live.db');
  const list = join(dir, 'withdrawals.jsonl');
  try {
    s.ctx.ledger = fileLedger(list, () => s.clock.t);
    for (const who of ['ann', 'bob', 'cat']) await attempt(s, s.user(who), 10);
    const [ann, bob, cat] = badgesOf(s);
    const me = { id: 'bob', role: 'candidate' };
    const share = createShare(s.ctx, me, { badgeIds: [bob.id], expiresInDays: 30 }, 'https://skillink.example');
    putVisibility(s.ctx, me, { discoverable: true, shownBadgeIds: [bob.id] });
    s.app.db.prepare('VACUUM INTO ?').run(dbFile);
    const file = backup({ dbFile, outDir: join(dir, 'out'), key: KEY, now: () => s.clock.t });
    assert.ok(!readFileSync(file).includes('example.com'), 'encrypted');

    // After the backup.
    deleteUser(s.ctx, 'ann');
    revokeShare(s.ctx, me, share.id);
    putVisibility(s.ctx, me, { discoverable: false, shownBadgeIds: [] });
    revokeBadge(s.ctx, { badgeId: cat.id, actor: { id: 'rev1', role: 'admin' }, reason: 'Shared answers.' });
    await attempt(s, s.user('dee'), 10);
    const lost = badgesOf(s).at(-1);

    const dataDir = join(dir, 'new');
    restore({ backupFile: file, key: KEY, dataDir, entries: readLedger(list), now: () => s.clock.t });
    assert.throws(() => restore({ backupFile: file, key: KEY, dataDir, entries: [] }), /never overwrites/);
    const db = openDb(join(dataDir, 'skillink.db'));
    try {
      const one = (sql, ...a) => db.prepare(sql).get(...a);
      assert.equal(one("SELECT 1 x FROM users WHERE id = 'ann'"), undefined);
      assert.ok(one('SELECT revoked_at FROM badges WHERE id = ?', cat.id).revoked_at);
      assert.ok(one('SELECT revoked_at FROM share_links WHERE id = ?', share.id).revoked_at);
      assert.equal(one("SELECT discoverable FROM candidate_visibility WHERE user_id = 'bob'").discoverable, 0);
      assert.equal(one('SELECT COUNT(*) n FROM sessions').n, 0);
      const ctx = { ...s.ctx, db, statusCache: null, ledger: null };
      const verdict = (b) => { const r = verifyBadge(b.jws, keySet(ctx), { now: s.clock.t, statusList: statusList(ctx).token }); return r.ok ? 'ok' : r.reason; };
      assert.deepEqual([ann, bob, cat, lost].map(verdict), ['revoked', 'ok', 'revoked', 'revoked']);
    } finally { db.close(); }
  } finally { s.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('a leaked key stays untrusted after a restore', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sk-bak-'));
  const s = await boot();
  try {
    const list = join(dir, 'withdrawals.jsonl');
    s.ctx.ledger = fileLedger(list, () => s.clock.t);
    const dbFile = join(dir, 'live.db');
    s.app.db.prepare('VACUUM INTO ?').run(dbFile);
    const file = backup({ dbFile, outDir: join(dir, 'out'), key: KEY });
    markCompromised(s.ctx, s.ctx.signer.keyId);
    restore({ backupFile: file, key: KEY, dataDir: join(dir, 'new'), entries: readLedger(list) });
    const db = openDb(join(dir, 'new', 'skillink.db'));
    try { assert.equal(keySet({ db }).size, 0); } finally { db.close(); }
  } finally { s.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('a wrong key or a changed file does not open, and old list entries are dropped', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sk-bak-'));
  try {
    const dbFile = join(dir, 'live.db');
    openDb(dbFile).close();
    const file = backup({ dbFile, outDir: join(dir, 'out'), key: KEY });
    const into = { backupFile: file, dataDir: join(dir, 'new'), entries: [] };
    assert.throws(() => restore({ ...into, key: Buffer.alloc(32, 8) }), /does not open/);
    const bytes = readFileSync(file);
    bytes[bytes.length - 1] ^= 1;
    writeFileSync(file, bytes);
    assert.throws(() => restore({ ...into, key: KEY }), /does not open/);
    assert.throws(() => parseKey('short'), /32 random bytes/);
    let t = 0;
    const list = join(dir, 'w.jsonl');
    const ledger = fileLedger(list, () => t);
    note({ ledger }, 'account', { user: 'a' });
    t = 41 * 86_400_000;
    note({ ledger }, 'account', { user: 'b' });
    writeFileSync(list, `${readFileSync(list, 'utf8')}{"cut`);
    ledger.prune();
    assert.deepEqual(readLedger(list).map((e) => e.user), ['b']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the running server writes its own list beside the database', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sk-bak-'));
  try {
    const app = createApp(loadConfig({ NODE_ENV: 'test', MAIL_DRIVER: 'memory', SERVER_SECRET: 's'.repeat(40), DATA_DIR: dir }));
    app.db.prepare("INSERT INTO users (id, email, created_at, last_seen_at) VALUES ('u1', 'u1@example.com', 1, 1)").run();
    deleteUser(app.ctx, 'u1');
    app.close();
    assert.deepEqual(readLedger(join(dir, 'withdrawals.jsonl')).map((e) => [e.kind, e.user]), [['account', 'u1']]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
