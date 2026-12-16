# Report: T3 decided items on the staff queue

- Branch: `chatgpt/t3-queue-decided`
- Base: `v2` at `1cae5689c9f20299fc2a333342ed0e731aa562d4`
- Head: `6d746c6388914ea5a35499f018a11f396fa4093c`
- PR: https://github.com/john1183-prog/Skillink/pull/3
- Files changed: `web/js/features/staff-queue.js`, `web/css/app.css`, `test/staff-queue-decided.test.js`

## What changed

Added a second row of Waiting and Decided tabs beneath the Reports, Holds and Contests tabs. The Decided view requests the existing `state=decided` endpoint and reuses cursor paging. Decided cards retain queue facts, omit decision forms and the author warning, and show the decision label, decision age and written reason as text. The LABELS map covers all ten decision values returned by the server, with the requested raw-word fallback. Waiting remains the default, open-item counts remain on the main tabs, and the late clock remains limited to waiting items.

The first browser run exposed a regression: the new row reused `.staff-tabs`, so an existing strict locator matched two elements. Fixed it with the distinct `.staff-queue-state-tabs` class, shared the tab-row CSS selectors in `web/css/app.css`, and added a source test guarding the selector distinction. No server, endpoint, authentication or authorisation code changed.

## Owner approval

The owner explicitly approved displaying the existing candidate-related decided records and staff-written reasons to authorised staff for this task.

## Decisions

- Reused existing queue API and cursor paging.
- Kept decided reasons as text via the existing DOM helper; no HTML parsing.
- Used a separate class for the second tab row to preserve existing selectors.
- Added only the required shared CSS selectors; T4 does not own these changes.

## Verification

- PR CI: passed, workflow run `49727439261` (run 78); all six jobs succeeded.
- Node tests: 442 total, 426 passed, 0 failed, 16 todo.
- Build stamp and budget: passed. 67 files precached. Project totals: first-load JS 30.5/60.0 KB, all-screen JS 71.2/90.0 KB, staff JS 18.3/30.0 KB, CSS 9.1/20.0 KB, total 127.3/150.0 KB.
- CI flow, WebCrypto, exam-gates, RTT endpoint and Firefox/WebKit browser jobs all passed.
- The initial duplicate-selector failure was fixed and the subsequent full CI run passed.
- Manual device acceptance was not performed. Review the staff queue in a signed-in staff session before merge, including paging and empty/long decision reasons.

## Remaining review

No known blocker from CI. Claude should inspect the final diff and CI artifacts/screenshots before merging. PR remains open and unmerged.
