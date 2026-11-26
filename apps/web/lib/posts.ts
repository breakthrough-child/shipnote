import { LINKEDIN_STYLES, POST_EDITABLE, POST_SENDABLE, type LinkedInDraft, type LinkedInPost, type LinkedInPostStatus, type LinkedInStyle } from "@shipnote/shared";
import { HttpError } from "./httpError";
import { linkedInHttpError } from "./errors";
import { LinkedInError, type PublishInput, type PublishResult } from "./linkedin";
import { MAX_LATE_MS, closeConflicts, isValidTimeZone, othersOf, scheduleProblem, type Conflict } from "./schedule";
import { parsePostLink, postedAtFromUrn } from "./matchPost";

/**
 * Publishing, scheduling and the cron run, written against small interfaces so the same code runs against Supabase
 * and LinkedIn in production and against in-memory fakes in tests. Every write is a conditional status transition, so
 * two requests (a double click, or a click racing the cron) can never both publish the same post.
 */

/** A post as stored: the client-facing fields plus the owner and the lock time. */
export type StoredPost = LinkedInPost & { user_id: string; generated_text: string; locked_at: string | null };

export type PostPatch = Partial<Omit<StoredPost, "id" | "user_id" | "project_id" | "style">>;

export interface PostStore {
  list(userId: string, projectId: string): Promise<StoredPost[]>;
  get(userId: string, projectId: string, style: LinkedInStyle): Promise<StoredPost | null>;
  /** Apply `patch` only if the row is currently in one of the `from` statuses. Returns the new row, or null if the condition failed. */
  transition(userId: string, id: string, from: readonly LinkedInPostStatus[], patch: PostPatch): Promise<StoredPost | null>;
  /** Atomically take posts that are due (scheduled, confirmed, time reached) and mark them 'publishing'. */
  claimDue(max: number): Promise<StoredPost[]>;
}

export interface LinkedInConnection { token: string; author: string; expiresAt: Date }

export interface PostDeps {
  store: PostStore;
  now: () => Date;
  connection: (userId: string) => Promise<LinkedInConnection | null>;
  media: (userId: string, projectId: string, rel: string) => Promise<Uint8Array>;
  publish: (i: PublishInput) => Promise<PublishResult>;
  /** Called after a post goes live (e.g. mark the project published). Failures here never undo the post. */
  afterPublished: (post: StoredPost) => Promise<void>;
  /** Called when a post is marked not published and no other post of the project is: the project is no longer "published". */
  afterUnpublished?: (userId: string, projectId: string) => Promise<void>;
}

/** Fields the browser is allowed to see. */
export function toClient(p: StoredPost): LinkedInPost {
  const { user_id: _u, generated_text: _g, locked_at: _l, ...rest } = p;
  void _u; void _g; void _l;
  return rest;
}

// ---------------------------------------------------------------------------------------------------------------
// Keeping the rows in step with the project's generated variants (runs when the project page opens)

/**
 * A post that was sent before variants existed, resolved to the variant it was (by comparing the posted text with each
 * variant's text: see legacyPost.resolveLegacyPost). Never derived from position or from the old `selected` field.
 */
export interface ResolvedPost { style: LinkedInStyle; postUrl: string; postUrn: string | null; publishedAt: string | null }

export interface SyncPlan {
  inserts: Array<{ style: LinkedInStyle; text: string; generated_text: string; attachments: string[]; status?: "published"; post_url?: string; post_urn?: string | null; published_at?: string | null }>;
  updates: Array<{ id: string; patch: { text?: string; generated_text?: string; attachments?: string[]; status?: "published"; post_url?: string; post_urn?: string | null; published_at?: string | null } }>;
}

/**
 * One row per generated variant. New variants get a row. An unedited draft follows a CLI re-run (its text still equals
 * what was generated); an edited, scheduled or published post is never overwritten. Attachments that no longer exist in
 * the project are dropped from drafts.
 *
 * Projects created before variants existed have one draft and, if it was posted, a single `linkedin_post_url`. Which
 * variant that post was is decided by `resolved` (content matching). With no confident match nothing is marked published:
 * every variant stays a draft and the person is asked which one it was.
 */
