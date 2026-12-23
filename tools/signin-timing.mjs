// Does the time of a refused sign-in say whether an email has an account? (E25; section 15 of the design lock.)
// Usage: node --no-warnings tools/signin-timing.mjs [rounds]   Real scrypt cost, local server. Exits 1 if any case's
// median differs from the unknown-email median by more than 10% or 10 ms, whichever is larger.
import http from 'node:http';
import { createApp } from '../server/app.js';
import { loadConfig } from '../server/lib/config.js';
import { hashPassword } from '../server/lib/auth.js';

const rounds = Number(process.argv[2]) || 40;
const app = createApp(loadConfig({ NODE_ENV: 'test', MAIL_DRIVER: 'memory', SERVER_SECRET: 's'.repeat(40) }), { dbFile: ':memory:' });
const server = http.createServer(app.handler);
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const hash = await hashPassword('the right long passphrase');
for (const [id, role, h] of [['staff', 'reviewer', hash], ['person', 'candidate', hash], ['codeonly', 'candidate', null]]) {
  app.db.prepare('INSERT INTO users (id, email, created_at, last_seen_at, role, password_hash) VALUES (?, ?, 1, 1, ?, ?)').run(id, `${id}@example.com`, role, h);
}
const CASES = ['nobody', 'staff', 'person', 'codeonly'];
let bad = 0;
for (const path of ['/api/v1/staff/login', '/api/v1/auth/login']) {
  const times = new Map(CASES.map((c) => [c, []]));
  for (let i = -2; i < rounds; i++) {
    // A different order each round, so warm-up and drift fall on every case alike.
    for (let k = 0; k < CASES.length; k++) {
      const who = CASES[(k + i + CASES.length * 2) % CASES.length];
      app.db.exec('DELETE FROM rate_buckets');
      const start = performance.now();
      const res = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' }, body: JSON.stringify({ email: `${who}@example.com`, password: 'a wrong long passphrase' }) });
      await res.text();
      if (res.status !== 401) throw new Error(`${path} ${who}: expected 401, got ${res.status}`);
      if (i >= 0) times.get(who).push(performance.now() - start);
    }
  }
  const median = (a) => a.sort((x, y) => x - y)[a.length >> 1];
  const ref = median(times.get('nobody'));
  for (const c of CASES) {
    const m = median(times.get(c));
    const ok = Math.abs(m - ref) <= Math.max(10, ref * 0.1);
    if (!ok) bad++;
    console.log(`${ok ? 'PASS' : 'FAIL'} ${path} ${c}: median ${m.toFixed(1)} ms`);
  }
}
server.close(); server.closeAllConnections(); app.close();
process.exit(bad ? 1 : 0);
