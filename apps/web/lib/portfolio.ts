import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { PORTFOLIO_CMS_PRESET, PORTFOLIO_FIELDS, portfolioSlugFor, type PortfolioEntry, type PortfolioField, type PortfolioVersion } from "@shipnote/shared";
import { decrypt } from "./crypto";
import { HttpError } from "./httpError";

/**
 * Publishing a portfolio entry to the person's own Supabase portfolio. Two rules above all:
 *  1. It is ALWAYS written as a draft (published = false, featured = false, sort order 0). Shipnote never publishes live.
 *  2. It never changes an entry that is already published. If the slug belongs to a live entry it stops and says so.
 */

/** Names go into database queries, so they are plain identifiers only: letters, digits and underscores. */
const ident = z.string().regex(/^[A-Za-z0-9_]*$/, "Use letters, numbers and underscores only.");
const FieldMap = z.record(z.string(), ident);
const G = PORTFOLIO_CMS_PRESET.gallery;
const GallerySchema = z.object({
  table: ident.default(G.table), projectColumn: ident.default(G.projectColumn), urlColumn: ident.default(G.urlColumn), altColumn: ident.default(G.altColumn), orderColumn: ident.default(G.orderColumn),
  bucket: z.string().regex(/^[A-Za-z0-9_-]+$/, "Use letters, numbers, dashes and underscores only.").default(G.bucket),
  dir: z.string().regex(/^[A-Za-z0-9_/-]*$/, "Use letters, numbers, dashes, underscores and slashes only.").default(G.dir), mediaTable: ident.default(G.mediaTable),
  maxBytes: z.number().int().positive().max(50 * 1024 * 1024).default(G.maxBytes),
});

export const PortfolioTargetSchema = z.object({
  mode: z.enum(["supabase", "export"]),
  config: z.object({
    url: z.string().url().optional(),
    key: z.string().optional(),
    table: z.string().regex(/^[a-zA-Z0-9_]+$/).optional(),
    /** Shipnote field -> the column in the person's table. Empty = the CMS preset. A field mapped to "" is not written. */
    mapping: FieldMap.default({}),
    /** How `technologies` is stored: a Postgres text[] column (default) or one comma separated text column. */
    technologiesAs: z.enum(["array", "text"]).default("array"),
    gallery: GallerySchema.optional(),
  }).default({ mapping: {}, technologiesAs: "array" }),
});
export type PortfolioTarget = z.infer<typeof PortfolioTargetSchema>;
export type GalleryConfig = z.infer<typeof GallerySchema>;

/** The mapping actually used: the preset, overridden field by field by what the person set. */
export function effectiveMapping(custom: Record<string, string> | undefined): Partial<Record<PortfolioField, string>> {
  const out: Partial<Record<PortfolioField, string>> = { ...PORTFOLIO_CMS_PRESET.mapping };
  for (const [k, v] of Object.entries(custom ?? {})) if ((PORTFOLIO_FIELDS as readonly string[]).includes(k)) out[k as PortfolioField] = v.trim();
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v)) as Partial<Record<PortfolioField, string>>;
}

export interface RowOptions { slug: string; mapping: Partial<Record<PortfolioField, string>>; technologiesAs: "array" | "text"; imageUrl: string | null; update: boolean }

/**
 * One row for the person's table, using their column names. published, featured and sort order are forced to false/false/0 on a
 * new row and left out of an update, so an existing draft keeps whatever the person set and nothing can go live.
 */
export function entryToRow(e: PortfolioEntry, o: RowOptions): Record<string, unknown> {
  const value: Record<PortfolioField, unknown> = {
    title: e.title, slug: o.slug, shortDescription: e.shortDescription, fullDescription: e.fullDescription, projectImage: o.imageUrl,
    technologies: o.technologiesAs === "array" ? e.technologies : e.technologies.join(", "), category: e.category, status: e.status, startDate: e.startDate, endDate: e.endDate,
    liveUrl: e.liveUrl, repoUrl: e.repoUrl, appStoreUrl: e.appStoreUrl, playStoreUrl: e.playStoreUrl, featured: false, published: false, sortOrder: 0,
    seoTitle: e.seoTitle, seoDescription: e.seoDescription, videoUrl: e.videoUrl,
  };
  const row: Record<string, unknown> = {};
  for (const [field, column] of Object.entries(o.mapping) as Array<[PortfolioField, string]>) {
    if (o.update && (field === "published" || field === "featured" || field === "sortOrder")) continue; // never touch an existing entry's visibility
    const v = value[field];
    if (v === null || v === undefined) { if (o.update) row[column] = null; continue; }
    row[column] = v;
  }
  // belt and braces: whatever the mapping says, a new row is never published
  if (!o.update) for (const [field, column] of Object.entries(o.mapping)) { if (field === "published") row[column] = false; if (field === "featured") row[column] = false; }
  return row;
}

export interface PublishResult { id: string; slug: string; created: boolean; uploaded: number; skipped: Array<{ file: string; reason: string }>; published: false }
export interface PublishDeps {
  client: SupabaseClient;
  /** Bytes of one of the project's captured images (from Shipnote's private bucket), or null if it cannot be read. */
  downloadMedia: (file: string) => Promise<Uint8Array | null>;
  uuid?: () => string;
}

const CONTENT_TYPE = (f: string): string => (/\.png$/i.test(f) ? "image/png" : /\.jpe?g$/i.test(f) ? "image/jpeg" : /\.webp$/i.test(f) ? "image/webp" : "");

/**
 * Write one version of the entry to the person's portfolio as a DRAFT, upload the gallery in order with its alt text, and
 * set the project image. If anything fails midway, what this run created (rows and files) is removed again.
 */
