import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { clock, ago, say, DAY } from '../web/js/ui/staff-kit.js';

const web = (p) => readFileSync(new URL(`../web/${p}`, import.meta.url), 'utf8');

test('every staff menu link has a route and a screen file, and every staff route is in the menu', () => {
  const nav = web('js/ui/staff-nav.js');
  const links = [...nav.matchAll(/\['(\/staff\/[a-z]+)', '[^']+'\]/g)].map((m) => m[1]);
  const main = web('js/main.js');
  const routes = [...main.matchAll(/route\('(\/staff\/[a-z]+)', \(\) => import\('\.\/features\/([a-z-]+\.js)'\), STAFF_ROLES\)/g)];
  assert.deepEqual(links.sort(), routes.map((r) => r[1]).sort());
  for (const [, , file] of routes) assert.ok(existsSync(new URL(`../web/js/features/${file}`, import.meta.url)), file);
  assert.ok(links.length >= 9);
});

test('the menu keeps the administrator tools for administrators', () => {
  const nav = web('js/ui/staff-nav.js');
  assert.match(nav, /user\.role === 'admin' \? \[\.\.\.LINKS, \.\.\.ADMIN\] : LINKS/);
  for (const p of ['employers', 'jobs', 'revoke', 'audit']) assert.ok(new RegExp(`ADMIN = [^;]*/staff/${p}`).test(nav), p);
});

test('the 14-day clock reads in plain words', () => {
  assert.equal(clock({ late: false, daysLeft: 14 }), '14 days left');
  assert.equal(clock({ late: false, daysLeft: 1 }), '1 day left');
  assert.equal(clock({ late: true, daysLeft: -1 }), 'Late by 1 day');
  assert.equal(clock({ late: true, daysLeft: -3 }), 'Late by 3 days');
  const now = 100 * DAY;
  assert.deepEqual([ago(now - 1000, now), ago(now - DAY, now), ago(now - 5 * DAY, now)], ['today', 'yesterday', '5 days ago']);
});

test('an error shows the server\u2019s own words, or a calm fallback, or says there is no connection', () => {
  assert.equal(say({ status: 400, data: { error: { message: 'Write the reason.' } } }), 'Write the reason.');
  assert.equal(say({ status: 500, data: null }), 'Something went wrong. Try again.');
  assert.equal(say({ status: 0, data: null }), 'No connection. Try again.');
});

test('staff screens write what people typed as text, never as markup', () => {
  for (const f of ['staff-queue', 'staff-employers', 'staff-jobs', 'staff-audit', 'staff-revoke']) assert.doesNotMatch(web(`js/features/${f}.js`), /innerHTML|insertAdjacentHTML|outerHTML/, f);
  assert.doesNotMatch(web('js/ui/staff-kit.js'), /innerHTML|insertAdjacentHTML/);
});
