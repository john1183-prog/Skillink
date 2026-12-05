import test from 'node:test';
import assert from 'node:assert/strict';
import { CsvError, neutralise, parseCsv, restore, toCsv } from '../server/lib/csv.js';
import { mulberry32 } from '../web/js/shared/expr.js';

const fails = (s, code, limits) => assert.throws(() => parseCsv(s, limits), (e) => e instanceof CsvError && e.code === code, `${code} for ${JSON.stringify(s).slice(0, 60)}`);

test('parses quotes, doubled quotes, commas and line breaks inside cells, CRLF and a BOM', () => {
  const { header, rows } = parseCsv('\uFEFFId,Stem\r\n1,"Say ""hi"", then\nstop"\r\n2,plain\r\n');
  assert.deepEqual(header, ['id', 'stem']);
  assert.deepEqual(rows.map((r) => r.cells), [['1', 'Say "hi", then\nstop'], ['2', 'plain']]);
  assert.deepEqual(rows.map((r) => r.line), [2, 4]);
});

test('a paste from a spreadsheet (tabs) is understood', () => {
  const { header, rows } = parseCsv('skill\tstem\tkind\nsql\tA, B\tmcq\n');
  assert.deepEqual(header, ['skill', 'stem', 'kind']);
  assert.deepEqual(rows[0].cells, ['sql', 'A, B', 'mcq']);
});

test('blank lines are skipped, short rows are kept as they are, the last line needs no newline', () => {
  const { rows } = parseCsv('a,b,c\n\n1,2\n3,4,5');
  assert.deepEqual(rows.map((r) => r.cells), [['1', '2'], ['3', '4', '5']]);
});

test('quote bomb: an unclosed quote is stopped early and names the line it opened on', () => {
  const bomb = 'id,stem\n1,"never closed\n' + 'x,y\n'.repeat(500);
  fails(bomb, 'quote_bomb');
  try { parseCsv(bomb); } catch (e) { assert.equal(e.line, 2); }
  fails('id,stem\n1,"short but open', 'unterminated_quote');
});

test('limits: bytes, rows, columns, cell length, control characters, empty', () => {
  fails('a\n' + 'x'.repeat(2000), 'too_large', { maxBytes: 1000 });
  fails('a\n' + '1\n'.repeat(600), 'too_many_rows');
  fails(Array.from({ length: 40 }, (_, i) => `c${i}`).join(','), 'too_many_columns');
  fails('a\n' + 'x'.repeat(6000), 'cell_too_long');
  fails('a\n"' + 'x'.repeat(6000) + '"', 'cell_too_long');
  fails('a\nb\u0000c', 'control_char');
  fails('', 'empty');
  fails('\n\n', 'empty');
});

test('stray quotes are refused, with the line', () => {
  fails('a,b\n1,ab"cd\n', 'stray_quote');
  fails('a,b\n1,"ab"cd\n', 'stray_quote');
});

test('a quote bomb costs little time even at the byte cap', () => {
  const t0 = Date.now();
  assert.throws(() => parseCsv('a,b\n"' + 'z\n'.repeat(450_000)), CsvError);
  assert.ok(Date.now() - t0 < 500);
});

test('fuzz: random text only ever throws CsvError, and finishes', () => {
  const rnd = mulberry32(99);
  const alphabet = 'ab,"\n\r\t \'=+-@;0';
  const t0 = Date.now();
  for (let i = 0; i < 3000; i++) {
    let s = '';
    for (let k = rnd() * 80; k > 0; k--) s += alphabet[Math.floor(rnd() * alphabet.length)];
    try { const r = parseCsv(s); assert.ok(r.header.length >= 1); } catch (e) { assert.ok(e instanceof CsvError, `${JSON.stringify(s)} -> ${e}`); }
  }
  assert.ok(Date.now() - t0 < 3000);
});

test('export: anything a spreadsheet could run as a formula is neutralised', () => {
  for (const s of ['=1+1', '+SUM(A1)', '-2+3', '@cmd', '\t=x', '\r=x', ' =HYPERLINK("http://evil")', "'=x"]) {
    const out = neutralise(s);
    assert.ok(out.startsWith("'"), s);
  }
  for (const s of ['plain', '5', 'a=b', 'x-y', "it's", '']) assert.equal(neutralise(s), s);
  const csv = toCsv(['stem', 'note'], [['=cmd|\' /C calc\'!A0', 'ok'], ['hello, "world"', '-1']]);
  const lines = csv.split('\r\n');
  assert.equal(lines[1], '"\'=cmd|\' /C calc\'!A0",ok');
  assert.equal(lines[2], '"hello, ""world""","\'-1"');
});

test('round trip: what is exported and imported again is exactly what was typed (property)', () => {
  const rnd = mulberry32(5);
  const alphabet = ['=', '+', '-', '@', "'", '"', ',', '\n', '\t', ' ', 'a', 'b', '1', '\r'];
  for (let i = 0; i < 1500; i++) {
    const cells = Array.from({ length: 3 }, () => { let s = ''; for (let k = Math.floor(rnd() * 8); k > 0; k--) s += alphabet[Math.floor(rnd() * alphabet.length)]; return s; });
    if (cells.every((c) => c === '')) continue;
    const out = toCsv(['x', 'y', 'z'], [cells]);
    const back = parseCsv(out).rows[0].cells.map(restore);
    // A cell of only a bare CR cannot survive a line-based format, and line endings are normalised; compare after that.
    const norm = (s) => s.replace(/\r\n|\r/g, '\n');
    assert.deepEqual(back.map(norm), cells.map(norm), JSON.stringify(cells));
  }
});
