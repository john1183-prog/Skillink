import test from 'node:test';
import assert from 'node:assert/strict';
import { attempt, ready } from './helpers/credentials.js';
import { browserFamily } from '../server/events.js';

const rows = (s) => s.app.db.prepare('SELECT name, browser, n FROM event_counts ORDER BY name').all().map((r) => ({ ...r }));

test('only listed names are counted, added up, with nothing about who', async () => {
  const s = await ready();
  try {
    for (const name of ['practice_done', 'practice_done']) assert.equal((await s.call('POST', '/api/v1/events', { body: { name } })).status, 204);
    for (const name of ['signup', 'exam_start', 'anything', 5]) assert.equal((await s.call('POST', '/api/v1/events', { body: { name } })).json.error.code, 'bad_event', String(name));
    assert.deepEqual(rows(s), [{ name: 'practice_done', browser: 'other', n: 2 }]);
    assert.deepEqual(s.app.db.prepare('PRAGMA table_info(event_counts)').all().map((c) => c.name), ['day', 'name', 'browser', 'n']);
  } finally { s.close(); }
});

test('exam starts and submissions are counted by the server', async () => {
  const s = await ready();
  try {
    await attempt(s, s.user('ann'), 10);
    assert.deepEqual(rows(s).map((r) => r.name), ['exam_start', 'exam_submit']);
  } finally { s.close(); }
});

test('browsers are grouped by family', () => {
  const cases = { 'Opera Mini/7': 'opera-mini', 'Mozilla SamsungBrowser/2 Chrome/1 Safari': 'samsung', 'Chrome/1 Safari OPR/9': 'opera', 'Chrome/1 Safari Edg/1': 'edge', 'Gecko Firefox/1': 'firefox', 'Chrome/1 Safari': 'chrome', 'Version/1 Safari': 'safari', curl: 'other' };
  for (const [ua, family] of Object.entries(cases)) assert.equal(browserFamily(ua), family, ua);
});
