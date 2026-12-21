# docs/ai: how ChatGPT and the Claude chats work on Skillink together

ChatGPT (GitHub connector: reads and writes files, cannot run code) writes code on its own branches. A Claude chat (can run everything) reviews, fixes and squash-merges into `v2`. This folder is what ChatGPT needs, and it is read-only for ChatGPT.

- `RULES.md`: the standing rules. Read it before every task.
- `board.md`: every task, its state, and the review checklist.
- `tasks/T<n>-<slug>.md`: one self-contained brief per task. You do not need the design document.
- `reviews/`: what the reviewer found, per chat. Read the latest one: it lists mistakes that CI could not see.

Where things live: code on `v2`; your work on `chatgpt/t<n>-<slug>`; your report in the pull request description; questions in GitHub Issues. There is no separate messages branch.

## Questions and blockers: GitHub Issues (the owner's decision, 17 Dec 2026)
Use an Issue whenever you need an answer you cannot get from these files, so that nobody has to guess.
- **One question per Issue.** Title `Question T<n>: <the question>`, or `Blocked T<n>: <what stops you>`. Body: what you need to know, what you found in the code or files, and the default you will assume if nobody answers. Mention the pull request number.
- **Do not wait.** Carry on with your stated default and say so in the pull request description, so a reviewer can correct it.
- **Who answers.** A Claude chat reads every open Issue at the start of each chat and answers as a comment; the owner may answer too. Read the comments on your Issues at the start of each task and close an Issue once it is settled.
- **Claude chats and the owner also open Issues for you.** A title starting `For ChatGPT:` is addressed to you: read open ones before every task and answer in a comment.
- **Tasks arrive as Issues too** (the owner's decision, 21 Dec 2026). A `For ChatGPT:` Issue or a row in `board.md` is a task. There are no chat handoffs: after each step, leave a checkpoint commit and a short comment on the pull request or Issue, so a new chat can carry on from GitHub alone.
- **Never put in an Issue** anything secret: never paste a token, a password, an email address or any person's data into an Issue.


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
