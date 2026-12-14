#!/usr/bin/env node
// Claude Code PreToolUse(Bash): block npm/yarn/pnpm/bun when the project's lockfile belongs to another manager.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const LOCKFILES = {
  "package-lock.json": "npm",
  "yarn.lock": "yarn",
  "pnpm-lock.yaml": "pnpm",
  "bun.lock": "bun",
  "bun.lockb": "bun",
};
const PROJECT_SUBCOMMANDS = new Set(
  "install i ci add remove rm uninstall un update up upgrade run run-script exec dlx x link".split(" "),
);
const DIR_FLAGS = {
  npm: new Set(["-C", "--prefix"]),
  pnpm: new Set(["-C", "--dir"]),
  yarn: new Set(["--cwd"]),
  bun: new Set(["--cwd"]),
};
const VALUE_FLAGS = {
  npm: new Set(["-w", "--workspace", "-C", "--prefix", "--loglevel", "--registry", "--userconfig"]),
  pnpm: new Set(["-F", "--filter", "-C", "--dir", "--loglevel", "--reporter"]),
  yarn: new Set(["--cwd", "--mode"]),
  bun: new Set(["--cwd", "-c", "--config"]),
};
const PREFIX_WRAPPERS = new Set(["env", "command", "time", "nice"]);

const input = JSON.parse(readFileSync(0, "utf8"));
let cwd = input.cwd ?? process.cwd();
const dirStack = [];

const rawCmd = (input.tool_input?.command ?? "").replace(/\\\n/g, " ");
for (const segment of splitShellSegments(rawCmd)) {
  const trimmed = segment.trim();
  const opens = trimmed.match(/^\(+/)?.[0].length ?? 0;
  const closes = trimmed.match(/\)+$/)?.[0].length ?? 0;
  for (let i = 0; i < opens; i++) dirStack.push(cwd);

  const words = stripWrappers(tokenize(trimmed.slice(opens, closes ? -closes : undefined)));
  const [tool, ...args] = words;
  if (tool === "cd" && args[0]) cwd = resolve(cwd, expandHome(args[0]));
  else if (["npm", "yarn", "pnpm", "bun"].includes(tool)) {
    const isGlobal = args.some((a) => a === "-g" || a === "--global") || args[0] === "global";
    if (!isGlobal) {
      const { sub, targetDir } = parseInvocation(tool, args, cwd);
      if (sub === undefined ? tool === "yarn" : PROJECT_SUBCOMMANDS.has(sub)) {
        const found = nearestLockfiles(targetDir);
        if (found.length && !found.some(([, pm]) => pm === tool)) {
          const names = found.map(([file]) => file).join(", ");
          console.error(`This project uses ${found[0][1]} (${names}). Run it with ${found[0][1]} instead of ${tool}.`);
          process.exit(2);
        }
      }
    }
  }

  for (let i = 0; i < closes && dirStack.length; i++) cwd = dirStack.pop();
}

function expandHome(p) {
  return p.replace(/^~(?=\/|$)/, process.env.HOME ?? "~");
}

function stripWrappers(words) {
  let i = 0;
  while (i < words.length) {
    if (/^\w+=/.test(words[i])) i++;
    else if (PREFIX_WRAPPERS.has(words[i])) {
      i++;
      while (i < words.length && (words[i].startsWith("-") || /^\w+=/.test(words[i]))) i++;
    } else break;
  }
  return words.slice(i);
}

/** Splits a shell command on unquoted &&, ||, ;, |, and newlines. */
function splitShellSegments(cmd) {
  const out = [];
  let cur = "";
  let quote = null;
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i];
    if (quote) {
      if (quote === '"' && c === "\\" && i + 1 < cmd.length) {
        cur += c + cmd[++i];
        continue;
      }
      if (c === quote) quote = null;
      cur += c;
      continue;
    }
    if (c === "\\" && i + 1 < cmd.length) {
      cur += c + cmd[++i];
      continue;
    }
    if (c === "'" || c === '"') {
      quote = c;
      cur += c;
      continue;
    }
    if ((c === "&" && cmd[i + 1] === "&") || (c === "|" && cmd[i + 1] === "|")) {
      out.push(cur);
      cur = "";
      i++;
      continue;
    }
    if (c === ";" || c === "|" || c === "\n") {
      out.push(cur);
      cur = "";
      continue;
    }
    cur += c;
  }
  if (cur.trim()) out.push(cur);
  return out;
}

/** Splits one command segment into shell words, respecting quotes. */
function tokenize(seg) {
  const words = [];
  let cur = "";
  let quote = null;
  for (let i = 0; i < seg.length; i++) {
    const c = seg[i];
    if (quote) {
      if (quote === '"' && c === "\\" && i + 1 < seg.length) cur += seg[++i];
      else if (c === quote) quote = null;
      else cur += c;
    } else if (c === "'" || c === '"') {
      quote = c;
    } else if (/\s/.test(c)) {
      if (cur) {
        words.push(cur);
        cur = "";
      }
    } else {
      cur += c;
    }
  }
  if (cur) words.push(cur);
  return words;
}

/** Extracts subcommand and effective target directory, respecting per-manager flags. */
function parseInvocation(tool, args, baseDir) {
  const dirFlags = DIR_FLAGS[tool];
  const valFlags = VALUE_FLAGS[tool];
  let targetDir = baseDir;
  let sub;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--") break;
    const eq = a.indexOf("=");
    if (eq > 0 && a.startsWith("-")) {
      const flag = a.slice(0, eq);
      const val = a.slice(eq + 1);
      if (dirFlags.has(flag) && val) targetDir = resolve(baseDir, expandHome(val));
      continue;
    }
    if (valFlags.has(a)) {
      const val = args[++i];
      if (dirFlags.has(a) && val) targetDir = resolve(baseDir, expandHome(val));
      continue;
    }
    if (a.startsWith("-")) continue;
    if (sub === undefined) sub = a;
  }
  return { sub, targetDir };
}

/** Lockfiles in the closest directory that has any, stopping at the git root. */
function nearestLockfiles(start) {
  for (let dir = start; ; dir = dirname(dir)) {
    const found = Object.entries(LOCKFILES).filter(([file]) => existsSync(join(dir, file)));
    if (found.length || existsSync(join(dir, ".git")) || dir === dirname(dir)) return found;
  }
}
