# Backups and restoring

## Make one
Once: `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"`. Keep this as `BACKUP_KEY` in a password manager and on the server. **Without it no backup opens.**

Daily: `BACKUP_KEY=... node scripts/backup.js <folder>`. Safe while the server runs. It writes one encrypted file, removes those older than 35 days, and copies `withdrawals.jsonl` beside them. **TODO** (needs hosting): schedule it, copy the folder to a different provider, and copy `withdrawals.jsonl` there more often than daily.

## Restore
1. Stop the server. Move the damaged `skillink.db` (and `-wal`, `-shm`) somewhere else.
2. `BACKUP_KEY=... node scripts/restore.js <backup file> <withdrawals.jsonl>`. Use the newest list you have, from the server's data folder if it survived.
3. Start the server.

A restore repeats account deletions, withdrawn badges and share links, visibility choices, blocks (also those made from an invitation), employer suspensions, ended job listings and compromised keys. It ends every session. A password changed since the backup is cleared, so the old one never works again: the person signs in with an emailed code and sets a new one, and a member of staff runs `node scripts/make-staff.js <email> <role> --reset`. Keep the backup file's name: the restore reads the time from it, and clears every password on the list if it cannot.

## What a restore loses
Everything else since the backup: new accounts, exam results, badges, invitations, new passwords (cleared, see above) and staff decisions other than those above. A badge issued after the backup reads as withdrawn, so its holder must be told. Anything withdrawn after the newest copy of the list is also lost.

## Drill
`node --test test/backup.test.js` runs a backup and restore on made-up data. Before the pilot, do one by hand on the real server and time it.
