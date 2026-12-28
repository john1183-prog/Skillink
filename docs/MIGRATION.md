# Moving Skillink to a server, or to a new one

Written 26 Dec 2026. Today the Vercel project serves the static files only (`vercel.json`), so sign-in, exams, sharing and badge checks need a server that does not exist yet.

## What the host must have
- Node 22 (`.nvmrc`), one machine, a **persistent disk** (the database is one SQLite file, so serverless hosting will not do) and HTTPS in front.
- Build, then run: `node scripts/stamp.js && ROOT=dist node server/main.js`.
- The build also writes `dist/catalog.json`, which the app uses only where there is no server (today’s Vercel copy), so careers and skills still show there. Nothing to do on a real host.

## Settings (secrets go in the host's secret store, never in the repo)
| Name | Value |
|---|---|
| `NODE_ENV` | `production`. The server then refuses to start if a required setting is missing. |
| `SERVER_SECRET` | 32 or more random characters. Changing it only voids emailed codes still in flight. |
| `SKILLINK_SIGNING_KEY` | Private key from `node scripts/make-signing-key.js`. Keep the same one when moving. |
| `PUBLIC_URL` | `https://your-domain`, no path, 80 characters at most. It is printed in links and QR codes. |
| `DATA_DIR` | A folder on the persistent disk. |
| `RESEND_API_KEY`, `MAIL_FROM` | Email. The sending domain must be verified with the provider (DNS records). |
| `SUPPORT_EMAIL` | Shown to people who need help. |
| `HOST`, `PORT` | `HOST` is `127.0.0.1` unless set; platforms that route to a container need `0.0.0.0`. |
| `TRUST_PROXY` | `1` only behind your own reverse proxy (rate limits then use `X-Forwarded-For`). |
| `BACKUP_KEY` | For backups; without it no backup opens. See `docs/security/backups.md`. |

Leave `DEV_INBOX` and `SHOW_LEGAL_DRAFTS` unset. The `IP_*` limits and `WRITES_PER_USER_PER_10_MIN` are optional.

## First install
1. `node scripts/make-signing-key.js`, then set the secrets above.
2. `node scripts/make-staff.js <email> admin`.
3. `node scripts/seed-content.js`. Seed questions arrive **in review**: a reviewer must approve them before practice, exams or the landing-page sample question appear.

## Moving data from an old server
1. Pick a quiet time with **no exam in progress**: unsent answers live on the candidate's phone and go to the old address.
2. Stop the old server and copy `DATA_DIR` whole (`skillink.db`, its `-wal` and `-shm` files, `withdrawals.jsonl`). Or use `scripts/backup.js` and `scripts/restore.js`, which also ends every session.
3. Keep the same signing key. If it is lost, old badges still verify (the database holds the public halves); set a new key and the old one is retired.

## If the domain changes
- Printed QR codes and shared links keep the old address. Keep the old domain redirecting `/p/*`, `/b/*` and `/verify`. The check page also accepts a pasted old link.
- Anything kept only in the browser stays behind: a guest's practice history and chosen career, the installed home-screen app, and unsent answers.
- Signed-in people sign in again ("Email me a code" needs no password).
- Remove or redirect the Vercel project so there are not two copies of the site.

## Check after moving
`/api/health` answers 200; `/.well-known/skillink-keys.json` lists your key; a sign-in code arrives by email; an existing passport link opens; a test account can finish an exam; backups are scheduled and copied off the machine.
