# Report: T2 report-question

- Branch: chatgpt/t2-report-question
- Branched from v2 at commit: 1cae5689c9f20299fc2a333342ed0e731aa562d4
- Last commit on the branch: e6882504a0c8ee78309c3e4477eb649d025e3bd7
- Files changed: web/js/features/practice.js; test/practice-report.test.js

## What I did
Added a ghost "Report this question" button to practice feedback for signed-in candidates only; the free taster remains unchanged. The button posts the question id to the existing reports endpoint, disables itself while sending, thanks the student on either successful response, and re-enables with the specified offline or server-error toast on failure. The existing Next button remains available and receives focus immediately after feedback is shown. Added a small source-level test for the endpoint, question kind, candidate check and safe text rendering. The owner approved proceeding with the candidate sign-in/role check.

## Questions for the owner (answer before merge, or "none")
None.

## Decisions I made
- Reused the existing `api`, `store` and `toast` modules and existing `btn ghost` and `muted` classes, as required by the brief. No server or sign-in implementation was changed.
- Confirmed the existing POST route applies the candidate role check server-side and the target lookup only accepts a live practice question.

## What I ran and what I did not
- CI: passed, workflow run 49726365032 (run 63); all six jobs succeeded.
- Node tests: 441 total, 425 passed, 0 failed, 16 todo.
- Build stamp and budget: passed. Project totals: first-load JS 30.5/60.0 KB, all-screen JS 71.5/90.0 KB, staff JS 18.0/30.0 KB, CSS 9.0/20.0 KB, total 127.6/150.0 KB.
- Browser checks: the full learning flow and eight-width screen checks passed. The existing `tools/learning.py` does not click the new Report this question button or capture the post-answer feedback state, so the new interaction still needs a focused manual/browser acceptance check.
- Task-specific compressed delta: not isolated by the repository budget script; the overall project budget passed. Allowance: 600 bytes.

## Problems I noticed outside the task
The new button's success, duplicate-report and error states are not directly covered by the existing browser flow; ask the reviewer to exercise them before merge.
