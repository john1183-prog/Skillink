import test from 'node:test';
import assert from 'node:assert/strict';
import { kvSet, kvGet, put, all } from '../web/js/core/db.js';
import { setCareer, getCareer, addAnswer, getLog, addMinutes, minutesByDay, saveSession, getSession, clearSession } from '../web/js/core/progress.js';
import { signOut } from '../web/js/core/auth.js';

test('a career choice and practice answers are kept on the device and read back', async () => {
  await setCareer('data-analyst');
  assert.equal((await getCareer()).id, 'data-analyst');
  await addAnswer('sql-basics', { id: 'q1', ok: true, at: 10 });
  await addAnswer('sql-basics', { id: 'q2', ok: false, at: 11 });
  assert.deepEqual((await getLog('sql-basics')).map((a) => a.id), ['q1', 'q2']);
  assert.deepEqual(await getLog('never-practised'), []);
});

test('the answer log keeps only the last 60 answers, so a device never grows without bound', async () => {
  for (let i = 0; i < 70; i++) await addAnswer('statistics', { id: `s${i}`, ok: true, at: i });
  const log = await getLog('statistics');
  assert.equal(log.length, 60);
  assert.equal(log[0].id, 's10');
  assert.equal(log.at(-1).id, 's69');
});

test('practice minutes are counted per day, one answer never counts for more than two minutes, and only 14 days are kept', async () => {
  const day = (n) => new Date(Date.UTC(2026, 11, n, 12)).getTime();
  await addMinutes(day(1), 30_000);
  await addMinutes(day(1), 10 * 60_000); // someone left the phone on a question: capped at 2 minutes
  await addMinutes(day(3), 60_000);
  const m = await minutesByDay(day(3), 7);
  assert.equal(m.length, 7);
  assert.equal(m.at(-1).minutes, 1);
  assert.equal(m.find((d) => d.day === '2026-12-01').minutes, 2.5);
  await addMinutes(day(20), 60_000);
  assert.equal((await minutesByDay(day(20), 30)).filter((d) => d.minutes > 0).length, 1, 'days older than 14 are dropped');
});

test('a practice session resumes where it stopped and can be cleared', async () => {
  await saveSession('sql-basics', { seed: 5, ids: ['a', 'b'], i: 1, responses: [2] });
  assert.equal((await getSession('sql-basics')).i, 1);
  await clearSession('sql-basics');
  assert.equal(await getSession('sql-basics'), null);
});

test('signing out wipes progress, queued uploads and cached packs, so the next person on a shared phone starts clean, but keeps the effects setting', async () => {
  await kvSet('effects', 'reduced');
  await put('outbox', { id: 'u1', type: 'practice_result', payload: { examId: 'x', score: 1, total: 1 }, at: 1 });
  await put('packs', { id: 'catalog', data: {} });
  await setCareer('web-developer');
  await addAnswer('html-css', { id: 'h1', ok: true, at: 1 });
  await signOut();
  assert.equal(await getCareer(), null);
  assert.deepEqual(await getLog('html-css'), []);
  assert.deepEqual(await all('outbox'), [], 'a queued upload must not reach the next person\'s account');
  assert.deepEqual(await all('packs'), []);
  assert.equal(await kvGet('effects'), 'reduced');
});

test('signing out in the middle of an exam first uploads the answers still waiting, then wipes the exam from the device (chat 7d)', async () => {
  const { setOpenExam, saveRun, getOpenExam, loadRun } = await import('../web/js/core/exam-store.js');
  const calls = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => { calls.push(`${init.method || 'GET'} ${url}`); return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } }); };
  try {
    // Someone signed in cannot still owe a sign-out: signing in finishes any owed one first.
    await (await import('../web/js/core/db.js')).del('kv', 'signoutOwed');
    const run = { id: 'att1', skillId: 'sql-basics', answers: { q1: { response: 2, seq: 1, elapsedMs: 900, at: 5 } }, hidden: { n: 0, ms: 0 }, reports: [], paper: [] };
    await setOpenExam('att1', 'sql-basics', Date.now() + 60_000);
    await saveRun(run);
    await signOut();
    const put = calls.findIndex((c) => c.startsWith('PUT') && c.includes('/attempts/att1/answers'));
    const out = calls.findIndex((c) => c.includes('/auth/logout'));
    assert.ok(put >= 0, `the waiting answer was uploaded (calls: ${calls.join(', ')})`);
    assert.ok(out > put, 'and it went before the session ended');
    assert.ok(!(await getOpenExam()), 'the open-exam marker is gone');
    assert.ok(!(await loadRun('att1')), 'and so is the run with its answers');
  } finally { globalThis.fetch = real; }
});

test('a sign-out made offline is finished before anything else is sent, so the next person is not signed in as the last', async () => {
  const { api } = await import('../web/js/core/api.js');
  const calls = [];
  const real = globalThis.fetch;
  let online = false;
  globalThis.fetch = async (url, init = {}) => {
    if (!online) throw new TypeError('offline');
    calls.push(`${init.method || 'GET'} ${url}`);
    return new Response(JSON.stringify({ user: null }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  try {
    await signOut();
    assert.equal((await api('/api/v1/me')).status, 0);
    online = true;
    await api('/api/v1/me');
    await api('/api/v1/me');
    assert.deepEqual(calls, ['POST /api/v1/auth/logout', 'GET /api/v1/me', 'GET /api/v1/me']);
  } finally { globalThis.fetch = real; }
});
