import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../server/app.js';
import { createSession } from '../server/lib/auth.js';
import { loadConfig } from '../server/lib/config.js';
import { ENDPOINTS, rolesOf } from '../server/contract.js';

// One authorisation test per endpoint in server/contract.js. An endpoint that is not built yet is a TODO stub
// that fails on purpose until the builder writes the real checks. A built endpoint is checked for real.
async function boot() {
  const config = loadConfig({ NODE_ENV: 'test', MAIL_DRIVER: 'memory', SERVER_SECRET: 's'.repeat(40) });
  const app = createApp(config, { dbFile: ':memory:', scrypt: { N: 1024, r: 8, p: 1 } });
  const server = http.createServer(app.handler);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { app, base: `http://127.0.0.1:${server.address().port}`, close: () => { server.close(); server.closeAllConnections(); app.close(); } };
}

for (const ep of ENDPOINTS) {
  const label = `${ep.method} ${ep.path} | who: ${ep.who} | owns: ${ep.own}`;
  if (!ep.built) {
    test(label, { todo: `built in chat ${ep.chat}` }, () => assert.fail('write the authorisation checks together with the endpoint'));
    continue;
  }
  test(label, async () => {
    const hasBody = !['GET', 'DELETE'].includes(ep.method);
    const url = (s) => s.base + ep.path.replace(/:\w+/g, 'x');
    const call = async (s, cookie) => {
      const res = await fetch(url(s), { method: ep.method, headers: { 'sec-fetch-site': 'same-origin', ...(hasBody ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: hasBody ? '{}' : undefined });
      return { status: res.status, body: await res.json().catch(() => ({})) };
    };
    // A guest.
    let s = await boot();
    try {
      const { status, body } = await call(s);
      if (rolesOf(ep).includes('guest')) assert.notEqual(body.error?.code, 'unauthorized', 'a guest may call this');
      else { assert.equal(status, 401); assert.equal(body.error?.code, 'unauthorized'); }
    } finally { s.close(); }
    // Every signed-in role that a session can have today. A fresh app each time, because some endpoints delete the caller.
    for (const role of ['candidate', 'recruiter', 'approved', 'reviewer', 'admin']) { // 'approved' is a recruiter whose employer is approved
      s = await boot();
      try {
        s.app.db.prepare('INSERT INTO users (id, email, created_at, last_seen_at, role) VALUES (?, ?, 1, 1, ?)').run(role, `${role}@example.com`, role === 'approved' ? 'recruiter' : role);
        if (role === 'approved') s.app.db.prepare("INSERT INTO employers (id, state, owner_id, name, website, hiring_for, role_title, created_at, updated_at) VALUES ('emp-a', 'approved', 'approved', 'Acme Ltd', 'https://acme.example', 'clerks', 'HR', 1, 1)").run();
        // Staff accounts get a session from the staff door, the only kind staff endpoints accept (E25).
        const cookie = `skillink_sid=${createSession({ db: s.app.db, now: Date.now }, role, 'test', ['reviewer', 'admin'].includes(role) ? 'staff' : 'code').token}`;
        const { status, body } = await call(s, cookie);
        const allowed = rolesOf(ep).includes(role);
        // An unapproved recruiter is let through the role check on approved-only rows and told why they cannot go on (E125).
        if (role === 'recruiter' && !allowed && rolesOf(ep).includes('approved')) { assert.equal(status, 403); assert.equal(body.error?.code, 'employer_not_approved'); }
        else if (allowed) assert.ok(!['unauthorized', 'forbidden_role'].includes(body.error?.code), `${role} may call this, got ${status} ${body.error?.code}`);
        else { assert.equal(status, 403, `${role} must be refused`); assert.equal(body.error?.code, 'forbidden_role'); }
      } finally { s.close(); }
    }
  });
}
