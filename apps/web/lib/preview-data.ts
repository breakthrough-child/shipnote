/** Dev-only sample data for /dev/preview/project*: posts in every state, so the UI can be checked without a login or database. */
import { PortfolioFactsSchema, assemblePortfolio, type LinkedInPost } from "@shipnote/shared";
import { DEMO_PROJECT, DEMO_URLS } from "./demo-data";
import { draftPosts } from "./draftPosts";
import type { ProjectRow } from "@/app/projects/[id]/ProjectView";

const DAY = 86_400_000;
const at = (days: number, hour = 9) => { const d = new Date(Date.now() + days * DAY); d.setUTCHours(hour, 0, 0, 0); return d.toISOString(); };

const FACTS = PortfolioFactsSchema.parse({ commitCount: 14, firstCommitDate: "2026-10-21", lastCommitDate: "2026-10-26", repoUrl: "https://github.com/me/habit-tracker", testFiles: 3, testCases: 26, screenshotCount: 2 });
const SHOTS = DEMO_PROJECT.capture.screenshots.map((s) => ({ file: s.file, caption: s.caption, route: s.route }));

/** A portfolio entry in the new paste-sheet format, built from the same assembler the CLI uses. */
export const PREVIEW_PORTFOLIO = assemblePortfolio({
  title: "Habit Tracker", shortDescription: "A two-page Next.js habit tracker with a weekly chart drawn from plain divs, written up from its real code and reviewed by a person.", category: "Web", technologies: ["Next.js", "React", "TypeScript"], status: "active",
  seoTitle: "Habit Tracker: a two-page Next.js app", seoDescription: "A small Next.js habit tracker with streaks and a weekly chart drawn without a chart library. Not deployed.",
  sections: {
    context: "Fixture project, 14 commits from 2026-10-21 to 2026-10-26. Not deployed: no live URL was verified.",
    problem: "Most habit trackers are heavy. I wanted a two-screen app small enough to read in one sitting.",
    system: "Two server components read one data module. The weekly chart is plain divs sized by percentage inside a fixed container.\n\nThere is no client state.",
    evidence: "- 14 commits between 2026-10-21 and 2026-10-26.\n- 26 test cases are defined across 3 test files (counted in the code, not run).",
    result: "The app runs locally and shows four habits with streaks and a weekly completion chart.",
    learned: "- Plain divs were enough for seven bars.\n- Keeping data in one module made both pages trivial to test.",
    limits: "- Not deployed: it only runs locally.\n- The tests were counted, not run by Shipnote.\n- Data is a constant, so nothing is saved.",
  },
  summary: "A two-page Next.js habit tracker.\nThe chart is plain divs, no library.\nNot deployed; runs locally.\nTests are counted, not run.",
  gallery: [{ file: SHOTS[0]!.file, alt: "The Today page listing four habits with check marks and day streaks" }], projectImage: SHOTS[0]!.file,
}, { slug: "habit-tracker", facts: FACTS, screenshots: SHOTS });

export const PREVIEW_PROJECT: ProjectRow = {
  ...DEMO_PROJECT,
  portfolio: PREVIEW_PORTFOLIO,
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
