import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { buildIndex, isTrivialPrompt, parseQmdHits, sanitizeSlug } from './cli.ts';

const CLI = fileURLToPath(new URL('./cli.ts', import.meta.url));
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'brain-test-'));
const GIT_CONFIG = path.join(ROOT, 'gitconfig');

type Result = { status: number | null; stdout: string; stderr: string };

function baseEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!key.startsWith('BRAIN_') && !key.startsWith('GIT_')) env[key] = value;
  }
  return {
    ...env,
    GIT_CONFIG_GLOBAL: GIT_CONFIG,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Brain Test',
    GIT_AUTHOR_EMAIL: 'brain@example.com',
    GIT_COMMITTER_NAME: 'Brain Test',
    GIT_COMMITTER_EMAIL: 'brain@example.com',
    BRAIN_QMD_BIN: path.join(ROOT, 'no-such-qmd'),
    BRAIN_QMD_URL: 'http://127.0.0.1:9/mcp',
    BRAIN_STATE_DIR: path.join(ROOT, 'state'),
    ...extra,
  };
}

function brain(args: string[], env: Record<string, string>, input?: string): Result {
  const res = spawnSync(process.execPath, [CLI, ...args], { env: baseEnv(env), input: input ?? '', encoding: 'utf8' });
  return { status: res.status, stdout: res.stdout, stderr: res.stderr };
}

function brainAsync(args: string[], env: Record<string, string>, input: string): Promise<Result> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [CLI, ...args], { env: baseEnv(env) });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('close', (status) => resolve({ status, stdout, stderr }));
    child.stdin.end(input);
  });
}

function git(cwd: string, ...args: string[]): string {
  const res = spawnSync('git', args, { cwd, env: baseEnv(), encoding: 'utf8' });
  assert.equal(res.status, 0, `git ${args.join(' ')}: ${res.stderr}`);
  return res.stdout.trim();
}

function write(dir: string, rel: string, text: string): void {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
  fs.writeFileSync(path.join(dir, rel), text);
}

function note(title: string, opts: { status?: string; review?: string; verdict: string; body?: string }): string {
  return [
    '---',
    `status: ${opts.status ?? 'active'}`,
    ...(opts.review ? [`review_after: ${opts.review}`] : []),
    '---',
    '',
    `# ${title}`,
    '',
    '## Current verdict',
    '',
    opts.verdict,
    '',
    '## Non-obvious findings',
    '',
    opts.body ?? '- nothing yet',
    '',
  ].join('\n');
}

let counter = 0;
function fixtureBrain(): string {
  const dir = path.join(ROOT, `brain-${++counter}`);
  write(dir, 'topics/webdriver-bidi.md', note('WebDriver BiDi driver', {
    review: '2999-01-01',
    verdict: 'BiDi driver is the default for Firefox; Chromium goes through the mapper.',
    body: '- Firefox activation and redirect quirks live in their own notes.\n- The BiDi driver retries nothing.',
  }));
  write(dir, 'topics/firefox-user-activation.md', note('Firefox user activation', {
    review: '2000-01-01',
    verdict: 'Firefox clears document activation on the next BiDi input action.',
    body: '- Seen with the WebDriver BiDi driver on Firefox 159.',
  }));
  write(dir, 'topics/bidi-redirects.md', note('BiDi redirect hops', {
    verdict: 'Firefox re-announces a redirect hop on auth resend.',
    body: '- WebDriver BiDi driver must dedupe hops by navigation id.',
  }));
  write(dir, 'decisions/bidi-firefox-default.md', note('Firefox defaults to the BiDi driver', {
    review: '2999-06-01',
    verdict: 'Ship the WebDriver BiDi driver as the Firefox default.',
    body: '- Decided after the activation and redirect work.',
  }));
  write(dir, 'topics/old-bidi-plan.md', note('Old WebDriver BiDi Firefox plan', {
    status: 'superseded',
    verdict: 'Superseded plan for the BiDi driver activation redirect handling on Firefox.',
  }));
  write(dir, 'topics/cooking.md', note('Sourdough bread', { verdict: 'Feed the starter twice a day.' }));
  fs.mkdirSync(path.join(dir, 'inbox'), { recursive: true });
  return dir;
}

