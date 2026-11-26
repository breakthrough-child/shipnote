import fs from "node:fs";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { configDir, configFile } from "./env.js";
import { log } from "./log.js";

/**
 * Bring your own key. The ONE place the CLI decides which Anthropic key to use:
 *   1. ANTHROPIC_API_KEY in the environment / .env
 *   2. the key saved in ~/.config/shipnote/anthropic.json (written with mode 0600)
 *   3. an interactive prompt on first run (input hidden), validated then saved
 * A future paid plan with a platform key would add a provider here; none exists today.
 */
export type KeySource = "env" | "file" | "prompt";

const keyFile = () => configFile("anthropic.json");

export const maskKey = (k: string): string => `sk-ant-…${k.slice(-4)}`;

export function readSavedKey(): string | null {
  try {
    const j = JSON.parse(fs.readFileSync(keyFile(), "utf8")) as { apiKey?: string };
    return j.apiKey?.startsWith("sk-ant-") ? j.apiKey : null;
  } catch {
    return null;
  }
}

export function saveKey(apiKey: string): string {
  const dir = configDir();
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.chmodSync(dir, 0o700);
  const file = path.join(dir, "anthropic.json");
  fs.writeFileSync(file, JSON.stringify({ apiKey }, null, 2), { mode: 0o600 });
  fs.chmodSync(file, 0o600); // writeFile's mode is ignored if the file already existed
  return file;
}

export function clearKey(): boolean {
  const file = path.join(configDir(), "anthropic.json");
  if (!fs.existsSync(file)) return false;
  fs.unlinkSync(file);
  return true;
}

/** Cheap, free check (lists one model; no tokens used). */
export async function validateKey(apiKey: string): Promise<void> {
  try {
    await new Anthropic({ apiKey, maxRetries: 0, timeout: 15_000 }).models.list({ limit: 1 });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw new Error("Anthropic rejected that key. Check that it is correct and active.", { cause: e });
    throw new Error(`Could not verify the key with Anthropic (${e instanceof Error ? e.message : String(e)}).`, { cause: e });
  }
}

/** Read one line from the terminal without echoing it. */
export function promptHidden(question: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    process.stderr.write(question);
    let buf = "";
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    const done = (fn: () => void) => { stdin.setRawMode(false); stdin.pause(); stdin.off("data", onData); process.stderr.write("\n"); fn(); };
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") return done(() => resolve(buf.trim()));
        if (ch === "\u0003") return done(() => reject(new Error("Cancelled")));
        if (ch === "\u007f" || ch === "\b") buf = buf.slice(0, -1);
        else buf += ch;
      }
    };
    stdin.on("data", onData);
  });
}

/** Resolve the user's key (prompting on first run) and expose it to the SDK for this process only. */
export async function ensureApiKey(): Promise<{ source: KeySource }> {
  if (process.env["SHIPNOTE_MOCK_MODEL"] === "1") return { source: "env" }; // mock mode never calls the API
  const fromEnv = process.env["ANTHROPIC_API_KEY"];
  if (fromEnv) return { source: "env" };
  const saved = readSavedKey();
  if (saved) {
    process.env["ANTHROPIC_API_KEY"] = saved;
    return { source: "file" };
  }
  if (!process.stdin.isTTY) {
    throw new Error("No Anthropic API key. Set ANTHROPIC_API_KEY, or run `shipnote key` once in a terminal to save one. Shipnote runs on your own key.");
  }
  process.stderr.write("Shipnote runs on your own Anthropic API key (create one at https://console.anthropic.com/settings/keys).\nIt is stored only on this machine, in ~/.config/shipnote with owner-only permissions.\n");
  const key = await promptHidden("Paste your Anthropic API key: ");
  if (!key.startsWith("sk-ant-")) throw new Error("That does not look like an Anthropic key (it should start with sk-ant-).");
  await validateKey(key);
  const file = saveKey(key);
  log.info(`Key verified and saved to ${file} (${maskKey(key)})`);
  process.env["ANTHROPIC_API_KEY"] = key;
  return { source: "prompt" };
}
