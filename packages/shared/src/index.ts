import { z } from "zod";

export * from "./pricing.js";

export const slugify = (s: string): string =>
  s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "project";

// ---------- Capture ----------
export const CaptureSchema = z.object({
  mode: z.enum(["deployed", "local", "none"]),
  baseUrl: z.string().nullable(),
  screenshots: z.array(z.object({ file: z.string(), caption: z.string(), route: z.string() })),
  video: z.string().nullable(),
  gif: z.string().nullable(),
  notes: z.array(z.string()),
  redactions: z.number().int().nonnegative(),
});
export type Capture = z.infer<typeof CaptureSchema>;

// ---------- ProjectReport ----------
export const ProjectReportSchema = z.object({
  name: z.string(),
  slug: z.string(),
  summary: z.string(),
  stack: z.array(z.string()),
  packageManager: z.enum(["pnpm", "npm", "yarn", "bun"]).nullable(),
  startCommand: z.string().nullable(),
  routes: z.array(z.string()),
  deployedUrl: z.string().nullable(),
  repoUrl: z.string().nullable(),
  gitLog: z.array(z.object({ hash: z.string(), date: z.string(), subject: z.string() })),
  commitCount: z.number().int().nonnegative(),
  keyFiles: z.array(z.string()),
  schemaHints: z.array(z.string()),
  generatedAt: z.string(),
  usage: z.object({
    model: z.string(),
    inputTokens: z.number(),
    outputTokens: z.number(),
    cacheCreationTokens: z.number(),
    cacheReadTokens: z.number(),
    costUsd: z.number(),
    cached: z.boolean(),
    commit: z.string().nullable(),
  }).optional(),
});
export type ProjectReport = z.infer<typeof ProjectReportSchema>;

// ---------- Briefing ----------
export const BriefingSchema = z.object({
  whatIBuilt: z.string(),
  stack: z.array(z.string()),
  keyDecisions: z.array(z.object({ decision: z.string(), why: z.string() })),
  impressive: z.array(z.string()),
  interviewQuestions: z.array(z.object({ question: z.string(), answer: z.string() })),
  shouldBeAbleToExplain: z.array(z.string()),
});
export type Briefing = z.infer<typeof BriefingSchema>;

export function briefingToMarkdown(name: string, b: Briefing): string {
  const L: string[] = [`# ${name} — Briefing`, "", "## What I built", b.whatIBuilt, "", "## Stack", ...b.stack.map((s) => `- ${s}`), "", "## Key technical decisions"];
  for (const d of b.keyDecisions) L.push(`- **${d.decision}** — ${d.why}`);
  L.push("", "## What's impressive", ...b.impressive.map((s) => `- ${s}`), "", "## Likely interview questions");
  for (const q of b.interviewQuestions) L.push(`### ${q.question}`, q.answer, "");
  L.push("## What I should be able to explain", ...b.shouldBeAbleToExplain.map((s) => `- ${s}`), "");
  return L.join("\n");
}

// ---------- LinkedIn ----------
export const LINKEDIN_STYLES = ["story", "technical", "short"] as const;
export type LinkedInStyle = (typeof LINKEDIN_STYLES)[number];

/** What each LinkedIn variant is. One source of truth for the generation prompt and for rewriting a single variant. */
export const LINKEDIN_STYLE_GUIDE: Record<LinkedInStyle, string> = {
  story: "120-200 words. What problem the project solves, one concrete decision or obstacle visible in the code or git history, what it does now. No bullet lists.",
  technical: "100-180 words. One specific technical choice (architecture, data model, pipeline step) and why, naming the actual libraries/files involved.",
  short: "Under 500 characters. One plain sentence on what it is, one on the most interesting detail.",
};

export const LinkedInVariantSchema = z.object({
  style: z.enum(LINKEDIN_STYLES),
  text: z.string().min(20).max(3000),
});
export const LinkedInDraftSchema = z.object({
  variants: z.array(LinkedInVariantSchema).min(1).max(3),
  selected: z.enum(["story", "technical", "short"]).default("story"),
  attachments: z.array(z.string()).default([]),
});
export type LinkedInDraft = z.infer<typeof LinkedInDraftSchema>;

