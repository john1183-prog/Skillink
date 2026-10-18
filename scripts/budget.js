// Fails the build if the app outgrows the size budget (gzipped bytes of everything shipped).
import { readdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const dir = existsSync(join(root, 'dist')) ? join(root, 'dist') : join(root, 'web');
const BUDGET = { js: 60 * 1024, css: 20 * 1024, total: 150 * 1024 };

async function walk(d) {
  const files = [];
  for (const e of await readdir(d, { withFileTypes: true })) {
    const p = join(d, e.name);
    if (e.isDirectory()) files.push(...(await walk(p)));
    else files.push(p);
  }
  return files;
}

const sums = { js: 0, css: 0, other: 0 };
for (const f of await walk(dir)) {
  const size = gzipSync(await readFile(f)).length;
  const ext = extname(f);
  sums[ext === '.js' ? 'js' : ext === '.css' ? 'css' : 'other'] += size;
}
const total = sums.js + sums.css + sums.other;
const kb = (n) => (n / 1024).toFixed(1) + ' KB';
console.log(`${relative(root, dir)}: js ${kb(sums.js)} / ${kb(BUDGET.js)}, css ${kb(sums.css)} / ${kb(BUDGET.css)}, total ${kb(total)} / ${kb(BUDGET.total)}`);

const over = [];
if (sums.js > BUDGET.js) over.push('js');
if (sums.css > BUDGET.css) over.push('css');
if (total > BUDGET.total) over.push('total');
if (over.length) {
  console.error('Over budget: ' + over.join(', '));
  process.exit(1);
}
