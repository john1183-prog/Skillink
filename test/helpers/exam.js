// Shared by the exam tests: an app with a fake clock, a bank of live exam questions, and a way to answer a paper the right or wrong way.
import http from 'node:http';
import { createApp } from '../../server/app.js';
import { createSession } from '../../server/lib/auth.js';
import { loadConfig } from '../../server/lib/config.js';
import { isCorrect } from '../../server/exam/paper.js';

export const MIN = 60_000;
export const DAY = 86_400_000;

export async function boot({ dbFile = ':memory:', t0 = Date.now(), env = {} } = {}) {
  const clock = { t: t0 };
  const config = loadConfig({ NODE_ENV: 'test', MAIL_DRIVER: 'memory', SERVER_SECRET: 's'.repeat(40), ...env });
  const app = createApp(config, { dbFile, now: () => clock.t, scrypt: { N: 1024, r: 8, p: 1 } });
  const server = http.createServer(app.handler);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = app.ctx; // the app's own context, so engine calls made directly in tests can sign badges like the routes do
  const user = (id, role = 'candidate', via = role === 'candidate' || role === 'recruiter' ? 'code' : 'staff') => {
    app.db.prepare('INSERT OR IGNORE INTO users (id, email, created_at, last_seen_at, role) VALUES (?, ?, 1, 1, ?)').run(id, `${id}@example.com`, role);
    return `skillink_sid=${createSession(ctx, id, 'test', via).token}`;
  };
  const call = async (method, path, { cookie, body } = {}) => {
    const res = await fetch(base + path, { method, headers: { 'sec-fetch-site': 'same-origin', ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    let json = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, json, text };
  };
  return { app, ctx, clock, call, user, base, close: () => { server.close(); server.closeAllConnections(); app.close(); } };
}

// n live exam questions for a skill: a mix of kinds and difficulties, with a sentinel in every part of the key.
export function seedBank(db, skillId, n, { now = Date.now(), sentinel = 'KEY-SECRET' } = {}) {
  const ins = db.prepare("INSERT INTO items (id, state, skill_id, kind, body, answer_key, explanation, sources, difficulty, bank, review_by, author_id, created_at, updated_at) VALUES (?, 'live', ?, ?, ?, ?, ?, ?, ?, 'exam', ?, 'author', ?, ?)");
  for (let i = 0; i < n; i++) {
    let kind = 'mcq';
    let body = { stem: `${skillId} question ${i}`, options: [`a${i}`, `b${i}`, `c${i}`, `d${i}`] };
    let key = { correct: i % 4, note: sentinel };
    if (i % 10 === 0) { kind = 'calc'; body = { stem: `What is {A} plus {B}? (${i})`, params: { A: { min: 1, max: 9, step: 1 }, B: { min: 1, max: 9, step: 1 } }, decimals: 0 }; key = { formula: 'A + B', wrong: ['A + B + 1', 'A + B + 2', 'A + B + 3'], note: sentinel }; }
    if (i % 10 === 5) { kind = 'order'; body = { stem: `Order these (${i})`, lines: ['second', 'third', 'first'] }; key = { order: [2, 0, 1], note: sentinel }; }
    ins.run(`item-${skillId}-${i}`, skillId, kind, JSON.stringify(body), JSON.stringify(key), `${sentinel} why`, JSON.stringify([`${sentinel} source`]), 1 + (i % 3), now + 400 * DAY, now, now);
  }
}

const load = (db, attemptId) => db.prepare('SELECT ai.item_id, ai.params, i.kind, i.body, i.answer_key FROM attempt_items ai JOIN items i ON i.id = ai.item_id WHERE ai.attempt_id = ? ORDER BY ai.position').all(attemptId)
  .map((r) => ({ itemId: r.item_id, params: JSON.parse(r.params), q: { id: r.item_id, kind: r.kind, body: JSON.parse(r.body), answerKey: JSON.parse(r.answer_key) } }));
export function responseFor(q, params, right) {
  if (q.kind === 'order') {
    if (right) return { order: q.answerKey.order.map((p) => params.perm.indexOf(p)) };
    const o = [...Array(q.body.lines.length).keys()]; const r = { order: o };
    return isCorrect(q, params, r) ? { order: [o[1], o[0], ...o.slice(2)] } : r;
  }
  for (let c = 0; c < 4; c++) if (isCorrect(q, params, { choice: c }) === right) return { choice: c };
  throw new Error('no such choice');
}
// The answers for a whole paper: the first `right` questions right, the rest wrong. seq starts at 1.
export function answersFor(db, attemptId, right, { elapsedMs = 20_000, seq = 1, at = Date.now() } = {}) {
  return load(db, attemptId).map((p, i) => ({ itemId: p.itemId, response: responseFor(p.q, p.params, i < right), seq, elapsedMs, at }));
}