export async function publishDraft(t: PortfolioTarget, entry: PortfolioEntry, version: PortfolioVersion, deps: PublishDeps): Promise<PublishResult> {
  const { client } = deps;
  const table = t.config.table || PORTFOLIO_CMS_PRESET.table;
  const mapping = effectiveMapping(t.config.mapping);
  const g = GallerySchema.parse(t.config.gallery ?? {});
  const slug = portfolioSlugFor(entry, version);
  const slugCol = mapping.slug;
  if (!slugCol) throw new HttpError(400, "Map the Slug field to a column in Settings: Shipnote needs it to avoid creating duplicates.");
  const pubCol = mapping.published;
  const newId = deps.uuid ?? (() => crypto.randomUUID());

  const { data: existing, error: findErr } = await client.from(table).select(["id", pubCol].filter(Boolean).join(",")).eq(slugCol, slug).maybeSingle<Record<string, unknown>>();
  if (findErr) throw new HttpError(502, `Could not read your portfolio table "${table}": ${findErr.message}`, "PORTFOLIO_READ");
  if (existing && pubCol && existing[pubCol] === true) {
    throw new HttpError(409, `An entry with the slug "${slug}" is already published on your portfolio. Shipnote never changes a live entry: change the slug, or unpublish that entry first.`, "PORTFOLIO_LIVE");
  }

  const createdPaths: string[] = [];
  const createdMedia: string[] = [];
  let id = (existing?.id as string | undefined) ?? "";
  let createdRow = false;
  const uploadedUrl = new Map<string, string>();
  const skipped: PublishResult["skipped"] = [];
  const skip = (file: string, reason: string): null => { if (!skipped.some((s) => s.file === file)) skipped.push({ file, reason }); return null; };

  const upload = async (file: string): Promise<string | null> => {
    if (uploadedUrl.has(file)) return uploadedUrl.get(file)!;
    if (skipped.some((s) => s.file === file)) return null; // already tried and skipped (e.g. it is both a gallery image and the project image)
    const type = CONTENT_TYPE(file);
    if (!type) return skip(file, "not an image type your portfolio accepts");
    const bytes = await deps.downloadMedia(file);
    if (!bytes) return skip(file, "the file could not be read from Shipnote");
    if (bytes.byteLength > g.maxBytes) return skip(file, `larger than ${Math.round(g.maxBytes / 1024 / 1024)} MB`);
    const path = `${g.dir ? `${g.dir}/` : ""}${newId()}.${type.split("/")[1]}`;
    const up = await client.storage.from(g.bucket).upload(path, bytes, { contentType: type });
    if (up.error) throw new HttpError(502, `Uploading ${file} to your "${g.bucket}" bucket failed: ${up.error.message}`, "PORTFOLIO_UPLOAD");
    createdPaths.push(path);
    if (g.mediaTable) {
      const reg = await client.from(g.mediaTable).insert({ bucket: g.bucket, storage_path: path, file_name: file.split("/").pop(), mime_type: type, size_bytes: bytes.byteLength });
      if (reg.error) throw new HttpError(502, `Recording ${file} in your media library failed: ${reg.error.message}`, "PORTFOLIO_MEDIA");
      createdMedia.push(path);
    }
    const url = client.storage.from(g.bucket).getPublicUrl(path).data.publicUrl;
    uploadedUrl.set(file, url);
    return url;
  };

  try {
    const base = { slug, mapping, technologiesAs: t.config.technologiesAs ?? "array" } as const;
    // images first, so the row already points at them
    const gallery: Array<{ url: string; alt: string }> = [];
    for (const item of entry.gallery) { const url = await upload(item.file); if (url) gallery.push({ url, alt: item.alt }); }
    const imageUrl = entry.projectImage ? await upload(entry.projectImage) : null;

    if (existing) {
      const { error } = await client.from(table).update(entryToRow(entry, { ...base, imageUrl, update: true })).eq("id", id);
      if (error) throw new HttpError(502, `Updating your draft failed: ${error.message}`, "PORTFOLIO_WRITE");
      if (gallery.length || entry.gallery.length) await client.from(g.table).delete().eq(g.projectColumn, id);
    } else {
      const ins = await client.from(table).insert(entryToRow(entry, { ...base, imageUrl, update: false })).select("id").single<{ id: string }>();
      if (ins.error || !ins.data) throw new HttpError(502, `Saving the draft to your portfolio failed: ${ins.error?.message ?? "no row returned"}`, "PORTFOLIO_WRITE");
      id = ins.data.id; createdRow = true;
    }
    if (gallery.length) {
      const rows = gallery.map((x, i) => ({ [g.projectColumn]: id, [g.urlColumn]: x.url, [g.altColumn]: x.alt, [g.orderColumn]: i }));
      const { error } = await client.from(g.table).insert(rows);
      if (error) throw new HttpError(502, `Saving the gallery failed: ${error.message}`, "PORTFOLIO_GALLERY");
    }
    return { id, slug, created: createdRow, uploaded: gallery.length, skipped, published: false };
  } catch (e) {
    // leave nothing half-made behind
    try {
      if (createdRow && id) await client.from(table).delete().eq("id", id);
      if (createdMedia.length && g.mediaTable) await client.from(g.mediaTable).delete().in("storage_path", createdMedia);
      if (createdPaths.length) await client.storage.from(g.bucket).remove(createdPaths);
    } catch { /* best effort */ }
    throw e;
  }
}

/** A Supabase client for the person's portfolio project, using the key they saved (stored encrypted). */
export function portfolioClient(t: PortfolioTarget): SupabaseClient {
  const { url, key } = t.config;
  if (!url || !key) throw new HttpError(412, "Add your portfolio's Supabase URL and key in Settings first.", "PORTFOLIO_NOT_CONFIGURED");
  return createClient(url, decrypt(key), { auth: { persistSession: false } });
}
