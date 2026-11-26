import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

export const PROMPT_VERSION = "v2";

export const sha = (...parts: string[]): string => crypto.createHash("sha256").update(parts.join("\u0000")).digest("hex");

export function gitCommit(root: string): string | null {
  try {
    return execFileSync("git", ["-C", root, "rev-parse", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() || null;
  } catch {
    return null;
  }
}

/** Key = commit hash + analysed content + settings. Dirty trees change the content hash, so they miss correctly. */
export function cacheKey(commit: string | null, context: string, settings: string[]): string {
  return sha(commit ?? "no-git", context, PROMPT_VERSION, ...settings).slice(0, 24);
}

export function readCache<T>(dir: string, slug: string, key: string): T | null {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(dir, `${slug}.json`), "utf8")) as { key: string; value: T };
    return j.key === key ? j.value : null;
  } catch {
    return null;
  }
}

export function writeCache(dir: string, slug: string, key: string, value: unknown): void {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${slug}.json`), JSON.stringify({ key, value }));
}
