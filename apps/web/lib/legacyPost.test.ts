import { beforeEach, describe, expect, it, vi } from "vitest";
import { LinkedInDraftSchema, type LinkedInStyle } from "@shipnote/shared";

type Row = Record<string, unknown>;
const db: { rows: Row[]; writes: Array<{ op: string; patch?: Row }> } = { rows: [], writes: [] };

/** A small in-memory stand-in for the Supabase admin client, enough for ensureAndListPosts. */
function fakeAdmin() {
  return {
    from() {
      const filters: Array<(r: Row) => boolean> = [];
      let patch: Row | null = null;
      const b: Record<string, unknown> = {
        select: () => b,
        eq: (c: string, v: unknown) => { filters.push((r) => r[c] === v); return b; },
        update: (p: Row) => { patch = p; return b; },
        upsert: async (rows: Row[]) => {
          for (const r of rows) {
            if (db.rows.some((x) => x.project_id === r.project_id && x.style === r.style)) continue; // ignoreDuplicates
            db.rows.push({ id: `row-${db.rows.length + 1}`, status: "draft", scheduled_at: null, timezone: null, confirmed_at: null, published_at: null, post_url: null, post_urn: null, error: null, error_code: null, attempts: 0, locked_at: null, updated_at: "x", ...r });
          }
          db.writes.push({ op: "upsert" });
          return { error: null };
        },
        then: (resolve: (v: unknown) => unknown) => {
          const hit = db.rows.filter((r) => filters.every((f) => f(r)));
          if (patch) { hit.forEach((r) => Object.assign(r, patch)); db.writes.push({ op: "update", patch: patch! }); return Promise.resolve({ data: null, error: null }).then(resolve); }
          return Promise.resolve({ data: hit, error: null }).then(resolve);
        },
      };
      return b;
    },
  };
}
vi.mock("./supabase/server", async () => {
  const { HttpError } = await import("./httpError");
  return { HttpError, supabaseAdmin: () => fakeAdmin(), requireUser: vi.fn(), supabaseServer: vi.fn() };
});

import { ensureAndListPosts } from "./postStore";
import { parsePostText, resolveLegacyPost, type Resolution } from "./legacyPost";

const UID = "u1";
const PID = "p1";
const story = `This is for the developers who barely have the spare time to update their socials and portfolios after shipping something. I kept finishing projects and then never writing them up, so the work stayed invisible. Shipnote reads a finished project on your own machine, runs the app, captures real screenshots, and drafts a briefing, three LinkedIn posts, a portfolio entry and a CV line from what is actually in the code. You review every word before anything is published.

https://shipnote.example.app`;
const technical = "One choice in this tool I would defend in review: secrets are unreachable from the browser. The Anthropic key is encrypted with AES-256-GCM before it is stored, and only the server role can ever read the ciphertext, because the table has row level security enabled with no policies at all.";
const short = "Shipnote is a CLI and dashboard that reads a finished project and drafts your briefing, LinkedIn posts, portfolio entry and CV line. You approve every word.";
// the old record: `selected` says technical (it was highlighted when the draft was last saved), but the STORY was posted
const draft = LinkedInDraftSchema.parse({ variants: [{ style: "story", text: story }, { style: "technical", text: technical }, { style: "short", text: short }], selected: "technical", attachments: ["media/screenshot-02.png"] });
const FILES = ["media/screenshot-02.png"];
const postedStory = story.replace("\n\nhttps://shipnote.example.app", "\n#BuildInPublic #AI\n \n\nhttps://lnkd.in/e9pRMegs");
let n = 0;
const nextUrl = () => `https://www.linkedin.com/feed/update/urn:li:ugcPost:75309445860773068${String(80 + ++n).padStart(2, "0")}/`;
const by = (style: LinkedInStyle) => db.rows.find((r) => r.style === style)!;
const reset = () => { db.rows = []; db.writes = []; };
const fromText = (text: string | null) => (url: string, v: Parameters<typeof resolveLegacyPost>[1]) => resolveLegacyPost(url, v, async () => text);

