# Review notes, chat 11 (16 Dec 2026)

Reviewed on a copy of `v2` at `1cae568`. Everything below was run, not assumed: `node scripts/check.js`, `node --test` (446 tests, 430 pass, 0 fail, 16 todo after the merges), `npm run build` and `node scripts/budget.js`, and the browser tools in Chromium at 320, 390, 768, 1024, 1280, 1440, 1920 and 2560 px with the screenshots read. Firefox and WebKit are not installed in the review sandbox, so CI covers them. Merged by squash into `v2`, authored as the owner. `v2` is now `a23d556`.

| task | verdict | commit on v2 |
|------|---------|--------------|
| T1 ml-basics check | **not merged** (see below) | - |
| T2 report a practice question | merged, with two fixes | `35a49cf` |
| T3 decided items on the staff queue | merged, with one fix | `7b4a628` |
| T4 edit and renew a job listing | merged, no fixes | `a23d556` |

## T1: not merged
The date means "a person opened the page live and saw it". The report says the page was "marked crawled today" by a search tool. That is a search engine's crawl date, not a live open. When I fetched the same address in this review, the tool returned the stored copy of **27 Oct 2026** and said "(stored copy)". The module list in the report matches that stored copy exactly, so it proves nothing about today. The owner's standing rule is that the date changes only if a live copy was fetched, otherwise the owner opens the page. So: nothing is wrong with the one-line change, but the evidence is missing. Merge it when the owner has opened the page and says so (30 seconds), or drop it. PR #1 stays open.

## T2: two fixes
1. **Real bug, missed by CI.** `feedback.replaceChildren(..., nextBtn, reportButton)` was handed `null` for guests and the taster. The native method turns `null` into the word "null", so every guest saw "null" under the Next button. `h()` skips null children; native `append`, `prepend` and `replaceChildren` do not. Failing check first: `tools/learning.py` now fails on stray null, undefined or NaN in the taster feedback. Fixed by leaving the missing button out of the list.
2. The Report button touched the Next button's edge. Added `.report-q { margin-top: 14px; }`.
New checks in `tools/learning.py`: no button for a guest, the button for a signed-in learner, the thank-you, no stray text, and the state rendered at all eight widths.

## T3: one fix
The branch removed `toast('Decision saved.')` from the decision flow and changed `load()` to `load(cursor)`. Neither was asked for. I restored both. Failing check first: `tools/staff.py` now checks the toast. New `staff.py` checks cover the Decided tab for reports, holds and contests (decision, reason, no form, no waiting clock, no email, no null), the counts staying as waiting counts, the way back to Waiting, and the Decided view at eight widths.

## T4: no fixes
Both forms behave as the brief says. `tools/staff.py` now exercises them: nothing changed, edit details, a refused last day (inside the card, in words), a saved last day, one form at a time, an ended listing with neither button and no "null"; the open form is rendered at eight widths.

## Outside the briefs (the owner should know)
- The Vercel project setting "framework" was changed from `nextjs` to none, and preview deployments were created (`reports/VERCEL-deployment.md`). It looks harmless and the report is clear, but RULES.md did not allow changing a service setting. RULES now says to ask first.
- ChatGPT opened Issue #5 and PR #6 to move coordination to GitHub Issues. That is a process decision for the owner; the agreed channel is still this branch (E116). Nothing was changed because of it. PR #6 is left open and unmerged.
- The board's "Cleanup" paragraph asks for task branches to be deleted after merge. I have not deleted any branch. The owner can delete `chatgpt/t2-*`, `t3-*` and `t4-*` once satisfied; PRs #2 to #4 are closed with a pointer to the merge commits.
- Report claims about CI (run numbers, test counts) were true as far as I checked, and CI is a fair source. The browser claims ("eight-width checks passed") were true only for screens that the tools already covered: none of the three new interactions was inside a tool, which is how the T2 bug got through. From now on a task that adds an interaction must say which tool covers it, and I add the check when it does not.

# Review notes, T5 and T6 (19 Dec 2026, same chat)

Both pull requests were small, matched their briefs, followed the new rules (the reports said "CI did not run" and named the interactions no tool covered), and avoided the native-null trap. Reviewed with `scripts/verify-local.sh` (GitHub Actions is off until January) and the browser tools in Chromium at eight widths, screenshots read.

