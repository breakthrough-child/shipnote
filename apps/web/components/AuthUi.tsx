"use client";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { SealMark } from "./SealMark";
import { card, hint } from "@/lib/ui";

/** The post-login destination from ?next=, only if it is a same-site path. */
export function useNextPath(): string {
  const [next, setNext] = useState("/");
  useEffect(() => {
    const n = new URLSearchParams(window.location.search).get("next");
    if (n && n.startsWith("/") && !n.startsWith("//")) setNext(n);
  }, []);
  return next;
}

/** Whether Supabase has GitHub sign-in enabled. The button stays hidden until this is known to be true. */
export function useGithubEnabled(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) return;
    fetch(`${url}/auth/v1/settings`, { headers: { apikey: key } })
      .then((r) => r.json())
      .then((s: { external?: { github?: boolean } }) => setOn(!!s.external?.github))
      .catch(() => setOn(false));
  }, []);
  return on;
}

/** Plain-language versions of Supabase auth errors, with what to do next. */
export function friendlyAuthError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("invalid login credentials")) return "That email and password do not match. Check them, or use Forgot password.";
  if (m.includes("email not confirmed")) return "Your email is not confirmed yet. Open the confirmation link we sent you, or ask for a new one on the check-your-email page.";
  if (m.includes("user already registered") || m.includes("already been registered")) return "An account with that email already exists. Sign in instead, or use Forgot password.";
  if (m.includes("password should be at least") || m.includes("weak password")) return "Choose a longer password (at least 8 characters).";
  if (m.includes("rate limit") || m.includes("too many") || m.includes("security purposes")) return "Too many attempts. Wait a minute and try again.";
  if (m.includes("same password") || m.includes("different from the old")) return "Choose a password different from your current one.";
  if (m.includes("expired") || m.includes("invalid") && m.includes("link") || m.includes("otp")) return "That link has expired or was already used. Request a new one (Forgot password, or the check-your-email page).";
  if (m.includes("fetch") || m.includes("network")) return "Could not reach the server. Check your connection and try again.";
  return message;
}

export function AuthCard({ title, subtitle, children, footer }: { title: string; subtitle?: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="mx-auto mt-4 max-w-md space-y-6 sm:mt-12">
      <div className="space-y-3 text-center">
        <SealMark className="mx-auto h-14 w-14" />
        <h1 className="text-4xl">{title}</h1>
        {subtitle && <p className="text-muted">{subtitle}</p>}
      </div>
      <div className={`${card} space-y-4`}>{children}</div>
      {footer && <p className={`${hint} text-center`}>{footer}</p>}
    </div>
  );
}

export const Legal = () => (
  <>By continuing you agree to the <Link href="/terms">Terms</Link> and <Link href="/privacy">Privacy Policy</Link>.</>
);

export function Notice({ kind, children }: { kind: "ok" | "err"; children: ReactNode }) {
  return <p role={kind === "ok" ? "status" : "alert"} className={`text-sm ${kind === "ok" ? "text-success" : "text-danger"}`}>{children}</p>;
}

export function GithubButton({ next }: { next: string }) {
  const enabled = useGithubEnabled();
  const [err, setErr] = useState("");
  if (!enabled) return null;
  async function go() {
    const { supabaseBrowser } = await import("@/lib/supabase/client");
    const { error } = await supabaseBrowser().auth.signInWithOAuth({ provider: "github", options: { redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}` } });
    if (error) setErr(friendlyAuthError(error.message));
  }
  return (
    <>
      <div className="flex items-center gap-3 text-xs text-muted"><hr className="rule flex-1" />or<hr className="rule flex-1" /></div>
      <button type="button" onClick={go} className="inline-flex w-full items-center justify-center gap-2 rounded-full border border-line px-4 py-2 text-sm font-medium text-text transition hover:border-primary hover:text-primary">Continue with GitHub</button>
      {err && <Notice kind="err">{err}</Notice>}
    </>
  );
}
