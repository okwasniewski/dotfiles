import { spawn } from "node:child_process";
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
