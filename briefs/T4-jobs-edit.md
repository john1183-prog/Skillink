# T4: edit and renew a job listing

Branch: `chatgpt/t4-jobs-edit`, from the current head of `v2`. Allowance: 1,400 bytes compressed. Staff screen (administrators). No server change.

## Why
`web/js/features/staff-jobs.js` can add a listing and end one. The server also edits listings (`PATCH /api/v1/staff/jobs/:id`), but the screen has no way to use it, so staff re-type a listing just to extend it.

## The server, already built (read `server/staff/jobs.js`)
`PATCH /api/v1/staff/jobs/:id` with JSON containing at least one of `title` (3 to 120 characters, one line), `company` (2 to 80), `applyUrl` (https only, a public site), `requiredSkillIds` (1 to 10 ids; leave it out), `expiresAt` (a date like `2027-03-31`, which means the end of that day UTC; between 1 hour and 180 days from now).
- 200 `{ job }`; 400 `bad_job` with a plain `error.message`; 404; 409 `job_expired` when the listing has already ended (it can no longer be edited).
- Each listing in `GET /api/v1/staff/jobs` has `id, title, company, applyUrl, requiredSkillIds, listedAt, expiresAt, live`.

## Behaviour
- On every LIVE listing card add two buttons next to "End it now": "Change the last day" and "Edit details". Ended listings get neither.
- "Change the last day" shows a date input (`type="date"`, prefilled with the current last day, label "New last day (up to 180 days from today)") and a "Save" button. Save sends `{ expiresAt: '<YYYY-MM-DD>' }`.
- "Edit details" shows three inputs prefilled with title, company and apply address (same labels as the add form) and a "Save" button. Send only the fields that changed. If nothing changed, do not call the server: say "Nothing changed."
- Show errors with the existing `say(r)` helper in a `<p class="err" role="alert">` inside the card; on success call `toast('Saved.')` and reload the list with the existing `load()`.
- Only one of the two forms is open on a card at a time, and the form closes after a successful save. Buttons are disabled while saving.
- Use the existing `staffApi(navigate, path, { method: 'PATCH', body })` helper so an ended staff session returns to the sign-in door.
- Keep each input labelled (`<label class="field">`), and every control at least 44 px tall (the existing `.btn` and `.field input` already are).

## Rules
- Never use `innerHTML`. Reuse existing classes; if you need CSS, a few lines at most with the `.staff-item` rules in `web/css/app.css`.
- Do not change the add form, the catalogue skills, or anything outside `staff-jobs.js` (and the test and CSS lines above).

## Tests (write them, say they were not run)
A node test in `test/staff-screens.test.js` style that checks the file calls `PATCH`, never contains `innerHTML`, and mentions `expiresAt`.
