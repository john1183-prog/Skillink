# Report: T3 decided items on the staff queue

- Branch: chatgpt/t3-queue-decided
- Branched from v2 at commit: 1cae5689c9f20299fc2a333342ed0e731aa562d4
- Last commit on the branch: 3ca38957b8fd28acf978cd06dd0d3a8bf85b38e7
- Files changed: web/js/features/staff-queue.js; test/staff-queue-decided.test.js

## What I did
Added a second row of Waiting and Decided tabs beneath the Reports, Holds and Contests tabs. The Decided view requests the existing `state=decided` endpoint and reuses the existing cursor for Show more. Decided cards retain the queue facts, omit decision forms and the author warning, and show the decision label, decision age and written reason as text. The existing LABELS map covers all ten decision values returned by the server, with the requested raw-word fallback. Waiting remains the default, its open-item counts remain on the main tabs, and the late clock remains limited to waiting items. No server or CSS changes were needed because the existing staff tab and button classes already provide the requested styling.

## Questions for the owner (answer before merge, or "none")
None. The owner explicitly approved displaying the existing candidate-related decided records and staff-written reasons to authorised staff for this task.

## Decisions I made
- Reused the existing `.staff-tabs`, `.btn.ghost` and `.on` styles rather than adding CSS; this keeps the change small and avoids overlapping T4's planned CSS work.
- Kept the existing `facts()` output for decided items, while suppressing the author warning and waiting-only clock as required.
- Used text nodes through the existing `h()` helper for decision reasons and notes; no HTML parsing was introduced.

## What I ran and what I did not
- Tests: not run (I cannot run code).
- Size: not run (not measured); allowance 900 compressed bytes.
- On screen at 320 to 2560 px: not checked.

## Problems I noticed outside the task
None.
