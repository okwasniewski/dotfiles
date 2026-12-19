#!/usr/bin/env node
// brain: shared agent knowledge base CLI (hook, capture, commit, index, sync, status, search).
// Runs directly with Node 24 type stripping: no enums, namespaces, or parameter properties.
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

type Config = {
  dir: string;
  index: string;
  stateDir: string;
  qmdBin: string;
  qmdUrl: string;
};

type RunResult = {
  status: number | null;
  stdout: string;
  stderr: string;
  missing: boolean;
  timedOut: boolean;
};

type Frontmatter = Record<string, string | string[]>;

type Note = {
  rel: string;
  title: string;
  status: string;
  reviewAfter: string;
  verdict: string;
};

type Hit = {
  rel: string;
  score: number;
  title?: string;
  snippet?: string;
};

type Flags = {
  values: Map<string, string[]>;
  bools: Set<string>;
  positional: string[];
};

class UsageError extends Error {}

const DASHES = /[\u2013\u2014]/;
const MAX_CAPTURE_LINES = 150;
const HOOK_QMD_TIMEOUT_MS = 1500;
const NET_TIMEOUT_MS = 30_000;
const STATE_TTL_MS = 24 * 60 * 60 * 1000;
const LOCK_STALE_MS = 10 * 60 * 1000;
const QMD_MIN_SCORE = 0.5;
const MAX_POINTERS = 3;
const NOTE_DIRS = ['topics', 'decisions'];
const COMMIT_PATHS = [...NOTE_DIRS, 'inbox', 'index.md'];
// `chore(inbox): capture <slug>` must stay within the 72-char commit-msg hook limit.
const MAX_SLUG = 48;
const SESSION_FILE = /^brain-session-[0-9a-f]{16}\.json$/;
const GC_STALE_MS = 60_000;

const STOPWORDS = new Set(
  (
    'a about above after again against all also am an and any are as at be because been before being below between both but by ' +
    'can could did do does doing done down during each few for from further get gets got had has have having he her here hers ' +
    'him his how i if in into is it its itself just let lets like make me more most my myself need needs no nor not now of off ' +
    'on once only or other our ours out over own please same she should so some such than that the their theirs them then there ' +
    'these they this those through to too under until up us use used using very want was we were what when where which while who ' +
    'whom why will with would you your yours yourself thing things stuff really maybe something anything one two way ' +
    'hey hi hello okay ok yes yeah sure thanks thank pls plz ' +
    'ale bo co czy dla do jak jest juz już ma mi mnie na nie o od po sie się ta tak te ten to tu w we z za ze że'
  ).split(' '),
);

const CONFIRMATIONS = new Set([
  'y', 'yes', 'yep', 'yeah', 'no', 'nope', 'ok', 'okay', 'k', 'sure', 'thanks', 'thank you', 'thx', 'ty', 'cool', 'nice',
  'great', 'perfect', 'done', 'go', 'go ahead', 'go on', 'continue', 'proceed', 'do it', 'ship it', 'push it', 'merge it',
  'commit it', 'push', 'commit', 'merge', 'looks good', 'looks good to me', 'lgtm', 'sounds good', 'works', 'approved',
  'tak', 'nie', 'dzięki', 'dzieki', 'jasne', 'dawaj', 'git', 'spoko', 'ok dzięki', 'ok thanks',
]);

function config(): Config {
  const env = process.env;
  return {
    dir: path.resolve(expandHome(env.BRAIN_DIR || '~/brain')),
    index: env.BRAIN_QMD_INDEX || 'brain',
    stateDir: path.resolve(expandHome(env.BRAIN_STATE_DIR || defaultStateDir())),
    qmdBin: env.BRAIN_QMD_BIN || 'qmd',
    qmdUrl: env.BRAIN_QMD_URL || 'http://localhost:8181/mcp',
  };
}

function defaultStateDir(): string {
  let uid: number | string;
  try {
    uid = os.userInfo().uid;
  } catch {
    uid = process.getuid?.() ?? 'user';
  }
  return path.join(os.tmpdir(), `brain-hook-state-${uid}`);
}

function expandHome(p: string): string {
  return p === '~' || p.startsWith('~/') ? path.join(os.homedir(), p.slice(1)) : p;
}

// ---------- process helpers ----------

function run(cmd: string, args: string[], opts: { cwd?: string; timeout?: number; env?: NodeJS.ProcessEnv } = {}): RunResult {
  const res = spawnSync(cmd, args, {
    cwd: opts.cwd,
    timeout: opts.timeout ?? NET_TIMEOUT_MS,
    encoding: 'utf8',
    env: opts.env ?? process.env,
    maxBuffer: 32 * 1024 * 1024,
  });
  const err = res.error as NodeJS.ErrnoException | undefined;
  return {
    status: res.status,
    stdout: res.stdout ?? '',
    stderr: res.stderr ?? (err ? err.message : ''),
    missing: err?.code === 'ENOENT',
    timedOut: err?.code === 'ETIMEDOUT',
  };
}

function gitEnv(): NodeJS.ProcessEnv {
  return {
    ...process.env,
    GIT_TERMINAL_PROMPT: '0',
    GIT_SSH_COMMAND: process.env.GIT_SSH_COMMAND || 'ssh -o BatchMode=yes -o ConnectTimeout=5',
  };
}

function git(dir: string, args: string[], timeout = NET_TIMEOUT_MS): RunResult {
  return run('git', args, { cwd: dir, timeout, env: gitEnv() });
}

function gitOut(dir: string, args: string[]): string {
  const res = git(dir, args);
  return res.status === 0 ? res.stdout.trim() : '';
}

function gitOrThrow(dir: string, args: string[]): string {
  const res = git(dir, args);
  if (res.status !== 0) throw new Error(`git ${args[0]} failed: ${(res.stderr || res.stdout).trim()}`);
  return res.stdout.trim();
}

function findBin(bin: string): string | undefined {
  if (bin.includes('/')) return isExecutable(bin) ? bin : undefined;
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    const candidate = path.join(dir, bin);
    if (isExecutable(candidate)) return candidate;
  }
  return undefined;
}

