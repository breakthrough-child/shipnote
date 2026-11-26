import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { MasterCVSchema, type CVEntry, type MasterCV } from "@shipnote/shared";

/**
 * Regression for "the CV download returns the same old CV after attaching a project". The live data showed the cause:
 * the project was never saved onto the master CV (accepted_projects was empty), because "Add to CV" was only a link.
 * These tests pin the whole chain: Add saves and reads back, the preview and the PDF are built from the same saved
 * data, the download is never cached, and a failed render is an error, never an old file.
 */
vi.mock("@/lib/supabase/server", async () => {
  const { HttpError } = await import("@/lib/httpError");
  return { HttpError, requireUser: vi.fn(), supabaseAdmin: vi.fn(), supabaseServer: vi.fn() };
});
vi.mock("@/lib/cv", () => ({ renderCvPdf: vi.fn() }));

import { requireUser } from "@/lib/supabase/server";
import { renderCvPdf } from "@/lib/cv";
import { cvHtml } from "@/lib/cvMerge";
import { addAccepted, buildCv, pdfFilename, removeAccepted } from "@/lib/cvBuild";
import { GET as pdfGet } from "@/app/api/cv/pdf/route";
import { POST as addPost } from "@/app/api/cv/projects/route";
import { HttpError } from "@/lib/httpError";

const UID = "11111111-1111-4111-8111-111111111111";
const P1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const P2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const FOREIGN = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

const master = MasterCVSchema.parse({
  name: "Ada Lovelace", headline: "Engineer", contact: ["ada@example.com"], summary: "Builds things.",
  experience: [{ company: "Acme", role: "Dev", dates: "2020-2024", bullets: ["Shipped x"] }],
  projects: [{ name: "TasteID", bullets: ["Original uploaded project bullet."] }], skills: ["TypeScript"],
});
const entry = (name: string, bullets: string[]): unknown => ({ name, role: "", dates: "", url: null, tech: ["Next.js"], bullets, alternatives: [{ style: "balanced", bullets }, { style: "concise", bullets: ["Short."] }] });

// ---------------------------------------------------------------------------------------------------------------
describe("how the CV is assembled", () => {
  const projects = [{ id: P1, name: "shipnote", cv_entry: entry("shipnote", ["Built the pipeline.", "Wrote the tests."]) }, { id: P2, name: "recipe-box", cv_entry: entry("recipe-box", ["Built search."]) }];

  it("with nothing added the CV is exactly the saved master CV (the old CV)", () => {
    const b = buildCv(master, [], projects);
    expect(b.cv).toEqual(master);
    expect(b.added).toEqual([]);
  });
  it("adding a project puts its chosen bullets in the Projects section, before the master's own, in the saved order", () => {
    const b = buildCv(master, [P2, P1], projects);
    expect(b.added).toEqual(["recipe-box", "shipnote"]);
    expect(b.cv.projects.map((p) => p.name)).toEqual(["recipe-box", "shipnote", "TasteID"]);
    expect(b.cv.projects[1]!.bullets).toEqual(["Built the pipeline.", "Wrote the tests."]);
  });
  it("uses the project's CURRENT bullets: change them and the next build changes", () => {
    const before = buildCv(master, [P1], projects);
    const edited = projects.map((p) => (p.id === P1 ? { ...p, cv_entry: entry("shipnote", ["A rewritten bullet."]) } : p));
    const after = buildCv(master, [P1], edited);
    expect(before.cv.projects[0]!.bullets).toContain("Built the pipeline.");
    expect(after.cv.projects[0]!.bullets).toEqual(["A rewritten bullet."]);
  });
  it("never copies the alternative bullet sets into the CV", () => {
    const b = buildCv(master, [P1], projects);
    expect(b.cv.projects[0]).not.toHaveProperty("alternatives");
    expect(cvHtml(b.cv)).not.toContain("Short.");
  });
  it("reports a project that no longer exists instead of failing", () => {
    const b = buildCv(master, [P1, FOREIGN], projects);
    expect(b.missing).toEqual([FOREIGN]);
    expect(b.added).toEqual(["shipnote"]);
  });
  it("the rendered HTML contains the added project's bullets (what the PDF is made from)", () => {
    const html = cvHtml(buildCv(master, [P1], projects).cv);
    expect(html).toContain("Built the pipeline.");
    expect(html).toContain("Original uploaded project bullet.");
    expect(cvHtml(master)).not.toContain("Built the pipeline.");
  });
  it("add and remove keep the list tidy", () => {
    expect(addAccepted([P1], P2)).toEqual([P1, P2]);
    expect(addAccepted([P1], P1)).toEqual([P1]);
    expect(removeAccepted([P1, P2], P1)).toEqual([P2]);
  });
  it("every download gets a file name that differs by the minute", () => {
    expect(pdfFilename(new Date("2026-11-25T22:10:45Z"))).toBe("cv-2026-11-25-2210.pdf");
    expect(pdfFilename(new Date("2026-11-25T22:11:00Z"))).not.toBe(pdfFilename(new Date("2026-11-25T22:10:59Z")));
  });
});

