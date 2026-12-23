// Restores a backup into DATA_DIR (docs/security/backups.md). Stop the server first.
// Usage: BACKUP_KEY=... node scripts/restore.js <backup file> <newest withdrawals.jsonl>
import { existsSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseKey, restore } from '../server/backup.js';
import { loadConfig } from '../server/lib/config.js';
import { LEDGER_NAME, readLedger } from '../server/lib/ledger.js';

const [backupFile, list] = process.argv.slice(2);
try {
  if (!backupFile || !list) throw new Error('Usage: node scripts/restore.js <backup file> <newest withdrawals.jsonl>');
  if (!existsSync(list)) throw new Error('The withdrawal list was not found. Without it, deleted accounts would come back.');
  const { dataDir } = loadConfig();
  const done = restore({ backupFile, key: parseKey(process.env.BACKUP_KEY), dataDir, entries: readLedger(list) });
  const here = join(dataDir, LEDGER_NAME);
  if (!existsSync(here)) copyFileSync(list, here);
  console.log(`Restored to ${done.file}; ${done.replayed} withdrawals checked. Everyone must sign in again.`);
} catch (err) { console.error(err.message); process.exit(1); }