function isExecutable(file: string): boolean {
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

function sleep(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function readStdin(): string {
  try {
    return fs.readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

// ---------- args ----------

function parseFlags(argv: string[], valueFlags: string[], boolFlags: string[]): Flags {
  const flags: Flags = { values: new Map(), bools: new Set(), positional: [] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] as string;
    if (arg === '--') {
      flags.positional.push(...argv.slice(i + 1));
      break;
    }
    const eq = arg.startsWith('--') ? arg.indexOf('=') : -1;
    const name = eq > 0 ? arg.slice(0, eq) : arg;
    if (valueFlags.includes(name)) {
      const value = eq > 0 ? arg.slice(eq + 1) : argv[++i];
      if (value === undefined) throw new UsageError(`${name} needs a value`);
      flags.values.set(name, [...(flags.values.get(name) ?? []), value]);
    } else if (boolFlags.includes(name)) {
      flags.bools.add(name);
    } else if (arg.startsWith('-') && arg !== '-') {
      throw new UsageError(`unknown flag ${arg}`);
    } else {
      flags.positional.push(arg);
    }
  }
  return flags;
}

function flag(flags: Flags, name: string): string | undefined {
  return flags.values.get(name)?.at(-1);
}

// ---------- notes ----------

export function parseFrontmatter(text: string): { data: Frontmatter; body: string } {
  const data: Frontmatter = {};
  const match = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  if (!match) return { data, body: text };
  let listKey: string | undefined;
  for (const line of (match[1] as string).split(/\r?\n/)) {
    const item = /^\s+-\s+(.*)$/.exec(line);
    if (item && listKey) {
      const list = data[listKey];
      if (Array.isArray(list)) list.push(unquote(item[1] as string));
      continue;
    }
    const kv = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (!kv) continue;
    const key = kv[1] as string;
    const raw = (kv[2] as string).trim();
    listKey = undefined;
    if (raw === '') {
      data[key] = [];
      listKey = key;
    } else if (raw.startsWith('[') && raw.endsWith(']')) {
      data[key] = raw.slice(1, -1).split(',').map((v) => unquote(v.trim())).filter(Boolean);
    } else {
      data[key] = unquote(raw);
    }
  }
  return { data, body: text.slice(match[0].length) };
}

function unquote(value: string): string {
  if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) {
    try {
      return String(JSON.parse(value));
    } catch {
      return value.slice(1, -1);
    }
  }
  if (value.startsWith("'") && value.endsWith("'") && value.length >= 2) return value.slice(1, -1).replace(/''/g, "'");
  return value.replace(/\s+#.*$/, '');
}

function fmString(data: Frontmatter, key: string): string {
  const value = data[key];
  return typeof value === 'string' ? value.trim() : '';
}

function oneLine(text: string, max = 180): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 3).trimEnd()}...` : clean;
}

function noteFromText(rel: string, text: string): Note {
  const { data, body } = parseFrontmatter(text);
  const lines = body.split(/\r?\n/);
  const heading = lines.find((l) => /^#\s+\S/.test(l));
  const title = fmString(data, 'title') || (heading ? heading.replace(/^#\s+/, '').trim() : '') || path.basename(rel, '.md');
  let verdict = '';
  const verdictAt = lines.findIndex((l) => /^##\s+(current verdict|decision)\s*$/i.test(l.trim()));
  if (verdictAt >= 0) {
    const section: string[] = [];
    for (const line of lines.slice(verdictAt + 1)) {
      if (/^#{1,6}\s/.test(line) || section.length === 2) break;
      if (line.trim()) section.push(line.trim());
    }
    const [first, second] = section;
    if (first) {
      verdict = stripBullet(first);
      // "We decided:" followed by a list says nothing on its own; pull in the first item.
      if (verdict.endsWith(':') && second && BULLET.test(second)) verdict = `${verdict} ${stripBullet(second)}`;
    }
  }
  if (!verdict) {
    const para = lines.find((l) => l.trim() && !/^#{1,6}\s/.test(l) && !/^[-*_]{3,}\s*$/.test(l.trim()));
    verdict = para ? stripBullet(para.trim()) : '';
  }
  return {
    rel,
    title: oneLine(title, 120),
    status: (fmString(data, 'status') || 'active').toLowerCase(),
    reviewAfter: fmString(data, 'review_after'),
    verdict: oneLine(verdict),
  };
}

const BULLET = /^([-*]|\d+\.)\s+/;

function stripBullet(line: string): string {
  return line.replace(BULLET, '');
}

function readNote(dir: string, rel: string): Note | undefined {
  try {
    return noteFromText(rel, fs.readFileSync(path.join(dir, rel), 'utf8'));
  } catch {
    return undefined;
  }
}

function listMarkdown(dir: string, sub: string): string[] {
  const root = path.join(dir, sub);
  let entries: string[];
  try {
    entries = fs.readdirSync(root, { recursive: true }) as string[];
  } catch {
    return [];
  }
  return entries
    .filter((e) => e.endsWith('.md'))
    .map((e) => path.posix.join(sub, e.split(path.sep).join('/')))
    .sort();
}

function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function isOverdue(reviewAfter: string, now = today()): boolean {
  return /^\d{4}-\d{2}-\d{2}/.test(reviewAfter) && reviewAfter.slice(0, 10) < now;
}

// ---------- lexical search ----------

function stem(word: string): string {
  if (word.length > 4 && word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

function words(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}_]*/gu) ?? []);
}

export function meaningfulTerms(text: string): string[] {
  const seen = new Set<string>();
  for (const w of words(text)) {
    if (w.length < 2 || STOPWORDS.has(w) || /^\d+$/.test(w)) continue;
    seen.add(stem(w));
  }
  return [...seen];
}

export function isTrivialPrompt(prompt: string): boolean {
  const text = prompt.trim();
  if (!text || text.startsWith('/')) return true;
  const normalized = text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  if (CONFIRMATIONS.has(normalized)) return true;
  return meaningfulTerms(text).length < 4;
}

function localSearch(dir: string, query: string, subs: string[], limit: number, strict: boolean): Hit[] {
  const terms = meaningfulTerms(query).slice(0, 24);
  if (terms.length === 0) return [];
  const docs = subs.flatMap((sub) => listMarkdown(dir, sub)).flatMap((rel) => {
    let text: string;
    try {
      text = fs.readFileSync(path.join(dir, rel), 'utf8');
    } catch {
      return [];
    }
    const note = noteFromText(rel, text);
    const tf = new Map<string, number>();
    for (const w of words(text)) {
      const s = stem(w);
      tf.set(s, (tf.get(s) ?? 0) + 1);
    }
    const titleTerms = new Set(words(`${note.title} ${path.basename(rel, '.md').replace(/[-_]/g, ' ')}`).map(stem));
    return [{ rel, note, tf, titleTerms }];
  });
  const df = new Map<string, number>();
  for (const term of terms) df.set(term, docs.filter((d) => d.tf.has(term) || d.titleTerms.has(term)).length);
  const need = Math.min(4, Math.max(2, Math.ceil(terms.length * 0.25)));
  const hits: Hit[] = [];
  for (const doc of docs) {
    let score = 0;
    let matched = 0;
    let strong = false;
    for (const term of terms) {
      const count = doc.tf.get(term) ?? 0;
      const inTitle = doc.titleTerms.has(term);
      if (!count && !inTitle) continue;
      matched++;
      if (inTitle || count >= 2) strong = true;
      const idf = Math.log(1 + docs.length / (df.get(term) || 1));
      score += idf * ((inTitle ? 2 : 0) + (count ? 1 + Math.log(count) : 0));
    }
    if (matched === 0) continue;
    if (strict && (matched < need || !strong)) continue;
    hits.push({ rel: doc.rel, score: Math.round(score * 100) / 100, title: doc.note.title, snippet: doc.note.verdict });
  }
  return hits.sort((a, b) => b.score - a.score || a.rel.localeCompare(b.rel)).slice(0, limit);
}

// ---------- qmd ----------

export function parseQmdHits(stdout: string): Hit[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    return [];
  }
  const record = parsed as Record<string, unknown> | null;
  const list = Array.isArray(parsed)
    ? parsed
    : Array.isArray(record?.results)
      ? record.results
      : Array.isArray(record?.hits)
        ? record.hits
        : [];
  const hits: Hit[] = [];
  for (const raw of list as unknown[]) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const file = [item.file, item.path, item.filepath, item.displayPath, item.docid].find((v) => typeof v === 'string' && v) as
      | string
      | undefined;
    if (!file) continue;
    const score = typeof item.score === 'number' ? item.score : Number(item.score);
    const hit: Hit = { rel: file, score: Number.isFinite(score) ? score : 0 };
    if (typeof item.title === 'string') hit.title = item.title;
    if (typeof item.snippet === 'string') hit.snippet = item.snippet;
    hits.push(hit);
  }
  return hits;
}

// qmd reports `collection/path.md` or `qmd://collection/path.md?index=brain`; map it back to a file in the brain repo.
function resolveQmdPath(dir: string, file: string): string | undefined {
  const stripped = file.replace(/[?#].*$/, '');
  const clean = stripped.replace(/^qmd:\/\//, '').replace(/^\/+/, '');
  if (path.isAbsolute(stripped) && stripped.startsWith(dir + path.sep)) return path.relative(dir, stripped).split(path.sep).join('/');
  const candidates = [clean, clean.split('/').slice(1).join('/')];
  return candidates.find((c) => c && c.endsWith('.md') && fs.existsSync(path.join(dir, c)));
}

function qmdSearch(cfg: Config, mode: 'search' | 'query', query: string, limit: number, timeout: number): Hit[] | undefined {
  const res = run(cfg.qmdBin, ['--index', cfg.index, mode, query, '--json', '-n', String(limit)], { cwd: cfg.dir, timeout });
  if (res.missing || res.timedOut || res.status !== 0) return undefined;
  return parseQmdHits(res.stdout);
}

function qmdDetached(cfg: Config, args: string[]): boolean {
  const bin = findBin(cfg.qmdBin);
  if (!bin) return false;
  try {
    const child = spawn(bin, ['--index', cfg.index, ...args], { cwd: cfg.dir, detached: true, stdio: 'ignore' });
    child.on('error', () => {});
    child.unref();
    return true;
  } catch {
    return false;
  }
}

// ---------- hook ----------

type HookInput = { prompt: string; session: string };

function hookInput(flags: Flags): HookInput {
  let prompt = flag(flags, '--prompt');
  let session = flag(flags, '--session') ?? '';
  if (prompt === undefined && !process.stdin.isTTY) {
    const raw = readStdin().trim();
    if (raw) {
      try {
        const data = JSON.parse(raw) as Record<string, unknown>;
        if (data && typeof data === 'object') {
          if (typeof data.prompt === 'string') prompt = data.prompt;
          const sid = data.session_id ?? data.sessionId;
          if (!session && typeof sid === 'string') session = sid;
        }
      } catch {
        // Hooks must never block a prompt: ignore anything that is not JSON.
      }
    }
  }
  return { prompt: prompt ?? '', session };
}

function sessionStateFile(cfg: Config, session: string): string {
  return path.join(cfg.stateDir, `brain-session-${createHash('sha1').update(session).digest('hex').slice(0, 16)}.json`);
}

function loadInjected(cfg: Config, session: string): Set<string> {
  if (!session) return new Set();
  try {
    const data = JSON.parse(fs.readFileSync(sessionStateFile(cfg, session), 'utf8')) as { injected?: unknown };
    return new Set(Array.isArray(data.injected) ? data.injected.filter((v): v is string => typeof v === 'string') : []);
  } catch {
    return new Set();
  }
}

function saveInjected(cfg: Config, session: string, injected: Set<string>): void {
  if (!session) return;
  fs.mkdirSync(cfg.stateDir, { recursive: true, mode: 0o700 });
  // A shared tmpdir may hold a directory someone else planted under our name.
  const st = fs.lstatSync(cfg.stateDir);
  if (!st.isDirectory() || (process.getuid && st.uid !== process.getuid())) return;
  const file = sessionStateFile(cfg, session);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ session, updated_at: new Date().toISOString(), injected: [...injected].sort() }), {
    mode: 0o600,
  });
  fs.renameSync(tmp, file);
}

function pruneState(cfg: Config): void {
  try {
    const cutoff = Date.now() - STATE_TTL_MS;
    for (const name of fs.readdirSync(cfg.stateDir)) {
      if (!SESSION_FILE.test(name)) continue;
      const file = path.join(cfg.stateDir, name);
      if (fs.statSync(file).mtimeMs < cutoff) fs.rmSync(file, { force: true });
    }
  } catch {
    // Best effort.
  }
}

function hookCandidates(cfg: Config, prompt: string): Hit[] {
  const terms = meaningfulTerms(prompt);
  // qmd `search` ANDs every term, so a whole prompt rarely matches. Ask with the
  // three most specific (longest) terms and fall back to local OR-style scoring.
  const qmdQuery = [...terms].sort((a, b) => b.length - a.length).slice(0, 3).join(' ');
  const fromQmd = qmdSearch(cfg, 'search', qmdQuery, 5, HOOK_QMD_TIMEOUT_MS) ?? [];
  // On tiny corpora (<~5 docs) qmd 2.9 rounds BM25 scores to 0 even on exact matches.
  const applyScoreCutoff = fromQmd.some((h) => h.score > 0);
  const hits: Hit[] = [];
  for (const hit of fromQmd) {
    const rel = resolveQmdPath(cfg.dir, hit.rel);
    if (!rel || !NOTE_DIRS.some((d) => rel.startsWith(`${d}/`))) continue;
    if (applyScoreCutoff && hit.score < QMD_MIN_SCORE) continue;
    hits.push({ ...hit, rel });
  }
  if (hits.length > 0) return hits;
  return localSearch(cfg.dir, prompt, NOTE_DIRS, 8, true);
}

function cmdHookPrompt(argv: string[]): number {
  try {
    const flags = parseFlags(argv, ['--host', '--prompt', '--session', '--cwd'], []);
    const cfg = config();
    const input = hookInput(flags);
    if (isTrivialPrompt(input.prompt) || !fs.existsSync(cfg.dir)) return 0;
    pruneState(cfg);
    const injected = loadInjected(cfg, input.session);
    const now = today();
    const lines: string[] = [];
    const seen = new Set<string>();
    for (const hit of hookCandidates(cfg, input.prompt)) {
      if (lines.length >= MAX_POINTERS) break;
      if (seen.has(hit.rel) || injected.has(hit.rel)) continue;
      seen.add(hit.rel);
      const note = readNote(cfg.dir, hit.rel);
      if (!note || note.status === 'superseded') continue;
      const review = note.reviewAfter
        ? `review_after: ${note.reviewAfter}${isOverdue(note.reviewAfter, now) ? ' - STALE' : ''}`
        : 'review_after: none';
      const summary = note.verdict || oneLine(hit.snippet ?? '') || note.title;
      lines.push(`- ${note.title} (${note.rel}, ${review}): ${summary}`);
      injected.add(note.rel);
    }
    if (lines.length === 0) return 0;
    process.stdout.write(
      `[brain] Relevant notes (read only if directly relevant; verify claims if past review_after):\n${lines.join('\n')}\n`,
    );
    saveInjected(cfg, input.session, injected);
  } catch {
    // Never block a prompt.
  }
  return 0;
}

// ---------- lock ----------

type LockOwner = { pid?: unknown; host?: unknown; at?: unknown; token?: unknown };

// Inside the git dir so the lock never shows up as an untracked file in the brain checkout.
function lockPath(dir: string): string {
  const gd = gitDir(dir);
  return gd ? path.join(gd, 'brain.lock') : path.join(dir, '.brain.lock');
}

function readOwner(lockDir: string): LockOwner | undefined {
  try {
    const data = JSON.parse(fs.readFileSync(path.join(lockDir, 'owner.json'), 'utf8')) as unknown;
    return data && typeof data === 'object' ? (data as LockOwner) : undefined;
  } catch {
    return undefined;
  }
}

function acquireLock(dir: string): () => void {
  const lockDir = lockPath(dir);
  const token = randomBytes(16).toString('hex');
  const timeout = Number(process.env.BRAIN_LOCK_TIMEOUT_MS) || 30_000;
  const deadline = Date.now() + timeout;
  for (;;) {
    let created = false;
    try {
      fs.mkdirSync(lockDir);
      created = true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
    if (created) {
      try {
        const tmp = path.join(lockDir, `owner.${process.pid}.tmp`);
        fs.writeFileSync(tmp, JSON.stringify({ pid: process.pid, host: os.hostname(), at: new Date().toISOString(), token }));
        fs.renameSync(tmp, path.join(lockDir, 'owner.json'));
      } catch (error) {
        fs.rmSync(lockDir, { recursive: true, force: true });
        throw error;
      }
      let released = false;
      return () => {
        if (released) return;
        released = true;
        if (readOwner(lockDir)?.token === token) fs.rmSync(lockDir, { recursive: true, force: true });
      };
    }
    const seen = readOwner(lockDir);
    if (lockIsStale(lockDir, seen) && removeStaleLock(lockDir, seen)) continue;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${lockDir}`);
    sleep(50 + Math.floor(Math.random() * 100));
  }
}

function lockIsStale(lockDir: string, info: LockOwner | undefined): boolean {
  if (!info) {
    // Owner file not written yet (or unreadable): only stale once the directory is old.
    try {
      return Date.now() - fs.statSync(lockDir).mtimeMs > 10_000;
    } catch {
      return false;
    }
  }
  if (info.host === os.hostname() && typeof info.pid === 'number') {
    // A live owner keeps the lock regardless of age: a laptop that slept mid-sync is still mid-sync.
    try {
      process.kill(info.pid, 0);
      return false;
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === 'ESRCH';
    }
  }
  const age = Date.now() - Date.parse(typeof info.at === 'string' ? info.at : '');
  return !Number.isFinite(age) || age > LOCK_STALE_MS;
}

// Two waiters can both judge a lock stale; the gc mutex plus the token re-check stops the
// slower one from deleting a fresh lock that a third process took in between.
function removeStaleLock(lockDir: string, seen: LockOwner | undefined): boolean {
  const gc = `${lockDir}.gc`;
  try {
    fs.mkdirSync(gc);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') return false;
    try {
      if (Date.now() - fs.statSync(gc).mtimeMs > GC_STALE_MS) fs.rmSync(gc, { recursive: true, force: true });
    } catch {
      // Another cleaner finished first.
    }
    return false;
  }
  try {
    const current = readOwner(lockDir);
    if (current?.token !== seen?.token || !lockIsStale(lockDir, current)) return false;
    const grave = `${lockDir}.stale-${process.pid}-${randomBytes(3).toString('hex')}`;
    fs.renameSync(lockDir, grave);
    fs.rmSync(grave, { recursive: true, force: true });
    return true;
  } catch {
    return false;
  } finally {
    fs.rmSync(gc, { recursive: true, force: true });
  }
}

function withLock<T>(dir: string, fn: () => T): T {
  const release = acquireLock(dir);
  try {
    return fn();
  } finally {
    release();
  }
}

// ---------- git sync ----------

function gitDir(dir: string): string | undefined {
  const res = git(dir, ['rev-parse', '--git-dir']);
  return res.status === 0 && res.stdout.trim() ? path.resolve(dir, res.stdout.trim()) : undefined;
}

function requireRepo(dir: string): void {
  if (!gitDir(dir)) throw new Error(`${dir} is not a git repository`);
}

const GIT_OPERATIONS: Array<[string, string]> = [
  ['rebase-merge', 'a rebase'],
  ['rebase-apply', 'a rebase or am'],
  ['MERGE_HEAD', 'a merge'],
  ['CHERRY_PICK_HEAD', 'a cherry-pick'],
  ['REVERT_HEAD', 'a revert'],
];

function rebaseInProgress(dir: string): boolean {
  const gd = gitDir(dir);
  return Boolean(gd) && ['rebase-merge', 'rebase-apply'].some((name) => fs.existsSync(path.join(gd as string, name)));
}

// Refuse to touch git unless HEAD is a branch and no merge, rebase, or conflict is in flight; returns the branch.
function requireCleanGitState(dir: string): string {
  const head = git(dir, ['symbolic-ref', '--short', '-q', 'HEAD']);
  const branch = head.stdout.trim();
  if (head.status !== 0 || !branch) throw new Error(`${dir} is on a detached HEAD; check out a branch first`);
  const gd = gitDir(dir);
  if (!gd) throw new Error(`${dir} is not a git repository`);
  const op = GIT_OPERATIONS.find(([name]) => fs.existsSync(path.join(gd, name)));
  if (op) throw new Error(`${dir} has ${op[1]} in progress; finish or abort it first`);
  const unmerged = git(dir, ['ls-files', '-u']);
  if (unmerged.status !== 0) throw new Error(`git ls-files failed: ${firstLine(unmerged.stderr)}`);
  if (unmerged.stdout.trim()) throw new Error(`${dir} has unmerged files; resolve them first`);
  return branch;
}

function currentBranch(dir: string): string {
  return gitOut(dir, ['symbolic-ref', '--short', '-q', 'HEAD']);
}

function hasOrigin(dir: string): boolean {
  return git(dir, ['remote', 'get-url', 'origin']).status === 0;
}

function pullFastForward(dir: string, branch: string): { ok: boolean; error: string } {
  const res = git(dir, ['pull', '--ff-only', '--quiet', 'origin', branch]);
  if (res.status === 0) return { ok: true, error: '' };
  return { ok: false, error: oneLine(res.stderr || res.stdout, 300) || `git pull exited ${res.status}` };
}

function aheadCount(dir: string, branch: string): number | undefined {
  if (git(dir, ['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${branch}`]).status !== 0) return undefined;
  const out = gitOut(dir, ['rev-list', '--count', `refs/remotes/origin/${branch}..HEAD`]);
  return out ? Number(out) : undefined;
}

