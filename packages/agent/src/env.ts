import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** Only these keys are ever read from env files by the CLI (never Supabase service keys, LinkedIn secrets, etc.). */
const ALLOWED = /^(ANTHROPIC_API_KEY|ANTHROPIC_BASE_URL|SHIPNOTE_[A-Z_]+|PROOFWORK_[A-Z_]+)$/;

export function parseEnv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const m = raw.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m || !m[1] || !ALLOWED.test(m[1])) continue;
    let v = m[2] ?? "";
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    else v = v.replace(/\s+#.*$/, "");
    if (v) out[m[1]] = v;
  }
  return out;
}

const configHome = (): string => process.env["XDG_CONFIG_HOME"] ?? path.join(os.homedir(), ".config");

/** ~/.config/shipnote (created on demand by writers). */
export const configDir = (): string => path.join(configHome(), "shipnote");

/** Returns the new path, or the legacy ~/.config/proofwork path if only that one exists. */
export function configFile(name: string): string {
  const current = path.join(configDir(), name);
  const legacy = path.join(configHome(), "proofwork", name);
  return !fs.existsSync(current) && fs.existsSync(legacy) ? legacy : current;
}

/** PROOFWORK_X is honoured as a fallback for SHIPNOTE_X. */
export function applyLegacyEnv(): void {
  for (const [k, v] of Object.entries(process.env)) {
    if (k.startsWith("PROOFWORK_") && v !== undefined) {
      const next = `SHIPNOTE_${k.slice("PROOFWORK_".length)}`;
      if (process.env[next] === undefined) process.env[next] = v;
    }
  }
}

/**
 * Load ANTHROPIC_API_KEY / SHIPNOTE_* from env files without overriding variables already set.
 * Search order: process env, ./.env.local, ./.env, ~/.config/shipnote/.env.
 * Returns the files that supplied at least one variable (names only, never values).
 */
export function loadEnv(): string[] {
  const loaded: string[] = [];
  const files = [path.join(process.cwd(), ".env.local"), path.join(process.cwd(), ".env"), configFile(".env")];
  for (const f of files) {
    if (!fs.existsSync(f)) continue;
    const vars = parseEnv(fs.readFileSync(f, "utf8"));
    let used = false;
    for (const [k, v] of Object.entries(vars)) {
      if (process.env[k] === undefined) { process.env[k] = v; used = true; }
    }
    if (used) loaded.push(f);
  }
  applyLegacyEnv();
  return loaded;
}
