// The two exam-engine gates (chat 5). Run: node tools/exam-gates.mjs load | kill | all
//   load: 200 candidates at once against a real server process on a real database file. Every answer is saved on its own,
//         the way the runner saves them. The 95th percentile of an answer save must stay under 100 ms. The candidates start over
//         3 seconds, as real people do not all tap at once; a slow measurement is taken again after a pause and the gate fails only when three
//         in a row are slow (E71). A run with no pause and no stagger is printed as a stress number and not gated.
//   kill: the server is killed with SIGKILL in the middle of heavy answer saving, restarted, and every answer the server
//         said it had saved must still be there, byte for byte. Then the attempts are submitted and marked.
// The server runs in its own process, so the clients do not share its event loop. Nothing here is shipped to phones.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDb } from '../server/lib/db.js';
import { createSession } from '../server/lib/auth.js';
import { answersFor, seedBank } from '../test/helpers/exam.js';
import { LIMIT_MS, PAUSE_MS, loadVerdict, needsAnother } from './gate-rules.mjs';

const SKILL = 'python-basics';
const mode = process.argv[2] || 'all';
const p = (xs, q) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function prepare(dir, users) {
  const db = openDb(join(dir, 'skillink.db'));
  seedBank(db, SKILL, 60);
  const ctx = { db, now: Date.now };
  const cookies = [];
  for (let i = 0; i < users; i++) {
    db.prepare("INSERT INTO users (id, email, created_at, last_seen_at, role) VALUES (?, ?, 1, 1, 'candidate')").run(`u${i}`, `u${i}@example.com`);
    cookies.push(`skillink_sid=${createSession(ctx, `u${i}`, 'gate', 'code').token}`);
  }
  db.close();
  return cookies;
}

