import { beforeEach, describe, expect, it } from "vitest";
import { LinkedInDraftSchema, type LinkedInPostStatus, type LinkedInStyle } from "@shipnote/shared";
import { HttpError } from "./httpError";
import { LinkedInError, type PublishInput, type PublishResult } from "./linkedin";
import { editPost, markNotPublished, markPublished, planPostSync, publishNow, runDuePosts, schedulePost, toClient, unschedulePost, type LinkedInConnection, type PostDeps, type PostPatch, type PostStore, type StoredPost } from "./posts";
import { cronAuthorized } from "./cronAuth";
import { DAY_MS, HOUR_MS } from "./schedule";

const NOW = new Date("2026-12-01T12:00:00Z");
const U = "user-1";
const P = "project-1";
const STYLES: LinkedInStyle[] = ["story", "technical", "short"];

function row(style: LinkedInStyle, over: Partial<StoredPost> = {}, user = U, project = P): StoredPost {
  return {
    id: `${user}:${project}:${style}`, user_id: user, project_id: project, style, text: `Post text for the ${style} variant.`, generated_text: `Post text for the ${style} variant.`,
    attachments: ["media/screenshot-01.png"], status: "draft", scheduled_at: null, timezone: null, confirmed_at: null, published_at: null, post_url: null, post_urn: null,
    error: null, error_code: null, attempts: 0, locked_at: null, updated_at: NOW.toISOString(), ...over,
  };
}

/** In-memory store with the same semantics as the SQL: conditional transitions, atomic claim of due posts. */
class MemStore implements PostStore {
  rows = new Map<string, StoredPost>();
  constructor(rows: StoredPost[]) { rows.forEach((r) => this.rows.set(r.id, r)); }
  now = () => NOW;
  async list(userId: string, projectId: string) { return [...this.rows.values()].filter((r) => r.user_id === userId && r.project_id === projectId); }
  async get(userId: string, projectId: string, style: LinkedInStyle) { return (await this.list(userId, projectId)).find((r) => r.style === style) ?? null; }
  async transition(userId: string, id: string, from: readonly LinkedInPostStatus[], patch: PostPatch) {
    await Promise.resolve(); // yield, like a real round trip, so racing callers interleave
    const r = this.rows.get(id);
    if (!r || r.user_id !== userId || !from.includes(r.status)) return null;
    const next = { ...r, ...patch } as StoredPost;
    this.rows.set(id, next);
    return next;
  }
  async claimDue(max: number) {
    await Promise.resolve();
    const due = [...this.rows.values()].filter((r) => r.status === "scheduled" && r.confirmed_at && r.scheduled_at && new Date(r.scheduled_at) <= this.now()).sort((a, b) => a.scheduled_at!.localeCompare(b.scheduled_at!)).slice(0, max);
    return due.map((r) => { const n = { ...r, status: "publishing" as const, locked_at: this.now().toISOString(), attempts: r.attempts + 1, error: null, error_code: null }; this.rows.set(r.id, n); return n; });
  }
  status(style: LinkedInStyle, user = U, project = P) { return this.rows.get(`${user}:${project}:${style}`)!; }
}

interface Harness { store: MemStore; deps: PostDeps; published: PublishInput[]; sent: string[]; projectPublished: string[]; projectUnpublished: string[]; setConn: (c: LinkedInConnection | null | ((u: string) => LinkedInConnection | null)) => void; failWith: (e: Error | null) => void; missingMedia: (v: boolean) => void; clock: { now: Date } }

