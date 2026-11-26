"use client";
import Link from "next/link";
import { useState } from "react";
import { AuthCard, GithubButton, Legal, Notice, friendlyAuthError, useNextPath } from "@/components/AuthUi";
import { supabaseBrowser } from "@/lib/supabase/client";
import { btnPrimary, label } from "@/lib/ui";

export default function Signup() {
  const next = useNextPath();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    if (password.length < 8) return setErr("Choose a password of at least 8 characters.");
    if (password !== again) return setErr("The two passwords do not match.");
    setBusy(true);
    const { data, error } = await supabaseBrowser().auth.signUp({
      email: email.trim(), password,
      options: { emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}` },
    });
    setBusy(false);
    if (error) return setErr(friendlyAuthError(error.message));
    // Supabase hides whether an address is already registered: an empty identities list means it is.
    if (data.user && data.user.identities && data.user.identities.length === 0) return setErr("An account with that email already exists. Sign in instead, or use Forgot password.");
    if (data.session) window.location.href = next; // email confirmation is off: signed in immediately
    else window.location.href = `/check-email?email=${encodeURIComponent(email.trim())}&next=${encodeURIComponent(next)}`;
  }

  return (
    <AuthCard title="Create your account" subtitle="Free. You bring your own Anthropic key." footer={<Legal />}>
      <form onSubmit={submit} className="space-y-3">
        <div className="space-y-1.5"><label className={label} htmlFor="email">Email</label><input id="email" type="email" required autoComplete="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
        <div className="space-y-1.5"><label className={label} htmlFor="password">Password</label><input id="password" type="password" required minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} /><p className="text-xs text-muted">At least 8 characters.</p></div>
        <div className="space-y-1.5"><label className={label} htmlFor="again">Repeat password</label><input id="again" type="password" required autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} /></div>
        <button disabled={busy} className={`${btnPrimary} w-full`}>{busy ? "Creating…" : "Create account"}</button>
        {err && <Notice kind="err">{err}</Notice>}
      </form>
      <p className="text-sm">Already have an account? <Link href={`/login?next=${encodeURIComponent(next)}`}>Sign in</Link></p>
      <GithubButton next={next} />
    </AuthCard>
  );
}
