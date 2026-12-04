import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../server/lib/db.js';
import { MACHINES } from '../web/js/shared/states.js';

const DAY = 86_400_000;
const sql = (name) => readFileSync(new URL(`../server/migrations/${name}`, import.meta.url), 'utf8');
const rows = (db, q, ...a) => db.prepare(q).all(...a).map((r) => ({ ...r }));
const one = (db, q, ...a) => db.prepare(q).get(...a);

// A copy of a v2 database as it stands on main: migrations 001 and 002 applied, with data in every table.
function makeV2(file) {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON; CREATE TABLE schema_migrations (name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)');
  for (const name of ['001_init.sql', '002_passwords.sql']) {
    db.exec(sql(name));
    db.prepare('INSERT INTO schema_migrations VALUES (?, 1)').run(name);
  }
  const u = db.prepare('INSERT INTO users (id, email, profile, created_at, last_seen_at, password_hash) VALUES (?, ?, ?, ?, ?, ?)');
  u.run('u1', 'ada@example.com', '{"name":"Ada","level":"300L"}', 1000, 2000, 'scrypt$1024$8$1$salt$hash');
  u.run('u2', 'bo@example.com', '{}', 1100, 2100, null);
  db.prepare('INSERT INTO sessions (id, user_id, created_at, last_seen_at, expires_at, user_agent, via) VALUES (?, ?, 1, 2, 3, ?, ?)').run('s1', 'u1', 'UA', 'password');
  db.prepare('INSERT INTO sessions (id, user_id, created_at, last_seen_at, expires_at, user_agent, via) VALUES (?, ?, 1, 2, 3, ?, ?)').run('s2', 'u2', 'UA2', 'code');
  db.prepare('INSERT INTO login_codes (email, code_hash, expires_at, attempts, sent_at) VALUES (?, ?, 5, 2, 4)').run('new@example.com', 'hash');
  for (const i of [1, 2, 3]) db.prepare('INSERT INTO sync_items VALUES (?, ?, ?, ?, ?, ?)').run('u1', `i${i}`, 'practice_result', `{"n":${i}}`, 10 * i, 11 * i);
  return db;
}

