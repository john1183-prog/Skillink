import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { loadSigner, publicKeySet, sign, verify } from '../server/lib/jws.js';

test('make-signing-key prints a private key and a matching public row, and they work together', () => {
  const out = execFileSync('node', ['scripts/make-signing-key.js'], { encoding: 'utf8' }).split('\n');
  const priv = JSON.parse(out[1]);
  const row = JSON.parse(out[4]);
  assert.ok(priv.d && !row.public_key.includes(priv.d), 'the public row has no private part');
  const signer = loadSigner(priv);
  assert.equal(signer.keyId, row.key_id);
  const now = Date.now();
  const token = sign({ jti: 't', exp: Math.floor(now / 1000) + 60 }, signer, now);
  assert.equal(verify(token, publicKeySet([row]), { now, typ: 'vc+jwt' }).ok, true);
});
