// Dev and render checks only: a live exam bank for python-basics (with a sentinel in every key part, so a check can prove
// none of it reaches a phone). Usage: DATA_DIR=... node tools/seed-exam.mjs
import { loadConfig } from '../server/lib/config.js';
import { openDb } from '../server/lib/db.js';
import { seedBank } from '../test/helpers/exam.js';
const config = loadConfig(process.env);
const db = openDb(config.dbFile ?? `${config.dataDir}/skillink.db`);
seedBank(db, 'python-basics', 40, { now: Date.now() });
console.log('live exam questions:', db.prepare("SELECT COUNT(*) n FROM items WHERE state = 'live' AND bank = 'exam'").get().n);
db.close();