describe("reading the post text from LinkedIn's public page", () => {
  it("reads og:description (either attribute order) and decodes entities", () => {
    expect(parsePostText('<head><meta property="og:description" content="Hello &amp; welcome &quot;friends&quot;&#39;s"></head>')).toBe('Hello & welcome "friends"\'s');
    expect(parsePostText('<meta content="Reversed order" property="og:description">')).toBe("Reversed order");
    expect(parsePostText('<meta name="description" content="Fallback text">')).toBe("Fallback text");
    expect(parsePostText("<html><body>no meta</body></html>")).toBeNull();
    expect(parsePostText('<meta property="og:description" content="">')).toBeNull();
  });
});

describe("resolving a past post to a variant", () => {
  it("a confident match returns the variant, its post id and the real posting time", async () => {
    const url = "https://www.linkedin.com/feed/update/urn:li:ugcPost:7530944586077306881/";
    const r = await resolveLegacyPost(url, draft.variants, async () => postedStory);
    expect(r.resolved).toMatchObject({ style: "story", postUrl: url, postUrn: "urn:li:ugcPost:7530944586077306881", publishedAt: "2026-11-24T10:45:07.505Z" });
  });
  it("says why when it cannot decide: no link, unreadable page, unrelated text, ambiguous", async () => {
    const url = nextUrl();
    expect(await resolveLegacyPost(null, draft.variants)).toMatchObject({ resolved: null, reason: "no_link" });
    expect(await resolveLegacyPost(url, draft.variants, async () => null)).toMatchObject({ resolved: null, reason: "unreadable" });
    expect(await resolveLegacyPost(url, draft.variants, async () => "Some unrelated post about gardening and tomatoes in the summer months.")).toMatchObject({ resolved: null, reason: "no_match" });
    const twins = [{ style: "story" as const, text: story }, { style: "technical" as const, text: story.replace("This is for", "This is also for") }];
    expect(await resolveLegacyPost(url, twins, async () => postedStory)).toMatchObject({ resolved: null, reason: "ambiguous" });
  });
});

