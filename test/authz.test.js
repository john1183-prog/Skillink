import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../server/app.js';
import { loadConfig } from '../server/lib/config.js';
import { ENDPOINTS, ROLE_COLUMNS, rolesOf } from '../server/contract.js';

// One authorisation test per endpoint in server/contract.js. An endpoint that is not built yet is a TODO stub
// that fails on purpose until the builder writes the real checks. A built endpoint is checked for real.
async function boot() {
  const config = loadConfig({ NODE_ENV: 'test', MAIL_DRIVER: 'memory', SERVER_SECRET: 's'.repeat(40) });
  const app = createApp(config, { dbFile: ':memory:', scrypt: { N: 1024, r: 8, p: 1 } });
  const server = http.createServer(app.handler);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { base: `http://127.0.0.1:${server.address().port}`, close: () => { server.close(); server.closeAllConnections(); app.close(); } };
}

for (const ep of ENDPOINTS) {
  const label = `${ep.method} ${ep.path} | who: ${ep.who} | owns: ${ep.own}`;
  if (!ep.built) {
    test(label, { todo: `built in chat ${ep.chat}` }, () => assert.fail('write the authorisation checks together with the endpoint'));
    continue;
  }
  test(label, async (t) => {
    const s = await boot();
    try {
      const hasBody = !['GET', 'DELETE'].includes(ep.method);
      const res = await fetch(s.base + ep.path.replace(/:\w+/g, 'x'), { method: ep.method, headers: hasBody ? { 'content-type': 'application/json' } : {}, body: hasBody ? '{}' : undefined });
      const body = await res.json().catch(() => ({}));
      if (rolesOf(ep).includes('guest')) {
        assert.notEqual(body.error?.code, 'unauthorized', 'a guest may call this');
      } else {
        assert.equal(res.status, 401);
        assert.equal(body.error?.code, 'unauthorized');
      }
    } finally { s.close(); }
    if (ROLE_COLUMNS.slice(1).some((r) => !rolesOf(ep).includes(r))) {
      await t.test('a signed-in caller of a role not listed gets 403 forbidden_role', { todo: 'needRole lands in chat 2' }, () => assert.fail('needRole does not exist yet'));
    }
  });
}
