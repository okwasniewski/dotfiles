---
name: pr-walkthrough
description: Review a GitHub PR and render a terse one-page HTML review - public API changes, why it is built this way, how the code flows, the few lines a human must read, and proof from running it. Use when the user pastes a PR URL and asks for a review, walkthrough or summary, or says "review this PR" or "help me understand this PR".
---

# PR Walkthrough

The reader is the person who decides whether this PR merges. They trust you to
have read every line, so they do not want the diff back. They want to know what
changes for users of the code, whether the approach is right, how it works, the
handful of lines that need their own eyes, and what you saw when you ran it.

The review is read-only. Never comment on, approve or push to the PR unless the
user asks.

## 1. Set up

```bash
node ~/.agents/skills/pr-walkthrough/scripts/init.mjs <pr-url> [--clone <local clone of the repo>]
```

Run it from the worktree you are in. It creates the hidden
`.pr-walkthrough/<repo>-<n>/` there, kept out of `git status` through
`.git/info/exclude`, and prints its path as `dir`. Below, `<dir>` is that path
and `<checkout>` the `checkout` line it prints.

The code comes from, in order: this worktree when it is the PR's repo, already
at the PR head and clean; a detached worktree in `/tmp` off this repo or off
`--clone` (pass it when the repo is on disk somewhere else, look before
cloning); a fresh clone in `/tmp`.

| Path | What |
| --- | --- |
| `meta.json` | owner, repo, head sha, merge-base sha, checkout path |
| `pr.json` | title, body, commits, reviews, comments, checks, linked issues |
| `review-comments.jsonl` | inline review threads |
| `files.txt`, `full.diff` | diffstat and the full diff against the merge base |
| `logs/` | empty, for the output of what you run |

## 2. Understand it

Read the whole diff, then the code around it that did not change: callers of
every changed function, and the old implementation of whatever was replaced.
Read the linked issue. Treat the PR body as the author's claims, not as facts.

When the diff is too big for one pass, give each area to a read-only subagent
with the checkout path and base sha. Ask for call flow, design decisions,
suspected bugs with a failure scenario, and exact `path:start-end` ranges.
Then open every range they cite yourself before it goes on the page.

## 3. Verify it

This is the part the reader cannot get from GitHub. Work down this list and stop
skipping only when a step is impossible on this machine:

1. Exercise the changed behaviour yourself: call the new API, run the CLI, drive
   the UI, hit the endpoint. One happy path and one input the PR says is refused.
2. Run the tests the PR adds or changes, then the checks around the touched
   packages (types, lint, unit).
3. Try to break it where the review made you suspicious. A finding you
   reproduced is worth ten you suspect.
4. Pull the CI logs for the head sha for what you cannot run (another OS, a
   device) and quote the lines that show it ran.

Capture every run into `logs/`, never retype output:

```bash
cd <checkout> && <command> 2>&1 | tee <dir>/logs/<name>.txt
```

Each claim on the page gets one status. Be strict about which:

| Status | Means |
| --- | --- |
| `verified` | you ran it at this head and saw the result. Needs a log. |
| `ci` | CI ran it at this head. You read the log, you did not run it. |
| `claimed` | the author says so. You could not reproduce it. Say why. |
| `unverified` | nobody has shown it. |
| `failed` | you ran it and it did not hold. Also file it under findings. |

Never upgrade a status. A passing unit test that mocks the driver does not
verify the driver. If nothing could be run, say that at the top of the proof
section in plain words.

## 4. Write the page

Copy `~/.agents/skills/pr-walkthrough/assets/skeleton.html` to
`<dir>/body.html` and fill it in. Keep the section ids,
`build.mjs` refuses a page without them.

### Fewest words

The reader wants to understand the PR in two minutes. Every word they read is a
cost. Target under 1,200 words outside code and folds, and a page under 45 KB
so it can be pasted inline into a chat.

- A fact goes in a table cell, not a sentence. Cells are fragments.
- One line per point. No sentence that restates the row above it.
- No orientation prose: no "this section covers", no summary of the PR body, no
  account of how you derived something. The proof table says what you ran.
- State a thing once. The verdict names the top issues, the findings table
  carries the detail, nothing else repeats them.
- Cut every adjective and every hedge on something you checked.
- If a section has nothing that changes the decision, one line: "None."

### Sections

**Header.** `<div data-pr></div>` then `<div data-split></div>`. The build writes
the title, author, branches and the added and deleted lines by kind of file.
Never type any of those yourself.

**Verdict.** One word (Merge, Hold, Change), one sentence, at most three
numbered lines it hinges on, one line for what you could not run.

**Public API (`#api`).** The most important section and the only one allowed
to be long. Two parts:

1. The API as code. Every changed or new public surface gets its real diff
   (`data-diff`) under an `h3` that states the change: exported functions and
   types, option shapes, config schema, CLI flags, routes, package manifests
   (exports, peer and optional dependencies). Cut each range to the signature
   or type, not the body. New API with no "before" gets a `<pre data-lang>`
   showing how a user writes it. Find them from the code and built types, not
   from the PR body, and check a surface is really exported before calling it
   public.
