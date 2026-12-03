import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
const have = (cmd) => { try { execFileSync('sh', ['-c', `command -v ${cmd}`]); return true; } catch { return false; } };
const skip = !have('bash') || !have('curl') ? 'needs bash and curl' : false;
const field = (out, place, key) => Number(out.split('\n').find((l) => l.startsWith(`RESULT place=${place} `)).match(new RegExp(`${key}=(\\d+)`))[1]);

test('rtt.sh: the median and percentile maths is right', { skip }, async () => {
  const { stdout } = await run('bash', ['tools/rtt.sh'], { env: { ...process.env, RTT_SELFTEST: '1' } });
  assert.deepEqual(stdout.trim().split('\n'), ['3', '19', '20', '1', '15']);
});

test('rtt.sh: times fast and slow servers, reports a dead one, and prints lines a later chat can parse', { skip }, async () => {
  const serve = (delay) => new Promise((resolve) => {
    const s = http.createServer((req, res) => setTimeout(() => res.end('ok'), delay));
    s.listen(0, '127.0.0.1', () => resolve(s));
  });
  const fast = await serve(0);
  const slow = await serve(120);
  try {
    const url = (s) => `http://127.0.0.1:${s.address().port}/`;
    const env = { ...process.env, RTT_COUNT: '4', RTT_TARGETS: `fast=${url(fast)} slow=${url(slow)} dead=http://127.0.0.1:1/` };
    const { stdout } = await run('bash', ['tools/rtt.sh', 'unit test'], { env });
    assert.match(stdout, /label=unit test/);
    assert.equal(field(stdout, 'fast', 'ok'), 4);
    assert.match(stdout, /RESULT place=dead ok=0\/4 /);
    assert.ok(field(stdout, 'slow', 'ttfb_med') >= 100, 'the 120 ms server shows up as at least 100 ms to the first byte');
    assert.ok(field(stdout, 'fast', 'ttfb_med') < 80, 'the instant server does not');
  } finally { fast.close(); slow.close(); }
});

test('rtt.sh: exits with an error when every sample fails', { skip }, async () => {
  const env = { ...process.env, RTT_COUNT: '2', RTT_TARGETS: 'dead=http://127.0.0.1:1/' };
  await assert.rejects(run('bash', ['tools/rtt.sh'], { env }), (err) => err.code === 1 && /Every sample failed/.test(err.stderr));
});
