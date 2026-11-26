import { notFound } from "next/navigation";
import { LinkedInDraftSchema } from "@shipnote/shared";
import { supabaseServer } from "@/lib/supabase/server";
import ProjectView, { type ProjectRow } from "./ProjectView";
import { MODEL } from "@/lib/env";
import { ensureAndListPosts, linkedInState } from "@/lib/postStore";
import { toClient } from "@/lib/posts";

export const dynamic = "force-dynamic";

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const sb = await supabaseServer();
  const { data: p } = await sb.from("projects").select("*").eq("id", id).single();
  if (!p) notFound();
  const { data: { user } } = await sb.auth.getUser();
  const files: string[] = [...p.capture.screenshots.map((s: { file: string }) => s.file), p.capture.video, p.capture.gif].filter(Boolean);
  const urls: Record<string, string> = {};
  if (files.length) {
    const { data } = await sb.storage.from("project-media").createSignedUrls(files.map((f) => `${user!.id}/${id}/${f}`), 3600);
    data?.forEach((d, i) => { if (d.signedUrl) urls[files[i]!] = d.signedUrl; });
  }
  // One post row per generated LinkedIn variant. null = migration 0004 has not been run (or the server key is missing).
  let posts = null;
  let pastPost: { url: string } | null = null;
  let postsProblem: "migration" | "error" | null = null;
  try {
    const r = await ensureAndListPosts(user!.id, { id, linkedin: LinkedInDraftSchema.parse(p.linkedin), files: files.filter((f) => !f.endsWith(".gif")), legacy: { postUrl: p.linkedin_post_url ?? null, dismissed: !!p.past_post_dismissed_at } });
    if (r) { posts = r.posts.map(toClient); pastPost = r.pastPost; } else postsProblem = "migration";
  } catch (e) {
    console.error("posts unavailable", e instanceof Error ? e.message : e);
    postsProblem = "error";
  }
  const connection = await linkedInState(user!.id);
  const { data: cvRow } = await sb.from("master_cv").select("accepted_projects").eq("user_id", user!.id).maybeSingle();
  const { data: target } = await sb.from("portfolio_targets").select("mode").eq("user_id", user!.id).maybeSingle();
  return <ProjectView project={p as ProjectRow} urls={urls} model={MODEL} reportChars={JSON.stringify(p.report).length} posts={posts} pastPost={pastPost} postsProblem={postsProblem} portfolioMode={target?.mode === "supabase" ? "supabase" : "export"} linkedinState={connection} cvState={{ hasMasterCv: !!cvRow, inCv: ((cvRow?.accepted_projects as string[] | undefined) ?? []).includes(id) }} />;
}
