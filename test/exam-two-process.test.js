// The checks inside the write lock can only be reached when a second process shares the database (design lock, section 15).
// A child takes the write lock and makes its change without committing. This process still reads the old state, so it passes
// the check before the lock, then waits for the lock. The child commits, and only the check inside the lock is left to see it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { answersFor, boot, seedBank } from './helpers/exam.js';
import { finishAttempt, saveAnswers, startAttempt } from '../server/exam/engine.js';

const SKILL = 'python-basics';
const HOLD_MS = 800;
const CHILD = `
  const { DatabaseSync } = require('node:sqlite');
  const [file, statements] = process.argv.slice(1);
  const db = new DatabaseSync(file);
  db.exec('PRAGMA busy_timeout = 5000; BEGIN IMMEDIATE');
  for (const [sql, ...args] of JSON.parse(statements)) db.prepare(sql).run(...args);
  process.stdout.write('locked');
  setTimeout(() => { db.exec('COMMIT'); db.close(); }, ${HOLD_MS});
`;

// Resolves once the child holds the lock. `done` resolves to its exit code.
async function otherProcess(file, statements) {
  const child = spawn(process.execPath, ['--no-warnings', '-e', CHILD, file, JSON.stringify(statements)], { stdio: ['ignore', 'pipe', 'inherit'] });
  const done = new Promise((r) => child.on('exit', r));
  await new Promise((resolve, reject) => { child.stdout.once('data', resolve); child.once('exit', (c) => reject(new Error(`the other process ended early (${c})`))); });
  return { done };
}

async function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'sk-two-'));
  const file = join(dir, 'skillink.db');
  const s = await boot({ dbFile: file });
  seedBank(s.app.db, SKILL, 40, { now: s.clock.t });
  s.user('ann');
  const me = { id: 'ann', role: 'candidate' };
  return { s, file, me, close: () => { s.close(); rmSync(dir, { recursive: true, force: true }); } };
}
const begin = ({ s, me }) => { startAttempt(s.ctx, me, SKILL); return s.app.db.prepare('SELECT id FROM attempts').get().id; };
const saved = (s) => s.app.db.prepare('SELECT COUNT(*) n FROM answers').get().n;
const save = ({ s, me }, id) => saveAnswers(s.ctx, me, id, { answers: answersFor(s.app.db, id, 10) });

test('an answer that waited while another process closed the exam is refused', async () => {
  const t = await setup();
  try {
    const id = begin(t);
    const other = await otherProcess(t.file, [["UPDATE attempts SET state = 'final', final_at = ?, score = 0, passed = 0 WHERE id = ?", t.s.clock.t, id]]);
    assert.throws(() => save(t, id), (e) => e.code === 'attempt_closed');
    assert.equal(await other.done, 0);
    assert.equal(saved(t.s), 0);
    assert.equal(t.s.app.db.prepare('SELECT state FROM attempts').get().state, 'final', 'not reopened');
  } finally { t.close(); }
});

test('an answer that waited while the deadline passed is refused', async () => {
  const t = await setup();
  try {
    const id = begin(t);
    const other = await otherProcess(t.file, [['UPDATE attempts SET deadline_at = ? WHERE id = ?', t.s.clock.t - 3_600_000, id]]);
    assert.throws(() => save(t, id), (e) => e.code === 'attempt_closed');
    assert.equal(await other.done, 0);
    assert.equal(saved(t.s), 0);
  } finally { t.close(); }
});

test('closing an exam another process has just closed does nothing', async () => {
  const t = await setup();
  try {
    const id = begin(t);
    const other = await otherProcess(t.file, [["UPDATE attempts SET state = 'final', final_at = 1, score = 70, passed = 1 WHERE id = ?", id]]);
    assert.equal(finishAttempt(t.s.ctx, id, { id: 'ann', role: 'candidate' }), false);
    assert.equal(await other.done, 0);
    assert.deepEqual({ ...t.s.app.db.prepare('SELECT final_at, score FROM attempts').get() }, { final_at: 1, score: 70 });
  } finally { t.close(); }
});

test('two processes cannot both start an exam for one person', async () => {
  const t = await setup();
  try {
    const now = t.s.clock.t;
    const other = await otherProcess(t.file, [["INSERT INTO attempts (id, user_id, skill_id, bank_version, blueprint, pass_mark, issued_at, deadline_at) VALUES ('theirs', 'ann', ?, 1, '{}', 70, ?, ?)", SKILL, now, now + 3_600_000]]);
    await assert.rejects(async () => startAttempt(t.s.ctx, t.me, SKILL), (e) => e.code === 'attempt_running');
    assert.equal(await other.done, 0);
    assert.equal(t.s.app.db.prepare('SELECT COUNT(*) n FROM attempts').get().n, 1);
  } finally { t.close(); }
});
