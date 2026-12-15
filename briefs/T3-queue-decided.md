# T3: decided items on the staff queue

Branch: `chatgpt/t3-queue-decided`, from the current head of `v2`. Allowance: 900 bytes compressed. Staff screen. No server change.

## Why
The staff queue (`web/js/features/staff-queue.js`) only shows what is waiting. Staff want to look back at what was decided, with the reason. The server already returns decided items: `GET /api/v1/staff/queue?kind=<report|hold|contest>&state=decided&cursor=...`.

## What the server returns for decided items (read `server/staff/queue.js`, function `listQueue`)
Newest decision first, same shape as open items plus `decision`, `reason` and `decidedAt` (milliseconds). Hold and contest items have no `choices` problem: they still carry `choices`, which you ignore. The response still has `counts` (those are counts of OPEN items: keep showing them on the tabs), `next` (cursor) and `now`.

## Behaviour
- Under the three tabs (Reports, Holds, Contests) add a second row of two buttons, "Waiting" and "Decided", in the same style as the tabs (`.staff-tabs`, `.btn.ghost`, `.on`, `role="tab"`, `aria-selected`). "Waiting" is the current behaviour and stays the default.
- With "Decided" selected, load `state=decided` for the chosen kind. Show each item with the facts the screen already prints (`facts(i, now)`), but NO decision form and no "You wrote this question" line. Under the facts show one paragraph: `Decided: <label> · <ago(decidedAt, now)>.` and, if there is a reason, a second paragraph `Reason: ` followed by the reason in a `<q>` (like the existing quotes). `<label>` comes from the existing `LABELS` map (fall back to the raw decision word). `ago` is exported by `web/js/ui/staff-kit.js`.
- Empty decided list: "Nothing has been decided here yet."
- "Show more" paging works as it does now (the cursor).
- The late/days-left clock is for waiting items only: for decided items do not print "Opened ... days left".

## Rules
- Never use `innerHTML`; reasons and notes are text people typed.
- Reuse the existing classes (`.staff-item`, `.staff-tabs`, `.btn`, `.muted`). If you need CSS, a few lines at most, placed with the `.staff-tabs` rules in `web/css/app.css`.
- Keep the function structure; do not rewrite the file.

## Tests (write them, say they were not run)
A node test in `test/staff-screens.test.js` style that checks the file contains `state=decided`, still never contains `innerHTML`, and that every label key used for decisions exists in `LABELS`.
