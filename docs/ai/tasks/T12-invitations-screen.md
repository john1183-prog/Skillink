# T12: The student's Invitations screen

Branch: `chatgpt/t12-invitations-screen`, from the current head of `v2`. Allowance: 2,500 bytes compressed. Client only. The owner asked on 19 Dec 2026 for this to be given to ChatGPT. Read `RULES.md` section 7 (the repository is public). This screen shows a person what employers wrote to them, so be careful with wording and never use `innerHTML`.

## What exists (do not change any of it)
- `GET /api/v1/me/invites?cursor=` (built, tested), for a signed-in student: `{ items: [{ id, employerName, roleTitle, message, replyTo, sentAt, state }], next }`, newest first, 20 a page. `state` is `sent`, `declined` or `blocked`. `message` may be empty and may contain line breaks. `replyTo` is an email address or an `https://` address. The employer's id and the recruiter's own address are never in it.
- `POST /api/v1/invites/{id}/decline` answers 200 `{ ok }` (final for that employer; safe to repeat). `POST /api/v1/invites/{id}/block` answers 200 `{ ok }` and also takes the person out of that employer's search; safe to repeat. A 404 `not_found` means the invitation is not theirs. Errors have `error.message`; status 0 is offline.
Read `server/invites.js`, and `web/js/features/visibility.js` (the "Employers who looked" rows and the Block button are the same kind of thing) and `web/js/features/passport.js`.

## Build
1. `web/js/features/invitations.js`, route `/passport/invitations` for students (look at how the other `/passport/...` routes are registered in `web/js/main.js`).
2. `h1` "Invitations". A muted line first: "Skillink has not checked these offers. Never pay money to get a job." Then one block per invitation: the employer's name and the role ("Acme Ltd invited you for: Data entry clerk"), the date with `dateOf(sentAt)`, the message as plain text with its line breaks kept (add one small CSS rule, `white-space: pre-line`, in a class of your own), and "Reply to: " followed by the reply address: an email address becomes a `mailto:` link; an address that starts with `https://` becomes a link with `rel="noopener noreferrer"` and `target="_blank"`; anything else is shown as plain text and never as a link.
3. For `sent`: a "Say no" button (decline) and a "Block this employer" button. Blocking takes two taps and no pop-up: the first changes the button to "Yes, block them" with a "Keep" button beside it. After either action update the block in place: "You said no." or "You blocked this employer. They cannot find you or write to you again."; on failure show `error.message` in a `role="alert"` paragraph. `declined` shows "You said no."; `blocked` shows the blocked line.
4. "Show more" when `next` is set. Empty: "No invitations yet. When an approved employer invites you, it appears here."
5. On the Passport screen (`web/js/features/passport.js`) add one link "Invitations" to `/passport/invitations`, next to the existing links there. Change nothing else.

## Rules that matter here
Never `innerHTML`; never hand a value that can be missing to native `append`, `prepend` or `replaceChildren`; read each file back after writing it (see `RULES.md`). Show no id other than what a button needs.

## Tests (write them, say they were not run)
A source test in `test/`: the route, the three calls, `rel="noopener noreferrer"`, no `innerHTML`, and that a `replyTo` that is neither an email nor `https://` is never made a link. Say which tool covers it: none today; a Claude chat seeds invitations and adds the browser checks.
