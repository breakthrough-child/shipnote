import type { NextRequest } from "next/server";
import { z } from "zod";
import { PORTFOLIO_VERSIONS, normalizePortfolio, portfolioSlugFor, portfolioToMarkdown, type PortfolioVersion } from "@shipnote/shared";
import { handle } from "@/lib/api";
import { HttpError, requireUser } from "@/lib/supabase/server";
import { PortfolioTargetSchema, portfolioClient, publishDraft } from "@/lib/portfolio";

export const maxDuration = 60;

/**
 * Save either portfolio version (or both) to the person's portfolio as a DRAFT, or export it as a file. Needs confirm: true
 * (sent after the confirmation dialog). Nothing is ever published live: the entry is written with published = false.
 */
const Body = z.object({
  confirm: z.literal(true),
  format: z.enum(["md", "json"]).default("md"),
  versions: z.array(z.enum(PORTFOLIO_VERSIONS)).min(1).max(2).default(["long"]),
});

const columnMissing = (e: { code?: string; message?: string } | null) => !!e && (e.code === "42703" || /portfolio_published/.test(e.message ?? ""));

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { format, versions } = Body.parse(await req.json());
    const { id } = await ctx.params;
    const { sb, user } = await requireUser();
    const first = await sb.from("projects").select("portfolio,portfolio_published").eq("id", id).single();
    let p: { portfolio: unknown; portfolio_published?: Record<string, string> | null } | null = first.data;
    let canRecord = true;
    if (first.error && columnMissing(first.error)) { // migration 0004 not run yet: still save, just can't remember per-version times
      canRecord = false;
      p = (await sb.from("projects").select("portfolio").eq("id", id).single()).data;
    }
    if (!p) throw new HttpError(404, "Project not found");
    const draft = normalizePortfolio(p.portfolio);
    const { data: t } = await sb.from("portfolio_targets").select("mode,config").eq("user_id", user.id).maybeSingle();
    const target = PortfolioTargetSchema.parse(t ?? { mode: "export" });
    const now = new Date().toISOString();
    const results: Array<{ version: PortfolioVersion; slug: string; saved: boolean; created?: boolean; uploaded?: number; skipped?: Array<{ file: string; reason: string }>; filename?: string; content?: string }> = [];

    if (target.mode === "supabase") {
      const client = portfolioClient(target);
      const downloadMedia = async (file: string) => {
        const { data } = await sb.storage.from("project-media").download(`${user.id}/${id}/${file}`);
        return data ? new Uint8Array(await data.arrayBuffer()) : null;
      };
      for (const v of [...new Set(versions)]) {
        const r = await publishDraft(target, draft[v], v, { client, downloadMedia });
        results.push({ version: v, slug: r.slug, saved: true, created: r.created, uploaded: r.uploaded, skipped: r.skipped });
      }
    } else {
      for (const v of [...new Set(versions)]) {
        // the short version is saved under <slug>-short so both can live side by side
        const entry = { ...draft[v], slug: portfolioSlugFor(draft[v], v) };
        results.push({ version: v, slug: entry.slug, saved: false, filename: `${entry.slug}.${format === "md" ? "md" : "json"}`, content: format === "md" ? portfolioToMarkdown(entry) : JSON.stringify(entry, null, 2) });
      }
    }
    const marks = { ...(p.portfolio_published ?? {}), ...Object.fromEntries(results.map((r) => [r.version, now])) };
    await sb.from("projects").update({ portfolio_published_at: now, ...(canRecord ? { portfolio_published: marks } : {}) }).eq("id", id);
    return { mode: target.mode, results, published: canRecord ? marks : {} };
  });
}
