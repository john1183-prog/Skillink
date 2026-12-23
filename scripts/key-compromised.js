// Marks a leaked signing key so that nothing it signed verifies (docs/security/incident-plan.md).
// Usage: node scripts/key-compromised.js                 lists the keys
//        node scripts/key-compromised.js <key id> --yes  marks one. There is no way back.
import { join } from 'node:path';
import { keyRows, markCompromised } from '../server/credentials/keys.js';
import { loadConfig } from '../server/lib/config.js';
import { openDb } from '../server/lib/db.js';
import { LEDGER_NAME, fileLedger } from '../server/lib/ledger.js';

const [keyId, flag] = process.argv.slice(2);
const { dataDir } = loadConfig();
const db = openDb(join(dataDir, 'skillink.db'));
const ctx = { db, now: Date.now, ledger: fileLedger(join(dataDir, LEDGER_NAME), Date.now) };
const fail = (message) => { console.error(message); process.exit(1); };

if (!keyId) {
  for (const k of keyRows(ctx)) console.log(`${k.key_id}  made ${new Date(k.created_at).toISOString()}  ${k.compromised_at ? 'COMPROMISED' : k.retired_at ? 'retired' : 'in use'}`);
} else {
  if (flag !== '--yes') fail('This cannot be undone. Add --yes to mark the key.');
  try { markCompromised(ctx, keyId); } catch (err) { fail(err.message); }
  console.log('Marked. Now put a new key in SKILLINK_SIGNING_KEY and restart the server: current badges are signed again at start.');
}
db.close();
