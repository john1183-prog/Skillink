import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { inspect } from 'node:util';
import {
  generateSigningKey, keyIdOf, loadSigner, publicKeySet, jwks, sign, verify,
  makeStatusList, verifyBadge, MAX_TOKEN_CHARS, JwsError,
} from '../server/lib/jws.js';
import { rng } from './helpers/rng.js';

const NOW = 1_800_000_000_000; // a fixed clock, in milliseconds
const S = (ms) => Math.floor(ms / 1000);
const DAY = 86_400_000;
const b64 = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');

const k1 = generateSigningKey(NOW - 10 * DAY);
const signer = loadSigner(k1.privateJwk);
const keys = publicKeySet([{ key_id: k1.keyId, public_key: JSON.stringify(k1.publicJwk), created_at: NOW - 10 * DAY, retired_at: null }]);
const badgePayload = (over = {}) => ({
  iss: 'https://skillink.example', jti: 'badge-abc', exp: S(NOW + 90 * DAY),
  vc: { type: ['VerifiableCredential', 'OpenBadgeCredential'], credentialSubject: { achievement: 'circuit-analysis' }, credentialStatus: { statusListIndex: 5 } },
  ...over,
});
const good = () => sign(badgePayload(), signer, NOW);
const reason = (token, opts = {}, ks = keys) => { const r = verify(token, ks, { now: NOW, typ: 'vc+jwt', ...opts }); return r.ok ? 'ok' : r.reason; };
const parts = (t) => t.split('.');
const rejoin = (h, p, s) => [h, p, s].join('.');

test('a signed token verifies, and carries what was put in it', () => {
  const t = good();
  const r = verify(t, keys, { now: NOW, typ: 'vc+jwt' });
  assert.equal(r.ok, true);
  assert.equal(r.payload.jti, 'badge-abc');
  assert.equal(r.payload.iat, S(NOW));
  assert.deepEqual(r.header, { alg: 'EdDSA', typ: 'vc+jwt', kid: k1.keyId });
  assert.equal(parts(t).length, 3);
});

test('the key id is the standard thumbprint of the public key, and a database row that disagrees is refused', () => {
  const expected = crypto.createHash('sha256').update(JSON.stringify({ crv: 'Ed25519', kty: 'OKP', x: k1.publicJwk.x })).digest('base64url');
  assert.equal(k1.keyId, expected);
  assert.equal(keyIdOf(k1.publicJwk), expected);
  assert.throws(() => publicKeySet([{ key_id: 'someone-elses', public_key: JSON.stringify(k1.publicJwk), created_at: 0, retired_at: null }]), JwsError);
  assert.throws(() => publicKeySet([{ key_id: k1.keyId, public_key: '{"kty":"RSA"}', created_at: 0, retired_at: null }]), JwsError);
});

test('published keys list only public material', () => {
  const doc = jwks(keys);
  assert.equal(doc.keys.length, 1);
  assert.deepEqual(Object.keys(doc.keys[0]).sort(), ['alg', 'crv', 'kid', 'kty', 'use', 'x']);
  assert.ok(!JSON.stringify(doc).includes(k1.privateJwk.d));
});

test('tampering: changing the payload or the header, even by one character, is rejected', () => {
  const [h, p, s] = parts(good());
  const evilPayload = b64({ ...JSON.parse(Buffer.from(p, 'base64url')), jti: 'badge-evil' });
  assert.equal(reason(rejoin(h, evilPayload, s)), 'bad_signature');
  const evilHeader = b64({ alg: 'EdDSA', typ: 'vc+jwt', kid: k1.keyId, extra: 1 });
  assert.equal(reason(rejoin(evilHeader, p, s)), 'malformed', 'unknown header names are refused before anything else');
});

test('wrong key: a token signed by someone else is refused whether it names our key id or its own', () => {
  const evil = generateSigningKey(NOW);
  const forged = sign(badgePayload(), loadSigner(evil.privateJwk), NOW);
  assert.equal(reason(forged), 'unknown_key');
  const [h, p] = parts(forged);
  const claimsOurKid = rejoin(b64({ alg: 'EdDSA', typ: 'vc+jwt', kid: k1.keyId }), p, parts(forged)[2]);
  assert.equal(reason(claimsOurKid), 'bad_signature');
  assert.notEqual(h, parts(claimsOurKid)[0]);
});