function repoWithRemote(): { dir: string; bare: string } {
  const dir = fixtureBrain();
  const bare = path.join(ROOT, `remote-${counter}.git`);
  git(ROOT, 'init', '--quiet', '--bare', '--initial-branch=main', bare);
  git(dir, 'init', '--quiet', '--initial-branch=main');
  git(dir, 'add', '-A');
  git(dir, 'commit', '--quiet', '-m', 'seed');
  git(dir, 'remote', 'add', 'origin', bare);
  git(dir, 'push', '--quiet', '-u', 'origin', 'main');
  return { dir, bare };
}

function clone(bare: string): string {
  const dir = path.join(ROOT, `clone-${++counter}`);
  git(ROOT, 'clone', '--quiet', bare, dir);
  return dir;
}

function remoteFiles(bare: string): string[] {
  return git(bare, 'ls-tree', '-r', '--name-only', 'main').split('\n').filter((f) => f.startsWith('inbox/'));
}

const BIDI_PROMPT = 'How does the WebDriver BiDi driver handle Firefox user activation and redirect hops?';

before(() => fs.writeFileSync(GIT_CONFIG, ''));
after(() => fs.rmSync(ROOT, { recursive: true, force: true }));

describe('hook prompt', () => {
  test('skips trivial prompts', () => {
    const dir = fixtureBrain();
    for (const prompt of ['', 'yes', 'push it', 'Looks good!', '/review 123', 'fix the bidi typo']) {
      const res = brain(['hook', 'prompt', '--prompt', prompt], { BRAIN_DIR: dir });
      assert.equal(res.status, 0);
      assert.equal(res.stdout, '', `prompt ${JSON.stringify(prompt)} should be skipped`);
    }
    assert.equal(isTrivialPrompt('thanks'), true);
    assert.equal(isTrivialPrompt(BIDI_PROMPT), false);
  });

  test('prints at most 3 pointers, flags stale notes, and drops superseded ones', () => {
    const dir = fixtureBrain();
    const res = brain(['hook', 'prompt', '--host', 'claude', '--prompt', BIDI_PROMPT], { BRAIN_DIR: dir });
    assert.equal(res.status, 0);
    const lines = res.stdout.trimEnd().split('\n');
    assert.equal(lines[0], '[brain] Relevant notes (read only if directly relevant; verify claims if past review_after):');
    const pointers = lines.slice(1);
    assert.equal(pointers.length, 3);
    assert.ok(pointers.every((l) => l.startsWith('- ')));
    assert.ok(!res.stdout.includes('old-bidi-plan'));
    assert.ok(!res.stdout.includes('cooking'));
    const activation = pointers.find((l) => l.includes('topics/firefox-user-activation.md'));
    assert.equal(
      activation,
      '- Firefox user activation (topics/firefox-user-activation.md, review_after: 2000-01-01 - STALE): Firefox clears document activation on the next BiDi input action.',
    );
    assert.ok(!/[\u2013\u2014]/.test(res.stdout));
  });

  test('dedupes notes per session', () => {
    const dir = fixtureBrain();
    const stateDir = path.join(ROOT, `state-${counter}`);
    const env = { BRAIN_DIR: dir, BRAIN_STATE_DIR: stateDir };
    const input = JSON.stringify({ prompt: BIDI_PROMPT, session_id: 'session-a', cwd: dir });
    const first = brain(['hook', 'prompt'], env, input);
    const second = brain(['hook', 'prompt'], env, input);
    const third = brain(['hook', 'prompt'], env, input);
    const otherSession = brain(['hook', 'prompt', '--session', 'session-b', '--prompt', BIDI_PROMPT], env);
    const pointers = (r: Result): string[] => r.stdout.split('\n').filter((l) => l.startsWith('- '));
    assert.equal(pointers(first).length, 3);
    assert.equal(pointers(second).length, 1, 'only the fourth relevant note is new');
    assert.ok(!pointers(first).some((l) => pointers(second).includes(l)));
    assert.equal(third.stdout, '');
    assert.equal(pointers(otherSession).length, 3);
    const files = fs.readdirSync(stateDir);
    assert.equal(files.length, 2);
    assert.ok(files.every((f) => /^brain-session-[0-9a-f]{16}\.json$/.test(f)), files.join(', '));
    assert.equal(fs.statSync(stateDir).mode & 0o777, 0o700);
    assert.equal(fs.statSync(path.join(stateDir, files[0] ?? '')).mode & 0o777, 0o600);
  });

  test('prunes only its own expired session files', () => {
    const dir = fixtureBrain();
    const stateDir = path.join(ROOT, `state-prune-${counter}`);
    fs.mkdirSync(stateDir);
    const old = new Date(Date.now() - 48 * 60 * 60 * 1000);
    const expired = path.join(stateDir, 'brain-session-0123456789abcdef.json');
    const unrelated = path.join(stateDir, 'notes.txt');
    for (const file of [expired, unrelated]) {
      fs.writeFileSync(file, '{}');
      fs.utimesSync(file, old, old);
    }
    const res = brain(['hook', 'prompt', '--prompt', BIDI_PROMPT], { BRAIN_DIR: dir, BRAIN_STATE_DIR: stateDir });
    assert.equal(res.status, 0);
    assert.ok(!fs.existsSync(expired));
    assert.ok(fs.existsSync(unrelated));
  });

  test('exits 0 silently on invalid stdin', () => {
    const dir = fixtureBrain();
    for (const input of ['not json {', '', '[1,2]', '{"prompt": 42}']) {
      const res = brain(['hook', 'prompt', '--host', 'codex'], { BRAIN_DIR: dir }, input);
      assert.equal(res.status, 0);
      assert.equal(res.stdout, '');
      assert.equal(res.stderr, '');
    }
  });

  test('uses qmd hits when qmd answers and filters low scores and superseded notes', () => {
    const dir = fixtureBrain();
    const fake = path.join(ROOT, `fake-qmd-${counter}`);
    const results = {
      results: [
        { docid: '#a1', score: 0.91, file: 'brain/topics/old-bidi-plan.md', title: 'Old', snippet: 'x' },
        { docid: '#a2', score: 0.82, file: 'qmd://brain/topics/bidi-redirects.md', title: 'Redirects', snippet: 'y' },
        { docid: '#a3', score: 0.1, file: 'brain/topics/webdriver-bidi.md', title: 'Weak', snippet: 'z' },
        { docid: '#a4', score: 0.9, file: 'brain/inbox/2026-01-01/raw.md', title: 'Inbox', snippet: 'w' },
      ],
    };
    fs.writeFileSync(fake, `#!/bin/sh\ncat <<'EOF'\n${JSON.stringify(results)}\nEOF\n`, { mode: 0o755 });
    const res = brain(['hook', 'prompt', '--prompt', BIDI_PROMPT], { BRAIN_DIR: dir, BRAIN_QMD_BIN: fake });
    const pointers = res.stdout.split('\n').filter((l) => l.startsWith('- '));
    assert.deepEqual(pointers, [
      '- BiDi redirect hops (topics/bidi-redirects.md, review_after: none): Firefox re-announces a redirect hop on auth resend.',
    ]);
  });

  test('resolves qmd 2.9 query-string URIs and accepts zero-score tiny-corpus hits', () => {
    const dir = fixtureBrain();
    const fake = path.join(ROOT, `fake-qmd-zero-${counter}`);
    const results = [
      { docid: '#96772f', score: 0, file: 'qmd://topics/bidi-redirects.md?index=brain', title: 'Redirects', snippet: 'y' },
    ];
    fs.writeFileSync(fake, `#!/bin/sh\ncat <<'EOF'\n${JSON.stringify(results)}\nEOF\n`, { mode: 0o755 });
    const res = brain(['hook', 'prompt', '--prompt', BIDI_PROMPT], { BRAIN_DIR: dir, BRAIN_QMD_BIN: fake });
    const pointers = res.stdout.split('\n').filter((l) => l.startsWith('- '));
    assert.deepEqual(pointers, [
      '- BiDi redirect hops (topics/bidi-redirects.md, review_after: none): Firefox re-announces a redirect hop on auth resend.',
    ]);
  });

  test('parses array and wrapped qmd JSON shapes', () => {
    assert.deepEqual(parseQmdHits('[{"file":"c/a.md","score":0.5}]'), [{ rel: 'c/a.md', score: 0.5 }]);
    assert.deepEqual(parseQmdHits('{"results":[{"path":"b.md","score":"0.7","title":"B"}]}'), [{ rel: 'b.md', score: 0.7, title: 'B' }]);
    assert.deepEqual(parseQmdHits('No results found.'), []);
  });
});

