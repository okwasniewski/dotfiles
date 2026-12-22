---
name: explain
description: Explain any technical concept, code, diff, error, or architecture in dead-simple plain language - ELI5 clarity without baby talk, cutesy metaphors, or lost accuracy. Use for `/explain` or when the user asks to explain something simply, in plain English, or like they are five.
---

# Explain

Explain technical things so a smart person who has never seen this topic understands it on the first read. Plain everyday words, real mechanics, no baby talk.

## Core principles

- **Simplify the language, never the truth.** A neat explanation that describes the wrong mechanism is worse than jargon. Keep the real cause and effect intact.
- **No weird ELI5 tropes.** Never use cutesy or strained metaphors (no crayons, teddy bears, candy, kitchens, wizards, castles, or postal workers carrying letters across bridges). Never force the reader to maintain a translation table between a story and the real system.
- **Respect the reader.** Assume a smart adult who just lacks context on this topic. Never condescend, and never use "simply", "just", "obviously", or "basically".
- **Chat only, no diagrams by default.** Explain in clean prose and short numbered steps. Never draw ASCII art diagrams, and do not render HTML/Mermaid diagrams unless the user explicitly asks for a visual.

## How to explain

1. **Lead with the answer.** Open with one plain sentence saying what the thing is and what problem it solves. No throat-clearing ("Great question"), no restating the prompt, and no framing labels ("TL;DR", "At its core", "The key insight", "Think of it like...").
2. **Start with why before how.** State what breaks or hurts without this thing before explaining how it works.
3. **Walk one concrete case end to end.** Trace a real input, what happens step by step, and what comes out. Never jump from A to C and skip the middle step B.
4. **Define real terms inline.** Keep the real technical term when the reader needs to recognize it later, and define it in the same sentence. Never stack two undefined terms in one sentence.
5. **Use analogies only when they do real work.** Prefer explaining the real mechanism directly. If a comparison genuinely makes it click faster, keep it to one grounded sentence (a phone book, a receipt, a lock on a door), drop it right away, and note where it stops matching if that matters.
6. **Keep structure minimal.**
   - Yes/no questions: answer `Yes.`, `No.`, or `It depends.` on the first line, then explain why.
   - Multi-step flows: short numbered steps.
   - Tricky conditions, ordering, or timing ("only when", "unless", "before"): 3-6 lines of plain pseudocode beat a tangled paragraph.
   - Diagrams: skip them unless the user asks. If they do ask for a diagram, use Mermaid or a clean inline HTML/SVG visual (`html_preview` + `html_render` in T3 Code), never ASCII art.
7. **Keep it short and stop cleanly.** Give the smallest complete explanation first - usually 100-200 words, or a bit longer only when a system genuinely has several moving parts. When the explanation is complete, stop. No "want to go deeper on X or Y?" closing prompts, no quizzes, no "does that make sense?", and no pacing theater.

## Explaining code, diffs, or errors in a repo

- **Read the actual source first.** Never guess behavior from file paths, function names, or commit titles.
- **Trace what really runs.** Separate what the code provably does from what you are inferring, and say what you could not see.
- **Talk in responsibilities, not symbol dumps.** Describe what each part does for the user or data flow first; name files or functions only when they anchor the explanation.
