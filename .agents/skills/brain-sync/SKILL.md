---
name: brain-sync
description: Sync reMarkable `To process` notes, fresh Slack saved messages, flagged mail, and Craft Unsorted into Things tasks and Craft notes.
disable-model-invocation: true
---

# Brain sync

Gather read-only, propose a routing table, apply only approved rows. Never
create or modify anything before approval, even when obvious. Allowed writes:
Things add/append, Craft create/append/move, reMarkable move (`To process` ->
`Archive`), Slack reaction on done items, and the state file.

## Flow

1. Gather and classify (read-only).
2. Table: `# | source | item | destination` - only rows that create or change something. Skips: one closing line with counts per source. Nothing to route: one line, stop.
3. Wait for approval (all, vetoes like "bez 3 i 5", or reclassifications).
4. Apply approved rows. Update state for every row, vetoed included.
5. Report one line per row: source, item, destination or vetoed/failed.

## Targets

- `things`: create directly
- `craft`: create directly
- `linear`: propose only (English title, one-line body, team default Engineering, project by topic)
- `notion`: propose only (page title, one-paragraph body, location)

## State

`~/.local/state/brain-sync/state.json` (create dir on first run; sole dedup store):

```json
{
  "last_sync": "<iso>",
  "processed": { "<source>:<id>": { "name": "...", "at": "<iso>", "routed": ["things", "craft:<note title>"] } },
  "failed": { "<source>:<id>": { "attempts": 1, "last_error": "..." } }
}
```

`source`: `remarkable`, `slack`, `fastmail`, `superhuman`, `craft`. `routed`: `things`, `craft:<title>`, `linear:<id>`, `skipped`, `vetoed`.

## Inputs

Resolve connections at runtime via `tools.executor.coreTools.connections.list({})`:
`remarkable_mcp`, `slack_com`, `fastmail_mcp`, `superhuman_mail`, `craft`, `things_mcp`, `linear_app_graphql`, `notion_com_openapi`.
Cheap listing first, details only for new items. Skip ids in `processed` and `failed` with `attempts >= 3`.

- **reMarkable (`To process`)**: follow the `remarkable` skill mechanics - browse `"/"` to resolve `To process` and `Archive` (ignoring leading sort digits), list docs in `To process`, read handwritten annotations visually via `remarkable_image` (OCR does not transcribe ink), and extract tasks/notes for routing. Move handled docs from `To process` to `Archive` only after user approval. On error bump `failed`, continue.
- **Slack saved**: `slack_search_public_and_private` (`query: "is:saved"`, first page only). Skip >14d silently. Skip bots, empty posts, Oskar's own messages, reference links/screenshots, already-handled threads, alert/monitoring channels. Row only when a person asks Oskar for something concrete and undone -> Things. User confirms done -> `slack_add_reaction` `white_check_mark` (not on routing alone).
- **Fastmail (personal)**: `search_email` with `in:inbox is:flagged` only -> Things with subject, sender, receivedAt in notes. Never triage unread.
- **Superhuman (e2e)**: ask `query_email_and_calendar` for inbox threads since `last_sync` where a person waits on Oskar. Skip cold outreach, invoices/receipts, automated notifications. Route to Things with subject, sender, thread link; dedup by thread id. Never send, draft, trash, or unsubscribe.
- **Craft Unsorted**: `craft_read` `documents list --location unsorted`, then `blocks get <rootBlockId> --format markdown`. Extract actions to Things, then move doc via `craft_write` `documents move --document <rootBlockId> --folder <folderId>` (`Projects`, `Areas/*`, `Resources/*`, `Archive`; ids via `folders list`). Unsure: leave in Unsorted and flag.
- **Linear** (cross-check only when a Things row matches an issue): `query.issues` (`assignee.isMe: true`, state type `started`/`unstarted`); append matching IDs to task notes.
- **Calendars** (Fastmail `search_events`, Superhuman `query_email_and_calendar`): fetch only when placing a dated task; avoid all-day/travel blocks.

## Classification

Read the whole item (one item can hit several targets):
- Explicit markers win: `[Book]` -> Craft book note, "zapisz task" -> Things, "do Lineara" -> Linear proposal, "do Notion" -> Notion proposal.
- Tasks ("zapisz", "muszę", "przypomnij", "kup", day plans, someone waiting) -> Things.
- Book notes -> Craft book note. Work items -> Linear proposal. Company docs -> Notion proposal.
- Other real content -> new Craft doc in Unsorted.
- Garbage (blank/test notes, <10 meaningful words, stale/bot) -> `routed: ["skipped"]`, no row. Unsure if noise: skip; unsure where to route: Craft Unsorted, flagged.

## Routing mechanics

- **Things (`things_mcp`)**: verb-first Polish title; notes carry source line ("Z reMarkable: <doc>", "Ze Slacka: <permalink>", "Z maila: <subject>"). `things_create_task` with `schedule: "today"`, `YYYY-MM-DD`, or `"someday"`; `deadline` only when given; client-facing gets earliest sensible date. Always check `things_find_tasks({ contains_text })` first - on match, `things_edit_item` with `note` = old note + new line (replaces whole note).
- **Craft (`craft_read` / `craft_write`)**: new note via `documents create --title <title> --destination unsorted` then `blocks add --id <rootBlockId> --markdown <body>`. Book notes live in `Resources/Books` titled `<Book> - notatki z książki` (`search` first; append with `blocks add` or create in Books folder). Polish, plain short sentences; fix obvious handwriting/OCR errors, drop illegible fragments.