function harness(rows: StoredPost[]): Harness {
  const store = new MemStore(rows);
  const clock = { now: NOW };
  store.now = () => clock.now;
  const published: PublishInput[] = [];
  const projectPublished: string[] = [];
  const projectUnpublished: string[] = [];
  let conn: LinkedInConnection | null | ((u: string) => LinkedInConnection | null) = { token: "tok", author: "urn:li:person:abc", expiresAt: new Date(NOW.getTime() + 30 * DAY_MS) };
  let fail: Error | null = null;
  let noMedia = false;
  let n = 0;
  const deps: PostDeps = {
    store,
    now: () => clock.now,
    connection: async (u) => (typeof conn === "function" ? conn(u) : conn),
    media: async () => { if (noMedia) throw new Error("not found"); return new Uint8Array([1, 2, 3]); },
    publish: async (i): Promise<PublishResult> => {
      published.push(i);
      await Promise.resolve();
      if (fail) throw fail;
      if (i.dryRun) return { dryRun: true, request: { method: "POST", url: "https://api.linkedin.com/rest/posts", headers: {}, body: {} }, uploaded: { video: null, images: [] } };
      n++;
      return { dryRun: false, urn: `urn:li:share:${n}`, url: `https://www.linkedin.com/feed/update/urn:li:share:${n}/` };
    },
    afterPublished: async (p) => { projectPublished.push(p.id); },
    afterUnpublished: async (_u, projectId) => { projectUnpublished.push(projectId); },
  };
  return { store, deps, published, sent: [], projectPublished, projectUnpublished, setConn: (c) => { conn = c; }, failWith: (e) => { fail = e; }, missingMedia: (v) => { noMedia = v; }, clock };
}

const ref = (style: LinkedInStyle, userId = U) => ({ userId, projectId: P, style });
const threeDrafts = () => STYLES.map((s) => row(s));
const err = async (p: Promise<unknown>) => p.then(() => { throw new Error("expected a failure"); }, (e: unknown) => e as HttpError);
const inDays = (d: number, h = 9) => new Date(NOW.getTime() + d * DAY_MS + (h - 12) * HOUR_MS);

