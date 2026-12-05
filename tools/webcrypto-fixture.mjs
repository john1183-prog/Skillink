// Prints a signed token, its public key and a tampered copy as JSON, for tools/webcrypto.py.
import { generateSigningKey, loadSigner, sign } from '../server/lib/jws.js';
const now = Date.now();
const k = generateSigningKey(now - 1000);
const token = sign({ jti: 'fixture', exp: Math.floor(now / 1000) + 3600, vc: { type: ['VerifiableCredential'] } }, loadSigner(k.privateJwk), now);
const [h, p, s] = token.split('.');
const flipped = Buffer.from(p, 'base64url'); flipped[3] ^= 1;
console.log(JSON.stringify({ token, publicJwk: k.publicJwk, tampered: `${h}.${flipped.toString('base64url')}.${s}` }));