export function planPostSync(existing: Array<Pick<StoredPost, "id" | "style" | "text" | "generated_text" | "status" | "attachments">>, draft: LinkedInDraft, validFiles: string[], resolved?: ResolvedPost | null): SyncPlan {
  const plan: SyncPlan = { inserts: [], updates: [] };
  const valid = new Set(validFiles);
  const defaults = draft.attachments.filter((f) => valid.has(f));
  for (const v of draft.variants) {
    const row = existing.find((r) => r.style === v.style);
    if (!row) {
      const wasPosted = resolved?.style === v.style;
      plan.inserts.push({ style: v.style, text: v.text, generated_text: v.text, attachments: defaults, ...(wasPosted ? { status: "published" as const, post_url: resolved!.postUrl, post_urn: resolved!.postUrn, published_at: resolved!.publishedAt } : {}) });
      continue;
    }
    if (row.status !== "draft") continue;
    const patch: SyncPlan["updates"][number]["patch"] = {};
    if (resolved?.style === v.style) Object.assign(patch, { status: "published" as const, post_url: resolved.postUrl, post_urn: resolved.postUrn, published_at: resolved.publishedAt });
    if (row.text === row.generated_text && row.generated_text !== v.text) { patch.text = v.text; patch.generated_text = v.text; }
    const kept = row.attachments.filter((f) => valid.has(f));
    if (kept.length !== row.attachments.length) patch.attachments = kept.length ? kept : defaults;
    if (Object.keys(patch).length) plan.updates.push({ id: row.id, patch });
  }
  return plan;
}

// ---------------------------------------------------------------------------------------------------------------
// Sending one post

class PublishFailure extends Error {
  constructor(message: string, public code: string, public outcome: "failed" | "needs_reconnect", public http: number) { super(message); }
}

function explain(e: unknown): PublishFailure {
  if (e instanceof PublishFailure) return e;
  if (e instanceof LinkedInError) {
    const h = linkedInHttpError(e);
    return new PublishFailure(h.message, h.code ?? "LINKEDIN_ERROR", e.needsReconnect ? "needs_reconnect" : "failed", h.status);
  }
  if (e instanceof HttpError) return new PublishFailure(e.message, e.code ?? "PUBLISH_FAILED", "failed", e.status);
  return new PublishFailure(`Publishing failed: ${e instanceof Error ? e.message : String(e)}`, "PUBLISH_FAILED", "failed", 500);
}

async function send(deps: PostDeps, post: StoredPost, dryRun: boolean): Promise<PublishResult> {
  const conn = await deps.connection(post.user_id);
  if (!conn) throw new PublishFailure("LinkedIn is not connected. Connect it in Settings, then publish again. Your draft is safe.", "LINKEDIN_NOT_CONNECTED", "needs_reconnect", 412);
  if (conn.expiresAt.getTime() <= deps.now().getTime()) throw new PublishFailure("Your LinkedIn connection has expired. Reconnect LinkedIn, then publish again. Your draft is safe.", "LINKEDIN_RECONNECT", "needs_reconnect", 412);
  const video = post.attachments.find((f) => f.endsWith(".mp4"));
  const imageFiles = post.attachments.filter((f) => f.endsWith(".png")).slice(0, 9);
  const load = async (rel: string) => {
    try { return await deps.media(post.user_id, post.project_id, rel); } catch { throw new PublishFailure(`Could not read the attachment ${rel}. Pick the media again, or re-run the CLI to re-upload the project.`, "MEDIA_MISSING", "failed", 404); }
  };
  try {
    const videoBytes = video ? await load(video) : undefined;
    const images = videoBytes ? [] : await Promise.all(imageFiles.map(load));
    return await deps.publish({ token: conn.token, author: conn.author, text: post.text, images, video: videoBytes, dryRun });
  } catch (e) {
    throw explain(e);
  }
}

