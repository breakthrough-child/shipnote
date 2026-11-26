import { NextResponse } from "next/server";
import { MasterCVSchema } from "@shipnote/shared";
import { HttpError, requireUser } from "@/lib/supabase/server";
import { renderCvPdf } from "@/lib/cv";
import { buildCv, pdfFilename } from "@/lib/cvBuild";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Never cached anywhere: a download is always rendered fresh from the latest saved master CV. */
const NO_STORE = { "cache-control": "no-store, no-cache, must-revalidate, max-age=0", pragma: "no-cache", vary: "Cookie" };

const fail = (status: number, error: string, code: string) => NextResponse.json({ error, code }, { status, headers: NO_STORE });

/**
 * Renders the saved master CV plus the accepted projects (in the saved order) to a PDF. If anything fails it returns a
 * clear error: it never falls back to an older file or a cached copy.
 */
export async function GET() {
  try {
    const { sb, user } = await requireUser();
    const { data: row } = await sb.from("master_cv").select("data,accepted_projects,updated_at").eq("user_id", user.id).maybeSingle();
    if (!row) return fail(412, "Upload and confirm your CV first.", "NO_MASTER_CV");
    const ids = (row.accepted_projects as string[] | null) ?? [];
    const { data: projects } = ids.length ? await sb.from("projects").select("id,name,cv_entry").in("id", ids) : { data: [] };
    const { cv, added, missing } = buildCv(MasterCVSchema.parse(row.data), ids, projects ?? []);
    let pdf: Buffer;
    try {
      pdf = await renderCvPdf(cv);
    } catch (e) {
      console.error("cv pdf render failed", e instanceof Error ? e.message : e);
      return fail(500, "We couldn't create the PDF just now. Nothing was changed and no old file was sent. Try again in a moment.", "PDF_RENDER_FAILED");
    }
    const now = new Date();
    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        ...NO_STORE,
        "content-type": "application/pdf",
        "content-disposition": `attachment; filename="${pdfFilename(now)}"`,
        // what is inside, so the page can tell you exactly what you downloaded
        "x-cv-saved-at": String(row.updated_at ?? ""),
        "x-cv-generated-at": now.toISOString(),
        "x-cv-projects": encodeURIComponent(JSON.stringify(added)),
        "x-cv-missing": String(missing.length),
      },
    });
  } catch (e) {
    if (e instanceof HttpError) return fail(e.status, e.message, e.code ?? "ERROR");
    console.error("cv pdf failed", e instanceof Error ? e.message : e);
    return fail(500, "We couldn't create the PDF just now. Try again in a moment.", "PDF_FAILED");
  }
}
