import type { LinkedInDraft, LinkedInPost } from "@shipnote/shared";

/** A project's LinkedIn variants as draft posts without a database row: the demo, and the "database update needed" view. */
export function draftPosts(projectId: string, draft: LinkedInDraft): LinkedInPost[] {
  return draft.variants.map((v) => ({
    id: `${projectId}-${v.style}`, project_id: projectId, style: v.style, text: v.text, attachments: draft.attachments, status: "draft", scheduled_at: null, timezone: null,
    confirmed_at: null, published_at: null, post_url: null, post_urn: null, error: null, error_code: null, attempts: 0, updated_at: new Date(0).toISOString(),
  }));
}
