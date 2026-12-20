# T11: The invite form on a person's profile

Branch: `chatgpt/t11-invite-form`, from the current head of `v2`. Allowance: 1,500 bytes compressed. Client only. **Do this only after T9 (the profile screen, `web/js/features/hire-people-profile.js`) has merged**; if it has not, do not start: say so in an Issue. The owner asked on 19 Dec 2026 for the recruiter screens to be given to ChatGPT. Read `RULES.md` section 7 (the repository is public).

## What exists (do not change any of it)
`POST /api/v1/candidates/{handle}/invite` (built, tested). Body `{ roleTitle, message, replyTo }`: `roleTitle` 1 to 100 characters; `message` optional, up to 500, plain text with line breaks allowed; `replyTo` an email address or a web address that starts with `https://`. Success: 201 `{ id }`; it emails the person, who never gets the recruiter's name or email unless it is in the message or reply address the recruiter typed. Errors have `error.message` in plain words: 400 `bad_invite`, 404 `not_found`, 409 `view_first` (open the profile first; the profile has been opened if this screen loaded), 409 `already_invited`, 409 `invite_declined` (the person said no; it is final), 429 `invite_limit`, 403 `employer_not_approved`; status 0 is offline. The profile response already carries `invited` (true while an invitation is waiting). Read `server/invites.js` and the `invites.create` row of `server/contract.js`.

## Build (in `web/js/features/hire-people-profile.js` only, plus its test)
1. Under the badges, a button "Invite this person" (`btn sun`). If `invited` is true, show instead a muted line "You have invited this person. Wait for their answer." and no button.
2. The button opens a form (the button hides): a labelled text input "Role you are offering" (`maxlength` 100, required); a labelled `<textarea>` "A short message (optional)" (`maxlength` 500); a labelled text input "Where they can reply: an email address, or a web address starting with https://" (`maxlength` 200, required, `autocomplete="off"`); a primary button "Send invitation" and a ghost button "Cancel" (closes the form, sends nothing). One muted line: "Skillink emails them your role, message and reply address. They can say no or block your company, and a no is final."
3. On send: disable the button; on success replace the form with "Invitation sent. They can answer you at the address you gave, or say no in Skillink." and keep the profile as it is; on failure show `error.message` in a `role="alert"` paragraph and re-enable. Offline: "You seem to be offline. Connect and try again."
4. Send `message` only when it is not empty after trimming.

## Rules that matter here
Never `innerHTML`; never hand a value that can be missing to native `append`, `prepend` or `replaceChildren`; read the file back after writing it (see `RULES.md`). Do not change the shortlist button or anything else on the screen.

## Tests (write them, say they were not run)
A source test in `test/`: the endpoint, the three fields' `maxlength`, `Cancel`, no `innerHTML`. Say which tool covers it: none today; a Claude chat adds the browser checks.
