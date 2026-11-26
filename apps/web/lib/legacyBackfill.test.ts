import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { LinkedInDraftSchema, type LinkedInPostStatus, type LinkedInStyle } from "@shipnote/shared";
import { HttpError } from "./httpError";
import { connectionState, planPostSync, publishNow, type PostDeps, type PostPatch, type PostStore, type ResolvedPost, type StoredPost } from "./posts";

/**
 * Regression: a project created BEFORE variants existed holds one draft ({variants, selected, attachments}) and, if it
 * was posted, a single linkedin_post_url. It must become three per-variant cards the first time it is opened, and the
 * variant that was already posted must stay published (never publishable twice).
 */
const NOW = new Date("2026-12-01T12:00:00Z");
const UID = "u1";
const PID = "p1";

// the exact shape of the live "shipnote" project: three variants, technical was the one posted, one attachment
const oldDraft = LinkedInDraftSchema.parse({
  variants: [
    { style: "story", text: "I built Shipnote to turn finished work into a record. This is the story variant." },
    { style: "technical", text: "Shipnote reads the project locally, then makes one structured call. Technical variant." },
    { style: "short", text: "Shipnote: finished work, put on record. Short variant." },
  ],
  selected: "technical",
  attachments: ["media/screenshot-01.png"],
});
const FILES = ["media/screenshot-01.png", "media/screenshot-02.png", "media/walkthrough.mp4"];
// the post was resolved BY CONTENT to the story variant, although `selected` above says technical
const POSTED: ResolvedPost = { style: "story", postUrl: "https://www.linkedin.com/feed/update/urn:li:ugcPost:7530944586077306881/", postUrn: "urn:li:ugcPost:7530944586077306881", publishedAt: "2026-11-24T10:45:07.505Z" };

function storeFrom(inserts: ReturnType<typeof planPostSync>["inserts"]) {
  const rows = new Map<string, StoredPost>();
  for (const i of inserts) {
    rows.set(i.style, { id: `row-${i.style}`, user_id: UID, project_id: PID, style: i.style, text: i.text, generated_text: i.generated_text, attachments: i.attachments, status: i.status ?? "draft", scheduled_at: null, timezone: null, confirmed_at: null, published_at: i.published_at ?? null, post_url: i.post_url ?? null, post_urn: null, error: null, error_code: null, attempts: 0, locked_at: null, updated_at: NOW.toISOString() });
  }
  const store: PostStore = {
    list: async () => [...rows.values()],
    get: async (_u, _p, style: LinkedInStyle) => rows.get(style) ?? null,
    transition: async (_u, id, from: readonly LinkedInPostStatus[], patch: PostPatch) => {
      const r = [...rows.values()].find((x) => x.id === id);
      if (!r || !from.includes(r.status)) return null;
      const n = { ...r, ...patch } as StoredPost; rows.set(r.style, n); return n;
    },
    claimDue: async () => [],
  };
  const sent: string[] = [];
  const deps: PostDeps = {
    store, now: () => NOW,
    connection: async () => ({ token: "t", author: "urn:li:person:x", expiresAt: new Date(NOW.getTime() + 1e9) }),
    media: async () => new Uint8Array([1]),
    publish: async (i) => { sent.push(i.text); return { dryRun: false, urn: "urn:li:share:new", url: "https://www.linkedin.com/feed/update/urn:li:share:new/" }; },
    afterPublished: async () => {},
  };
  return { rows, deps, sent };
}

describe("old single-draft projects become per-variant cards", () => {
  it("creates one row per variant, keeping each text and the project's media", () => {
    const plan = planPostSync([], oldDraft, FILES, null);
    expect(plan.inserts.map((i) => i.style)).toEqual(["story", "technical", "short"]);
    expect(plan.inserts.map((i) => i.text)).toEqual(oldDraft.variants.map((v) => v.text));
    for (const i of plan.inserts) expect(i.attachments).toEqual(["media/screenshot-01.png"]);
    expect(plan.inserts.every((i) => i.status === undefined)).toBe(true); // nothing was posted: all drafts
  });

  it("the variant the post was RESOLVED to becomes a published row with its link, post id and real time; the others are drafts (never the one `selected` names)", () => {
    const plan = planPostSync([], oldDraft, FILES, POSTED);
    const by = Object.fromEntries(plan.inserts.map((i) => [i.style, i]));
    expect(oldDraft.selected).toBe("technical");
    expect(by.story).toMatchObject({ status: "published", post_url: POSTED.postUrl, post_urn: POSTED.postUrn, published_at: POSTED.publishedAt });
    expect(by.technical!.status).toBeUndefined();
    expect(by.short!.status).toBeUndefined();
    expect(by.technical!.post_url).toBeUndefined();
  });

  it("an already-existing DRAFT row is updated to published when the post is resolved to it; a row the person changed is left alone", () => {
    const rows = ["story", "technical", "short"].map((st) => ({ id: `row-${st}`, style: st as LinkedInStyle, text: oldDraft.variants.find((v) => v.style === st)!.text, generated_text: oldDraft.variants.find((v) => v.style === st)!.text, status: "draft" as const, attachments: ["media/screenshot-01.png"] }));
    const plan = planPostSync(rows, oldDraft, FILES, POSTED);
    expect(plan.updates).toEqual([{ id: "row-story", patch: { status: "published", post_url: POSTED.postUrl, post_urn: POSTED.postUrn, published_at: POSTED.publishedAt } }]);
    const scheduled = rows.map((r) => (r.style === "story" ? { ...r, status: "scheduled" as never } : r));
    expect(planPostSync(scheduled, oldDraft, FILES, POSTED).updates).toEqual([]);
  });

  it("with no confident match nothing is published: every variant is a draft", () => {
    const plan = planPostSync([], oldDraft, FILES, null);
    expect(plan.inserts.every((i) => i.status === undefined && i.post_url === undefined)).toBe(true);
  });

  it("the posted variant cannot be posted again, but the other two can (the buttons that were missing)", async () => {
    const { deps, sent, rows } = storeFrom(planPostSync([], oldDraft, FILES, POSTED).inserts);
    const again = await publishNow(deps, { userId: UID, projectId: PID, style: "story" }).then(() => null, (e: HttpError) => e);
    expect(again?.status).toBe(409);
    expect(again?.message).toMatch(/already published/);
    expect(sent).toEqual([]); // no duplicate went to LinkedIn
    await publishNow(deps, { userId: UID, projectId: PID, style: "technical" });
    await publishNow(deps, { userId: UID, projectId: PID, style: "short" });
    expect(sent).toHaveLength(2);
    expect([...rows.values()].map((r) => r.status)).toEqual(["published", "published", "published"]);
  });

  it("is idempotent: opening the project again changes nothing", () => {
    const first = planPostSync([], oldDraft, FILES, POSTED);
    const { rows } = storeFrom(first.inserts);
    const second = planPostSync([...rows.values()], oldDraft, FILES, POSTED);
    expect(second.inserts).toEqual([]);
    expect(second.updates).toEqual([]);
  });

  it("an old project whose media files are gone still gets cards (no attachments) instead of failing", () => {
    const plan = planPostSync([], oldDraft, [], POSTED);
    expect(plan.inserts).toHaveLength(3);
    for (const i of plan.inserts) expect(i.attachments).toEqual([]);
  });
});

