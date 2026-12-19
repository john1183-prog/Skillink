# T10: The shortlist screen

Branch: `chatgpt/t10-shortlist`, from the current head of `v2`. Allowance: 1,500 bytes compressed. Client only. The owner asked on 19 Dec 2026 for this to be given to ChatGPT. Read `RULES.md` section 7 (the repository is public). Do T8 and T9 first if they are still `todo`, so the links work; this task can still be built on its own.

## What exists (do not change any of it)
- `GET /api/v1/shortlist` (built, tested): `{ items: [{ handle, name, badges: [{ skillId, status, changed }] }] }`. People who stopped sharing, or blocked this employer, are simply not listed. `status` is `valid`, `expiring`, `expired`, `revoked`, `superseded` or `unchecked`; `changed` is true when a badge is not valid today.
- `DELETE /api/v1/shortlist/{handle}` removes; it answers 200 and is safe to repeat. Errors have `error.message`; 403 `employer_not_approved`; status 0 is offline.
- Skill names: `GET /api/v1/content/catalog` (public), or `loadCatalog()` in `web/js/core/catalog.js`.
Model on `web/js/features/hire-check.js`.

## Build
1. `web/js/features/hire-shortlist.js`, route `/hire/shortlist` for role `recruiter` (one line in `web/js/main.js`).
2. `h1` "Your shortlist". One row per person: their name or "Name not given" as a link to `/hire/people/{handle}`; under it their badges as small tags with the skill name and the state word (Verified, Expiring soon, Expired, Withdrawn, Replaced, Could not be checked). When any badge has `changed: true`, a muted line "One of these badges is not valid any more. Open the profile to see which." A "Remove" button per row that removes it and the row, with the error in words if it fails.
3. Empty: "Nobody is on your shortlist yet. Open a profile and tap Add to shortlist." with a link "Find people" to `/hire/people`.
4. On the recruiter home (`web/js/features/hire.js`), in the approved state, next to the "Find people" button that T8 adds, add a "Shortlist" button linking to `/hire/shortlist`. If T8 has not merged yet, add a short plain line in the approved block that links to `/hire/shortlist`, and say so in your report. Change nothing else there.

## Rules that matter here
Never `innerHTML`; never hand a value that can be missing to native `append`, `prepend` or `replaceChildren`; read each file back after writing it (see `RULES.md`). No email, no id except the handle.

## Tests (write them, say they were not run)
A source test in `test/` like `test/practice-report.test.js`: the route, the two calls, no `innerHTML`. Say which tool covers it: none today; a Claude chat adds the browser checks.
