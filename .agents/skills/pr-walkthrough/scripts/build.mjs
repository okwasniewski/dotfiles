#!/usr/bin/env node
// Assembles review.html from body.html in a workspace made by init.mjs. Code and logs are
// pulled from the checkout and the logs directory, never typed by hand, so a
// quoted line that does not exist fails the build. Usage: build.mjs <dir>
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = resolve(process.argv[2] ?? '');
if (!existsSync(join(dir, 'meta.json')) || !existsSync(join(dir, 'body.html'))) {
  console.error('usage: build.mjs <dir printed by init.mjs>   (needs meta.json and body.html)');
  process.exit(2);
}
const skill = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets');
const meta = JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8'));
const body = readFileSync(join(dir, 'body.html'), 'utf8');

const errors = [];
const warnings = [];

const REQUIRED_SECTIONS = ['api', 'why', 'flow', 'crucial', 'proof'];
const STATUSES = ['verified', 'ci', 'claimed', 'unverified', 'failed'];
const MAX_CRUCIAL = 7;
const MAX_LOG_LINES = 40;
// Above this the page is too big to paste inline into a chat thread.
const MAX_BYTES = 45_000;

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const unesc = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const git = (...args) =>
  execFileSync('git', ['-C', meta.checkout, ...args], {
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

function attrs(tag) {
  const out = {};
  for (const m of tag.matchAll(/data-([a-z-]+)="([^"]*)"/g)) out[m[1]] = unesc(m[2]);
  return out;
}

function parseRange(spec, what) {
  const m = spec.match(/^(.+?):(\d+)(?:-(\d+))?$/);
  if (!m) {
    errors.push(`${what}: "${spec}" is not path:start-end`);
    return null;
  }
  return { path: m[1], start: Number(m[2]), end: Number(m[3] ?? m[2]) };
}

const fileCache = new Map();
function fileLines(rev, path) {
  const key = `${rev}:${path}`;
  if (!fileCache.has(key)) {
    try {
      const raw = git('show', key);
      fileCache.set(key, raw === '' ? [] : (raw.endsWith('\n') ? raw.slice(0, -1) : raw).split('\n'));
    } catch {
      fileCache.set(key, null);
    }
  }
  return fileCache.get(key);
}

const diffCache = new Map();
function fileDiff(path) {
  if (diffCache.has(path)) return diffCache.get(path);
  const added = new Set();
  const deletedBefore = new Map();
  const hunks = [];
  let at = null;
  for (const line of git('diff', '-U0', meta.base, meta.head, '--', path).split('\n')) {
    const hunk = line.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
    if (hunk) {
      const oldStart = Number(hunk[1]);
      const oldCount = hunk[2] === undefined ? 1 : Number(hunk[2]);
      const newStart = Number(hunk[3]);
      const newCount = hunk[4] === undefined ? 1 : Number(hunk[4]);
      // A pure deletion sits after line `newStart`, so it is shown before the next one.
      at = newCount === 0 ? newStart + 1 : newStart;
      hunks.push({ at, oldStart: oldCount === 0 ? oldStart + 1 : oldStart, oldCount, newCount });
      for (let i = 0; i < newCount; i++) added.add(newStart + i);
    } else if (at !== null && line.startsWith('-') && !line.startsWith('---')) {
      if (!deletedBefore.has(at)) deletedBefore.set(at, []);
      deletedBefore.get(at).push(line.slice(1));
    }
  }
  const result = { added, deletedBefore, hunks };
  diffCache.set(path, result);
  return result;
}

/** The old-file line that lines up with new-file line `n`, for the hunk header. */
function oldLineFor(diff, n) {
  let shift = 0;
  for (const h of diff.hunks) {
    if (h.at + h.newCount <= n) shift += h.newCount - h.oldCount;
    else if (h.at <= n) return h.oldStart + (h.at === n ? 0 : h.oldCount);
  }
  return n - shift;
}

const blobUrl = (rev, path, start, end) =>
  `https://github.com/${meta.owner}/${meta.repo}/blob/${rev}/${path}#L${start}${end > start ? `-L${end}` : ''}`;

/**
 * A unified patch for the excerpt. In the page it shows as plain text until the
 * diffs.com renderer loads and replaces it with a highlighted view. `data-code`
 * sends every line as context, so new code reads as code and not as a wall of
 * additions; `data-diff` keeps the signs and the deleted lines.
 */
function renderCode(tag) {
  const a = attrs(tag);
  const asDiff = 'diff' in a;
  const range = parseRange(a.diff ?? a.code, 'data-code');
  if (!range) return '';
  const atBase = a.rev === 'base';
  const rev = atBase ? meta.base : meta.head;
  const lines = fileLines(rev, range.path);
  if (!lines) {
    errors.push(`data-code: ${range.path} does not exist at ${atBase ? 'base' : 'head'}`);
    return '';
  }
  if (range.end > lines.length || range.start < 1 || range.start > range.end) {
    errors.push(`data-code: ${range.path}:${range.start}-${range.end} is outside the file (${lines.length} lines)`);
    return '';
  }
  const diff = asDiff && !atBase ? fileDiff(range.path) : { added: new Set(), deletedBefore: new Map(), hunks: [] };
  const cut = diff.hunks.find((h) => h.newCount > 0 && h.at < range.start && range.start < h.at + h.newCount);
  if (cut) {
    errors.push(`data-diff: ${range.path}:${range.start} starts inside a changed block, which hides its deleted lines. Start at line ${cut.at}.`);
    return '';
  }
  const rows = [];
  let oldCount = 0;
  for (let n = range.start; n <= range.end; n++) {
    for (const gone of diff.deletedBefore.get(n) ?? []) {
      rows.push(`-${gone}`);
      oldCount++;
    }
    if (diff.added.has(n)) rows.push(`+${lines[n - 1]}`);
    else {
      rows.push(` ${lines[n - 1]}`);
      oldCount++;
    }
  }
  const newCount = range.end - range.start + 1;
  // Shown without the indentation every line shares, so deep code does not start mid-box.
  const indent = Math.min(...rows.filter((row) => row.trim().length > 1).map((row) => row.slice(1).match(/^[ \t]*/)[0].length));
  if (Number.isFinite(indent) && indent > 0) rows.forEach((row, i) => (rows[i] = row[0] + row.slice(1 + Math.min(indent, row.length - 1))));
  const oldStart = oldLineFor(diff, range.start);
  const head = `@@ -${oldStart},${oldCount} +${range.start},${newCount} @@`;
  const marked = a.mark?.match(/^(\d+)(?:-(\d+))?$/);
  const mark = marked ? { start: Number(marked[1]), end: Number(marked[2] ?? marked[1]) } : null;
  if (a.mark && (!mark || mark.start < range.start || mark.end > range.end || mark.start > mark.end)) {
    errors.push(`data-mark: "${a.mark}" must be one line or one range inside ${range.path}:${range.start}-${range.end}`);
  }
  const select = mark ? ` data-select="${mark.start}-${mark.end}"` : '';
  const label = `${range.path}:${range.start}${range.end > range.start ? `-${range.end}` : ''}`;
  const side = atBase ? '<b>before this PR</b>' : '';
  return (
    `<figure class="code"><figcaption><a href="${blobUrl(rev, range.path, range.start, range.end)}">${esc(label)}</a>${side}</figcaption>` +
    `<pre class="patch" data-path="${esc(range.path)}" data-hunk="${head}"${select}>${esc(rows.join('\n'))}</pre></figure>`
  );
}

/** Title and byline from the PR itself: who, and which branch into which. */
function renderPr() {
  const pr = JSON.parse(readFileSync(join(dir, 'pr.json'), 'utf8'));
  const login = pr.author.login;
  return (
    `<h1>${esc(pr.title)}</h1>` +
    `<p class="byline"><img src="https://github.com/${esc(login)}.png?size=40" alt="">${esc(login)}<i>·</i>` +
    `<code>${esc(pr.baseRefName)}</code><i>←</i><code>${esc(pr.headRefName)}</code><i>·</i>` +
    `<a href="${esc(pr.url)}">${esc(meta.owner)}/${esc(meta.repo)}#${meta.number}</a></p>`
  );
}

const SPLIT = [
  ['Generated', /(^|\/)(Cargo\.lock|pnpm-lock\.yaml|package-lock\.json|yarn\.lock|bun\.lockb?|LICENSE|NOTICE|THIRD_PARTY[^/]*)$|\.(snap|lock)$|(^|\/)(generated|vendor|dist)\//i],
  ['Tests', /(^|\/)(tests?|__tests__|specs?|fixtures|testdata)([-_][^/]*)?\/|[-_]testbed\/|\.(test|spec|e2e)\.[a-z]+$/i],
  ['Documentation', /\.(mdx?|rst|txt)$|(^|\/)docs?\//i],
];

/** Added and deleted lines by kind of file, counted from the diff so the page cannot misstate them. */
function renderSplit() {
  const totals = new Map([['Implementation', [0, 0]], ['Tests', [0, 0]], ['Documentation', [0, 0]], ['Generated', [0, 0]]]);
  for (const line of git('diff', '--numstat', meta.base, meta.head).split('\n')) {
    const [added, deleted, path] = line.split('\t');
    if (!path || added === '-') continue;
    const kind = SPLIT.find(([, pattern]) => pattern.test(path))?.[0] ?? 'Implementation';
    totals.get(kind)[0] += Number(added);
    totals.get(kind)[1] += Number(deleted);
  }
  const fmt = new Intl.NumberFormat('en-US');
  const row = (label, [added, deleted]) => `<tr><td>${label}</td><td class="add">+${fmt.format(added)}</td><td class="del">-${fmt.format(deleted)}</td></tr>`;
  const kinds = [...totals].filter(([, [added, deleted]]) => added + deleted > 0);
  const total = kinds.reduce(([a, d], [, [added, deleted]]) => [a + added, d + deleted], [0, 0]);
  return `<table class="split"><tbody>${kinds.map(([label, n]) => row(label, n)).join('')}</tbody><tfoot>${row('Total', total)}</tfoot></table>`;
}

function renderLog(tag) {
  const a = attrs(tag);
  const path = join(dir, 'logs', a.log);
  if (!existsSync(path)) {
    errors.push(`data-log: logs/${a.log} does not exist. Capture real output, do not type it.`);
    return '';
  }
  const all = readFileSync(path, 'utf8')
    // Real escapes, and the caret form `gh run view --log` writes them in.
    .replace(/(?:\x1b|\^\[)\[[0-9;?]*[A-Za-z]/g, '')
    .replace(/\r/g, '')
    // `gh run view --log` prefixes every line with job, step and timestamp.
    .replace(/^[^\t\n]+\t[^\t\n]+\t\d{4}-\d\d-\d\dT[\d:.]+Z /gm, '')
    .trimEnd()
    .split('\n');
  let picked = all;
  const notes = [];
  if (a.lines) {
    const [s, e = s] = a.lines.split('-').map(Number);
    picked = all.slice(s - 1, e);
    notes.push(s === e ? `line ${s} of ${all.length}` : `lines ${s}-${e} of ${all.length}`);
  }
  if (a.grep) {
    let re;
    try {
      re = new RegExp(a.grep);
    } catch (err) {
      errors.push(`data-log: invalid data-grep regex "${a.grep}" (${err.message})`);
      return '';
    }
    picked = picked.filter((l) => re.test(l));
    notes.push(`lines matching /${a.grep}/`);
  }
  // Without a selector the end of a long log is shown, where the result usually is.
  const tail = a.tail ? Number(a.tail) : a.lines || a.grep ? null : MAX_LOG_LINES;
  if (tail !== null && picked.length > tail) {
    notes.push(`last ${tail} of ${picked.length}`);
    picked = picked.slice(-tail);
  }
  const note = notes.join(', ');
  if (picked.length > MAX_LOG_LINES * 2) {
    errors.push(`data-log: logs/${a.log} shows ${picked.length} lines. Narrow it with data-lines, data-grep or data-tail.`);
  }
  if (picked.length === 0) errors.push(`data-log: logs/${a.log} selection is empty`);
  const cmd = a.cmd ? `<span class="cmd">$ ${esc(a.cmd)}</span>` : '';
  return (
    `<figure class="log"><figcaption>${cmd}<span>logs/${esc(a.log)}${note ? `, ${esc(note)}` : ''}</span></figcaption>` +
    `<pre>${esc(picked.join('\n'))}</pre></figure>`
  );
}

function renderRef(_, spec) {
  const range = parseRange(spec, 'code.ref');
  if (!range) return _;
  const lines = fileLines(meta.head, range.path);
  if (!lines) {
    errors.push(`code.ref: ${range.path} does not exist at head`);
    return _;
  }
  if (range.start < 1 || range.start > range.end || range.end > lines.length) {
    errors.push(`code.ref: ${spec} is outside the file (${lines.length} lines)`);
    return _;
  }
  const short = range.path.split('/').slice(-2).join('/');
  const label = `${short}:${range.start}${range.end > range.start ? `-${range.end}` : ''}`;
  return `<a class="ref" title="${esc(range.path)}" href="${blobUrl(meta.head, range.path, range.start, range.end)}">${esc(label)}</a>`;
}

for (const id of REQUIRED_SECTIONS) {
  if (!new RegExp(`<section[^>]*\\bid="${id}"`).test(body)) errors.push(`missing <section id="${id}">`);
}
if (/[\u2013\u2014]/.test(body)) errors.push('body.html has an em or en dash. Use a hyphen or rewrite.');
const statuses = [...body.matchAll(/data-status="([^"]*)"/g)].map((m) => m[1]);
for (const status of statuses) {
  if (!STATUSES.includes(status)) errors.push(`data-status="${status}" is not one of ${STATUSES.join(', ')}`);
}
if (statuses.length === 0) errors.push('the proof section has no claims (elements with data-status)');
if (statuses.includes('verified') && !/data-log="/.test(body)) {
  errors.push('a claim is marked verified but no data-log shows the run that verified it');
}
const crucial = (body.match(/class="crucial[ "]/g) ?? []).length;
if (crucial > MAX_CRUCIAL) warnings.push(`${crucial} code highlights. More than ${MAX_CRUCIAL} stops being a shortlist.`);
for (const directive of ['data-pr', 'data-split']) {
  if (!body.includes(`<div ${directive}></div>`)) errors.push(`the header needs <div ${directive}></div>, the build writes it from the PR`);
}
const diagram = body.match(/<pre class="mermaid">([\s\S]*?)<\/pre>/)?.[1];
if (!diagram) errors.push('the flow section needs a <pre class="mermaid"> diagram');
else if (!/^\s*flowchart LR\b/.test(diagram)) errors.push('the diagram must be a Mermaid `flowchart LR`');
else if (/^\s*(style|classDef|linkStyle|subgraph)\b/m.test(diagram)) errors.push('the diagram styles itself (style, classDef, linkStyle or subgraph). The page styles it, write nodes and edges only.');

const html = body
  .replace(/<div\s+data-pr><\/div>/g, renderPr)
  .replace(/<div\s+data-split><\/div>/g, renderSplit)
  .replace(/<div\s+data-(?:code|diff)="[^>]*><\/div>/g, renderCode)
  .replace(/<div\s+data-log="[^>]*><\/div>/g, renderLog)
  .replace(/<code class="ref">([^<]+)<\/code>/g, renderRef);

for (const m of html.matchAll(/<div\s+data-(code|diff|log|pr|split)\b/g)) {
  errors.push(`a data-${m[1]} placeholder was not expanded. Write it as <div data-${m[1]}="..."></div> with no content.`);
}

for (const w of warnings) console.error(`warn  ${w}`);
if (errors.length) {
  for (const e of errors) console.error(`error ${e}`);
  process.exit(1);
}

const title = `#${meta.number} walkthrough - ${meta.owner}/${meta.repo}`;
const out = readFileSync(join(skill, 'template.html'), 'utf8')
  .replace('{{TITLE}}', () => esc(title))
  .replace('/* INJECT_CSS */', () => readFileSync(join(skill, 'styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\/\n?/g, ''))
  .replace('/* INJECT_JS */', () => readFileSync(join(skill, 'page.js'), 'utf8').replace(/^\s*\/\/.*\n/gm, ''))
  .replace('<!-- INJECT_BODY -->', () => html);

const target = join(dir, 'review.html');
writeFileSync(target, out);
if (out.length > MAX_BYTES) console.error(`warn  ${out.length} bytes, over the ${MAX_BYTES} inline budget. Cut words, rows and excerpt lines.`);
const words = body.replace(/<pre[\s\S]*?<\/pre>|<details[\s\S]*?<\/details>/g, '').replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length;
const count = (s) => statuses.filter((x) => x === s).length;
console.log(`wrote ${target}`);
console.log(`${words} words, ${out.length} bytes`);
console.log(`claims: ${STATUSES.map((s) => `${count(s)} ${s}`).join(', ')}; code highlights: ${crucial}`);
