import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { briefingToMarkdown, type Briefing, type Capture, type GeneratedContent, type ProjectReport } from "@shipnote/shared";
import { loadCreds, saveCreds } from "./auth.js";
import { throwIfInterrupted } from "./interrupt.js";
import { log } from "./log.js";

const MIME: Record<string, string> = { ".png": "image/png", ".mp4": "video/mp4", ".gif": "image/gif" };

/**
 * Upload report + media to Supabase as a draft. Returns the dashboard URL, or null if not logged in.
 * Order matters for Ctrl+C safety: media first, the project row LAST. If the run is interrupted part-way there is
 * no project row pointing at missing files, so the dashboard never shows a half-uploaded draft.
 */
export async function uploadDraft(outDir: string, report: ProjectReport, briefing: Briefing, capture: Capture, content: GeneratedContent): Promise<string | null> {
  const creds = loadCreds();
  if (!creds) {
    log.warn("Not linked to a dashboard; results stay on this machine. Run `shipnote login` to sync.");
    return null;
  }
  throwIfInterrupted();
  const sb = createClient(creds.supabaseUrl, creds.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: sess, error: sessErr } = await sb.auth.setSession({ access_token: creds.accessToken, refresh_token: creds.refreshToken });
  if (sessErr || !sess.session) throw new Error(`Your dashboard session expired. Run \`shipnote login\` again. (${sessErr?.message ?? "no session"})`);
  if (sess.session.access_token !== creds.accessToken) saveCreds({ ...creds, accessToken: sess.session.access_token, refreshToken: sess.session.refresh_token });

  // Reuse the project id on re-runs so media paths stay stable; mint one for new projects.
  const { data: existing } = await sb.from("projects").select("id").eq("user_id", creds.userId).eq("slug", report.slug).maybeSingle();
  const id = (existing?.id as string | undefined) ?? crypto.randomUUID();

  const files = [...capture.screenshots.map((s) => s.file), capture.video, capture.gif].filter((f): f is string => !!f);
  for (const rel of files) {
    throwIfInterrupted();
    const buf = fs.readFileSync(path.join(outDir, rel));
    const { error: upErr } = await sb.storage.from("project-media").upload(`${creds.userId}/${id}/${rel}`, buf, { upsert: true, contentType: MIME[path.extname(rel)] ?? "application/octet-stream" });
    if (upErr) throw new Error(`Uploading ${rel} failed: ${upErr.message}. Nothing was saved to your dashboard.`);
  }

  throwIfInterrupted();
  const { error } = await sb.from("projects").upsert({
    id, user_id: creds.userId, slug: report.slug, name: report.name, status: "draft", report, briefing, briefing_md: briefingToMarkdown(report.name, briefing),
    capture, linkedin: content.linkedin, portfolio: content.portfolio, cv_entry: content.cv, updated_at: new Date().toISOString(),
  }, { onConflict: "user_id,slug" });
  if (error) throw new Error(`Saving the project failed: ${error.message}`);
  return `${creds.dashboardUrl.replace(/\/$/, "")}/projects/${id}`;
}
