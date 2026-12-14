import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, MIN } from './helpers/exam.js';
import { STAFF_IDLE_MS } from '../server/lib/auth.js';

// Chat 10, E107: a staff session ends after 30 minutes without a request, as well as after 12 hours in all.
test('the idle limit is 30 minutes', () => assert.equal(STAFF_IDLE_MS, 30 * MIN));

test('a staff session that sits idle for 30 minutes is gone, and a busy one is kept', async () => {
  const s = await boot();
  try {
    const idle = s.user('rev-idle', 'reviewer');
    const busy = s.user('rev-busy', 'reviewer');
    assert.equal((await s.call('GET', '/api/v1/staff/content/report', { cookie: idle })).status, 200);
    assert.equal((await s.call('GET', '/api/v1/staff/content/report', { cookie: busy })).status, 200);
    // The busy one keeps working every 20 minutes for three hours; the idle one is left alone.
    for (let i = 0; i < 9; i++) {
      s.clock.t += 20 * MIN;
      assert.equal((await s.call('GET', '/api/v1/staff/content/report', { cookie: busy })).status, 200, `busy request ${i}`);
    }
    const gone = await s.call('GET', '/api/v1/staff/content/report', { cookie: idle });
    assert.equal(gone.status, 401);
    assert.equal(s.app.db.prepare("SELECT COUNT(*) n FROM sessions WHERE user_id = 'rev-idle'").get().n, 0, 'the idle session row is deleted');
  } finally { s.close(); }
});

test('exactly 30 minutes idle is still allowed; one millisecond more is not', async () => {
  const s = await boot();
  try {
    const c = s.user('rev-edge', 'admin');
    await s.call('GET', '/api/v1/staff/content/report', { cookie: c });
    s.clock.t += STAFF_IDLE_MS;
    assert.equal((await s.call('GET', '/api/v1/staff/content/report', { cookie: c })).status, 200);
    s.clock.t += STAFF_IDLE_MS + 1;
    assert.equal((await s.call('GET', '/api/v1/staff/content/report', { cookie: c })).status, 401);
  } finally { s.close(); }
});

test('activity never stretches the 12-hour limit', async () => {
  const s = await boot();
  try {
    const c = s.user('rev-long', 'reviewer');
    for (let i = 0; i < 24; i++) { s.clock.t += 29 * MIN; await s.call('GET', '/api/v1/staff/content/report', { cookie: c }); }
    s.clock.t += 29 * MIN; // 12 hours and 29 minutes after sign-in, with a request every 29 minutes
    assert.equal((await s.call('GET', '/api/v1/staff/content/report', { cookie: c })).status, 401);
  } finally { s.close(); }
});

test('a student session is not given the staff idle limit', async () => {
  const s = await boot();
  try {
    const c = s.user('stu-idle', 'candidate');
    s.clock.t += 3 * 60 * MIN;
    assert.equal((await s.call('GET', '/api/v1/me', { cookie: c })).status, 200);
  } finally { s.close(); }
});
