# Launch checklist (chat 13 gate)

Nothing is ticked without evidence: a commit, a date and a result, or a name of the file that holds it. The owner signs at the end.

Hosting and moving: see `docs/MIGRATION.md`.

## Done in the code
- [x] Leaked signing key can be distrusted and badges re-signed (E135, `test/key-compromise.test.js`)
- [x] Records past their retention period are removed (E136, `test/retention.test.js`)
- [x] Encrypted backup and restore, tested on made-up data (E137, `test/backup.test.js`)
- [x] Exam locks hold with two processes (`test/exam-two-process.test.js`)
- [x] Refused sign-in takes about the same time with or without an account (`tools/signin-timing.mjs`, 23 Dec)
- [x] Full git history scanned for tokens and private keys (23 Dec, nothing but `.env.example`). Scan again before launch
- [x] Content checks fail when removed: self-review, review-by date, practice-only bank, formula guard (23 Dec)
- [x] Incident plan and draft messages (`docs/security/`)

- [x] Every screen the browser checks visit has named controls and one main heading (Chromium, `tools/a11y.py`)
- [x] Learning and exam screens checked with a slowed processor on slow 4G (`tools/learning.py`, `tools/exam.py`)

## Still to build (found by an audit on 24 Dec; none needs hosting)
- [x] Usage counts (E18, `test/events.test.js`, `scripts/counts.js`)
- [x] School email verification (E140, `test/school-email.test.js`)
- [x] Text follows the phone's size setting; screens checked at twice the size (E77, E142, `tools/a11y.py`)
- [x] Staff code email has its own wording; code emails give the support address once `SUPPORT_EMAIL` is set
- [x] Strict-Transport-Security sent over HTTPS
- [x] Content screens checked in Firefox and WebKit (`tools/content.py`, CI on 006da71)
- [x] Resend's retention period and storage country written into `docs/security/personal-data.md`
- [x] Reviewer notes: kept with the question's history, never about a person (recorded in the inventory)
- [ ] Landing page figures from the strategy PDF were never added (corrected 25 Dec). The owner supplies the exact sentences and sources, or drops them

## Still open from the backlog (checked against the code, 25 Dec)
- [ ] **No exam questions exist.** `content/seed` holds 16 data analyst samples, all practice. Each of the 13 skills needs about 40 exam questions (30 at least) and some practice ones, approved by a reviewer who did not write them
- [ ] The badge screen shows no badge code or `/b/` link. The owner decides first: such a link cannot be switched off without withdrawing the badge
- [ ] No learning link for troubleshooting or customer support. The statistics link is an archived page (review by 31 March 2027)
- [ ] Extra time can be set only on the exam start screen, not in Settings

## Security gates of section 14 (pilot)
- [x] Authorisation matrix green (`test/authz.test.js`)
- [x] Rate limits kept in the database, so a restart does not reset them
- [x] Headers and content policy checked by tests (`test/server.test.js`, `test/pages.test.js`)
- [x] Staff need a second step, a code by email
- [ ] Backups running and one restore drill on the real server
- [ ] Full history scanned for secrets again just before the pilot
- [ ] Node pinned to a patched release on the server (`.nvmrc`), checked at deploy

## Needs hosting
- [ ] Server chosen and set up with TLS; `vercel.json` sends the server's paths to it
- [ ] Deploy check: every public page, sign-in by email, one whole exam, one share link, `PUBLIC_URL` set (then required in code), and a link preview seen in WhatsApp
- [ ] Load test on the real host, both forms (`docs/testing/load.md`)
- [ ] Backups scheduled and copied to another provider; one timed restore (`docs/security/backups.md`)
- [ ] Monitoring and error logs (`docs/launch/monitoring.md`)

## Needs the owner
- [ ] Question reviewers named (P1/O2, Issue #16). No real exam bank can go live without them
- [ ] First job listings, or who curates them
- [ ] Who answers support (P4), who holds the keys and the offline copy (P3), who pays (P6)
- [ ] Lawyer chosen and business registered (P2); a backup person for incidents
- [ ] Incident plan rehearsed once
- [ ] Secrets made and stored: `SERVER_SECRET`, `SKILLINK_SIGNING_KEY`, `BACKUP_KEY`
- [ ] Set `SUPPORT_EMAIL=skillink01@gmail.com` on the server (address approved 15 Dec)
- [ ] Screen-reader checklist on real phones (`docs/testing/screen-reader-checklist.md`)
- [ ] Browser checks on a basic Android phone and an iPhone
- [ ] Usability round: 5 people, including poor eyesight, a basic phone, an iPhone and a recruiter
- [ ] External security test, findings fixed
- [ ] Lawyer has read privacy, terms, the data inventory and incident messages
- [ ] Enough approved exam questions for every exam offered
- [x] Contact address for reports and incidents published (skillink01@gmail.com, on Help)

Signed: ______  Date: ______
