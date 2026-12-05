// A tiny arithmetic evaluator for calculation questions (E39). It has no eval and no Function: a formula is parsed
// into a tree and walked. It runs the same on the server (validation, grading) and on the phone (practice).
// Allowed: numbers, names, + - * / % ^, brackets, pi, and sqrt abs min max floor ceil round pow ln log10 exp.
const MAX_LEN = 200;
const MAX_NODES = 120;
const MAX_DEPTH = 24;
const FUNCS = {
  sqrt: [1, Math.sqrt], abs: [1, Math.abs], floor: [1, Math.floor], ceil: [1, Math.ceil], ln: [1, Math.log],
  log10: [1, Math.log10], exp: [1, Math.exp], pow: [2, Math.pow],
  min: [2, Math.min], max: [2, Math.max],
  round: [[1, 2], (x, n = 0) => { const k = 10 ** n; return Math.round(x * k) / k; }],
};
const CONSTS = { pi: Math.PI };

export class ExprError extends Error {
  constructor(message, pos) { super(message); this.name = 'ExprError'; this.pos = pos; }
}

function tokenize(src) {
  const out = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === ' ') { i++; continue; }
    const num = /^(\d+\.?\d*|\.\d+)/.exec(src.slice(i));
    if (num) { out.push({ t: 'num', v: Number(num[0]), pos: i }); i += num[0].length; continue; }
    const id = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i));
    if (id) { out.push({ t: 'id', v: id[0], pos: i }); i += id[0].length; continue; }
    if ('+-*/%^(),'.includes(c)) { out.push({ t: c, pos: i }); i++; continue; }
    throw new ExprError(`Unexpected "${c}" at position ${i + 1}. Use only numbers, names, + - * / % ^ and brackets.`, i);
  }
  return out;
}

// Returns { ast, names } or throws ExprError. `names` is the set of variables the formula uses.
export function parse(src) {
  if (typeof src !== 'string' || !src.trim()) throw new ExprError('The formula is empty.', 0);
  if (src.length > MAX_LEN) throw new ExprError(`The formula is longer than ${MAX_LEN} characters.`, 0);
  const toks = tokenize(src);
  let p = 0;
  let nodes = 0;
  const names = new Set();
  const peek = () => toks[p];
  const eat = (t) => { if (peek() && peek().t === t) return toks[p++]; return null; };
  const need = (t) => { const k = eat(t); if (!k) throw new ExprError(`Expected "${t}" ${peek() ? `at position ${peek().pos + 1}` : 'at the end'}.`, peek()?.pos ?? src.length); return k; };
  const node = (n) => { if (++nodes > MAX_NODES) throw new ExprError('The formula is too long. Split it into simpler parts.', 0); return n; };
  function expr(d) {
    if (d > MAX_DEPTH) throw new ExprError('Too many nested brackets.', 0);
    let left = term(d);
    while (peek() && (peek().t === '+' || peek().t === '-')) {
      const op = toks[p++].t;
      left = node({ op, l: left, r: term(d) });
    }
    return left;
  }
  function term(d) {
    let left = unary(d);
    while (peek() && '*/%'.includes(peek().t)) {
      const op = toks[p++].t;
      left = node({ op, l: left, r: unary(d) });
    }
    return left;
  }
  function unary(d) {
    if (eat('-')) return node({ op: 'neg', l: unary(d + 1) });
    if (eat('+')) return unary(d + 1);
    return power(d);
  }
  function power(d) {
    const base = atom(d);
    if (eat('^')) return node({ op: '^', l: base, r: unary(d + 1) });
    return base;
  }
  function atom(d) {
    const k = peek();
    if (!k) throw new ExprError('The formula ends too soon.', src.length);
    if (eat('num')) return node({ num: k.v });
    if (eat('(')) { const e = expr(d + 1); need(')'); return e; }
    if (eat('id')) {
      if (eat('(')) {
        if (!FUNCS[k.v]) throw new ExprError(`Unknown function "${k.v}". Use sqrt, abs, min, max, floor, ceil, round, pow, ln, log10 or exp.`, k.pos);
        const args = [];
        if (!eat(')')) { do { args.push(expr(d + 1)); } while (eat(',')); need(')'); }
        const want = FUNCS[k.v][0];
        const okCount = Array.isArray(want) ? args.length >= want[0] && args.length <= want[1] : args.length === want;
        if (!okCount) throw new ExprError(`${k.v}() takes ${Array.isArray(want) ? `${want[0]} or ${want[1]}` : want} value(s).`, k.pos);
        return node({ fn: k.v, args });
      }
      if (Object.hasOwn(CONSTS, k.v)) return node({ num: CONSTS[k.v] });
      names.add(k.v);
      return node({ name: k.v });
    }
    throw new ExprError(`Unexpected "${k.t === 'num' ? k.v : k.t}" at position ${k.pos + 1}.`, k.pos);
  }
  const ast = expr(0);
  if (p < toks.length) throw new ExprError(`Unexpected "${toks[p].t === 'id' ? toks[p].v : toks[p].t}" at position ${toks[p].pos + 1}.`, toks[p].pos);
  return { ast, names };
}

