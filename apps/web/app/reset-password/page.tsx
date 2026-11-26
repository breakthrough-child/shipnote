"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AuthCard, Notice, friendlyAuthError } from "@/components/AuthUi";
import { supabaseBrowser } from "@/lib/supabase/client";
import { btnPrimary, label } from "@/lib/ui";

export default function ResetPassword() {
  const [ready, setReady] = useState<boolean | null>(null);
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState(false);

  // The reset link signs the user in for this one purpose (see /auth/callback); without that session there is nothing to reset.
  useEffect(() => { void supabaseBrowser().auth.getSession().then(({ data }) => setReady(!!data.session)); }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    if (password.length < 8) return setErr("Choose a password of at least 8 characters.");
    if (password !== again) return setErr("The two passwords do not match.");
    setBusy(true);
    const { error } = await supabaseBrowser().auth.updateUser({ password });
    setBusy(false);
    if (error) return setErr(friendlyAuthError(error.message));
    setDone(true);
    setTimeout(() => { window.location.href = "/"; }, 1500);
  }

  if (ready === false) {
    return (
      <AuthCard title="This link has expired" subtitle="Reset links work once and expire soon.">
        <Link href="/forgot-password" className={`${btnPrimary} w-full`}>Send a new reset link</Link>
      </AuthCard>
    );
  }
  return (
    <AuthCard title="Choose a new password">
      {done ? <Notice kind="ok">Password updated. Taking you to your dashboard…</Notice> : (
        <form onSubmit={submit} className="space-y-3">
          <div className="space-y-1.5"><label className={label} htmlFor="password">New password</label><input id="password" type="password" required minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} /></div>
          <div className="space-y-1.5"><label className={label} htmlFor="again">Repeat new password</label><input id="again" type="password" required autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} /></div>
          <button disabled={busy || ready === null} className={`${btnPrimary} w-full`}>{busy ? "Saving…" : "Update password"}</button>
          {err && <Notice kind="err">{err}</Notice>}
        </form>
      )}
    </AuthCard>
  );
}
