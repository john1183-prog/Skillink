// Encrypted backups and restoring them (E137; docs/security/backups.md). AES-256-GCM, so a changed file does not open.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, basename } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { logBadge } from './credentials/log.js';
import { markCompromised } from './credentials/keys.js';
import { deleteUser } from './lib/auth.js';
import { openDb } from './lib/db.js';

const MAGIC = Buffer.from('SKB1');
export const KEEP_DAYS = 35;
// Badge numbers skipped after a restore, far more than can be issued between two daily backups.
export const BADGE_GAP = 10_000;

export function parseKey(text) {
  const key = Buffer.from(String(text ?? ''), 'base64');
  if (key.length !== 32) throw new Error('BACKUP_KEY must be 32 random bytes in base64.');
  return key;
}
export function seal(data, key) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([c.update(data), c.final()]);
  return Buffer.concat([MAGIC, iv, c.getAuthTag(), body]);
}
export function open(sealed, key) {
  if (!sealed.subarray(0, 4).equals(MAGIC)) throw new Error('This is not a Skillink backup.');
  const d = createDecipheriv('aes-256-gcm', key, sealed.subarray(4, 16));
  d.setAuthTag(sealed.subarray(16, 32));
  try { return Buffer.concat([d.update(sealed.subarray(32)), d.final()]); }
  catch { throw new Error('The backup does not open: wrong key, or the file was changed.'); }
}

const sound = (db) => {
  const r = db.prepare('PRAGMA integrity_check').get().integrity_check;
  if (r !== 'ok' || db.prepare('PRAGMA foreign_key_check').all().length) throw new Error('The database failed its integrity check.');
};

// Safe while the server runs: VACUUM INTO writes one consistent copy. Old backups in the folder are removed.
export function backup({ dbFile, outDir, key, now = Date.now }) {
  if (!existsSync(dbFile)) throw new Error('There is no database to back up.');
  mkdirSync(outDir, { recursive: true });
  const t = now();
  const file = join(outDir, `skillink-${new Date(t).toISOString().replace(/[:.]/g, '-')}.db.enc`);
  const plain = `${file}.tmp`;
  try {
    const db = new DatabaseSync(dbFile);
    try { db.exec('PRAGMA busy_timeout = 5000'); db.prepare('VACUUM INTO ?').run(plain); } finally { db.close(); }
    const copy = new DatabaseSync(plain);
    try { sound(copy); } finally { copy.close(); }
    writeFileSync(file, seal(readFileSync(plain), key), { mode: 0o600, flush: true });
  } finally { rmSync(plain, { force: true }); }
  for (const name of readdirSync(outDir)) {
    const old = join(outDir, name);
    if (/^skillink-.*\.db\.enc$/.test(name) && statSync(old).mtimeMs < t - KEEP_DAYS * 86_400_000) rmSync(old);
  }
  return file;
}