function walk(n, vars) {
  if ('num' in n) return n.num;
  if ('name' in n) {
    if (!Object.hasOwn(vars, n.name)) throw new ExprError(`"${n.name}" has no value.`, 0);
    return vars[n.name];
  }
  if (n.fn) return FUNCS[n.fn][1](...n.args.map((a) => walk(a, vars)));
  if (n.op === 'neg') return -walk(n.l, vars);
  const a = walk(n.l, vars);
  const b = walk(n.r, vars);
  switch (n.op) {
    case '+': return a + b;
    case '-': return a - b;
    case '*': return a * b;
    case '/': return a / b;
    case '%': return a % b;
    default: return a ** b;
  }
}

// Evaluates a parsed formula. A result that is not a finite number (divide by zero, sqrt of a negative) throws.
export function evaluate(parsed, vars = {}) {
  const v = walk(parsed.ast, vars);
  if (!Number.isFinite(v)) throw new ExprError('The formula does not give a number for these values (for example, a division by zero).', 0);
  return v;
}

// ---- Calculation templates ---------------------------------------------------------------------------------
// params: { R: { min, max, step } }. A seed picks one value per parameter, always the same for the same seed.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const stepsOf = (p) => Math.floor((p.max - p.min) / p.step + 1e-9) + 1;
const clean = (x) => Number(x.toPrecision(12));
export const fmt = (x, decimals = 6) => String(Number(x.toFixed(decimals)));
const roundTo = (x, d) => Math.round(x * 10 ** d) / 10 ** d;

// Fills a calculation template: picks values, fills the stem, computes the right answer and the wrong ones.
// `t` is { stem, params, formula, wrong: [3 formulas], unit, decimals }. Returns { stem, values, options, correct }.
export function instantiate(t, seed) {
  const rnd = mulberry32(seed);
  const values = {};
  for (const name of Object.keys(t.params).sort()) {
    const p = t.params[name];
    values[name] = clean(p.min + Math.floor(rnd() * stepsOf(p)) * p.step);
  }
  const d = Number.isInteger(t.decimals) ? t.decimals : 2;
  const answers = [t.formula, ...t.wrong].map((f) => roundTo(evaluate(parse(f), values), d));
  const labels = answers.map((a) => (t.unit ? `${fmt(a, d)} ${t.unit}` : fmt(a, d)));
  const order = [0, 1, 2, 3];
  for (let i = 3; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  const stem = t.stem.replace(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (m, k) => (Object.hasOwn(values, k) ? fmt(values[k]) : m));
  return { stem, values, options: order.map((i) => labels[i]), correct: order.indexOf(0), answers };
}
