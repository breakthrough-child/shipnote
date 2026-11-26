/**
 * LIVE multi-user isolation test against your real Supabase project.
 * It creates TWO throwaway users (rls-test-*@example.invalid), proves user B cannot read or change anything of user A's
 * (projects, CV, voice, portfolio target, storage objects, API key row, LinkedIn tokens), then deletes both users
 * (rows cascade). Skipped unless SHIPNOTE_RLS_LIVE=1.
 *
 *   SHIPNOTE_RLS_LIVE=1 pnpm --filter @shipnote/web test -- test/rls.live.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const live = process.env.SHIPNOTE_RLS_LIVE === "1";

function loadDotenv() {
  const f = path.join(__dirname, "../.env.local");
  if (!fs.existsSync(f)) return;
  for (const line of fs.readFileSync(f, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)=(.*)$/);
    if (m && process.env[m[1]!] === undefined) process.env[m[1]!] = m[2]!.replace(/^["']|["']$/g, "");
  }
}

describe.skipIf(!live)("RLS: user B cannot reach user A's data", () => {
  let admin: SupabaseClient, a: SupabaseClient, b: SupabaseClient, anon: SupabaseClient;
  let aId = "", bId = "", projectId = "";
  const emails: string[] = [];

  async function signedInClient(url: string, anonKey: string): Promise<{ client: SupabaseClient; id: string }> {
    const email = `rls-test-${crypto.randomBytes(6).toString("hex")}@example.invalid`;
    const password = crypto.randomBytes(18).toString("base64url");
    emails.push(email);
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (error || !data.user) throw new Error(`createUser: ${error?.message}`);
    const client = createClient(url, anonKey, { auth: { persistSession: false } });
    const { error: e2 } = await client.auth.signInWithPassword({ email, password });
    if (e2) throw new Error(`signIn: ${e2.message}`);
    return { client, id: data.user.id };
  }

  beforeAll(async () => {
    loadDotenv();
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL!, anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, svc = process.env.SUPABASE_SERVICE_ROLE_KEY!;
    admin = createClient(url, svc, { auth: { persistSession: false } });
    anon = createClient(url, anonKey, { auth: { persistSession: false } });
    ({ client: a, id: aId } = await signedInClient(url, anonKey));
    ({ client: b, id: bId } = await signedInClient(url, anonKey));

    const { data, error } = await a.from("projects").insert({ slug: "rls-a", name: "A's project", report: {}, briefing: {}, capture: {}, linkedin: {}, portfolio: {}, cv_entry: {} }).select("id").single();
    if (error) throw new Error(`A insert project: ${error.message}`);
    projectId = data.id;
    await a.from("master_cv").insert({ data: { name: "A" } });
    await a.from("voice_profiles").insert({ style_guide: "A's style" });
    await a.from("portfolio_targets").insert({ mode: "export", config: {} });
    await admin.from("user_secrets").upsert({ user_id: aId, anthropic_key_enc: "v1:x:y:z", anthropic_key_last4: "ABCD" });
    await admin.from("linkedin_connections").upsert({ user_id: aId, member_urn: "urn:li:person:a", access_token: "v1:x:y:z", expires_at: new Date(Date.now() + 1e9).toISOString() });
    await a.storage.from("project-media").upload(`${aId}/${projectId}/secret.png`, new Blob(["a-private-image"]), { contentType: "image/png" });
  }, 60_000);

  afterAll(async () => {
    for (const id of [aId, bId]) if (id) await admin.auth.admin.deleteUser(id); // cascades all rows
    if (aId) await admin.storage.from("project-media").remove([`${aId}/${projectId}/secret.png`]);
  }, 60_000);

  it("A can read their own project (sanity)", async () => {
    const { data } = await a.from("projects").select("id").eq("id", projectId);
    expect(data).toHaveLength(1);
  });
  it.each(["projects", "master_cv", "voice_profiles", "portfolio_targets"])("B sees none of A's rows in %s", async (t) => {
    const { data, error } = await b.from(t).select("*");
    expect(error).toBeNull();
    expect(data).toEqual([]);
  });
  it("B cannot read A's project by id", async () => {
    const { data } = await b.from("projects").select("*").eq("id", projectId);
    expect(data).toEqual([]);
  });
  it("B cannot update or delete A's project", async () => {
    const upd = await b.from("projects").update({ name: "hacked" }).eq("id", projectId).select();
    expect(upd.data ?? []).toEqual([]);
    const del = await b.from("projects").delete().eq("id", projectId).select();
    expect(del.data ?? []).toEqual([]);
    const { data } = await admin.from("projects").select("name").eq("id", projectId).single();
    expect(data?.name).toBe("A's project");
  });
  it("B cannot insert a row owned by A", async () => {
    const { error } = await b.from("projects").insert({ user_id: aId, slug: "forged", name: "x", report: {}, briefing: {}, capture: {}, linkedin: {}, portfolio: {}, cv_entry: {} });
    expect(error).not.toBeNull();
  });
  it.each(["user_secrets", "linkedin_connections"])("neither A nor B can read %s from the browser (credentials)", async (t) => {
    for (const c of [a, b]) {
      const { data, error } = await c.from(t).select("*");
      expect(error, "should be permission denied").not.toBeNull();
      expect(data ?? []).toEqual([]);
    }
  });
  it("anonymous visitors cannot read any table", async () => {
    for (const t of ["projects", "master_cv", "voice_profiles", "portfolio_targets", "user_secrets", "linkedin_connections"]) {
      const { data, error } = await anon.from(t).select("*");
      expect(error ?? (data && data.length === 0 ? null : "leaked"), t).not.toBe("leaked");
    }
  });
  it("B cannot download, sign or list A's media", async () => {
    const path = `${aId}/${projectId}/secret.png`;
    expect((await b.storage.from("project-media").download(path)).error).not.toBeNull();
    expect((await b.storage.from("project-media").createSignedUrl(path, 60)).error).not.toBeNull();
    const list = await b.storage.from("project-media").list(`${aId}/${projectId}`);
    expect(list.data ?? []).toEqual([]);
  });
  it("B cannot upload into A's folder", async () => {
    const { error } = await b.storage.from("project-media").upload(`${aId}/${projectId}/planted.png`, new Blob(["x"]), { contentType: "image/png" });
    expect(error).not.toBeNull();
  });
  it("A can still download their own media (sanity)", async () => {
    const { data, error } = await a.storage.from("project-media").download(`${aId}/${projectId}/secret.png`);
    expect(error).toBeNull();
    expect(await data!.text()).toBe("a-private-image");
  });
});
