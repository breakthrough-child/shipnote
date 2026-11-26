import { describe, expect, it } from "vitest";
import { livePostDeps } from "./postStore";
import type { StoredPost } from "./posts";

/** Records what the live hooks write to the projects table, without a database. */
function recorder() {
  const calls: Array<{ table: string; patch: Record<string, unknown>; eqs: Array<[string, unknown]> }> = [];
  const admin = {
    from: (table: string) => ({
      update: (patch: Record<string, unknown>) => {
        const call = { table, patch, eqs: [] as Array<[string, unknown]> };
        calls.push(call);
        const chain: Record<string, unknown> = { eq: (c: string, v: unknown) => { call.eqs.push([c, v]); return chain; }, then: (r: (v: unknown) => unknown) => Promise.resolve({ error: null }).then(r) };
        return chain;
      },
    }),
  };
  return { calls, deps: livePostDeps(admin as never) };
}
const post = (over: Partial<StoredPost>): StoredPost => ({ id: "r", user_id: "u1", project_id: "p1", style: "story", text: "t", generated_text: "t", attachments: [], status: "published", scheduled_at: null, timezone: null, confirmed_at: null, published_at: null, post_url: null, post_urn: null, error: null, error_code: null, attempts: 0, locked_at: null, updated_at: "x", ...over });

describe("live hooks that keep the project in step", () => {
  it("a post marked published WITHOUT a link never overwrites the project's stored link", async () => {
    const { calls, deps } = recorder();
    await deps.afterPublished(post({ post_url: null }));
    expect(calls[0]!.patch).toMatchObject({ status: "published" });
    expect(calls[0]!.patch).not.toHaveProperty("linkedin_post_url");
  });
  it("a post with a link records it on the project", async () => {
    const { calls, deps } = recorder();
    await deps.afterPublished(post({ post_url: "https://www.linkedin.com/feed/update/urn:li:share:1/" }));
    expect(calls[0]!.patch).toMatchObject({ status: "published", linkedin_post_url: "https://www.linkedin.com/feed/update/urn:li:share:1/" });
    expect(calls[0]!.eqs).toEqual([["id", "p1"], ["user_id", "u1"]]); // scoped to the owner
  });
  it("when nothing is published any more the project goes back to approved, only if it was published, and keeps its link", async () => {
    const { calls, deps } = recorder();
    await deps.afterUnpublished!("u1", "p1");
    expect(calls[0]!.patch).toMatchObject({ status: "approved" });
    expect(calls[0]!.patch).not.toHaveProperty("linkedin_post_url");
    expect(calls[0]!.eqs).toEqual([["id", "p1"], ["user_id", "u1"], ["status", "published"]]);
  });
});