async function boot(dir, port) {
  const child = spawn(process.execPath, ['--no-warnings', 'server/main.js'], { env: { ...process.env, PORT: String(port), DATA_DIR: dir, TRUST_PROXY: '1', MAIL_DRIVER: 'memory', SERVER_SECRET: 'g'.repeat(40) }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((res, rej) => { child.stdout.on('data', (d) => { if (String(d).includes('running')) res(); }); child.on('exit', () => rej(new Error('server exited'))); setTimeout(() => rej(new Error('server did not start')), 15_000); });
  return child;
}

const api = (port, cookie, ip) => async (method, path, body) => {
  const t = performance.now();
  const res = await fetch(`http://127.0.0.1:${port}${path}`, { method, headers: { 'sec-fetch-site': 'same-origin', 'x-forwarded-for': ip, cookie, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json().catch(() => null), ms: performance.now() - t };
};

// think: the pause between one candidate's saves, in ms [min, max]. A real candidate saves about once every two minutes, so the
// paced run (300 to 1200 ms) already offers about a hundred times the real rate. stagger: the candidates' starts are spread over
// this many ms (the paced run, 3000), because people do not all tap Start in the same millisecond; the zero-pause stress run uses
// 0 and stays a thundering herd. A measurement returns { p95, bad } and prints its numbers.
async function measure(think, stagger) {
  const N = 200;
  const dir = mkdtempSync(join(tmpdir(), 'skillink-load-'));
  const port = 18_000 + Math.floor(Math.random() * 1000);
  const cookies = prepare(dir, N);
  const child = await boot(dir, port);
  try {
    const saves = []; const starts = []; const submits = []; let bad = 0;
    await Promise.all(cookies.map(async (c, i) => {
      const call = api(port, c, `10.0.${Math.floor(i / 250)}.${i % 250}`);
      if (stagger) await sleep(Math.random() * stagger);
      const s = await call('POST', '/api/v1/attempts', { skillId: SKILL });
      starts.push(s.ms);
      if (s.status !== 201) { bad++; return; }
      const id = s.json.attempt.id;
      const reader = new DatabaseSync(join(dir, 'skillink.db'), { readOnly: true });
      const answers = answersFor(reader, id, 5, { elapsedMs: 100 });
      reader.close();
      let seq = 0;
      for (const a of answers) { if (think[1]) await sleep(think[0] + Math.random() * (think[1] - think[0])); const r = await call('PUT', `/api/v1/attempts/${id}/answers`, { answers: [{ ...a, seq: ++seq }] }); saves.push(r.ms); if (r.status !== 200) bad++; }
      const r = await call('POST', `/api/v1/attempts/${id}/submit`); submits.push(r.ms);
      if (r.status !== 200 || r.json.score !== 50) bad++;
    }));
    const row = (name, xs) => console.log(`${name.padEnd(8)} n=${String(xs.length).padStart(5)}  p50=${p(xs, 0.5).toFixed(1)} ms  p95=${p(xs, 0.95).toFixed(1)} ms  p99=${p(xs, 0.99).toFixed(1)} ms  max=${Math.max(...xs).toFixed(1)} ms`);
    row('start', starts); row('save', saves); row('submit', submits);
    return { p95: p(saves, 0.95), bad };
  } finally { child.kill('SIGKILL'); rmSync(dir, { recursive: true, force: true }); }
}

// The gated run: measured again when slow, and failed only on the verdict of tools/gate-rules.mjs.
async function load() {
  const runs = [];
  do {
    if (runs.length) { console.log(`answer save p95 ${runs[runs.length - 1].p95.toFixed(1)} ms is over the limit with no bad response: pausing ${PAUSE_MS / 1000} s, then measuring again (E75)`); await new Promise((r) => setTimeout(r, PAUSE_MS)); }
    runs.push(await measure([300, 1200], 3000));
    console.log(`bad responses: ${runs[runs.length - 1].bad}; answer save p95 ${runs[runs.length - 1].p95.toFixed(1)} ms (gate: under ${LIMIT_MS} ms)`);
  } while (needsAnother(runs));
  const v = loadVerdict(runs);
  if (!v.ok) why(v.why);
  return v.ok;
}

// The thundering herd: no pause and no stagger. Only a bad response fails it.
async function stress() {
  const r = await measure([0, 0], 0);
  console.log(`bad responses: ${r.bad}; answer save p95 ${r.p95.toFixed(1)} ms (stress number, not gated)`);
  if (r.bad) why(`stress: ${r.bad} bad responses, answer save p95 ${r.p95.toFixed(1)} ms (no time gate, only bad responses fail it)`);
  return r.bad === 0;
}

async function kill() {
  const N = 20;
  const dir = mkdtempSync(join(tmpdir(), 'skillink-kill-'));
  const port = 19_000 + Math.floor(Math.random() * 1000);
  const cookies = prepare(dir, N);
  let child = await boot(dir, port);
  try {
    const acked = new Map(); // user:item -> { seq, response } the server said it had saved
    const ids = []; let stop = false;
    const calls = cookies.map((c, i) => api(port, c, `10.1.0.${i + 1}`));
    for (let i = 0; i < N; i++) { const r = await calls[i]('POST', '/api/v1/attempts', { skillId: SKILL }); ids.push(r.json.attempt.id); }
    const reader = new DatabaseSync(join(dir, 'skillink.db'), { readOnly: true });
    const sets = ids.map((id) => [answersFor(reader, id, 10, { elapsedMs: 1000 }), answersFor(reader, id, 0, { elapsedMs: 1000 })]);
    reader.close();
    const writers = calls.map(async (call, i) => {
      for (let seq = 1; !stop; seq++) {
        const a = sets[i][seq % 2][seq % 10];
        try {
          const r = await call('PUT', `/api/v1/attempts/${ids[i]}/answers`, { answers: [{ ...a, seq }] });
          if (r.status === 200) acked.set(`${i}:${a.itemId}`, { seq, response: JSON.stringify(a.response) });
        } catch { /* the server was killed under this request: not acknowledged */ }
      }
    });
    await sleep(700);
    child.kill('SIGKILL'); // in the middle of the writing
    await new Promise((r) => child.once('exit', r));
    await sleep(100); stop = true; await Promise.all(writers);
    console.log(`killed with ${acked.size} acknowledged answers across ${N} attempts`);
    const check = new DatabaseSync(join(dir, 'skillink.db'), { readOnly: true });
    const integrity = check.prepare('PRAGMA integrity_check').get().integrity_check;
    check.close();
    child = await boot(dir, port);
    let lost = 0; let older = 0;
    for (let i = 0; i < N; i++) {
      const r = await calls[i]('GET', `/api/v1/attempts/${ids[i]}`);
      if (r.status !== 200 || r.json.attempt.state !== 'in_progress') { lost++; continue; }
      const saved = new Map(r.json.attempt.answers.map((a) => [a.itemId, a]));
      for (const [k, v] of acked) { if (!k.startsWith(`${i}:`)) continue; const got = saved.get(k.slice(k.indexOf(':') + 1)); if (!got || got.seq < v.seq) lost++; else if (got.seq === v.seq && JSON.stringify(got.response) !== v.response) older++; }
    }
    let marked = 0;
    for (let i = 0; i < N; i++) { const r = await calls[i]('POST', `/api/v1/attempts/${ids[i]}/submit`); if (r.status === 200 && ['final', 'held'].includes(r.json.state)) marked++; }
    console.log(`integrity_check: ${integrity}; acknowledged answers lost: ${lost}; changed: ${older}; attempts resumed and marked after restart: ${marked}/${N}`);
    const ok = integrity === 'ok' && lost === 0 && older === 0 && marked === N;
    if (!ok) why(`kill: integrity ${integrity}, lost ${lost}, changed ${older}, marked ${marked}/${N}`);
    return ok;
  } finally { child.kill('SIGKILL'); rmSync(dir, { recursive: true, force: true }); }
}

// A failing gate says why on the log and as a workflow annotation, which the GitHub API returns without the raw log.
const why = (text) => { console.log(`GATE FAILED: ${text}`); console.log(`::error title=exam-gates::${text}`); };
const results = [];
if (mode === 'load' || mode === 'all') { console.log('== 200 concurrent attempts, starts spread over 3 s, paced like fast candidates =='); results.push(await load()); }
if (mode === 'stress' || mode === 'all') { console.log('== stress: the same 200 with no pause at all (not gated) =='); results.push(await stress()); }
if (mode === 'kill' || mode === 'all') { console.log('== kill the server mid-attempt =='); results.push(await kill()); }
console.log(results.every(Boolean) ? 'GATES PASSED' : 'GATES FAILED');
process.exit(results.every(Boolean) ? 0 : 1);