describe('capture', () => {
  test('writes a unique inbox file, commits, and pushes it', () => {
    const { dir, bare } = repoWithRemote();
    const body = '## Current verdict\n\nUse the BiDi driver.\n';
    const args = ['capture', '--slug', 'BiDi Firefox!', '--title', 'BiDi on Firefox', '--topic', 'web', '--source', 'https://example.com/t/1', '--stdin'];
    const one = brain(args, { BRAIN_DIR: dir }, body);
    const two = brain(args, { BRAIN_DIR: dir }, body);
    assert.equal(one.status, 0, one.stderr);
    assert.equal(two.status, 0, two.stderr);
    const [state, rel, sha] = one.stdout.trim().split(' ');
    assert.equal(state, 'published');
    assert.match(rel ?? '', /^inbox\/\d{4}-\d{2}-\d{2}\/\d{8}T\d{6}Z-[0-9a-f]{4}-bidi-firefox\.md$/);
    assert.match(sha ?? '', /^[0-9a-f]{7,}$/);
    assert.notEqual(rel, two.stdout.trim().split(' ')[1]);
    const text = fs.readFileSync(path.join(dir, rel ?? ''), 'utf8');
    assert.match(text, /^---\ntype: capture\ntitle: BiDi on Firefox\ncaptured_at: \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z\ntopic: web\nsources:\n {2}- https:\/\/example\.com\/t\/1\nstatus: pending\n---\n\n# BiDi on Firefox\n\n## Current verdict\n/);
    assert.equal(git(dir, 'log', '-1', '--format=%s'), 'chore(inbox): capture bidi-firefox');
    assert.equal(git(dir, 'show', '--name-only', '--format=', 'HEAD~1'), rel);
    assert.equal(remoteFiles(bare).length, 2);
  });

  test('rejects dashes, empty content, and raw dumps without writing', () => {
    const { dir } = repoWithRemote();
    const cases: Array<[string[], string, RegExp]> = [
      [['--stdin'], 'verdict \u2014 bad', /em or en dash/],
      [['--stdin'], 'range 1\u20132', /em or en dash/],
      [['--stdin', '--title', 'a \u2014 b'], 'fine', /title contains/],
      [['--stdin'], '   \n\n', /empty/],
      [['--stdin'], Array.from({ length: 151 }, (_, i) => `line ${i}`).join('\n'), /151 lines/],
    ];
    for (const [extra, input, error] of cases) {
      const res = brain(['capture', '--slug', 'x', ...extra], { BRAIN_DIR: dir }, input);
      assert.equal(res.status, 1);
      assert.match(res.stderr, error);
    }
    assert.equal(brain(['capture', '--slug', '!!!', '--stdin'], { BRAIN_DIR: dir }, 'ok').status, 2);
    assert.deepEqual(fs.readdirSync(path.join(dir, 'inbox')), []);
    assert.equal(sanitizeSlug('  Żółw / BiDi  '), 'zolw-bidi');
  });

  test('handles concurrent captures and a remote that moved ahead', async () => {
    const { dir, bare } = repoWithRemote();
    const other = clone(bare);
    const queued = brain(['capture', '--slug', 'offline-note', '--no-push', '--stdin'], { BRAIN_DIR: other }, 'queued earlier');
    assert.match(queued.stdout, /^queued inbox\//);
    const results = await Promise.all([
      brainAsync(['capture', '--slug', 'a', '--stdin'], { BRAIN_DIR: dir }, 'first'),
      brainAsync(['capture', '--slug', 'b', '--stdin'], { BRAIN_DIR: dir }, 'second'),
      brainAsync(['capture', '--slug', 'c', '--stdin'], { BRAIN_DIR: other }, 'third'),
      brainAsync(['capture', '--slug', 'd', '--stdin'], { BRAIN_DIR: other }, 'fourth'),
    ]);
    for (const res of results) {
      assert.equal(res.status, 0, res.stderr);
      assert.match(res.stdout, /^published inbox\//);
    }
    const files = remoteFiles(bare).map((f) => f.replace(/^.*Z-[0-9a-f]{4}-/, ''));
    assert.deepEqual(files.sort(), ['a.md', 'b.md', 'c.md', 'd.md', 'offline-note.md']);
    assert.ok(!fs.existsSync(path.join(dir, '.git', 'brain.lock')));
    assert.equal(git(dir, 'status', '--porcelain'), '');
  });

  test('queues the commit when the remote is unreachable', () => {
    const { dir } = repoWithRemote();
    git(dir, 'remote', 'set-url', 'origin', path.join(ROOT, 'gone.git'));
    const res = brain(['capture', '--slug', 'offline', '--stdin'], { BRAIN_DIR: dir }, 'still saved');
    assert.equal(res.status, 0, res.stderr);
    const [state, rel] = res.stdout.trim().split(' ');
    assert.equal(state, 'queued');
    assert.match(res.stderr, /commit kept locally/);
    assert.equal(git(dir, 'log', '-1', '--format=%s'), 'chore(inbox): capture offline');
    assert.ok(fs.existsSync(path.join(dir, rel ?? '')));
  });

  test('recovers a stale lock left by a dead process but waits on a live one', () => {
    const { dir } = repoWithRemote();
    const lockOwner = path.join('.git', 'brain.lock', 'owner.json');
    write(dir, lockOwner, JSON.stringify({ pid: 999_999, host: os.hostname(), at: new Date().toISOString(), token: 'dead' }));
    const res = brain(['capture', '--slug', 'after-crash', '--stdin'], { BRAIN_DIR: dir, BRAIN_LOCK_TIMEOUT_MS: '2000' }, 'ok');
    assert.equal(res.status, 0, res.stderr);
    assert.ok(!fs.existsSync(path.join(dir, '.git', 'brain.lock')));

    // An hour-old lock whose owner is still running (a laptop that slept) is not stale.
    const old = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    write(dir, lockOwner, JSON.stringify({ pid: process.pid, host: os.hostname(), at: old, token: 'alive' }));
    const blocked = brain(['capture', '--slug', 'blocked', '--stdin'], { BRAIN_DIR: dir, BRAIN_LOCK_TIMEOUT_MS: '300' }, 'ok');
    assert.equal(blocked.status, 1);
    assert.match(blocked.stderr, /timed out waiting for .*brain\.lock/);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, lockOwner), 'utf8')).token, 'alive');
  });

  test('truncates long slugs to fit the 72-char subject hook and cleans up when the commit fails', () => {
    const { dir } = repoWithRemote();
    const hook = path.join(dir, '.git', 'hooks', 'commit-msg');
    write(dir, '.git/hooks/commit-msg', '#!/bin/sh\n[ "$(head -n1 "$1" | wc -m | tr -d " ")" -le 73 ] || { echo "subject too long" >&2; exit 1; }\n');
    fs.chmodSync(hook, 0o755);
    const longSlug = 'a very long capture slug that keeps going well past fifty characters for sure';
    assert.ok(sanitizeSlug(longSlug).length <= 48);
    const res = brain(['capture', '--slug', longSlug, '--stdin'], { BRAIN_DIR: dir }, 'long slug');
    assert.equal(res.status, 0, res.stderr);
    const subject = git(dir, 'log', '-1', '--format=%s');
    assert.equal(subject, `chore(inbox): capture ${sanitizeSlug(longSlug)}`);
    assert.ok(subject.length <= 72);

    write(dir, '.git/hooks/commit-msg', '#!/bin/sh\necho "rejected by hook" >&2\nexit 1\n');
    const head = git(dir, 'rev-parse', 'HEAD');
    const failed = brain(['capture', '--slug', 'rejected', '--stdin'], { BRAIN_DIR: dir }, 'never lands');
    assert.equal(failed.status, 1);
    assert.match(failed.stderr, /rejected by hook/);
    assert.equal(git(dir, 'rev-parse', 'HEAD'), head);
    assert.equal(git(dir, 'status', '--porcelain'), '');
  });

  test('refuses to run on a detached HEAD or during a rebase', () => {
    const { dir } = repoWithRemote();
    git(dir, 'checkout', '--quiet', '--detach');
    const detached = brain(['capture', '--slug', 'detached', '--stdin'], { BRAIN_DIR: dir }, 'x');
    assert.equal(detached.status, 1);
    assert.match(detached.stderr, /detached HEAD/);
    git(dir, 'checkout', '--quiet', 'main');

    fs.mkdirSync(path.join(dir, '.git', 'rebase-merge'));
    for (const args of [['sync'], ['commit', '-m', 'docs(brain): x'], ['capture', '--slug', 'mid-rebase', '--stdin']]) {
      const res = brain(args, { BRAIN_DIR: dir }, 'x');
      assert.equal(res.status, 1, args.join(' '));
      assert.match(res.stderr, /rebase in progress/);
    }
    assert.equal(git(dir, 'status', '--porcelain', '--untracked-files=all'), '');
  });
});

