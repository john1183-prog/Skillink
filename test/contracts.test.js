import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createApp } from '../server/app.js';
import { loadConfig } from '../server/lib/config.js';
import { ENDPOINTS, ROLE_COLUMNS, OWNERSHIP, rolesOf } from '../server/contract.js';
import { render } from '../scripts/gen-contracts.js';

test('the generated documents are up to date (run: node scripts/gen-contracts.js)', () => {
  for (const [path, text] of Object.entries(render())) {
    const onDisk = readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
    assert.equal(onDisk, text.endsWith('\n') ? text : text + '\n', `${path} is stale`);
  }
});

test('every endpoint row is complete and consistent', () => {
  const ids = new Set();
  const keys = new Set();
  for (const e of ENDPOINTS) {
    assert.ok(!ids.has(e.id), `${e.id} is unique`); ids.add(e.id);
    const key = `${e.method} ${e.path}`;
    assert.ok(!keys.has(key), `${key} is unique`); keys.add(key);
    assert.ok(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(e.method), key);
    assert.match(e.path, /^\/[A-Za-z0-9_\-./:]*$/, `${key} path`);
    assert.ok(rolesOf(e)?.every((r) => ROLE_COLUMNS.includes(r)), `${key} who`);
    assert.ok(e.own in OWNERSHIP, `${key} ownership`);
    assert.ok(Number.isInteger(e.chat) && e.chat >= 0, `${key} chat`);
    assert.ok(e.res.length > 0, `${key} response`);
    for (const err of e.errors) assert.match(err, /^[a-z]+(_[a-z]+)* \d{3}( .*)?$/, `${key} error "${err}"`);
    if (e.path.includes('/staff/')) assert.ok(['staff', 'admin'].includes(e.who) || e.id.startsWith('staff.'), `${key} staff endpoints are staff only`);
    if (e.own === 'owner') assert.match(e.path, /:\w+/, `${key} an owner rule needs an id in the path`);
    if (e.own === 'employer') assert.equal(e.who, 'approved', `${key} employer data is for approved recruiters`);
    if (e.own === 'staff') assert.ok(['staff', 'admin'].includes(e.who), `${key}`);
    if (e.method !== 'GET') assert.ok(!/^\/(p|b)\//.test(e.path), `${key} public pages are read-only`);
  }
});

test('the built flag matches the router exactly', () => {
  const config = loadConfig({ NODE_ENV: 'test', MAIL_DRIVER: 'memory', SERVER_SECRET: 's'.repeat(40) });
  const app = createApp(config, { dbFile: ':memory:' });
  const routed = app.routes.map((r) => `${r.method} ${r.path}`).sort();
  app.close();
  const built = ENDPOINTS.filter((e) => e.built).map((e) => `${e.method} ${e.path}`).sort();
  assert.deepEqual(routed, built, 'flip `built` in server/contract.js when a route is added to server/routes.js');
});
