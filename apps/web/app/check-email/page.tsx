"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AuthCard, Notice, friendlyAuthError, useNextPath } from "@/components/AuthUi";
import { supabaseBrowser } from "@/lib/supabase/client";
import { btnSecondary } from "@/lib/ui";

export default function CheckEmail() {
  const next = useNextPath();
  const [email, setEmail] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => { setEmail(new URLSearchParams(window.location.search).get("email") ?? ""); }, []);

  async function resend() {
    if (!email) return setMsg({ ok: false, text: "Enter your email on the sign-up page again to get a new link." });
    const { error } = await supabaseBrowser().auth.resend({ type: "signup", email, options: { emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}` } });
    setMsg(error ? { ok: false, text: friendlyAuthError(error.message) } : { ok: true, text: "Sent. It can take a minute; check spam too." });
  }
  return (
    <AuthCard title="Check your email" subtitle={email ? `We sent a confirmation link to ${email}.` : "We sent you a confirmation link."}>
      <p className="text-muted">Open the link to confirm your address, then you will be signed in. The link works once and expires soon.</p>
      <button onClick={resend} className={`${btnSecondary} w-full`}>Send a new link</button>
      {msg && <Notice kind={msg.ok ? "ok" : "err"}>{msg.text}</Notice>}
      <p className="text-sm text-muted">Wrong address? <Link href="/signup">Start again</Link>. Confirmed already? <Link href={`/login?next=${encodeURIComponent(next)}`}>Sign in</Link>.</p>
    </AuthCard>
  );
}
