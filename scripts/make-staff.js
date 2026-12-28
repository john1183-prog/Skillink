// Makes a staff account, or resets its password. Staff accounts are never made through a door (E19).
// Usage: node scripts/make-staff.js <email> <reviewer|admin> [--reset]
// The password is generated here and printed once; it is never stored in readable form and never in a shell history.
import { randomInt } from 'node:crypto';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { loadConfig } from '../server/lib/config.js';
import { openDb } from '../server/lib/db.js';
import { hashPassword, normalizeEmail } from '../server/lib/auth.js';
import { LEDGER_NAME, fileLedger } from '../server/lib/ledger.js';

const [rawEmail, role, flag] = process.argv.slice(2);
const email = normalizeEmail(rawEmail);
const fail = (message) => { console.error(message); process.exit(1); };
if (!email) fail('Usage: node scripts/make-staff.js <email> <reviewer|admin> [--reset]');
if (!['reviewer', 'admin'].includes(role)) fail('The role must be reviewer or admin.');
if (flag && flag !== '--reset') fail('Unknown option. The only option is --reset.');

// 24 characters from an alphabet without look-alikes, in groups of four: about 110 bits.
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const group = () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
const password = Array.from({ length: 6 }, group).join('-');

const config = loadConfig();
const db = openDb(join(config.dataDir, 'skillink.db'));
const found = db.prepare('SELECT id, role FROM users WHERE email = ?').get(email);
if (flag === '--reset') {
  if (!found || !['reviewer', 'admin'].includes(found.role)) fail('No staff account has that email.');
  db.exec('BEGIN');
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(await hashPassword(password), found.id);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(found.id);
  db.prepare('DELETE FROM staff_codes WHERE user_id = ?').run(found.id);
  // A restored backup must not bring the old password back (backups.md).
  fileLedger(join(config.dataDir, LEDGER_NAME), Date.now).note('password', { user: found.id });
  db.exec('COMMIT');
} else {
  if (found) fail('That email already has an account. Use --reset to give a staff account a new password.');
  const t = Date.now();
  db.prepare('INSERT INTO users (id, email, profile, created_at, last_seen_at, role, password_hash) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(randomUUID(), email, '{}', t, t, role, await hashPassword(password));
}
db.close();
console.log(`${flag === '--reset' ? 'Password reset for' : 'Staff account made for'} ${email} (${role}).`);
console.log('Save the password in a password manager now. It is not shown again.');
console.log(`Password: ${password}`);
