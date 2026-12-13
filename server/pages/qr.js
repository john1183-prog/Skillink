// QR code for the print and QR views (E10): byte mode, level M, versions 1 to 6 (106 bytes). Server only, so no client bytes.
// Written from ISO 18004; test/qr.test.js checks it against a reference encoder for every mask.
const EC = [10, 16, 26, 18, 24, 16], BL = [1, 1, 1, 2, 2, 4]; // error correction codewords per block, and blocks, for versions 1 to 6
export const QR_MAX_BYTES = 106;
const bit = (x, i) => (x >>> i) & 1;
const words = (v) => ((((16 * v + 128) * v + 64 - (v > 1 ? 25 : 0)) >> 3) - EC[v - 1] * BL[v - 1]); // data codewords
const gmul = (x, y) => { let z = 0; for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((y >>> i) & 1) * x; } return z; };

function rs(data, deg) { // remainder of data(x) * x^deg divided by the generator polynomial
  const gen = new Array(deg).fill(0), out = new Array(deg).fill(0); gen[deg - 1] = 1;
  for (let i = 0, root = 1; i < deg; i++, root = gmul(root, 2)) for (let j = 0; j < deg; j++) { gen[j] = gmul(gen[j], root); if (j + 1 < deg) gen[j] ^= gen[j + 1]; }
  for (const b of data) { const f = b ^ out.shift(); out.push(0); gen.forEach((c, i) => { out[i] ^= gmul(c, f); }); }
  return out;
}

function codewords(bytes, v) {
  const bits = [], put = (val, n) => { for (let i = n - 1; i >= 0; i--) bits.push(bit(val, i)); };
  put(4, 4); put(bytes.length, 8); bytes.forEach((b) => put(b, 8)); put(0, Math.min(4, words(v) * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const data = []; for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let pad = 0xec; data.length < words(v); pad ^= 0xfd) data.push(pad);
  const n = BL[v - 1], e = EC[v - 1], all = (words(v) + e * n), shortN = n - (all % n), shortLen = all / n | 0, blocks = [], out = [];
  for (let i = 0, k = 0; i < n; i++) { const d = data.slice(k, k += shortLen - e + (i < shortN ? 0 : 1)), ecc = rs(d, e); if (i < shortN) d.push(0); blocks.push(d.concat(ecc)); }
  for (let i = 0; i < blocks[0].length; i++) blocks.forEach((b, j) => { if (i !== shortLen - e || j >= shortN) out.push(b[i]); });
  return out;
}

const MASKS = [(x, y) => !((x + y) % 2), (x, y) => !(y % 2), (x) => !(x % 3), (x, y) => !((x + y) % 3), (x, y) => !(((x / 3 | 0) + (y / 2 | 0)) % 2),
  (x, y) => !((x * y) % 2 + (x * y) % 3), (x, y) => !(((x * y) % 2 + (x * y) % 3) % 2), (x, y) => !(((x + y) % 2 + (x * y) % 3) % 2)];

function build(cw, v, mask) {
  const size = v * 4 + 17, grid = () => Array.from({ length: size }, () => new Array(size).fill(false)), m = grid(), fn = grid();
  const set = (x, y, dark) => { if (x >= 0 && y >= 0 && x < size && y < size) { m[y][x] = dark; fn[y][x] = true; } };
  const square = (cx, cy, r, ring) => { for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) set(cx + dx, cy + dy, ring(Math.max(Math.abs(dx), Math.abs(dy)))); };
  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [x, y] of [[3, 3], [size - 4, 3], [3, size - 4]]) square(x, y, 4, (d) => d !== 2 && d !== 4);
  if (v > 1) square(size - 7, size - 7, 2, (d) => d !== 1);
  const format = (mk) => { // level M is 00, then 3 bits of mask and 10 of BCH, xor the fixed pattern
    let r = mk; for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
    const b = ((mk << 10) | r) ^ 0x5412;
    for (let i = 0; i < 15; i++) {
      set(...(i < 6 ? [8, i] : i < 8 ? [8, i + 1] : i < 9 ? [7, 8] : [14 - i, 8]), bit(b, i) === 1);
      set(...(i < 8 ? [size - 1 - i, 8] : [8, size - 15 + i]), bit(b, i) === 1);
    }
    set(8, size - 8, true);
  };
  format(0);
  for (let i = 0, right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) for (let j = 0; j < 2; j++) {
      const x = right - j, y = ((right + 1) & 2) === 0 ? size - 1 - vert : vert;
      if (!fn[y][x] && i < cw.length * 8) { m[y][x] = bit(cw[i >>> 3], 7 - (i & 7)) === 1; i++; }
    }
  }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fn[y][x] && MASKS[mask](x, y)) m[y][x] = !m[y][x];
  format(mask);
  return m;
}

export function penalty(m) { // the four rules of the standard
  const n = m.length, rows = m.map((r) => r.map(Number).join('')), cols = m[0].map((_, x) => m.map((r) => +r[x]).join(''));
  let p = 0;
  for (const t of [...rows, ...cols]) {
    for (const r of t.match(/0{5,}|1{5,}/g) ?? []) p += r.length - 2;
    p += 40 * (t.match(/(?=10111010000|00001011101)/g) ?? []).length;
  }
  for (let y = 0; y + 1 < n; y++) for (let x = 0; x + 1 < n; x++) if (m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) p += 3;
  return p + (Math.ceil(Math.abs(rows.join('').replaceAll('0', '').length * 20 - n * n * 10) / (n * n)) - 1) * 10;
}

// The module grid (true is dark), or null when the text is over 106 bytes. `mask` forces one pattern, for tests.
export function qrMatrix(text, { mask } = {}) {
  const bytes = [...Buffer.from(String(text), 'utf8')];
  let v = 1; while (v <= 6 && bytes.length > words(v) - 2) v++;
  if (v > 6) return null;
  const cw = codewords(bytes, v);
  if (mask !== undefined) return build(cw, v, mask);
  let best = null, score = Infinity;
  for (let k = 0; k < 8; k++) { const g = build(cw, v, k), s = penalty(g); if (s < score) { best = g; score = s; } }
  return best;
}

// Horizontal runs drawn as strokes inside a white square with the four-module quiet zone. Plain attributes only, so no inline style.
export function qrSvg(m, label) {
  const q = 4, n = m.length + 2 * q; let d = '';
  m.forEach((row, y) => { let at = 0; for (let x = 0; x < row.length; x++) { if (!row[x]) continue; let w = 1; while (row[x + w]) w++; d += at ? `m${x - at} 0h${w}` : `M${x + q} ${y + q}.5h${w}`; at = x + w; x += w - 1; } });
  return `<svg class="qr" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" role="img" aria-label="${label}" shape-rendering="crispEdges"><rect width="${n}" height="${n}" fill="#fff"/><path d="${d}" stroke="#000"/></svg>`;
}
