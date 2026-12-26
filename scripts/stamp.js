// Builds dist/ from web/: copies the files, then stamps sw.js with a content hash and the
// precache list, and writes version.json. App code is not bundled; whole-line comments are left out of the copy (E134).
import { cp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { shellFiles } from './shell-list.js';
import { strip } from './strip.js';
import { publicCatalog } from '../server/content/practice.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const src = join(root, 'web');
const out = join(root, 'dist');

async function walk(dir) {
  const files = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await walk(p)));
    else files.push(p);
  }
  return files.sort();
}

await rm(out, { recursive: true, force: true });
await cp(src, out, { recursive: true });
for (const f of await walk(out)) if (f.endsWith('.js')) await writeFile(f, strip(await readFile(f, 'utf8')));

const files = (await walk(out)).map((f) => '/' + relative(out, f).split(sep).join('/'));
const shell = shellFiles(files);
if (!shell.includes('/index.html')) throw new Error('index.html is missing from web/');

const hash = createHash('sha256');
for (const f of shell) {
  hash.update(f);
  hash.update(await readFile(join(out, f)));
}
const build = hash.digest('hex').slice(0, 10);

const swPath = join(out, 'sw.js');
let sw = await readFile(swPath, 'utf8');
if (!sw.includes('__BUILD__') || !sw.includes('"__SHELL__"')) throw new Error('sw.js placeholders are missing');
sw = sw.replace('__BUILD__', () => build).replace('"__SHELL__"', () => JSON.stringify([...shell, '/version.json']));
await writeFile(swPath, sw);
await writeFile(join(out, 'version.json'), JSON.stringify({ build, files: shell.length }) + '\n');
// The public catalogue as a file, so a copy of the site with no server can still show careers and skills.
await writeFile(join(out, 'catalog.json'), JSON.stringify(publicCatalog()));

console.log(`stamped build ${build}: ${shell.length} files precached`);
