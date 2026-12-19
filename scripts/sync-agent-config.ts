#!/usr/bin/env node
import { existsSync, lstatSync, mkdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

type McpServers = Record<string, { url: string }>;
type HookHandler = { type: string; command?: string; timeout?: number };
type HookConfig = { hooks?: { UserPromptSubmit?: { hooks: HookHandler[] }[] } };
type BrainHost = "claude" | "codex";

const root = join(import.meta.dirname, "..");
const check = process.argv.includes("--check");
const servers: McpServers = JSON.parse(readFileSync(join(root, ".agents/mcp.json"), "utf8"));
const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

const piBrainExtension = `import { spawn } from "node:child_process";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

function runBrainHook(payload: string): Promise<string> {
  return new Promise((resolve) => {
    let stdout = "";
    let settled = false;
    const done = (value: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    };
    const child = spawn("brain", ["hook", "prompt", "--host", "pi"], {
      stdio: ["pipe", "pipe", "ignore"],
    });
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      done("");
    }, 3000);
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.on("error", () => done(""));
    child.on("close", (code) => done(code === 0 ? stdout.trim() : ""));
    child.stdin.on("error", () => {});
    child.stdin.end(payload);
  });
}

export default function brain(pi: ExtensionAPI) {
  pi.on("before_agent_start", async (event, ctx) => {
    if (event.messageType !== "user" || !event.prompt?.trim()) return;
    const payload = JSON.stringify({
      prompt: event.prompt,
      session_id: ctx.sessionManager.getSessionId(),
      cwd: ctx.cwd,
    });
    const content = await runBrainHook(payload);
    if (content) {
      return { message: { customType: "brain-pointers", content, display: false } };
    }
  });
}
`;

const files: Record<string, (current: string | null) => string> = {
  ".pi/agent/mcp.json": () =>
    json({ mcpServers: Object.fromEntries(Object.entries(servers).map(([name, { url }]) => [name, { url }])) }),
  ".codex/config.toml": (current) => replaceCodexMcp(current ?? "", servers),
  ".claude/settings.json": (current) => syncBrainHook(current, "claude"),
  ".codex/hooks.json": (current) => syncBrainHook(current, "codex"),
  ".pi/agent/extensions/brain.ts": () => piBrainExtension,
};

const links = {
  ".claude/CLAUDE.md": "../.agents/AGENTS.md",
  ".claude/skills": "../.agents/skills",
  ".codex/AGENTS.md": "../.agents/AGENTS.md",
  ".pi/agent/AGENTS.md": "../../.agents/AGENTS.md",
};

const drift: string[] = [];
for (const [path, generate] of Object.entries(files)) {
  const fullPath = join(root, path);
  const current = existsSync(fullPath) ? readFileSync(fullPath, "utf8") : null;
  const next = generate(current);
  if (next === current) continue;
  drift.push(path);
  if (!check) {
    mkdirSync(dirname(fullPath), { recursive: true });
    writeFileSync(fullPath, next);
  }
}
for (const [path, target] of Object.entries(links)) {
  const fullPath = join(root, path);
  if (linkTarget(fullPath) === target) continue;
  drift.push(`${path} -> ${target}`);
  if (!check) {
    rmSync(fullPath, { recursive: true, force: true });
    symlinkSync(target, fullPath);
  }
}

if (drift.length === 0) console.log("agent config in sync");
else if (check) {
  console.error(`agent config drifted, run node scripts/sync-agent-config.ts:\n  ${drift.join("\n  ")}`);
  process.exitCode = 1;
} else console.log(`updated:\n  ${drift.join("\n  ")}`);

function linkTarget(path: string): string | null {
  try {
    return lstatSync(path).isSymbolicLink() ? readlinkSync(path) : null;
  } catch {
    return null;
  }
}

function syncBrainHook(current: string | null, host: BrainHost): string {
  const config: HookConfig = current === null ? {} : JSON.parse(current);
  const marker = `brain hook prompt --host ${host}`;
  const command = `/bin/sh -c 'command -v brain >/dev/null && ${marker} || true'`;
  const groups = ((config.hooks ??= {}).UserPromptSubmit ??= []);
  for (const group of groups) {
    const handler = group.hooks.find((hook) => hook.type === "command" && hook.command?.includes(marker));
    if (handler) {
      if (handler.command === command && handler.timeout === 5 && current !== null) return current;
      handler.command = command;
      handler.timeout = 5;
      return json(config);
    }
  }
  groups.push({ hooks: [{ type: "command", command, timeout: 5 }] });
  return json(config);
}

function replaceCodexMcp(text: string, servers: McpServers): string {
  const key = String.raw`(?:[A-Za-z0-9_-]+|"(?:\\.|[^"\\\r\n])*"|'[^'\r\n]*')`;
  const header = String.raw`^[ \t]*\[\[?[ \t]*(${key})((?:[ \t]*\.[ \t]*${key})*)[ \t]*\]\]?[ \t]*(?:#[^\r\n]*)?$`;
  // Skip strings and comments so a multiline value cannot look like an MCP table.
  const strings = String.raw`"""(?:\\[\s\S]|"(?!"")|[^"\\])*"{3,5}|'''[\s\S]*?'{3,5}|"(?:\\.|[^"\\\r\n])*"|'[^'\r\n]*'`;
  const tokens = new RegExp(`${header}|${strings}|#[^\\r\\n]*`, "gm");
  const tables = [...text.matchAll(tokens)].filter((match) => match[1] !== undefined);

  let kept = "";
  let keepFrom = 0;
  for (const [index, table] of tables.entries()) {
    const [, rootKey, subkeys] = table;
    if (!subkeys || !/^(?:mcp_servers|"mcp_servers"|'mcp_servers')$/.test(rootKey ?? "")) continue;
    kept += text.slice(keepFrom, table.index);
    keepFrom = tables[index + 1]?.index ?? text.length;
  }
  kept += text.slice(keepFrom);

  const newline = text.includes("\r\n") ? "\r\n" : "\n";
  const blocks = Object.entries(servers).map(([name, { url }]) => {
    const encodedKey = /^[A-Za-z0-9_-]+$/.test(name) ? name : JSON.stringify(name);
    return `[mcp_servers.${encodedKey}]${newline}url = ${JSON.stringify(url)}`;
  });
  if (blocks.length === 0) return kept;
  if (kept && !kept.endsWith(newline)) kept += newline;
  if (kept && !kept.endsWith(newline.repeat(2))) kept += newline;
  return `${kept}${blocks.join(newline.repeat(2))}${newline}`;
}
