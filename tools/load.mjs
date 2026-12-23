// Load test (design lock, chat 13 and the launch gate).
//   node tools/load.mjs [candidates] [readers]     a throwaway server on this machine: whole exams while others read
//   node tools/load.mjs --base https://host [readers] [seconds]   a real host: public reads only, nothing is written
// Exits 1 on any failed request, or if a kind of request has a 95th percentile over SLOW_MS. With --errors-only (CI, where
// the machine's speed says nothing about the server) only failed requests fail it.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SLOW_MS = 1000;
const PUBLIC = ['/', '/api/health', '/api/v1/content/catalog', '/.well-known/skillink-keys.json', '/status/badges.json', '/api/v1/jobs'];
const errorsOnly = process.argv.includes('--errors-only');
const args = process.argv.slice(2).filter((a) => a !== '--errors-only');
const times = new Map();
const failures = [];

async function hit(base, label, path, { method = 'GET', cookie, body, ip, expect = [200] } = {}) {
  const start = performance.now();
  try {
    const res = await fetch(base + path, { method, signal: AbortSignal.timeout(30_000), headers: { 'sec-fetch-site': 'same-origin', ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...(ip ? { 'x-forwarded-for': ip } : {}) }, body: body && JSON.stringify(body) });
    const text = await res.text();
    if (!times.has(label)) times.set(label, []);
    times.get(label).push(performance.now() - start);
    if (!expect.includes(res.status)) failures.push(`${label}: ${res.status} ${text.slice(0, 80)}`);
    try { return JSON.parse(text); } catch { return null; }
  } catch (err) { failures.push(`${label}: ${err.message}`); return null; }
}
let visitor = 0;
const address = () => { visitor++; return `10.${(visitor >> 16) & 255}.${(visitor >> 8) & 255}.${visitor & 255}`; };

function report(seconds) {
  let slow = 0, total = 0;
  for (const [label, all] of [...times].sort()) {
    all.sort((a, b) => a - b);
    const q = (p) => all[Math.min(all.length - 1, Math.floor(all.length * p))].toFixed(0);
    total += all.length;
    if (!errorsOnly && Number(q(0.95)) > SLOW_MS) slow++;
    console.log(`${label.padEnd(36)} ${String(all.length).padStart(6)}  p50 ${q(0.5).padStart(5)} ms  p95 ${q(0.95).padStart(5)} ms  max ${q(1).padStart(5)} ms`);
  }
  console.log(`${total} requests in ${seconds.toFixed(1)} s (${(total / seconds).toFixed(0)} a second), ${failures.length} failed, ${slow} kinds too slow`);
  for (const f of failures.slice(0, 10)) console.log('  ' + f);
  return failures.length || slow ? 1 : 0;
}

async function remote(base, readers, seconds) {
  const end = performance.now() + seconds * 1000;
  // One address, so keep under the server's limits: the pages that are limited per address are left out.
  await Promise.all(Array.from({ length: readers }, async (_, n) => {
    for (let i = n; performance.now() < end; i++) await hit(base, PUBLIC[i % PUBLIC.length], PUBLIC[i % PUBLIC.length]);
  }));
  return report(seconds);
}

async function local(candidates, readers) {
  const { openDb } = await import('../server/lib/db.js');
  const { createSession } = await import('../server/lib/auth.js');
  const { answersFor, seedBank } = await import('../test/helpers/exam.js');
  const dir = mkdtempSync(join(tmpdir(), 'sk-load-'));
  const file = join(dir, 'skillink.db');
  const db = openDb(file);
  seedBank(db, 'python-basics', 40);
  const cookies = Array.from({ length: candidates }, (_, i) => {
    db.prepare('INSERT INTO users (id, email, created_at, last_seen_at) VALUES (?, ?, 1, 1)').run(`load${i}`, `load${i}@example.com`);
    return `skillink_sid=${createSession({ db, now: Date.now }, `load${i}`, 'load', 'code').token}`;
  });
  const port = 20_000 + Math.floor(Math.random() * 20_000);
  const server = spawn(process.execPath, ['--no-warnings', 'server/main.js'], { stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, NODE_ENV: 'development', MAIL_DRIVER: 'memory', SERVER_SECRET: 's'.repeat(40), DATA_DIR: dir, PORT: String(port), TRUST_PROXY: '1' } });
  const base = `http://127.0.0.1:${port}`;
  try {
    for (let i = 0; ; i++) {
      try { if ((await fetch(base + '/api/health')).ok) break; } catch { /* not up yet */ }
      if (i > 100) throw new Error('the server did not start');
      await new Promise((r) => setTimeout(r, 100));
    }
    const badgeIds = [], states = {};
    let running = true;
    const start = performance.now();
    const reading = Array.from({ length: readers }, async (_, n) => {
      for (let i = n; running; i++) {
        const badge = badgeIds.length && i % 3 === 0 ? badgeIds[i % badgeIds.length] : null;
        if (badge) await hit(base, '/b/:id', `/b/${badge}`, { ip: address() });
        else await hit(base, PUBLIC[i % PUBLIC.length], PUBLIC[i % PUBLIC.length], { ip: address() });
      }
    });
    // In two waves. The script touches the database only between them: a write that waits for the server's lock would
    // stall this process and be measured as the server's time.
    const sitting = (await Promise.all(cookies.map(async (cookie) => {
      const ip = address();
      const started = await hit(base, 'start exam', '/api/v1/attempts', { method: 'POST', cookie, ip, body: { skillId: 'python-basics' }, expect: [201] });
      return started?.attempt?.id && { cookie, ip, id: started.attempt.id };
    }))).filter(Boolean);
    // As if ten minutes had passed: a paper finished in a second is rightly held, and then no badge would be made.
    db.exec('UPDATE attempts SET issued_at = issued_at - 600000');
    for (const c of sitting) c.answers = answersFor(db, c.id, 99);
    await Promise.all(sitting.map(async ({ cookie, ip, id, answers }) => {
      for (const answer of answers) await hit(base, 'save answer', `/api/v1/attempts/${id}/answers`, { method: 'PUT', cookie, ip, body: { answers: [answer] } });
      const done = await hit(base, 'submit exam', `/api/v1/attempts/${id}/submit`, { method: 'POST', cookie, ip });
      states[done?.state] = (states[done?.state] ?? 0) + 1;
      const result = await hit(base, 'result', `/api/v1/attempts/${id}/result`, { cookie, ip });
      if (result?.badgeId) badgeIds.push(result.badgeId);
    }));
    running = false;
    await Promise.all(reading);
    console.log(`${candidates} exams at once with ${readers} readers; results ${JSON.stringify(states)}, ${badgeIds.length} badges`);
    return report((performance.now() - start) / 1000);
  } finally {
    server.kill();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
}


process.exit(args[0] === '--base'
  ? await remote(args[1].replace(/\/+$/, ''), Number(args[2]) || 10, Number(args[3]) || 30)
  : await local(Number(args[0]) || 50, Number(args[1]) || 20));
