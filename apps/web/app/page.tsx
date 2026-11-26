import { supabaseServer } from "@/lib/supabase/server";
import Landing from "@/components/landing/Landing";
import ProjectsHome from "@/components/ProjectsHome";
import { keyStatus } from "@/lib/keyProvider";

export const dynamic = "force-dynamic";

export default async function Home() {
  const sb = await supabaseServer();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return <Landing />;

  const { data: projects, error } = await sb.from("projects").select("id,name,status,updated_at,report").order("updated_at", { ascending: false });
  const rows = (projects ?? []).map((p) => ({
    id: p.id as string,
    name: p.name as string,
    status: p.status as "draft" | "approved" | "published",
    summary: ((p.report as { summary?: string }).summary ?? "").slice(0, 160),
    updated: new Date(p.updated_at as string).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }),
  }));
  // Onboarding hints. The key status needs the server key and migration 0003; if either is missing, show the step as not done.
  const keySet = rows.length === 0 ? await keyStatus(auth.user.id).then((k) => k.set).catch(() => false) : false;
  const cliLinked = !!(auth.user.app_metadata as { cli_linked_at?: string } | undefined)?.cli_linked_at;
  return <ProjectsHome rows={rows} error={error?.message} onboarding={{ keySet, cliLinked }} />;
}