// ---------------------------------------------------------------------------------------------------------------
type Row = Record<string, unknown>;

/** A tiny in-memory Supabase: row level security is emulated by only ever returning the signed-in user's rows. */
function fakeSb(tables: Record<string, Row[]>, userId = UID) {
  const writes: Array<{ table: string; patch: Row }> = [];
  const from = (table: string) => {
    const filters: Array<(r: Row) => boolean> = [];
    let patch: Row | null = null;
    const rows = () => (tables[table] ?? []).filter((r) => r.user_id === undefined || r.user_id === userId).filter((r) => filters.every((f) => f(r)));
    const run = () => {
      if (patch) { for (const r of rows()) Object.assign(r, patch); writes.push({ table, patch }); return { data: null, error: null }; }
      return { data: rows(), error: null };
    };
    const b: Record<string, unknown> = {
      select: () => b,
      eq: (c: string, v: unknown) => { filters.push((r) => r[c] === v); return b; },
      in: (c: string, vs: unknown[]) => { filters.push((r) => vs.includes(r[c])); return b; },
      update: (p: Row) => { patch = p; return b; },
      maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
      single: async () => (rows()[0] ? { data: rows()[0], error: null } : { data: null, error: { message: "not found" } }),
      then: (resolve: (v: unknown) => unknown) => Promise.resolve(run()).then(resolve),
    };
    return b;
  };
  return { sb: { from }, writes };
}

function world(over: { master?: Row | null; accepted?: string[] } = {}) {
  const tables: Record<string, Row[]> = {
    master_cv: over.master === null ? [] : [{ user_id: UID, data: master, accepted_projects: over.accepted ?? [], updated_at: "2026-11-24T21:12:31.418+00:00", ...over.master }],
    projects: [
      { id: P1, user_id: UID, name: "shipnote", cv_entry: entry("shipnote", ["Built the pipeline.", "Wrote the tests."]) },
      { id: P2, user_id: UID, name: "recipe-box", cv_entry: entry("recipe-box", ["Built search."]) },
      { id: FOREIGN, user_id: "someone-else", name: "not-mine", cv_entry: entry("not-mine", ["Nope."]) },
    ],
  };
  const f = fakeSb(tables);
  vi.mocked(requireUser).mockResolvedValue({ sb: f.sb, user: { id: UID } } as never);
  return { tables, ...f };
}

const addReq = (body: unknown) => new NextRequest("http://localhost/api/cv/projects", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });

describe("POST /api/cv/projects (Add to my CV)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("saves the project onto the master CV in the database and reports what is saved", async () => {
    const w = world();
    const r = await addPost(addReq({ projectId: P1, action: "add" }));
    const j = await r.json();
    expect(r.status).toBe(200);
    expect(j).toMatchObject({ inCv: true, accepted_projects: [P1], added: ["shipnote"] });
    expect(w.tables.master_cv![0]!.accepted_projects).toEqual([P1]); // really stored
    expect(w.writes.some((x) => x.table === "master_cv" && Array.isArray(x.patch.accepted_projects))).toBe(true);
    expect(w.tables.master_cv![0]!.updated_at).not.toBe("2026-11-24T21:12:31.418+00:00"); // the saved timestamp moved
  });
  it("adding twice does not duplicate; adding a second project keeps the first", async () => {
    const w = world();
    await addPost(addReq({ projectId: P1 }));
    await addPost(addReq({ projectId: P1 }));
    const j = await (await addPost(addReq({ projectId: P2 }))).json();
    expect(w.tables.master_cv![0]!.accepted_projects).toEqual([P1, P2]);
    expect(j.added).toEqual(["shipnote", "recipe-box"]);
  });
  it("can remove it again", async () => {
    const w = world({ accepted: [P1, P2] });
    const j = await (await addPost(addReq({ projectId: P1, action: "remove" }))).json();
    expect(j).toMatchObject({ inCv: false, accepted_projects: [P2] });
    expect(w.tables.master_cv![0]!.accepted_projects).toEqual([P2]);
  });
  it("tells you to upload your CV first when there is no master CV", async () => {
    world({ master: null });
    const r = await addPost(addReq({ projectId: P1 }));
    expect(r.status).toBe(412);
    expect((await r.json()).code).toBe("NO_MASTER_CV");
  });
  it("cannot add somebody else's project", async () => {
    const w = world();
    const r = await addPost(addReq({ projectId: FOREIGN }));
    expect(r.status).toBe(404);
    expect(w.tables.master_cv![0]!.accepted_projects).toEqual([]);
  });
  it("rejects a bad request", async () => {
    world();
    expect((await addPost(addReq({ projectId: "nope" }))).status).toBe(400);
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe("GET /api/cv/pdf (Download PDF)", () => {
  beforeEach(() => { vi.clearAllMocks(); vi.mocked(renderCvPdf).mockResolvedValue(Buffer.from("%PDF-1.4 fake")); });

  it("renders the saved master CV INCLUDING the added project (the old-CV regression)", async () => {
    world({ accepted: [P1] });
    const r = await pdfGet();
    expect(r.status).toBe(200);
    const rendered = vi.mocked(renderCvPdf).mock.calls[0]![0] as MasterCV;
    expect(rendered.projects.map((p) => p.name)).toEqual(["shipnote", "TasteID"]);
    expect(rendered.projects[0]!.bullets).toEqual(["Built the pipeline.", "Wrote the tests."]);
    expect(cvHtml(rendered)).toContain("Built the pipeline.");
  });
  it("picks up a project added a moment ago: add, then download, in that order", async () => {
    world();
    await addPost(addReq({ projectId: P2 }));
    await pdfGet();
    expect((vi.mocked(renderCvPdf).mock.calls[0]![0] as MasterCV).projects[0]!.name).toBe("recipe-box");
  });
  it("is never cached, carries a fresh file name, and says what is inside", async () => {
    world({ accepted: [P1, P2] });
    const r = await pdfGet();
    expect(r.headers.get("cache-control")).toMatch(/no-store/);
    expect(r.headers.get("cache-control")).toMatch(/max-age=0/);
    expect(r.headers.get("pragma")).toBe("no-cache");
    expect(r.headers.get("content-type")).toBe("application/pdf");
    expect(r.headers.get("content-disposition")).toMatch(/^attachment; filename="cv-\d{4}-\d{2}-\d{2}-\d{4}\.pdf"$/);
    expect(JSON.parse(decodeURIComponent(r.headers.get("x-cv-projects")!))).toEqual(["shipnote", "recipe-box"]);
    expect(r.headers.get("x-cv-saved-at")).toBe("2026-11-24T21:12:31.418+00:00");
    expect(r.headers.get("x-cv-generated-at")).toMatch(/^\d{4}-/);
    expect(Buffer.from(await r.arrayBuffer()).toString()).toBe("%PDF-1.4 fake");
  });
  it("when rendering fails it returns a clear error, never an old file", async () => {
    world({ accepted: [P1] });
    vi.mocked(renderCvPdf).mockRejectedValue(new Error("chromium crashed"));
    const r = await pdfGet();
    expect(r.status).toBe(500);
    expect(r.headers.get("content-type")).toMatch(/application\/json/);
    expect(r.headers.get("content-type")).not.toMatch(/pdf/);
    expect(r.headers.get("cache-control")).toMatch(/no-store/);
    const j = await r.json();
    expect(j.code).toBe("PDF_RENDER_FAILED");
    expect(j.error).toMatch(/no old file was sent/);
    expect(JSON.stringify(j)).not.toMatch(/chromium crashed/); // internals stay in the server log
  });
  it("asks you to upload a CV first when there is none", async () => {
    world({ master: null });
    const r = await pdfGet();
    expect(r.status).toBe(412);
    expect((await r.json()).code).toBe("NO_MASTER_CV");
    expect(renderCvPdf).not.toHaveBeenCalled();
  });
  it("needs you to be signed in", async () => {
    vi.mocked(requireUser).mockRejectedValue(new HttpError(401, "Not signed in"));
    const r = await pdfGet();
    expect(r.status).toBe(401);
    expect(r.headers.get("cache-control")).toMatch(/no-store/);
  });
  it("skips an added project that was deleted, and still produces the PDF", async () => {
    world({ accepted: [P1, "dddddddd-dddd-4ddd-8ddd-dddddddddddd"] });
    const r = await pdfGet();
    expect(r.status).toBe(200);
    expect(r.headers.get("x-cv-missing")).toBe("1");
  });
});

describe("types", () => {
  it("a project entry is a CVEntry", () => { const e: CVEntry = { name: "x", role: "", dates: "", url: null, bullets: ["a"], tech: [], alternatives: [] }; expect(e.bullets).toHaveLength(1); });
});

describe("deploy config", () => {
  it("the Vercel cron is daily, which the Hobby plan accepts (a */15 cron makes every deploy fail)", async () => {
    const fs = await import("node:fs");
    const j = JSON.parse(fs.readFileSync(new URL("../vercel.json", import.meta.url), "utf8")) as { crons: Array<{ path: string; schedule: string }> };
    expect(j.crons).toEqual([{ path: "/api/cron/publish-scheduled", schedule: "0 7 * * *" }]);
    const [min, hour, dom, mon, dow] = j.crons[0]!.schedule.split(" ");
    expect([min, hour].every((x) => /^\d+$/.test(x!))).toBe(true); // a fixed minute and hour = at most once a day
    expect([dom, mon, dow]).toEqual(["*", "*", "*"]);
  });
});