/**
 * Each LinkedIn variant is its own post with its own text, media and status (table linkedin_posts), so publishing
 * one never locks or removes the others. "needs_reconnect" = the LinkedIn token expired or was revoked.
 */
export const LINKEDIN_POST_STATUSES = ["draft", "scheduled", "publishing", "published", "failed", "needs_reconnect"] as const;
export type LinkedInPostStatus = (typeof LINKEDIN_POST_STATUSES)[number];

export interface LinkedInPost {
  id: string;
  project_id: string;
  style: LinkedInStyle;
  text: string;
  attachments: string[];
  status: LinkedInPostStatus;
  scheduled_at: string | null;
  timezone: string | null;
  confirmed_at: string | null;
  published_at: string | null;
  post_url: string | null;
  post_urn: string | null;
  error: string | null;
  error_code: string | null;
  attempts: number;
  updated_at: string;
}

/** Statuses from which a post can be published or (re)scheduled by the user. */
export const POST_EDITABLE: readonly LinkedInPostStatus[] = ["draft", "failed", "needs_reconnect"];
export const POST_SENDABLE: readonly LinkedInPostStatus[] = ["draft", "scheduled", "failed", "needs_reconnect"];

// ---------- Portfolio ----------
export const PortfolioEntrySchema = z.object({
  title: z.string(),
  slug: z.string(),
  summary: z.string(),
  problem: z.string(),
  solution: z.string(),
  stack: z.array(z.string()),
  highlights: z.array(z.string()),
  links: z.object({ live: z.string().nullable(), repo: z.string().nullable() }),
  images: z.array(z.string()),
});
export type PortfolioEntry = z.infer<typeof PortfolioEntrySchema>;

export function portfolioToMdx(e: PortfolioEntry): string {
  const fm = JSON.stringify({ title: e.title, slug: e.slug, summary: e.summary, stack: e.stack, links: e.links, images: e.images }, null, 2);
  const parts = [`---\n${fm}\n---\n`];
  if (e.problem.trim()) parts.push(`## Problem\n${e.problem}\n`);
  if (e.solution.trim()) parts.push(`## Solution\n${e.solution}\n`);
  const hl = e.highlights.filter((h) => h.trim());
  if (hl.length) parts.push(`## Highlights\n${hl.map((h) => `- ${h}`).join("\n")}\n`);
  return parts.join("\n");
}

/**
 * Two versions of the portfolio entry, generated together: "short" for a card or index (title, summary, a few
 * highlights) and "long" for a full write-up. Both are plain PortfolioEntry objects, so export and publish treat them alike.
 * Either can be published; the short one is saved under `<slug>-short` so both can live side by side.
 */
export const PORTFOLIO_VERSIONS = ["short", "long"] as const;
export type PortfolioVersion = (typeof PORTFOLIO_VERSIONS)[number];
export const PortfolioDraftSchema = z.object({ short: PortfolioEntrySchema, long: PortfolioEntrySchema });
export type PortfolioDraft = z.infer<typeof PortfolioDraftSchema>;

export const portfolioSlugFor = (e: PortfolioEntry, v: PortfolioVersion): string => (v === "short" ? `${e.slug}-short` : e.slug);

/** A short version made from a long one, for projects saved before short versions existed. Not a model call. */
export function deriveShortPortfolio(long: PortfolioEntry): PortfolioEntry {
  const sentences = long.summary.match(/[^.!?]+[.!?]+(\s|$)/g)?.map((x) => x.trim()) ?? [long.summary];
  let summary = "";
  for (const sentence of sentences) {
    if ((summary + " " + sentence).trim().length > 240) break;
    summary = (summary + " " + sentence).trim();
  }
  if (!summary) summary = long.summary.slice(0, 240);
  return { ...long, summary, problem: "", solution: "", highlights: long.highlights.slice(0, 3), images: long.images.slice(0, 1) };
}

/** Accepts the current shape ({short, long}) or the older single entry, which becomes the long version. */
export function normalizePortfolio(raw: unknown): PortfolioDraft {
  if (raw && typeof raw === "object" && "long" in raw && "short" in raw) return PortfolioDraftSchema.parse(raw);
  const long = PortfolioEntrySchema.parse(raw);
  return { short: deriveShortPortfolio(long), long };
}

