import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openDb } from '../server/lib/db.js';
import { COLUMNS } from '../server/content/schema.js';
import { importCsv } from '../server/content/items.js';

const doc = readFileSync(new URL('../docs/content/authoring-prompt.md', import.meta.url), 'utf8');

test('the authoring prompt names exactly the real columns, in order', () => {
  assert.ok(doc.includes(COLUMNS.join(',')), 'the header row in the prompt matches COLUMNS');
});

test('the example sheet in the authoring prompt passes the validator', () => {
  const example = /```csv\n([\s\S]*?)```/.exec(doc)[1];
  const res = importCsv({ db: openDb(':memory:'), now: Date.now }, { text: example, author: { id: 'a', role: 'reviewer' }, dry: true });
  assert.equal(res.ok, true, JSON.stringify(res.errors));
  assert.equal(res.valid, 2);
});
