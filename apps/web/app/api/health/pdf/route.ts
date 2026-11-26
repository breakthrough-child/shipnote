import { NextResponse, type NextRequest } from "next/server";
import crypto from "node:crypto";
import { MasterCVSchema } from "@shipnote/shared";
import { mergeCV, renderCvPdf } from "@/lib/cv";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Deployment self-test for the PDF renderer (serverless Chromium on Vercel). Renders a sample CV and returns the PDF.
 * Requires the header `x-health-token` to equal SHIPNOTE_HEALTH_TOKEN; without that env var set the route does not exist.
 */
export async function GET(req: NextRequest) {
  const expected = process.env.SHIPNOTE_HEALTH_TOKEN;
  const given = req.headers.get("x-health-token") ?? "";
  const a = Buffer.from(given), b = Buffer.from(expected ?? "");
  if (!expected || a.length !== b.length || !crypto.timingSafeEqual(a, b)) return new NextResponse("Not found", { status: 404 });
  const cv = MasterCVSchema.parse({
    name: "Health Check", headline: "Deployment self-test", contact: ["health@example.com"], summary: "Sample CV used to verify PDF rendering.",
    experience: [{ company: "Example Co", role: "Engineer", dates: "2024-2026", bullets: ["Verified the PDF renderer works in production."] }],
    projects: [{ name: "Shipnote", bullets: ["Rendered by serverless Chromium."] }], skills: ["TypeScript"],
  });
  const started = Date.now();
  try {
    const pdf = await renderCvPdf(mergeCV(cv, []));
    return new NextResponse(new Uint8Array(pdf), { headers: { "content-type": "application/pdf", "x-render-ms": String(Date.now() - started), "cache-control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e), ms: Date.now() - started }, { status: 500 });
  }
}
