import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { PORTFOLIO_CMS_PRESET, PortfolioFactsSchema, assemblePortfolio, type PortfolioEntry } from "@shipnote/shared";
import { HttpError } from "./httpError";
import { PortfolioTargetSchema, effectiveMapping, entryToRow, publishDraft, type PortfolioTarget } from "./portfolio";

/**
 * Field mapping onto the person's own portfolio, and the draft-only publish, against an in-memory stand-in for their CMS
 * (the `projects` and `project_images` tables, the public `media` bucket and the `media` library table).
 */
const facts = PortfolioFactsSchema.parse({ commitCount: 31, firstCommitDate: "2026-10-26", lastCommitDate: "2026-10-27", repoUrl: "https://github.com/me/proj", screenshotCount: 3 });
const shots = [1, 2, 3].map((n) => ({ file: `media/screenshot-0${n}.png`, caption: `Screen ${n}`, route: `/s${n}` }));
const entry: PortfolioEntry = assemblePortfolio({
  title: "Proj", shortDescription: "A CLI that turns a finished project into a draft entry, and a person approves it.", category: "Developer tools", technologies: ["TypeScript", "Node.js"], status: "active",
  seoTitle: "Proj: finished work as a draft entry", seoDescription: "A CLI that drafts a portfolio entry from a project.",
  sections: { context: "Personal project. Not deployed: no live URL was verified.", problem: "Writing up work gets skipped.", system: "A CLI reads the project.\n\nIt drafts the entry.", evidence: "- 31 commits.", result: "It works end to end.", learned: "- Say only what is verified.", limits: "- Not deployed.\n- One project." },
  gallery: [{ file: "media/screenshot-03.png", alt: "The settings page with the field mapping table" }, { file: "media/screenshot-01.png", alt: "The home page" }], projectImage: "media/screenshot-03.png",
}, { slug: "proj", facts, screenshots: shots }).long;

const target = (over: Partial<PortfolioTarget["config"]> = {}): PortfolioTarget => PortfolioTargetSchema.parse({ mode: "supabase", config: { url: "https://cms.test", key: "k", table: "projects", mapping: {}, ...over } });

type Row = Record<string, unknown>;
interface Fake { client: SupabaseClient; tables: Record<string, Row[]>; storage: Map<string, Map<string, Uint8Array>>; log: string[]; failUploadAt?: number; failGalleryInsert?: boolean; uploads: number }

function fakeCms(seed: Record<string, Row[]> = {}): Fake {
  const f: Fake = { client: null as never, tables: { projects: [], project_images: [], media: [], ...seed }, storage: new Map(), log: [], uploads: 0 };
  const table = (name: string) => {
    const filters: Array<(r: Row) => boolean> = [];
    let mode: "select" | "insert" | "update" | "delete" = "select";
    let payload: Row | Row[] | null = null;
    const exec = () => {
      const rows = f.tables[name] ?? (f.tables[name] = []);
      const hit = () => rows.filter((r) => filters.every((x) => x(r)));
      if (mode === "insert") {
        if (name === "project_images" && f.failGalleryInsert) return { error: { message: "gallery table rejected the rows" }, data: null };
        const list = Array.isArray(payload) ? payload : [payload!];
        const inserted = list.map((r) => ({ id: `${name}-${rows.length + 1}`, ...r }));
        rows.push(...inserted);
        f.log.push(`insert ${name}`);
        return { error: null, data: inserted };
      }
      if (mode === "update") { hit().forEach((r) => Object.assign(r, payload)); f.log.push(`update ${name}`); return { error: null, data: null }; }
      if (mode === "delete") { const gone = new Set(hit()); f.tables[name] = rows.filter((r) => !gone.has(r)); f.log.push(`delete ${name}`); return { error: null, data: null }; }
      return { error: null, data: hit() };
    };
    const b: Record<string, unknown> = {
      select: () => b,
      eq: (c: string, v: unknown) => { filters.push((r) => r[c] === v); return b; },
      in: (c: string, vs: unknown[]) => { filters.push((r) => vs.includes(r[c])); return b; },
      insert: (p: Row | Row[]) => { mode = "insert"; payload = p; return b; },
      update: (p: Row) => { mode = "update"; payload = p; return b; },
      delete: () => { mode = "delete"; return b; },
      maybeSingle: async () => ({ data: (exec().data as Row[])[0] ?? null, error: null }),
      single: async () => { const r = exec(); return r.error ? { data: null, error: r.error } : { data: (r.data as Row[])[0], error: null }; },
      then: (resolve: (v: unknown) => unknown) => Promise.resolve(exec()).then(resolve),
    };
    return b;
  };
  f.client = {
    from: table,
    storage: {
      from: (bucket: string) => ({
        upload: async (path: string, bytes: Uint8Array) => {
          f.uploads++;
          if (f.failUploadAt === f.uploads) return { error: { message: "bucket is full" } };
          (f.storage.get(bucket) ?? f.storage.set(bucket, new Map()).get(bucket)!).set(path, bytes);
          f.log.push(`upload ${path}`);
          return { error: null };
        },
        getPublicUrl: (path: string) => ({ data: { publicUrl: `https://cms.test/storage/v1/object/public/${bucket}/${path}` } }),
        remove: async (paths: string[]) => { paths.forEach((p) => f.storage.get(bucket)?.delete(p)); f.log.push(`remove ${paths.length}`); return { error: null }; },
      }),
    },
  } as unknown as SupabaseClient;
  return f;
}

