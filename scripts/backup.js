// Makes one encrypted backup. Usage: BACKUP_KEY=... node scripts/backup.js <folder>
// Make the key once with: node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
import { copyFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { backup, parseKey } from '../server/backup.js';
import { loadConfig } from '../server/lib/config.js';
import { LEDGER_NAME } from '../server/lib/ledger.js';

const [outDir] = process.argv.slice(2);
try {
  if (!outDir) throw new Error('Usage: node scripts/backup.js <folder>');
  const { dataDir } = loadConfig();
  console.log(backup({ dbFile: join(dataDir, 'skillink.db'), outDir, key: parseKey(process.env.BACKUP_KEY) }));
  // The newest withdrawal list travels with the backups. It holds random ids only.
  if (existsSync(join(dataDir, LEDGER_NAME))) copyFileSync(join(dataDir, LEDGER_NAME), join(outDir, LEDGER_NAME));
} catch (err) { console.error(err.message); process.exit(1); }