// Push HEAD; on rejection fetch and rebase local commits on top, up to three times.
// Callers run requireCleanGitState first, so any rebase in progress here is one this function started.
function pushWithRetry(dir: string, branch: string): { ok: boolean; reason: string } {
  let reason = 'push rejected';
  for (let attempt = 1; attempt <= 3; attempt++) {
    const push = git(dir, ['push', '--quiet', 'origin', `HEAD:refs/heads/${branch}`]);
    if (push.status === 0) {
      git(dir, ['fetch', '--quiet', 'origin', branch]);
      return { ok: true, reason: '' };
    }
    reason = firstLine(push.stderr) || 'push failed';
    const fetch = git(dir, ['fetch', '--quiet', 'origin', branch]);
    if (fetch.status !== 0) return { ok: false, reason: firstLine(fetch.stderr) || 'fetch failed' };
    // No autostash: a stash pop that conflicts leaves markers in files and still exits 0.
    const dirty = git(dir, ['status', '--porcelain', '--untracked-files=no']);
    if (dirty.status !== 0 || dirty.stdout.trim()) return { ok: false, reason: 'working tree has uncommitted tracked changes' };
    const rebase = git(dir, ['rebase', '--quiet', '--no-autostash', 'FETCH_HEAD']);
    if (rebase.status !== 0) {
      if (rebaseInProgress(dir)) git(dir, ['rebase', '--abort']);
      return { ok: false, reason: `rebase failed: ${firstLine(rebase.stderr || rebase.stdout)}` };
    }
  }
  return { ok: false, reason };
}

