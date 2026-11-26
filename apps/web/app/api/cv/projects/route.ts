import type { NextRequest } from "next/server";
import { z } from "zod";
import { MasterCVSchema } from "@shipnote/shared";
import { handle } from "@/lib/api";
import { HttpError, requireUser } from "@/lib/supabase/server";
import { addAccepted, buildCv, removeAccepted } from "@/lib/cvBuild";

const Body = z.object({ projectId: z.uuid(), action: z.enum(["add", "remove"]).default("add") });

/**
 * Add a project to (or remove it from) your master CV. This saves to the database straight away and returns exactly
 * what the CV now contains, so the page can show the entry before anything is downloaded.
 */
export async function POST(req: NextRequest) {
  return handle(async () => {
    const { projectId, action } = Body.parse(await req.json());
    const { sb, user } = await requireUser();
    const { data: master } = await sb.from("master_cv").select("data,accepted_projects").eq("user_id", user.id).maybeSingle();
    if (!master) throw new HttpError(412, "Upload and confirm your CV first, then add projects to it.", "NO_MASTER_CV");
    // read with the person's own session: row level security proves they own the project
    const { data: project } = await sb.from("projects").select("id,name,cv_entry").eq("id", projectId).single();
    if (!project) throw new HttpError(404, "Project not found");
    const current = ((master.accepted_projects as string[] | null) ?? []);
    const accepted = action === "add" ? addAccepted(current, projectId) : removeAccepted(current, projectId);
    const updatedAt = new Date().toISOString();
    const { error } = await sb.from("master_cv").update({ accepted_projects: accepted, updated_at: updatedAt }).eq("user_id", user.id);
    if (error) throw new Error(error.message);
    // Read it back so what we report is what is actually saved, not what we hoped to save.
    const { data: saved } = await sb.from("master_cv").select("accepted_projects,updated_at").eq("user_id", user.id).single();
    if (!saved || (saved.accepted_projects as string[]).includes(projectId) !== (action === "add")) throw new Error("The change was not saved. Try again.");
    const ids = saved.accepted_projects as string[];
    const { data: projects } = ids.length ? await sb.from("projects").select("id,name,cv_entry").in("id", ids) : { data: [] };
    const built = buildCv(MasterCVSchema.parse(master.data), ids, projects ?? []);
    return { accepted_projects: ids, updated_at: saved.updated_at, added: built.added, inCv: ids.includes(projectId) };
  });
}
