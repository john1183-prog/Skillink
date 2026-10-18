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
- Sign-in: email one-time code, no passwords.
- Hosting: Vercel for now for the front end (note: the free Hobby plan is non-commercial only). The API needs a server with a persistent disk, so it will not run on Vercel functions.
- Email provider: to be decided (leading option: Resend behind a one-function adapter).

## Look
- Glass for navigation and overlays, paper for content. Cream paper for study screens, white for exams. Ink-blue accent (#1e3a5f). Light mode first, dark mode later.

## Frictionless first
Making the site frictionless is a standing priority. Every new screen is judged against these.
- No sign-in wall. Anything that does not earn trust works as a guest, stored on the device. Signing in is only needed for badge exams, cloud sync and a verifiable shareable passport. Local progress attaches to the account on sign-in.
- Sign-in is one screen: an email field, then a code field with `autocomplete="one-time-code"`, a numeric keypad, paste support, auto-submit on the last digit and a resend timer. Sign-up, sign-in and recovery are the same flow.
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
