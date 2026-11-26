import type { NextRequest } from "next/server";
import { z } from "zod";
import { handle } from "@/lib/api";
import { deleteUserKey, keyStatus, saveUserKey } from "@/lib/keyProvider";
import { validateKey } from "@/lib/llm";
import { HttpError, requireUser } from "@/lib/supabase/server";
import { MODEL } from "@/lib/env";

const Body = z.object({ apiKey: z.string().trim().min(20).max(300).regex(/^sk-ant-/, "That does not look like an Anthropic key (it should start with sk-ant-).") });

/** Only ever returns whether a key is set and its last 4 characters. The key itself never leaves the server after saving. */
export async function GET() {
  return handle(async () => {
    const { user } = await requireUser();
    return { ...(await keyStatus(user.id)), model: MODEL };
  });
}

export async function PUT(req: NextRequest) {
  return handle(async () => {
    const { user } = await requireUser();
    const parsed = Body.safeParse(await req.json());
    if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message ?? "Invalid key");
    try { await validateKey(parsed.data.apiKey); } catch (e) { throw new HttpError(400, e instanceof Error ? e.message : "Key check failed"); }
    await saveUserKey(user.id, parsed.data.apiKey);
    return keyStatus(user.id);
  });
}

export async function DELETE() {
  return handle(async () => {
    const { user } = await requireUser();
    await deleteUserKey(user.id);
    return { set: false, last4: null };
  });
}
