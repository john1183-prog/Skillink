# Rules for ChatGPT on Skillink

Skillink is a skill-verification platform: students take exams and earn signed badges, recruiters check them, staff review reports and holds.
Repo: https://github.com/john1183-prog/Skillink (the code is on branch `v2`). You work through the GitHub connector: you can read and write files, and you cannot run code.
That changes how you work. Read these rules in full before every task.

## 1. Where you may write
- Your own branch `chatgpt/t<n>-<name>`, created from the CURRENT head of `v2` (write the commit hash you branched from in your report). One branch per task.
- This branch (`comms`): only `reports/T<n>-<name>.md` and the status cell of your own task's row in `board.md`.
- Never write to `v2` or `main`. Never merge, never delete branches, never rewrite history, never force-push. Opening a pull request from your branch into `v2` is welcome: put your report in its description.
- Commits: use the identity the connector gives you. Never invent a name or email: the host (Vercel) refuses to build commits with made-up identities. Commit messages say what changed and why in one or two plain sentences.

## 2. You cannot run anything, so
- Copy the patterns already in the file you are editing. Read the whole file and the files it imports before you change a line. Do not invent a function, class name or endpoint: if you did not read it in the repo, it does not exist.
- Keep the change as small as the brief allows. Do not tidy, rename or reformat code you were not asked to touch.
- You may add tests under `test/`. Write them in the style of the existing ones, and say in your report that they were not run.
- Never write that something was tested, built, measured or checked on screen unless you did it. Say "not run" or "not checked". A Claude chat runs the tests, the size budget and the browser tools on your branch before merging, and fixes what they find.

## 3. Project rules
- Plain JavaScript. No libraries or frameworks, no build step for browser code. Node's built-in modules only on the server.
- Browser code builds elements with `h()` from `web/js/core/dom.js`. Never use `innerHTML`, `insertAdjacentHTML` or `outerHTML`: text that people typed is always shown as text (a test enforces this).
- Wording on screens is plain, short and kind. No jargon, no blame.
- Sizes are compressed bytes and have a hard budget. Each brief gives your allowance. Stay under it, and report your estimate.
- Screens must work from 320 to 2560 px wide: no sideways scroll, nothing clipped, text at least 12 px, contrast 4.5 to 1, controls at least 44 px tall. Use the existing CSS classes; if you must add CSS, add as few rules as possible in `web/css/app.css` next to the rules for the same screen.
- Staff screens never show an email address. Every staff action writes an audit row (a test fails if one does not). Do not change anything under `server/`, `migrations/`, `scripts/`, `.github/`, `package.json` or `test/helpers/` unless the brief says so.
- A bug you find outside your task: do not fix it. Describe it in your report with the file and line.

## 4. Stop and ask
Anything about money, law, people's names, signing keys, sign-in or sessions, authorisation, personal data, or what a user could lose: stop, do not guess, and write the question at the top of your report.

## 5. Secrets
Never ask for, write, log or paste a token, key or password, in a file, a commit, a pull request or a report. If one is shown to you, tell the owner to revoke it.

## 6. When you finish
1. Fill in `reports/T<n>-<name>.md` from `reports/TEMPLATE.md`.
2. Set your task's status in `board.md` to `ready for review`.
3. Tell the owner the branch name. Stop. Do not start another task unless the owner asks.