2. `Behavior changes`, a table of surface, before, after, for what changes with
   no signature change: defaults, error codes and messages, platform support,
   documented behaviour. These break people silently, so be exhaustive.

Open with one line on what did not change. End with one line on versioning.

**Why it is built this way (`#why`).** Two sentences on the problem and the
constraint. A table of need, obvious way, what the PR does. Then the choices
you would question, each with its alternative, and the costs taken on.

**How it flows (`#flow`).** One Mermaid `flowchart LR` in
`<pre class="mermaid">`, from the public entry point to the leaves. The page
styles it (pills, hairline connectors), so write structure only:

- Plain `A["label"] --> B["label"]` nodes and edges. No shapes, `style`,
  `classDef`, subgraphs or colours.
- `:::new` on a node the PR adds, `:::dead` on a dead end (refused, dropped).
- At most four columns and twelve nodes, labels under 32 characters. Put a
  condition in the node's label, avoid edge labels.

Under it a table of step, what happens, and a `code.ref` to where.

**Code highlights (`#crucial`).** At most seven, usually three to five. A spot
qualifies when a human must make a call: a security or data-loss boundary, a
race, an irreversible action, a silent judgment call, something you think is
wrong. Nothing you found fine goes here. Each one, in this order:

1. A title that says what the code does in plain words. Never a bare term of
   art ("Hard-coded PEB offsets" tells the reader nothing).
2. Two sentences on what the code does and why it exists.
3. The code, under 20 lines, with the lines in question marked.
4. One `Decide:` line with the question.
5. A `<details>` fold with the background, whenever the spot leans on an OS
   API, protocol, algorithm or internal mechanism the reader may not know:
   what it is, why the code needs it, how it fails. Write it for a strong
   engineer from another field. Folds do not count toward the word budget, so
   never trade context away to save words.

Anywhere else on the page, a term that needs one line of explanation gets
`<span class="term" tabindex="0" data-tip="...">term</span>`.

**What I ran (`#proof`).** One line on machine and limits, then a table of
status, claim, how. Below it only the two or three logs that carry the
verdict, cut to the lines that matter.

**Findings (`#findings`).** A table: severity, finding with a `code.ref`,
whether you reproduced it. Open review threads from others go in as rows.

### Blocks the build fills in

Never paste code or command output into the body. Reference it and `build.mjs`
pulls the real text, escapes it and links it to GitHub:

| Write | Get |
| --- | --- |
| `<code class="ref">path/file.ts:120-134</code>` | a link to those lines at the head sha. Fails if they do not exist. |
| `<div data-code="path/file.ts:120-134" data-mark="126-128"></div>` | those lines from the head, syntax highlighted, the marked range selected. `data-mark` is one line or one range. |
| `<div data-diff="path/file.ts:120-134"></div>` | the same as a diff: added and deleted lines with word-level changes. Start at the first changed line of a block. |
| `<div data-code="path/file.ts:80-95" data-rev="base"></div>` | the lines as they were before the PR |
| `<div data-pr></div>` | title and byline from `pr.json` |
| `<div data-split></div>` | the line split table, counted from the diff |
| `<pre data-lang="ts">...</pre>` | a hand-written snippet, syntax highlighted. Use the file extension of the language. |
| `<div data-log="unit.txt" data-cmd="pnpm test" data-tail="4"></div>` | lines from `logs/unit.txt`. Select with `data-lines="40-60"`, `data-grep="regex"`, `data-tail="4"`, or a combination (applied in that order). |

Code is rendered in the page by [diffs.com](https://diffs.com) (`@pierre/diffs`)
and the diagram by Mermaid, both loaded from a CDN. Offline they stay plain text.

In a hand-written `<pre>`, escape `<`, `>` and `&`.

### Look

`assets/styles.css` follows [vercel.com/design.md](https://vercel.com/design.md):
Geist, its type and spacing scales, monochrome, hierarchy from type and distance.
Do not add to it. In particular:

- No cards, pills, badges, tinted panels, coloured side rails, icons or emoji.
  The diagram's nodes are the one exception, and the page draws those.
- No all-caps labels, kickers or decorative numbering.
- Colour only on a state word (Verified, High) and inside code.
- Headings in sentence case that say the claim or the question.
- Mono only for code, paths and identifiers.
- No page background. The page takes the host's.
- No em or en dashes.

## 5. Build and show

```bash
node ~/.agents/skills/pr-walkthrough/scripts/build.mjs <dir>
```

Fix every error. It prints the word count and size, cut until both fit.

- T3 Code: `html_preview` then `html_render` with the file path. If the thread
  refuses a path, pass the contents of `review.html` inline instead, byte for
  byte: never retype or trim it by hand. No server.
- Terminal: `open <dir>/review.html`.

Say nothing in chat that the page already says.

On a follow-up, edit `body.html` and rebuild the same file. When the PR gets new
commits, rerun `init.mjs`, then rerun every `verified` claim before keeping its
status.

When the user is done, run the `cleanup` line `init.mjs` printed.
