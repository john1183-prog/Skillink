# T5: "Report a problem" on the exam result screen

Branch: `chatgpt/t5-report-result`, from the current head of `v2`. Allowance: 900 bytes compressed. Student screen. No server change. Needs no owner OK (it calls an existing, already authorised endpoint, like T2 did).

## Why
The server accepts reports about a person's own exam result (`reports.create`, kind `result`); staff see them in Queue, Reports, as "A result". Nothing in the app sends one. Read `server/reports.js` (`targetExists`, `createReport`) and the row `reports.create` in `server/contract.js`.

## The server, already built (do not change it)
`POST /api/v1/reports` with JSON `{ "kind": "result", "targetId": "<attempt id>", "note": "<optional, up to 1000 characters>" }`. Only a signed-in student, and only for their own attempt in state graded, held, final or contested. 201 `{ id }` new; 200 `{ id, repeat: true }` already reported: both mean "thank them". 400 `bad_target`, 400 `bad_note`, 429 `too_many_reports`; every error has `error.message` in plain words. Same handling as T2: see `web/js/features/practice.js`, the `reportButton` code, and copy its pattern (`api`, `toast`, disable while sending, status 0 means offline).

## Where
`web/js/features/exam-result.js`. The attempt id is the one the screen already passes as `send: { id }`. The screen already has a `<details class="xt">` "Think this result is wrong?" that asks a person to look at the SCORE again within 14 days (that is the contest). Do not touch it. Your control is different: it tells the team about a problem with the exam itself.

## Behaviour
- A second `<details class="xt">`, summary "Something went wrong with this exam?". Inside: one muted line, "This is for problems with the exam itself, like a broken question or a page that did not work. It does not change your result."; a labelled `<textarea>` (label "What went wrong? (optional)", `maxlength` 1000); a button "Send report".
- Show it wherever the result screen shows a result (all four states above). Not while an exam is still running.
- Send `note` only if it is not empty after trimming. On `ok`: replace the form with muted "Thanks. A person will read your report." Errors: re-enable and `toast(...)` exactly as T2 does.
- Practice and the rest of the screen must work as before. Reuse existing classes; no CSS unless unavoidable (a few lines next to the `.xt` rules in `web/css/app.css`).

## Rules that matter here
- Never `innerHTML`. Never hand a value that can be `null` to native `append`, `prepend` or `replaceChildren` (it prints "null"); build the list first and `.filter(Boolean)`. See `RULES.md`.
- Do not touch `server/`, the contest code, or any other file than the screen, the test, and the few CSS lines.

## Tests (write them, say they were not run)
A source test in `test/` like `test/practice-report.test.js`: posts to `/api/v1/reports` with `kind: 'result'`, mentions `maxlength`, no `innerHTML`. In the report say which browser tool covers the new interaction. (`tools/exam.py` renders the result screen but does not open the new details: a Claude chat adds that check.)
