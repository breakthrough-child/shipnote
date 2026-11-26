import fs from "node:fs";
import path from "node:path";
import { configDir, configFile } from "./env.js";
import http from "node:http";
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import { z } from "zod";

const CredsSchema = z.object({ dashboardUrl: z.string().url(), supabaseUrl: z.string().url(), anonKey: z.string(), accessToken: z.string(), refreshToken: z.string(), userId: z.string() });
export type Creds = z.infer<typeof CredsSchema>;

export const credsPath = () => configFile("credentials.json");
export const DEFAULT_DASHBOARD_URL = process.env["SHIPNOTE_DASHBOARD_URL"] ?? "https://shipnote-flax.vercel.app";

export function loadCreds(): Creds | null {
  try { return CredsSchema.parse(JSON.parse(fs.readFileSync(credsPath(), "utf8"))); } catch { return null; }
}

export function saveCreds(c: Creds): void {
  fs.mkdirSync(configDir(), { recursive: true, mode: 0o700 });
  const file = path.join(configDir(), "credentials.json");
  fs.writeFileSync(file, JSON.stringify(c, null, 2), { mode: 0o600 });
  fs.chmodSync(file, 0o600);
}

const CallbackSchema = z.object({ state: z.string(), access_token: z.string(), refresh_token: z.string(), user_id: z.string(), supabase_url: z.string().url(), anon_key: z.string() });

/** Browser loopback login: dashboard /cli-auth sends tokens to 127.0.0.1 once the user is signed in. */
export async function login(dashboardUrl: string): Promise<Creds> {
  const state = crypto.randomBytes(16).toString("hex");
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const u = new URL(req.url ?? "/", "http://127.0.0.1");
      if (u.pathname !== "/callback") { res.writeHead(404).end(); return; }
      const parsed = CallbackSchema.safeParse(Object.fromEntries(u.searchParams));
      if (!parsed.success || parsed.data.state !== state) { res.writeHead(400).end("Invalid login callback"); return; }
      const d = parsed.data;
      res.writeHead(200, { "content-type": "text/html" }).end("<h2>Shipnote CLI linked. You can close this tab.</h2>");
      server.close();
      const creds: Creds = { dashboardUrl, supabaseUrl: d.supabase_url, anonKey: d.anon_key, accessToken: d.access_token, refreshToken: d.refresh_token, userId: d.user_id };
      saveCreds(creds);
      resolve(creds);
    });
    server.listen(0, "127.0.0.1", () => {
      const port = (server.address() as { port: number }).port;
      const url = `${dashboardUrl.replace(/\/$/, "")}/cli-auth?port=${port}&state=${state}`;
      process.stderr.write(`Open this URL to link the CLI to your account:\n  ${url}\n`);
      execFile("xdg-open", [url], () => undefined);
    });
    setTimeout(() => { server.close(); reject(new Error("Login timed out after 5 minutes")); }, 300_000).unref();
  });
}
