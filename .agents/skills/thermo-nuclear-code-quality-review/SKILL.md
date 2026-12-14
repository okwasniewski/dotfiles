---
name: thermo-nuclear-code-quality-review
description: Strict maintainability review for abstraction quality, giant files, and spaghetti-condition growth.
disable-model-invocation: true
---

# Thermo-nuclear code quality review

Strict review of the current branch's changes (default base `main`) for
structure and maintainability, not correctness. Goal: a cleaner design with the
same behavior. Propose restructuring nearby code when it deletes complexity.

## What to look for

1. **Simpler reframing.** Find the move that uses existing architecture better so whole branches, helpers, modes, or layers disappear. Deleting complexity beats rearranging it.
2. **File size.** Pushing any source file past 1000 lines is a blocker. Ask what to split out first.
3. **Spaghetti growth.** Ad-hoc conditionals, one-off booleans, nullable modes, or feature checks scattered across shared flows. Point to the abstraction, state machine, or module that should own the logic.
4. **Direct over magic.** Brittle/magical behavior, over-generic mechanisms hiding simple data shapes, thin wrappers adding indirection.
5. **Type boundaries.** Unneeded optionality, `unknown`, `any`, casts, loose object shapes, or silent fallbacks masking unclear contracts.
6. **Canonical layer.** Feature logic leaking into shared code, internal details leaking through APIs, duplicated helpers.
7. **Orchestration.** Independent work serialized for no reason, or multi-step updates that can leave half-applied state.

## Tone & output

Direct and serious, never rude. Prefer a few high-conviction findings over a
list of nits. Order findings by:
1. Structural regressions & missed simplifications
2. Branching / spaghetti growth & wrong layer
3. Boundary, abstraction, and type-contract issues
4. File size and decomposition

Correct behavior alone is not enough to approve: block on skipped high-impact
simplifications, 1000-line crossings, tangled ad-hoc branching, unnecessary
wrappers/casts, or duplicated helpers.
