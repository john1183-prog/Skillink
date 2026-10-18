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
