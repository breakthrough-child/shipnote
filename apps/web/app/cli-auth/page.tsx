import { redirect } from "next/navigation";
import { supabaseAdmin, supabaseServer } from "@/lib/supabase/server";
import { publicEnv } from "@/lib/env";

/** The CLI opens this page; after sign-in we hand the session to the CLI's loopback server. */
export default async function CliAuth({ searchParams }: { searchParams: Promise<{ port?: string; state?: string }> }) {
  const { port, state } = await searchParams;
  if (!port || !/^\d{2,5}$/.test(port) || !state || !/^[a-f0-9]{32}$/.test(state)) return <p>Invalid CLI login request.</p>;
  const sb = await supabaseServer();
  const { data } = await sb.auth.getSession();
  if (!data.session) redirect(`/login?next=${encodeURIComponent(`/cli-auth?port=${port}&state=${state}`)}`);
  // Remember that this account has linked a CLI, so the "Get started" checklist can tick that step. app_metadata can only
  // be written with the service key (users cannot edit it); this is a UI hint, not a permission, so a failure is ignored.
  try {
    const { data: u } = await sb.auth.getUser();
    if (u.user) await supabaseAdmin().auth.admin.updateUserById(u.user.id, { app_metadata: { ...u.user.app_metadata, cli_linked_at: new Date().toISOString() } });
  } catch { /* hint only */ }
  const e = publicEnv();
  const q = new URLSearchParams({ state, access_token: data.session.access_token, refresh_token: data.session.refresh_token, user_id: data.session.user.id, supabase_url: e.NEXT_PUBLIC_SUPABASE_URL, anon_key: e.NEXT_PUBLIC_SUPABASE_ANON_KEY });
  redirect(`http://127.0.0.1:${port}/callback?${q}`);
}
