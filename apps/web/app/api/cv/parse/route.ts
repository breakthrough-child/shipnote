import type { NextRequest } from "next/server";
import mammoth from "mammoth";
import { MasterCVSchema } from "@shipnote/shared";
import { handle } from "@/lib/api";
import { askJson } from "@/lib/llm";
import { HttpError, requireUser } from "@/lib/supabase/server";
import { resolveApiKey } from "@/lib/keyProvider";

export const runtime = "nodejs";

/** Parses an uploaded CV (PDF, DOCX or text). Returns a proposal; the user confirms it via PUT /api/cv. */
export async function POST(req: NextRequest) {
  return handle(async () => {
    const { user } = await requireUser();
    const { apiKey } = await resolveApiKey(user.id);
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new HttpError(400, "Upload a file in the 'file' field.");
    if (file.size > 8_000_000) throw new HttpError(413, "File too large (8MB max).");
    const system = "Extract a CV into structured JSON exactly as written. Do not invent or embellish anything. Put side projects under projects (with bullets), jobs under experience.";
    const name = file.name.toLowerCase();
    const buf = Buffer.from(await file.arrayBuffer());
    if (name.endsWith(".pdf")) {
      const r = await askJson(MasterCVSchema, system, "Parse the attached CV.", { apiKey, pdfBase64: buf.toString("base64"), maxTokens: 6000 });
      return { cv: r.value, costUsd: r.costUsd };
    }
    const text = name.endsWith(".docx") ? (await mammoth.extractRawText({ buffer: buf })).value : buf.toString("utf8");
    if (text.trim().length < 50) throw new HttpError(422, "Could not read any text from that file.");
    const r = await askJson(MasterCVSchema, system, `CV text:\n${text.slice(0, 40000)}`, { apiKey, maxTokens: 6000 });
    return { cv: r.value, costUsd: r.costUsd };
  });
}
