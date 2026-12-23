# T16: screen-reader pass on the student screens
Branch: `chatgpt/t16-a11y-student`. Part of chat 13 (accessibility pass).

## Files
`web/js/features/`: home, careers, skill, practice, exam-gate, exam-run, exam-result, passport, share, badge, visibility, invitations, jobs, settings, profile, help. Read `web/js/core/dom.js`, `web/js/ui/kit.js`, `web/js/ui/toast.js`, `web/js/ui/fields.js` and the router first, so you use what exists and do not add what they already do.

## Look for, and fix only what you can show from the code
1. A button, link or input with no name a screen reader can say (icon only, or a placeholder used as the label).
2. A choice or toggle whose chosen state is shown by colour or class only.
3. Content that changes after a tap with nothing announced (errors, "saved", results, loading that ends).
4. Headings that skip levels, or a screen with no `h1`.
5. A chart or ring with no text that says the same thing.

## Limits
No change to wording people see, layout, CSS, sign-in logic or anything outside `web/` and `test/`. Exam runner: add names and states only; never change timing, saving or submitting. Allowance: 500 compressed bytes in total.

## Report
One line per fix: file, what a screen-reader user met, what changed. List what you left alone and why.
