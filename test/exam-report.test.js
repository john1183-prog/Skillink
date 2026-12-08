import test from 'node:test';
import assert from 'node:assert/strict';
import { currentVersion } from '../server/content/bank-version.js';
import { boot, seedBank } from './helpers/exam.js';

const SKILL = 'python-basics';
const KEY = 'KEY-SECRET';
// Every test closes its server even when an assertion fails, or the test run never exits.
const withApp = (fn) => async () => { const s = await boot(); seedBank(s.app.db, SKILL, 40, { now: s.clock.t }); try { await fn(s); } finally { s.close(); } };
const begin = async (s, cookie) => (await s.call('POST', '/api/v1/attempts', { cookie, body: { skillId: SKILL } })).json.attempt;
const report = (s, cookie, id, body) => s.call('POST', `/api/v1/attempts/${id}/report`, { cookie, body });

test('a candidate can report a question on their own running paper, and the reply carries nothing about the key', withApp(async (s) => {
  const ann = s.user('ann');
  const a = await begin(s, ann);
  const r = await report(s, ann, a.id, { itemId: a.paper[0].itemId, note: 'The second option is also right.' });
  assert.equal(r.status, 201);
  assert.deepEqual(r.json, { ok: true });
  assert.ok(!r.text.includes(KEY));
  const row = s.app.db.prepare("SELECT * FROM reports WHERE kind = 'question'").get();
  assert.equal(row.target_id, a.paper[0].itemId); assert.equal(row.reporter_id, 'ann'); assert.equal(row.state, 'open');
}));

test('reports need a signed-in candidate, their own attempt, an item on that paper, and a note of at most 1000 characters', withApp(async (s) => {
  const ann = s.user('ann'); const bob = s.user('bob'); const rec = s.user('rec', 'recruiter');
  const a = await begin(s, ann); const item = a.paper[0].itemId;
  assert.equal((await report(s, undefined, a.id, { itemId: item })).status, 401);
  assert.equal((await report(s, rec, a.id, { itemId: item })).status, 403);
  assert.equal((await report(s, bob, a.id, { itemId: item })).status, 404, 'someone else\'s attempt looks like no attempt');
  assert.equal((await report(s, ann, a.id, { itemId: 'item-python-basics-not-on-paper' })).status, 400);
  assert.equal((await report(s, ann, a.id, { itemId: item, note: 'x'.repeat(1001) })).status, 400);
  assert.equal((await report(s, ann, a.id, { itemId: 7 })).status, 400);
  assert.equal(s.app.db.prepare('SELECT COUNT(*) n FROM reports').get().n, 0);
}));

test('the same person reporting the same question twice makes one report, and one attempt can file at most 3', withApp(async (s) => {
  const ann = s.user('ann');
  const a = await begin(s, ann);
  assert.equal((await report(s, ann, a.id, { itemId: a.paper[0].itemId })).status, 201);
  assert.equal((await report(s, ann, a.id, { itemId: a.paper[0].itemId, note: 'again' })).status, 200);
  assert.equal(s.app.db.prepare('SELECT COUNT(*) n FROM reports').get().n, 1);
  assert.equal((await report(s, ann, a.id, { itemId: a.paper[1].itemId })).status, 201);
  assert.equal((await report(s, ann, a.id, { itemId: a.paper[2].itemId })).status, 201);
  const fourth = await report(s, ann, a.id, { itemId: a.paper[3].itemId });
  assert.equal(fourth.status, 429); assert.equal(fourth.json.error?.code ?? fourth.json.code, 'too_many_reports');
}));

test('one report never takes a question out of the bank (sabotage); a second, different reporter does, and the bank version moves', withApp(async (s) => {
  const ann = s.user('ann'); const bob = s.user('bob');
  const a = await begin(s, ann); const b = await begin(s, bob);
  const item = a.paper[0].itemId;
  s.app.db.prepare('INSERT OR IGNORE INTO attempt_items (attempt_id, position, item_id, params) SELECT ?, 99, item_id, params FROM attempt_items WHERE attempt_id = ? AND item_id = ?').run(b.id, a.id, item);
  const before = currentVersion(s.ctx, SKILL);
  assert.equal((await report(s, ann, a.id, { itemId: item })).status, 201);
  assert.equal(s.app.db.prepare('SELECT state FROM items WHERE id = ?').get(item).state, 'live');
  assert.equal(currentVersion(s.ctx, SKILL), before);
  assert.equal((await report(s, bob, b.id, { itemId: item })).status, 201);
  assert.equal(s.app.db.prepare('SELECT state FROM items WHERE id = ?').get(item).state, 'reported');
  assert.equal(currentVersion(s.ctx, SKILL), before + 1);
}));

test('a closed attempt takes no more reports', withApp(async (s) => {
  const ann = s.user('ann');
  const a = await begin(s, ann);
  await s.call('POST', `/api/v1/attempts/${a.id}/submit`, { cookie: ann });
  const r = await report(s, ann, a.id, { itemId: a.paper[0].itemId });
  assert.equal(r.status, 409);
}));
