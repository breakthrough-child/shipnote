import { NextResponse, type NextRequest } from "next/server";
import { requireUser, supabaseAdmin } from "@/lib/supabase/server";
import { exchangeCode, memberUrn } from "@/lib/linkedin";
import { siteUrl } from "@/lib/env";
import { encrypt } from "@/lib/crypto";

export async function GET(req: NextRequest) {
  const { user } = await requireUser();
  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");
  if (!code || !state || state !== req.cookies.get("li_state")?.value) return NextResponse.redirect(new URL("/settings?linkedin=error", siteUrl()));
  const tok = await exchangeCode(code, `${siteUrl()}/api/linkedin/callback`);
  const urn = await memberUrn(tok.access_token);
  const { error } = await supabaseAdmin().from("linkedin_connections").upsert({ user_id: user.id, member_urn: urn, access_token: encrypt(tok.access_token), expires_at: new Date(Date.now() + tok.expires_in * 1000).toISOString() });
  if (error) throw new Error(error.message);
  const res = NextResponse.redirect(new URL("/settings?linkedin=connected", siteUrl()));
  res.cookies.delete("li_state");
  return res;
}
