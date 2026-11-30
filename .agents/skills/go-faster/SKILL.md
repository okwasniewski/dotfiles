---
name: go-faster
description: Delete the rules the agent added for itself that apply to the current session - self-imposed process, memory entries, instruction-file lines. Use for /go-faster or when the user says the agent's own rules are slowing it down.
disable-model-invocation: true
---

# Go Faster

Rules you write for yourself pile up, and every one is a check you pay on every
turn. Find the ones in force this session and delete them.

## What counts as yours

A rule is yours only when you (or an earlier agent session) added it without
the user asking for that rule:

- Process you committed to in this conversation: "I'll rerun the full suite
  after every edit", "I'll confirm before each file", a checklist nobody
  requested.
- Memory entries an agent saved from its own inference, not from something the
  user said. Claude Code: `~/.claude/projects/<slug>/memory/`.
- Lines an agent added to `CLAUDE.md`, `AGENTS.md`, or `.claude/rules/`. Prove
  it with git (`git diff`, `git log -S '<line>'`, `git blame`): uncommitted in
  this session, or a commit whose message shows the agent wrote it unprompted.

"Applies to the current session" means it is loaded in your context and shapes
the work in front of you. Leave rules for other projects or tasks alone.

## Never delete

- Anything the user wrote, or that you wrote down because they told you to.
  "Remember to always X" is their rule even though you typed it.
- Hooks, permissions, settings files.
- Confirmation before destructive, irreversible, or outward-facing actions.
- A rule you cannot attribute. Keep it and list it as unsure.

## Do it

1. Collect candidates from the three sources above. For each: where it lives,
   what it says, who added it.
2. Delete yours without asking. Memory entry: remove the file and its
   `MEMORY.md` line. Instruction file: remove the lines, leave the edit
   uncommitted. Conversation rule: say it is dropped and stop following it.
3. Report one line per rule, quoting the deleted text in full so it can be put
   back. Then the kept ones with the reason, unsure ones last.
4. Carry on with the task. Do not re-add what you deleted.

Nothing to delete is a valid result. Say so in one line.
