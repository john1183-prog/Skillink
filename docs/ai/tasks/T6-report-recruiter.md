# T6: "Report" next to Block in Seen by

Branch: `chatgpt/t6-report-recruiter`, from the current head of `v2`. Allowance: 900 bytes compressed. Student screen. No server change. **Do not start until the owner has said yes in the chat**: this screen shows which employers looked at a person, which is personal data.

## Why
The server accepts a report about an employer that has looked at the person (kind `recruiter`); staff see it in Queue, Reports, as "A recruiter", and can suspend the employer. Nothing in the app sends one. Read `server/reports.js` (`targetExists`: only an employer in `employer_views` for this person can be reported, the same rule as a block) and the row `reports.create` in `server/contract.js`.

## The server, already built (do not change it)
`POST /api/v1/reports` with JSON `{ "kind": "recruiter", "targetId": "<employerId>", "note": "<optional, up to 1000 characters>" }`. Responses and handling as in T2 and T5: 201 new, 200 `repeat: true`, 400 `bad_target`, 400 `bad_note`, 429; `error.message` is plain words; status 0 means offline.

## Where
`web/js/features/visibility.js`, the Seen by rows: each row has `e.employerId`, `e.employerName`, and a small ghost Block/Unblock button (`btn small ghost`).

## Behaviour
- Add a second small ghost button "Report" to each row, next to Block/Unblock. A blocked employer can still be reported.
- Clicking "Report" opens, under that row, a labelled `<textarea>` (label "What happened? (optional)", `maxlength` 1000) and two buttons, "Send report" and "Cancel". Only one such form is open at a time. Never send on the first click: a report can lead to an employer being suspended.
- On `ok`: replace the form with muted "Thanks. A person will read your report." and keep Block/Unblock working. Errors as in T2 (toast, re-enable).
- Wording: say "an employer" and the employer's name as the row already does. No blame, no jargon, never an email address.

## Rules that matter here
- Never `innerHTML`. Never pass a nullable value to native `append`, `prepend` or `replaceChildren` (see `RULES.md`).
- Do not change the block logic, the visibility save, or any file but the screen, the test and a few CSS lines.

## Tests (write them, say they were not run)
A source test in `test/` like `test/practice-report.test.js`: posts with `kind: 'recruiter'`, uses `e.employerId`, no `innerHTML`. In the report say which browser tool covers Seen by: none does today, a Claude chat adds the check.
