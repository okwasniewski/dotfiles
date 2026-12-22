---
name: pr-walkthrough
description: Deep read-only PR review orchestrated across Claude Fable and Codex Astra, consolidated into a short architectural walkthrough in chat (verdict, core idea, key user change, how it fits into the architecture). Use when the user asks for a PR walkthrough, "help me understand this PR", or to check if a PR is good to merge.
---

# PR Walkthrough

Run a deep, cross-provider read-only review under the hood (Claude Fable +
Codex Astra in parallel), verify their findings yourself, and consolidate the
result into a short, plain-English walkthrough in chat. Strictly read-only:
never comment, approve, or push unless asked.

No HTML pages, no ASCII diagrams, no walls of diffs, no file-by-file tours, no
passing test log dumps, and no boilerplate "Trade-offs & findings" section.

## 1. Gather context

- Fetch PR metadata, commits, CI status, review threads, and changed files
  (`gh pr view`, `gh pr checks`, GraphQL review threads). Treat the PR
  description as claims, not facts.
- If the repo is cloned locally and the PR needs deep code inspection or local
  checks, create an isolated detached worktree in `/tmp` (never touch the
  current working tree) and remove it when done.

## 2. Deep parallel review (Fable + Astra)

When subagent delegation is available (`orchestrator_capabilities` +
`delegate_task`), run two reviewers in parallel (`mode: "async"`,
`role: "review"`):

- **Claude Fable High:** `claudeAgent` / `claude-fable-5-2` with `{ effort: "high" }` (fallback: `claude-opus-5-6` High).
- **Codex Astra High:** `codex` / `gpt-6.3-astra` with `{ reasoningEffort: "high" }` (fallback: `gpt-6.2-sol` High).

Scope their work cleanly:
- On **small/medium PRs**, have both review the full PR independently for
  architecture fit, public API impact, unchanged callers, and real bugs.
- On **large PRs**, split by natural architectural boundary (e.g. core/contracts
  vs runner/consumers/schemas) while asking both to check cross-boundary
  ownership and callers.
- Tell both reviewers: read unchanged callers, actively try to disprove any
  suspected bug against real callers/types before reporting it, distinguish
  PR-introduced bugs from pre-existing ones, and cite exact `path:line`
  locations. Never edit tracked files or post to GitHub.
- If a suspicious bug or unverified claim needs runtime proof (and CI did not
  cover it), run a targeted local build/test/repro (directly or via Codex Sol)
  to settle it.

If delegation is unavailable in the current harness, do the same deep read-only
inspection yourself.

## 3. Consolidate & filter ruthlessly

Verify every reported finding against the real code before including it:
- Keep a bug or concern **only** if a real user will hit it and it was
  introduced by this PR (or directly affects the merge decision). Put it right
  under **Verdict**.
- Drop academic edge cases, field-by-field renames, internal symbol trivia, and
  pre-existing nitpicks. If the PR is clean, say Merge and stop.

## 4. Reply format

Target **120-200 words** total. Plain Markdown, straight quotes, plain hyphens
(never em or en dashes). Mention completed child threads only when useful.

```markdown
**Verdict:** Merge | Hold | Change - one plain sentence with CI status.
*(Optional: 1-2 bullets only if there is a real blocker or a human decision required before merging.)*

**The core idea:** 1-2 plain sentences on what changed and what it replaces.

### What changes for users

One short before/after snippet + 1-2 plain sentences on the main user impact.

### How it fits into the architecture

1-2 sentences on what was coupled or messy before, then 2-4 crisp bullets
showing who owns what now and how dependencies flow.
```

Keep follow-up answers equally short and direct.
