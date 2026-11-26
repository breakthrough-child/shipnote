import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { requireUser } from "@/lib/supabase/server";
import { authorizeUrl } from "@/lib/linkedin";
import { siteUrl } from "@/lib/env";

export async function GET() {
  await requireUser();
  if (!process.env.LINKEDIN_CLIENT_ID) return NextResponse.json({ error: "LINKEDIN_CLIENT_ID is not configured. See SETUP-LINKEDIN.md." }, { status: 500 });
  const state = crypto.randomBytes(16).toString("hex");
  const res = NextResponse.redirect(authorizeUrl(`${siteUrl()}/api/linkedin/callback`, state));
  res.cookies.set("li_state", state, { httpOnly: true, secure: siteUrl().startsWith("https"), sameSite: "lax", maxAge: 600, path: "/" });
  return res;
}
