// Signing keys (E4, E38). The private key is a JWK in the server secret SKILLINK_SIGNING_KEY; the database keeps public halves only.
// A new key retires the old one at start, so exactly one key signs at a time and a leaked old key cannot sign anything new.
import { note } from '../lib/ledger.js';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { audit } from '../lib/audit.js';
import { generateSigningKey, loadSigner, publicKeySet } from '../lib/jws.js';

const open = (raw) => {
  const signer = loadSigner(raw);
  const k = typeof raw === 'string' ? JSON.parse(raw) : raw;
  return { signer, publicJwk: { kty: 'OKP', crv: 'Ed25519', x: k.x } };
};

// The environment secret first. In development only, a key kept next to the dev secret (keep) or a throwaway one for tests.
// Production never invents a key: config.js refuses to start without one.
export function openSigner(config, { keep = false } = {}) {
  if (config.signingKey) return open(config.signingKey);
  if (config.production) throw new Error('Set SKILLINK_SIGNING_KEY in production.');
  const file = join(config.dataDir, 'dev-signing-key.json');
  if (keep) {
    let raw = null;
    try { raw = readFileSync(file, 'utf8'); } catch { /* first run */ }
    if (raw) return open(raw);
    const k = generateSigningKey();
    mkdirSync(config.dataDir, { recursive: true });
    writeFileSync(file, JSON.stringify(k.privateJwk), { mode: 0o600 });
    return open(k.privateJwk);
  }
  return open(generateSigningKey().privateJwk);
}

export function registerKey({ db, now }, { signer, publicJwk }) {
  const t = now();
  db.exec('BEGIN IMMEDIATE');
  try {
    const row = db.prepare('SELECT retired_at FROM signing_keys WHERE key_id = ?').get(signer.keyId);
    if (!row) db.prepare('INSERT INTO signing_keys (key_id, public_key, created_at) VALUES (?, ?, ?)').run(signer.keyId, JSON.stringify(publicJwk), t);
    else if (row.retired_at !== null) throw new Error('This signing key was retired and must not be used again. Make a new one.');
    db.prepare('UPDATE signing_keys SET retired_at = ? WHERE key_id != ? AND retired_at IS NULL').run(t, signer.keyId);
    db.exec('COMMIT');
  } catch (err) { db.exec('ROLLBACK'); throw err; }
}

export const keyRows = ({ db }) => db.prepare('SELECT * FROM signing_keys ORDER BY created_at, key_id').all();
// A compromised key is left out of both the set we verify with and the public document, so nothing it signed verifies.
const trustedRows = (ctx) => keyRows(ctx).filter((r) => r.compromised_at === null);
export const keySet = (ctx) => publicKeySet(trustedRows(ctx));

// Marks a leaked key. It is retired too, so the server refuses to start with it. Current badges are signed again by
// reissueCompromised once the server holds a new key. There is deliberately no way back.
export function markCompromised(ctx, keyId) {
  const t = ctx.now();
  const r = ctx.db.prepare('UPDATE signing_keys SET compromised_at = ?, retired_at = COALESCE(retired_at, ?) WHERE key_id = ? AND compromised_at IS NULL').run(t, t, keyId);
  if (!r.changes) throw new Error('No such key, or it is already marked.');
  note(ctx, 'key', { key: keyId });
  audit(ctx, { actorId: null, actorRole: 'system', action: 'key.compromised', subjectType: 'signing_key', subjectId: keyId });
}

// /.well-known/skillink-keys.json: public keys only, retired ones included (a compromised one is not), with the window each may vouch for.
export function keysDocument(ctx) {
  return {
    keys: trustedRows(ctx).map((r) => ({
      kid: r.key_id, kty: 'OKP', crv: 'Ed25519', alg: 'EdDSA', use: 'sig', x: JSON.parse(r.public_key).x,
      createdAt: r.created_at, ...(r.retired_at !== null ? { retiredAt: r.retired_at } : {}),
    })),
  };
}
