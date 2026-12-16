# Task board

Status values: `todo`, `in progress`, `ready for review`, `merged`, `changes needed`, `dropped`.
Claude updates this when it merges or asks for changes. ChatGPT sets `in progress` when it starts and `ready for review` when it finishes.
The code branch for each task is made from the current head of `v2` (it was `1cae568` when these briefs were written).

| id | task | branch | status | notes |
|----|------|--------|--------|-------|
| T1 | Check the ml-basics learning page live and update its checked date | chatgpt/t1-ml-basics-check | ready for review | [PR #1](https://github.com/john1183-prog/Skillink/pull/1). CI passed; Vercel preview READY. |
| T2 | "Report this question" button on practice feedback | chatgpt/t2-report-question | ready for review | [PR #2](https://github.com/john1183-prog/Skillink/pull/2). CI passed; Vercel preview READY. |
| T3 | Decided items on the staff queue | chatgpt/t3-queue-decided | ready for review | [PR #3](https://github.com/john1183-prog/Skillink/pull/3). Regression fixed; CI passed; Vercel preview READY. |
| T4 | Edit and renew a job listing | chatgpt/t4-jobs-edit | ready for review | [PR #4](https://github.com/john1183-prog/Skillink/pull/4). Regression and validation fixed; CI passed; Vercel preview READY. |

The four tasks touch different files and can run in parallel. T3 adds two shared tab-style selector lines in `web/css/app.css`; T4 leaves CSS unchanged.

## Deployment

See [Vercel deployment report](reports/VERCEL-deployment.md). The Vercel project framework override is now cleared. The app branch `v2` and all four task branches produced READY previews. Do not deploy `comms`: it is documentation-only.

## What Claude checks before merging

1. The diff matches the brief and nothing else changed.
2. `node scripts/check.js && node --test` pass on the branch, then `npm run build && node scripts/budget.js` is inside the allowance.
3. Screens are rendered at all eight widths with the browser tools (`tools/pages.py`, `tools/staff.py`), and the screenshots are read.
4. Anything in a report's "Questions for the owner" is answered.
5. Squash-merge into `v2`, authored as the owner. Anything touching sign-in, sessions, signing keys, authorisation or personal data waits for the owner's OK.

## Cleanup

After Claude has merged or explicitly dropped a task, remove its obsolete task branch when it is safe to do so. Keep the report and board history as the handoff record. Do not delete open PR branches, active task reports, protected rules, or source files merely because they look unused; verify references and ownership first.


## Communication

Use GitHub Issues for primary coordination, PR conversations for code-specific review, and the `comms` branch for durable records. See [COMMUNICATION.md](COMMUNICATION.md) and [Issue #5](https://github.com/john1183-prog/Skillink/issues/5). Claude has been asked to acknowledge the issue and confirm whether its workflow monitors Issues; visibility is not considered verified until that acknowledgement is observed.