// Everything withdrawn after the backup is withdrawn again. Entries already true in the backup change nothing.
// `made` is when the backup was taken, read from its name. An entry clearly older than that is already in the copy, which
// matters for the two that would undo something newer. With no readable name every entry is applied.
function replay(ctx, entries, made) {
  const { db } = ctx;
  const inBackup = (e) => e.at < made - 60_000;
  const run = (sql, ...args) => Number(db.prepare(sql).run(...args).changes);
  for (const e of entries) {
    if (e.kind === 'account') deleteUser(ctx, e.user);
    else if (e.kind === 'badge') {
      const b = db.prepare('SELECT seq FROM badges WHERE id = ? AND revoked_at IS NULL').get(e.badge);
      if (b) {
        run("UPDATE badges SET revoked_at = ?, revoke_reason = 'Withdrawn by Skillink.' WHERE seq = ?", e.at, b.seq);
        logBadge(ctx, { badgeSeq: b.seq, badgeId: e.badge, event: 'revoked', actorRole: 'system', reason: 'restore' });
      }
    } else if (e.kind === 'school') { if (!inBackup(e)) run('UPDATE users SET school_email = NULL WHERE id = ?', e.user); }
    else if (e.kind === 'share') run('UPDATE share_links SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL', e.at, e.share);
    else if (e.kind === 'visibility') run('UPDATE candidate_visibility SET discoverable = ?, shown_badge_ids = ? WHERE user_id = ?', e.discoverable ? 1 : 0, JSON.stringify(e.shown), e.user);
    else if (e.kind === 'block') run('INSERT OR IGNORE INTO employer_blocks (candidate_id, employer_id, at) SELECT u.id, m.id, ? FROM users u, employers m WHERE u.id = ? AND m.id = ?', e.at, e.user, e.employer);
    else if (e.kind === 'suspend') run("UPDATE employers SET state = 'suspended', reason = 'Suspended by Skillink.', updated_at = ? WHERE id = ? AND state = 'approved'", e.at, e.employer);
    // A password changed since the backup would come back with it, so it is cleared: they sign in by emailed code.
    else if (e.kind === 'password') { if (!inBackup(e)) run('UPDATE users SET password_hash = NULL WHERE id = ?', e.user); }
    else if (e.kind === 'job') run('UPDATE jobs SET expires_at = MAX(listed_at + 1, ?) WHERE id = ? AND expires_at > ?', e.at, e.job, e.at);
    else if (e.kind === 'key') {
      if (db.prepare('SELECT 1 FROM signing_keys WHERE key_id = ? AND compromised_at IS NULL').get(e.key)) markCompromised(ctx, e.key);
    } else throw new Error(`The withdrawal list has an entry this version does not know: ${e.kind}`);
  }
}

// Writes a new database into dataDir. It never overwrites one. The server must be stopped.
export function restore({ backupFile, key, dataDir, entries, now = Date.now }) {
  const target = join(dataDir, 'skillink.db');
  if (existsSync(target)) throw new Error(`${target} exists. Move it away first: a restore never overwrites a database.`);
  mkdirSync(dataDir, { recursive: true });
  const work = `${target}.restoring`;
  const clean = () => { for (const s of ['', '-wal', '-shm']) rmSync(work + s, { force: true }); };
  clean();
  try {
    writeFileSync(work, open(readFileSync(backupFile), key), { mode: 0o600 });
    const db = openDb(work);
    try {
      const ctx = { db, now };
      sound(db);
      const made = Date.parse(basename(backupFile).replace(/^skillink-(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)-(\d{3}Z)\.db\.enc$/, '$1T$2:$3:$4.$5'));
      replay(ctx, entries, made);
      // Sessions and codes ended after the backup would come back, so all of them end.
      db.exec('DELETE FROM sessions; DELETE FROM login_codes; DELETE FROM staff_codes; DELETE FROM school_codes');
      // Badges made after the backup are lost with their records. Their numbers are never used again, and copies of them
      // read as withdrawn rather than as valid or as someone else's badge.
      const last = db.prepare("SELECT COALESCE((SELECT seq FROM sqlite_sequence WHERE name = 'badges'), 0) AS n").get().n;
      db.exec('BEGIN IMMEDIATE');
      for (let seq = last + 1; seq <= last + BADGE_GAP; seq++) logBadge(ctx, { badgeSeq: seq, badgeId: 'lost', event: 'revoked', actorRole: 'system', reason: 'restore' });
      if (!db.prepare("UPDATE sqlite_sequence SET seq = ? WHERE name = 'badges'").run(last + BADGE_GAP).changes) db.prepare("INSERT INTO sqlite_sequence (name, seq) VALUES ('badges', ?)").run(last + BADGE_GAP);
      db.exec('COMMIT');
      sound(db);
      db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    } finally { db.close(); }
    renameSync(work, target);
  } finally { clean(); }
  return { file: target, replayed: entries.length };
}
