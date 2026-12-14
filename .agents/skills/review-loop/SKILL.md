---
name: review-loop
description: Cross-model review loop with fresh reviewer delegates, verifying and fixing findings until clean.
disable-model-invocation: true
---

# Review Loop

You own the code and the verdict. Reviewers on other models find candidates;
you verify each one against real code, fix what holds up, and run another round
until nothing actionable remains.

## 1. Pick scope

- Dirty work: `git status --short`, `git diff`, `git diff --cached`.
- Branch or PR: use native PR metadata in T3 when listed (`pull_request_read`), else:
  ```bash
  git fetch origin
  base=$(gh pr view --json baseRefName --jq .baseRefName 2>/dev/null \
    || git symbolic-ref refs/remotes/origin/HEAD 2>/dev/null | sed 's@^refs/remotes/origin/@@' \
    || echo main)
  git diff "origin/$base...HEAD" --stat
  ```
- Single commit: `git show HEAD`.

Commit dirty work first only if asked. Otherwise review the working tree as is;
reviewers run in the same checkout.

## 2. Pick the panel

- **T3 Code** (`delegate_task` available): call `orchestrator_capabilities`
  once and pick two available reviewers on models other than your own,
  preferring two different providers (e.g. one Codex, one Claude, or Gemini if
  you are on one of those), at high reasoning/effort using the option IDs
  returned by `orchestrator_capabilities`. If only one is available, run with
  one and say so. If the user names specific models, use those.
- **Outside T3**: use your native subagent tool (with a different `model` when
  supported). One reviewer is fine.

## 3. Run a round

Start every reviewer in the same turn with a fresh `delegate_task`:
`role: "review"`, default `isolation` (shared checkout), `mode: "async"`,
title `review r<N>: <model>`. Follow `next` (never poll); read each result with
`task_status` after wake-ups.

Give each reviewer the same fresh brief (facts, not your opinion):

```
Review <scope> in <absolute repo path>. Read-only: do not edit files,
commit, push, or start subagents.
Diff: <exact git command from step 1>
Context: <one or two lines on what the change is for>
Focus on bugs, regressions, security, data loss, performance and missing
tests. Skip style, naming and anything a linter or hook enforces.
Already rejected, do not resend unless you have new evidence:
<list from earlier rounds, or "none">
Return a list. Per finding: file:line, severity (high/medium/low), the
defect in one sentence, a concrete failing input or scenario, the fix.
Say "no findings" if there are none.
```

## 4. Triage & fix

Merge reports and collapse duplicates. For each finding:
- Read the code path and callers (check dependency source for external claims).
- Accept only if you can state the concrete failing scenario yourself. Two
  models agreeing raises priority, not certainty.
- Reject speculative edge cases, broad rewrites, and fixes costing more
  complexity than the bug; record a one-line reason.
- Apply the smallest correct fix at the right ownership boundary and run
  focused proof/tests.

## 5. Repeat or stop

- Accepted findings fixed: run another round with fresh delegates and the
  updated rejected list.
- Zero accepted findings: stop (no confirmation round).
- Hard cap: 3 rounds, then report anything still open.
- Cancel any running delegate on stop (`task_cancel`). Never push unless asked.

## Report

- Scope and panel (models per round)
- Tests or proof run
- Accepted findings and fixes; rejected findings with reason
- Which round came back clean, or what remains after the cap
