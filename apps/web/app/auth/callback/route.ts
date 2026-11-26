import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { supabaseServer } from "@/lib/supabase/server";

const safe = (p: string | null): string => (p && p.startsWith("/") && !p.startsWith("//") ? p : "/");

/** Handles the links in confirmation, recovery and OAuth emails: PKCE `code`, or `token_hash` + `type` templates. */
export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const next = safe(p.get("next"));
  const sb = await supabaseServer();
  let error: { message: string } | null = null;
  if (p.get("code")) ({ error } = await sb.auth.exchangeCodeForSession(p.get("code")!));
  else if (p.get("token_hash") && p.get("type")) ({ error } = await sb.auth.verifyOtp({ token_hash: p.get("token_hash")!, type: p.get("type") as EmailOtpType }));
  else if (p.get("error_description")) error = { message: p.get("error_description")! };
  if (error) return NextResponse.redirect(new URL(`/login?error=${encodeURIComponent(error.message)}`, req.url));
  return NextResponse.redirect(new URL(next, req.url));
}
