# Task board

Status values: `todo`, `in progress`, `ready for review`, `merged`, `changes needed`, `dropped`.
Claude updates this when it merges or asks for changes. ChatGPT sets `in progress` when it starts and `ready for review` when it finishes.
The code branch for each task is made from the current head of `v2` (it was `1cae568` when these briefs were written).

| id | task | branch | status | notes |
|----|------|--------|--------|-------|
| T1 | Check the ml-basics learning page live and update its checked date | chatgpt/t1-ml-basics-check | ready for review | needs live web access. Only `content/skills.json` changes. |
| T2 | "Report this question" button on practice feedback | chatgpt/t2-report-question | ready for review | student screen. 600 bytes allowance. |
| T3 | Decided items on the staff queue | chatgpt/t3-queue-decided | ready for review | staff screen. 900 bytes allowance. |
| T4 | Edit and renew a job listing | chatgpt/t4-jobs-edit | ready for review | staff screen. 1,400 bytes allowance. |

The four tasks touch different files and can run in parallel. T3 and T4 both add a little CSS near the `.staff-item` rules in `web/css/app.css`: keep yours to a few lines so Claude can merge both.

## What Claude checks before merging
1. The diff matches the brief and nothing else changed.
2. `node scripts/check.js && node --test` pass on the branch, then `npm run build && node scripts/budget.js` is inside the allowance.
3. Screens are rendered at all eight widths with the browser tools (`tools/pages.py`, `tools/staff.py`), and the screenshots are read.
4. Anything in a report's "Questions for the owner" is answered.
5. Squash-merge into `v2`, authored as the owner. Anything touching sign-in, sessions, signing keys, authorisation or personal data waits for the owner's OK.
