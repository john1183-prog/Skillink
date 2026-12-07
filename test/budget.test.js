import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BUDGET, closure, measure, verdict } from '../scripts/budget.js';

function tree(extra = {}) {
  const d = mkdtempSync(join(tmpdir(), 'budget-'));
  mkdirSync(join(d, 'js/features'), { recursive: true });
  mkdirSync(join(d, 'js/core'), { recursive: true });
  const files = {
    'index.html': '<link rel="modulepreload" href="/js/core/a.js">',
    'sw.js': 'self.x = 1;',
    'js/main.js': "import { a } from './core/a.js';\nroute('/x', () => import('./features/late.js'));",
    'js/core/a.js': "export const a = 1;\nexport * from './b.js';",
    'js/core/b.js': 'export const b = 2;',
    'js/features/entry.js': "export default async () => (await import('./landing.js')).default();",
    'js/features/landing.js': "import '../core/b.js';\nexport default () => 1;",
    'js/features/home.js': "import { a } from '../core/a.js';\nexport default () => a;",
    'js/features/late.js': 'export default 1; // loaded later, never at first load',
    ...extra,
  };
  for (const [p, t] of Object.entries(files)) writeFileSync(join(d, p), t);
  return d;
}

test('first-load graph follows static imports and re-exports, not import()', async () => {
  const d = tree();
  const set = [...(await closure(d, ['js/main.js']))].map((f) => f.slice(d.length + 1));
  assert.deepEqual(set.sort(), ['js/core/a.js', 'js/core/b.js', 'js/main.js']);
});

test('a missing import is an error, not a silent zero', async () => {
  const d = tree({ 'js/core/b.js': "import './gone.js';" });
  await assert.rejects(() => closure(d, ['js/main.js']), /Missing file/);
});

test('late screens count toward all screens but not first load', async () => {
  const d = tree();
  const r = await measure(d);
  assert.ok(r.js > r.first.bytes, 'all screens must exceed the first-load graph');
  assert.deepEqual(verdict(r), []);
});

test('verdict names each limit that is exceeded and a stray modulepreload', () => {
  const ok = { first: { bytes: 1 }, js: 1, css: 1, total: 1, strays: [] };
  assert.deepEqual(verdict(ok), []);
  assert.deepEqual(verdict({ ...ok, first: { bytes: BUDGET.jsFirst + 1 } }), ['js first load']);
  assert.deepEqual(verdict({ ...ok, js: BUDGET.jsAll + 1 }), ['js all screens']);
  assert.match(verdict({ ...ok, strays: ['/js/features/late.js'] })[0], /modulepreload/);
});

test('the real app holds both JavaScript limits', async () => {
  const r = await measure(new URL('../web', import.meta.url).pathname);
  assert.deepEqual(verdict(r), []);
});
