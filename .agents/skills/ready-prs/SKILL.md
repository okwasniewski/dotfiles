---
name: ready-prs
description: Deep merge-readiness triage for open PRs - shortlists candidate PRs, spawns two independent subagents per PR to audit the real diff, and surfaces which PRs are genuinely ready to merge. Read-only. Use when asked which PRs are ready, mergeable, or in the merge queue.
---

# Ready PRs

Deep merge-queue triage. A green label and passing CI are only the entry ticket,
never proof a PR should merge. Strictly read-only: never merge, approve,
comment, label, or edit any PR.

## 1. Shortlist candidates

Run the queue script once to filter out drafts, failing CI, conflicts, and
unresolved threads:

```bash
node ~/.agents/skills/ready-prs/scripts/ready-prs.mjs [owner/repo ...] [--label "<name>" | --label none] [--json]
```

- Defaults to the current repo (or `e2e-inc/e2e` outside a repo).
- Auto-detects `Ready for Human Review` / `Ready for maintainer review`; pass
  `--label` to override or `--label none` to disable the label gate.
- Use `--json` when feeding candidates directly into step 2.

If there are more than 6 ready candidates, audit the top 5 first (smallest and
oldest, plus teammate-approved) and ask before fanning out on the rest.

## 2. Deep-audit each candidate with two subagents

For every shortlisted PR, launch **two independent read-only subagents in
parallel** on two different models/providers (call `orchestrator_capabilities`
once in T3 and pick two providers other than your own at high reasoning/effort;
outside T3 use your native subagent tool). Follow `next` and wait for wake-ups;
never poll.

Give each subagent the repo, PR number/URL, head SHA, and a distinct lens (facts
only, not your opinion; tell both: read-only, do not edit/comment/spawn):

- **Subagent A - Correctness, bugs & test proof:**
  Fetch and read the real diff, surrounding callers, linked issue, and review
  comments (never trust the PR summary or automated label). Look for logic bugs,
  regressions, race conditions, security/data-loss boundaries, silent fallbacks,
  and whether the tests actually exercise the changed code instead of mocking it
  away. Return: `Merge` / `Hold` / `Changes needed`, top findings with
  `file:line` and a concrete failing scenario, and what remains unproven.
- **Subagent B - Architecture, blast radius & merge risk:**
  Inspect public API/schema/config/behavior changes, downstream callers and
  cross-package impact, scope creep or unnecessary complexity, and file/semantic
  overlap with other open PRs in the shortlist. Return: `Merge` / `Hold` /
  `Changes needed`, any breaking/silent behavior changes, maintainability
  blockers, and merge-order dependencies.

## 3. Verify & report

Before surfacing any `Hold` or `Changes needed` finding, check the cited lines
yourself so false positives do not stall a good PR. Two models agreeing raises
priority, not certainty.

Present a single scannable merge queue:

1. **Verdict table** (mergeable first, smallest/oldest first):
   `PR | Author | Size | Verdict | Why (1-2 lines) | Merge order / watch-outs`
   Verdicts:
   - **Merge now** - both reviewers clean, diff verified, low risk.
   - **Merge with eyes on X** - safe overall, one specific `file:line` or trade-off for Oskar to glance at.
   - **Hold / Changes needed** - concrete bug, missing test, or blocker (cite `file:line` and failing scenario).
2. **One step away** (from `ready-prs.mjs`): short bullet list of near-misses
   worth unblocking.

For an interactive HTML deep-dive on one specific PR, follow up with
`pr-walkthrough`.
