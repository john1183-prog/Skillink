import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { createApp } from '../server/app.js';
import { createSession } from '../server/lib/auth.js';
import { loadConfig } from '../server/lib/config.js';
import { ENDPOINTS } from '../server/contract.js';
import { toCsv } from '../server/lib/csv.js';
import { COLUMNS } from '../server/content/schema.js';
import { loadContent } from '../server/content/load.js';

async function boot() {
  const config = loadConfig({ NODE_ENV: 'test', MAIL_DRIVER: 'memory', SERVER_SECRET: 's'.repeat(40) });
  const app = createApp(config, { dbFile: ':memory:', scrypt: { N: 1024, r: 8, p: 1 } });
  const server = http.createServer(app.handler);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const user = (id, role, via) => {
    app.db.prepare('INSERT INTO users (id, email, created_at, last_seen_at, role) VALUES (?, ?, 1, 1, ?)').run(id, `${id}@example.com`, role);
    return `skillink_sid=${createSession({ db: app.db, now: Date.now }, id, 'test', via).token}`;
  };
  const call = async (method, path, { cookie, body, type = 'application/json' } = {}) => {
    const res = await fetch(base + path, { method, headers: { 'sec-fetch-site': 'same-origin', ...(body !== undefined ? { 'content-type': type } : {}), ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
    const text = await res.text();
    let json = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, headers: res.headers, text, json };
  };
  return { app, call, user, close: () => { server.close(); server.closeAllConnections(); app.close(); } };
}
const row = (o = {}) => ({ skill: 'python-basics', kind: 'mcq', bank: 'practice', stem: 'Which keyword defines a function?', a: 'def', b: 'func', c: 'fn', d: 'lambda only', answer: 'a', explanation: 'def starts a function definition.', source: 'Python docs, tutorial', ...o });
const sheet = (rows) => toCsv(COLUMNS, rows.map((r) => COLUMNS.map((c) => r[c] ?? '')));

const STAFF_PATHS = [
  ['GET', '/api/v1/staff/review/next'], ['POST', '/api/v1/staff/review/someid'], ['POST', '/api/v1/staff/import'],
  ['GET', '/api/v1/staff/items'], ['GET', '/api/v1/staff/items/mine.csv'], ['GET', '/api/v1/staff/content/report'],
];

test('staff content routes need the staff door: a guest, a student, and a reviewer who signed in the ordinary way are all refused', async () => {
  const s = await boot();
  try {
    const ordinary = s.user('rev0', 'reviewer', 'code'); // a reviewer account that skipped the second step
    const student = s.user('stu', 'candidate', 'code');
    const staff = s.user('rev1', 'reviewer', 'staff');
    for (const [method, path] of STAFF_PATHS) {
      const body = method === 'POST' ? { decision: 'approve', note: 'x' } : undefined;
      const type = path.endsWith('import') ? 'text/csv' : 'application/json';
      const send = (cookie) => s.call(method, path, { cookie, body: path.endsWith('import') ? 'a' : body, type });
      assert.equal((await send(undefined)).json.error.code, 'unauthorized', `${path} guest`);
      assert.equal((await send(student)).json.error.code, 'forbidden_role', `${path} student`);
      const r = await send(ordinary);
      assert.equal(r.status, 403, `${path} reviewer without the second step`);
      assert.equal(r.json.error.code, 'forbidden_role');
      assert.notEqual((await send(staff)).json?.error?.code, 'forbidden_role', `${path} staff is allowed`);
    }
  } finally { s.close(); }
});

test('import over HTTP: type and size caps, dry run, row errors with lines, then a real import with an audit row', async () => {
  const s = await boot();
  try {
    const rev = s.user('rev1', 'reviewer', 'staff');
    const send = (text, q = '', type = 'text/csv') => s.call('POST', `/api/v1/staff/import${q}`, { cookie: rev, body: text, type });
    assert.equal((await send('{}', '', 'application/json')).json.error.code, 'unsupported_media_type');
    const big = await send('a'.repeat(1_100_000));
    assert.equal(big.status, 413);
    assert.equal(big.json.error.code, 'too_large');
    assert.equal((await send('skill,kind\n"open')).json.error.code, 'bad_csv');
    const bad = await send(sheet([row(), row({ stem: 'Second?', answer: 'q' })]));
    assert.equal(bad.status, 422);
    assert.equal(bad.json.error.code, 'row_errors');
    assert.deepEqual(bad.json.error.errors.map((e) => [e.row, e.field]), [[3, 'answer']]);
    assert.equal(s.app.db.prepare('SELECT COUNT(*) AS n FROM items').get().n, 0);
    const good = sheet([row(), row({ stem: 'Second?' })]);
    assert.equal((await send(good, '?dry=1')).json.valid, 2);
    assert.equal(s.app.db.prepare('SELECT COUNT(*) AS n FROM items').get().n, 0);
    const done = await send(good);
    assert.equal(done.status, 200);
    assert.equal(done.json.imported, 2);
    assert.equal(s.app.db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'items.import' AND actor_id = 'rev1'").get().n, 1);
    // A tab-separated paste from a spreadsheet works the same way.
    const r = row({ stem: 'From a spreadsheet?' });
    const tabs = [COLUMNS, COLUMNS.map((c) => r[c] ?? '')].map((cells) => cells.join('\t')).join('\n');
    assert.equal((await send(tabs)).status, 200);
  } finally { s.close(); }
});

test('review over HTTP: the author gets no item and a 403 on their own, another reviewer clears it and it is live', async () => {
  const s = await boot();
  try {
    const ann = s.user('ann', 'reviewer', 'staff');
    const bob = s.user('bob', 'admin', 'staff');
    await s.call('POST', '/api/v1/staff/import', { cookie: ann, body: sheet([row()]), type: 'text/csv' });
    assert.deepEqual((await s.call('GET', '/api/v1/staff/review/next', { cookie: ann })).json, { item: null, remaining: 0 });
    const next = (await s.call('GET', '/api/v1/staff/review/next', { cookie: bob })).json;
    assert.equal(next.remaining, 1);
    assert.equal(next.item.state, 'in_review');
    assert.deepEqual(next.item.answerKey, { correct: 0 });
    const own = await s.call('POST', `/api/v1/staff/review/${next.item.id}`, { cookie: ann, body: { decision: 'approve', note: 'Self approval' } });
    assert.equal(own.status, 403);
    assert.equal(own.json.error.code, 'reviewer_is_author');
    assert.equal((await s.call('POST', `/api/v1/staff/review/${next.item.id}`, { cookie: bob, body: { decision: 'approve', note: '' } })).json.error.code, 'note_required');
    const ok = await s.call('POST', `/api/v1/staff/review/${next.item.id}`, { cookie: bob, body: { decision: 'approve', note: 'Checked against the tutorial.' } });
    assert.equal(ok.json.item.state, 'live');
    assert.equal((await s.call('GET', '/api/v1/content/practice/python-basics')).json.items.length, 1);
    const report = (await s.call('GET', '/api/v1/staff/content/report', { cookie: bob })).json;
    assert.equal(report.skills.find((x) => x.skillId === 'python-basics').livePractice, 1);
  } finally { s.close(); }
});

test('export is formula-safe over HTTP and downloads as a file', async () => {
  const s = await boot();
  try {
    const ann = s.user('ann', 'reviewer', 'staff');
    const bob = s.user('bob', 'reviewer', 'staff');
    await s.call('POST', '/api/v1/staff/import', { cookie: ann, body: sheet([row({ stem: '=1+1 is what a sheet would calculate', a: '@SUM(A1)', b: '-cmd', c: '+x', d: 'plain' })]), type: 'text/csv' });
    const id = (await s.call('GET', '/api/v1/staff/review/next', { cookie: bob })).json.item.id;
    await s.call('POST', `/api/v1/staff/review/${id}`, { cookie: bob, body: { decision: 'needs_change', note: '=cmd|calc!A0' } });
    const out = await s.call('GET', '/api/v1/staff/items/mine.csv', { cookie: ann });
    assert.match(out.headers.get('content-type'), /text\/csv/);
    assert.match(out.headers.get('content-disposition'), /attachment/);
    for (const line of out.text.split('\r\n').slice(1).filter(Boolean)) {
      for (const cell of line.match(/("([^"]|"")*"|[^,]*)(,|$)/g) ?? []) {
        const c = cell.replace(/,$/, '').replace(/^"|"$/g, '');
        assert.ok(!/^[=+\-@]/.test(c), `cell starts with a formula character: ${c}`);
      }
    }
    assert.ok(out.text.includes("'=cmd|calc!A0"), 'the reviewer note is neutralised as well');
    assert.equal((await s.call('GET', '/api/v1/staff/items/mine.csv', { cookie: bob })).text.split('\r\n').filter(Boolean).length, 1, 'bob sees only his own, which is none');
  } finally { s.close(); }
});

// ---- The gate: no exam question in any practice or public payload -----------------------------------------------------
test('no exam item can appear in any public or practice payload, in any state', async () => {
  const s = await boot();
  try {
    const content = loadContent();
    const SENT = 'ZQX-EXAM-SECRET';
    const t = Date.now();
    const insert = s.app.db.prepare("INSERT INTO items (id, state, skill_id, kind, body, answer_key, explanation, sources, bank, review_by, author_id, created_at, updated_at) VALUES (?, ?, ?, 'mcq', ?, ?, ?, ?, ?, ?, 'a1', ?, ?)");
    let n = 0;
    for (const skill of content.skills) {
      for (const state of ['live', 'overdue', 'reported', 'in_review', 'approved', 'draft', 'retired']) {
        const bank = state === 'draft' || state === 'in_review' ? 'exam' : 'exam';
        insert.run(`x${n++}`, state, skill.id, JSON.stringify({ stem: `${SENT} stem ${state}`, options: [`${SENT}-a`, `${SENT}-b`, 'c', 'd'] }), JSON.stringify({ correct: 0, note: `${SENT}-key` }), `${SENT} why`, JSON.stringify([`${SENT} source`]), bank, ['live', 'overdue', 'reported'].includes(state) ? t + 1e9 : null, t, t);
      }
    }
    // A practice item that is only waiting in review must not leak either.
    insert.run('p-wait', 'in_review', 'sql-basics', JSON.stringify({ stem: 'WAITING-PRACTICE', options: ['a', 'b', 'c', 'd'] }), '{"correct":0}', 'w', '[]', 'practice', null, t, t);
    insert.run('p-live', 'live', 'sql-basics', JSON.stringify({ stem: 'LIVE-PRACTICE', options: ['a', 'b', 'c', 'd'] }), '{"correct":0}', 'w', '[]', 'practice', t + 1e9, t, t);
    // Every built public GET in the contract, plus every practice pack, plus staff-free pages.
    const paths = new Set(['/api/v1/content/catalog', '/api/health']);
    for (const ep of ENDPOINTS) if (ep.built && ep.method === 'GET' && ep.who === 'public') paths.add(ep.path.replace(/:skillId/g, 'sql-basics').replace(/:\w+/g, 'x'));
    for (const sk of content.skills) paths.add(`/api/v1/content/practice/${sk.id}`);
    let seen = 0;
    for (const path of paths) {
      const r = await s.call('GET', path);
      assert.ok(!r.text.includes(SENT), `${path} leaked an exam question`);
      assert.ok(!r.text.includes('WAITING-PRACTICE'), `${path} leaked a question that is not live`);
      seen++;
    }
    assert.ok(seen >= 7);
    const sql = (await s.call('GET', '/api/v1/content/practice/sql-basics')).json;
    assert.deepEqual(sql.items.map((i) => i.stem), ['LIVE-PRACTICE']);
    assert.equal((await s.call('GET', '/api/v1/content/practice/nope')).json.error.code, 'unknown_skill');
  } finally { s.close(); }
});

test('the banks are apart in code: the practice module and the routes never touch the exam bank module', () => {
  for (const f of ['server/content/practice.js', 'server/routes.js', 'server/app.js']) assert.ok(!/exam-bank/.test(readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')), `${f} imports the exam bank`);
  const practice = readFileSync(new URL('../server/content/practice.js', import.meta.url), 'utf8');
  assert.ok(/bank = 'practice'/.test(practice) && !/bank = 'exam'/.test(practice));
  const exam = readFileSync(new URL('../server/content/exam-bank.js', import.meta.url), 'utf8');
  assert.ok(/bank = 'exam'/.test(exam) && !/bank = 'practice'/.test(exam));
});

// ---- Chat 5: the same gate, extended to every attempt response ---------------------------------------------------------
import { answersFor, boot as bootExam, seedBank } from './helpers/exam.js';
const FORBIDDEN_KEYS = new Set(['correct', 'answerKey', 'answer_key', 'formula', 'wrong', 'explanation', 'why', 'sources', 'note', 'params', 'perm', 'seed', 'h']);
const keysOf = (v, out = new Set()) => { if (Array.isArray(v)) v.forEach((x) => keysOf(x, out)); else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { out.add(k); keysOf(x, out); } return out; };

test('no attempt response ever carries an answer key, an explanation, a source or a shuffle: the whole life of an attempt is scanned', async () => {
  const s = await bootExam();
  try {
    const SENT = 'KEY-SECRET';
    seedBank(s.app.db, 'python-basics', 40, { now: s.clock.t, sentinel: SENT });
    const ann = s.user('ann');
    const seen = [];
    const call = async (...a) => { const r = await s.call(...a); seen.push([a[0], a[1], r.text]); return r; };
    await call('GET', '/api/v1/skills/python-basics/eligibility', { cookie: ann });
    const started = (await call('POST', '/api/v1/attempts', { cookie: ann, body: { skillId: 'python-basics' } })).json.attempt;
    await call('POST', '/api/v1/attempts', { cookie: ann, body: { skillId: 'python-basics' } }); // attempt_running
    await call('GET', `/api/v1/attempts/${started.id}`, { cookie: ann });
    const mix = answersFor(s.app.db, started.id, 5, { elapsedMs: 30_000 });
    await call('PUT', `/api/v1/attempts/${started.id}/answers`, { cookie: ann, body: { answers: mix } });
    await call('PUT', `/api/v1/attempts/${started.id}/answers`, { cookie: ann, body: { answers: [{ ...mix[0], itemId: 'nope' }] } }); // an error body
    await call('GET', `/api/v1/attempts/${started.id}/result`, { cookie: ann });  // not_graded
    s.clock.t += 6 * 60_000;
    await call('POST', `/api/v1/attempts/${started.id}/submit`, { cookie: ann });
    await call('GET', `/api/v1/attempts/${started.id}/result`, { cookie: ann });
    await call('GET', `/api/v1/attempts/${started.id}`, { cookie: ann });
    await call('GET', '/api/v1/attempts', { cookie: ann });
    await call('PUT', `/api/v1/attempts/${started.id}/answers`, { cookie: ann, body: { answers: mix } }); // attempt_closed
    await call('POST', `/api/v1/attempts/${started.id}/contest`, { cookie: ann, body: { note: 'Please look again.' } });
    await call('POST', `/api/v1/attempts/${started.id}/hold-reply`, { cookie: ann, body: { note: 'x' } });
    await call('GET', `/api/v1/attempts/${started.id}`, { cookie: s.user('bob') }); // someone else's
    // A held attempt too.
    const bob = s.user('bob');
    const b = (await call('POST', '/api/v1/attempts', { cookie: bob, body: { skillId: 'python-basics' } })).json.attempt;
    await call('PUT', `/api/v1/attempts/${b.id}/answers`, { cookie: bob, body: { answers: answersFor(s.app.db, b.id, 10, { elapsedMs: 100 }) } });
    await call('POST', `/api/v1/attempts/${b.id}/submit`, { cookie: bob });
    assert.ok(seen.length >= 17);
    for (const [method, path, text] of seen) {
      assert.ok(!text.includes(SENT), `${method} ${path} leaked a key, explanation or source`);
      let json = null; try { json = JSON.parse(text); } catch { continue; }
      for (const k of keysOf(json)) assert.ok(!FORBIDDEN_KEYS.has(k), `${method} ${path} has the field "${k}"`);
    }
    // The paper itself is the one place a question appears, and only while the attempt is running, only to its owner.
    assert.ok(seen.find(([m, p, t]) => m === 'GET' && p === `/api/v1/attempts/${started.id}` && t.includes('python-basics question')), 'the running paper shows its questions');
    const afterwards = seen.filter(([m, p]) => m === 'GET' && p === `/api/v1/attempts/${started.id}`).map((x) => x[2]);
    assert.ok(!afterwards[afterwards.length - 1].includes('python-basics question'), 'a finished attempt gives no questions back');
  } finally { s.close(); }
});

test('many accounts cannot draw down a bank faster than the limits allow: one address gets at most 30 papers an hour, and a fast drain is made visible to staff', async () => {
  const s = await bootExam();
  try {
    seedBank(s.app.db, 'python-basics', 30, { now: s.clock.t });
    const codes = [];
    for (let i = 0; i < 45; i++) codes.push((await s.call('POST', '/api/v1/attempts', { cookie: s.user(`acc${i}`), body: { skillId: 'python-basics' } })).status);
    assert.equal(codes.filter((c) => c === 201).length, 30, 'the thirty-first start from one address is refused');
    assert.ok(codes.slice(30).every((c) => c === 429));
    const served = s.app.db.prepare('SELECT COUNT(DISTINCT item_id) n FROM attempt_items').get().n;
    assert.ok(served <= 30 && s.app.db.prepare('SELECT COUNT(*) n FROM attempt_items').get().n === 300, 'at most 300 question views an hour from one address');
    assert.equal(s.app.db.prepare("SELECT COUNT(*) n FROM audit_log WHERE action = 'bank.exposure_high'").get().n, 1, 'one note a day for staff, not one per paper');
    s.clock.t += 61 * 60_000;
    assert.equal((await s.call('POST', '/api/v1/attempts', { cookie: s.user('late'), body: { skillId: 'python-basics' } })).status, 201, 'the allowance returns after an hour');
  } finally { s.close(); }
});
