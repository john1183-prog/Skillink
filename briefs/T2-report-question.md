# T2: "Report this question" on practice feedback

Branch: `chatgpt/t2-report-question`, from the current head of `v2`. Allowance: 600 bytes compressed. Student screen.

## Why
The server already accepts reports about practice questions (`reports.create`). Nothing in the app calls it yet, so students have no way to say a question is wrong. Two different people reporting a question takes it out of the practice pack until staff look at it.

## The server, already built (do not change it)
`POST /api/v1/reports` with JSON `{ "kind": "question", "targetId": "<question id>", "note": "<optional, up to 1000 characters>" }`.
- Only signed-in students (role `candidate`) may call it: a guest gets 401, other roles 403.
- 201 `{ id }` when it is new, 200 `{ id, repeat: true }` when this person already has an open report on that question. Both mean: thank them.
- 400 `bad_target`: the question is not in the practice pack any more (already retired). 400 `bad_note`. 429 `too_many_reports` (ten a day). Every error has `error.message` in plain words you can show.
- See `server/reports.js` and the row `reports.create` in `server/contract.js`.

## Where
`web/js/features/practice.js`, function `question(i)`, inside `submit`: after `feedback.replaceChildren(h('div', { class: 'verdict ' ... }), nextBtn)` the feedback is shown. The question's id is `q.id` (it is already used in `addAnswer(id, { id: q.id, ... })`). The variable `taster` is true for the one free question a guest gets.

## Behaviour
- Show a small ghost button, "Report this question", in the feedback area next to or under the verdict, only when the person is signed in as a student (`store.get().user && store.get().user.role === 'candidate'`, `store` is in `web/js/core/state.js`) and `taster` is false.
- On click: disable it, call `api('/api/v1/reports', { method: 'POST', body: { kind: 'question', targetId: q.id } })` (`api` is in `web/js/core/api.js`; it resolves `{ ok, status, data }` and never throws).
  - `ok`: replace the button with the muted text "Thanks. A person will read your report."
  - `status === 0` (no connection): re-enable it and `toast("You're offline. Try again when you're connected.")` (`toast` is in `web/js/ui/toast.js`).
  - otherwise: re-enable it and `toast(data.error.message)` with a plain fallback if there is none.
- Practice works offline, so nothing else may depend on the network. The button must not delay or block the "Next" button, and focus must still go to "Next" as it does now.
- Do not ask for a note. Do not report from the end-of-session summary.
- Import only what you need (`api`, `store`, `toast`); keep the imports in the existing style.

## Tests (write them, say they were not run)
A small test in `test/` that reads `web/js/features/practice.js` as text and checks it posts to `/api/v1/reports` with `kind: 'question'`, mentions `candidate`, and never uses `innerHTML`. Follow the style of `test/staff-screens.test.js`.

## Do not
Touch anything under `server/`, the exam screens, or `web/js/main.js`. Do not add a report button for results, listings or recruiters: they come later.
