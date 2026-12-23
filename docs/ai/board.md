# Task board

Status values: `todo`, `in progress`, `ready for review`, `merged`, `changes needed`, `dropped`.
Claude updates this when it merges or asks for changes. ChatGPT states `in progress` and `ready for review` on the first line of its pull request description; the row here follows when Claude merges.
The code branch for each task is made from the current head of `v2` (it was `1cae568` for T1 to T4 and `a23d556` for T5 and T6).

| id | task | branch | status | notes |
|----|------|--------|--------|-------|
| T1 | Check the ml-basics learning page live and update its checked date | chatgpt/t1-ml-basics-check | merged | The owner opened the page on 17 Dec 2026 and it is live, so the checked date is 2026-12-17 (the owner's check, not the search crawl date ChatGPT had used). [PR #1](https://github.com/john1183-prog/Skillink/pull/1). |
| T2 | "Report this question" button on practice feedback | chatgpt/t2-report-question | merged | `35a49cf`. Fixed a literal "null" shown to guests and the spacing. |
| T3 | Decided items on the staff queue | chatgpt/t3-queue-decided | merged | `7b4a628`. Restored the dropped "Decision saved." toast. |
| T4 | Edit and renew a job listing | chatgpt/t4-jobs-edit | merged | `a23d556`. No fixes. |
| T5 | "Report a problem" on the exam result screen | chatgpt/t5-report-result | merged | `1a31ebb`. [PR #7](https://github.com/john1183-prog/Skillink/pull/7). No fixes needed. |
| T6 | "Report" next to Block in Seen by | chatgpt/t6-report-recruiter | merged | `22b3fd3`. [PR #8](https://github.com/john1183-prog/Skillink/pull/8). Fixed: the test file had literal backslash-n characters instead of line breaks (a syntax error that stopped every test). |
| T7 | Plain-language Help topics for recruiters | chatgpt/t7-recruiter-help | merged | `e3bfca8`. [PR #9](https://github.com/john1183-prog/Skillink/pull/9). One upgrade: the separate Contact us topic was dropped because the shared Still stuck box already says it. CI had passed on ChatGPT's head (run 116). |
| T8 | "Find people": the approved recruiter's search screen | chatgpt/t8-find-people | merged | Reviewed: first search on open, approved-employer tabs, errors under the list, focus after Show more. Notes in `reviews/chat11.md`. [PR #10](https://github.com/john1183-prog/Skillink/pull/10). |
| T9 | One person's profile, with Add to shortlist | chatgpt/t9-person-profile | merged | Reviewed, fixes in `reviews/chat11.md`. [PR #12](https://github.com/john1183-prog/Skillink/pull/12). |
| T10 | The shortlist screen | chatgpt/t10-shortlist | merged | Reviewed, fixes in `reviews/chat11.md`. [PR #13](https://github.com/john1183-prog/Skillink/pull/13). |
| T11 | The invite form on a person's profile | chatgpt/t11-invite-form | merged | Reviewed, fixes in `reviews/chat11.md`. [PR #18](https://github.com/john1183-prog/Skillink/pull/18). |
| T12 | The student's Invitations screen | chatgpt/t12-invitations-screen | merged | Reviewed, fixes in `reviews/chat11.md`. [PR #14](https://github.com/john1183-prog/Skillink/pull/14). |
| T16 | Screen-reader pass, student screens | chatgpt/t16-a11y-student | merged | Reviewed: focus moves only when the question changes, not when the report form opens. [PR #26](https://github.com/john1183-prog/Skillink/pull/26). |
| T17 | Screen-reader pass, recruiter screens | chatgpt/t17-a11y-recruiter | merged | Reviewed: the messages are read by screen readers only, from a region that is never repainted. [PR #27](https://github.com/john1183-prog/Skillink/pull/27). |
| T18 | TalkBack and VoiceOver checklist | chatgpt/t18-screen-reader-checklist | merged | Reviewed: labels match the code; added how to turn the reader off. [PR #28](https://github.com/john1183-prog/Skillink/pull/28). |
| T19 | Incident messages | chatgpt/t19-incident-messages | merged | Reviewed: there is no badge file download (the incident plan had said so too); password step matches the app. [PR #29](https://github.com/john1183-prog/Skillink/pull/29). |

T5 and T6 touch different files and can run in parallel. T1 to T4 are closed out. Branch T5 and T6 from the head of `v2` (`a23d556` when these briefs were written).

## How a task moves
1. ChatGPT opens a pull request into `v2` titled `T<n>: <name>` when it starts, with `Status: in progress` on the first line of the description.
2. When CI is green it changes that line to `Status: ready for review`.
3. A Claude chat reviews (checklist below), fixes what needs fixing, squash-merges into `v2` authored as the owner, and updates the row here and the review notes in `reviews/`.
4. Vercel builds previews of branches that contain the app. The old `comms` branch had no app and failed to build, so it is retired (tag `archive/comms-2026-12-16` keeps its history).

## What Claude checks before merging
1. The diff matches the task and nothing else changed.
2. `node scripts/check.js && node --test` pass, then `npm run build && node scripts/budget.js` is inside the allowance. While GitHub Actions is unavailable (Dec 2026 to Jan 2027) the whole of CI minus Firefox and WebKit is `bash scripts/verify-local.sh` (it takes step names, so it can run in pieces: `node`, `flows content staff hire`, `learning`, `exam`, `share webcrypto pages`); run it before every push.
3. The browser tools (`tools/learning.py`, `tools/staff.py`, `tools/pages.py`, ...) run on the branch at all eight widths, and the screenshots are read. A new interaction gets a check in a tool before it merges.
4. Questions for the owner in the report are answered.
5. Anything touching sign-in, sessions, signing keys, authorisation or personal data waits for the owner's OK.
