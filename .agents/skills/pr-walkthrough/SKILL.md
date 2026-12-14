---
name: pr-walkthrough
description: Deep read-only PR walkthrough rendered as a terse one-page HTML review (public API diffs, rationale, flow diagram, crucial code highlights, runtime proof). Use when the user asks for a PR walkthrough, "help me understand this PR", or a full HTML PR review.
---

# PR Walkthrough

For the human who decides whether this PR merges: public API changes, why it is
built this way, how it flows, the handful of lines needing human eyes, and
proof from running it. Strictly read-only: never comment, approve, or push
unless asked.

**Narrow visual follow-up mode:** if the user asks a narrow question ("how does
X flow?", "what changed in Y?") instead of a full PR walkthrough, skip `init.mjs`
and answer with the smallest clear visual (pseudocode, call/component tree,
diff, Mermaid, or a focused HTML artifact shown via `html_preview` +
`html_render` in T3 or `open <file>` in terminal).

## 1. Set up

```bash
node ~/.agents/skills/pr-walkthrough/scripts/init.mjs <pr-url> [--clone <local-clone>]
```

Creates `.pr-walkthrough/<repo>-<n>/` (`<dir>`) excluded via `.git/info/exclude`,
and prints `<checkout>` and `<cleanup>`. Contains `meta.json`, `pr.json`,
`review-comments.jsonl`, `files.txt`, `full.diff`, and `logs/`.

## 2. Understand & verify

Read the full diff, callers of changed functions, replaced implementations, and
linked issues. Treat the PR body as claims, not facts. For large diffs, fan out
read-only subagents by area and verify every cited `path:start-end` yourself.

Work down this verification ladder (skip only what cannot run on this machine)
and capture every run into `logs/` (`cd <checkout> && <cmd> 2>&1 | tee <dir>/logs/<name>.txt`):

1. Exercise changed behavior directly (happy path + refused input).
2. Run added/changed tests and touched-package checks (types, lint, unit).
3. Try to break suspicious spots (one reproduced finding beats ten guesses).
4. Pull CI logs for the head SHA for steps that cannot run locally.

Assign strict claim statuses (never upgrade a mocked test to real driver proof):
- `verified`: you ran it at this head and captured a log.
- `ci`: CI ran it at this head and you read the log.
- `claimed`: author says so; you could not reproduce (say why).
- `unverified`: nobody has shown it.
- `failed`: you ran it and it failed (also list under findings).

## 3. Author `<dir>/body.html`

Copy `~/.agents/skills/pr-walkthrough/assets/skeleton.html` to `<dir>/body.html`
and fill it in. Follow `skeleton.html` and `assets/styles.css` - do not add
custom styles, cards, badges, emojis, all-caps kickers, or em/en dashes.

Target **< 1,200 words** outside code/folds and **< 45 KB** total:
- Put facts in table cells (fragments), state each point once, cut filler.
- Required sections:
  - Header: `<div data-pr></div>` and `<div data-split></div>`.
  - Verdict: one word (Merge / Hold / Change), one sentence, <=3 key points, one line on what could not run.
  - `#api` (most important): real `data-diff` for every changed/new public signature/type/flag/schema/manifest export + `Behavior changes` table (defaults, errors, platform support) + versioning note.
  - `#why`: problem & constraint, table of need / obvious way / PR choice, questionable choices with alternatives.
  - `#flow`: one Mermaid `flowchart LR` (`<=4` cols, `<=12` nodes, plain nodes/edges with `:::new` / `:::dead`, no `style`/`classDef`/`subgraph`) + step table.
  - `#crucial`: <=7 spots where a human must decide (security/data-loss boundary, race, irreversible action, silent judgment call, suspected bug). Each: plain title, 2 sentences, `<20`-line excerpt with `data-mark`, one `Decide:` question, optional `<details>` background fold.
  - `#proof`: machine/limits line, status/claim/how table, 2-3 key `data-log` excerpts.
  - `#findings`: severity, finding with `code.ref`, reproduced?, plus open review threads.

Never paste code or logs by hand; use `build.mjs` directives:
- `<code class="ref">path:start-end</code>`
- `<div data-code="path:start-end" data-mark="a-b" [data-rev="base"]></div>`
- `<div data-diff="path:start-end"></div>` (start at first changed line of hunk)
- `<div data-log="file.txt" data-cmd="..." [data-lines="a-b"] [data-grep="re"] [data-tail="n"]></div>`
- `<pre data-lang="ts">...</pre>` (escape `<`, `>`, `&` in hand-written usage snippets)

## 4. Build & show

```bash
node ~/.agents/skills/pr-walkthrough/scripts/build.mjs <dir>
```

Fix every error and trim until word count and byte budget pass. Show
`review.html` via your harness's native HTML preview (no server) or
`open <dir>/review.html` in a terminal.

Do not repeat page content in chat. On follow-ups, edit `body.html` and rebuild.
When the PR gets new commits, rerun `init.mjs` and re-verify every `verified`
claim before keeping its status. Only run the `cleanup` command printed by
`init.mjs` once the user is done with follow-ups.
