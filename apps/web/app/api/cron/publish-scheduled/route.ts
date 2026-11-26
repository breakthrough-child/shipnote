import { NextResponse, type NextRequest } from "next/server";
import { cronAuthorized } from "@/lib/cronAuth";
import { livePostDeps } from "@/lib/postStore";
import { runDuePosts } from "@/lib/posts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  if (!process.env.CRON_SECRET) return NextResponse.json({ error: "CRON_SECRET is not set (at least 16 characters), so scheduled publishing is switched off." }, { status: 503 });
  if (!cronAuthorized(req.headers.get("authorization"), process.env.CRON_SECRET)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const s = await runDuePosts(livePostDeps());
    // Counts and outcomes only: never post text, tokens or error bodies in the cron log.
    console.log(`[cron] publish-scheduled claimed=${s.claimed} published=${s.published} failed=${s.failed} needsReconnect=${s.needsReconnect} deferred=${s.skipped}`);
    return NextResponse.json({ ok: true, ...s });
  } catch (e) {
    console.error("[cron] publish-scheduled failed", e instanceof Error ? e.message : e);
    return NextResponse.json({ ok: false, error: "Run failed" }, { status: 500 });
  }
}