async function recordSent(deps: PostDeps, post: StoredPost, r: Extract<PublishResult, { dryRun: false }>): Promise<StoredPost> {
  const done = await deps.store.transition(post.user_id, post.id, ["publishing"], {
    status: "published", published_at: deps.now().toISOString(), post_url: r.url, post_urn: r.urn, error: null, error_code: null, locked_at: null, updated_at: deps.now().toISOString(),
  });
  // The post is live, so a bookkeeping failure must never turn this into an error.
  const stored = done ?? { ...post, status: "published" as const, post_url: r.url, post_urn: r.urn };
  try { await deps.afterPublished(stored); } catch { /* ignore */ }
  return stored;
}

// ---------------------------------------------------------------------------------------------------------------
// What the person can do

interface Ref { userId: string; projectId: string; style: LinkedInStyle }

async function load(deps: PostDeps, r: Ref): Promise<StoredPost> {
  const post = await deps.store.get(r.userId, r.projectId, r.style);
  if (!post) throw new HttpError(404, "That post was not found. Reload the project and try again.");
  return post;
}

function refuse(post: StoredPost): never {
  if (post.status === "published") throw new HttpError(409, `This post is already published${post.post_url ? `: ${post.post_url}` : "."}`);
  if (post.status === "publishing") throw new HttpError(409, "This post is being published right now. Give it a minute and reload.");
  throw new HttpError(409, "This post can't be changed in its current state.");
}

/** Publish one variant now. Other variants are untouched. With dryRun everything runs except the final public POST. */
export async function publishNow(deps: PostDeps, r: Ref, opts: { dryRun?: boolean } = {}): Promise<{ post: StoredPost } | { dryRun: true; result: Extract<PublishResult, { dryRun: true }> }> {
  const post = await load(deps, r);
  if (opts.dryRun) {
    if (post.status === "published" || post.status === "publishing") refuse(post);
    try {
      const res = await send(deps, post, true);
      if (!res.dryRun) throw new Error("unexpected publish during a dry run");
      return { dryRun: true, result: res };
    } catch (e) {
      const f = explain(e);
      throw new HttpError(f.http, f.message, f.code);
    }
  }
  const claimed = await deps.store.transition(r.userId, post.id, POST_SENDABLE, { status: "publishing", locked_at: deps.now().toISOString(), attempts: post.attempts + 1, error: null, error_code: null, updated_at: deps.now().toISOString() });
  if (!claimed) return refuse((await deps.store.get(r.userId, r.projectId, r.style)) ?? post);
  try {
    const res = await send(deps, claimed, false);
    if (res.dryRun) throw new Error("unexpected dry run");
    return { post: await recordSent(deps, claimed, res) };
  } catch (e) {
    const f = explain(e);
    // The person is here and sees the message, so put the post back as it was and let them retry.
    await deps.store.transition(r.userId, post.id, ["publishing"], { status: post.status, locked_at: null, error: post.error, error_code: post.error_code, updated_at: deps.now().toISOString() });
    throw new HttpError(f.http, f.message, f.code);
  }
}

/** Schedule one variant. The caller must have shown the confirmation dialog first (the route requires confirm: true). */
export async function schedulePost(deps: PostDeps, r: Ref, o: { scheduledAt: Date; timezone: string }): Promise<{ post: StoredPost; warnings: Conflict[] }> {
  if (!isValidTimeZone(o.timezone)) throw new HttpError(400, "Unknown timezone.");
  const problem = scheduleProblem(o.scheduledAt, deps.now());
  if (problem) throw new HttpError(400, problem);
  const post = await load(deps, r);
  const all = await deps.store.list(r.userId, r.projectId);
  const updated = await deps.store.transition(r.userId, post.id, POST_SENDABLE, {
    status: "scheduled", scheduled_at: o.scheduledAt.toISOString(), timezone: o.timezone, confirmed_at: deps.now().toISOString(), error: null, error_code: null, updated_at: deps.now().toISOString(),
  });
  if (!updated) return refuse(post);
  return { post: updated, warnings: closeConflicts(o.scheduledAt, othersOf(all, post.id)) };
}