function firstLine(text: string): string {
  return text.trim().split(/\r?\n/)[0] ?? '';
}

// ---------- capture ----------

export function sanitizeSlug(slug: string): string {
  return slug
    .replace(/ł/g, 'l')
    .replace(/Ł/g, 'L')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_SLUG)
    .replace(/-+$/, '');
}

function yamlString(value: string): string {
  return /^[A-Za-z0-9_./:@ +-]+$/.test(value) && !/^[-:@ ]/.test(value) && !/: /.test(value) ? value : JSON.stringify(value);
}

function compactTimestamp(d: Date): string {
  return d.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
}

function cmdCapture(argv: string[]): number {
  const flags = parseFlags(argv, ['--slug', '--title', '--topic', '--source', '--file'], ['--stdin', '--no-push']);
  const cfg = config();
  const rawSlug = flag(flags, '--slug');
  if (!rawSlug) throw new UsageError('capture needs --slug');
  const slug = sanitizeSlug(rawSlug);
  if (!slug) throw new UsageError(`slug "${rawSlug}" has no usable characters`);
  const title = flag(flags, '--title') ?? '';
  const topic = flag(flags, '--topic') ?? '';
  const sources = flags.values.get('--source') ?? [];
  const file = flag(flags, '--file');
  if (file && flags.bools.has('--stdin')) throw new UsageError('use either --stdin or --file');
  let content: string;
  if (file) content = fs.readFileSync(file, 'utf8');
  else if (flags.bools.has('--stdin') || !process.stdin.isTTY) content = readStdin();
  else throw new UsageError('capture needs content via --stdin or --file');

  content = content.replace(/\r\n/g, '\n').replace(/^\n+|\s+$/g, '');
  if (!content.trim()) throw new Error('capture content is empty');
  for (const [label, value] of [['content', content], ['title', title], ['topic', topic], ['source', sources.join(' ')]]) {
    if (DASHES.test(value as string)) throw new Error(`${label} contains an em or en dash (U+2014/U+2013); use a plain hyphen`);
  }
  const lineCount = content.split('\n').length;
  if (lineCount > MAX_CAPTURE_LINES) {
    throw new Error(`capture has ${lineCount} lines (max ${MAX_CAPTURE_LINES}); distill it instead of dumping raw output`);
  }

  requireRepo(cfg.dir);
  const push = !flags.bools.has('--no-push');
  const result = withLock(cfg.dir, () => {
    const branch = requireCleanGitState(cfg.dir);
    const remote = push && hasOrigin(cfg.dir);
    if (remote) pullFastForward(cfg.dir, branch);

    const now = new Date();
    const day = now.toISOString().slice(0, 10);
    const dayDir = path.join(cfg.dir, 'inbox', day);
    fs.mkdirSync(dayDir, { recursive: true });
    const front = [
      '---',
      'type: capture',
      ...(title ? [`title: ${yamlString(title)}`] : []),
      `captured_at: ${now.toISOString().replace(/\.\d+Z$/, 'Z')}`,
      `topic: ${topic ? yamlString(topic) : '""'}`,
      ...(sources.length ? ['sources:', ...sources.map((s) => `  - ${yamlString(s)}`)] : ['sources: []']),
      'status: pending',
      '---',
      '',
    ];
    const heading = title && !content.startsWith('# ') ? [`# ${title}`, ''] : [];
    const doc = `${[...front, ...heading, content].join('\n')}\n`;

    let rel = '';
    for (let i = 0; i < 20 && !rel; i++) {
      const name = `${compactTimestamp(now)}-${randomBytes(2).toString('hex')}-${slug}.md`;
      try {
        fs.writeFileSync(path.join(dayDir, name), doc, { flag: 'wx' });
        rel = `inbox/${day}/${name}`;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      }
    }
    if (!rel) throw new Error('could not pick a unique inbox file name');

    try {
      gitOrThrow(cfg.dir, ['add', '--', rel]);
      gitOrThrow(cfg.dir, ['commit', '--quiet', '-m', `chore(inbox): capture ${slug}`, '--', rel]);
    } catch (error) {
      git(cfg.dir, ['reset', '--quiet', '--', rel]);
      fs.rmSync(path.join(cfg.dir, rel), { force: true });
      throw error;
    }
    let published = false;
    let reason = push ? 'no origin remote' : '--no-push';
    if (remote) {
      const pushed = pushWithRetry(cfg.dir, branch);
      published = pushed.ok;
      reason = pushed.reason;
    }
    const sha = gitOut(cfg.dir, ['log', '-1', '--format=%h', '--', rel]) || gitOut(cfg.dir, ['rev-parse', '--short', 'HEAD']);
    return { rel, sha, published, reason };
  });

  qmdDetached(cfg, ['update']);
  if (result.published) {
    process.stdout.write(`published ${result.rel} ${result.sha}\n`);
  } else {
    process.stdout.write(`queued ${result.rel} ${result.sha}\n`);
    process.stderr.write(`brain: not pushed (${result.reason}); commit kept locally, run \`brain sync\` later\n`);
  }
  return 0;
}

