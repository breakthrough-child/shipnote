/** Dev-only sample data for /dev/preview/project*: posts in every state, so the UI can be checked without a login or database. */
import type { LinkedInPost } from "@shipnote/shared";
import { DEMO_PROJECT, DEMO_URLS } from "./demo-data";
import { draftPosts } from "./draftPosts";
import type { ProjectRow } from "@/app/projects/[id]/ProjectView";

const DAY = 86_400_000;
const at = (days: number, hour = 9) => { const d = new Date(Date.now() + days * DAY); d.setUTCHours(hour, 0, 0, 0); return d.toISOString(); };

export const PREVIEW_PROJECT: ProjectRow = {
  ...DEMO_PROJECT,
  status: "approved",
  cv_entry: {
    ...DEMO_PROJECT.cv_entry,
    alternatives: [
      { style: "balanced", bullets: DEMO_PROJECT.cv_entry.bullets },
      { style: "technical", bullets: ["Rendered weekly completion as percentage-sized divs in app/stats/page.tsx, with no chart library.", "Kept all data in app/data.ts so both server components import one module."] },
      { style: "concise", bullets: ["Built a two-page Next.js habit tracker.", "Drew the weekly chart without a library."] },
    ],
  },
};

const base = draftPosts(PREVIEW_PROJECT.id === "demo" ? "preview" : PREVIEW_PROJECT.id, PREVIEW_PROJECT.linkedin);
const patch = (i: number, p: Partial<LinkedInPost>): LinkedInPost => ({ ...base[i]!, ...p });

export const PREVIEW_URLS = DEMO_URLS;

/** One published, one scheduled, one still a draft. */
export const PREVIEW_MIXED: LinkedInPost[] = [
  patch(0, { status: "published", published_at: at(-2), post_url: "https://www.linkedin.com/feed/update/urn:li:share:1234567890/", timezone: "Europe/London" }),
  patch(1, { status: "scheduled", scheduled_at: at(3), confirmed_at: at(-1), timezone: "Europe/London" }),
  patch(2, {}),
];

/** The cron could not publish: one needs a reconnect, one failed; the third is two posts less than a day apart. */
export const PREVIEW_ATTENTION: LinkedInPost[] = [
  patch(0, { status: "needs_reconnect", scheduled_at: at(-1), confirmed_at: at(-4), timezone: "Europe/London", error: "Your LinkedIn connection has expired. Reconnect LinkedIn, then publish again. Your draft is safe.", error_code: "LINKEDIN_RECONNECT" }),
  patch(1, { status: "failed", scheduled_at: at(-1, 15), confirmed_at: at(-4), timezone: "Europe/London", error: "LinkedIn is rate-limiting this account. Wait a few minutes and try again.", error_code: "LINKEDIN_RATE_LIMITED" }),
  patch(2, { status: "scheduled", scheduled_at: at(1, 9), confirmed_at: at(-1), timezone: "Europe/London" }),
];