test('migrations 003 onward apply to a copy of a v2 database with no data lost', () => {
  const dir = mkdtempSync(join(tmpdir(), 'skillink-'));
  try {
    const file = join(dir, 'v2.db');
    const old = makeV2(file);
    const tables = ['users', 'sessions', 'login_codes', 'sync_items'];
    const before = Object.fromEntries(tables.map((t) => [t, rows(old, `SELECT * FROM ${t} ORDER BY 1, 2`)]));
    old.close();

    const db = openDb(file);
    for (const t of tables) {
      const after = rows(db, `SELECT * FROM ${t} ORDER BY 1, 2`);
      assert.equal(after.length, before[t].length, `${t}: same number of rows`);
      after.forEach((row, i) => {
        const kept = Object.fromEntries(Object.keys(before[t][i]).map((k) => [k, row[k]]));
        assert.deepEqual(kept, before[t][i], `${t}: old columns unchanged`);
      });
    }
    assert.deepEqual(rows(db, 'SELECT DISTINCT role FROM users'), [{ role: 'candidate' }], 'existing accounts become candidates');
    assert.deepEqual(rows(db, 'SELECT door FROM login_codes'), [{ door: 'student' }]);
    assert.equal(one(db, 'SELECT count(*) n FROM schema_migrations').n, readdirSync(new URL('../server/migrations/', import.meta.url)).length);
    assert.deepEqual(rows(db, 'PRAGMA foreign_key_check'), []);
    assert.equal(one(db, 'PRAGMA integrity_check').integrity_check, 'ok');
    db.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('each stored state list in the database is exactly the state machine in section 6', () => {
  const db = openDb(':memory:');
  const pairs = [['items', 'question'], ['attempts', 'attempt'], ['employers', 'employer'], ['invites', 'invite'], ['holds', 'review_case'], ['contests', 'review_case'], ['reports', 'review_case']];
  for (const [table, machine] of pairs) {
    const { sql: ddl } = one(db, "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?", table);
    const listed = ddl.match(/state TEXT NOT NULL DEFAULT '\w+' CHECK \(state IN \(([^)]*)\)\)/)[1].split(',').map((s) => s.trim().replace(/'/g, '')).sort();
    assert.deepEqual(listed, Object.keys(MACHINES[machine].moves).sort(), `${table} matches ${machine}`);
    assert.equal(one(db, `SELECT dflt_value d FROM pragma_table_info('${table}') WHERE name = 'state'`).d, `'${MACHINES[machine].start}'`, `${table} starts at ${machine}.start`);
  }
  db.close();
});

test('the database itself refuses what the design forbids', () => {
  const db = openDb(':memory:');
  const run = (q, ...a) => db.prepare(q).run(...a);
  const user = (id, role = 'candidate') => run('INSERT INTO users (id, email, created_at, last_seen_at, role) VALUES (?, ?, 1, 1, ?)', id, `${id}@example.com`, role);
  const attempt = (id, uid, state = 'issued') => run(
    "INSERT INTO attempts (id, user_id, skill_id, state, bank_version, blueprint, pass_mark, issued_at, deadline_at) VALUES (?, ?, 'sql', ?, 1, '{}', 70, 1, 2)", id, uid, state);

  // roles are fixed, and only known roles exist
  user('c1');
  user('r1', 'reviewer');
  assert.throws(() => run("UPDATE users SET role = 'admin' WHERE id = 'c1'"), /role_is_fixed/);
  assert.throws(() => user('x1', 'wizard'), /CHECK/);

  // one running attempt per person and skill
  attempt('a1', 'c1');
  assert.throws(() => attempt('a2', 'c1'), /UNIQUE/);
  run("UPDATE attempts SET state = 'final' WHERE id = 'a1'");
  attempt('a2', 'c1');

  // a decision always carries a written reason
  user('rec1', 'recruiter');
  const employer = (state, reason) => run("INSERT INTO employers (id, owner_id, state, name, website, hiring_for, role_title, reason, created_at, updated_at) VALUES ('e1', 'rec1', ?, 'Acme', 'https://acme.test', 'engineers', 'HR', ?, 1, 1)", state, reason);
  assert.throws(() => employer('needs_info', null), /CHECK/);
  assert.throws(() => employer('suspended', '   '), /CHECK/);
  employer('needs_info', 'Please send your CAC number.');
  assert.throws(() => run("INSERT INTO holds (id, attempt_id, state, signal, opened_at, decision) VALUES ('h1', 'a1', 'decided', 'fast', 1, 'release')"), /CHECK/);

  // an exam-bank or practice-bank question has a bank once approved, and a live one has a review-by date
  const item = (state, bank, reviewBy) => run("INSERT INTO items (id, state, skill_id, kind, body, answer_key, bank, review_by, author_id, created_at, updated_at) VALUES (lower(hex(randomblob(4))), ?, 'sql', 'mcq', '{}', '{}', ?, ?, 'r1', 1, 1)", state, bank, reviewBy);
  assert.throws(() => item('approved', null, null), /CHECK/);
  assert.throws(() => item('live', 'exam', null), /CHECK/);
  assert.throws(() => item('draft', 'secret', null), /CHECK/);
  item('live', 'exam', 5);
  item('in_review', null, null);

  // the audit log is insert-only, until a row is older than 24 months
  run("INSERT INTO audit_log (at, actor_id, actor_role, action, subject_type, subject_id) VALUES (?, 'r1', 'reviewer', 'badge.revoke', 'badge', 'b1')", Date.now());
  assert.throws(() => run("UPDATE audit_log SET action = 'x'"), /insert_only/);
  assert.throws(() => run('DELETE FROM audit_log'), /insert_only/);
  run("INSERT INTO audit_log (at, actor_id, actor_role, action, subject_type, subject_id) VALUES (?, 'r1', 'reviewer', 'old', 'badge', 'b0')", Date.now() - 800 * DAY);
  run("DELETE FROM audit_log WHERE action = 'old'");
  assert.equal(one(db, 'SELECT count(*) n FROM audit_log').n, 1);
  db.close();
});

test('deleting an account removes everything of the person, and leaves the audit log with no link back', () => {
  const db = openDb(':memory:');
  const run = (q, ...a) => db.prepare(q).run(...a);
  const user = (id, role) => run('INSERT INTO users (id, email, created_at, last_seen_at, role) VALUES (?, ?, 1, 1, ?)', id, `${id}@example.com`, role);
  user('cand', 'candidate'); user('rec', 'recruiter'); user('rev', 'reviewer');
  run("INSERT INTO items (id, skill_id, kind, body, answer_key, author_id, created_at, updated_at) VALUES ('q1', 'sql', 'mcq', '{}', '{}', 'rev', 1, 1)");
  run("INSERT INTO attempts (id, user_id, skill_id, bank_version, blueprint, pass_mark, issued_at, deadline_at) VALUES ('a1', 'cand', 'sql', 1, '{}', 70, 1, 2)");
  run("INSERT INTO attempt_items (attempt_id, position, item_id) VALUES ('a1', 1, 'q1')");
  run("INSERT INTO answers (attempt_id, item_id, response, elapsed_ms, client_at, received_at) VALUES ('a1', 'q1', '1', 5, 1, 1)");
  run("INSERT INTO holds (id, attempt_id, signal, opened_at) VALUES ('h1', 'a1', 'fast', 1)");
  run("INSERT INTO contests (id, attempt_id, note, opened_at) VALUES ('k1', 'a1', 'please look again', 1)");
  run("INSERT INTO badges (id, user_id, skill_id, attempt_id, bank_version, issued_at, expires_at, key_id, jws) VALUES ('b1', 'cand', 'sql', 'a1', 1, 1, 9, 'k', 'jws')");
  run("INSERT INTO share_links (id, user_id, badge_ids, created_at, expires_at) VALUES ('l1', 'cand', '[\"b1\"]', 1, 9)");
  run("INSERT INTO link_opens (link_id, at) VALUES ('l1', 5)");
  run("INSERT INTO candidate_visibility (user_id, handle, updated_at) VALUES ('cand', 'hh', 1)");
  run("INSERT INTO employers (id, owner_id, name, website, hiring_for, role_title, created_at, updated_at) VALUES ('e1', 'rec', 'Acme', 'x', 'y', 'z', 1, 1)");
  run("INSERT INTO employer_views (employer_id, candidate_id, at) VALUES ('e1', 'cand', 5)");
  run("INSERT INTO employer_blocks (candidate_id, employer_id, at) VALUES ('cand', 'e1', 5)");
  run("INSERT INTO shortlist_entries (employer_id, candidate_id, added_at) VALUES ('e1', 'cand', 5)");
  run("INSERT INTO invites (id, employer_id, candidate_id, role_title, message, reply_to, sent_at) VALUES ('i1', 'e1', 'cand', 'Analyst', 'hello', 'hr@acme.test', 5)");
  run("INSERT INTO reports (id, reporter_id, kind, target_id, created_at) VALUES ('rp1', 'cand', 'question', 'q1', 5)");
  run("INSERT INTO audit_log (at, actor_id, actor_role, action, subject_type, subject_id) VALUES (?, 'cand', 'candidate', 'x', 'attempt', 'a1')", Date.now());
  const count = (t) => one(db, `SELECT count(*) n FROM ${t}`).n;

  run("DELETE FROM users WHERE id = 'cand'");
  for (const t of ['attempts', 'attempt_items', 'answers', 'holds', 'contests', 'badges', 'share_links', 'link_opens', 'candidate_visibility', 'employer_views', 'employer_blocks', 'shortlist_entries', 'invites']) {
    assert.equal(count(t), 0, `${t} is empty after the candidate is deleted`);
  }
  assert.equal(count('employers'), 1, 'the employer stays');
  assert.equal(one(db, "SELECT reporter_id FROM reports WHERE id = 'rp1'").reporter_id, null, 'a report stays, without the reporter');
  assert.equal(count('audit_log'), 1, 'the audit log stays');

  run("DELETE FROM users WHERE id = 'rec'");
  assert.equal(count('employers'), 0, 'deleting the recruiter deletes the employer');
  assert.equal(count('items'), 1, 'questions are not owned by their authors');
  assert.deepEqual(rows(db, 'PRAGMA foreign_key_check'), []);
  db.close();
});