describe("opening an old project: ensureAndListPosts", () => {
  beforeEach(reset);

  it("marks the variant that was ACTUALLY posted (story), not the one `selected` points at (technical)", async () => {
    const url = nextUrl();
    const r = (await ensureAndListPosts(UID, { id: PID, linkedin: draft, files: FILES, legacy: { postUrl: url, dismissed: false } }, fromText(postedStory)))!;
    expect(r.posts).toHaveLength(3);
    expect(by("story")).toMatchObject({ status: "published", post_url: url });
    expect(by("story").published_at).toMatch(/^2026-11-24T/); // the time embedded in the post id
    expect(by("technical").status).toBe("draft");
    expect(by("short").status).toBe("draft");
    expect(by("technical").post_url).toBeNull();
    expect(r.pastPost).toBeNull();
  });

  it("repairs rows that were wrongly marked: all drafts again + a past post -> story is marked published, technical stays a draft", async () => {
    const url = nextUrl();
    await ensureAndListPosts(UID, { id: PID, linkedin: draft, files: FILES }); // rows exist, all drafts, no legacy info
    expect(db.rows.every((r) => r.status === "draft")).toBe(true);
    const r = (await ensureAndListPosts(UID, { id: PID, linkedin: draft, files: FILES, legacy: { postUrl: url, dismissed: false } }, fromText(postedStory)))!;
    expect(by("story")).toMatchObject({ status: "published", post_url: url });
    expect(by("technical").status).toBe("draft");
    expect(r.pastPost).toBeNull();
  });

  it("AMBIGUOUS or unreadable: nothing is marked published, and the person is asked which version it was", async () => {
    for (const text of [null, "An unrelated post about something else entirely, nothing to do with any version."]) {
      reset();
      const url = nextUrl();
      const r = (await ensureAndListPosts(UID, { id: PID, linkedin: draft, files: FILES, legacy: { postUrl: url, dismissed: false } }, fromText(text)))!;
      expect(db.rows.map((x) => x.status)).toEqual(["draft", "draft", "draft"]);
      expect(r.pastPost).toEqual({ url });
    }
    reset();
    const url = nextUrl();
    const twins = LinkedInDraftSchema.parse({ ...draft, variants: [{ style: "story", text: story }, { style: "technical", text: story.replace("This is for", "This is also for") }, { style: "short", text: short }] });
    const r = (await ensureAndListPosts(UID, { id: PID, linkedin: twins, files: FILES, legacy: { postUrl: url, dismissed: false } }, fromText(postedStory)))!;
    expect(db.rows.every((x) => x.status === "draft")).toBe(true);
    expect(r.pastPost).toEqual({ url });
  });

  it("never defaults to the first variant or to `selected` when it cannot tell", async () => {
    const url = nextUrl();
    await ensureAndListPosts(UID, { id: PID, linkedin: draft, files: FILES, legacy: { postUrl: url, dismissed: false } }, fromText(null));
    expect(db.rows.filter((x) => x.status === "published")).toEqual([]);
  });

  it("once resolved it is not looked up again, and opening the project twice changes nothing", async () => {
    const url = nextUrl();
    const resolve = vi.fn(fromText(postedStory));
    await ensureAndListPosts(UID, { id: PID, linkedin: draft, files: FILES, legacy: { postUrl: url, dismissed: false } }, resolve);
    const snapshot = JSON.stringify(db.rows);
    const again = await ensureAndListPosts(UID, { id: PID, linkedin: draft, files: FILES, legacy: { postUrl: url, dismissed: false } }, resolve);
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(db.rows)).toBe(snapshot);
    expect(again!.pastPost).toBeNull();
  });

  it("a failed lookup is not repeated on every page load", async () => {
    const url = nextUrl();
    const resolve = vi.fn(fromText(null));
    await ensureAndListPosts(UID, { id: PID, linkedin: draft, files: FILES, legacy: { postUrl: url, dismissed: false } }, resolve);
    await ensureAndListPosts(UID, { id: PID, linkedin: draft, files: FILES, legacy: { postUrl: url, dismissed: false } }, resolve);
    expect(resolve).toHaveBeenCalledTimes(1);
  });

  it("a dismissed past post is neither looked up nor asked about again", async () => {
    const resolve = vi.fn<(u: string, v: Parameters<typeof resolveLegacyPost>[1]) => Promise<Resolution>>();
    const r = await ensureAndListPosts(UID, { id: PID, linkedin: draft, files: FILES, legacy: { postUrl: nextUrl(), dismissed: true } }, resolve);
    expect(resolve).not.toHaveBeenCalled();
    expect(r!.pastPost).toBeNull();
    expect(db.rows.every((x) => x.status === "draft")).toBe(true);
  });

  it("a project that was never posted needs no lookup and has no question", async () => {
    const resolve = vi.fn<(u: string, v: Parameters<typeof resolveLegacyPost>[1]) => Promise<Resolution>>();
    const r = await ensureAndListPosts(UID, { id: PID, linkedin: draft, files: FILES, legacy: { postUrl: null, dismissed: false } }, resolve);
    expect(resolve).not.toHaveBeenCalled();
    expect(r!.pastPost).toBeNull();
    expect(db.rows).toHaveLength(3);
  });

  it("a variant already published through Shipnote with that link counts as resolved", async () => {
    const url = nextUrl();
    await ensureAndListPosts(UID, { id: PID, linkedin: draft, files: FILES });
    Object.assign(by("short"), { status: "published", post_url: url, post_urn: "urn:li:share:1", attempts: 1 });
    const resolve = vi.fn<(u: string, v: Parameters<typeof resolveLegacyPost>[1]) => Promise<Resolution>>();
    const r = await ensureAndListPosts(UID, { id: PID, linkedin: draft, files: FILES, legacy: { postUrl: url, dismissed: false } }, resolve);
    expect(resolve).not.toHaveBeenCalled();
    expect(r!.pastPost).toBeNull();
  });
});