// ---------- index ----------

export function buildIndex(dir: string): string {
  const notes = NOTE_DIRS.flatMap((sub) => listMarkdown(dir, sub))
    .map((rel) => readNote(dir, rel))
    .filter((n): n is Note => Boolean(n));
  const byTitle = (a: Note, b: Note): number => {
    const ta = a.title.toLowerCase();
    const tb = b.title.toLowerCase();
    return ta < tb ? -1 : ta > tb ? 1 : a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0;
  };
  const line = (n: Note): string => {
    const tags = [
      ...(n.status !== 'active' && n.status !== 'superseded' ? [n.status] : []),
      ...(n.reviewAfter ? [`review_after: ${n.reviewAfter}`] : []),
    ];
    const meta = tags.length ? ` (${tags.join(', ')})` : '';
    return `- [${n.title}](${n.rel})${meta}${n.verdict ? `: ${n.verdict}` : ''}`;
  };
  const out = ['# Brain index', '', 'Generated by `brain index`. Do not edit by hand.', ''];
  const sections: Array<[string, Note[]]> = [
    ['Topics', notes.filter((n) => n.rel.startsWith('topics/') && n.status !== 'superseded')],
    ['Decisions', notes.filter((n) => n.rel.startsWith('decisions/') && n.status !== 'superseded')],
    ['Superseded', notes.filter((n) => n.status === 'superseded')],
  ];
  for (const [name, list] of sections) {
    out.push(`## ${name}`, '');
    out.push(...(list.length ? list.sort(byTitle).map((n) => (name === 'Superseded' ? line(n).replace(/^- /, '- SUPERSEDED: ') : line(n))) : ['_None._']));
    out.push('');
  }
  return `${out.join('\n').trimEnd()}\n`;
}

