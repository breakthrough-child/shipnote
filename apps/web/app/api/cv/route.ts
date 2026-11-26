import type { NextRequest } from "next/server";
import { z } from "zod";
import { MasterCVSchema } from "@shipnote/shared";
import { handle } from "@/lib/api";
import { requireUser } from "@/lib/supabase/server";

const Put = z.object({ data: MasterCVSchema, accepted_projects: z.array(z.string()).default([]) });

export async function GET() {
  return handle(async () => {
    const { sb, user } = await requireUser();
    const { data } = await sb.from("master_cv").select("data,accepted_projects,updated_at").eq("user_id", user.id).maybeSingle();
    return data ?? null;
  });
}

export async function PUT(req: NextRequest) {
  return handle(async () => {
    const { sb, user } = await requireUser();
    const b = Put.parse(await req.json());
    const updatedAt = new Date().toISOString();
    const { error } = await sb.from("master_cv").upsert({ user_id: user.id, data: b.data, accepted_projects: b.accepted_projects, updated_at: updatedAt });
    if (error) throw new Error(error.message);
    return { ok: true, updated_at: updatedAt };
  });
}
