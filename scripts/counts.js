// Prints the usage counts of the last days. Usage: node scripts/counts.js [days]
import { join } from 'node:path';
import { loadConfig } from '../server/lib/config.js';
import { openDb } from '../server/lib/db.js';

const days = Number(process.argv[2]) || 14;
const db = openDb(join(loadConfig().dataDir, 'skillink.db'));
const since = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
for (const r of db.prepare('SELECT day, name, browser, n FROM event_counts WHERE day >= ? ORDER BY day, name, browser').all(since)) console.log(`${r.day}  ${r.name.padEnd(24)} ${r.browser.padEnd(12)} ${r.n}`);
db.close();
