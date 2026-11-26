import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/** Refreshes the Supabase session and redirects signed-out users to /login. */
export async function proxy(req: NextRequest) {
  let res = NextResponse.next({ request: req });
  const sb = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll: (list) => {
        list.forEach(({ name, value }) => req.cookies.set(name, value));
        res = NextResponse.next({ request: req });
        list.forEach(({ name, value, options }) => res.cookies.set(name, value, options));
      },
    },
  });
  const { data } = await sb.auth.getUser();
  const path = req.nextUrl.pathname;
  // Only the private areas are gated. Everything else (landing, auth pages, legal, demo, and unknown URLs, which
  // should show the friendly 404) is served as is.
  // /api/health has its own token check. /api/cron/* is called by Vercel Cron, which has no browser session: those routes
  // check `Authorization: Bearer $CRON_SECRET` themselves and refuse everything else.
  const isApi = path.startsWith("/api/") && !path.startsWith("/api/health") && !path.startsWith("/api/cron/");
  const isPrivatePage = ["/projects", "/settings", "/cv", "/cli-auth"].some((p) => path === p || path.startsWith(`${p}/`));
  if (!data.user && isApi) return NextResponse.json({ error: "Not signed in" }, { status: 401, headers: { "cache-control": "no-store" } });
  if (!data.user && isPrivatePage) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("next", req.nextUrl.pathname + req.nextUrl.search);
    return NextResponse.redirect(url);
  }
  return res;
}

// Static files (images, icons, video) are never gated.
export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|svg|webp|gif|mp4|ico|txt|xml|webmanifest)$).*)"] };
