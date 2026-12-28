import test from 'node:test';
import assert from 'node:assert/strict';
import { guardTarget, landingFor, LANDING_ROLES } from '../web/js/shared/roles.js';

const USERS = [null, { role: 'candidate' }, { role: 'recruiter' }, { role: 'reviewer' }, { role: 'admin' }];
const roleOf = (u) => (u ? u.role : 'guest');

test('every account lands on a screen that lets that account in, so the guard can never loop', () => {
  for (const u of USERS) {
    const to = landingFor(u);
    assert.ok(LANDING_ROLES[to], `${roleOf(u)} lands on ${to}, which must be a known landing`);
    assert.ok(LANDING_ROLES[to].includes(roleOf(u)), `${roleOf(u)} is refused at its own landing ${to}`);
    assert.equal(guardTarget(new URL(to, 'http://x'), LANDING_ROLES[to], u), null);
  }
});

test('the guard sends a guest to the matching sign-in, with a way back', () => {
  const g = (path, roles) => guardTarget(new URL(path, 'http://x'), roles, null);
  assert.equal(g('/exams', ['guest', 'candidate']), null);
  assert.equal(g('/hire', ['recruiter']), '/hire/signin?next=%2Fhire');
  assert.equal(g('/staff/home', ['reviewer', 'admin']), '/staff?next=%2Fstaff%2Fhome');
});

test('the wrong kind of account is sent to its own home', () => {
  const g = (path, roles, role) => guardTarget(new URL(path, 'http://x'), roles, { role });
  assert.equal(g('/staff/home', ['reviewer', 'admin'], 'candidate'), '/');
  assert.equal(g('/staff/home', ['reviewer', 'admin'], 'recruiter'), '/hire');
  assert.equal(g('/', ['guest', 'candidate'], 'admin'), '/staff/home');
  assert.equal(g('/hire', ['recruiter'], 'reviewer'), '/staff/home');
});

test('a "next" address can only name a path on this site, however it is spelled', async () => {
  const { samePath } = await import('../web/js/shared/roles.js');
  for (const ok of ['/', '/passport/share?badge=1', '/exam/result/abc#top']) assert.equal(samePath(ok), ok);
  for (const no of ['https://evil.example', '//evil.example', '/\\evil.example', '/\t/evil.example', '/\n//evil.example', '/.//evil.example', 'evil', '', null, undefined]) assert.equal(samePath(no), '/', JSON.stringify(no));
});