export async function unschedulePost(deps: PostDeps, r: Ref): Promise<StoredPost> {
  const post = await load(deps, r);
  const updated = await deps.store.transition(r.userId, post.id, ["scheduled"], { status: "draft", scheduled_at: null, confirmed_at: null, timezone: null, updated_at: deps.now().toISOString() });
  if (!updated) throw new HttpError(409, post.status === "published" ? "This post is already published." : "This post is not scheduled.");
  return updated;
}

/**
 * Record that this variant is ALREADY on LinkedIn. Nothing is sent: this never touches LinkedIn, it only corrects what
 * Shipnote shows. The link is optional; if given it must be a LinkedIn post link, and the real publish time is read from it.
 */
export async function markPublished(deps: PostDeps, r: Ref, o: { link?: string | null } = {}): Promise<StoredPost> {
  let link: { url: string; urn: string } | null = null;
  if (o.link && o.link.trim()) {
    try { link = parsePostLink(o.link); } catch (e) { throw new HttpError(400, e instanceof Error ? e.message : "That link isn't valid.", "BAD_POST_LINK"); }
  }
  const post = await load(deps, r);
  if (post.status === "published") throw new HttpError(409, "This post is already marked as published.");
  if (post.status === "publishing") refuse(post);
  const at = (link ? postedAtFromUrn(link.urn) : null) ?? deps.now();
  const updated = await deps.store.transition(r.userId, post.id, POST_SENDABLE, {
    status: "published", post_url: link?.url ?? null, post_urn: link?.urn ?? null, published_at: at.toISOString(),
    scheduled_at: null, confirmed_at: null, timezone: null, error: null, error_code: null, locked_at: null, updated_at: deps.now().toISOString(),
  });
  if (!updated) return refuse((await deps.store.get(r.userId, r.projectId, r.style)) ?? post);
  try { await deps.afterPublished(updated); } catch { /* bookkeeping only */ }
  return updated;
}

/** Undo "published" on one variant (it was marked by mistake, or the post was deleted). Does not touch LinkedIn. */
export async function markNotPublished(deps: PostDeps, r: Ref): Promise<StoredPost> {
  const post = await load(deps, r);
  if (post.status !== "published") throw new HttpError(409, "This post is not marked as published.");
  const updated = await deps.store.transition(r.userId, post.id, ["published"], {
    status: "draft", post_url: null, post_urn: null, published_at: null, error: null, error_code: null, locked_at: null, updated_at: deps.now().toISOString(),
  });
  if (!updated) throw new HttpError(409, "This post changed while you were looking at it. Reload and try again.");
  try {
    const all = await deps.store.list(r.userId, r.projectId);
    if (!all.some((x) => x.status === "published")) await deps.afterUnpublished?.(r.userId, r.projectId);
  } catch { /* bookkeeping only */ }
  return updated;
}

const MAX_IMAGES = 9;

/** Edit the text or media of one variant. Scheduled and published posts are read-only: unschedule first. */
export async function editPost(deps: PostDeps, r: Ref, o: { text?: string; attachments?: string[]; validFiles: string[] }): Promise<StoredPost> {
  const post = await load(deps, r);
  if (!POST_EDITABLE.includes(post.status)) {
    if (post.status === "scheduled") throw new HttpError(409, "This post is scheduled. Unschedule it to edit it, then schedule it again.");
    refuse(post);
  }
  const patch: PostPatch = { updated_at: deps.now().toISOString() };
  if (o.text !== undefined) {
    const t = o.text.trim();
    if (!t) throw new HttpError(400, "A post can't be empty.");
    if (t.length > 3000) throw new HttpError(400, "LinkedIn posts are limited to 3000 characters.");
    patch.text = t;
  }
  if (o.attachments !== undefined) {
    const valid = new Set(o.validFiles);
    const bad = o.attachments.find((f) => !valid.has(f) || f.endsWith(".gif"));
    if (bad) throw new HttpError(400, `${bad} can't be attached to a LinkedIn post.`);
    const videos = o.attachments.filter((f) => f.endsWith(".mp4"));
    const images = o.attachments.filter((f) => f.endsWith(".png"));
    if (videos.length > 1) throw new HttpError(400, "A LinkedIn post can have one video.");
    if (images.length > MAX_IMAGES) throw new HttpError(400, `A LinkedIn post can have up to ${MAX_IMAGES} images.`);
    patch.attachments = [...new Set(o.attachments)];
  }
  const updated = await deps.store.transition(r.userId, post.id, POST_EDITABLE, patch);
  if (!updated) return refuse((await deps.store.get(r.userId, r.projectId, r.style)) ?? post);
  return updated;
}

