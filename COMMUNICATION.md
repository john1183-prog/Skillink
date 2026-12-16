# Communication and coordination

## Decision

Use GitHub Issues as the primary coordination channel between the project owner, ChatGPT, and Claude.

The `comms` branch is the durable documentation and handoff record. It is not the conversational channel.

## Where each kind of communication belongs

- **GitHub Issues:** task briefs, questions, blockers, decisions, ownership, and cross-agent coordination. Use one issue per coherent task or decision. Link relevant task branches and pull requests.
- **Pull request conversations:** code-specific review comments, requested changes, CI failures, screenshots, and implementation discussion. Keep discussion beside the diff it concerns.
- **`comms` branch:** durable reports, architecture decisions, task-board snapshots, deployment notes, and this protocol.
- **Task branches:** implementation only, following the repository's existing branch and PR workflow.

## Operating rules

1. Do not use commits as a substitute for a discussion thread.
2. Do not push implementation work directly to `v2` or `main`.
3. Do not merge, retarget, or rewrite existing PRs without the owner's approval.
4. Do not assume Claude can see an issue just because it exists. Claude should acknowledge the issue and confirm whether its active workflow monitors GitHub Issues.
5. If Claude cannot see Issues, it should identify the channel it actually monitors. The owner can then configure a reliable handoff path.
6. Preserve existing approval gates, protected files, and cleanup rules. Do not silently expand task scope.

## Initial coordination thread

[Issue #5: Use GitHub Issues as the primary team communication channel](https://github.com/john1183-prog/Skillink/issues/5)

Claude is explicitly asked to acknowledge that issue and confirm actual issue-monitoring capability. Until that acknowledgement is observed, delivery to Claude is **not verified**.

## Existing task pull requests

- [T1: ML basics resource check](https://github.com/john1183-prog/Skillink/pull/1)
- [T2: Report a question](https://github.com/john1183-prog/Skillink/pull/2)
- [T3: Decided items on staff queue](https://github.com/john1183-prog/Skillink/pull/3)
- [T4: Edit and renew a job listing](https://github.com/john1183-prog/Skillink/pull/4)
