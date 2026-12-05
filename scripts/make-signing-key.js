// Makes a signing key for badges (decision E4). Usage: node scripts/make-signing-key.js
// Prints two things and keeps nothing: the PRIVATE key, to be put in the server's environment secret
// SKILLINK_SIGNING_KEY and nowhere else, and the PUBLIC row for the signing_keys table. Run it where the
// output will not be logged, and clear the terminal afterwards. Rotating: make a new key, add its public row,
// switch the secret, and set retired_at on the old row; never delete an old row, or its badges stop verifying.
import { generateSigningKey } from '../server/lib/jws.js';

const k = generateSigningKey(Date.now());
console.log('PRIVATE (SKILLINK_SIGNING_KEY, secret, shown once):');
console.log(JSON.stringify(k.privateJwk));
console.log('\nPUBLIC (signing_keys row, safe to keep):');
console.log(JSON.stringify({ key_id: k.keyId, public_key: JSON.stringify(k.publicJwk), created_at: k.createdAt, retired_at: null }));
