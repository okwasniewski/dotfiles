---
name: html-plans
description: "Render a markdown implementation plan as a self-contained editorial HTML document."
disable-model-invocation: true
---

# HTML Plans

Render a markdown plan into a self-contained, book-like HTML document. The
markdown stays the source of truth; the HTML is a derived artifact for reading
and sharing.

## Rules

- Iterate in place: one HTML file next to the source markdown (`<name>.html`).
  On updates, apply targeted edits matching the markdown diff - never create
  `-v2`/dated copies or regenerate from scratch when only one section changed.
- Use `references/template.html`. Copy `<head>` and CSS verbatim so plans look
  consistent. Keep it self-contained (inline CSS, Google Fonts link with system
  serif fallback).
- Never edit the HTML by hand to change plan content. Edit the markdown first,
  then update the HTML.

## Content mapping

- Title -> `<h1>` (keep `Implementation Plan` kicker).
- Optional status / date metadata -> `.status` pill and italic date line.
- Each `##` section -> numbered `<h2>` (`1. ...`); subsections -> `<h3>` (`1.1 ...`).
- Key decisions -> `<dl>` (decision as `<dt>`, rationale/alternatives as `<dd>`).
- Tasks -> `<ul class="tasks">`; completed (`- [x]`) items get `class="done"`.
- Keep prose as prose (do not flatten paragraphs into bullet lists).
- Footer cites source markdown path and render date.

## Privacy: local by default

Plans stay local on disk. Never upload, publish, or send a plan externally
unless the user explicitly asks in this conversation (`"share this plan"`,
`"give me a postplan link"`).

To show the rendered HTML, use your harness's native HTML preview if available
(no server), otherwise report the path and offer `open <file>`.

## Sharing (opt-in only)

When explicitly asked to share:
1. Run `npx postplan upload <file-path>` (`--new` only if a new draft is wanted).
2. Report the returned URL. If auth is required, ask the user to run
   `npx postplan auth login` and retry. Never claim it is hosted before upload
   succeeds.
