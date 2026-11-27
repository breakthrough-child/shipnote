import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { PortfolioFactsSchema, PortfolioEntrySchema, assemblePortfolio } from "@shipnote/shared";

vi.mock("@/lib/supabase/server", async () => {
  const { HttpError } = await import("@/lib/httpError");
  return { HttpError, requireUser: vi.fn(), supabaseAdmin: vi.fn(), supabaseServer: vi.fn() };
});
const publishDraft = vi.fn();
vi.mock("@/lib/portfolio", async (orig) => ({ ...(await orig<typeof import("@/lib/portfolio")>()), portfolioClient: () => ({}), publishDraft: (...a: unknown[]) => publishDraft(...a) }));

import { requireUser } from "@/lib/supabase/server";
import { POST } from "@/app/api/projects/[id]/publish/portfolio/route";

const facts = PortfolioFactsSchema.parse({ commitCount: 3, firstCommitDate: "2026-10-26", lastCommitDate: "2026-10-27", repoUrl: "https://github.com/me/proj" });
const draft = assemblePortfolio({
  title: "Proj", shortDescription: "A CLI that drafts a portfolio entry, and a person approves it.", category: "Web", technologies: ["TypeScript"], seoTitle: "Proj", seoDescription: "A CLI.",
  sections: { context: "Personal project. Not deployed: no live URL was verified.", problem: "p", system: "s", evidence: "- 3 commits.", result: "r", learned: "- l", limits: "- Not deployed.\n- One project." },
}, { slug: "proj", facts, screenshots: [{ file: "media/a.png", caption: "Home", route: "/" }] });

function setup(mode: "export" | "supabase") {
  const updates: Array<Record<string, unknown>> = [];
  const sb = {
    from: (t: string) => ({
      select: () => ({ eq: () => ({ single: async () => ({ data: { portfolio: draft, portfolio_published: {} }, error: null }), maybeSingle: async () => ({ data: { mode, config: { url: "https://cms.test", key: "enc", table: "projects", mapping: {} } }, error: null }) }) }),
      update: (p: Record<string, unknown>) => ({ eq: async () => { if (t === "projects") updates.push(p); return { error: null }; } }),
    }),
    storage: { from: () => ({ download: async () => ({ data: new Blob([new Uint8Array([1, 2, 3])]) }) }) },
  };
  vi.mocked(requireUser).mockResolvedValue({ sb, user: { id: "u1" } } as never);
  return updates;
}
const call = (body: unknown) => POST(new NextRequest("http://x/api/projects/p1/publish/portfolio", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }), { params: Promise.resolve({ id: "p1" }) });

describe("POST /publish/portfolio", () => {
  beforeEach(() => { vi.clearAllMocks(); publishDraft.mockImplementation(async (_t, e, v) => ({ id: "row1", slug: v === "short" ? `${e.slug}-short` : e.slug, created: true, uploaded: 1, skipped: [], published: false })); });

  it("needs an explicit confirmation", async () => {
    setup("supabase");
    expect((await call({ versions: ["long"] })).status).toBe(400);
    expect((await call({ confirm: false })).status).toBe(400);
    expect(publishDraft).not.toHaveBeenCalled();
  });

  it("saves to the person's portfolio as a draft and reports it as saved, not published", async () => {
    const updates = setup("supabase");
    const r = await call({ confirm: true, versions: ["long"] });
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.mode).toBe("supabase");
    expect(j.results).toEqual([{ version: "long", slug: "proj", saved: true, created: true, uploaded: 1, skipped: [] }]);
    expect(publishDraft).toHaveBeenCalledTimes(1);
    expect(publishDraft.mock.calls[0]![1].published).toBe(false);
    expect(updates[0]).toHaveProperty("portfolio_published");
  });

  it("saves both versions, the short one under <slug>-short", async () => {
    setup("supabase");
    const j = await (await call({ confirm: true, versions: ["short", "long"] })).json();
    expect(j.results.map((x: { slug: string }) => x.slug)).toEqual(["proj-short", "proj"]);
  });

  it("passes a way to read the project's captured images, from the person's own folder", async () => {
    setup("supabase");
    await call({ confirm: true, versions: ["long"] });
    const bytes = await publishDraft.mock.calls[0]![3].downloadMedia("media/a.png");
    expect([...bytes]).toEqual([1, 2, 3]);
  });

  it("a live-entry conflict from the portfolio reaches the person as a clear 409", async () => {
    setup("supabase");
    const { HttpError } = await import("@/lib/httpError");
    publishDraft.mockRejectedValue(new HttpError(409, "An entry with the slug \"proj\" is already published on your portfolio. Shipnote never changes a live entry.", "PORTFOLIO_LIVE"));
    const r = await call({ confirm: true });
    expect(r.status).toBe(409);
    expect((await r.json()).code).toBe("PORTFOLIO_LIVE");
  });

  it("export mode returns Markdown with the paste sheet, and saves nothing anywhere", async () => {
    setup("export");
    const j = await (await call({ confirm: true, versions: ["long"], format: "md" })).json();
    expect(publishDraft).not.toHaveBeenCalled();
    expect(j.results[0]).toMatchObject({ saved: false, filename: "proj.md" });
    expect(j.results[0].content).toMatch(/^# Portfolio entry: Proj \(DRAFT, keep Published unticked\)/);
    expect(j.results[0].content).toContain(draft.long.fullDescription);
  });

  it("export mode JSON has the exact field names and is a draft", async () => {
    setup("export");
    const j = await (await call({ confirm: true, versions: ["long", "short"], format: "json" })).json();
    expect(j.results.map((x: { filename: string }) => x.filename)).toEqual(["proj.json", "proj-short.json"]);
    const entry = JSON.parse(j.results[0].content);
    expect(Object.keys(entry).sort()).toEqual(["appStoreUrl", "category", "endDate", "featured", "fullDescription", "gallery", "liveUrl", "playStoreUrl", "projectImage", "published", "repoUrl", "seoDescription", "seoTitle", "shortDescription", "slug", "sortOrder", "startDate", "status", "technologies", "title", "videoUrl"]);
    expect(entry).toMatchObject({ featured: false, published: false, sortOrder: 0, status: "active", liveUrl: null, videoUrl: "<VIDEO_LINK>" });
    expect(PortfolioEntrySchema.safeParse(entry).success).toBe(true);
    expect(JSON.parse(j.results[1].content).slug).toBe("proj-short");
  });
});
