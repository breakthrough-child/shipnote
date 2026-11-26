import type { NextRequest } from "next/server";
import { handle } from "@/lib/api";
import { requireUser } from "@/lib/supabase/server";
import { PortfolioTargetSchema } from "@/lib/portfolio";
import { encrypt, isEncrypted } from "@/lib/crypto";

/** The portfolio project's key is encrypted at rest and never returned: the client only learns whether one is set. */
export async function GET() {
  return handle(async () => {
    const { sb, user } = await requireUser();
    const { data } = await sb.from("portfolio_targets").select("mode,config").eq("user_id", user.id).maybeSingle();
    if (!data) return { mode: "export", config: { mapping: {} }, hasKey: false };
    const { key, ...rest } = (data.config ?? {}) as Record<string, unknown>;
    return { mode: data.mode, config: rest, hasKey: typeof key === "string" && key.length > 0 };
  });
}

export async function PUT(req: NextRequest) {
  return handle(async () => {
    const { sb, user } = await requireUser();
    const t = PortfolioTargetSchema.parse(await req.json());
    let key = t.config.key;
    if (!key) {
      // blank = keep the stored key
      const { data } = await sb.from("portfolio_targets").select("config").eq("user_id", user.id).maybeSingle();
      key = ((data?.config ?? {}) as { key?: string }).key;
    } else if (!isEncrypted(key)) key = encrypt(key);
    const { error } = await sb.from("portfolio_targets").upsert({ user_id: user.id, mode: t.mode, config: { ...t.config, key }, updated_at: new Date().toISOString() });
    if (error) throw new Error(error.message);
    return { ok: true };
  });
}

