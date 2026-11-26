import type { NextRequest } from "next/server";
import { z } from "zod";
import { BriefingSchema, CVEntrySchema, PortfolioDraftSchema } from "@shipnote/shared";
import { handle } from "@/lib/api";
import { HttpError, requireUser } from "@/lib/supabase/server";

// LinkedIn posts are edited through /posts/[style] (each variant has its own text, media and status), not here.
const Patch = z.object({
  briefing: BriefingSchema.optional(), portfolio: PortfolioDraftSchema.optional(), cv_entry: CVEntrySchema.optional(),
  status: z.enum(["draft", "approved"]).optional(),
}).strict();

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params;
    const { sb } = await requireUser();
    const patch = Patch.parse(await req.json());
    const { data, error } = await sb.from("projects").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id).select("id,status").single();
    if (error || !data) throw new HttpError(404, "Project not found");
    return data;
  });
}
