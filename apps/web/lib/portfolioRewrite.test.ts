import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { PortfolioFactsSchema, assemblePortfolio, splitFullDescription, type PortfolioDraft } from "@shipnote/shared";

vi.mock("@/lib/supabase/server", async () => {
  const { HttpError } = await import("@/lib/httpError");
  return { HttpError, requireUser: vi.fn(), supabaseAdmin: vi.fn(), supabaseServer: vi.fn() };
});
vi.mock("@/lib/llm", () => ({ askJson: vi.fn() }));
vi.mock("@/lib/keyProvider", () => ({ resolveApiKey: async () => ({ apiKey: "sk-test" }) }));
vi.mock("@/lib/postStore", () => ({ supabasePostStore: vi.fn() }));

import { requireUser } from "@/lib/supabase/server";
import { askJson } from "@/lib/llm";
import { POST } from "@/app/api/projects/[id]/regenerate/route";

const facts = PortfolioFactsSchema.parse({ commitCount: 31, firstCommitDate: "2026-10-26", lastCommitDate: "2026-10-27", repoUrl: "https://github.com/me/proj", testFiles: 4, testCases: 22 });
const draft: PortfolioDraft = assemblePortfolio({
  title: "Proj", shortDescription: "A CLI that drafts a portfolio entry, and a person approves it.", category: "Web", technologies: ["TypeScript"], seoTitle: "Proj: a draft entry", seoDescription: "A CLI that drafts an entry.",
  sections: { context: "Personal project. Not deployed: no live URL was verified.", problem: "Writing up work gets skipped.", system: "A CLI reads the project.", evidence: "- 31 commits between 2026-10-26 and 2026-10-27.\n- 97.32% line coverage, from the project's own report.", result: "It works end to end.", learned: "- Say only what is verified.", limits: "- Not deployed.\n- Tests were counted, not run." },
  extraLinks: [{ label: "The issue", url: "https://gitlab.com/me/proj/-/issues/2" }], summary: "Reads a project.\nDrafts an entry.\nA person approves.",
  gallery: [{ file: "media/a.png", alt: "The home page showing three drafts" }], projectImage: "media/a.png",
}, { slug: "proj", facts, screenshots: [{ file: "media/a.png", caption: "Home", route: "/" }], sourceText: "https://gitlab.com/me/proj/-/issues/2" });

const saved: Array<Record<string, unknown>> = [];
function setup() {
  saved.length = 0;
  const project = { id: "p1", name: "proj", report: { facts, commitCount: 31 }, portfolio: draft, briefing: {}, cv_entry: {}, linkedin: {} };
  const sb = {
    from: (t: string) => ({
      select: () => ({ eq: () => ({ single: async () => ({ data: project, error: null }), maybeSingle: async () => ({ data: { style_guide: "" }, error: null }) }) }),
      update: (p: Record<string, unknown>) => ({ eq: async () => { if (t === "projects") saved.push(p); return { error: null }; } }),
    }),
  };
  vi.mocked(requireUser).mockResolvedValue({ sb, user: { id: "u1" } } as never);
}
const call = (body: unknown) => POST(new NextRequest("http://x/api/projects/p1/regenerate", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }), { params: Promise.resolve({ id: "p1" }) });
const honest = { shortDescription: "A CLI that drafts a portfolio entry from a finished project, and a person approves it.", seoTitle: "Proj: a draft entry", seoDescription: "A CLI that drafts an entry.", context: "Personal project, 31 commits. Not deployed: no live URL was verified.", problem: "Writing up finished work gets skipped.", system: "A CLI reads the project and drafts the entry.", evidence: "- 31 commits between 2026-10-26 and 2026-10-27.\n- 22 test cases are defined (counted, not run).", result: "It works end to end.", learned: "- Say only what is verified.", limits: "- Not deployed.\n- Tests were counted, not run.\n- One project.", summary: "Reads a project.\nDrafts an entry.\nA person decides." };