function indexDrifted(dir: string): { drifted: boolean; next: string } {
  const next = buildIndex(dir);
  let current = '';
  try {
    current = fs.readFileSync(path.join(dir, 'index.md'), 'utf8');
  } catch {
    // Missing index counts as drift.
  }
  return { drifted: current !== next, next };
}

function cmdIndex(argv: string[]): number {
  const flags = parseFlags(argv, [], ['--write', '--check']);
  const cfg = config();
  const { drifted, next } = indexDrifted(cfg.dir);
  if (flags.bools.has('--check')) {
    process.stdout.write(drifted ? 'index.md is out of date (run `brain index`)\n' : 'index.md is up to date\n');
    return drifted ? 1 : 0;
  }
  if (drifted) fs.writeFileSync(path.join(cfg.dir, 'index.md'), next);
  process.stdout.write(drifted ? 'index.md updated\n' : 'index.md is up to date\n');
  return 0;
}

// ---------- sync ----------

function cmdSync(argv: string[]): number {
  const flags = parseFlags(argv, [], ['--embed']);
  const cfg = config();
  requireRepo(cfg.dir);
  let exit = 0;
  withLock(cfg.dir, () => {
    const branch = requireCleanGitState(cfg.dir);
    const remote = hasOrigin(cfg.dir);
    let pullError = '';
    if (remote) {
      const pulled = pullFastForward(cfg.dir, branch);
      pullError = pulled.error;
      process.stdout.write(pulled.ok ? 'pull: ok\n' : `pull: failed (${pullError}); will rebase local commits on push\n`);
    } else {
      process.stdout.write('pull: no origin remote\n');
    }
    // Sync runs unattended every 10 minutes: never publish a triage draft that was not approved yet.
    const drafts = git(cfg.dir, ['status', '--porcelain', '--', ...NOTE_DIRS]);
    if (drafts.status !== 0) throw new Error(`git status failed: ${firstLine(drafts.stderr)}`);
    if (drafts.stdout.trim()) {
      process.stdout.write('index: skipped (uncommitted changes in topics/ or decisions/)\n');
    } else {
      const { drifted, next } = indexDrifted(cfg.dir);
      if (drifted) {
        fs.writeFileSync(path.join(cfg.dir, 'index.md'), next);
        gitOrThrow(cfg.dir, ['add', '--', 'index.md']);
        gitOrThrow(cfg.dir, ['commit', '--quiet', '-m', 'chore(index): regenerate index.md', '--', 'index.md']);
        process.stdout.write('index: regenerated and committed\n');
      } else {
        process.stdout.write('index: up to date\n');
      }
    }
    if (remote) {
      const ahead = aheadCount(cfg.dir, branch);
      let pushedOk = false;
      if (ahead === 0) {
        process.stdout.write('push: nothing to push\n');
      } else {
        const pushed = pushWithRetry(cfg.dir, branch);
        pushedOk = pushed.ok;
        process.stdout.write(pushed.ok ? `push: published ${gitOut(cfg.dir, ['rev-parse', '--short', 'HEAD'])}\n` : `push: queued (${pushed.reason})\n`);
        if (!pushed.ok) exit = 1;
      }
      // A successful push after a failed pull means the rebase brought us level with origin.
      if (pullError && !pushedOk) {
        process.stderr.write(`brain: pull failed: ${pullError}\n`);
        exit = 1;
      }
    }
  });
  if (!findBin(cfg.qmdBin)) {
    process.stdout.write('qmd: not installed, skipped update\n');
    return exit;
  }
  for (const step of flags.bools.has('--embed') ? ['update', 'embed'] : ['update']) {
    const res = run(cfg.qmdBin, ['--index', cfg.index, step], { cwd: cfg.dir, timeout: 30 * 60_000 });
    process.stdout.write(`qmd ${step}: ${res.status === 0 ? 'ok' : `failed (${firstLine(res.stderr) || res.status})`}\n`);
    if (res.status !== 0) exit = 1;
  }
  return exit;
}

