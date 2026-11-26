import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

/**
 * Regression: the session gate returned 401 "Not signed in" for EVERY /api/ request without a login cookie, including
 * Vercel Cron's call to /api/cron/publish-scheduled (which has no cookie). Scheduled posts could therefore never run.
 */
vi.mock("@supabase/ssr", () => ({ createServerClient: () => ({ auth: { getUser: async () => ({ data: { user: null } }) } }) }));
import { proxy } from "./proxy";

const call = (path: string, headers: Record<string, string> = {}) => proxy(new NextRequest(`https://shipnote.test${path}`, { headers }));

describe("signed-out requests", () => {
  it("Vercel Cron can reach the cron route (it authenticates itself with the bearer secret)", async () => {
    const r = await call("/api/cron/publish-scheduled", { authorization: "Bearer some-secret" });
    expect(r.status).toBe(200); // passed through to the route, not rejected by the session gate
    expect(r.headers.get("x-middleware-next")).toBe("1");
  });
  it("only the cron routes are exempt: other API routes still need a session", async () => {
    for (const p of ["/api/cv/pdf", "/api/cv/projects", "/api/projects/abc/posts/story", "/api/projects/abc/regenerate", "/api/settings/key", "/api/linkedin/connect", "/api/cronjobs", "/api/crontab/x"]) {
      const r = await call(p);
      expect(r.status, p).toBe(401);
      expect(r.headers.get("cache-control"), p).toBe("no-store");
    }
  });
  it("the health route keeps its own token check", async () => {
    expect((await call("/api/health/pdf")).status).toBe(200);
  });
  it("private pages still redirect to login", async () => {
    for (const p of ["/cv", "/projects/abc", "/settings"]) {
      const r = await call(p);
      expect(r.status, p).toBe(307);
      expect(r.headers.get("location")).toContain("/login?next=");
    }
  });
  it("public pages are served", async () => {
    for (const p of ["/", "/docs", "/demo", "/login"]) expect((await call(p)).status, p).toBe(200);
  });
});
