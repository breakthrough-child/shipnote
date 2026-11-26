import type { NextRequest } from "next/server";
import { z } from "zod";
import { PORTFOLIO_VERSIONS, normalizePortfolio, portfolioSlugFor, portfolioToMdx, type PortfolioVersion } from "@shipnote/shared";
import { handle } from "@/lib/api";
import { HttpError, requireUser } from "@/lib/supabase/server";
import { PortfolioTargetSchema, publishToSupabase } from "@/lib/portfolio";

/** Publish or export either portfolio version, or both. Requires confirm: true (sent after the confirmation dialog). */
const Body = z.object({
  confirm: z.literal(true),
  format: z.enum(["mdx", "json"]).default("mdx"),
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
    if (first.error && columnMissing(first.error)) { // migration 0004 not run yet: still publish, just can't remember per-version times
      canRecord = false;
      p = (await sb.from("projects").select("portfolio").eq("id", id).single()).data;
    }
    if (!p) throw new HttpError(404, "Project not found");
    const draft = normalizePortfolio(p.portfolio);
    const { data: t } = await sb.from("portfolio_targets").select("mode,config").eq("user_id", user.id).maybeSingle();
    const target = PortfolioTargetSchema.parse(t ?? { mode: "export" });
    const now = new Date().toISOString();
    const results: Array<{ version: PortfolioVersion; published: boolean; filename?: string; content?: string }> = [];
    for (const v of [...new Set(versions)]) {
      // the short version is saved under <slug>-short so both can live side by side in the same table or folder
      const entry = { ...draft[v], slug: portfolioSlugFor(draft[v], v) };
      if (target.mode === "supabase") {
        await publishToSupabase(target, entry);
        results.push({ version: v, published: true });
      } else {
        results.push({ version: v, published: false, filename: `${entry.slug}.${format}`, content: format === "mdx" ? portfolioToMdx(entry) : JSON.stringify(entry, null, 2) });
      }
    }
    const marks = { ...(p.portfolio_published ?? {}), ...Object.fromEntries(results.map((r) => [r.version, now])) };
    await sb.from("projects").update({ portfolio_published_at: now, ...(canRecord ? { portfolio_published: marks } : {}) }).eq("id", id);
    return { mode: target.mode, results, published: canRecord ? marks : {} };
  });
}
