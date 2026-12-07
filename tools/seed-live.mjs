// Dev and render checks only: puts the seed questions in a database and makes the practice ones live, as if a
// reviewer had approved them. Real banks go live only through a named reviewer (E42). Usage: DATA_DIR=... node tools/seed-live.mjs
import { readFileSync } from 'node:fs';
import { loadConfig } from '../server/lib/config.js';
import { openDb } from '../server/lib/db.js';
import { importCsv } from '../server/content/items.js';
import { seedPath } from '../server/content/load.js';
const config = loadConfig(process.env);
const db = openDb(config.dbFile ?? `${config.dataDir}/skillink.db`);
const res = importCsv({ db, now: Date.now }, { text: readFileSync(seedPath('data-analyst.csv'), 'utf8'), author: { id: 'seed', role: 'system' } });
if (!res.ok) { console.error(res.errors); process.exit(1); }
const t = Date.now();
db.prepare("UPDATE items SET state = 'live', review_by = ?, updated_at = ? WHERE bank = 'practice'").run(t + 365 * 864e5, t);
console.log('live practice questions:', db.prepare("SELECT COUNT(*) n FROM items WHERE state = 'live' AND bank = 'practice'").get().n);
db.close();
