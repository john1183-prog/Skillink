import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { qrMatrix, qrSvg, penalty, QR_MAX_BYTES } from '../server/pages/qr.js';

// Matrices made by a reference encoder (segno 1.6.6, byte mode, level M, mask forced), one row per string of 0 and 1.
const VECTORS = JSON.parse(readFileSync(new URL('./fixtures/qr-vectors.json', import.meta.url), 'utf8'));
const rowsOf = (m) => m.map((r) => r.map((d) => (d ? '1' : '0')).join(''));

test('the encoder gives the reference matrix for every mask and every version from 1 to 6', () => {
  const masks = new Set(), versions = new Set();
  for (const v of VECTORS) {
    assert.deepEqual(rowsOf(qrMatrix(v.text, { mask: v.mask })), v.rows, `${v.text.slice(0, 20)}… mask ${v.mask}`);
    masks.add(v.mask); versions.add(v.version);
  }
  assert.equal(masks.size, 8, 'all eight masks are covered');
  assert.deepEqual([...versions].sort((a, b) => a - b), [1, 2, 3, 4, 5, 6]);
});

test('without a forced mask it takes the pattern with the lowest penalty, and the result is still a valid grid', () => {
  const text = 'https://skillink.example/p/AbCdEfGhIjKlMnOpQrStUv';
  const best = qrMatrix(text);
  const scores = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => penalty(qrMatrix(text, { mask: k })));
  assert.equal(penalty(best), Math.min(...scores));
  assert.equal(best.length, 33);
  assert.ok(best.every((row) => row.length === 33));
});

test('the limits: 106 bytes fit, 107 do not, and the same text always gives the same grid', () => {
  assert.ok(qrMatrix('z'.repeat(QR_MAX_BYTES)));
  assert.equal(qrMatrix('z'.repeat(QR_MAX_BYTES + 1)), null);
  assert.equal(QR_MAX_BYTES, 106);
  assert.deepEqual(qrMatrix('same'), qrMatrix('same'));
  assert.equal(qrMatrix('').length, 21);
});

test('the picture is one self-contained svg: no script, no style attribute, no outside address, a label, and it stays small', () => {
  const svg = qrSvg(qrMatrix('https://skillink.example/p/AbCdEfGhIjKlMnOpQrStUv'), 'QR code for this page');
  assert.match(svg, /^<svg [^>]*viewBox="0 0 41 41"[^>]*role="img"[^>]*aria-label="QR code for this page"/);
  assert.ok(!/<script|style=|href=|https?:\/\/(?!www\.w3\.org)|on\w+=/i.test(svg));
  assert.ok(svg.length < 2400, `svg is ${svg.length} bytes`);
});

test('the encoder source stays under the 6 KB that E10 allows before a vendored encoder is the better choice', () => {
  assert.ok(readFileSync(new URL('../server/pages/qr.js', import.meta.url)).length < 6144);
});
