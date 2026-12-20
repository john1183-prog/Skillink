# T8: "Find people", the approved recruiter's search screen

Branch: `chatgpt/t8-find-people`, from the current head of `v2`. Allowance: 3,000 bytes compressed. Client only, no server change. The owner asked on 19 Dec 2026 for this screen to be given to ChatGPT, so it needs no further OK. Read `RULES.md` section 7 first: the repository is public.

## What exists (do not change any of it)
`GET /api/v1/candidates` (built, tested). Query, all optional: `career` (a career id), `skills` (comma-separated skill ids; the person must hold all), `minIdentity` (`school_email`; leave it out for any), `cursor`, `limit` (1 to 20, default 20). Success: `{ items: [{ handle, name, matched, shownBadges: [{ skillId, proofLevel, identityLevel, status }] }], next, capped }`. One search reaches at most its first 100 people; `capped` is true when there were more than that. `name` may be null; `status` is `valid` or `expiring` here. `matched`, with a career chosen, is how many of that career's required skills the person holds. Errors have `error.message` in plain words: 400 `bad_query`, 403 `employer_not_approved` (a recruiter who is not approved yet), 429 `search_limit`; status 0 means offline. Read `server/candidates.js` and the `candidates.search` row of `server/contract.js`.
Careers and skills for the form: `GET /api/v1/content/catalog` (public) returns `{ skills: [{ id, name, ... }], careers: [{ id, name, required, ... }] }`; `web/js/core/catalog.js` has `loadCatalog()` that caches it.
Model your code on `web/js/features/hire-check.js` (a recruiter screen with a form, a result list and the `api` helper) and `web/js/features/hire.js`.

## Build
1. `web/js/features/hire-people.js`, route `/hire/people` for role `recruiter` (one line in `web/js/main.js`, next to the `/hire/check` line).
2. Screen: `h1` "Find people"; a muted line "These are people who chose to be found. You see only the badges they chose to show, as they stand today."
3. A form: a labelled `<select>` "Career" ("Any career" first, then the catalog's careers by name); a `<details>` "Choose skills" holding one labelled checkbox per catalog skill ("They must have all of these"); a labelled `<select>` "Email" with "Any email" and "School email only" (`minIdentity=school_email`); a "Search" button. Searching from the form starts again from the first page.
4. Results, one row per person: their name (or "Name not given"); one muted line `Has {matched} of the {n} skills this career needs` only when a career is chosen (n is `career.required.length`); their badges as small tags with the skill name and the word Verified (`valid`) or Expiring soon (`expiring`); the whole row is a link to `/hire/people/{handle}` (that screen is task T9).
5. When `capped` is true and `next` is null, a muted line under the list: "You are seeing the first 100 people. Choose a career or skills to narrow your search." Under the list a "Show more people" button when `next` is set; it fetches the next page with `cursor` and adds the rows. Nothing found: "Nobody matches yet. Try fewer skills or a different career."
6. Errors in words, in a `role="alert"` paragraph: use `error.message`; for `employer_not_approved` also show a link "See where your approval stands" to `/hire`; for offline, "You seem to be offline. Connect and try again."
7. On the recruiter home (`web/js/features/hire.js`), in the approved state, replace the line "Searching for graduates will open here soon." with a short line of your own and add a "Find people" button (`btn sun`) linking to `/hire/people`. Change nothing else there.

## Rules that matter here
- Never `innerHTML`. Never pass a value that can be missing to native `append`, `prepend`, `replaceChildren`; build the list first and `.filter(Boolean)` (see `RULES.md`). Reuse existing classes (`sheet`, `field`, `row`, `muted`, `err`, `actions`, `btn`); add CSS only if you must, a few lines next to related rules.
- After you write each file, read it back for a stray `\n`, a missing quote or a half-written line.
- Never show an email address or any id other than the `handle` in a link.

## Tests (write them, say they were not run)
A source test in `test/` like `test/practice-report.test.js`: the route, the endpoint and its parameters, `Show more`, no `innerHTML`. Say in the report which tool covers the screen: none does today; a Claude chat seeds people and adds the browser checks to `tools/hire.py`.
