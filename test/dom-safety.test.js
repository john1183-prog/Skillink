import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

// Security gate (design lock, section 14): every piece of dynamic text reaches the page through a text node.
// Nothing is built from strings that could carry markup. The only markup strings are the fixed icons and charts below.
const files = (dir) => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : f.endsWith('.js') ? [join(dir, f)] : []));
const all = files('web/js').map((f) => [f, readFileSync(f, 'utf8')]);

test('no screen writes markup with innerHTML, outerHTML, insertAdjacentHTML or document.write (the one empty reset is allowed)', () => {
  for (const [f, src] of all) {
    const stripped = src.replace(/app\.innerHTML = ''/g, '').replace(/t\.innerHTML = markup\.trim\(\)/g, ''); // the two sanctioned sinks: the empty reset, and fromHTML itself
    assert.doesNotMatch(stripped, /\.(innerHTML|outerHTML)\s*=|insertAdjacentHTML|document\.write|\beval\(|new Function\(/, `${f} builds markup from strings`);
  }
});

test('fromHTML is only used by the files that draw fixed icons, and only with numbers or constants interpolated', () => {
  const allowed = { 'web/js/ui/kit.js': ['${cls}', '${inner}', '${PEN_CIRCLE}', '${Number(n)}'], 'web/js/ui/ring.js': null, 'web/js/ui/tabbar.js': null, 'web/js/core/dom.js': null };
  for (const [f, src] of all) {
    if (!/fromHTML\(/.test(src.replace(/export function fromHTML/, ''))) continue;
    assert.ok(f in allowed, `${f} uses fromHTML: add it here only if every interpolation is a number or a constant`);
    if (allowed[f]) {
      const used = [...src.matchAll(/fromHTML\(`([^`]*)`/g)].flatMap((m) => [...m[1].matchAll(/\$\{[^}]*\}/g)].map((x) => x[0]));
      for (const u of used) assert.ok(allowed[f].includes(u), `${f} interpolates ${u} into markup`);
    }
  }
});

test('a name from the server is shown as text: the chart and picker code never puts catalogue text into an attribute that runs', () => {
  for (const f of ['web/js/ui/charts.js', 'web/js/features/careers.js', 'web/js/features/skill.js', 'web/js/features/home.js']) {
    const src = readFileSync(f, 'utf8');
    assert.doesNotMatch(src, /on[a-z]+:\s*['"`]/, `${f} sets an inline event handler from a string`);
  }
  // A learning link is only ever opened with noopener, and only when it is https (the server checks https too).
  assert.match(readFileSync('web/js/features/skill.js', 'utf8'), /rel: 'noopener noreferrer'/);
});

// E120: the native DOM methods turn null, undefined and false into the words "null", "undefined" and "false". h() skips them,
// native append, prepend, before, after and replaceChildren do not. A call is flagged when one of its arguments is a conditional
// that can end in null or undefined, a `&&`, or a plain name declared in the same file as `... ? ... : null`. Build the list
// first and use .filter(Boolean), or pass the value through h().
function callArgs(src, from) {
  let depth = 0; let quote = null; let cur = ''; const args = [];
  for (let i = from; i < src.length; i++) {
    const ch = src[i];
    if (quote) { cur += ch; if (ch === '\\') cur += src[++i]; else if (ch === quote) quote = null; continue; }
    if (ch === '/' && src[i + 1] === '/') { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (ch === '/' && src[i + 1] === '*') { i = src.indexOf('*/', i + 2) + 1; continue; }
    if ('\'"`'.includes(ch)) { quote = ch; cur += ch; continue; }
    if ('([{'.includes(ch)) depth++;
    if (')]}'.includes(ch)) { if (depth === 0) break; depth--; }
    if (ch === ',' && depth === 0) { args.push(cur); cur = ''; continue; }
    cur += ch;
  }
  return [...args, cur].map((a) => a.trim().replace(/^\.\.\./, '')).filter(Boolean);
}
const topLevel = (a) => { let d = 0; let out = ''; for (const ch of a) { if ('([{'.includes(ch)) d++; out += d ? ' ' : ch; if (')]}'.includes(ch)) d--; } return out; };

// Every argument of a native insertion call that can print the word null, undefined or false.
const stripComments = (src) => {
  let out = ''; let quote = null;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quote) { out += ch; if (ch === '\\') out += src[++i]; else if (ch === quote) quote = null; continue; }
    if ('\'"`'.includes(ch)) { quote = ch; out += ch; continue; }
    if (ch === '/' && src[i + 1] === '/') { while (i < src.length && src[i] !== '\n') i++; out += '\n'; continue; }
    if (ch === '/' && src[i + 1] === '*') { const end = src.indexOf('*/', i + 2); i = end < 0 ? src.length : end + 1; out += ' '; continue; }
    out += ch;
  }
  return out;
};
function nullArgs(source) {
  const src = stripComments(source);
  const bad = [];
  for (const m of src.matchAll(/\.(append|prepend|before|after|replaceChildren)\(/g)) {
    for (const a of callArgs(src, m.index + m[0].length)) {
      if (/\.filter\(Boolean\)\s*$/.test(a)) continue;
      const top = topLevel(a);
      const maybeNull = (top.includes('?') ? /\?\s*(null|undefined)\b|:\s*(null|undefined)\b/.test(top) : /&&/.test(top))
        || (/^[A-Za-z_$][\w$]*$/.test(a) && new RegExp(`(const|let)\\s+${a.replace(/\$/g, '\\$')}\\s*=[^;]*:\\s*(null|undefined)\\s*;`).test(src));
      if (maybeNull) bad.push(`.${m[1]}(... ${a.slice(0, 60)} ...)`);
    }
  }
  return bad;
}

test('the native DOM methods are never handed a value that can be null (E120)', () => {
  const bad = all.flatMap(([f, src]) => nullArgs(src).map((x) => `${f}: ${x}`));
  assert.deepEqual(bad, []);
});

test('the guard itself sees the bugs it is for, and leaves the safe forms alone', () => {
  const unsafe = "const reportButton = canReport ? h('button') : null;\nfeedback.replaceChildren(h('div'), nextBtn, reportButton);\nel.append(ok ? a : null);\nel.append(cond ? null : a);\nel.prepend(a && b);\n// it's a comment with an apostrophe\nel.append(x, y ? z : null);";
  assert.deepEqual(nullArgs(unsafe).length, 5);
  const safe = "el.append(...[a, b].filter(Boolean));\nel.append(h('div', null, ok ? a : null));\nel.replaceChildren(h('p', null, 'it\\'s fine'), ...(ok ? [a] : []));\n// el.append(ok ? a : null)\nel.append(text.trim());";
  assert.deepEqual(nullArgs(safe), []);
});
