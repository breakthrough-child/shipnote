import type { NextRequest } from "next/server";
import { z } from "zod";
import { handle } from "@/lib/api";
import { HttpError, requireUser } from "@/lib/supabase/server";

// "None of these": the past post found for this project is not one of the generated versions, so stop asking about it.
const Body = z.object({ action: z.literal("dismiss"), confirm: z.literal(true) });

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    Body.parse(await req.json());
    const { id } = await ctx.params;
    const { sb } = await requireUser();
    const { data, error } = await sb.from("projects").update({ past_post_dismissed_at: new Date().toISOString() }).eq("id", id).select("id").single();
    if (error) {
      if (/past_post_dismissed_at/.test(error.message)) throw new HttpError(412, "One more database update is needed for this: run supabase/migrations/0005_fix_published_marks.sql in the Supabase SQL editor.", "MIGRATION_0005");
      throw new HttpError(404, "Project not found");
    }
    if (!data) throw new HttpError(404, "Project not found");
    return { ok: true };
  });
}
