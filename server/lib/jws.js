// Signed badges (decision E4): Ed25519 through Node's built-in crypto, as compact JWS tokens (alg EdDSA).
// Server only. The private key is held by a Signer that never prints or serialises it. Verification is strict and
// fails closed: one accepted algorithm, a fixed list of header names, canonical base64url, a key chosen only from the
// server's own list, and the claims checked only after the signature. Nothing in here compares a secret, so there is no
// secret-dependent comparison to make constant-time; Ed25519 verification in OpenSSL is itself constant-time.
import crypto from 'node:crypto';
import { inspect } from 'node:util';

export const MAX_TOKEN_CHARS = 8192;
export const ALG = 'EdDSA';
export const BADGE_TYP = 'vc+jwt';
export const STATUS_TYP = 'statuslist+jwt';
export const STATUS_LIST_TTL_MS = 60 * 60 * 1000; // how long a signed status list is trusted

export class JwsError extends Error {
  constructor(code) { super(code); this.name = 'JwsError'; this.code = code; }
}
const fail = (code) => { throw new JwsError(code); };
const plain = (o) => o !== null && typeof o === 'object' && !Array.isArray(o);
const seconds = (ms) => Math.floor(ms / 1000);
const b64url = (x) => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url');
const canonical = (seg) => /^[A-Za-z0-9_-]*$/.test(seg) && Buffer.from(seg, 'base64url').toString('base64url') === seg;

// RFC 7638 thumbprint of the public key. The key id is derived, so it cannot disagree with the key.
export function keyIdOf(publicJwk) {
  return crypto.createHash('sha256').update(JSON.stringify({ crv: 'Ed25519', kty: 'OKP', x: publicJwk.x })).digest('base64url');
}

export function generateSigningKey(createdAt = Date.now()) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const priv = privateKey.export({ format: 'jwk' });
  const publicJwk = { kty: 'OKP', crv: 'Ed25519', x: priv.x };
  return { keyId: keyIdOf(publicJwk), publicJwk, privateJwk: { kty: 'OKP', crv: 'Ed25519', x: priv.x, d: priv.d }, createdAt };
}

class Signer {
  #key;
  constructor(key, keyId) { this.#key = key; this.keyId = keyId; }
  sign(data) { return crypto.sign(null, data, this.#key); }
  toJSON() { return { keyId: this.keyId }; }
  toString() { return `Signer(${this.keyId})`; }
  [inspect.custom]() { return `Signer(${this.keyId})`; }
}

// jwk: the private key as an object or a JSON string (what the server keeps in its environment secret).
// Errors never contain the input.
export function loadSigner(jwk) {
  try {
    const k = typeof jwk === 'string' ? JSON.parse(jwk) : jwk;
    if (!plain(k) || k.kty !== 'OKP' || k.crv !== 'Ed25519' || typeof k.d !== 'string' || typeof k.x !== 'string') throw 0;
    const key = crypto.createPrivateKey({ key: { kty: 'OKP', crv: 'Ed25519', x: k.x, d: k.d }, format: 'jwk' });
    const derived = crypto.createPublicKey(key).export({ format: 'jwk' }).x;
    if (derived !== k.x) throw 0;
    return new Signer(key, keyIdOf({ x: derived }));
  } catch {
    return fail('bad_key');
  }
}

// rows: [{ key_id, public_key (JSON of the public JWK), created_at, retired_at }] as in the signing_keys table.
// Returns a Map from key id to the key and the window in which it may vouch for a token.
export function publicKeySet(rows) {
  const out = new Map();
  for (const r of rows) {
    try {
      const jwk = typeof r.public_key === 'string' ? JSON.parse(r.public_key) : r.public_key;
      if (!plain(jwk) || jwk.kty !== 'OKP' || jwk.crv !== 'Ed25519' || typeof jwk.x !== 'string') throw 0;
      if (keyIdOf(jwk) !== r.key_id) throw 0;
      const key = crypto.createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: jwk.x }, format: 'jwk' });
      out.set(r.key_id, { key, x: jwk.x, createdAt: r.created_at, retiredAt: r.retired_at ?? null });
    } catch {
      fail('bad_key');
    }
  }
  return out;
}

// The document published under /.well-known/: public keys only, retired ones included so old badges still verify.
export function jwks(keys) {
  return { keys: [...keys].map(([kid, k]) => ({ kty: 'OKP', crv: 'Ed25519', x: k.x, kid, use: 'sig', alg: ALG })) };
}

