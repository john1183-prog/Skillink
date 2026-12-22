import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DAY } from './helpers/exam.js';
import { attempt, badgesOf, ready } from './helpers/credentials.js';
import { reissueCompromised, revokeBadge, statusList } from '../server/credentials/badges.js';
import { keySet, keysDocument, markCompromised, registerKey } from '../server/credentials/keys.js';
import { generateSigningKey, loadSigner, sign, verifyBadge } from '../server/lib/jws.js';
import { openDb } from '../server/lib/db.js';

const verdict = (s, jws) => { const r = verifyBadge(jws, keySet(s.ctx), { now: s.clock.t, statusList: statusList(s.ctx).token }); return r.ok ? 'ok' : r.reason; };
const rotate = (s) => {
  const k = generateSigningKey(s.clock.t);
  const signer = loadSigner(k.privateJwk);
  registerKey(s.ctx, { signer, publicJwk: k.publicJwk });
  s.ctx.signer = signer;
  s.ctx.statusCache = null;
  return signer;
};

test('a compromised key vouches for nothing, and current badges are signed again with the new key', async () => {
  const s = await ready();
  try {
    await attempt(s, s.user('ann'), 10);
    const before = badgesOf(s)[0];
    const old = s.ctx.signer;
    // What a thief can do with the key: sign a badge dated before the key was retired.
    const forged = sign({ jti: 'forged', exp: Math.floor(s.clock.t / 1000) + 999, vc: { credentialStatus: { statusListIndex: before.seq } } }, old, s.clock.t);
    s.clock.t += DAY;
    markCompromised(s.ctx, old.keyId);
    assert.equal(reissueCompromised(s.ctx), 0, 'never sign again with the compromised key itself');
    const fresh = rotate(s);
    assert.equal(verdict(s, forged), 'unknown_key');
    assert.equal(verdict(s, before.jws), 'unknown_key');
    assert.ok(!keysDocument(s.ctx).keys.some((k) => k.kid === old.keyId), 'left out of the public keys');
    assert.equal(reissueCompromised(s.ctx), 1);
    const after = badgesOf(s)[0];
    assert.deepEqual([after.id, after.seq, after.issued_at, after.expires_at, after.key_id], [before.id, before.seq, before.issued_at, before.expires_at, fresh.keyId]);
    assert.equal(verdict(s, after.jws), 'ok');
    assert.equal(reissueCompromised(s.ctx), 0, 'safe to run again');
    assert.equal(s.app.db.prepare("SELECT COUNT(*) n FROM audit_log WHERE action = 'badge.reissued'").get().n, 1);
  } finally { s.close(); }
});

test('signing again never brings back a withdrawn badge, and leaves an ended one alone', async () => {
  const s = await ready();
  try {
    await attempt(s, s.user('ann'), 10);
    await attempt(s, s.user('bob'), 10);
    const [a, b] = badgesOf(s);
    revokeBadge(s.ctx, { badgeId: a.id, actor: { id: 'x', role: 'admin' }, reason: 'Shared answers.' });
    s.app.db.prepare('UPDATE badges SET expires_at = ? WHERE seq = ?').run(s.clock.t + 1000, b.seq);
    s.clock.t += DAY;
    markCompromised(s.ctx, s.ctx.signer.keyId);
    rotate(s);
    assert.equal(reissueCompromised(s.ctx), 1);
    const rows = badgesOf(s);
    assert.equal(verdict(s, rows.find((r) => r.seq === a.seq).jws), 'revoked');
    assert.equal(rows.find((r) => r.seq === b.seq).jws, b.jws);
  } finally { s.close(); }
});

test('the script lists the keys, needs --yes, and refuses a key it does not know', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sk-key-'));
  try {
    const db = openDb(join(dir, 'skillink.db'));
    const k = generateSigningKey();
    registerKey({ db, now: Date.now }, { signer: loadSigner(k.privateJwk), publicJwk: k.publicJwk });
    db.close();
    const env = { ...process.env, DATA_DIR: dir, NODE_ENV: 'development' };
    const run = (...args) => spawnSync(process.execPath, ['scripts/key-compromised.js', ...args], { env, encoding: 'utf8' });
    assert.ok(execFileSync(process.execPath, ['scripts/key-compromised.js'], { env, encoding: 'utf8' }).includes(k.keyId));
    assert.equal(run(k.keyId).status, 1, 'without --yes nothing changes');
    assert.equal(run('nope', '--yes').status, 1);
    assert.equal(run(k.keyId, '--yes').status, 0);
    const after = openDb(join(dir, 'skillink.db'));
    assert.ok(after.prepare('SELECT compromised_at FROM signing_keys').get().compromised_at);
    after.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
