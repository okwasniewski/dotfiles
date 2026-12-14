---
name: blast-radius
description: "Find what a change could break outside the diff before it ships, and prove the key safety fact by running real code."
disable-model-invocation: true
---

# Blast radius

Find what a change breaks somewhere else before it ships. Listing callers is not
the job - grep does that in a second. The job is the breakage grep misses, and
proving the one or two facts safety depends on by running real code.

## Proof ladder

Push each safety fact as far down this list as is cheap, and state where you stopped:

1. You said so (worthless alone).
2. You cited a real `file:line` or dependency source.
3. You traced the failure step by step and showed it cannot reach.
4. You ran a script or test calling the real code that fails loud if wrong.
5. You reproduced it in the running app.

## Steps

1. **Read the change.** Diff, added/changed/deleted symbols, and implicit behavior changes.
2. **Find the one fact safety depends on.** Most risky-looking changes hinge on one invariant (e.g. "only drops already-dead cache entries"). Spend your time proving or falsifying that fact, not listing maybes.
3. **Look where grep stops.** Read pinned library source and local patches. Check timing (microtasks, unmount/teardown, concurrency), wire formats, JSON shapes, DB columns, feature flags, and code several hops downstream.
4. **Separate confirmed risks from cleared checks.** Cite real `file:line` for every risk with likelihood, impact, and how to check. Never invent callers or APIs.
5. **Prove the key fact.** Run a focused script or test against the real code and paste the output.

## Output

- **What it does.** Including non-obvious behavior changes.
- **The key safety fact.** State it, proof level (1-5), and command output - or mark **unproven**.
- **Risks.** Breakage path, `file:line`, likelihood, impact, proof.
- **Cleared.** Checked and why it holds.
- **Before merge.** Cheapest test or repro catching the real bug.