// payload must carry jti and a future exp (seconds). The server sets iat itself, so a caller cannot back-date a token;
// nbf is kept only if the caller gave one.
export function sign(payload, signer, now, typ = BADGE_TYP) {
  if (!plain(payload) || typeof payload.jti !== 'string' || payload.jti === '') fail('bad_payload');
  const iat = seconds(now);
  if (!Number.isInteger(payload.exp) || payload.exp <= iat) fail('bad_payload');
  if (payload.nbf !== undefined && !Number.isInteger(payload.nbf)) fail('bad_payload');
  const head = b64url({ alg: ALG, typ, kid: signer.keyId });
  const body = b64url({ ...payload, iat });
  const token = `${head}.${body}.${signer.sign(Buffer.from(`${head}.${body}`)).toString('base64url')}`;
  if (token.length > MAX_TOKEN_CHARS) fail('too_large');
  return token;
}

const HEADER_NAMES = new Set(['alg', 'typ', 'kid']);
const parse = (seg) => JSON.parse(Buffer.from(seg, 'base64url').toString('utf8'));

// Returns { ok: true, header, payload } or { ok: false, reason }. Never throws.
// opts: { now (ms), typ (the kind the caller expects), leeway (seconds, default 0) }.
export function verify(token, keys, { now, typ, leeway = 0 } = {}) {
  const no = (reason) => ({ ok: false, reason });
  try {
    if (typeof token !== 'string' || token.length > MAX_TOKEN_CHARS || typeof typ !== 'string' || !Number.isFinite(now)) return no('malformed');
    const parts = token.split('.');
    if (parts.length !== 3 || parts[0] === '' || parts[1] === '' || !parts.every(canonical)) return no('malformed');
    const [h, p, s] = parts;
    const header = parse(h);
    if (!plain(header) || Object.keys(header).some((k) => !HEADER_NAMES.has(k))) return no('malformed');
    if (header.alg !== ALG) return no('alg');
    if (header.typ !== typ) return no('typ');
    if (typeof header.kid !== 'string' || !keys.has(header.kid)) return no('unknown_key');
    const sig = Buffer.from(s, 'base64url');
    const entry = keys.get(header.kid);
    if (sig.length !== 64 || !crypto.verify(null, Buffer.from(`${h}.${p}`), entry.key, sig)) return no('bad_signature');
    const payload = parse(p);
    if (!plain(payload) || !Number.isInteger(payload.exp) || !Number.isInteger(payload.iat) || typeof payload.jti !== 'string' || payload.jti === '') return no('malformed');
    if (payload.nbf !== undefined && !Number.isInteger(payload.nbf)) return no('malformed');
    const issuedMs = payload.iat * 1000; // whole seconds, so compare with the key's dates rounded down to the second
    if (issuedMs < Math.floor(entry.createdAt / 1000) * 1000 || (entry.retiredAt !== null && issuedMs > entry.retiredAt)) return no('key_window');
    const t = seconds(now);
    if (payload.iat > t + leeway || (payload.nbf !== undefined && payload.nbf > t + leeway)) return no('not_yet_valid');
    if (t - leeway >= payload.exp) return no('expired');
    return { ok: true, header, payload };
  } catch {
    return no('malformed');
  }
}

// The revocation list: one bit per badge position (the badge's seq), signed like a badge. Bit i is revoked when set.
export function makeStatusList({ revokedSeqs, maxSeq, signer, now, ttlMs = STATUS_LIST_TTL_MS }) {
  if (!Number.isInteger(maxSeq) || maxSeq < 0) fail('bad_payload');
  const bits = Buffer.alloc((maxSeq >> 3) + 1);
  for (const i of revokedSeqs) {
    if (!Number.isInteger(i) || i < 0 || i > maxSeq) fail('bad_payload');
    bits[i >> 3] |= 1 << (i & 7);
  }
  return sign({ jti: 'status-list', exp: seconds(now + ttlMs), size: maxSeq + 1, bits: bits.toString('base64url') }, signer, now, STATUS_TYP);
}

// A badge counts only if its signature, dates and revocation status all check out. With no usable status list the
// answer is "not verified" (status_unavailable), never "probably fine".
export function verifyBadge(token, keys, { now, statusList, leeway = 0 } = {}) {
  const r = verify(token, keys, { now, typ: BADGE_TYP, leeway });
  if (!r.ok) return r;
  const idx = r.payload.vc?.credentialStatus?.statusListIndex;
  if (!Number.isInteger(idx) || idx < 0) return { ok: false, reason: 'malformed' };
  const l = verify(statusList, keys, { now, typ: STATUS_TYP, leeway });
  const unavailable = (cause) => ({ ok: false, reason: 'status_unavailable', cause });
  if (!l.ok) return unavailable(l.reason);
  const { size, bits } = l.payload;
  const bytes = typeof bits === 'string' ? Buffer.from(bits, 'base64url') : null;
  if (!Number.isInteger(size) || !bytes || bytes.length !== (size + 7) >> 3 || idx >= size) return unavailable('out_of_range');
  if (bytes[idx >> 3] & (1 << (idx & 7))) return { ok: false, reason: 'revoked' };
  return r;
}