// ---------------------------------------------------------------------------------------------------------------
// The cron run

export interface RunSummary {
  claimed: number;
  published: number;
  failed: number;
  needsReconnect: number;
  skipped: number;
  results: Array<{ id: string; style: LinkedInStyle; outcome: "published" | "failed" | "needs_reconnect" | "missed" | "deferred"; code?: string }>;
}

/**
 * Publish every due, confirmed post. Safe to run twice at once (the claim is atomic). Failures are recorded on the
 * post with a plain message and are NOT retried automatically: the final POST is the one step that must never be
 * repeated blindly, because a timeout can mean the post went out. The person retries from the dashboard.
 */
export async function runDuePosts(deps: PostDeps, o: { limit?: number; budgetMs?: number } = {}): Promise<RunSummary> {
  const started = deps.now().getTime();
  const budget = o.budgetMs ?? 45_000;
  const claimed = await deps.store.claimDue(o.limit ?? 5);
  const out: RunSummary = { claimed: claimed.length, published: 0, failed: 0, needsReconnect: 0, skipped: 0, results: [] };
  for (const post of claimed) {
    const record = (outcome: RunSummary["results"][number]["outcome"], code?: string) => out.results.push({ id: post.id, style: post.style, outcome, code });
    const now = deps.now();
    if (now.getTime() - started > budget) {
      // out of time: hand it back untouched for the next run
      await deps.store.transition(post.user_id, post.id, ["publishing"], { status: "scheduled", locked_at: null, attempts: Math.max(0, post.attempts - 1), updated_at: now.toISOString() });
      out.skipped++; record("deferred");
      continue;
    }
    if (post.scheduled_at && now.getTime() - new Date(post.scheduled_at).getTime() > MAX_LATE_MS) {
      await deps.store.transition(post.user_id, post.id, ["publishing"], { status: "failed", error_code: "MISSED", locked_at: null, updated_at: now.toISOString(), error: "This post missed its scheduled time by more than 2 days, so it was not published. Schedule it again or publish it now." });
      out.failed++; record("missed", "MISSED");
      continue;
    }
    try {
      const res = await send(deps, post, false);
      if (res.dryRun) throw new Error("unexpected dry run");
      await recordSent(deps, post, res);
      out.published++; record("published");
    } catch (e) {
      const f = explain(e);
      await deps.store.transition(post.user_id, post.id, ["publishing"], { status: f.outcome, error: f.message, error_code: f.code, locked_at: null, updated_at: deps.now().toISOString() });
      if (f.outcome === "needs_reconnect") out.needsReconnect++; else out.failed++;
      record(f.outcome, f.code);
    }
  }
  return out;
}

/** Whether posts can be sent: "not_connected" and "expired" both need the person to (re)connect LinkedIn. */
export type ConnectionState = "connected" | "expired" | "not_connected" | "unknown";

export function connectionState(row: { expires_at: string } | null | undefined, now: Date): ConnectionState {
  if (!row) return "not_connected";
  return new Date(row.expires_at).getTime() <= now.getTime() ? "expired" : "connected";
}

export const ALL_STYLES = LINKEDIN_STYLES;
