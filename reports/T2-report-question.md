# Report: T2 report-question

- Branch: chatgpt/t2-report-question
- Branched from v2 at commit: 1cae5689c9f20299fc2a333342ed0e731aa562d4
- Last commit on the branch: e6882504a0c8ee78309c3e4477eb649d025e3bd7
- Files changed: web/js/features/practice.js; test/practice-report.test.js

## What I did
Added a ghost "Report this question" button to practice feedback for signed-in candidates only; the free taster remains unchanged. The button posts the question id to the existing reports endpoint, disables itself while sending, thanks the student on either successful response, and re-enables with the specified offline or server-error toast on failure. The existing Next button remains available and receives focus immediately after feedback is shown. Added a small source-level test for the endpoint, question kind, candidate check and safe text rendering. The owner approved proceeding with the candidate sign-in/role check.

## Questions for the owner (answer before merge, or "none")
none

## Decisions I made
- Reused the existing `api`, `store` and `toast` modules and existing `btn ghost` and `muted` classes, as required by the brief. No server or sign-in implementation was changed.

## What I ran and what I did not
- Tests: not run (I cannot run code).
- Size: estimated approximately 500 compressed bytes added to browser code (allowance 600 bytes); not measured.
- On screen at 320 to 2560 px: not checked.

## Problems I noticed outside the task
none