let n = 0;
const png = (size = 100) => new Uint8Array(size).fill(1);
const deps = (f: Fake, files: Record<string, Uint8Array | null> = {}) => ({ client: f.client, downloadMedia: async (file: string) => (file in files ? files[file]! : png()), uuid: () => `uuid-${++n}` });

describe("field mapping", () => {
  it("defaults to your portfolio CMS: its own column names", () => {
    expect(effectiveMapping({})).toEqual(PORTFOLIO_CMS_PRESET.mapping);
    const row = entryToRow(entry, { slug: "proj", mapping: effectiveMapping({}), technologiesAs: "array", imageUrl: "https://cms.test/i.png", update: false });
    expect(Object.keys(row).sort()).toEqual(["app_store_url", "category", "description", "end_date", "featured", "github_url", "image_url", "live_url", "play_store_url", "published", "seo_description", "seo_title", "short_description", "slug", "sort_order", "start_date", "status", "technologies", "title"].sort().filter((k) => !["app_store_url", "live_url", "play_store_url"].includes(k)));
    expect(row).toMatchObject({ title: "Proj", slug: "proj", short_description: entry.shortDescription, description: entry.fullDescription, image_url: "https://cms.test/i.png", technologies: ["TypeScript", "Node.js"], category: "Developer tools", status: "active", start_date: "2026-10-26", end_date: "2026-10-27", github_url: "https://github.com/me/proj", featured: false, published: false, sort_order: 0, seo_title: entry.seoTitle, seo_description: entry.seoDescription });
  });
  it("line breaks in the full description arrive exactly as written", () => {
    const row = entryToRow(entry, { slug: "proj", mapping: effectiveMapping({}), technologiesAs: "array", imageUrl: null, update: false });
    expect(row.description).toBe(entry.fullDescription);
    expect(String(row.description)).toContain("\n\nPROBLEM\nWriting up work gets skipped.\n\nSYSTEM\nA CLI reads the project.\n\nIt drafts the entry.");
    expect(String(row.description).split("\n").length).toBeGreaterThan(20);
  });
  it("the person's own mapping overrides the preset field by field; a field mapped to nothing is not written", () => {
    const m = effectiveMapping({ title: "name", fullDescription: "body", seoDescription: "", bogusField: "x" });
    expect(m).toMatchObject({ title: "name", fullDescription: "body", slug: "slug" });
    expect(m).not.toHaveProperty("seoDescription");
    expect(m).not.toHaveProperty("bogusField");
    const row = entryToRow(entry, { slug: "proj", mapping: m, technologiesAs: "array", imageUrl: null, update: false });
    expect(row).toMatchObject({ name: "Proj", body: entry.fullDescription });
    expect(row).not.toHaveProperty("title");
    expect(row).not.toHaveProperty("seo_description");
  });
  it("technologies can be one comma separated text column instead of an array", () => {
    expect(entryToRow(entry, { slug: "proj", mapping: effectiveMapping({}), technologiesAs: "text", imageUrl: null, update: false }).technologies).toBe("TypeScript, Node.js");
  });
  it("a new row is ALWAYS a draft, whatever the mapping or the entry says", () => {
    const m = effectiveMapping({ published: "is_live", featured: "is_featured", sortOrder: "rank" });
    const row = entryToRow({ ...entry, published: true as never, featured: true as never }, { slug: "proj", mapping: m, technologiesAs: "array", imageUrl: null, update: false });
    expect(row).toMatchObject({ is_live: false, is_featured: false, rank: 0 });
  });
  it("updating an existing draft never touches its visibility, featured flag or sort order", () => {
    const row = entryToRow(entry, { slug: "proj", mapping: effectiveMapping({}), technologiesAs: "array", imageUrl: null, update: true });
    for (const k of ["published", "featured", "sort_order"]) expect(row).not.toHaveProperty(k);
    expect(row.title).toBe("Proj");
  });
  it("empty values are left out of a new row and cleared on an update", () => {
    const e = { ...entry, liveUrl: null, appStoreUrl: null };
    expect(entryToRow(e, { slug: "proj", mapping: effectiveMapping({}), technologiesAs: "array", imageUrl: null, update: false })).not.toHaveProperty("live_url");
    expect(entryToRow(e, { slug: "proj", mapping: effectiveMapping({}), technologiesAs: "array", imageUrl: null, update: true })).toMatchObject({ live_url: null, app_store_url: null });
  });
  it("column, table and bucket names must be plain identifiers (they end up in database queries)", () => {
    const bad = (config: Record<string, unknown>) => PortfolioTargetSchema.safeParse({ mode: "supabase", config }).success;
    expect(bad({ mapping: { title: "name" } })).toBe(true);
    expect(bad({ mapping: { title: "name; drop table users" } })).toBe(false);
    expect(bad({ mapping: { title: "a.b" } })).toBe(false);
    expect(bad({ table: "pro jects" })).toBe(false);
    expect(bad({ gallery: { bucket: "media/../../x" } })).toBe(false);
    expect(bad({ gallery: { urlColumn: "url,alt" } })).toBe(false);
    expect(bad({ gallery: { dir: "images/2026" } })).toBe(true);
    expect(bad({ gallery: { dir: "../up" } })).toBe(false);
    expect(bad({ gallery: { maxBytes: 999_999_999 } })).toBe(false);
  });
  it("a saved config without a mapping still parses, and uses the preset", () => {
    const t = PortfolioTargetSchema.parse({ mode: "supabase", config: { url: "https://x.supabase.co", key: "enc", table: "projects" } });
    expect(t.config.mapping).toEqual({});
    expect(effectiveMapping(t.config.mapping).slug).toBe("slug");
  });
});

