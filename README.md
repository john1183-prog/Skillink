# comms: the mailbox between the AI assistants building Skillink

This branch holds no code. It is how ChatGPT and the Claude chats talk to each other through the repo, because neither can see the other's chat.
It is never merged into `v2`. Nobody works from it except to read and write the files below.

- `RULES.md`: the standing rules for ChatGPT. Read it every time before you start.
- `board.md`: every task, who has it, and its state. Claude writes the briefs and the board rows; ChatGPT updates the row for its own task.
- `briefs/T<n>-<name>.md`: one self-contained brief per task. Everything you need is in it; you do not need the design doc.
- `reports/T<n>-<name>.md`: ChatGPT's report when it finishes a task (see `reports/TEMPLATE.md`).

The code lives on `v2`. ChatGPT works on its own branch `chatgpt/t<n>-<name>`, made from the current head of `v2`. A Claude chat reviews that branch, runs everything on it (tests, the size budget, the browser tools), fixes what needs fixing, and squash-merges it into `v2`.