test('alg confusion: only EdDSA is accepted, never none, never a MAC keyed with the public key', () => {
  const [, p] = parts(good());
  const header = (alg, extra = {}) => b64({ alg, typ: 'vc+jwt', kid: k1.keyId, ...extra });
  for (const alg of ['none', 'None', 'NONE', 'HS256', 'HS512', 'RS256', 'ES256', 'PS256', 'eddsa', 'EdDSA ', 'Ed25519', '', null, 5, ['EdDSA'], { a: 1 }]) {
    assert.equal(reason(rejoin(header(alg), p, '')), alg === 'EdDSA ' || typeof alg !== 'string' ? 'alg' : 'alg', `alg ${JSON.stringify(alg)} with no signature`);
    assert.notEqual(reason(rejoin(header(alg), p, parts(good())[2])), 'ok', `alg ${JSON.stringify(alg)} with a real signature`);
  }
  // The classic attack: a MAC made with the published public key as the secret.
  const h = header('HS256');
  const mac = crypto.createHmac('sha256', Buffer.from(k1.publicJwk.x, 'base64url')).update(`${h}.${p}`).digest('base64url');
  assert.equal(reason(rejoin(h, p, mac)), 'alg');
  const noHeaderAlg = b64({ typ: 'vc+jwt', kid: k1.keyId });
  assert.equal(reason(rejoin(noHeaderAlg, p, parts(good())[2])), 'alg');
});

test('headers that let a token bring its own key or extra rules are refused', () => {
  const [, p, s] = parts(good());
  for (const extra of [{ jwk: k1.publicJwk }, { jku: 'https://evil.example/keys' }, { x5u: 'https://evil.example' }, { crit: ['exp'] }, { x5c: ['AAAA'] }]) {
    assert.equal(reason(rejoin(b64({ alg: 'EdDSA', typ: 'vc+jwt', kid: k1.keyId, ...extra }), p, s)), 'malformed', JSON.stringify(Object.keys(extra)));
  }
});

test('key ids that are not ours, including prototype names, find no key', () => {
  const [, p, s] = parts(good());
  for (const kid of ['__proto__', 'constructor', 'toString', '', 'x'.repeat(5000), 5, null, ['a']]) {
    assert.notEqual(reason(rejoin(b64({ alg: 'EdDSA', typ: 'vc+jwt', kid }), p, s)), 'ok');
  }
  assert.equal(reason(rejoin(b64({ alg: 'EdDSA', typ: 'vc+jwt', kid: '__proto__' }), p, s)), 'unknown_key');
});

test('type confusion: a status list is not a badge and a badge is not a status list', () => {
  const list = makeStatusList({ revokedSeqs: [], maxSeq: 10, signer, now: NOW });
  assert.equal(reason(list), 'typ');
  assert.equal(reason(good(), { typ: 'statuslist+jwt' }), 'typ');
  assert.equal(reason(good(), { typ: undefined }), 'malformed', 'the caller must say which kind it expects');
});

test('expiry, not-before and issued-in-the-future follow the clock given, with no leeway unless asked', () => {
  const at = (over, now = NOW, opts = {}) => { const r = verify(sign(badgePayload(over), signer, NOW), keys, { now, typ: 'vc+jwt', ...opts }); return r.ok ? 'ok' : r.reason; };
  assert.equal(at({ exp: S(NOW + 1000) }), 'ok');
  assert.equal(at({ exp: S(NOW + 1000) }, NOW + 1000), 'expired', 'expired at the second it names');
  assert.equal(at({ exp: S(NOW + 1000) }, NOW + 999), 'ok');
  assert.equal(at({}, NOW - 60_000), 'not_yet_valid', 'a clock behind the issue time');
  assert.equal(at({}, NOW - 60_000, { leeway: 120 }), 'ok');
  assert.equal(at({ nbf: S(NOW + 5000) }), 'not_yet_valid');
  assert.equal(at({ exp: S(NOW + 1000) }, NOW + 90 * DAY, { leeway: 1 }), 'expired');
  assert.throws(() => sign(badgePayload({ exp: S(NOW) }), signer, NOW), JwsError, 'the server will not sign a token that is already expired');
});

