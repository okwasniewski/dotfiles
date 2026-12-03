#!/usr/bin/env node
// Prepares /tmp/pr-walkthrough-<n>/ for a review: PR data, a checkout at the PR
// head, and the merge base. Usage: init.mjs <pr-url> [--clone <local-clone>]
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [url, ...rest] = process.argv.slice(2);
const match = url?.match(/github\.com\/([^/]+)\/([^/]+)\/pull\/(\d+)/);
if (!match) {
  console.error('usage: init.mjs https://github.com/<owner>/<repo>/pull/<n> [--clone <path>]');
  process.exit(2);
}
const [, owner, repo, number] = match;
const cloneFlag = rest.indexOf('--clone');
const localClone = cloneFlag >= 0 ? rest[cloneFlag + 1] : null;

const dir = `/tmp/pr-walkthrough-${number}`;
const checkout = join(dir, 'repo');
// The directory is keyed by PR number alone, so another repo's PR with the same number would be overwritten.
if (existsSync(join(dir, 'meta.json'))) {
  const existing = JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8'));
  if (existing.owner !== owner || existing.repo !== repo) {
    console.error(`${dir} holds ${existing.owner}/${existing.repo}#${number}. Remove it before reviewing ${owner}/${repo}#${number}.`);
    process.exit(1);
  }
}
mkdirSync(join(dir, 'logs'), { recursive: true });

const run = (cmd, args, opts = {}) =>
  execFileSync(cmd, args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, ...opts });
const git = (cwd, ...args) => run('git', ['-C', cwd, ...args]).trim();

const slug = `${owner}/${repo}`;
const pr = JSON.parse(
  run('gh', [
    'pr', 'view', number, '-R', slug, '--json',
    'number,title,body,author,state,isDraft,additions,deletions,changedFiles,baseRefName,headRefName,headRefOid,commits,reviews,comments,statusCheckRollup,closingIssuesReferences,labels,url',
  ]),
);
writeFileSync(join(dir, 'pr.json'), JSON.stringify(pr, null, 2));

const threads = run('gh', [
  'api', `repos/${slug}/pulls/${number}/comments`, '--paginate',
  '--jq', '.[] | {user: .user.login, path, line, body, in_reply_to_id}',
]);
writeFileSync(join(dir, 'review-comments.jsonl'), threads);

const headRef = `refs/pr-walkthrough/${number}/head`;
const baseRef = `refs/pr-walkthrough/${number}/base`;
const refspecs = [`+pull/${number}/head:${headRef}`, `+${pr.baseRefName}:${baseRef}`];

if (localClone) {
  git(localClone, 'fetch', '--quiet', 'origin', ...refspecs);
  if (existsSync(checkout)) git(checkout, 'checkout', '--quiet', '--detach', headRef);
  else git(localClone, 'worktree', 'add', '--quiet', '--detach', checkout, headRef);
} else {
  if (!existsSync(checkout)) {
    run('gh', ['repo', 'clone', slug, checkout, '--', '--filter=blob:none', '--quiet']);
  }
  git(checkout, 'fetch', '--quiet', 'origin', ...refspecs);
  git(checkout, 'checkout', '--quiet', '--detach', headRef);
}

const head = git(checkout, 'rev-parse', 'HEAD');
const base = git(checkout, 'merge-base', headRef, baseRef);
writeFileSync(
  join(dir, 'meta.json'),
  JSON.stringify({ owner, repo, number: Number(number), head, base, checkout, localClone }, null, 2),
);
writeFileSync(join(dir, 'files.txt'), git(checkout, 'diff', '--stat=200', '--stat-count=500', base, head));
writeFileSync(join(dir, 'full.diff'), run('git', ['-C', checkout, 'diff', base, head]));

const checks = (pr.statusCheckRollup ?? []).reduce((acc, c) => {
  const state = c.conclusion || c.state || c.status || 'UNKNOWN';
  acc[state] = (acc[state] ?? 0) + 1;
  return acc;
}, {});

console.log(`dir       ${dir}`);
console.log(`checkout  ${checkout}`);
console.log(`head      ${head}${head === pr.headRefOid ? '' : `  (GitHub reports ${pr.headRefOid})`}`);
console.log(`base      ${base}  (merge base with ${pr.baseRefName})`);
console.log(`size      +${pr.additions} -${pr.deletions} in ${pr.changedFiles} files, ${pr.commits.length} commits`);
console.log(`checks    ${JSON.stringify(checks)}`);
console.log(`read      pr.json, review-comments.jsonl, files.txt, full.diff`);
