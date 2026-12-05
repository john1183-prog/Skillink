# Decisions

Locked unless a later entry says otherwise. The earlier TRDs are guidance only.

## Product
- Full product with portals, built as one shared core with portals on top. Ship order: student, recruiter, institution, mentorship and community.
- Launch fields: tech and engineering.
- Practice works offline. Badge exams need internet and a signed-in account. A dropped connection mid-attempt gets a grace window.
- Coding skills in v1: code-reading questions, project rubrics, in-browser practice. A code runner on a separate isolated server comes later.
- Questions are AI-drafted, human-reviewed, and current with what the industry uses today. Each carries sources and a review-by date.
- Tests might be paid. Practice stays free.
- Brand spelling: Skillink.

## Engineering
- Plain JavaScript and CSS, no framework, no bundler. Installable PWA with a service worker and IndexedDB; thin Android wrapper later.
- Backend: Node and SQLite on one small server with continuous backups, server-side sessions, Ed25519-signed badges. No Redis or Celery.
- Sign-in: email and password, or an emailed 6-digit code. Creating an account and resetting a password both use the code, which also proves the address. A password is optional at sign-up (`PASSWORD_REQUIRED_AT_SIGNUP` in `web/js/features/signin.js` flips that).
- Passwords are hashed with scrypt (N=32768, r=8, p=3, a random salt per password), stored as `scrypt$N$r$p$salt$hash` so the cost can be raised and old hashes upgraded at the next sign-in. Rules: 8 to 128 characters, no obvious choices. Only failed attempts are rate limited (10 per email per 15 minutes). Wrong password and unknown email look identical, in message and in timing. Changing a password signs other devices out and needs the current one, except right after an emailed code (that is how Forgot password works).
- Sessions are server-side, in SQLite, behind an HttpOnly cookie. Only a hash of the cookie token is stored.
- Hosting: Vercel for now for the front end (note: the free Hobby plan is non-commercial only). The API needs a server with a persistent disk, so it will not run on Vercel functions. `server/main.js` serves both the app and the API from one process; once it is hosted, point `/api/*` at it with a rewrite in `vercel.json` so cookies stay first-party. Until then sign-in on a Vercel preview says it is not available yet.
- Email provider: to be decided (leading option: Resend behind a one-function adapter).