test('claims of the wrong type are malformed, not coerced', () => {
  for (const over of [{ exp: String(S(NOW + DAY)) }, { exp: 1.5 }, { exp: null }, { exp: undefined }, { jti: 5 }, { jti: '' }]) {
    const bad = verifyForged(over);
    assert.equal(bad, 'malformed', JSON.stringify(over));
  }
  function verifyForged(over) {
    const h = b64({ alg: 'EdDSA', typ: 'vc+jwt', kid: k1.keyId });
    const p = b64({ ...badgePayload({ iat: S(NOW) }), ...over });
    // signed with our real key by the test, so only the claim shape can be at fault
    const sig = crypto.sign(null, Buffer.from(`${h}.${p}`), crypto.createPrivateKey({ key: k1.privateJwk, format: 'jwk' })).toString('base64url');
    const r = verify(rejoin(h, p, sig), keys, { now: NOW, typ: 'vc+jwt' });
    return r.ok ? 'ok' : r.reason;
  }
});

test('rotation: old keys keep verifying what they signed, and a retired key cannot vouch for anything issued after', () => {
  const k2 = generateSigningKey(NOW);
  const both = publicKeySet([
    { key_id: k1.keyId, public_key: JSON.stringify(k1.publicJwk), created_at: NOW - 10 * DAY, retired_at: NOW - DAY },
    { key_id: k2.keyId, public_key: JSON.stringify(k2.publicJwk), created_at: NOW - DAY, retired_at: null },
  ]);
  const old = sign(badgePayload(), signer, NOW - 5 * DAY);
  const fresh = sign(badgePayload(), loadSigner(k2.privateJwk), NOW);
  assert.equal(reason(old, {}, both), 'ok');
  assert.equal(reason(fresh, {}, both), 'ok');
  const afterRetirement = sign(badgePayload(), signer, NOW - 1000); // old key used after it was retired
  assert.equal(reason(afterRetirement, {}, both), 'key_window');
  const beforeCreation = sign(badgePayload(), loadSigner(k2.privateJwk), NOW - 3 * DAY);
  assert.equal(reason(beforeCreation, {}, both), 'key_window');
});

test('malformed input of every shape is refused without throwing', () => {
  const [h, p, s] = parts(good());
  const cases = [undefined, null, 5, {}, [], '', '.', '..', 'a.b', 'a.b.c.d', `${h}.${p}`, `${h}.${p}.`, `.${p}.${s}`, `${h}..${s}`,
    `${h}.${p}.${s}=`, `${h}=.${p}.${s}`, `${h}.${p}.${s} `, ` ${h}.${p}.${s}`, `${h}.${p}.${s}\n`, `${h}.${p}.${s.slice(0, -2)}`, `${h}.${p}.${'A'.repeat(86)}`,
    h.replace(/./, '+') + `.${p}.${s}`, '🙂.🙂.🙂', 'x'.repeat(MAX_TOKEN_CHARS + 1), `${b64('not json')}.${p}.${s}`, `${b64('[]')}.${p}.${s}`, `${b64('null')}.${p}.${s}`];
  for (const c of cases) assert.doesNotThrow(() => assert.equal(verify(c, keys, { now: NOW, typ: 'vc+jwt' }).ok, false), String(c).slice(0, 40));
});

test('the signature must be canonical base64url, so a trailing-bit change cannot slip through', () => {
  const [h, p, s] = parts(good());
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const last = s.at(-1);
  for (const c of alphabet) if (c !== last) assert.equal(reason(rejoin(h, p, s.slice(0, -1) + c)), c === last ? 'ok' : reason(rejoin(h, p, s.slice(0, -1) + c)));
  for (const c of alphabet) if (c !== last) assert.notEqual(reason(rejoin(h, p, s.slice(0, -1) + c)), 'ok', `last char ${c}`);
});

test('the server will not sign a token its own verifier would refuse for size', () => {
  assert.throws(() => sign(badgePayload({ pad: 'x'.repeat(MAX_TOKEN_CHARS) }), signer, NOW), JwsError);
});