// ---------- commit ----------

// Paths with uncommitted changes (including untracked files) under `subs`, from `git status -z`.
function changedPaths(dir: string, subs: string[]): string[] {
  const res = git(dir, ['status', '--porcelain', '-z', '--untracked-files=all', '--', ...subs]);
  if (res.status !== 0) throw new Error(`git status failed: ${firstLine(res.stderr)}`);
  const entries = res.stdout.split('\0');
  const paths: string[] = [];
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i] as string;
    if (entry.length < 4) continue;
    paths.push(entry.slice(3));
    // Renames and copies are followed by the source path.
    if (/^[RC]/.test(entry)) i++;
  }
  return paths;
}

function cmdCommit(argv: string[]): number {
  const flags = parseFlags(argv, ['-m', '--message'], []);
  if (flags.positional.length) throw new UsageError(`unexpected argument ${flags.positional[0]}`);
  const message = (flag(flags, '-m') ?? flag(flags, '--message') ?? '').trim();
  if (!message) throw new UsageError('commit needs -m "<conventional commit message>"');
  if (DASHES.test(message)) throw new Error('commit message contains an em or en dash (U+2014/U+2013); use a plain hyphen');
  const cfg = config();
  requireRepo(cfg.dir);
  const result = withLock(cfg.dir, () => {
    const branch = requireCleanGitState(cfg.dir);
    const dashed = changedPaths(cfg.dir, NOTE_DIRS).filter((rel) => {
      if (!rel.endsWith('.md')) return false;
      try {
        return DASHES.test(fs.readFileSync(path.join(cfg.dir, rel), 'utf8'));
      } catch {
        return false;
      }
    });
    if (dashed.length) throw new Error(`em or en dash (U+2014/U+2013) in ${dashed.join(', ')}; use a plain hyphen`);

    const remote = hasOrigin(cfg.dir);
    if (remote) pullFastForward(cfg.dir, branch);
    const { drifted, next } = indexDrifted(cfg.dir);
    if (drifted) fs.writeFileSync(path.join(cfg.dir, 'index.md'), next);
    // A pathspec git knows nothing about is a fatal error, so pass only paths that exist or are tracked.
    const paths = COMMIT_PATHS.filter((p) => fs.existsSync(path.join(cfg.dir, p)) || gitOut(cfg.dir, ['ls-files', '--', p]));
    if (paths.length === 0) return undefined;
    gitOrThrow(cfg.dir, ['add', '-A', '--', ...paths]);
    if (git(cfg.dir, ['diff', '--cached', '--quiet', '--', ...paths]).status === 0) return undefined;
    gitOrThrow(cfg.dir, ['commit', '--quiet', '-m', message, '--', ...paths]);
    const sha = gitOut(cfg.dir, ['rev-parse', '--short', 'HEAD']);
    if (!remote) return { sha, published: false, reason: 'no origin remote' };
    const pushed = pushWithRetry(cfg.dir, branch);
    return { sha: gitOut(cfg.dir, ['rev-parse', '--short', 'HEAD']) || sha, published: pushed.ok, reason: pushed.reason };
  });
  if (!result) {
    process.stdout.write('nothing to commit in topics/, decisions/, inbox/, or index.md\n');
    return 0;
  }
  qmdDetached(cfg, ['update']);
  if (result.published) {
    process.stdout.write(`published ${result.sha}\n`);
  } else {
    process.stdout.write(`queued ${result.sha}\n`);
    process.stderr.write(`brain: not pushed (${result.reason}); commit kept locally, run \`brain sync\` later\n`);
  }
  return 0;
}

// ---------- status ----------

function pendingInbox(dir: string): string[] {
  return listMarkdown(dir, 'inbox').filter((rel) => {
    try {
      const { data } = parseFrontmatter(fs.readFileSync(path.join(dir, rel), 'utf8'));
      return (fmString(data, 'status') || 'pending').toLowerCase() === 'pending';
    } catch {
      return false;
    }
  });
}

