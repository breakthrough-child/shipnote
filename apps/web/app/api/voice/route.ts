import type { NextRequest } from "next/server";
import { z } from "zod";
import { handle } from "@/lib/api";
import { askText } from "@/lib/llm";
import { HttpError, requireUser } from "@/lib/supabase/server";
import { resolveApiKey } from "@/lib/keyProvider";

const Body = z.object({ samples: z.array(z.string().min(20)).min(3).max(10) });

export async function GET() {
  return handle(async () => {
    const { sb, user } = await requireUser();
    const { data } = await sb.from("voice_profiles").select("samples,style_guide").eq("user_id", user.id).maybeSingle();
    return data ?? { samples: [], style_guide: "" };
  });
}

export async function PUT(req: NextRequest) {
  return handle(async () => {
    const parsed = Body.safeParse(await req.json());
    if (!parsed.success) throw new HttpError(400, "Paste between 3 and 10 past posts (each at least 20 characters).");
    const { sb, user } = await requireUser();
    const { apiKey } = await resolveApiKey(user.id);
    const { value: style, costUsd } = await askText(
      apiKey,
      "You analyse writing style. Output a concise style guide (under 250 words) covering: sentence length, tone, openings, structure, vocabulary, punctuation habits, what the author avoids. Describe patterns only; do not quote long passages.",
      parsed.data.samples.map((s, i) => `--- Post ${i + 1} ---\n${s}`).join("\n\n"),
    );
    const { error } = await sb.from("voice_profiles").upsert({ user_id: user.id, samples: parsed.data.samples, style_guide: style, updated_at: new Date().toISOString() });
    if (error) throw new Error(error.message);
    return { style_guide: style, costUsd };
  });
}