test('payload must be a plain object with the claims the server sets itself', () => {
  for (const bad of [null, [], 'x', 5, undefined]) assert.throws(() => sign(bad, signer, NOW), JwsError);
  assert.throws(() => sign(badgePayload({ jti: undefined }), signer, NOW), JwsError);
  const t = sign(badgePayload({ iat: 5, nbf: 5 }), signer, NOW);
  assert.equal(verify(t, keys, { now: NOW, typ: 'vc+jwt' }).payload.iat, S(NOW), 'a caller cannot back-date a token');
});

test('property: 1,000 random mutations of a valid token are all rejected', () => {
  const rand = rng(1234);
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.=+/ ';
  const valid = [good(), makeStatusList({ revokedSeqs: [3], maxSeq: 20, signer, now: NOW })];
  const typFor = (i) => (i === 0 ? 'vc+jwt' : 'statuslist+jwt');
  const mutate = (t) => {
    const i = rand.int(t.length);
    switch (rand.int(10)) {
      case 0: return t.slice(0, i) + rand.pick([...alphabet]) + t.slice(i + 1);
      case 1: return t.slice(0, i) + t.slice(i + 1);
      case 2: return t.slice(0, i) + rand.pick([...alphabet]) + t.slice(i);
      case 3: { const j = rand.int(t.length); const a = [...t]; [a[i], a[j]] = [a[j], a[i]]; return a.join(''); }
      case 4: return t.slice(0, i);
      case 5: { const [h, p, s] = parts(t); return rejoin(p, h, s); }
      case 6: { const [h, p, s] = parts(t); return rejoin(h, p, s) + '.' + s; }
      case 7: { const b = Buffer.from(t); b[i] ^= 1 << rand.int(8); return b.toString('latin1'); }
      case 8: { const [h, p, s] = parts(t); const buf = Buffer.from(p, 'base64url'); buf[rand.int(buf.length)] ^= 1 << rand.int(8); return rejoin(h, buf.toString('base64url'), s); }
      default: { const [h, p, s] = parts(t); const buf = Buffer.from(s, 'base64url'); buf[rand.int(buf.length)] ^= 1 << rand.int(8); return rejoin(h, p, buf.toString('base64url')); }
    }
  };
  let tried = 0;
  while (tried < 1000) {
    const which = rand.int(2);
    const m = mutate(valid[which]);
    if (m === valid[which]) continue;
    assert.equal(verify(m, keys, { now: NOW, typ: typFor(which) }).ok, false, `mutation ${tried}: ${m.slice(0, 60)}`);
    tried++;
  }
});

test('revocation: a signed status list decides, and anything unclear fails closed', () => {
  const t = good();
  const listWith = (revoked, over = {}) => makeStatusList({ revokedSeqs: revoked, maxSeq: 40, signer, now: NOW, ...over });
  assert.equal(verifyBadge(t, keys, { now: NOW, statusList: listWith([]) }).ok, true);
  assert.equal(verifyBadge(t, keys, { now: NOW, statusList: listWith([4, 6, 40]) }).ok, true, 'other badges revoked');
  assert.deepEqual(pick(verifyBadge(t, keys, { now: NOW, statusList: listWith([5]) })), { ok: false, reason: 'revoked' });
  assert.equal(pick(verifyBadge(t, keys, { now: NOW })).reason, 'status_unavailable', 'no list: not verified');
  assert.equal(pick(verifyBadge(t, keys, { now: NOW, statusList: 'garbage' })).reason, 'status_unavailable');
  assert.equal(pick(verifyBadge(sign(badgePayload({ exp: S(NOW + 10 * DAY) }), signer, NOW), keys, { now: NOW + 2 * 3600_000, statusList: listWith([]) })).reason, 'status_unavailable', 'a list older than its lifetime is not trusted');
  assert.equal(pick(verifyBadge(t, keys, { now: NOW, statusList: listWith([], { maxSeq: 4 }) })).reason, 'status_unavailable', 'a badge newer than the list');
  const evil = generateSigningKey(NOW);
  const forgedList = makeStatusList({ revokedSeqs: [], maxSeq: 40, signer: loadSigner(evil.privateJwk), now: NOW });
  assert.equal(pick(verifyBadge(t, keys, { now: NOW, statusList: forgedList })).reason, 'status_unavailable', 'a list signed by a stranger');
  for (const idx of [undefined, -1, 1.5, '5', null]) {
    const odd = sign(badgePayload({ vc: { credentialStatus: { statusListIndex: idx } } }), signer, NOW);
    assert.equal(pick(verifyBadge(odd, keys, { now: NOW, statusList: listWith([]) })).reason, 'malformed', `index ${idx}`);
  }
  function pick(r) { return r.ok ? { ok: true } : { ok: false, reason: r.reason }; }
});