async function cmdStatus(argv: string[]): Promise<number> {
  parseFlags(argv, [], []);
  const cfg = config();
  const out: string[] = [`repo: ${cfg.dir}`];
  if (!fs.existsSync(cfg.dir)) {
    process.stdout.write(`${out[0]} (missing)\n`);
    return 1;
  }
  const isRepo = git(cfg.dir, ['rev-parse', '--git-dir']).status === 0;
  if (isRepo) {
    const branch = currentBranch(cfg.dir) || '(detached HEAD)';
    const local = gitOut(cfg.dir, ['rev-parse', '--short', 'HEAD']) || '(no commits)';
    const remoteRef = `refs/remotes/origin/${branch}`;
    const remote = gitOut(cfg.dir, ['rev-parse', '--short', '--verify', '--quiet', remoteRef]) || '(none)';
    const dirty = gitOut(cfg.dir, ['status', '--porcelain'])
      .split('\n')
      .filter((l) => l.trim()).length;
    const counts = remote !== '(none)' ? gitOut(cfg.dir, ['rev-list', '--left-right', '--count', `HEAD...${remoteRef}`]).split(/\s+/) : [];
    const sync = counts.length === 2 ? `ahead ${counts[0]}, behind ${counts[1]}` : 'no remote tracking ref';
    out.push(`branch: ${branch}`, `local: ${local}  origin/${branch}: ${remote}  (${sync}${dirty ? `, dirty: ${dirty} files` : ', clean'})`);
  } else {
    out.push('git: not a repository');
  }
  const topics = listMarkdown(cfg.dir, 'topics').length;
  const decisions = listMarkdown(cfg.dir, 'decisions').length;
  const inbox = pendingInbox(cfg.dir);
  out.push(`topics: ${topics}  decisions: ${decisions}  inbox pending: ${inbox.length}`);
  const now = today();
  const overdue = NOTE_DIRS.flatMap((sub) => listMarkdown(cfg.dir, sub))
    .map((rel) => readNote(cfg.dir, rel))
    .filter((n): n is Note => Boolean(n) && n?.status !== 'superseded' && isOverdue(n?.reviewAfter ?? '', now))
    .sort((a, b) => (a.reviewAfter < b.reviewAfter ? -1 : a.reviewAfter > b.reviewAfter ? 1 : a.rel < b.rel ? -1 : 1));
  if (overdue.length) {
    out.push(`overdue reviews: ${overdue.length}`, ...overdue.map((n) => `  - ${n.reviewAfter} ${n.rel} (${n.title})`));
  } else {
    out.push('overdue reviews: none');
  }
  if (findBin(cfg.qmdBin)) {
    const res = run(cfg.qmdBin, ['--index', cfg.index, 'status'], { cwd: cfg.dir, timeout: 10_000 });
    const lines = res.stdout
      .replace(/\x1b\[[0-9;]*m/g, '')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => /^(Total|Vectors|Pending|Orphaned):/.test(l));
    out.push(res.status === 0 ? `qmd (${cfg.index}): ${lines.join('; ') || 'ok'}` : `qmd (${cfg.index}): status failed (${firstLine(res.stderr)})`);
  } else {
    out.push('qmd: not installed');
  }
  try {
    const healthUrl = new URL('/health', cfg.qmdUrl).toString();
    let res = await fetch(healthUrl, { method: 'GET', signal: AbortSignal.timeout(1500) });
    if (res.status === 404) {
      await res.body?.cancel();
      res = await fetch(cfg.qmdUrl, { method: 'GET', signal: AbortSignal.timeout(1500) });
    }
    out.push(`daemon: ${cfg.qmdUrl} reachable (HTTP ${res.status})`);
    await res.body?.cancel();
  } catch {
    out.push(`daemon: ${cfg.qmdUrl} unreachable`);
  }
  process.stdout.write(`${out.join('\n')}\n`);
  return 0;
}

// ---------- search ----------

function cmdSearch(argv: string[]): number {
  const flags = parseFlags(argv, ['-n'], ['--hybrid']);
  const cfg = config();
  const query = flags.positional.join(' ').trim();
  if (!query) throw new UsageError('search needs a query');
  const limit = Number(flag(flags, '-n') ?? 5);
  if (!Number.isInteger(limit) || limit < 1) throw new UsageError('-n must be a positive integer');
  const mode = flags.bools.has('--hybrid') ? 'query' : 'search';
  const res = run(cfg.qmdBin, ['--index', cfg.index, mode, query, '-n', String(limit)], { cwd: cfg.dir, timeout: 5 * 60_000 });
  if (!res.missing && res.status === 0) {
    process.stdout.write(res.stdout);
    return 0;
  }
  process.stderr.write(`brain: qmd ${res.missing ? 'not installed' : 'failed'}, using local lexical search\n`);
  const hits = localSearch(cfg.dir, query, [...NOTE_DIRS, 'inbox'], limit, false);
  if (hits.length === 0) {
    process.stdout.write('No results found.\n');
    return 0;
  }
  for (const hit of hits) process.stdout.write(`${hit.score.toFixed(2)}  ${hit.rel}  ${hit.title ?? ''}\n`);
  return 0;
}

// ---------- main ----------

const USAGE = `usage: brain <command>

  hook prompt [--host claude|codex|pi] [--prompt <text>] [--session <id>] [--cwd <dir>]
  capture --slug <slug> [--title <t>] [--topic <t>] [--source <url>]... [--stdin | --file <path>] [--no-push]
  commit -m <conventional commit message>
  index [--write | --check]
  sync [--embed]
  status
  search <query> [--hybrid] [-n <count>]

env: BRAIN_DIR (~/brain), BRAIN_QMD_INDEX (brain), BRAIN_STATE_DIR ($TMPDIR/brain-hook-state-<uid>),
     BRAIN_QMD_BIN (qmd), BRAIN_QMD_URL (http://localhost:8181/mcp)
`;

async function main(argv: string[]): Promise<number> {
  const [cmd, ...rest] = argv;
  if (cmd === 'hook') {
    if (rest[0] !== 'prompt') {
      process.stderr.write('usage: brain hook prompt [...]\n');
      return 2;
    }
    return cmdHookPrompt(rest.slice(1));
  }
  try {
    switch (cmd) {
      case 'capture':
        return cmdCapture(rest);
      case 'commit':
        return cmdCommit(rest);
      case 'index':
        return cmdIndex(rest);
      case 'sync':
        return cmdSync(rest);
      case 'status':
        return await cmdStatus(rest);
      case 'search':
        return cmdSearch(rest);
      case undefined:
      case 'help':
      case '-h':
      case '--help':
        process.stdout.write(USAGE);
        return cmd === undefined ? 2 : 0;
      default:
        throw new UsageError(`unknown command ${cmd}`);
    }
  } catch (error) {
    process.stderr.write(`brain: ${(error as Error).message}\n`);
    if (error instanceof UsageError) {
      process.stderr.write(USAGE);
      return 2;
    }
    return 1;
  }
}

// import.meta.main only exists from Node 24.2.
function isEntrypoint(): boolean {
  if (typeof import.meta.main === 'boolean') return import.meta.main;
  try {
    return process.argv[1] ? fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)) : false;
  } catch {
    return false;
  }
}

if (isEntrypoint()) {
  process.exitCode = await main(process.argv.slice(2));
}
