#!/usr/bin/env node
// Generates per-tool agent config from the shared sources in .agents/:
// MCP servers from .agents/mcp.json, global instructions and skills as symlinks.
// With --check, writes nothing and exits 1 on drift.
import { existsSync, lstatSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const check = process.argv.includes("--check");
const read = (path) => (existsSync(join(root, path)) ? readFileSync(join(root, path), "utf8") : null);
const servers = JSON.parse(read(".agents/mcp.json"));
const each = (toEntry) => Object.fromEntries(Object.entries(servers).map(([name, s]) => [name, toEntry(s)]));
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

const files = {
  ".pi/agent/mcp.json": () => json({ mcpServers: each((s) => ({ url: s.url })) }),
  ".codex/config.toml": (text) => replaceCodexMcp(text ?? "", servers),
};

const links = {
  ".claude/CLAUDE.md": "../.agents/AGENTS.md",
  ".claude/skills": "../.agents/skills",
  ".codex/AGENTS.md": "../.agents/AGENTS.md",
  ".pi/agent/AGENTS.md": "../../.agents/AGENTS.md",
};

const drift = [];
for (const [path, generate] of Object.entries(files)) {
  const current = read(path);
  const next = generate(current);
  if (next === current) continue;
  drift.push(path);
  if (!check) writeFileSync(join(root, path), next);
}
for (const [path, target] of Object.entries(links)) {
  if (linkTarget(join(root, path)) === target) continue;
  drift.push(`${path} -> ${target}`);
  if (!check) {
    rmSync(join(root, path), { recursive: true, force: true });
    symlinkSync(target, join(root, path));
  }
}

if (drift.length === 0) console.log("agent config in sync");
else if (check) {
  console.error(`agent config drifted from .agents/, run scripts/sync-agent-config.mjs:\n  ${drift.join("\n  ")}`);
  process.exit(1);
} else console.log(`updated:\n  ${drift.join("\n  ")}`);

/** Symlink target of path, or null when it is missing or not a symlink. */
function linkTarget(path) {
  try {
    return lstatSync(path).isSymbolicLink() ? readlinkSync(path) : null;
  } catch {
    return null;
  }
}

/**
 * Replaces [mcp_servers.*] tables in Codex config.toml while keeping all other
 * top-level settings and tables intact.
 */
function replaceCodexMcp(text, servers) {
  const kept = [];
  let skipping = false;
  for (const line of text.replace(/\r\n/g, "\n").split("\n")) {
    if (/^\[mcp_servers\./.test(line)) {
      skipping = true;
      continue;
    }
    if (/^\[/.test(line)) skipping = false;
    if (!skipping) kept.push(line);
  }
  while (kept.length > 0 && kept[kept.length - 1].trim() === "") kept.pop();
  const key = (name) => (/^[A-Za-z0-9_-]+$/.test(name) ? name : JSON.stringify(name));
  const blocks = Object.entries(servers).map(
    ([name, s]) => `[mcp_servers.${key(name)}]\nurl = ${JSON.stringify(s.url)}`,
  );
  const head = kept.length > 0 ? `${kept.join("\n")}\n\n` : "";
  return `${head}${blocks.join("\n\n")}\n`;
}
