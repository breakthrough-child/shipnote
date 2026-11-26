import { spawn, type ChildProcess } from "node:child_process";
import net from "node:net";
import { onInterrupt } from "./interrupt.js";
import { log } from "./log.js";

const started = new Set<ChildProcess>();

/** Start a shell command in its own process group so the whole tree can be killed. */
export function startProcess(command: string, cwd: string): ChildProcess {
  const child = spawn(command, { cwd, shell: true, detached: true, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, BROWSER: "none", NEXT_TELEMETRY_DISABLED: "1" } });
  started.add(child);
  child.stdout?.on("data", (d) => log.debug(`[app] ${String(d).trimEnd()}`));
  child.stderr?.on("data", (d) => log.debug(`[app:err] ${String(d).trimEnd()}`));
  return child;
}

export function killProcess(child: ChildProcess): void {
  if (child.pid && child.exitCode === null) {
    try { process.kill(-child.pid, "SIGTERM"); } catch { /* already gone */ }
    setTimeout(() => { try { if (child.pid) process.kill(-child.pid, "SIGKILL"); } catch { /* gone */ } }, 3000).unref();
  }
  started.delete(child);
}

export function killAll(): void {
  for (const c of [...started]) killProcess(c);
}

/** Node flags that fix connection-race timeouts (ETIMEDOUT) seen on some networks when installing packages. */
const NET_FLAGS = "--dns-result-order=ipv4first --no-network-family-autoselection";

export interface InstallResult { ok: boolean; reason?: "timeout" | "failed" | "interrupted"; detail?: string }

/**
 * Run a dependency install with the network flags, a timeout (default 5 minutes) and live progress
 * (the latest output line is shown every few seconds). Kills the whole process group on timeout or Ctrl+C.
 */
export function installDependencies(command: string, cwd: string, opts: { timeoutMs?: number; progress?: (line: string) => void } = {}): Promise<InstallResult> {
  const timeoutMs = opts.timeoutMs ?? 300_000;
  return new Promise((resolve) => {
    const env = { ...process.env, NODE_OPTIONS: `${process.env["NODE_OPTIONS"] ?? ""} ${NET_FLAGS}`.trim(), CI: "1" };
    const child = spawn(command, { cwd, shell: true, detached: true, stdio: ["ignore", "pipe", "pipe"], env });
    started.add(child);
    let last = "";
    let tail = "";
    const feed = (d: Buffer) => {
      const text = String(d);
      tail = (tail + text).slice(-2000);
      const line = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).pop();
      if (line) last = line;
    };
    child.stdout?.on("data", feed);
    child.stderr?.on("data", feed);
    const ticker = setInterval(() => opts.progress?.(last || "working…"), 4000);
    let settled = false;
    const finish = (r: InstallResult) => {
      if (settled) return;
      settled = true;
      clearInterval(ticker);
      clearTimeout(timer);
      off();
      killProcess(child);
      resolve(r);
    };
    const timer = setTimeout(() => finish({ ok: false, reason: "timeout", detail: `no result after ${Math.round(timeoutMs / 1000)}s` }), timeoutMs);
    const off = onInterrupt(() => finish({ ok: false, reason: "interrupted" }));
    child.once("error", (e) => finish({ ok: false, reason: "failed", detail: e.message }));
    child.once("exit", (code) => finish(code === 0 ? { ok: true } : { ok: false, reason: "failed", detail: tail.trim().split("\n").slice(-3).join(" | ") }));
  });
}

/** Resolves true when the port accepts connections, false on timeout or when `shouldStop()` returns true (app exited, Ctrl+C). */
export function waitForPort(port: number, timeoutMs = 90_000, shouldStop?: () => boolean): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve) => {
    const attempt = () => {
      const s = net.connect(port, "127.0.0.1");
      s.once("connect", () => { s.destroy(); resolve(true); });
      s.once("error", () => {
        s.destroy();
        if (Date.now() > deadline || shouldStop?.()) resolve(false);
        else setTimeout(attempt, 500);
      });
    };
    attempt();
  });
}

export function isPortFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once("error", () => resolve(false));
    s.once("listening", () => s.close(() => resolve(true)));
    s.listen(port, "127.0.0.1");
  });
}

// Ctrl+C is handled centrally in interrupt.ts (clean stop first, force-exit on the second press).
process.on("exit", () => killAll());

/** True if the URL answers with a non-error status within the timeout. */
export async function isReachable(url: string, timeoutMs = 8000): Promise<boolean> {
  try {
    const res = await fetch(url, { method: "GET", redirect: "follow", signal: AbortSignal.timeout(timeoutMs) });
    return res.status < 400;
  } catch {
    return false;
  }
}
