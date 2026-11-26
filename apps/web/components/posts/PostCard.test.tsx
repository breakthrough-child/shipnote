import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { LinkedInPost } from "@shipnote/shared";
import PostCard from "./PostCard";

/**
 * Regression: "No Publish now / Schedule buttons on an old project's variants". The buttons must always be on the
 * card. When something stops them working (database update missing, LinkedIn not connected, project not approved) they
 * stay visible and say why, instead of disappearing.
 */
const post = (over: Partial<LinkedInPost> = {}): LinkedInPost => ({
  id: "p-story", project_id: "p", style: "story", text: "I built a small thing and wrote down how.", attachments: [], status: "draft",
  scheduled_at: null, timezone: null, confirmed_at: null, published_at: null, post_url: null, post_urn: null, error: null, error_code: null, attempts: 0, updated_at: "2026-11-25T00:00:00Z", ...over,
});
const clock = { tz: "Europe/London", now: new Date("2026-11-25T12:00:00Z") };
const base = { projectId: "p", others: [], media: [], clock, approved: true, readOnly: false, model: "claude-sonnet-5-5", reportChars: 5000, onChange: () => {} };
const html = (props: Partial<Parameters<typeof PostCard>[0]> = {}, p = post()) => renderToStaticMarkup(<PostCard {...base} post={p} {...props} />);
const button = (markup: string, text: string) => new RegExp(`<button[^>]*>${text}</button>`).exec(markup)?.[0];
/** The real attribute: class names such as `disabled:opacity-50` also contain the word, so never match on the word alone. */
const DISABLED = /\sdisabled=""/;

describe("the LinkedIn card always shows its actions", () => {
  it("connected and approved: Publish now, Schedule… and Copy text are there and usable", () => {
    const m = html({ connection: "connected" });
    for (const t of ["Publish now", "Schedule…", "Copy text"]) expect(button(m, t), t).toBeTruthy();
    expect(button(m, "Publish now")).not.toMatch(DISABLED);
    expect(button(m, "Schedule…")).not.toMatch(DISABLED);
    expect(m).not.toMatch(/Connect LinkedIn to publish/);
  });

  it("LinkedIn not connected: the buttons are still shown, with a Connect LinkedIn to publish prompt", () => {
    const m = html({ connection: "not_connected" });
    expect(button(m, "Publish now")).toBeTruthy();
    expect(button(m, "Schedule…")).toBeTruthy();
    expect(m).toMatch(/LinkedIn isn&#x27;t connected yet\./);
    expect(m).toMatch(/<a href="\/api\/linkedin\/connect"[^>]*>Connect LinkedIn to publish<\/a>/);
  });

  it("LinkedIn connection expired: the buttons stay, with a reconnect prompt", () => {
    const m = html({ connection: "expired" });
    expect(button(m, "Publish now")).toBeTruthy();
    expect(m).toMatch(/Your LinkedIn connection has expired\./);
    expect(m).toMatch(/Reconnect LinkedIn to publish/);
  });

  it("database update missing: the buttons stay, disabled, and the card says exactly which file to run", () => {
    const reason = "Database update needed: run supabase/migrations/0004_post_variants.sql, then reload.";
    const m = html({ blocked: reason });
    expect(button(m, "Publish now")).toMatch(DISABLED);
    expect(button(m, "Schedule…")).toMatch(DISABLED);
    expect(button(m, "Publish now")).toContain(`title="${reason}"`);
    expect(m).toContain("supabase/migrations/0004_post_variants.sql");
    expect(button(m, "Copy text")).toBeTruthy(); // you can still copy your draft
    expect(/<textarea[^>]*>/.exec(m)?.[0]).toMatch(DISABLED);
    expect(m).not.toMatch(/Connect LinkedIn to publish/); // one problem at a time
  });

  it("project not approved yet: the buttons are visible but disabled, and say to approve first", () => {
    const m = html({ approved: false });
    expect(button(m, "Publish now")).toMatch(DISABLED);
    expect(button(m, "Publish now")).toContain('title="Approve the draft first"');
    expect(m).toMatch(/Approve the draft \(top right\) to unlock publishing and scheduling\./);
  });

  it("before the browser clock is known the buttons are present, just disabled", () => {
    const m = html({ clock: null });
    expect(button(m, "Publish now")).toMatch(DISABLED);
    expect(button(m, "Schedule…")).toMatch(DISABLED);
  });

  it("a failed post offers Retry now and a reconnect link when the token expired", () => {
    const m = html({}, post({ status: "needs_reconnect", error: "Your LinkedIn connection has expired.", error_code: "LINKEDIN_RECONNECT" }));
    expect(button(m, "Retry now")).toBeTruthy();
    expect(button(m, "Schedule…")).toBeTruthy();
    expect(m).toMatch(/Reconnect LinkedIn/);
  });

  it("a published post shows its link and cannot be published again", () => {
    const m = html({}, post({ status: "published", published_at: "2026-11-22T10:00:00Z", post_url: "https://www.linkedin.com/feed/update/urn:li:share:1/" }));
    expect(button(m, "Publish now")).toBeUndefined();
    expect(button(m, "Schedule…")).toBeUndefined();
    expect(m).toMatch(/View the post on LinkedIn/);
  });

  it("the read-only demo has no publishing actions at all", () => {
    const m = html({ readOnly: true });
    expect(button(m, "Publish now")).toBeUndefined();
    expect(button(m, "Copy text")).toBeTruthy();
  });
});

describe("the card menu: manual override", () => {
  const menu = (markup: string) => /<details[^>]*>[\s\S]*?More actions[\s\S]*?<\/details>/.exec(markup)?.[0] ?? "";
  it("a draft offers 'Mark as already published…' and says nothing is posted", () => {
    const m = menu(html());
    expect(m).toContain("Mark as already published…");
    expect(m).not.toContain("Mark as not published");
    expect(m).toContain("Nothing is posted");
  });
  it("a published post offers 'Mark as not published…' and says it deletes nothing on LinkedIn", () => {
    const m = menu(html({}, post({ status: "published", published_at: "2026-11-22T10:00:00Z", post_url: "https://www.linkedin.com/feed/update/urn:li:share:1/" })));
    expect(m).toContain("Mark as not published…");
    expect(m).not.toContain("Mark as already published");
    expect(m).toContain("does not delete anything on LinkedIn");
  });
  it("failed and scheduled posts can be marked as already published too", () => {
    expect(menu(html({}, post({ status: "failed", error: "x" })))).toContain("Mark as already published…");
    expect(menu(html({}, post({ status: "scheduled", scheduled_at: "2026-12-05T09:00:00Z", timezone: "UTC" })))).toContain("Mark as already published…");
  });
  it("no menu in the read-only demo, while publishing, or while the database update is missing", () => {
    expect(menu(html({ readOnly: true }))).toBe("");
    expect(menu(html({}, post({ status: "publishing" })))).toBe("");
    expect(menu(html({ blocked: "Database update needed" }))).toBe("");
  });
});

