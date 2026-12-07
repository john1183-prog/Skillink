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
