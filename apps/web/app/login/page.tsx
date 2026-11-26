"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AuthCard, GithubButton, Legal, Notice, friendlyAuthError, useNextPath } from "@/components/AuthUi";
import { supabaseBrowser } from "@/lib/supabase/client";
import { btnPrimary, label } from "@/lib/ui";

export default function Login() {
  const next = useNextPath();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  // An expired or reused email link sends people back here with ?error=...
  useEffect(() => {
    const m = new URLSearchParams(window.location.search).get("error");
    if (m) setErr(friendlyAuthError(m));
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    const { error } = await supabaseBrowser().auth.signInWithPassword({ email: email.trim(), password });
    if (error) {
      setBusy(false);
      if (error.message.toLowerCase().includes("email not confirmed")) window.location.href = `/check-email?email=${encodeURIComponent(email.trim())}&next=${encodeURIComponent(next)}`;
      else setErr(friendlyAuthError(error.message));
      return;
    }
    window.location.href = next; // full navigation so the server sees the new session cookie
  }

  return (
    <AuthCard title="Sign in to Shipnote" subtitle="Welcome back." footer={<><Legal /></>}>
      <form onSubmit={submit} className="space-y-3">
        <div className="space-y-1.5"><label className={label} htmlFor="email">Email</label><input id="email" type="email" required autoComplete="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
        <div className="space-y-1.5"><label className={label} htmlFor="password">Password</label><input id="password" type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></div>
        <button disabled={busy} className={`${btnPrimary} w-full`}>{busy ? "Signing in…" : "Sign in"}</button>
        {err && <Notice kind="err">{err}</Notice>}
      </form>
      <div className="flex flex-wrap justify-between gap-2 text-sm">
        <Link href="/forgot-password">Forgot password?</Link>
        <Link href={`/signup?next=${encodeURIComponent(next)}`}>Create an account</Link>
      </div>
      <GithubButton next={next} />
    </AuthCard>
  );
}
