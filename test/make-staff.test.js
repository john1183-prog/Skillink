import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { verifyPassword, passwordProblem } from '../server/lib/auth.js';

// Staff accounts are made by this script, never through a door (E19).
const run = (dir, ...args) => spawnSync(process.execPath, ['scripts/make-staff.js', ...args], { env: { ...process.env, DATA_DIR: dir, NODE_NO_WARNINGS: '1' }, encoding: 'utf8' });
const open = (dir) => new DatabaseSync(join(dir, 'skillink.db'));

test('make-staff creates a reviewer or admin with a strong generated password, printed once', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'skillink-staff-'));
  try {
    const r = run(dir, 'Lead@Example.com', 'admin');
    assert.equal(r.status, 0, r.stderr);
    const password = r.stdout.match(/^Password: (\S+)$/m)[1];
    assert.equal(passwordProblem(password, 'lead@example.com'), null);
    const db = open(dir);
    const row = db.prepare('SELECT * FROM users').get();
    assert.equal(row.email, 'lead@example.com');
    assert.equal(row.role, 'admin');
    assert.equal(await verifyPassword(row.password_hash, password), true);
    assert.equal(r.stdout.includes(row.password_hash), false);
    db.close();
    // A second run for the same email refuses and changes nothing.
    const again = run(dir, 'lead@example.com', 'admin');
    assert.notEqual(again.status, 0);
    assert.equal(again.stdout.includes('Password:'), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('make-staff refuses other roles and bad emails; --reset sets a new password and signs the person out everywhere', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'skillink-staff-'));
  try {
    assert.notEqual(run(dir, 'a@example.com', 'candidate').status, 0);
    assert.notEqual(run(dir, 'not-an-email', 'reviewer').status, 0);
    const first = run(dir, 'rev@example.com', 'reviewer').stdout.match(/^Password: (\S+)$/m)[1];
    let db = open(dir);
    const id = db.prepare('SELECT id FROM users').get().id;
    db.prepare("INSERT INTO sessions (id, user_id, created_at, last_seen_at, expires_at, via) VALUES ('s', ?, 1, 1, 9e15, 'staff')").run(id);
    db.close();
    const r = run(dir, 'rev@example.com', 'reviewer', '--reset');
    assert.equal(r.status, 0, r.stderr);
    const second = r.stdout.match(/^Password: (\S+)$/m)[1];
    assert.notEqual(first, second);
    db = open(dir);
    const row = db.prepare('SELECT * FROM users').get();
    assert.equal(await verifyPassword(row.password_hash, second), true);
    assert.equal(await verifyPassword(row.password_hash, first), false);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n, 0);
    db.close();
    // --reset never turns an ordinary account into staff.
    const d2 = open(dir);
    d2.prepare("INSERT INTO users (id, email, created_at, last_seen_at, role) VALUES ('c', 'cand@example.com', 1, 1, 'candidate')").run();
    d2.close();
    assert.notEqual(run(dir, 'cand@example.com', 'reviewer', '--reset').status, 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