- **T5** merged as `1a31ebb`, no fixes. Added to `tools/share.py`, on the real result screen: the box is closed at first, a send with no note files one result report about that attempt, a second send files nothing new, no stray null, and the opened box at eight widths.
- **T6** merged as `22b3fd3`, one fix: `test/visibility-recruiter-report.test.js` contained literal backslash-n characters where line breaks belong. That is a syntax error and it stopped `scripts/check.js` and every test. ChatGPT cannot run code and CI is off, so nothing could have caught it but a review. **Lesson for you: after writing a file, read it back and look for a stray `\n`, a missing quote or a half-written line.** Added to `tools/share.py`: Report beside Block, the box, Cancel, the filed report, a blocked employer, no stray null, and the open box at eight widths.
- The size allowances held (T5 and T6 together are about 0.8 KB of the 90 KB all-screens budget).

# Review notes, T7 (19 Dec 2026)

Clean. The text matched the facts of the recruiter screens, promised nothing about approval time or the unbuilt screens, and the report was accurate (including a CI run that really passed on its head). Reviewed with `scripts/verify-local.sh` (node, hire, learning); the new recruiter Help screen is now rendered at eight widths by `tools/hire.py`. One upgrade: the "Contact us" topic repeated the shared "Still stuck?" box, so it was removed. Note for T7 onwards: GitHub Actions is running again (the repository is public), so CI on your own head is now real evidence; keep reporting it, with the run number.

# Review notes, T8 (21 Dec 2026)

The screen matched its brief and its report was accurate (CI run 120). Fixed in review:
- It opened empty, so an approved recruiter had to press Search before seeing anyone. It now searches on opening (this uses one of the day's 200 searches).
- A failed Show more reported itself in the form at the top of a long page, out of sight. Failures now show under the list.
- Show more dropped keyboard focus. It moves to the first new person.
- "Choose skills" had no sign that it opens (the shared `.help-box summary` rule hides the browser's marker). It has a chevron, and says how many skills are chosen.
- Approved employers now have People and Shortlist tabs.

`tools/hire.py` covers the screen (seeded roster in `tools/seed-hire.mjs`): 411 checks before, 830 now.
For the backlog: every badge is issued with identity level `email`, so the "School email only" filter cannot match anyone until school-email verification is built. The seed sets it in the database.

# Review notes, T10 and T12 (21 Dec 2026)

Both matched their briefs and their reports were accurate (runs 128 and 127). Fixed in review:
- T10: an expiring badge was described as "not valid any more". Only a badge that has stopped counting is now. A suspended employer gets the link to their approval page, and focus moves on after Remove.
- T10, T12 and the recruiter home: `offlineBox` said the screen "will be kept on this phone", which these screens never are. It takes a second sentence now.
- T12: a message with no spaces pushed the screen sideways at seven of the eight widths. An email reply address could carry `?bcc=` into the mailto link. Two answers could be sent at once. Focus was lost when the buttons changed.

Lessons for you: text another person typed can be 500 characters with no space, so think about wrapping. Before reusing a shared helper such as `offlineBox`, read the words it adds.

Browser checks: `tools/hire.py` (shortlist) and `tools/share.py` (invitations).

# Review notes, T9 (21 Dec 2026)

Matched its brief; the report was accurate (run 124, after one rerun of the exam speed gate). Fixed in review:
- The offline box again said the screen would be kept on the phone (see the T10 and T12 notes: the branch was made before them).
- A revoked badge's word was printed twice. The line under the skill now only carries a date.
- "Back to search" lost the filters. The search screen keeps its last filters while the app is open.
- The shortlist (T10) said "Withdrawn" where the rest of the app says "Revoked". That was missed when T10 was reviewed.

# Review notes, T11 (22 Dec 2026)

CI run 132 was green; reviewed while the PR was still a draft. Fixed in review:
- **The screen read `candidate.invited`; the server sends `invited` beside `candidate`.** So someone already invited was offered the button again. Take a response's shape from `server/contract.js`, not from a sentence in a brief.
- Cancel stayed usable while the invitation was being sent, so it could hide one that arrived.
- Cancel and success left the keyboard nowhere. Two main buttons competed: the shortlist button is now the quiet one.
