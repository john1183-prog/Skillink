import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { strip } from '../scripts/strip.js';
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
  // Measured as shipped: the build leaves comment lines out (E134), so they must not count here either (E138).
  const shipped = mkdtempSync(join(tmpdir(), 'sk-ship-'));
  try {
    cpSync(new URL('../web', import.meta.url).pathname, shipped, { recursive: true });
    for (const f of readdirSync(shipped, { recursive: true })) if (f.endsWith('.js')) writeFileSync(join(shipped, f), strip(readFileSync(join(shipped, f), 'utf8')));
    assert.deepEqual(verdict(await measure(shipped)), []);
  } finally { rmSync(shipped, { recursive: true, force: true }); }
});

// ---- E115: the staff screens have their own limit and never reach a student's phone ----------------------------------------
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { shellFiles } from '../scripts/shell-list.js';

test('staff files are counted against their own limit, and not in all screens or the total', async () => {
  const d = tree({ 'js/features/staff-queue.js': 'export default ' + JSON.stringify('x'.repeat(3000)) + ';' });
  mkdirSync(join(d, 'js/ui'), { recursive: true });
  writeFileSync(join(d, 'js/ui/staff-nav.js'), 'export default ' + JSON.stringify('y'.repeat(2000)) + ';');
  const r = await measure(d);
  assert.ok(r.jsStaff > 0 && r.jsStaff < 400, 'compressed, a few hundred bytes at most');
  const plain = await measure(tree());
  assert.equal(r.js, plain.js, 'all screens did not grow');
  assert.equal(r.total, plain.total, 'the total did not grow');
});

test('the staff limit is its own: over it fails the build with its own name, and the others are untouched', () => {
  const ok = { first: { bytes: 1 }, js: 1, jsStaff: BUDGET.jsStaff, css: 1, total: 1, strays: [] };
  assert.deepEqual(verdict(ok), []);
  assert.deepEqual(verdict({ ...ok, jsStaff: BUDGET.jsStaff + 1 }), ['js staff screens']);
  assert.equal(BUDGET.jsStaff, 30 * 1024);
});

test('the service worker keeps no staff screen on a phone', () => {
  const files = ['/index.html', '/js/features/home.js', '/js/features/staff-queue.js', '/js/ui/staff-nav.js', '/js/features/staffing.js', '/js/core/staff.js'];
  assert.deepEqual(shellFiles(files), ['/index.html', '/js/features/home.js', '/js/features/staffing.js', '/js/core/staff.js']);
});

test('no file a student can be given imports a staff screen, except main.js through import()', () => {
  const root = new URL('../web/js/', import.meta.url).pathname;
  const all = [];
  const walk = (dir) => { for (const n of readdirSync(dir)) { const p = join(dir, n); if (statSync(p).isDirectory()) walk(p); else if (n.endsWith('.js')) all.push(p); } };
  walk(root);
  const isStaff = (p) => /\/(features|ui)\/staff-[^/]+\.js$/.test(p);
  const offenders = [];
  for (const f of all.filter((p) => !isStaff(p))) {
    const text = readFileSync(f, 'utf8');
    if (/(?:from|import)\s*\(?\s*['"][^'"]*staff-[^'"]+['"]/.test(text) && !f.endsWith('/main.js')) offenders.push(f.slice(root.length));
    if (/^\s*(?:import|export)\s[^;]*['"][^'"]*staff-[^'"]+['"]/m.test(text)) offenders.push(f.slice(root.length) + ' (static)');
  }
  assert.deepEqual(offenders, []);
});
