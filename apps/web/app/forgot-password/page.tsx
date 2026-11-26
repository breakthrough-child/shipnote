"use client";
import Link from "next/link";
import { useState } from "react";
import { AuthCard, Notice, friendlyAuthError } from "@/components/AuthUi";
import { supabaseBrowser } from "@/lib/supabase/client";
import { btnPrimary, label } from "@/lib/ui";

export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { error } = await supabaseBrowser().auth.resetPasswordForEmail(email.trim(), { redirectTo: `${window.location.origin}/auth/callback?next=/reset-password` });
    setBusy(false);
    // Same message whether or not the address has an account, so this page cannot be used to probe for accounts.
    setMsg(error && !/not found/i.test(error.message) ? { ok: false, text: friendlyAuthError(error.message) } : { ok: true, text: "If that address has an account, a reset link is on its way. It works once and expires soon." });
  }
  return (
    <AuthCard title="Reset your password" subtitle="Enter your email and we will send a link.">
      <form onSubmit={submit} className="space-y-3">
        <div className="space-y-1.5"><label className={label} htmlFor="email">Email</label><input id="email" type="email" required autoComplete="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
        <button disabled={busy} className={`${btnPrimary} w-full`}>{busy ? "Sending…" : "Send reset link"}</button>
        {msg && <Notice kind={msg.ok ? "ok" : "err"}>{msg.text}</Notice>}
      </form>
      <p className="text-sm"><Link href="/login">Back to sign in</Link></p>
    </AuthCard>
  );
}
