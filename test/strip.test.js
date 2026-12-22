import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { strip } from '../scripts/strip.js';

const web = fileURLToPath(new URL('../web', import.meta.url));

test('the build drops comment lines and keeps everything else', () => {
  assert.equal(strip("// a\n  // b\nconst u = 'https://x'; // kept\n"), "const u = 'https://x'; // kept\n");
});

test('no comment-like line in the app sits inside a multi-line template string', () => {
  for (const f of readdirSync(web, { recursive: true }).filter((n) => n.endsWith('.js'))) {
    let open = false;
    readFileSync(join(web, f), 'utf8').split('\n').forEach((line, i) => {
      if (/^\s*\/\//.test(line)) { assert.ok(!open, `${f}:${i + 1} would be cut out of a template string`); return; }
      if ((line.replace(/\\./g, '').split('`').length - 1) % 2) open = !open;
    });
  }
});
