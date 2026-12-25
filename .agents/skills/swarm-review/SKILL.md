---
name: swarm-review
description: High-signal cross-model code review swarm (Claude Fable + Codex Astra) combining bug hunting with thermo-nuclear architecture, simplification, and anti-over-engineering review. Splits large changes by area, requires disproof and live reproduction to eliminate made-up edge cases, and separates merge blockers from follow-up PRs.
disable-model-invocation: true
---

# Swarm review

Run an independent, parallel code review using **Claude Fable** and **Codex Astra**
at high reasoning (fallback: Opus / Sol, or whatever models the user asks for).
Verify every candidate yourself and return only high-signal findings split into
**Fix now** vs **Ship now, follow-up PR**.

Default to a **read-only** review (reviewers may run non-destructive tests or
scratch repros, never edit tracked files, commit, push, or comment on GitHub).
Only apply fixes and iterate when the user explicitly asks to fix.

## Scope and area sharding

Inspect the target diff (working tree, branch vs base, PR, or named paths)
yourself first so you understand its real goal and boundaries.

- **Small or medium change:** run one Fable and one Astra reviewer across the
  full diff independently.
- **Large or multi-subsystem change:** split the diff along real architectural
  boundaries (packages, layers, or subsystems - never arbitrary line chunks)
  into a few cohesive areas. Assign a Fable + Astra pair to each area so
  reviewers go deep, and include cross-boundary seams and unchanged callers so
  nothing falls between areas.

Always start reviewers with fresh context and give them facts about the change,
not your opinion of it.

## What to review (priority order)

1. **Architecture fit, simplification, and anti-over-engineering (thermo-nuclear):**
   - Does this solve the problem at the right layer, or retrofit a hack, leak
     feature logic into core/shared code, or expand public API surface
     unnecessarily?
   - Is there a simpler reframing using existing architecture that deletes whole
     branches, wrappers, modes, helpers, or state? Deleting complexity beats
     patching around it.
   - Cut over-engineering and clutter: speculative defensive guards,
     single-caller indirection, unneeded options/abstractions, loose types or
     casts, spaghetti conditionals, files pushed past ~1000 lines, and
     low-value tests (mocking away real code, synthetic inputs, redundant
     branch bloat).
2. **Real, user-hittable bugs and regressions:**
   - Logic bugs, concurrency/lifecycle/cleanup leaks, security or redaction
     breaks, contract/schema mismatches, and regressions in unchanged callers.

## Reality and proof bar (zero noise)

Signal-to-noise must stay ruthless. Zero findings on a clean diff is a great
outcome - never manufacture issues.

- **Disprove first:** before reporting any bug, read unchanged callers, types,
  and surrounding code to try to disprove it. Check whether the precondition
  actually happens in real usage and real environments. Drop contrived or
  academic edge cases.
- **Reproduce when feasible:** run a focused test, CLI command, typecheck, or
  throwaway repro script against the real code to hit the failure directly
  (clean up scratch files after). Tag each bug as **reproduced** (with the
  command/outcome) or **code-traced** (exact reachable caller path and why live
  repro was not feasible). Drop unproven "could/might/what-if" speculation.
- **Skip noise:** no pre-existing issues unless worsened by this diff, no style
  or naming nits, and nothing linters or typecheck already catch.

## Verify and triage

You own the final verdict. Never forward subagent findings unverified.

- Deduplicate across models and areas. Two models agreeing raises priority, not
  certainty.
- Check every surviving finding against the real code yourself. If a reported
  bug lacks a repro and can be tested cheaply, run the repro to settle it.
- Prefer deletion over patching: if a simplification removes the messy code
  where a bug lives, report the simplification instead of a band-aid fix.
- Sort surviving findings into two buckets and silently drop the rest:
  - **Fix now (blocks merge):** real user-hittable bugs, contract/security
    breaks, or high-impact simplifications and over-engineering cuts that belong
    in this change before merge.
  - **Ship now, follow-up PR:** valid deeper refactors or broader cleanups that
    are safe to defer so this change stays focused and mergeable now. State why
    it can wait and the concrete follow-up PR scope.

## Output

Keep the report short, plain, and scannable (no walls of noise, no em/en dashes):

- **Verdict:** `Ship` | `Ship with follow-up` | `Fix before merge` - one plain
  sentence, plus scope/areas/models covered.
- **Fix now (blocks merge):** numbered list with `path:line`, proof level
  (`reproduced` / `code-traced` / `design`), real trigger or complexity cost,
  and the minimal fix or deletion. Omit if empty.
- **Ship now, follow-up PR:** numbered list with `path:line`, why current code
  is safe to ship, and the follow-up PR scope. Omit if empty.
- Do not list rejected noise unless asked (a one-line filtered count is fine).

## Fix loop (only when asked)

If the user asks to fix what the swarm finds:

1. Apply only verified **Fix now** items, prove each fix with focused tests or
   the failing repros, and confirm complexity dropped where simplified.
2. Run a fresh Fable + Astra round on the updated diff (noting already-rejected
   false positives and deferred follow-up PRs so they are not re-raised).
3. Stop once a round returns zero verified **Fix now** items, or after 2-3
   rounds. Never push unless asked.
