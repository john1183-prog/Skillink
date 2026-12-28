# Skillink

Skillink proves what graduates can do. Skills only count once they are verified, and the proof
lives in a signed passport a student can share with employers. It launches for tech and
engineering students in Nigeria.

This is version 2: an offline-first, no-framework web app that installs as a PWA and wraps
easily for phones. The Next.js competition demo is kept at the `demo-v1` tag.

## Run it

```bash
node server/main.js       # http://127.0.0.1:8080  (HOST=0.0.0.0 to test from another device)
node --test               # unit tests
node scripts/check.js     # syntax check of every .js file
node scripts/stamp.js     # build dist/ (stamps the service worker)
node scripts/budget.js    # size budget check
ROOT=dist node server/main.js   # serve the built app with the service worker active
```

Node 22.13 or newer. There are no dependencies to install.

In development, sign-in codes are printed in the terminal that runs the server, and data lives in `.data/`
(ignored by git). Settings come from environment variables:

| Variable | Meaning |
| --- | --- |
| `PORT`, `HOST` | Where to listen (default 127.0.0.1:8080) |
| `ROOT` | Folder to serve: `web` (default) or `dist` |
| `DATA_DIR` | Where the database lives (default `.data`) |
| `NODE_ENV=production` | Refuses to start without the settings below |
| `SERVER_SECRET` | 32+ random characters; signs sign-in codes (required in production) |
| `SKILLINK_SIGNING_KEY` | The private signing key for badges, as JSON from `node scripts/make-signing-key.js` (required in production; dev and tests make their own). Never in the repo or the database |
| `PUBLIC_URL` | The address people open, e.g. `https://skillink.example` (https, no path, at most 80 characters in production). Share links, the QR code and the link-preview tags are built from it, never from the request; without it the print view has no QR code and previews have no image. Optional |
| `RESEND_API_KEY`, `MAIL_FROM` | Real email delivery, e.g. `Skillink <login@your-domain>` (required in production) |
| `SECURE_COOKIES`, `TRUST_PROXY` | `1` behind HTTPS and a proxy; cookies are secure by default in production |
| `WRITES_PER_USER_PER_10_MIN` | Changes one signed-in account may make in 10 minutes (default 600; saving exam answers and signing out are never counted) |
| `IP_REQUESTS_PER_HOUR`, `IP_VERIFY_PER_10_MIN`, `IP_LOGIN_FAILURES_PER_15_MIN`, `IP_PAGES_PER_MIN`, `IP_BADGE_CHECKS_PER_MIN` | Per-IP limits (defaults are generous for shared networks); the last two are for the public pages and badge checks |

## Layout

- `web/` the app: `index.html`, `sw.js`, `css/`, `js/` (`core`, `ui`, `features`, `data`), `icons/`
- `server/` Node server: serves the app and the API (accounts, sessions, sync), SQLite storage, migrations in `server/migrations/`
- `shared/` pure modules used by both sides (scoring, grading), added as needed
- `content/` source content for careers, skills and questions, added with the content packs
- `scripts/` stamp (build), budget, check
- `docs/` decisions and plan

## Rules we hold ourselves to

- No framework, no bundler, no dependency without a written reason in `docs/DECISIONS.md`.
- Size budget (gzipped, each file on its own): JavaScript 60 KB for the first-load graph (what a phone fetches to show the first screen) and 90 KB for all screens together, CSS 20 KB, everything 150 KB. CI runs the check, the tests, the build and `node scripts/budget.js` on every push.
- The server is the authority for anything that earns trust. The device never holds answer keys
  for badge exams and never reports a score.
- Glass is for navigation and overlays; paper is for content (cream for study, white for exams).
  Glass has a reduced-effects mode for cheap phones.
