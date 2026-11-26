// Opt-in check against the REAL database and LinkedIn: SHIPNOTE_LIVE=1 pnpm --filter @shipnote/web test
// It runs the same code the project page runs (ensureAndListPosts, with the real resolver reading the public LinkedIn post)
// on every project that has a past post, then renders the real cards from the real rows. It writes nothing unless a row
// still needs fixing, which is exactly what opening the page would do.
import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

const live = process.env.SHIPNOTE_LIVE === "1";

describe.skipIf(!live)("live: the right variant shows as published on the real projects", () => {
  it("each past post is resolved to the variant whose text was posted, and its card shows Published with the link", async () => {
    const env = Object.fromEntries(fs.readFileSync(new URL("../.env.local", import.meta.url), "utf8").split("\n").map((l) => l.match(/^([A-Z_]+)=(.*)$/)).filter(Boolean).map((m) => [m![1]!, m![2]!.trim().replace(/^["']|["']$/g, "")]));
    Object.assign(process.env, env);
    const { ensureAndListPosts } = await import("@/lib/postStore");
    const { toClient } = await import("@/lib/posts");
    const { LinkedInDraftSchema } = await import("@shipnote/shared");
    const { default: PostCard } = await import("@/components/posts/PostCard");
    const rest = async (p: string) => (await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/${p}`, { headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY!, authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` } })).json() as Promise<Array<Record<string, any>>>; // eslint-disable-line @typescript-eslint/no-explicit-any
    const projects = await rest("projects?select=*&linkedin_post_url=not.is.null");
    expect(projects.length).toBeGreaterThan(0);
    const EXPECTED: Record<string, string> = { "4c89b6ef-3d12-450e-8a6e-eeb014fd187b": "story", "35c9ea6d-77e9-4e5b-a562-5fbe3d07c96d": "technical" };
    for (const p of projects) {
      const files = [...p.capture.screenshots.map((s: { file: string }) => s.file), p.capture.video].filter(Boolean);
      const r = (await ensureAndListPosts(p.user_id, { id: p.id, linkedin: LinkedInDraftSchema.parse(p.linkedin), files, legacy: { postUrl: p.linkedin_post_url, dismissed: !!p.past_post_dismissed_at } }))!;
      const published = r.posts.filter((x) => x.status === "published");
      const want = EXPECTED[p.id];
      expect(published.map((x) => x.style), `${p.name} (${p.id.slice(0, 8)})`).toEqual([want]);
      expect(published[0]!.post_url).toBe(p.linkedin_post_url);
      expect(r.pastPost).toBeNull();
      // the real cards, from the real rows
      const clock = { tz: "Europe/London", now: new Date() };
      const cards = Object.fromEntries(r.posts.map((x) => [x.style, renderToStaticMarkup(<PostCard projectId={p.id} post={toClient(x)} others={[]} media={[]} clock={clock} approved readOnly={false} model="claude-sonnet-5-5" reportChars={5000} onChange={() => {}} connection="connected" />)]));
      for (const [style, markup] of Object.entries(cards)) {
        if (style === want) {
          expect(markup).toContain(">published<");
          expect(markup).toContain(`href="${p.linkedin_post_url}"`);
          expect(markup).toContain("View the post on LinkedIn");
          expect(markup).not.toMatch(/<button[^>]*>Publish now<\/button>/);
        } else {
          expect(markup).toContain(">draft<");
          expect(markup).toMatch(/<button[^>]*>Publish now<\/button>/); // the other versions still have their buttons
          expect(markup).not.toContain("View the post on LinkedIn");
        }
      }
      console.log(`${p.name} ${p.id.slice(0, 8)}: ${published[0]!.style.toUpperCase()} is Published with its link (posted ${published[0]!.published_at}); the other two cards are drafts with Publish now / Schedule…`);
    }
  }, 120_000);
});
