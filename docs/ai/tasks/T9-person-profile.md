# T9: One person's profile, with Add to shortlist

Branch: `chatgpt/t9-person-profile`, from the current head of `v2`. Allowance: 2,500 bytes compressed. Client only. The owner asked on 19 Dec 2026 for this to be given to ChatGPT. Read `RULES.md` section 7 (the repository is public). This pairs with T8 (the search links here) and T10 (the shortlist screen); build it on its own, a link to a screen that does not exist yet is fine.

## What exists (do not change any of it)
- `GET /api/v1/candidates/{handle}` (built, tested): `{ candidate: { handle, name, identityLevel, badges: [{ skillId, skill, proofLevel, identityLevel, status, word, how, expiresAt }] }, shortlisted, invited }`. `name` may be null. `status` is one of `valid`, `expiring`, `expired`, `revoked`, `superseded`, `unchecked`; `word` is its plain word (Verified, Expiring soon, and so on); `how` reads "Online quiz, not supervised · Email verified". Opening it counts as a view (logged once a day per person, limited per day). Errors: 404 `not_found` (hidden, blocked or unknown people all look the same), 403 `employer_not_approved`, 429 `view_limit`; every error has `error.message` in plain words; status 0 is offline.
- `PUT /api/v1/shortlist/{handle}` adds and `DELETE /api/v1/shortlist/{handle}` removes; both answer 200 `{ ok: true }` and are safe to repeat.
Read `server/candidates.js`, `web/js/features/hire-check.js` (it already maps a badge state to a tag: copy that pattern) and `web/js/shared/badges.js` (`dateOf`, `identityLabel`).

## Build
1. `web/js/features/hire-people-profile.js`, route `/hire/people/:handle` for role `recruiter`; see how `/careers/:id` is registered in `web/js/main.js` for a parameter route. Take the handle from the route the way `web/js/features/skill.js` takes its id.
2. Screen: `h1` the person's name or "Name not given"; a muted line with `identityLabel(identityLevel)` (for example "Email verified"); then one row per badge: the skill name, the state tag, the `how` line, and a muted line: `Valid until {date}` for valid, `Ends {date}` for expiring, `Ended {date}` for expired, and the `word` alone for the rest. Use `dateOf(expiresAt)`. A person who shows no badges at all: "They are not showing any badges right now."
3. A muted note: "The person can see that your company looked, by its name and the date. They never see your name or email."
4. A button "Add to shortlist" that becomes "Remove from shortlist" (and back) using the calls above; disable it while a call is running; on failure show `error.message` in a `role="alert"` paragraph. Start from the `shortlisted` value the page returned.
5. A link "Back to search" to `/hire/people`, and one "Shortlist" to `/hire/shortlist` (T10).
6. `not_found`: a calm single screen, "We could not find that person. They may have stopped sharing, or the link may be old." with the same back link. `view_limit` and `employer_not_approved` show `error.message` with a link to `/hire`.

## Rules that matter here
Never `innerHTML`; never hand a value that can be missing to native `append`, `prepend` or `replaceChildren`; read each file back after writing it (see `RULES.md`). Show no email and no id other than the handle. Reuse existing classes.

## Tests (write them, say they were not run)
A source test in `test/` like `test/practice-report.test.js`: the route, both shortlist calls, no `innerHTML`. Say which tool covers it: none does today; a Claude chat seeds people and adds the browser checks.
