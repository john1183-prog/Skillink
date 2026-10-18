// Syntax-checks every JavaScript file (the project has no build step, so this is the first line of defence).
import { readdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

async function walk(d) {
  const files = [];
  for (const e of await readdir(d, { withFileTypes: true })) {
    if (['node_modules', 'dist', '.git'].includes(e.name)) continue;
    const p = join(d, e.name);
    if (e.isDirectory()) files.push(...(await walk(p)));
    else if (p.endsWith('.js')) files.push(p);
  }
  return files;
}

let failed = 0;
const files = await walk(root);
for (const f of files) {
  try {
    execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' });
  } catch (err) {
    failed += 1;
    console.error(`Syntax error in ${relative(root, f)}\n${err.stderr}`);
  }
}
if (failed) process.exit(1);
console.log(`checked ${files.length} files`);
