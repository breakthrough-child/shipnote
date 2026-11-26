import type { SupabaseClient } from "@supabase/supabase-js";
import type { LinkedInDraft, LinkedInPostStatus, LinkedInStyle } from "@shipnote/shared";
import { decrypt } from "./crypto";
import { publishPost } from "./linkedin";
import { resolveLegacyPost, type Resolution } from "./legacyPost";
import { connectionState, planPostSync, type ConnectionState, type PostDeps, type PostPatch, type PostStore, type ResolvedPost, type StoredPost } from "./posts";
import { supabaseAdmin } from "./supabase/server";

/**
 * Supabase implementation of the post store. It uses the service role (browsers can only READ linkedin_posts), so
 * every query is scoped to the owner explicitly: never remove the user_id filters.
 */
export function supabasePostStore(admin: SupabaseClient = supabaseAdmin()): PostStore {
  const T = "linkedin_posts";
  return {
    async list(userId, projectId) {
      const { data, error } = await admin.from(T).select("*").eq("user_id", userId).eq("project_id", projectId);
      if (error) throw new Error(error.message);
      return (data ?? []) as StoredPost[];
    },
    async get(userId, projectId, style) {
      const { data, error } = await admin.from(T).select("*").eq("user_id", userId).eq("project_id", projectId).eq("style", style).maybeSingle();
      if (error) throw new Error(error.message);
      return (data as StoredPost | null) ?? null;
    },
    async transition(userId, id, from: readonly LinkedInPostStatus[], patch: PostPatch) {
      const { data, error } = await admin.from(T).update(patch).eq("id", id).eq("user_id", userId).in("status", [...from]).select("*").maybeSingle();
      if (error) throw new Error(error.message);
      return (data as StoredPost | null) ?? null;
    },
    async claimDue(max) {
      const { data, error } = await admin.rpc("claim_due_linkedin_posts", { max_rows: max });
      if (error) throw new Error(error.message);
      return (data ?? []) as StoredPost[];
    },
  };
}

/** Real dependencies: Supabase storage for media, the stored (encrypted) LinkedIn token, the LinkedIn API. */
export function livePostDeps(admin: SupabaseClient = supabaseAdmin()): PostDeps {
  return {
    store: supabasePostStore(admin),
    now: () => new Date(),
    async connection(userId) {
      const { data } = await admin.from("linkedin_connections").select("access_token,member_urn,expires_at").eq("user_id", userId).maybeSingle();
      if (!data) return null;
      return { token: decrypt(data.access_token as string), author: data.member_urn as string, expiresAt: new Date(data.expires_at as string) };
    },
    async media(userId, projectId, rel) {
      const { data, error } = await admin.storage.from("project-media").download(`${userId}/${projectId}/${rel}`);
      if (error || !data) throw new Error(error?.message ?? "missing");
      return new Uint8Array(await data.arrayBuffer());
    },
    publish: publishPost,
    async afterPublished(post) {
      // a post marked as published without a link has no url to remember: never overwrite the project's link with null
      await admin.from("projects").update({ status: "published", ...(post.post_url ? { linkedin_post_url: post.post_url } : {}), updated_at: new Date().toISOString() }).eq("id", post.project_id).eq("user_id", post.user_id);
    },
    async afterUnpublished(userId, projectId) {
      // no variant is published any more: the project goes back to "approved". Its stored link is kept, so the person is asked which version it was.
      await admin.from("projects").update({ status: "approved", updated_at: new Date().toISOString() }).eq("id", projectId).eq("user_id", userId).eq("status", "published");
    },
  };
}

/** Postgres/PostgREST errors that mean the migration has not been run yet. */
export const isMissingTable = (e: { code?: string; message?: string } | null | undefined): boolean =>
  !!e && (e.code === "42P01" || e.code === "PGRST205" || /linkedin_posts/.test(e.message ?? "") && /does not exist|schema cache/.test(e.message ?? ""));

/** A post found by an older version of Shipnote (a link, no variant). Shown as "which version did you publish?" until resolved. */
export interface PastPost { url: string }
export interface EnsureResult { posts: StoredPost[]; pastPost: PastPost | null }

// A failed lookup is not repeated on every page load: remember it for a few minutes.
const unresolvedAt = new Map<string, number>();
const RETRY_MS = 10 * 60_000;

/**
 * Make sure each generated variant has its own post row, then return the rows. Returns null if migration 0004 has not been run.
 *
 * If the project was posted by an older version of Shipnote (it has a link but no variant is marked published), the text of
 * that post is read from its public page and compared with each variant, by content. A confident match marks that variant
 * published; anything else marks none and returns `pastPost` so the person can say which version it was.
 */
export async function ensureAndListPosts(
  userId: string,
  project: { id: string; linkedin: LinkedInDraft; files: string[]; legacy?: { postUrl: string | null; dismissed: boolean } },
  resolve: (url: string, variants: LinkedInDraft["variants"]) => Promise<Resolution> = resolveLegacyPost,
): Promise<EnsureResult | null> {
  const admin = supabaseAdmin();
  const { data: existing, error } = await admin.from("linkedin_posts").select("*").eq("user_id", userId).eq("project_id", project.id);
  if (error) { if (isMissingTable(error)) return null; throw new Error(error.message); }
  const legacyUrl = project.legacy?.postUrl ?? null;
  const dismissed = !!project.legacy?.dismissed;
  const known = !!legacyUrl && ((existing ?? []) as StoredPost[]).some((r) => r.post_url === legacyUrl);

  let resolved: ResolvedPost | null = null;
  if (legacyUrl && !known && !dismissed && Date.now() - (unresolvedAt.get(legacyUrl) ?? 0) > RETRY_MS) {
    const r = await resolve(legacyUrl, project.linkedin.variants);
    if (r.resolved) { resolved = r.resolved; unresolvedAt.delete(legacyUrl); } else unresolvedAt.set(legacyUrl, Date.now());
  }

  const plan = planPostSync((existing ?? []) as StoredPost[], project.linkedin, project.files, resolved);
  if (plan.inserts.length) {
    const { error: e } = await admin.from("linkedin_posts").upsert(plan.inserts.map((i) => ({ ...i, user_id: userId, project_id: project.id })), { onConflict: "project_id,style", ignoreDuplicates: true });
    if (e) throw new Error(e.message);
  }
  for (const u of plan.updates) {
    const { error: e } = await admin.from("linkedin_posts").update({ ...u.patch, updated_at: new Date().toISOString() }).eq("id", u.id).eq("user_id", userId).eq("status", "draft");
    if (e) throw new Error(e.message);
  }
  let rows = (existing ?? []) as StoredPost[];
  if (plan.inserts.length || plan.updates.length) {
    const { data } = await admin.from("linkedin_posts").select("*").eq("user_id", userId).eq("project_id", project.id);
    rows = (data ?? []) as StoredPost[];
  }
  const pastPost = legacyUrl && !dismissed && !rows.some((r) => r.post_url === legacyUrl) ? { url: legacyUrl } : null;
  return { posts: rows, pastPost };
}

/** Is LinkedIn connected for this person? Never throws: an unreadable answer is "unknown", and the server re-checks when sending. */
export async function linkedInState(userId: string): Promise<ConnectionState> {
  try {
    const { data, error } = await supabaseAdmin().from("linkedin_connections").select("expires_at").eq("user_id", userId).maybeSingle();
    if (error) return "unknown";
    return connectionState(data as { expires_at: string } | null, new Date());
  } catch {
    return "unknown";
  }
}

export type { LinkedInStyle };