describe("LinkedIn connection state (drives the Connect LinkedIn prompt)", () => {
  it("no connection, expired and connected are told apart", () => {
    expect(connectionState(null, NOW)).toBe("not_connected");
    expect(connectionState(undefined, NOW)).toBe("not_connected");
    expect(connectionState({ expires_at: "2026-11-30T00:00:00Z" }, NOW)).toBe("expired");
    expect(connectionState({ expires_at: NOW.toISOString() }, NOW)).toBe("expired");
    expect(connectionState({ expires_at: "2027-01-22T17:27:05.978+00:00" }, NOW)).toBe("connected");
  });
});

const migrations = (f: string) => fs.readFileSync(path.join(__dirname, "../../../supabase/migrations", f), "utf8");

describe("migration 0004 no longer guesses which variant an old post was", () => {
  const sql = migrations("0004_post_variants.sql");
  const backfill = sql.slice(sql.indexOf("insert into public.linkedin_posts"));
  it("turns each variant of an old draft into a DRAFT row, only for allowed styles and sizes", () => {
    expect(backfill).toMatch(/jsonb_array_elements\(/);
    expect(backfill).toMatch(/v\.value ->> 'style' in \('story', 'technical', 'short'\)/);
    expect(backfill).toMatch(/char_length\(coalesce\(v\.value ->> 'text', ''\)\) between 1 and 3000/);
  });
  it("never marks anything published and never reads the old `selected` field (the bug)", () => {
    expect(backfill).not.toMatch(/'published'/);
    expect(backfill).not.toMatch(/linkedin ->> 'selected'/);
    expect(backfill).not.toMatch(/post_url/);
    expect(backfill).not.toMatch(/linkedin_post_url/);
  });
  it("never overwrites an existing row, and runs after the table exists", () => {
    expect(backfill).toMatch(/on conflict \(project_id, style\) do nothing/);
    expect(sql.indexOf("create table if not exists public.linkedin_posts")).toBeLessThan(sql.indexOf("insert into public.linkedin_posts"));
  });
});

describe("migration 0005 corrects the wrongly published variant", () => {
  const sql = migrations("0005_fix_published_marks.sql");
  it("undoes the old guesses only: published rows Shipnote never sent (no attempts, no post id) that carry a link", () => {
    expect(sql).toMatch(/where status = 'published' and attempts = 0 and post_urn is null and post_url is not null/);
    expect(sql).toMatch(/set status = 'draft', post_url = null, post_urn = null, published_at = null/);
  });
  it("re-assigns the real post: story for the shipnote project, technical for sample-app, with id, link and the time from the post id", () => {
    expect(sql).toMatch(/project_id = '4c89b6ef-3d12-450e-8a6e-eeb014fd187b' and style = 'story' and status = 'draft'/);
    expect(sql).toMatch(/post_urn = 'urn:li:ugcPost:7530944586077306881', published_at = '2026-11-24T10:45:07\.505Z'/);
    expect(sql).toMatch(/project_id = '35c9ea6d-77e9-4e5b-a562-5fbe3d07c96d' and style = 'technical' and status = 'draft'/);
    expect(sql).toMatch(/post_urn = 'urn:li:ugcPost:7530683626582130688', published_at = '2026-11-23T17:28:09\.913Z'/);
  });
  it("does not touch rows that are already correct (so it is safe after the data was fixed in the app, and safe to re-run)", () => {
    // the reset skips anything with a post id; the re-assignments only change draft rows
    expect((sql.match(/and status = 'draft';/g) ?? []).length).toBe(2);
    expect(sql).toMatch(/add column if not exists past_post_dismissed_at/);
  });
});