describe('index', () => {
  test('is deterministic and --check detects drift', () => {
    const dir = fixtureBrain();
    assert.equal(brain(['index', '--check'], { BRAIN_DIR: dir }).status, 1);
    assert.equal(brain(['index'], { BRAIN_DIR: dir }).stdout, 'index.md updated\n');
    const first = fs.readFileSync(path.join(dir, 'index.md'), 'utf8');
    assert.equal(first, buildIndex(dir));
    assert.equal(brain(['index', '--write'], { BRAIN_DIR: dir }).stdout, 'index.md is up to date\n');
    assert.equal(brain(['index', '--check'], { BRAIN_DIR: dir }).status, 0);
    assert.match(first, /## Topics\n\n- \[BiDi redirect hops\]\(topics\/bidi-redirects\.md\): Firefox re-announces/);
    assert.match(first, /## Superseded\n\n- SUPERSEDED: \[Old WebDriver BiDi Firefox plan\]/);
    assert.ok(first.indexOf('Firefox user activation') < first.indexOf('## Decisions'));
    write(dir, 'decisions/new.md', note('New decision', { verdict: 'Do it.' }));
    assert.equal(brain(['index', '--check'], { BRAIN_DIR: dir }).status, 1);
  });

  test('takes the verdict from a ## Decision section and its first bullet', () => {
    const dir = path.join(ROOT, `decision-${++counter}`);
    write(dir, 'decisions/shared-brain.md', [
      '---',
      'status: active',
      '---',
      '',
      '# Shared brain',
      '',
      '## Decision',
      '',
      'One shared brain for every agent:',
      '',
      '- Private Git repo with plain Markdown.',
      '- qmd as the search layer.',
      '',
      '## Rejected',
      '',
      '- Hosted memory DBs.',
      '',
    ].join('\n'));
    assert.match(
      buildIndex(dir),
      /- \[Shared brain\]\(decisions\/shared-brain\.md\): One shared brain for every agent: Private Git repo with plain Markdown\.\n/,
    );
  });
});

describe('status and sync', () => {
  test('status reports overdue reviews and pending inbox items', () => {
    const { dir } = repoWithRemote();
    brain(['capture', '--slug', 'pending-one', '--no-push', '--stdin'], { BRAIN_DIR: dir }, 'pending');
    write(dir, 'inbox/2026-01-01/done.md', '---\nstatus: merged\n---\nold\n');
    const res = brain(['status'], { BRAIN_DIR: dir });
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /branch: main/);
    assert.match(res.stdout, /ahead 1, behind 0/);
    assert.match(res.stdout, /topics: 5 {2}decisions: 1 {2}inbox pending: 1/);
    assert.match(res.stdout, /overdue reviews: 1\n {2}- 2000-01-01 topics\/firefox-user-activation\.md \(Firefox user activation\)/);
    assert.match(res.stdout, /qmd: not installed/);
    assert.match(res.stdout, /daemon: http:\/\/127\.0\.0\.1:9\/mcp unreachable/);
  });

  test('sync pushes queued commits and commits a drifted index', () => {
    const { dir, bare } = repoWithRemote();
    brain(['capture', '--slug', 'later', '--no-push', '--stdin'], { BRAIN_DIR: dir }, 'queued');
    const res = brain(['sync'], { BRAIN_DIR: dir });
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /index: regenerated and committed/);
    assert.match(res.stdout, /push: published/);
    assert.equal(git(bare, 'log', '-1', '--format=%s', 'main'), 'chore(index): regenerate index.md');
    assert.equal(remoteFiles(bare).length, 1);
    assert.match(brain(['sync'], { BRAIN_DIR: dir }).stdout, /index: up to date\npush: nothing to push/);
  });

  test('sync never commits the index while topics/ has uncommitted edits', () => {
    const { dir, bare } = repoWithRemote();
    write(dir, 'topics/cooking.md', note('Sourdough bread', { verdict: 'Draft verdict awaiting approval.' }));
    const res = brain(['sync'], { BRAIN_DIR: dir });
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /index: skipped \(uncommitted changes in topics\/ or decisions\/\)/);
    assert.ok(!fs.existsSync(path.join(dir, 'index.md')));
    assert.equal(git(bare, 'log', '-1', '--format=%s', 'main'), 'seed');
  });

  test('sync exits 1 with the git error when pull fails and nothing was pushed', () => {
    const { dir } = repoWithRemote();
    assert.equal(brain(['sync'], { BRAIN_DIR: dir }).status, 0);
    git(dir, 'remote', 'set-url', 'origin', path.join(ROOT, 'gone.git'));
    const res = brain(['sync'], { BRAIN_DIR: dir });
    assert.equal(res.status, 1);
    assert.match(res.stdout, /pull: failed \(.*gone\.git/);
    assert.match(res.stdout, /push: nothing to push/);
    assert.match(res.stderr, /brain: pull failed: .*gone\.git/);
  });

  test('commit regenerates the index, commits only brain paths, and pushes', () => {
    const { dir, bare } = repoWithRemote();
    brain(['capture', '--slug', 'merged-later', '--no-push', '--stdin'], { BRAIN_DIR: dir }, 'to be merged');
    const inboxFile = git(dir, 'ls-files', 'inbox');
    write(dir, 'topics/cooking.md', note('Sourdough bread', { verdict: 'Feed the starter once a day.' }));
    write(dir, 'decisions/new-oven.md', note('Buy a steam oven', { verdict: 'Steam ovens bake better crusts.' }));
    fs.rmSync(path.join(dir, inboxFile));
    write(dir, 'scratch.txt', 'not part of the brain');

    assert.equal(brain(['commit'], { BRAIN_DIR: dir }).status, 2);
    assert.match(brain(['commit', '-m', 'docs(brain): a \u2014 b'], { BRAIN_DIR: dir }).stderr, /em or en dash/);
    write(dir, 'decisions/dashed.md', note('Dashed', { verdict: 'bad \u2013 range' }));
    const dashed = brain(['commit', '-m', 'docs(brain): triage'], { BRAIN_DIR: dir });
    assert.equal(dashed.status, 1);
    assert.match(dashed.stderr, /decisions\/dashed\.md/);
    fs.rmSync(path.join(dir, 'decisions', 'dashed.md'));

    const res = brain(['commit', '-m', 'docs(brain): triage inbox'], { BRAIN_DIR: dir });
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /^published [0-9a-f]{7,}\n$/);
    assert.equal(git(bare, 'log', '-1', '--format=%s', 'main'), 'docs(brain): triage inbox');
    assert.equal(git(bare, 'rev-parse', 'main'), git(dir, 'rev-parse', 'HEAD'));
    const changed = git(dir, 'show', '--name-status', '--format=', 'HEAD').split('\n').sort();
    assert.deepEqual(changed, [`D\t${inboxFile}`, 'A\tdecisions/new-oven.md', 'A\tindex.md', 'M\ttopics/cooking.md'].sort());
    assert.match(fs.readFileSync(path.join(dir, 'index.md'), 'utf8'), /Buy a steam oven\]\(decisions\/new-oven\.md\): Steam ovens/);
    assert.equal(git(dir, 'status', '--porcelain'), '?? scratch.txt');
    assert.equal(brain(['commit', '-m', 'docs(brain): again'], { BRAIN_DIR: dir }).stdout, 'nothing to commit in topics/, decisions/, inbox/, or index.md\n');
  });

  test('search falls back to local lexical search without qmd', () => {
    const dir = fixtureBrain();
    const res = brain(['search', 'sourdough', 'starter', '-n', '2'], { BRAIN_DIR: dir });
    assert.equal(res.status, 0);
    assert.match(res.stdout, /topics\/cooking\.md {2}Sourdough bread/);
    assert.match(res.stderr, /using local lexical search/);
  });
});
