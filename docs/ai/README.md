# docs/ai: how ChatGPT and the Claude chats work on Skillink together

ChatGPT (GitHub connector: reads and writes files, cannot run code) writes code on its own branches. A Claude chat (can run everything) reviews, fixes and squash-merges into `v2`. This folder is what ChatGPT needs, and it is read-only for ChatGPT.

- `RULES.md`: the standing rules. Read it before every task.
- `board.md`: every task, its state, and the review checklist.
- `tasks/T<n>-<slug>.md`: one self-contained brief per task. You do not need the design document.
- `reviews/`: what the reviewer found, per chat. Read the latest one: it lists mistakes that CI could not see.

Where things live: code on `v2`; your work on `chatgpt/t<n>-<slug>`; your report in the pull request description. There is no separate messages branch.

## Report template (the pull request description)
```
Status: in progress | ready for review
Task: T<n> <name>
Branched from v2 at: <full hash>
Files changed: <list>

What I did: <three to six plain sentences>
Questions for the owner (answer before merge, or "none"): <money, law, names, keys, sign-in, authorisation, personal data, what a user could lose>
Decisions I made: <each with the reason, or "none">
What I ran and what I did not: tests / size estimate against the allowance / on screen at 320 to 2560 px (say "not run" or "not checked"; CI results you read are CI's, say so) / which browser tool covers the new interaction, or "none"
Problems noticed outside the task: <file, line, what is wrong, or "none">
```