// ---------- CV ----------
/** Alternative bullet sets for one project. Pick one, or combine bullets from several. */
export const CV_SET_STYLES = ["balanced", "technical", "concise"] as const;
export type CVSetStyle = (typeof CV_SET_STYLES)[number];
export const CV_SET_GUIDE: Record<CVSetStyle, string> = {
  balanced: "3-4 bullets: what was built and why it matters, each starting with a strong past-tense verb.",
  technical: "3-4 bullets that name the real libraries, files and patterns used, each starting with a strong past-tense verb.",
  concise: "2 bullets of at most 18 words each, each starting with a strong past-tense verb.",
};
export const CVBulletSetSchema = z.object({ style: z.enum(CV_SET_STYLES), bullets: z.array(z.string().min(1)).min(1) });
export type CVBulletSet = z.infer<typeof CVBulletSetSchema>;

export const CVEntrySchema = z.object({
  name: z.string(),
  role: z.string().default(""),
  dates: z.string().default(""),
  url: z.string().nullable().default(null),
  /** The bullets that go on the CV. Starts as the first set; the user can switch sets or combine bullets. */
  bullets: z.array(z.string()).min(1),
  tech: z.array(z.string()).default([]),
  /** The generated alternatives, kept so the choice can be changed later. Not copied into the master CV. */
  alternatives: z.array(CVBulletSetSchema).default([]),
});
export type CVEntry = z.infer<typeof CVEntrySchema>;
export const MasterCVProjectSchema = CVEntrySchema.omit({ alternatives: true });

export const MasterCVSchema = z.object({
  name: z.string(),
  headline: z.string().default(""),
  contact: z.array(z.string()).default([]),
  summary: z.string().default(""),
  experience: z.array(z.object({ company: z.string(), role: z.string(), dates: z.string(), bullets: z.array(z.string()) })).default([]),
  projects: z.array(MasterCVProjectSchema).default([]),
  education: z.array(z.object({ school: z.string(), degree: z.string(), dates: z.string() })).default([]),
  skills: z.array(z.string()).default([]),
});
export type MasterCV = z.infer<typeof MasterCVSchema>;

// ---------- Generated bundle ----------
export const GeneratedContentSchema = z.object({
  linkedin: LinkedInDraftSchema,
  portfolio: PortfolioDraftSchema,
  cv: CVEntrySchema,
});
export type GeneratedContent = z.infer<typeof GeneratedContentSchema>;

export const ProjectStatusSchema = z.enum(["draft", "approved", "published"]);

// ---------- shipnote.config.json ----------
export const LoginConfigSchema = z.object({
  /** Path or full URL of the login page. */
  path: z.string().default("/login"),
  /** Use demo credentials only: they are read from this file. */
  email: z.string(),
  password: z.string(),
  /** CSS selectors, only needed when the defaults (email/password inputs and a submit button) do not match. */
  emailSelector: z.string().optional(),
  passwordSelector: z.string().optional(),
  submitSelector: z.string().optional(),
  /** Optional URL path to wait for after signing in, e.g. "/dashboard". */
  waitForPath: z.string().optional(),
});
export type LoginConfig = z.infer<typeof LoginConfigSchema>;

export const ShipnoteConfigSchema = z.object({
  startCommand: z.string().optional(),
  port: z.number().int().optional(),
  /** Explicit deployed URL (trusted without asking). */
  url: z.string().url().optional(),
  /** Routes to screenshot, in order. Overrides route discovery for capture only. */
  captureRoutes: z.array(z.string()).optional(),
  /** Sign in before capturing so private screens can be shown. */
  login: LoginConfigSchema.optional(),
  /** Deprecated aliases kept for older configs. */
  routes: z.array(z.string()).optional(),
  demoCredentials: z.object({ email: z.string(), password: z.string(), loginPath: z.string().default("/login") }).optional(),
});
export type ShipnoteConfig = z.infer<typeof ShipnoteConfigSchema>;
