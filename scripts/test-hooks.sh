#!/usr/bin/env bash
# Exercises the global git hooks and the Claude Code package-manager hook in a scratch repo.
set -uo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
git_hooks="$root/.config/git/hooks"
claude_hooks="$root/.claude/hooks"
em=$'\xe2\x80\x94'
failures=0

check() {
  local want=$1 name=$2
  shift 2
  "$@" >/dev/null 2>&1
  local got=$?
  if { [ "$want" = pass ] && [ $got -eq 0 ]; } || { [ "$want" = fail ] && [ $got -ne 0 ]; }; then
    printf 'ok    %s\n' "$name"
  else
    printf 'FAIL  %s (exit %s)\n' "$name" "$got"
    failures=$((failures + 1))
  fi
}

msg() { printf '%s\n' "$1" >"$tmp/msg" && "$git_hooks/commit-msg" "$tmp/msg"; }
push() { printf 'refs/heads/x %s refs/heads/%s 0000000000000000000000000000000000000000\n' "$(git rev-parse HEAD)" "$1" | "$git_hooks/pre-push" origin url; }
claude() { printf '%s' "$2" | "$claude_hooks/$1"; }

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cd "$tmp" || exit 1
git init -q -b main repo && cd repo || exit 1
git config user.email t@t && git config user.name t && git config commit.gpgsign false
# Isolate scratch repo from host core.hooksPath so fixture setup does not trigger global hooks.
git config core.hooksPath /dev/null
git commit -q --allow-empty -m init

echo '== commit-msg'
check pass 'conventional subject' msg 'feat(git): add hooks'
check pass 'breaking change' msg 'fix!: drop node 18'
check pass 'merge commit' msg "Merge branch 'x'"
check pass 'fixup commit' msg 'fixup! feat: x'
check fail 'no type' msg 'add hooks'
check fail 'unknown type' msg 'feature: add hooks'
check fail 'subject over 72 chars' msg "feat: $(printf 'a%.0s' {1..70})"
check fail 'em dash in body' msg "$(printf 'feat: x\n\nwhy %s because' "$em")"
check pass 'comment lines ignored' msg "$(printf 'feat: x\n# %s comment' "$em")"

echo '== pre-commit'
printf 'plain - hyphen\n' >ok.md && git add ok.md
check pass 'hyphen only' "$git_hooks/pre-commit"
printf 'bad %s dash\n' "$em" >bad.md && git add bad.md
check fail 'em dash added' "$git_hooks/pre-commit"
printf 'bad.md linguist-vendored\n' >.gitattributes
check fail 'unstaged .gitattributes cannot bypass pre-commit' "$git_hooks/pre-commit"
git add .gitattributes
check pass 'vendored file skipped' "$git_hooks/pre-commit"
git commit -q --no-verify -m 'chore: seed'
printf 'bad %s dash\nnew line\n' "$em" >bad.md && printf '' >.gitattributes && git add -A
check pass 'existing dash untouched' "$git_hooks/pre-commit"

echo '== pre-push'
check pass 'no repo hook' push feature
printf '#!/bin/sh\nexit 1\n' >.git/hooks/pre-push && chmod +x .git/hooks/pre-push
check fail 'repo hook decides' push feature
rm .git/hooks/pre-push

echo '== claude package-manager'
mkdir -p pnpm-app/sub npm-app && touch pnpm-app/pnpm-lock.yaml npm-app/package-lock.json
check fail 'npm install in pnpm project' claude package-manager.mjs "{\"cwd\":\"$PWD/pnpm-app\",\"tool_input\":{\"command\":\"npm install\"}}"
check fail 'nested dir, env prefix' claude package-manager.mjs "{\"cwd\":\"$PWD/pnpm-app/sub\",\"tool_input\":{\"command\":\"CI=1 yarn add x\"}}"
check fail 'env wrapper before npm' claude package-manager.mjs "{\"cwd\":\"$PWD/pnpm-app\",\"tool_input\":{\"command\":\"env CI=1 npm install\"}}"
check fail 'subshell cd then npm' claude package-manager.mjs "{\"cwd\":\"$PWD\",\"tool_input\":{\"command\":\"(cd pnpm-app && npm install)\"}}"
check pass 'subshell cd restores outer cwd' claude package-manager.mjs "{\"cwd\":\"$PWD/pnpm-app\",\"tool_input\":{\"command\":\"(cd ../npm-app && npm ci) && pnpm install\"}}"
check fail 'subshell cd restores outer cwd (wrong outer pm)' claude package-manager.mjs "{\"cwd\":\"$PWD/pnpm-app\",\"tool_input\":{\"command\":\"(cd ../npm-app && npm ci) && npm install\"}}"
check fail 'cd then npm run' claude package-manager.mjs "{\"cwd\":\"$PWD\",\"tool_input\":{\"command\":\"cd pnpm-app && npm run build\"}}"
check fail 'npm -w value flag before install' claude package-manager.mjs "{\"cwd\":\"$PWD/pnpm-app\",\"tool_input\":{\"command\":\"npm -w app install zod\"}}"
check fail 'pnpm -w boolean flag before install' claude package-manager.mjs "{\"cwd\":\"$PWD/npm-app\",\"tool_input\":{\"command\":\"pnpm -w install\"}}"
check fail 'pnpm --filter before add' claude package-manager.mjs "{\"cwd\":\"$PWD/npm-app\",\"tool_input\":{\"command\":\"pnpm --filter app add zod\"}}"
check pass 'pnpm -C targeting pnpm-app from npm-app' claude package-manager.mjs "{\"cwd\":\"$PWD/npm-app\",\"tool_input\":{\"command\":\"pnpm -C ../pnpm-app install\"}}"
check fail 'pnpm -C targeting npm-app from pnpm-app' claude package-manager.mjs "{\"cwd\":\"$PWD/pnpm-app\",\"tool_input\":{\"command\":\"pnpm -C ../npm-app install\"}}"
check pass 'npm --prefix targeting npm-app from pnpm-app' claude package-manager.mjs "{\"cwd\":\"$PWD/pnpm-app\",\"tool_input\":{\"command\":\"npm --prefix ../npm-app install\"}}"
check pass 'semicolon inside quoted commit msg' claude package-manager.mjs "{\"cwd\":\"$PWD/pnpm-app\",\"tool_input\":{\"command\":\"git commit -m 'docs: say yarn; npm install zod'\"}}"
check pass 'pnpm install' claude package-manager.mjs "{\"cwd\":\"$PWD/pnpm-app\",\"tool_input\":{\"command\":\"pnpm install\"}}"
check pass 'npm view' claude package-manager.mjs "{\"cwd\":\"$PWD/pnpm-app\",\"tool_input\":{\"command\":\"npm view react version\"}}"
check pass 'global install' claude package-manager.mjs "{\"cwd\":\"$PWD/pnpm-app\",\"tool_input\":{\"command\":\"npm i -g skills\"}}"
check pass 'no lockfile' claude package-manager.mjs "{\"cwd\":\"$PWD\",\"tool_input\":{\"command\":\"npm install\"}}"

echo
[ $failures -eq 0 ] && echo 'all hook checks passed' || echo "$failures hook check(s) failed"
exit $((failures > 0))