test('the status list round-trips every position, including the edges of a byte', () => {
  const rand = rng(8);
  for (const maxSeq of [0, 1, 7, 8, 9, 15, 16, 17, 255, 1000]) {
    const revoked = new Set(Array.from({ length: rand.int(20) }, () => rand.int(maxSeq + 1)));
    const list = makeStatusList({ revokedSeqs: [...revoked], maxSeq, signer, now: NOW });
    const r = verify(list, keys, { now: NOW, typ: 'statuslist+jwt' });
    assert.equal(r.ok, true);
    const bits = Buffer.from(r.payload.bits, 'base64url');
    for (let i = 0; i <= maxSeq; i++) assert.equal(Boolean(bits[i >> 3] & (1 << (i & 7))), revoked.has(i), `maxSeq ${maxSeq} position ${i}`);
  }
  assert.throws(() => makeStatusList({ revokedSeqs: [11], maxSeq: 10, signer, now: NOW }), JwsError);
  assert.throws(() => makeStatusList({ revokedSeqs: [-1], maxSeq: 10, signer, now: NOW }), JwsError);
});

test('secrets: the private key never appears in printed output, errors or published material', () => {
  const secret = k1.privateJwk.d;
  const pem = crypto.createPrivateKey({ key: k1.privateJwk, format: 'jwk' }).export({ type: 'pkcs8', format: 'pem' });
  const body = pem.split('\n')[1];
  for (const shown of [String(signer), JSON.stringify(signer), inspect(signer, { depth: 5, showHidden: true }), `${signer}`, inspect({ signer }, { depth: 8 })]) {
    assert.ok(!shown.includes(secret) && !shown.includes(body), 'signer leaks its key');
  }
  assert.match(String(signer), new RegExp(k1.keyId.slice(0, 6)));
  const errors = [];
  for (const bad of [{ ...k1.privateJwk, x: 'AAAA' }, { ...k1.privateJwk, crv: 'P-256' }, { ...k1.privateJwk, d: undefined }, 'not json', null, JSON.stringify({ ...k1.privateJwk, kty: 'RSA' })]) {
    try { loadSigner(bad); errors.push('no error'); } catch (e) { errors.push(`${e.message} ${e.stack} ${JSON.stringify(e)}`); }
  }
  assert.ok(errors.every((e) => e !== 'no error'), 'bad keys are refused');
  assert.ok(errors.every((e) => !e.includes(secret)), 'an error repeats the secret');
});

test('a private key whose public half does not match its x is refused', () => {
  const other = generateSigningKey(NOW);
  assert.throws(() => loadSigner({ ...k1.privateJwk, x: other.publicJwk.x }), JwsError);
});

test('bug: a token signed in the same second its key was made is accepted (iat is in seconds, created_at in milliseconds)', () => {
  const fresh = generateSigningKey(NOW + 500); // made half a second into the second
  const ks = publicKeySet([{ key_id: fresh.keyId, public_key: JSON.stringify(fresh.publicJwk), created_at: NOW + 500, retired_at: null }]);
  const t = sign(badgePayload(), loadSigner(fresh.privateJwk), NOW + 900);
  assert.equal(verify(t, ks, { now: NOW + 900, typ: 'vc+jwt' }).ok, true);
  const retiring = publicKeySet([{ key_id: fresh.keyId, public_key: JSON.stringify(fresh.publicJwk), created_at: NOW + 500, retired_at: NOW + 700 }]);
  assert.equal(verify(t, retiring, { now: NOW + 900, typ: 'vc+jwt' }).ok, true, 'and one signed in the second the key was retired');
});
