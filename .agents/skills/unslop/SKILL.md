---
name: unslop
description: Cut AI tells and tighten writing across all conversations (anti-slop checklist, Diataxis modes, plain technical writing). Use automatically for every conversation, doc, RFC, readme, PR description, or prose.
---

# Unslop & Technical Writing

Write so a tired engineer understands on the first read. Cut every word that
does no work, use the plain everyday word, and break any rule that makes a
sentence sound robotic.

## Oskar's defaults

- **Dashes:** no em or en dashes anywhere. A spaced plain hyphen (` - `) is fine when natural; otherwise use a comma or period.
- **Concision:** full grammatical sentences with articles and verbs in docs, PR bodies, plans, and skills (no telegraphic over-compression). Chat replies and commit messages stay terse.

## Pick one mode for docs (Diataxis)

- **Tutorial** (action + learning): open with what the reader will build; visible result at every step; minimal background.
- **How-to** (action + work): assume competence; steps to a goal; no teaching or digressions.
- **Reference** (understanding + work): dry, complete, exact facts, options, limits, errors; no persuasion.
- **Explanation** (understanding + learning): one bounded topic; design rationale, constraints, trade-offs, alternatives.

Do not mix modes in one document - split and link instead.

## Cut AI tells

- **AI vocabulary:** cut or replace `delve`, `crucial`, `pivotal`, `showcase`, `tapestry`, `landscape`, `interplay`, `intricate`, `vibrant`, `enduring`, `testament`, `underscore`, `fostering`, `enhance`, `garner`, `utilize`, `leverage`, `facilitate`, `additionally`.
- **Abstract metaphor nouns:** replace `substrate`, `wedge`, `vector`, `locus`, `vantage`, `nexus`, `primitive`, `bedrock`, `modality`, `paradigm`, `north star`, `flywheel`, `endgame`, `evacuate`, `ratchet` with the concrete word.
- **Fancy "is":** replace `serves as`, `stands as`, `boasts`, `features` with `is` or `has`.
- **Stock patterns:** cut `"Not just X, but Y"`, forced rules of three, false ranges (`"from X to Y"`), superficial trailing `-ing` clauses (`"ensuring..."`, `"highlighting..."`), vague attributions (`"Experts believe"`), and synonym cycling (call each thing by one name everywhere).
- **Formatting tells:** no title-case headings (use sentence case), no decorative emojis, no curly quotes, no mid-sentence crutch colons, no bold-label lists that restate the line (`**Performance:** Performance improved...`).
- **Filler & hedging:** `"In order to"` -> `"To"`, `"Due to the fact that"` -> `"Because"`, cut `"It is important to note that"`, chatbot sign-offs, sycophancy, and generic conclusions.

## Plain technical prose

- **Concrete over vibes:** say what it does, not how it feels (`".toSQL() returns the exact string"`, not `"SQL you can read"`). If a sentence could appear unchanged in another project's docs, cut it.
- **Real names:** use actual symbols, files, flags, and commands from the codebase.
- **Active voice & direct commands:** name who does what (`"the compiler checks"`, not `"is checked"`). Put the condition before the step (`"To delete it, run..."`).
- **Clear syntax:** one thought per sentence, mix sentence lengths for rhythm, keep `only`/`not` next to the word they modify, break long noun strings, make every `it`/`this`/`they` unambiguous, drop slashes (`a/b` -> `a, b, or both`).
- **PR descriptions:** a briefing readable in under a minute; link logs, SHAs, and metric tables instead of pasting walls of output.
