// Fails the build if the app outgrows the size budget (gzipped bytes, each file compressed on its own).
// JavaScript has two limits (E67): the first-load graph, which is what a phone fetches to show the
// first screen, and all screens together. Static imports are followed; import() is a later screen.
import { readdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// E115 (chat 10): the staff screens have a limit of their own. A student never downloads them (they are left out of the shell and
// only a staff session imports them), so "all screens" and "total" count what a student, a recruiter or a visitor can be given, and
// the staff files are counted against jsStaff. A test fails if a student-reachable file ever imports a staff file.
export const BUDGET = { jsFirst: 60 * 1024, jsAll: 90 * 1024, jsStaff: 30 * 1024, css: 20 * 1024, total: 150 * 1024 };
export const STAFF = /(^|\/)js\/(features|ui)\/staff-[^/]+\.js$/;

// The first screen is the entry (main.js plus what it imports statically) and then either the
// landing page (a new visitor) or Home (everyone else). The larger of the two is the one measured.
// sw.js is included because the phone fetches it on the first visit; legacy.js is not, because
// only browsers without module support ask for it.
export const FIRST = { entry: ['js/main.js', 'js/features/entry.js', 'sw.js'], screens: [['js/features/landing.js'], ['js/features/home.js']] };

async function walk(d) {
  const files = [];
  for (const e of await readdir(d, { withFileTypes: true })) {
    const p = join(d, e.name);
    if (e.isDirectory()) files.push(...(await walk(p)));
    else files.push(p);
  }
  return files;
}

const STATIC = /(?:^|[\n;])\s*(?:import|export)\s+(?:[^'";]*?\s+from\s+)?['"]([^'"]+)['"]/g;

export async function closure(dir, starts) {
  const seen = new Set();
  const todo = starts.map((s) => resolve(dir, s));
  while (todo.length) {
    const f = todo.pop();
    if (seen.has(f)) continue;
    if (!existsSync(f)) throw new Error('Missing file in the import graph: ' + relative(dir, f));
    seen.add(f);
    if (extname(f) !== '.js') continue;
    const text = await readFile(f, 'utf8');
    for (const m of text.matchAll(STATIC)) {
      const spec = m[1];
      if (spec.startsWith('/')) todo.push(join(dir, spec));
      else if (spec.startsWith('.')) todo.push(resolve(dirname(f), spec));
    }
  }
  return seen;
}

const gz = async (f) => gzipSync(await readFile(f)).length;

export async function measure(dir) {
  const sums = { js: 0, jsStaff: 0, css: 0, other: 0 };
  for (const f of await walk(dir)) {
    const ext = extname(f);
    const staff = ext === '.js' && STAFF.test(relative(dir, f).split('\\').join('/'));
    sums[staff ? 'jsStaff' : ext === '.js' ? 'js' : ext === '.css' ? 'css' : 'other'] += await gz(f);
  }
  const base = await closure(dir, FIRST.entry);
  const paths = [];
  const everything = new Set(base);
  for (const s of FIRST.screens) {
    const set = new Set([...base, ...(await closure(dir, s))]);
    let bytes = 0;
    for (const f of set) {
      everything.add(f);
      if (extname(f) === '.js') bytes += await gz(f);
    }
    paths.push({ screen: s[0], bytes, files: set.size });
  }
  const worst = paths.reduce((a, b) => (b.bytes > a.bytes ? b : a));
  // Every modulepreload in index.html must exist and belong to the first-load graph, or it is wasted bytes.
  const html = existsSync(join(dir, 'index.html')) ? await readFile(join(dir, 'index.html'), 'utf8') : '';
  const strays = [];
  for (const m of html.matchAll(/<link rel="modulepreload" href="([^"]+)"/g)) {
    if (!everything.has(join(dir, m[1]))) strays.push(m[1]);
  }
  return { ...sums, total: sums.js + sums.css + sums.other, first: worst, firstPaths: paths, strays };
}

export function verdict(r) {
  const over = [];
  if (r.first.bytes > BUDGET.jsFirst) over.push('js first load');
  if (r.js > BUDGET.jsAll) over.push('js all screens');
  if (r.jsStaff > BUDGET.jsStaff) over.push('js staff screens');
  if (r.css > BUDGET.css) over.push('css');
  if (r.total > BUDGET.total) over.push('total');
  if (r.strays.length) over.push('modulepreload outside the first-load graph: ' + r.strays.join(', '));
  return over;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const dir = existsSync(join(root, 'dist')) ? join(root, 'dist') : join(root, 'web');
  const r = await measure(dir);
  const kb = (n) => (n / 1024).toFixed(1) + ' KB';
  console.log(`${relative(root, dir)}: js first load ${kb(r.first.bytes)} / ${kb(BUDGET.jsFirst)} (${r.first.screen.split('/').pop()}, ${r.first.files} files), js all screens ${kb(r.js)} / ${kb(BUDGET.jsAll)}, js staff screens ${kb(r.jsStaff)} / ${kb(BUDGET.jsStaff)}, css ${kb(r.css)} / ${kb(BUDGET.css)}, total ${kb(r.total)} / ${kb(BUDGET.total)} (${kb(r.total + r.jsStaff)} with the staff screens)`);
  for (const p of r.firstPaths) console.log(`  first screen ${p.screen.split('/').pop()}: ${kb(p.bytes)}`);
  const over = verdict(r);
  if (over.length) {
    console.error('Over budget: ' + over.join('; '));
    process.exit(1);
  }
}
