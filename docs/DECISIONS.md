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
