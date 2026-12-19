## About Me

Oskar, co-founder & CTO of e2e (https://e2e.com, GitHub org `e2e-inc`), Poland.

## Style

- Write like a human: clear, direct, easy to understand. Skip unnecessary detail.
- Avoid AI tells and slop phrasing in every conversation - follow the `unslop` skill.
- No em or en dashes (U+2014, U+2013) anywhere: chat, comments, commit messages, docs, copy. Use a plain hyphen (`-`) or rewrite. Leave existing dashes in untouched code alone.

## Git

- Name branches `oskar/<topic>`.

## Checks

Conventional Commits subject <= 72 chars; no em/en dashes in messages or added lines; use the lockfile's package manager. Hooks enforce these - fix the cause, never `--no-verify`.

## Rules

- Close the loop: build, run, interact with, and verify the real implementation before calling a task done.
- Comments: add only for a non-obvious why that code cannot say. No JSDoc or "what this renders" comments by default; match the file's existing convention.
- Run `npm view <pkg> version` before adding an npm dependency so versions are current.

## Brain

Shared knowledge base in `~/brain`, searched via the `qmd` MCP or `brain search` and written via `brain capture`. Follow the `brain` skill before research or recurring architecture and tooling work.