describe("rewriting one portfolio version keeps the honesty rules", () => {
  beforeEach(() => { vi.clearAllMocks(); setup(); });

  it("rewrites the long version's text and keeps everything the person or the facts own: links, gallery, status, dates, flags", async () => {
    vi.mocked(askJson).mockResolvedValue({ value: honest, costUsd: 0.004 } as never);
    const r = await call({ section: "portfolio", variant: "long", instruction: "tighter" });
    expect(r.status).toBe(200);
    const j = await r.json();
    const out = j.portfolio as PortfolioDraft;
    expect(out.long.shortDescription).toBe(honest.shortDescription);
    expect(out.long.fullDescription).toContain("Writing up finished work gets skipped.");
    expect(splitFullDescription(out.long.fullDescription).links).toBe(splitFullDescription(draft.long.fullDescription).links); // the LINKS section is untouched
    expect(out.long).toMatchObject({ slug: "proj", status: "active", liveUrl: null, startDate: "2026-10-26", gallery: draft.long.gallery, projectImage: "media/a.png", published: false, featured: false, sortOrder: 0 });
    expect(out.short.fullDescription).toBe(`${honest.shortDescription}\n\n${honest.summary}`);
    expect(j.costUsd).toBeCloseTo(0.004);
    expect(saved).toHaveLength(1);
  });

  it("only that version is rewritten: a short rewrite leaves the long full description as it was", async () => {
    vi.mocked(askJson).mockResolvedValue({ value: { shortDescription: "A CLI that drafts a portfolio entry for a person to approve.", summary: "Line one.\nLine two.\nLine three." }, costUsd: 0.002 } as never);
    const out = (await (await call({ section: "portfolio", variant: "short", instruction: "shorter" })).json()).portfolio as PortfolioDraft;
    expect(out.long.fullDescription).toBe(draft.long.fullDescription);
    expect(out.long.shortDescription).toBe("A CLI that drafts a portfolio entry for a person to approve.");
    expect(out.short.fullDescription).toBe("A CLI that drafts a portfolio entry for a person to approve.\n\nLine one.\nLine two.\nLine three.");
    expect(vi.mocked(askJson)).toHaveBeenCalledTimes(1);
  });

  it("numbers that were already in the entry may be kept (they were checked when written)", async () => {
    vi.mocked(askJson).mockResolvedValue({ value: { ...honest, evidence: "- 97.32% line coverage, from the project's own report.\n- 31 commits." }, costUsd: 0.003 } as never);
    expect((await call({ section: "portfolio", variant: "long", instruction: "x" })).status).toBe(200);
  });

  it("invented evidence is rejected, the model is told why, and the repaired answer is saved (both calls are charged)", async () => {
    vi.mocked(askJson)
      .mockResolvedValueOnce({ value: { ...honest, evidence: "- 99.9% uptime.\n- 8 new tests." }, costUsd: 0.004 } as never)
      .mockResolvedValueOnce({ value: honest, costUsd: 0.004 } as never);
    const r = await call({ section: "portfolio", variant: "long", instruction: "more evidence" });
    expect(r.status).toBe(200);
    expect(vi.mocked(askJson)).toHaveBeenCalledTimes(2);
    expect(String(vi.mocked(askJson).mock.calls[1]![2])).toMatch(/EVIDENCE contains numbers that are not in the project.*99\.9/);
    expect((await r.json()).costUsd).toBeCloseTo(0.008);
    expect(JSON.stringify(saved[0])).not.toContain("99.9");
  });

  it("a production claim without a verified live URL is rejected too", async () => {
    vi.mocked(askJson).mockResolvedValueOnce({ value: { ...honest, result: "Live in production with 300 users." }, costUsd: 0.004 } as never).mockResolvedValueOnce({ value: honest, costUsd: 0.004 } as never);
    expect((await call({ section: "portfolio", variant: "long", instruction: "x" })).status).toBe(200);
    expect(String(vi.mocked(askJson).mock.calls[1]![2])).toMatch(/claims deployment/);
    expect(JSON.stringify(saved[0])).not.toMatch(/300 users/);
  });

  it("if it is still dishonest after one repair, nothing is saved and the person is told why", async () => {
    vi.mocked(askJson).mockResolvedValue({ value: { ...honest, evidence: "- 99.9% uptime.", limits: "" }, costUsd: 0.004 } as never);
    const r = await call({ section: "portfolio", variant: "long", instruction: "x" });
    expect(r.status).toBe(422);
    const j = await r.json();
    expect(j.code).toBe("PORTFOLIO_HONESTY");
    expect(j.error).toMatch(/broke the honesty rules, so nothing was changed/);
    expect(vi.mocked(askJson)).toHaveBeenCalledTimes(2);
    expect(saved).toHaveLength(0);
  });

  it("the model is given the portfolio rules and the verified facts", async () => {
    vi.mocked(askJson).mockResolvedValue({ value: honest, costUsd: 0.004 } as never);
    await call({ section: "portfolio", variant: "long", instruction: "x" });
    const system = String(vi.mocked(askJson).mock.calls[0]![1]);
    expect(system).toMatch(/PLAIN TEXT ONLY/);
    expect(system).toMatch(/Never estimate, round or invent a number/);
    expect(system).toMatch(/VERIFIED FACTS/);
    expect(system).toMatch(/NOT shown to be deployed/);
    expect(system).toMatch(/Test cases defined: 22 \(counted in the code, not run\)/);
  });
});
