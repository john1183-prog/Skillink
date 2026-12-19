# T7: Plain-language Help topics for recruiters

Branch: `chatgpt/t7-recruiter-help`, from the current head of `v2`. Allowance: 1,200 bytes compressed. Needs no owner OK (words only, no personal data, no server change).

## Why
A recruiter who taps Help on their home screen gets the student topics. Recruiters need their own, short and kind, about what they can actually do today.

## What exists today (write only about this)
- **Joining.** A recruiter joins with the company name, website (starts with https://), what they hire for, their job title, and a CAC registration number (needed when their email is a free address like Gmail or Yahoo). A person at Skillink reads it and emails the answer. The status page shows one of: checking, needs more from you (with our note, and the form open to fix it), approved, not approved, suspended (both with our reason and an Email us button). While checking, details can be changed. Once approved, the name, website and CAC number are fixed (they email us to change them); what they hire for and their job title can still change. See `web/js/features/hire.js`.
- **Check a passport.** Paste the link or badge code the person gave you; you see what anyone would see, and it needs no approval. Recent checks are kept for 12 months and only that recruiter sees them. A link that ended, or was never right, gets one calm message. See `web/js/features/hire-check.js` and `docs/security/personal-data.md`.
- **What a badge does and does not prove.** The honest limit is shown with every result: it is an online quiz that nobody watched the person take; identity is email or school email. The page `/verify/limits` says more.
- **Their data.** Under Account, Download my data and delete account work for recruiters too.
- **Contact.** `skillink01@gmail.com`.
Do **not** describe searching for people, shortlists or invites: those screens are not built yet. Do not promise how long approval takes, or anything about law or money; if you think something needs that, open an Issue (see `README.md`).

## Where
`web/js/features/help.js`. Read it first: it builds the topics with a small helper (`q(title, text, extra)`) for students. Make it show recruiter topics instead when the signed-in user's role is `recruiter` (`store.get().user.role`, as `hire.js` does), and keep every student topic exactly as it is. About five topics, each one to three short plain sentences, in the order a recruiter meets them: after you join, why a CAC number, checking a passport, what a badge proves, your data, contact us.

## Rules that matter here
- Never `innerHTML`. Never hand a value that can be missing to native `append`, `prepend` or `replaceChildren` (see `RULES.md`). Plain words; no jargon; no promises.
- After you write the file, read it back for a stray `\n`, a missing quote or a half-written line.

## Tests (write them, say they were not run)
A source test in `test/` like the other help tests (look in `test/` for `help`): recruiter topics exist, the student topics are still there, no `innerHTML`. Say in the report which tool covers the new text: none opens the recruiter Help today, a Claude chat adds the check to `tools/hire.py`.
