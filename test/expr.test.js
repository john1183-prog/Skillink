import test from 'node:test';
import assert from 'node:assert/strict';
import { ExprError, evaluate, instantiate, mulberry32, parse } from '../web/js/shared/expr.js';

const ev = (s, v) => evaluate(parse(s), v);

test('arithmetic, precedence, unary minus and power', () => {
  assert.equal(ev('1 + 2 * 3'), 7);
  assert.equal(ev('(1 + 2) * 3'), 9);
  assert.equal(ev('2 ^ 3 ^ 2'), 512); // right-associative
  assert.equal(ev('-2 ^ 2'), -4);     // the power binds tighter than the minus sign
  assert.equal(ev('10 % 4'), 2);
  assert.equal(ev('V / R', { V: 12, R: 4 }), 3);
  assert.equal(ev('(R1 * R2) / (R1 + R2)', { R1: 10, R2: 15 }), 6);
  assert.equal(ev('round(2 / 3, 2)'), 0.67);
  assert.equal(ev('max(1, min(5, 3)) + sqrt(16) + abs(-2)'), 9);
  assert.ok(Math.abs(ev('2 * pi') - 6.283185) < 1e-5);
});

test('formulas that are not plain arithmetic are refused, never run', () => {
  for (const bad of ['process.exit()', 'constructor', 'a.b', '__proto__', 'x = 1', 'alert(1)', '1; 2', '`1`', '"1"', 'this', 'Math.max(1,2)', '', '   ', '1 +', '(1', '1 2', 'sqrt()', 'sqrt(1, 2)', 'round(1,2,3)']) {
    assert.throws(() => ev(bad, { x: 1, a: 1 }), ExprError, bad);
  }
  assert.throws(() => ev('constructor', {}), /no value/);
  assert.throws(() => ev('toString', {}), /no value/);   // names are looked up as own properties only
  assert.throws(() => ev('1 / 0'), /does not give a number/);
  assert.throws(() => ev('sqrt(-1)'), /does not give a number/);
});

test('size limits: long formulas, many nodes and deep brackets are refused', () => {
  assert.throws(() => parse('1+'.repeat(150) + '1'), ExprError);
  assert.throws(() => parse('('.repeat(40) + '1' + ')'.repeat(40)), ExprError);
  assert.throws(() => parse('1'.repeat(300)), ExprError);
});

test('fuzz: random text never throws anything but ExprError and never hangs', () => {
  const rnd = mulberry32(7);
  const alphabet = '0123456789+-*/%^(),. abcpiRVsqrtxn_;=`"\'\\\n\t';
  const t0 = Date.now();
  for (let i = 0; i < 4000; i++) {
    let s = '';
    for (let k = rnd() * 40; k > 0; k--) s += alphabet[Math.floor(rnd() * alphabet.length)];
    try { evaluate(parse(s), { R: 2, V: 3, a: 1, b: 2, x: 5, n: 1 }); } catch (e) { assert.ok(e instanceof ExprError, `${JSON.stringify(s)} -> ${e}`); }
  }
  assert.ok(Date.now() - t0 < 2000);
});

const T = { stem: 'A {V} V source drives {R} ohm. Current?', params: { V: { min: 6, max: 24, step: 6 }, R: { min: 2, max: 10, step: 2 } }, formula: 'V / R', wrong: ['V * R', 'R / V', 'V + R'], unit: 'A', decimals: 2 };

test('instantiate: same seed, same question; the right answer is where it says', () => {
  const a = instantiate(T, 11);
  const b = instantiate(T, 11);
  assert.deepEqual(a, b);
  assert.ok(!/[{}]/.test(a.stem));
  const { V, R } = a.values;
  assert.equal(a.options[a.correct], `${Number((V / R).toFixed(2))} A`);
  assert.equal(new Set(a.options).size, 4);
});

test('instantiate: values stay on the grid and different seeds give different questions', () => {
  const seen = new Set();
  for (let s = 0; s < 200; s++) {
    const q = instantiate(T, s);
    assert.ok([6, 12, 18, 24].includes(q.values.V) && [2, 4, 6, 8, 10].includes(q.values.R));
    seen.add(q.stem);
  }
  assert.ok(seen.size >= 15);
});