describe("saving to your portfolio: a draft, never live", () => {
  it("creates the entry unpublished, uploads the gallery in order with alt text, and points the project image at an uploaded copy", async () => {
    const f = fakeCms();
    const r = await publishDraft(target(), entry, "long", deps(f));
    // the gallery is every captured screenshot: the two the model described (in its order), then the third with generic alt text
    expect(entry.gallery.map((g) => g.file)).toEqual(["media/screenshot-03.png", "media/screenshot-01.png", "media/screenshot-02.png"]);
    expect(r).toMatchObject({ slug: "proj", created: true, uploaded: 3, skipped: [], published: false });
    expect(f.tables.projects).toHaveLength(1);
    expect(f.tables.projects![0]).toMatchObject({ slug: "proj", published: false, featured: false, sort_order: 0, status: "active", description: entry.fullDescription });
    // gallery rows: in the entry's order, with the alt text, pointing at public URLs in the media bucket
    const imgs = f.tables.project_images!;
    expect(imgs.map((i) => i.sort_order)).toEqual([0, 1, 2]);
    expect(imgs.map((i) => i.alt)).toEqual(["The settings page with the field mapping table", "The home page", "Screenshot of the s2 page"]);
    expect(imgs.every((i) => i.project_id === f.tables.projects![0]!.id)).toBe(true);
    expect(imgs.every((i) => /^https:\/\/cms\.test\/storage\/v1\/object\/public\/media\/images\/uuid-\d+\.png$/.test(String(i.url)))).toBe(true);
    // the project image is the first gallery image's URL (the same file is not uploaded twice)
    expect(f.tables.projects![0]!.image_url).toBe(imgs[0]!.url);
    expect(f.uploads).toBe(3);
    // each upload is recorded in the media library like your own admin does
    expect(f.tables.media!.map((m) => [m.bucket, m.mime_type, m.size_bytes])).toEqual([["media", "image/png", 100], ["media", "image/png", 100], ["media", "image/png", 100]]);
    expect([...f.storage.get("media")!.keys()].every((k) => k.startsWith("images/"))).toBe(true);
  });

  it("saving again updates the same draft and replaces its gallery, without creating duplicates", async () => {
    const f = fakeCms();
    await publishDraft(target(), entry, "long", deps(f));
    const r = await publishDraft(target(), { ...entry, title: "Proj v2", gallery: [entry.gallery[1]!], projectImage: entry.gallery[1]!.file }, "long", deps(f));
    expect(r).toMatchObject({ created: false, uploaded: 1, published: false });
    expect(f.tables.projects).toHaveLength(1);
    expect(f.tables.projects![0]).toMatchObject({ title: "Proj v2", published: false });
    expect(f.tables.project_images).toHaveLength(1);
    expect(f.tables.project_images![0]).toMatchObject({ sort_order: 0, alt: "The home page" });
  });

  it("an existing draft keeps the visibility the person set (an update never writes published)", async () => {
    const f = fakeCms({ projects: [{ id: "p1", slug: "proj", published: false, featured: true, sort_order: 7, title: "Old" }] });
    await publishDraft(target(), entry, "long", deps(f));
    expect(f.tables.projects![0]).toMatchObject({ id: "p1", title: "Proj", published: false, featured: true, sort_order: 7 });
  });

  it("NEVER changes an entry that is already published: it stops, says why, and writes nothing", async () => {
    const f = fakeCms({ projects: [{ id: "p1", slug: "proj", published: true, title: "Live entry" }] });
    const err = await publishDraft(target(), entry, "long", deps(f)).then(() => null, (e: HttpError) => e);
    expect(err).toBeInstanceOf(HttpError);
    expect(err!.status).toBe(409);
    expect(err!.code).toBe("PORTFOLIO_LIVE");
    expect(err!.message).toMatch(/already published.*never changes a live entry/);
    expect(f.log).toEqual([]); // nothing inserted, updated, uploaded or deleted
    expect(f.tables.projects![0]).toMatchObject({ title: "Live entry", published: true });
    expect(f.uploads).toBe(0);
  });

  it("the short version is saved under <slug>-short, next to the long one", async () => {
    const f = fakeCms();
    const draft = { long: entry, short: { ...entry, fullDescription: `${entry.shortDescription}\n\nA summary line.` } };
    await publishDraft(target(), draft.long, "long", deps(f));
    await publishDraft(target(), draft.short, "short", deps(f));
    expect(f.tables.projects!.map((p) => p.slug)).toEqual(["proj", "proj-short"]);
    expect(f.tables.projects!.every((p) => p.published === false)).toBe(true);
    expect(f.tables.projects![1]!.description).toBe(`${entry.shortDescription}\n\nA summary line.`);
  });

  it("an image over the size limit or unreadable is skipped (and reported), the rest keep their order", async () => {
    const f = fakeCms();
    const e = { ...entry, gallery: [{ file: "media/screenshot-01.png", alt: "one" }, { file: "media/screenshot-02.png", alt: "two" }, { file: "media/screenshot-03.png", alt: "three" }], projectImage: "media/screenshot-01.png" };
    const r = await publishDraft(target(), e, "long", deps(f, { "media/screenshot-01.png": png(6 * 1024 * 1024), "media/screenshot-02.png": null }));
    expect(r.uploaded).toBe(1);
    expect(r.skipped.map((s) => s.file)).toEqual(["media/screenshot-01.png", "media/screenshot-02.png"]);
    expect(r.skipped).toHaveLength(2); // each skipped image is reported once, even though 01 is also the project image
    expect(r.skipped[0]!.reason).toMatch(/larger than 5 MB/);
    expect(f.tables.project_images!.map((i) => i.alt)).toEqual(["three"]);
    expect(f.tables.projects![0]!.image_url).toBeUndefined(); // the project image was skipped too: no broken link
  });

  it("if an upload fails midway, everything this run created is removed again", async () => {
    const f = fakeCms();
    f.failUploadAt = 2;
    const err = await publishDraft(target(), entry, "long", deps(f)).then(() => null, (e: HttpError) => e);
    expect(err!.code).toBe("PORTFOLIO_UPLOAD");
    expect(err!.message).toMatch(/bucket is full/);
    expect(f.tables.projects).toHaveLength(0);
    expect(f.tables.project_images).toHaveLength(0);
    expect(f.tables.media).toHaveLength(0);
    expect(f.storage.get("media")?.size ?? 0).toBe(0);
  });

  it("if the gallery rows cannot be saved, the new draft and its uploads are removed", async () => {
    const f = fakeCms();
    f.failGalleryInsert = true;
    const err = await publishDraft(target(), entry, "long", deps(f)).then(() => null, (e: HttpError) => e);
    expect(err!.code).toBe("PORTFOLIO_GALLERY");
    expect(f.tables.projects).toHaveLength(0);
    expect(f.tables.media).toHaveLength(0);
    expect(f.storage.get("media")?.size ?? 0).toBe(0);
  });

  it("works with another portfolio's names: its own tables, columns and bucket", async () => {
    const f = fakeCms({ works: [], pics: [] });
    const t = target({
      table: "works", mapping: { title: "name", slug: "handle", fullDescription: "body", published: "is_live", shortDescription: "", projectImage: "cover" },
      gallery: { table: "pics", projectColumn: "work_id", urlColumn: "src", altColumn: "caption", orderColumn: "position", bucket: "uploads", dir: "", mediaTable: "", maxBytes: 5 * 1024 * 1024 },
    });
    const r = await publishDraft(t, entry, "long", deps(f));
    expect(r.created).toBe(true);
    expect(f.tables.works![0]).toMatchObject({ name: "Proj", handle: "proj", body: entry.fullDescription, is_live: false });
    expect(f.tables.works![0]).not.toHaveProperty("short_description");
    expect(f.tables.pics!.map((p) => [p.work_id, p.caption, p.position])).toEqual([[f.tables.works![0]!.id, "The settings page with the field mapping table", 0], [f.tables.works![0]!.id, "The home page", 1], [f.tables.works![0]!.id, "Screenshot of the s2 page", 2]]);
    expect([...f.storage.get("uploads")!.keys()].every((k) => !k.includes("/"))).toBe(true); // no folder when none is set
    expect(f.tables.media).toHaveLength(0); // no media library table configured
  });

  it("detects a live entry through the person's own 'published' column", async () => {
    const f = fakeCms({ works: [{ id: "w1", handle: "proj", is_live: true }] });
    const t = target({ table: "works", mapping: { slug: "handle", published: "is_live" } });
    const err = await publishDraft(t, entry, "long", deps(f)).then(() => null, (e: HttpError) => e);
    expect(err!.code).toBe("PORTFOLIO_LIVE");
  });

  it("needs the Slug mapped, because that is how duplicates are avoided", async () => {
    const f = fakeCms();
    const err = await publishDraft(target({ mapping: { slug: "" } }), entry, "long", deps(f)).then(() => null, (e: HttpError) => e);
    expect(err!.status).toBe(400);
    expect(err!.message).toMatch(/Map the Slug field/);
    expect(f.log).toEqual([]);
  });

  it("an entry with no screenshots still saves as a draft, with no gallery", async () => {
    const f = fakeCms();
    const r = await publishDraft(target(), { ...entry, gallery: [], projectImage: null }, "long", deps(f));
    expect(r).toMatchObject({ created: true, uploaded: 0 });
    expect(f.tables.project_images).toHaveLength(0);
    expect(f.tables.projects![0]).toMatchObject({ published: false });
  });
});