describe("publishing one variant leaves the others publishable", () => {
  it("publishes only the chosen variant; the other two stay drafts and can be published afterwards", async () => {
    const h = harness(threeDrafts());
    const r = await publishNow(h.deps, ref("story"));
    expect("post" in r && r.post.status).toBe("published");
    expect(h.store.status("story")).toMatchObject({ status: "published", post_url: expect.stringContaining("linkedin.com/feed/update/"), published_at: NOW.toISOString() });
    expect(h.store.status("technical").status).toBe("draft");
    expect(h.store.status("short").status).toBe("draft");
    expect(h.store.status("technical").post_url).toBeNull();
    // the others are still fully publishable, each with its own text
    await publishNow(h.deps, ref("technical"));
    await publishNow(h.deps, ref("short"));
    expect(STYLES.map((s) => h.store.status(s).status)).toEqual(["published", "published", "published"]);
    expect(new Set(STYLES.map((s) => h.store.status(s).post_url)).size).toBe(3);
    expect(h.published.map((p) => p.text)).toEqual(STYLES.map((s) => `Post text for the ${s} variant.`));
  });

  it("each card publishes its own media", async () => {
    const h = harness([row("story", { attachments: ["media/screenshot-01.png", "media/screenshot-02.png"] }), row("technical", { attachments: ["media/walkthrough.mp4"] }), row("short", { attachments: [] })]);
    await publishNow(h.deps, ref("story"));
    await publishNow(h.deps, ref("technical"));
    await publishNow(h.deps, ref("short"));
    expect(h.published.map((p) => [p.images.length, p.video ? 1 : 0])).toEqual([[2, 0], [0, 1], [0, 0]]);
  });

  it("a published post cannot be published again", async () => {
    const h = harness(threeDrafts());
    await publishNow(h.deps, ref("story"));
    const e = await err(publishNow(h.deps, ref("story")));
    expect(e).toBeInstanceOf(HttpError);
    expect(e.status).toBe(409);
    expect(e.message).toMatch(/already published/);
    expect(h.published.filter((p) => !p.dryRun)).toHaveLength(1);
  });

  it("a double click publishes once", async () => {
    const h = harness(threeDrafts());
    const results = await Promise.allSettled([publishNow(h.deps, ref("story")), publishNow(h.deps, ref("story"))]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(h.published.filter((p) => !p.dryRun)).toHaveLength(1);
  });

  it("a failed publish puts the post back as it was and does not touch the others", async () => {
    const h = harness(threeDrafts());
    h.failWith(new LinkedInError(401, "invalid token", "token check"));
    const e = await err(publishNow(h.deps, ref("story")));
    expect(e.code).toBe("LINKEDIN_RECONNECT");
    expect(h.store.status("story")).toMatchObject({ status: "draft", locked_at: null, post_url: null });
    expect(h.store.status("technical").status).toBe("draft");
    // after reconnecting, the same post publishes fine
    h.failWith(null);
    expect((await publishNow(h.deps, ref("story")) as { post: StoredPost }).post.status).toBe("published");
  });

  it("a dry run changes nothing and never reaches the public POST", async () => {
    const h = harness(threeDrafts());
    const r = await publishNow(h.deps, ref("story"), { dryRun: true });
    expect("dryRun" in r && r.dryRun).toBe(true);
    expect(h.published).toHaveLength(1);
    expect(h.published[0]!.dryRun).toBe(true);
    expect(h.store.status("story")).toMatchObject({ status: "draft", attempts: 0 });
    expect(h.projectPublished).toEqual([]);
  });

  it("marks the project as published through afterPublished, and a bookkeeping failure never undoes the post", async () => {
    const h = harness(threeDrafts());
    await publishNow(h.deps, ref("story"));
    expect(h.projectPublished).toEqual([`${U}:${P}:story`]);
    h.deps.afterPublished = async () => { throw new Error("db down"); };
    const r = await publishNow(h.deps, ref("short"));
    expect("post" in r && r.post.status).toBe("published");
  });

  it("never lets one user touch another user's post", async () => {
    const h = harness([...threeDrafts(), ...STYLES.map((s) => row(s, {}, "user-2"))]);
    const e = await err(publishNow(h.deps, { userId: "user-2", projectId: "other-project", style: "story" }));
    expect(e.status).toBe(404);
    expect(h.store.status("story", "user-2").status).toBe("draft");
  });
});

describe("scheduling", () => {
  let h: Harness;
  beforeEach(() => { h = harness(threeDrafts()); });

  it("schedules one variant with the time, timezone and confirmation, leaving the others alone", async () => {
    const at = inDays(3);
    const { post, warnings } = await schedulePost(h.deps, ref("story"), { scheduledAt: at, timezone: "Europe/London" });
    expect(post).toMatchObject({ status: "scheduled", scheduled_at: at.toISOString(), timezone: "Europe/London", confirmed_at: NOW.toISOString() });
    expect(warnings).toEqual([]);
    expect(h.store.status("technical").status).toBe("draft");
    expect(h.published).toHaveLength(0); // scheduling never contacts LinkedIn
  });

  it("warns when two posts are less than 24 hours apart, and still schedules", async () => {
    await schedulePost(h.deps, ref("story"), { scheduledAt: inDays(3), timezone: "Europe/London" });
    const { post, warnings } = await schedulePost(h.deps, ref("technical"), { scheduledAt: inDays(3, 20), timezone: "Europe/London" });
    expect(post.status).toBe("scheduled");
    expect(warnings).toEqual([{ style: "story", kind: "scheduled", hours: 11 }]);
  });

  it("does not warn at 24 hours or more, and counts published posts too", async () => {
    await schedulePost(h.deps, ref("story"), { scheduledAt: inDays(3), timezone: "UTC" });
    expect((await schedulePost(h.deps, ref("technical"), { scheduledAt: inDays(4), timezone: "UTC" })).warnings).toEqual([]);
    await publishNow(h.deps, ref("short"));
    const w = (await schedulePost(h.deps, ref("technical"), { scheduledAt: inDays(0, 18), timezone: "UTC" })).warnings;
    expect(w).toEqual([{ style: "short", kind: "published", hours: 6 }]);
  });

  it("rejects times in the past, too soon, or too far ahead, and unknown timezones", async () => {
    expect((await err(schedulePost(h.deps, ref("story"), { scheduledAt: new Date(NOW.getTime() - HOUR_MS), timezone: "UTC" }))).status).toBe(400);
    expect((await err(schedulePost(h.deps, ref("story"), { scheduledAt: new Date(NOW.getTime() + 30_000), timezone: "UTC" }))).message).toMatch(/future/);
    expect((await err(schedulePost(h.deps, ref("story"), { scheduledAt: inDays(500), timezone: "UTC" }))).message).toMatch(/next year/);
    expect((await err(schedulePost(h.deps, ref("story"), { scheduledAt: inDays(2), timezone: "Mars/Olympus" }))).message).toMatch(/timezone/i);
    expect(h.store.status("story").status).toBe("draft");
  });

  it("can be rescheduled and unscheduled, but not once published", async () => {
    await schedulePost(h.deps, ref("story"), { scheduledAt: inDays(3), timezone: "UTC" });
    const re = await schedulePost(h.deps, ref("story"), { scheduledAt: inDays(5), timezone: "UTC" });
    expect(re.post.scheduled_at).toBe(inDays(5).toISOString());
    const back = await unschedulePost(h.deps, ref("story"));
    expect(back).toMatchObject({ status: "draft", scheduled_at: null, confirmed_at: null });
    expect((await err(unschedulePost(h.deps, ref("story")))).status).toBe(409);
    await publishNow(h.deps, ref("story"));
    expect((await err(schedulePost(h.deps, ref("story"), { scheduledAt: inDays(5), timezone: "UTC" }))).status).toBe(409);
  });

  it("a scheduled post is read-only until it is unscheduled", async () => {
    await schedulePost(h.deps, ref("story"), { scheduledAt: inDays(3), timezone: "UTC" });
    const e = await err(editPost(h.deps, ref("story"), { text: "changed after confirming", validFiles: [] }));
    expect(e.status).toBe(409);
    expect(e.message).toMatch(/Unschedule/);
    await unschedulePost(h.deps, ref("story"));
    expect((await editPost(h.deps, ref("story"), { text: "changed after unscheduling", validFiles: [] })).text).toBe("changed after unscheduling");
  });
});

describe("editing a variant", () => {
  const files = ["media/screenshot-01.png", "media/screenshot-02.png", "media/walkthrough.mp4", "media/walkthrough.gif"];
  it("edits text and media of one post only", async () => {
    const h = harness(threeDrafts());
    const p = await editPost(h.deps, ref("short"), { text: "  New short text.  ", attachments: ["media/walkthrough.mp4"], validFiles: files });
    expect(p).toMatchObject({ text: "New short text.", attachments: ["media/walkthrough.mp4"] });
    expect(h.store.status("story").attachments).toEqual(["media/screenshot-01.png"]);
    expect(h.store.status("story").text).toBe("Post text for the story variant.");
  });
  it("validates text and attachments", async () => {
    const h = harness(threeDrafts());
    expect((await err(editPost(h.deps, ref("story"), { text: "   ", validFiles: files }))).status).toBe(400);
    expect((await err(editPost(h.deps, ref("story"), { text: "x".repeat(3001), validFiles: files }))).message).toMatch(/3000/);
    expect((await err(editPost(h.deps, ref("story"), { attachments: ["media/nope.png"], validFiles: files }))).status).toBe(400);
    expect((await err(editPost(h.deps, ref("story"), { attachments: ["media/walkthrough.gif"], validFiles: files }))).status).toBe(400);
    expect((await err(editPost(h.deps, ref("story"), { attachments: ["a.mp4", "b.mp4"], validFiles: ["a.mp4", "b.mp4"] }))).message).toMatch(/one video/);
    const many = Array.from({ length: 10 }, (_, i) => `m/${i}.png`);
    expect((await err(editPost(h.deps, ref("story"), { attachments: many, validFiles: many }))).message).toMatch(/up to 9/);
  });
  it("a published post is not editable", async () => {
    const h = harness(threeDrafts());
    await publishNow(h.deps, ref("story"));
    expect((await err(editPost(h.deps, ref("story"), { text: "rewrite history", validFiles: files }))).status).toBe(409);
    expect(h.store.status("story").text).toBe("Post text for the story variant.");
  });
});

describe("cron: publishing due posts", () => {
  const scheduled = (style: LinkedInStyle, at: Date, over: Partial<StoredPost> = {}, user = U) =>
    row(style, { status: "scheduled", scheduled_at: at.toISOString(), confirmed_at: new Date(NOW.getTime() - DAY_MS).toISOString(), timezone: "UTC", ...over }, user);

  it("publishes due posts, leaves future posts and drafts alone", async () => {
    const h = harness([scheduled("story", new Date(NOW.getTime() - 10 * 60_000)), scheduled("technical", inDays(2)), row("short")]);
    const s = await runDuePosts(h.deps);
    expect(s).toMatchObject({ claimed: 1, published: 1, failed: 0, needsReconnect: 0 });
    expect(h.store.status("story")).toMatchObject({ status: "published", post_url: expect.stringContaining("linkedin"), attempts: 1, error: null });
    expect(h.store.status("technical").status).toBe("scheduled");
    expect(h.store.status("short").status).toBe("draft");
    expect(h.projectPublished).toEqual([`${U}:${P}:story`]);
    // nothing left to do on the next run
    expect(await runDuePosts(h.deps)).toMatchObject({ claimed: 0, published: 0 });
    expect(h.published).toHaveLength(1);
  });

  it("publishes each due post with its own text and media", async () => {
    const past = new Date(NOW.getTime() - 60_000);
    const h = harness([scheduled("story", past, { attachments: ["media/a.png", "media/b.png"] }), scheduled("short", past, { attachments: [] })]);
    await runDuePosts(h.deps);
    expect(h.published.map((p) => [p.text, p.images.length])).toEqual([["Post text for the story variant.", 2], ["Post text for the short variant.", 0]]);
  });

  it("never publishes an unconfirmed post, even if its time has passed", async () => {
    const h = harness([scheduled("story", new Date(NOW.getTime() - 60_000), { confirmed_at: null })]);
    expect((await runDuePosts(h.deps)).claimed).toBe(0);
    expect(h.published).toHaveLength(0);
  });

  it("two overlapping runs publish each post exactly once", async () => {
    const past = new Date(NOW.getTime() - 60_000);
    const h = harness(STYLES.map((s) => scheduled(s, past)));
    const [a, b] = await Promise.all([runDuePosts(h.deps), runDuePosts(h.deps)]);
    expect(a.published + b.published).toBe(3);
    expect(h.published.filter((p) => !p.dryRun)).toHaveLength(3);
    expect(STYLES.every((s) => h.store.status(s).status === "published")).toBe(true);
  });

  describe("expired token handling", () => {
    const due = () => new Date(NOW.getTime() - 60_000);

    it("an expired connection marks the post 'needs reconnect' without calling LinkedIn", async () => {
      const h = harness([scheduled("story", due()), scheduled("technical", due())]);
      h.setConn({ token: "old", author: "urn:li:person:abc", expiresAt: new Date(NOW.getTime() - HOUR_MS) });
      const s = await runDuePosts(h.deps);
      expect(s).toMatchObject({ claimed: 2, published: 0, needsReconnect: 2 });
      expect(h.published).toHaveLength(0);
      expect(h.store.status("story")).toMatchObject({ status: "needs_reconnect", error_code: "LINKEDIN_RECONNECT", locked_at: null });
      expect(h.store.status("story").error).toMatch(/Reconnect LinkedIn/);
      expect(h.store.status("story").error).not.toMatch(/old/);
    });

    it("a token LinkedIn rejects (401) also becomes 'needs reconnect'", async () => {
      const h = harness([scheduled("story", due())]);
      h.failWith(new LinkedInError(401, "token revoked", "token check"));
      expect(await runDuePosts(h.deps)).toMatchObject({ needsReconnect: 1, failed: 0 });
      expect(h.store.status("story")).toMatchObject({ status: "needs_reconnect", error_code: "LINKEDIN_RECONNECT" });
    });

    it("no connection at all is 'needs reconnect' too", async () => {
      const h = harness([scheduled("story", due())]);
      h.setConn(null);
      await runDuePosts(h.deps);
      expect(h.store.status("story")).toMatchObject({ status: "needs_reconnect", error_code: "LINKEDIN_NOT_CONNECTED" });
    });

    it("is not retried automatically, and the person can retry after reconnecting", async () => {
      const h = harness([scheduled("story", due())]);
      h.setConn(null);
      await runDuePosts(h.deps);
      expect((await runDuePosts(h.deps)).claimed).toBe(0); // not picked up again
      h.setConn({ token: "fresh", author: "urn:li:person:abc", expiresAt: new Date(NOW.getTime() + 30 * DAY_MS) });
      const r = await publishNow(h.deps, ref("story")); // the Retry button
      expect("post" in r && r.post.status).toBe("published");
      expect(h.store.status("story")).toMatchObject({ status: "published", error: null, error_code: null });
    });

    it("one person's expired token does not stop another person's post", async () => {
      const h = harness([scheduled("story", due()), scheduled("story", due(), {}, "user-2")]);
      h.setConn((u) => (u === U ? { token: "old", author: "a", expiresAt: new Date(NOW.getTime() - HOUR_MS) } : { token: "ok", author: "b", expiresAt: new Date(NOW.getTime() + DAY_MS) }));
      const s = await runDuePosts(h.deps);
      expect(s).toMatchObject({ claimed: 2, published: 1, needsReconnect: 1 });
      expect(h.store.status("story", U).status).toBe("needs_reconnect");
      expect(h.store.status("story", "user-2").status).toBe("published");
    });
  });

  describe("other failures", () => {
    const due = () => new Date(NOW.getTime() - 60_000);

    it("a LinkedIn error marks the post failed with a plain message, and is not retried blindly", async () => {
      const h = harness([scheduled("story", due())]);
      h.failWith(new LinkedInError(500, "boom", "create post"));
      expect(await runDuePosts(h.deps)).toMatchObject({ failed: 1, published: 0 });
      expect(h.store.status("story")).toMatchObject({ status: "failed", error_code: "LINKEDIN_ERROR", locked_at: null });
      expect(h.store.status("story").error).toMatch(/LinkedIn could not complete/);
      expect((await runDuePosts(h.deps)).claimed).toBe(0);
      expect(h.published).toHaveLength(1); // one attempt only
    });

    it("rate limiting and permission problems get their own messages", async () => {
      const h = harness([scheduled("story", due()), scheduled("technical", due())]);
      h.failWith(new LinkedInError(429, "slow down", "create post"));
      await runDuePosts(h.deps);
      expect(h.store.status("story")).toMatchObject({ status: "failed", error_code: "LINKEDIN_RATE_LIMITED" });
    });

    it("missing media fails the post with a clear message", async () => {
      const h = harness([scheduled("story", due())]);
      h.missingMedia(true);
      await runDuePosts(h.deps);
      expect(h.store.status("story")).toMatchObject({ status: "failed", error_code: "MEDIA_MISSING" });
      expect(h.published).toHaveLength(0);
    });

    it("a post that missed its time by more than 2 days is not published late", async () => {
      const h = harness([scheduled("story", new Date(NOW.getTime() - 3 * DAY_MS)), scheduled("technical", new Date(NOW.getTime() - 2 * HOUR_MS))]);
      const s = await runDuePosts(h.deps);
      expect(s).toMatchObject({ published: 1, failed: 1 });
      expect(h.store.status("story")).toMatchObject({ status: "failed", error_code: "MISSED" });
      expect(h.store.status("technical").status).toBe("published");
    });

    it("hands back posts it has no time left for, untouched, for the next run", async () => {
      const h = harness([scheduled("story", due()), scheduled("technical", due())]);
      const orig = h.deps.publish;
      h.deps.publish = async (i) => { h.clock.now = new Date(h.clock.now.getTime() + 60_000); return orig(i); }; // each publish "takes" a minute
      const s = await runDuePosts(h.deps, { budgetMs: 30_000 });
      expect(s).toMatchObject({ published: 1, skipped: 1 });
      const left = STYLES.map((x) => h.store.status(x)).find((r) => r.status === "scheduled")!;
      expect(left).toMatchObject({ status: "scheduled", locked_at: null, attempts: 0 });
      h.deps.publish = orig;
      expect((await runDuePosts(h.deps)).published).toBe(1);
    });

    it("the user can retry a failed post with Publish now", async () => {
      const h = harness([scheduled("story", due())]);
      h.failWith(new LinkedInError(502, "bad gateway", "create post"));
      await runDuePosts(h.deps);
      expect(h.store.status("story").status).toBe("failed");
      h.failWith(null);
      expect(((await publishNow(h.deps, ref("story"))) as { post: StoredPost }).post.status).toBe("published");
    });

    it("a failed retry keeps the failure on the card", async () => {
      const h = harness([scheduled("story", due())]);
      h.failWith(new LinkedInError(502, "bad gateway", "create post"));
      await runDuePosts(h.deps);
      const before = h.store.status("story");
      await err(publishNow(h.deps, ref("story")));
      expect(h.store.status("story")).toMatchObject({ status: "failed", error: before.error, error_code: before.error_code });
    });
  });
});

describe("keeping rows in step with the generated variants", () => {
  const draft = LinkedInDraftSchema.parse({
    variants: [{ style: "story", text: "A new story text from a re-run of the CLI." }, { style: "technical", text: "A new technical text from a re-run of the CLI." }, { style: "short", text: "A new short text from a re-run of the CLI." }],
    selected: "story", attachments: ["media/screenshot-01.png", "media/walkthrough.mp4"],
  });
  const files = ["media/screenshot-01.png", "media/screenshot-02.png", "media/walkthrough.mp4"];

  it("creates one row per variant with the default media", () => {
    const plan = planPostSync([], draft, files);
    expect(plan.inserts.map((i) => i.style)).toEqual(["story", "technical", "short"]);
    expect(plan.inserts[0]).toMatchObject({ text: draft.variants[0]!.text, generated_text: draft.variants[0]!.text, attachments: ["media/screenshot-01.png", "media/walkthrough.mp4"] });
    expect(plan.updates).toEqual([]);
  });
  it("an unedited draft follows a CLI re-run; edited, scheduled and published posts are never overwritten", () => {
    const existing = [
      row("story", { text: "old", generated_text: "old" }),
      row("technical", { text: "my own edit", generated_text: "old technical" }),
      row("short", { status: "published", text: "old", generated_text: "old" }),
    ];
    const plan = planPostSync(existing, draft, files);
    expect(plan.inserts).toEqual([]);
    expect(plan.updates).toEqual([{ id: existing[0]!.id, patch: { text: draft.variants[0]!.text, generated_text: draft.variants[0]!.text } }]);
  });
  it("drops attachments that no longer exist from drafts, falling back to the defaults", () => {
    const existing = [row("story", { text: draft.variants[0]!.text, generated_text: draft.variants[0]!.text, attachments: ["media/gone.png"] }), row("technical", { text: draft.variants[1]!.text, generated_text: draft.variants[1]!.text, attachments: ["media/screenshot-02.png", "media/gone.png"] })];
    const plan = planPostSync(existing, draft, files);
    expect(plan.updates).toContainEqual({ id: existing[0]!.id, patch: { attachments: ["media/screenshot-01.png", "media/walkthrough.mp4"] } });
    expect(plan.updates).toContainEqual({ id: existing[1]!.id, patch: { attachments: ["media/screenshot-02.png"] } });
  });
  it("only sends the browser what it needs", () => {
    const c = toClient(row("story", { locked_at: NOW.toISOString() }));
    expect(c).not.toHaveProperty("user_id");
    expect(c).not.toHaveProperty("locked_at");
    expect(c).not.toHaveProperty("generated_text");
    expect(c).toMatchObject({ style: "story", status: "draft" });
  });
});

describe("cron endpoint authorization", () => {
  const secret = "s3cret-value-of-sufficient-length";
  it("accepts only the exact bearer secret", () => {
    expect(cronAuthorized(`Bearer ${secret}`, secret)).toBe(true);
    expect(cronAuthorized(`Bearer ${secret}x`, secret)).toBe(false);
    expect(cronAuthorized(secret, secret)).toBe(false);
    expect(cronAuthorized(null, secret)).toBe(false);
    expect(cronAuthorized("", secret)).toBe(false);
  });
  it("fails closed when no secret (or a weak one) is configured", () => {
    expect(cronAuthorized("Bearer ", undefined)).toBe(false);
    expect(cronAuthorized("Bearer ", "")).toBe(false);
    expect(cronAuthorized("Bearer short", "short")).toBe(false);
  });
});

describe("marking a variant as already published, or not (manual override)", () => {
  const LINK = "https://www.linkedin.com/feed/update/urn:li:ugcPost:7530944586077306881/";

  it("Mark as already published records it and NEVER sends anything to LinkedIn", async () => {
    const h = harness(threeDrafts());
    const p = await markPublished(h.deps, ref("story"), { link: LINK });
    expect(p).toMatchObject({ status: "published", post_url: LINK, post_urn: "urn:li:ugcPost:7530944586077306881", published_at: "2026-11-24T10:45:07.505Z", scheduled_at: null, confirmed_at: null });
    expect(h.published).toHaveLength(0); // no publish, not even a dry run: LinkedIn was never contacted
    expect(h.projectPublished).toEqual([`${U}:${P}:story`]);
  });

  it("the other variants are untouched and still publishable", async () => {
    const h = harness(threeDrafts());
    await markPublished(h.deps, ref("story"), { link: LINK });
    expect(h.store.status("technical").status).toBe("draft");
    expect(h.store.status("short").status).toBe("draft");
    await publishNow(h.deps, ref("technical"));
    expect(h.published.filter((x) => !x.dryRun)).toHaveLength(1);
    expect(h.store.status("technical").status).toBe("published");
  });

  it("the link is optional; without it there is no link and the time is now", async () => {
    const h = harness(threeDrafts());
    const p = await markPublished(h.deps, ref("short"));
    expect(p).toMatchObject({ status: "published", post_url: null, post_urn: null, published_at: NOW.toISOString() });
    await expect(markPublished(h.deps, ref("technical"), { link: "   " })).resolves.toMatchObject({ post_url: null });
  });

  it("refuses a link that is not a LinkedIn post link, and changes nothing", async () => {
    const h = harness(threeDrafts());
    for (const bad of ["not a link", "https://example.com/feed/update/urn:li:share:7123456789012345678/", "https://www.linkedin.com/in/someone"]) {
      const e = await err(markPublished(h.deps, ref("story"), { link: bad }));
      expect(e.status).toBe(400);
      expect(e.code).toBe("BAD_POST_LINK");
    }
    expect(h.store.status("story").status).toBe("draft");
  });

  it("an already-marked or already-published post cannot be marked again, and cannot then be posted (no duplicate)", async () => {
    const h = harness(threeDrafts());
    await markPublished(h.deps, ref("story"), { link: LINK });
    expect((await err(markPublished(h.deps, ref("story"), { link: LINK }))).status).toBe(409);
    expect((await err(publishNow(h.deps, ref("story")))).status).toBe(409);
    expect(h.published).toHaveLength(0);
  });

  it("a scheduled post marked as published drops its schedule, so the cron never posts it a second time", async () => {
    const h = harness(threeDrafts());
    await schedulePost(h.deps, ref("story"), { scheduledAt: new Date(NOW.getTime() + 60_000 * 5), timezone: "UTC" });
    await markPublished(h.deps, ref("story"), { link: LINK });
    expect(h.store.status("story")).toMatchObject({ status: "published", scheduled_at: null, confirmed_at: null });
    h.clock.now = new Date(NOW.getTime() + DAY_MS);
    expect((await runDuePosts(h.deps)).claimed).toBe(0);
    expect(h.published).toHaveLength(0);
  });

  it("a failed post can be marked as published too (it actually went out)", async () => {
    const h = harness([row("story", { status: "failed", error: "LinkedIn could not complete", error_code: "LINKEDIN_ERROR" }), row("technical"), row("short")]);
    expect(await markPublished(h.deps, ref("story"), { link: LINK })).toMatchObject({ status: "published", error: null, error_code: null });
  });

  it("Mark as not published returns it to a draft, forgets the link, and does not touch LinkedIn or the other cards", async () => {
    const h = harness(threeDrafts());
    await markPublished(h.deps, ref("technical"), { link: LINK });
    await markPublished(h.deps, ref("story"), { link: "https://www.linkedin.com/feed/update/urn:li:share:7530944586077306882/" });
    const p = await markNotPublished(h.deps, ref("technical"));
    expect(p).toMatchObject({ status: "draft", post_url: null, post_urn: null, published_at: null });
    expect(h.store.status("story").status).toBe("published");
    expect(h.published).toHaveLength(0);
    expect(h.projectUnpublished).toEqual([]); // another variant is still published: the project stays published
  });

  it("when the last published variant is un-marked, the project stops being 'published'", async () => {
    const h = harness(threeDrafts());
    await markPublished(h.deps, ref("story"), { link: LINK });
    await markNotPublished(h.deps, ref("story"));
    expect(h.projectUnpublished).toEqual([P]);
  });

  it("an un-marked variant can be published again", async () => {
    const h = harness(threeDrafts());
    await markPublished(h.deps, ref("technical"), { link: LINK });
    await markNotPublished(h.deps, ref("technical"));
    const r = await publishNow(h.deps, ref("technical"));
    expect("post" in r && r.post.status).toBe("published");
  });

  it("only a published post can be marked not published", async () => {
    const h = harness(threeDrafts());
    expect((await err(markNotPublished(h.deps, ref("story")))).status).toBe(409);
  });

  it("one person cannot change another person's post", async () => {
    const h = harness([...threeDrafts(), ...STYLES.map((x) => row(x, {}, "user-2"))]);
    expect((await err(markPublished(h.deps, { userId: "user-2", projectId: "other-project", style: "story" }, { link: LINK }))).status).toBe(404);
    expect(h.store.status("story", "user-2").status).toBe("draft");
  });
});
