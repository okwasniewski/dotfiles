---
name: remarkable
description: Two-way workflow for Oskar's reMarkable tablet through executor - process handwritten notes from `To process`, search/archive folders, and send readable PDFs to `Inbox`. Use for reMarkable send, read annotations, or tablet triage requests.
---

# reMarkable

Two-way workflow with Oskar's reMarkable tablet via executor (`remarkable_mcp`).

## Folder workflow

Folders may carry numeric sort prefixes (`1 Inbox`, etc.). Browse `"/"` first
and match by name, ignoring leading digits.

```
Inbox         agent insert point (new PDFs, follow-ups, v2s)
To process    Oskar's annotated docs waiting for agent pickup
Archive       processed and old notes (searchable history)
/ and others  root notebooks (Main, Quick sheets, Weekly Plans) and other folders
```

Lifecycle:
1. Agent sends PDF to `Inbox`.
2. Oskar marks it up with a pen and moves it to `To process`.
3. Agent picks it up from `To process`, reads every annotation visually, and acts (chat reply, follow-up work, or `v2` PDF to `Inbox`).
4. Once fully handled (never while waiting on approval/questions), move doc from `To process` to `Archive` and report the move.

Never move docs out of `Inbox` or create folders unasked. Before sending on a
recurring topic, search across folders (`remarkable_browse({ query })`) to
avoid duplicates and build on prior notes.

## Connection & image emission

```ts
const conns = await tools.executor.coreTools.connections.list({});
const conn = conns.data.connections.find(c => c.integration === "remarkable_mcp");
const r = tools.remarkable_mcp[conn.owner][conn.name];

const root = await r.remarkable_browse({ path: "/" });
const { folders } = JSON.parse(root.data.structuredContent.result);
const folder = (name: string) => {
  const hit = folders.find((f: { name: string }) => new RegExp(`^(\\d+\\s+)?${name}$`, "i").test(f.name));
  return hit ? `/${hit.name}` : null;
};
```

Always pass full resolved paths (`"${inbox}/<name>"`) to read, image, move,
rename, or delete calls. To view any page (handwriting or upload check):

```ts
const img = await r.remarkable_image({ document: path, page });
const blob = img.data.content.find(c => c.type === "resource")?.resource?.blob;
if (blob) emit({ type: "image", data: blob, mimeType: "image/png" });
```

## Reading & processing annotations

OCR on this server does not transcribe handwriting (`include_ocr: true` only
returns `Page N: handwritten notes`). Read pen marks visually:

1. Start with `remarkable_browse({ path: toProcess })` (fallback: `remarkable_recent({ limit: 10 })`, `remarkable_browse({ query })`, or `remarkable_search({ query, grep })`).
2. Call `remarkable_read({ document, content_type: "annotations" })` to get `total_pages` and which pages have ink (plus `content_type: "raw"` for printed PDF text when needed).
3. Call `remarkable_image({ document, page })` on every annotated page and `emit` the merged PNG (batch 3-5 pages per execute call on long docs).
4. Address every margin note, arrow, circled option, checkmark, strikethrough, and sketch - never drop one silently.
5. Move handled source doc from `To process` to `Archive` via `remarkable_move({ document: `${toProcess}/${name}`, dest_folder: archive })`.

## Sending to `Inbox`

The reader is away from a computer with a pen: no clicking, searching, or
horizontal scrolling. Every document must stand on its own.

### Renderer limits (`zima/remarkable-mcp/render.py`)

4:3 page, 11pt Literata body, Newsreader headings, wide right margin for pen
notes. Markdown cannot restyle it.

```
renders:  h1-h4, paragraphs, bold, italic, inline code, links,
          lists (3 levels), tables, code blocks, blockquote, hr
dropped:  images ("[Image omitted]")
literal:  ~~strike~~, - [ ] tasks, footnotes, raw HTML, definition lists
code:     CLIPPED at 60 chars/line (never wrapped); max ~20 lines/block; no language tag needed
tables:   max 3 cols (4 if 1-2 word cells); inline code <= 20 chars/cell; else use ### subsections
quote:    lines merge into one paragraph
```

### Document shape

- `# Title` once (what it is about), then italic meta line `*<Date> · <source/author> · <kind>*`.
- `## Summary` first (3-5 sentences carrying the whole point and any ask).
- Ordered `##` sections (`###` when needed, avoid `####`). Short paragraphs (2-4 sentences), prose for reasoning, tables for comparisons, bold only for flip-back terms. Write in the source material's language, no em/en dashes.
- End with `## Open questions` or `## Decisions` (numbered, answerable with a pen mark) when wanting a reaction, and `## Sources` (short URLs as link text) when relevant.
- **Verbatim articles/posts**: fetch full text, keep author's headings and words (no summary/open questions/rewriting), strip site chrome, reflow code/tables only to fit renderer limits.
- **From-zero topic explainers** ("research X and send it"): use primary sources with current versions/dates; anchor new concepts to Oskar's world (RN/native mobile, Docker, CI, JS runtimes); define every term before use; flow problem -> prior art -> core insight -> how pieces sit (60-char ASCII diagram) -> trade-offs -> 5 self-check questions; target 6-10 pages.

### Upload & verify

```ts
await r.remarkable_markdown_to_pdf({
  markdown,
  document_name: "Zero-config testing for React Native", // sentence case, <60 chars, no date/ext/dashes
  parent_folder: inbox,
});
```

Never report a send without visually checking it:
1. Render and `emit` page 1 plus every page containing a code block or table.
2. Check for clipped code, squeezed table columns, ugly page splits, or literal Markdown syntax.
3. On a defect, fix Markdown, re-upload, and request `remarkable_delete` on the bad copy from this session only (never auto-approve delete).

Report: document name, folder, page count.
