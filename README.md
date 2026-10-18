# Skillink

Skillink proves what graduates can do. Skills only count once they are verified, and the proof
lives in a signed passport a student can share with employers. It launches for tech and
engineering students in Nigeria.

This is version 2: an offline-first, no-framework web app that installs as a PWA and wraps
easily for phones. The Next.js competition demo is kept at the `demo-v1` tag.

## Run it

```bash
node server/dev.js        # http://127.0.0.1:8080  (HOST=0.0.0.0 to test from another device)
node --test               # unit tests
node scripts/check.js     # syntax check of every .js file
node scripts/stamp.js     # build dist/ (stamps the service worker)
node scripts/budget.js    # size budget check
ROOT=dist node server/dev.js   # serve the built app with the service worker active
```

Node 20 or newer. There are no dependencies to install.

## Layout

- `web/` the app: `index.html`, `sw.js`, `css/`, `js/` (`core`, `ui`, `features`, `data`), `icons/`
- `server/` Node server (today a static dev server; accounts, exams and signing come next)
- `shared/` pure modules used by both sides (scoring, grading), added as needed
- `content/` source content for careers, skills and questions, added with the content packs
- `scripts/` stamp (build), budget, check
- `docs/` decisions and plan

## Rules we hold ourselves to

- No framework, no bundler, no dependency without a written reason in `docs/DECISIONS.md`.
- Size budget (gzipped): JavaScript 60 KB, CSS 20 KB, everything 150 KB. CI runs the check, the tests, the build and `node scripts/budget.js` on every push.
- The server is the authority for anything that earns trust. The device never holds answer keys
  for badge exams and never reports a score.
- Glass is for navigation and overlays; paper is for content (cream for study, white for exams).
  Glass has a reduced-effects mode for cheap phones.