## Look
- Glass for navigation and overlays, paper for content. Cream paper for study screens, white for exams. Ink-blue accent (#1e3a5f). Light mode first, dark mode later.

## Frictionless first
Making the site frictionless is a standing priority. Every new screen is judged against these.
- No sign-in wall. Anything that does not earn trust works as a guest, stored on the device. Signing in is only needed for badge exams, cloud sync and a verifiable shareable passport. Local progress attaches to the account on sign-in.
- Sign-in is one screen with email and password (Show/Hide, password-manager hints, keyboard opens on the right field). Creating an account and Forgot password use an emailed code: `autocomplete="one-time-code"`, a numeric keypad, paste support, auto-submit on the last digit and a resend timer.
- First value in three taps or fewer. Profile questions are optional and asked just in time, not up front.
- Instant by default: the shell comes from the cache, local data never shows a spinner, and network data shows a placeholder, not a blank screen.
- Never lose work: answers and progress autosave on every change, and quizzes resume where the person left off.
- The install prompt is never shown on the first visit. Update prompts never appear during an exam.
- Touch targets are at least 44 px, navigation sits at the bottom for one-handed use, and forms use the right input types and autocomplete hints.
- Anyone with a share link, such as a recruiter, can view and verify a passport without an account.
- Errors say what to do next, and offline states say what still works.

## Added after the feature audit (see PARITY.md)
- Opportunities (curated list with apply links) joins Release 1; recruiter-posted opportunities come with the recruiter portal.
- An optional, online-only AI coach (CV feedback, cover letters, interview practice) joins Release 1, behind a server route with rate limits.

## Known risks
- Email quota: the free Resend plan allows 100 emails a day, so a burst of sign-in codes (or someone requesting codes for random addresses) can use it up. Per-address and per-IP limits help; a daily cap and a challenge step are the next defences.
- Per-IP limits are generous on purpose, because a campus or mobile network puts many people behind one address.
- `node:sqlite` is still marked experimental in Node 22. If it changes, the data layer is one small file (`server/lib/db.js`).

## Changes from the design lock (3 Dec 2026)
The design lock (section numbers below) was agreed on 2 Dec 2026 and lists where this log is out of date. Each entry says what changed and why. A later entry beats an earlier one.
- 2026-12-03 Launch fields: unchanged. Tech and engineering, with the three careers the demo already has (data analyst, embedded systems, renewable energy) and about 15 shared skills (lock D2).
- 2026-12-03 Spelling: Skillink, one spelling everywhere (lock D7). The name check against other projects called SkillLink is still open (O5), so do not print the name anywhere new until it is done.
- 2026-12-03 AI coach: moves from Release 1 to Release 2. It is online-only and costs money per use, and nothing in the first stranger's path (a recruiter opening a link) needs it. Supersedes "Added after the feature audit".
- 2026-12-03 Ship order: student first, then a thin recruiter workspace in Release 1 (check a passport, search people who opted in, one shortlist, invite by email), then institutions in Release 2. Community forums are cut. Mentors exist only as reviewers and endorsers, because moderating a forum costs more than a tool should and the product is a tool, not a network (lock E8, rulings 16 and 17).
- 2026-12-03 Coding skills: Release 1 uses objective items only (multiple choice, calculations with changing numbers, predict-the-output, spot-the-bug, order-the-lines). Project rubrics become the Release 2 "Reviewed project" level. Supersedes "code-reading questions, project rubrics, in-browser practice".
- 2026-12-03 Password: 15 or more characters for a password-only account, 8 or more only with a second step; no composition rules; pasting allowed (lock D4, E17). Decided, not built: the code still enforces 8 to 128 until chat 2 raises it.
- 2026-12-03 Touch targets: at least 48 px, up from 44 px, so thumbs on budget phones miss less. Supersedes the 44 px line under "Frictionless first".
- 2026-12-03 Hosting: one small virtual server with a persistent disk runs the Node server behind a Caddy reverse proxy that handles HTTPS, serving the app, the API and the public pages from one origin. Supersedes "Vercel for now". Vercel's free plan is non-commercial only, and cookies must stay first-party (lock E1). The region is chosen by measurement with `tools/rtt.sh`.
- 2026-12-03 Email provider: keep the one-function adapter and start on Resend. The free plan stops at 100 emails a day, so the pilot starts on the paid plan (lock E3). Supersedes "to be decided".
- 2026-12-03 Backups: a snapshot of the database every 5 minutes, encrypted, stored at a different provider, with a monthly restore drill (lock E2). Supersedes "continuous backups".
- 2026-12-03 Accounts have one role, fixed when the account is made: candidate, recruiter, reviewer, admin, or institution (reserved for Release 2). The sign-in door decides only the role of a new account. An existing email keeps its role whichever door it uses. A person who is both uses two emails. Roles are stored in `users.role` (migration 003) and a database trigger refuses to change one.
- 2026-12-03 Contracts live in the repo: `docs/contracts/` (data model, state machines, API) and `docs/security/` (authorisation matrix, ids and account enumeration, personal data and retention, incident plan). The endpoint table in `server/contract.js` is the single source; `docs/contracts/api.md` and `docs/security/authz-matrix.md` are generated from it by `scripts/gen-contracts.js`, and a test fails when they are stale.
- 2026-12-03 Server logs go through `server/lib/log.js`, which removes emails, long tokens and six-digit codes. A test fails if any server file calls `console.error` or `console.warn` directly.
- 2026-12-03 Chat 2a (server side of Doors, roles and Step 0): `needRole` guards routes by role, and `sync` is candidates only. A new account takes its role from the door (`door: recruiter` or student) and an existing account keeps its role. Staff cannot sign in at the public doors, and the answer looks like any wrong password or code. Password minimum is 15 characters for everyone, with a ban list of long common choices and any short repeated chunk (lock D4, E17). Rate-limit counters moved into SQLite (migration 009, keys hashed) so they survive restarts (E6). Writes must say they are same-origin: `Sec-Fetch-Site` decides when present, otherwise `Origin` must match the host, and a write with neither is refused (E14). Body caps are 4 KB for sign-in, 16 KB for other writes and 64 KB for sync (E16). Node is pinned to the 22 line in `engines` and `.nvmrc`, and CI reads `.nvmrc` (E5). Extra headers: Permissions-Policy, Cross-Origin-Opener-Policy and Cross-Origin-Resource-Policy (E14); Strict-Transport-Security belongs to the Caddy proxy.
- 2026-12-03 Chat 2b, first half (client): sign-in takes a door (`/signin` student, `/hire/signin` recruiter) and sends it with the code request; where you land follows your role (recruiters in `/hire`, everyone else on Home), whichever door you used. The router has a guard hook and each route can name the roles it allows; a guest is sent to the right sign-in with a way back, and the wrong kind of account is sent to its own home. The tab bar follows the role (students four study tabs; recruiters Check and Account, because search and shortlist screens do not exist yet and a tab must never lead nowhere). New screens: the recruiter workspace shell, Help. A browser too old for modules, or with JavaScript off, gets a plain notice. Reduced-motion and scroll-padding rules added. Tab icon contrast measured at 6.4:1 or better (icons need 3:1), so no change. Real-browser flows live in `tools/flows.py` and run in CI.
- 2026-12-05 E25 built. `/staff` (password) then the emailed code, at `POST /api/v1/staff/login` and `/staff/verify`. The code lives in its own table, `staff_codes` (migration 010), with one row per staff account and a foreign key to the user. A row exists only after a correct staff password, so it is the flag that the password step happened. A code asked for at a public door can never be used at `/staff/verify`, and the reverse. Tests: `test/staff.test.js`.
- 2026-12-05 Every password failure (wrong, unknown email, ordinary account, no password) is the same `invalid_credentials`. Every code failure (wrong, expired, used, never issued, not staff) is the same `invalid_code`, with no attempts-left count. Five wrong passwords per email in 15 minutes lock that email, unknown emails included, so the lock reveals nothing.
- 2026-12-05 E29 Staff sessions and the device. A staff session lasts 12 hours and is never renewed. Staff identity is never written to the device (no IndexedDB `user`, no remembered email, no profile sync), because staff may use shared computers. The staff desk therefore waits for the server's answer about who is signed in, and a full page load of any non-staff screen moves staff to their desk once the server confirms them. Changes if staff complain about signing in daily (then 24 hours), or if staff tools must work offline (then rethink, with the lawyer).
- 2026-12-05 E30 Staff accounts. `scripts/make-staff.js <email> <reviewer|admin> [--reset]` makes the account with a generated password printed once. `--reset` sets a new password and signs the person out everywhere; it never turns an ordinary account into staff.
- 2026-12-05 E31 Guard bug found by test. `landingFor` sent every non-recruiter to `/`, which student routes refuse for staff, so a staff session would have looped forever. Roles and landings now live in `web/js/shared/roles.js`, with a test that every role lands on a screen that admits it.
- 2026-12-05 A staff sign-in writes one audit row (ids only). Failed attempts write nothing, so an attacker cannot fill an insert-only log.
- 2026-12-05 `/staff` and below send `X-Robots-Tag: noindex`. There is deliberately no `robots.txt` entry, because it would advertise the door.
