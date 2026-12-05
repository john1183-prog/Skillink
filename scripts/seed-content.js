// Puts the seed questions into the database through the same importer staff use, so the seed is held to the same
// rules. Run: node scripts/seed-content.js [csv path]. The author is the id "seed"; no staff account can be it, so
// every reviewer sees every seed question. They arrive in review, never live: only a named reviewer can approve.
import { readFileSync } from 'node:fs';
import { loadConfig } from '../server/lib/config.js';
import { openDb } from '../server/lib/db.js';
import { importCsv } from '../server/content/items.js';
import { seedPath } from '../server/content/load.js';

const config = loadConfig(process.env);
const db = openDb(config.dbFile ?? `${config.dataDir}/skillink.db`);
const file = process.argv[2] ?? seedPath('data-analyst.csv');
const res = importCsv({ db, now: Date.now }, { text: readFileSync(file, 'utf8'), author: { id: 'seed', role: 'system' } });
if (!res.ok) { for (const e of res.errors) console.error(`line ${e.row} ${e.field}: ${e.message}`); process.exit(1); }
console.log(`imported ${res.imported} questions into review`);
db.close();
