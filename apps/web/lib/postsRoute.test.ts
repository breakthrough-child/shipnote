import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { LinkedInPostStatus, LinkedInStyle } from "@shipnote/shared";

vi.mock("@/lib/supabase/server", async () => {
  const { HttpError } = await import("@/lib/httpError");
  return { HttpError, requireUser: vi.fn(), supabaseAdmin: vi.fn(), supabaseServer: vi.fn() };
});
vi.mock("@/lib/postStore", () => ({ livePostDeps: vi.fn() }));

import { requireUser } from "@/lib/supabase/server";
import { livePostDeps } from "@/lib/postStore";
import type { PostDeps, StoredPost } from "@/lib/posts";
import { POST } from "@/app/api/projects/[id]/posts/[style]/route";
import { POST as pastPost } from "@/app/api/projects/[id]/past-post/route";

const UID = "u1";
const PID = "p1";
const LINK = "https://www.linkedin.com/feed/update/urn:li:ugcPost:7530944586077306881/";
const mk = (style: LinkedInStyle, status: LinkedInPostStatus = "draft"): StoredPost => ({ id: `r-${style}`, user_id: UID, project_id: PID, style, text: `Text of the ${style} variant, long enough.`, generated_text: "", attachments: [], status, scheduled_at: null, timezone: null, confirmed_at: null, published_at: null, post_url: status === "published" ? LINK : null, post_urn: null, error: null, error_code: null, attempts: 0, locked_at: null, updated_at: "x" });

let rows: StoredPost[];
let sent: number;
function setup(projectStatus: "draft" | "approved" | "published") {
  rows = [mk("story"), mk("technical"), mk("short")];
  sent = 0;
  const deps: PostDeps = {
    store: {
      list: async () => rows,
      get: async (_u, _p, style) => rows.find((r) => r.style === style) ?? null,
      transition: async (_u, id, from, patch) => { const r = rows.find((x) => x.id === id); if (!r || !from.includes(r.status)) return null; Object.assign(r, patch); return r; },
      claimDue: async () => [],
    },
    now: () => new Date("2026-12-01T12:00:00Z"),
    connection: async () => ({ token: "t", author: "a", expiresAt: new Date("2030-01-01") }),
    media: async () => new Uint8Array([1]),
    publish: async () => { sent++; return { dryRun: false, urn: "urn:li:share:1", url: "https://www.linkedin.com/feed/update/urn:li:share:1/" }; },
    afterPublished: async () => {},
  };
  vi.mocked(livePostDeps).mockReturnValue(deps);
  const sb = { from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: { id: PID, status: projectStatus, capture: { screenshots: [], video: null }, linkedin: { variants: [{ style: "story", text: "x".repeat(30) }], selected: "story", attachments: [] } }, error: null }) }) }) }) };
  vi.mocked(requireUser).mockResolvedValue({ sb, user: { id: UID } } as never);
}
const call = (style: string, body: unknown) => POST(new NextRequest(`http://x/api/projects/${PID}/posts/${style}`, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }), { params: Promise.resolve({ id: PID, style }) });

describe("POST /posts/[style]: mark as already published / not published", () => {
  beforeEach(() => vi.clearAllMocks());

  it("requires an explicit confirmation: without confirm:true nothing changes", async () => {
    setup("approved");
    expect((await call("story", { action: "mark_published", link: LINK })).status).toBe(400);
    expect((await call("story", { action: "mark_published", confirm: false })).status).toBe(400);
    expect((await call("story", { action: "mark_unpublished" })).status).toBe(400);
    expect(rows.every((r) => r.status === "draft")).toBe(true);
  });

  it("marks one variant published without sending anything, even though the project is not approved (nothing is posted)", async () => {
    setup("draft");
    const r = await call("story", { action: "mark_published", confirm: true, link: LINK });
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.post).toMatchObject({ style: "story", status: "published", post_url: LINK });
    expect(j.post).not.toHaveProperty("user_id");
    expect(sent).toBe(0);
    expect(rows.find((x) => x.style === "technical")!.status).toBe("draft");
  });

  it("publishing for real is still gated on approval", async () => {
    setup("draft");
    const r = await call("story", { action: "publish", confirm: true });
    expect(r.status).toBe(409);
    expect((await r.json()).error).toMatch(/Approve the project/);
    expect(sent).toBe(0);
  });

  it("the link is optional, and a bad one is refused with a plain message", async () => {
    setup("approved");
    expect((await call("short", { action: "mark_published", confirm: true })).status).toBe(200);
    const bad = await call("story", { action: "mark_published", confirm: true, link: "https://example.com/x" });
    expect(bad.status).toBe(400);
    expect((await bad.json()).code).toBe("BAD_POST_LINK");
    expect(rows.find((x) => x.style === "story")!.status).toBe("draft");
  });

  it("marks it not published again", async () => {
    setup("approved");
    await call("story", { action: "mark_published", confirm: true, link: LINK });
    const r = await call("story", { action: "mark_unpublished", confirm: true });
    expect(r.status).toBe(200);
    expect((await r.json()).post).toMatchObject({ status: "draft", post_url: null });
  });

  it("an unknown variant is a 404", async () => {
    setup("approved");
    expect((await call("nope", { action: "mark_published", confirm: true })).status).toBe(404);
  });
});

describe("POST /past-post (None of these)", () => {
  const req = (body: unknown) => pastPost(new NextRequest("http://x/api/projects/p1/past-post", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }), { params: Promise.resolve({ id: PID }) });
  const sbWith = (result: { data: unknown; error: { message: string } | null }) => ({ from: () => ({ update: () => ({ eq: () => ({ select: () => ({ single: async () => result }) }) }) }) });

  it("needs confirmation, then records the dismissal", async () => {
    vi.mocked(requireUser).mockResolvedValue({ sb: sbWith({ data: { id: PID }, error: null }), user: { id: UID } } as never);
    expect((await req({ action: "dismiss" })).status).toBe(400);
    expect((await req({ action: "dismiss", confirm: true })).status).toBe(200);
  });
  it("tells you which migration to run when the column is missing", async () => {
    vi.mocked(requireUser).mockResolvedValue({ sb: sbWith({ data: null, error: { message: "column projects.past_post_dismissed_at does not exist" } }), user: { id: UID } } as never);
    const r = await req({ action: "dismiss", confirm: true });
    expect(r.status).toBe(412);
    const j = await r.json();
    expect(j.code).toBe("MIGRATION_0005");
    expect(j.error).toContain("0005_fix_published_marks.sql");
  });
});
