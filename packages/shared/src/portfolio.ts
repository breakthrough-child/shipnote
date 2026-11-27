import { z } from "zod";

/**
 * Portfolio entries in the shape of a real portfolio CMS paste sheet (see docs/examples/portfolio-relay.md): short
 * description, a plain-text full description with fixed uppercase sections, evidence that is only ever real, links that
 * are real or explicit placeholders, a gallery with alt text, and an entry that is always a DRAFT.
 */

// ---------------------------------------------------------------------------------------------------------------
// Schema

export const PORTFOLIO_STATUSES = ["active", "launched", "archived"] as const;
export type PortfolioStatus = (typeof PORTFOLIO_STATUSES)[number];

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const PortfolioGalleryItemSchema = z.object({ file: z.string(), alt: z.string() });
export type PortfolioGalleryItem = z.infer<typeof PortfolioGalleryItemSchema>;

export const VIDEO_PLACEHOLDER = "<VIDEO_LINK>";
export const SEO_TITLE_MAX = 60;
export const SEO_DESCRIPTION_MAX = 160;
export const SHORT_DESCRIPTION_MAX = 300;

export const PortfolioEntrySchema = z.object({
  title: z.string().min(1),
  slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  /** One sentence: the concrete result, and the human-in-the-loop where that is true. */
  shortDescription: z.string().max(SHORT_DESCRIPTION_MAX),
  /** Plain text, no Markdown. Context line, then PROBLEM, SYSTEM, EVIDENCE, RESULT, WHAT I LEARNED, LIMITS, LINKS. */
  fullDescription: z.string(),
  /** File name of the best screenshot (one of `gallery`), or null. */
  projectImage: z.string().nullable(),
  technologies: z.array(z.string()),
  category: z.string(),
  status: z.enum(PORTFOLIO_STATUSES),
  startDate: isoDate.nullable(),
  endDate: isoDate.nullable(),
  /** Only ever a URL that was checked and reachable. */
  liveUrl: z.string().nullable(),
  repoUrl: z.string().nullable(),
  appStoreUrl: z.string().nullable(),
  playStoreUrl: z.string().nullable(),
  /** Always false: Shipnote never features, publishes or ranks anything on your behalf. */
  featured: z.literal(false),
  published: z.literal(false),
  sortOrder: z.literal(0),
  seoTitle: z.string().max(SEO_TITLE_MAX),
  seoDescription: z.string().max(SEO_DESCRIPTION_MAX),
  gallery: z.array(PortfolioGalleryItemSchema),
  /** A real video link, or the placeholder <VIDEO_LINK>. */
  videoUrl: z.string(),
});
export type PortfolioEntry = z.infer<typeof PortfolioEntrySchema>;

/** Both versions are generated together: "short" = shortDescription plus a 3-4 line summary; "long" = the full structured entry. */
export const PORTFOLIO_VERSIONS = ["short", "long"] as const;
export type PortfolioVersion = (typeof PORTFOLIO_VERSIONS)[number];
export const PortfolioDraftSchema = z.object({ short: PortfolioEntrySchema, long: PortfolioEntrySchema });
export type PortfolioDraft = z.infer<typeof PortfolioDraftSchema>;

/** The short version is saved under <slug>-short, so both can live side by side in one table. */
export const portfolioSlugFor = (e: { slug: string }, v: PortfolioVersion): string => (v === "short" ? `${e.slug}-short` : e.slug);

// ---------------------------------------------------------------------------------------------------------------
// Facts: everything Shipnote verified itself, which is all that EVIDENCE may use

export const PortfolioFactsSchema = z.object({
  commitCount: z.number().int().nonnegative(),
  firstCommitDate: isoDate.nullable().default(null),
  lastCommitDate: isoDate.nullable().default(null),
  /** Recent tags (releases), newest first. */
  tags: z.array(z.string()).default([]),
  tagCount: z.number().int().nonnegative().default(0),
  testFiles: z.number().int().nonnegative().default(0),
  /** it()/test() definitions counted in the test files. Counted, NOT run. */
  testCases: z.number().int().nonnegative().nullable().default(null),
  ciWorkflows: z.array(z.string()).default([]),
  /** Line coverage percentage from a coverage report found in the project, if any. */
  coveragePct: z.number().nullable().default(null),
  /** A live URL that was fetched and answered. null if there is none or it could not be reached. */
  liveUrl: z.object({ url: z.string(), status: z.number() }).nullable().default(null),
  /** A deployed-looking URL that was NOT verified (declined, unreachable or not public). Never used as liveUrl. */
  unverifiedUrl: z.string().nullable().default(null),
  repoUrl: z.string().nullable().default(null),
  appStoreUrl: z.string().nullable().default(null),
  playStoreUrl: z.string().nullable().default(null),
  videoUrl: z.string().nullable().default(null),
  screenshotCount: z.number().int().nonnegative().default(0),
});
export type PortfolioFacts = z.infer<typeof PortfolioFactsSchema>;

/** The verified facts as lines of text: shown to the model, and the pool EVIDENCE numbers are checked against. */
export function factsToText(f: PortfolioFacts): string {
  const L: string[] = [];
  L.push(`Commits: ${f.commitCount}.`);
  if (f.firstCommitDate) L.push(`First commit: ${f.firstCommitDate}. Last commit: ${f.lastCommitDate ?? f.firstCommitDate}.`);
  if (f.tagCount) L.push(`Release tags: ${f.tagCount} (newest: ${f.tags.slice(0, 3).join(", ")}).`);
  if (f.testFiles) L.push(`Test files: ${f.testFiles}.${f.testCases ? ` Test cases defined: ${f.testCases} (counted in the code, not run).` : ""}`);
  if (f.ciWorkflows.length) L.push(`CI configured: ${f.ciWorkflows.join(", ")} (results not checked).`);
  if (f.coveragePct !== null) L.push(`Line coverage in the project's own coverage report: ${f.coveragePct}%.`);
  L.push(f.liveUrl ? `Live URL VERIFIED reachable: ${f.liveUrl.url} (HTTP ${f.liveUrl.status}).` : `No live URL was verified: the project is NOT shown to be deployed.`);
  if (f.unverifiedUrl) L.push(`A URL was found but not verified (do not present it as live): ${f.unverifiedUrl}.`);
  if (f.repoUrl) L.push(`Code repository: ${f.repoUrl}.`);
  if (f.appStoreUrl) L.push(`App Store: ${f.appStoreUrl}.`);
  if (f.playStoreUrl) L.push(`Google Play: ${f.playStoreUrl}.`);
  if (f.videoUrl) L.push(`Demo video: ${f.videoUrl}.`);
  L.push(`Screenshots captured: ${f.screenshotCount}.`);
  return L.join("\n");
}

// ---------------------------------------------------------------------------------------------------------------
// The full description: fixed sections, plain text

export const SECTION_HEADINGS = ["PROBLEM", "SYSTEM", "EVIDENCE", "RESULT", "WHAT I LEARNED", "LIMITS", "LINKS"] as const;
export type SectionHeading = (typeof SECTION_HEADINGS)[number];

export interface PortfolioSections {
  /** One or two plain lines before the first heading: what kind of project, when, and whether it is deployed. */
  context: string;
  problem: string;
  system: string;
  evidence: string;
  result: string;
  learned: string;
  limits: string;
  /** Lines like "Code: https://..." or "Demo video: <VIDEO_LINK>". */
  links: string;
}

/** Remove Markdown so the text is safe to paste into a plain-text field. Bullets become "- ". */
export function toPlainText(s: string): string {
  return s
    .replace(/\r\n?/g, "\n")
    .replace(/```[a-z]*\n?([\s\S]*?)```/gi, "$1")
    .replace(/<\/?(?:b|i|em|strong|code|p|br|ul|ol|li|h\d|span|div)[^>]*>/gi, "")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, "$1 ($2)")
    .replace(/^[ \t]{0,3}#{1,6}[ \t]+/gm, "")
    .replace(/^[ \t]{0,3}>[ \t]?/gm, "")
    .replace(/^[ \t]*[*•][ \t]+/gm, "- ")
    .replace(/(\*\*|__)(.+?)\1/g, "$2")
    .replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,;:!?]|$)/g, "$1$2")
    .replace(/(^|[\s(])_([^_\n]+)_(?=[\s).,;:!?]|$)/g, "$1$2")
    .replace(/`([^`\n]+)`/g, "$1")
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Context line, then PROBLEM, SYSTEM, EVIDENCE, RESULT, WHAT I LEARNED, LIMITS, LINKS. Sections are separated by one blank line. */
export function buildFullDescription(s: PortfolioSections): string {
  const body: Array<[SectionHeading, string]> = [["PROBLEM", s.problem], ["SYSTEM", s.system], ["EVIDENCE", s.evidence], ["RESULT", s.result], ["WHAT I LEARNED", s.learned], ["LIMITS", s.limits], ["LINKS", s.links]];
  return [toPlainText(s.context), ...body.map(([h, t]) => `${h}\n${toPlainText(t)}`)].join("\n\n");
}

/** The inverse of buildFullDescription, tolerant of edits. Unknown text before PROBLEM is the context line. */
export function splitFullDescription(text: string): Partial<PortfolioSections> & { order: SectionHeading[] } {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const out: Record<string, string[]> = { context: [] };
  const order: SectionHeading[] = [];
  let cur = "context";
  for (const line of lines) {
    const h = SECTION_HEADINGS.find((x) => line.trim() === x);
    if (h) { cur = h; order.push(h); out[h] = []; continue; }
    (out[cur] ??= []).push(line);
  }
  const get = (k: string) => (out[k] ? out[k]!.join("\n").trim() : undefined);
  return { context: get("context"), problem: get("PROBLEM"), system: get("SYSTEM"), evidence: get("EVIDENCE"), result: get("RESULT"), learned: get("WHAT I LEARNED"), limits: get("LIMITS"), links: get("LINKS"), order };
}

/** Names of unfilled placeholders such as <VIDEO_LINK> or <ISSUE_LINK>. */
export function placeholdersIn(text: string): string[] {
  return [...new Set([...text.matchAll(/<([A-Z][A-Z0-9_]{2,})>/g)].map((m) => `<${m[1]}>`))];
}

// ---------------------------------------------------------------------------------------------------------------
// Status rule

/**
 * "launched" ONLY with a verified live URL. "archived" only when the last commit is over a year old. Everything else is
 * "active". The model's suggestion is honoured only where these rules allow it.
 */
export function resolveStatus(proposed: string | undefined, o: { verifiedLiveUrl: string | null; lastCommitDate: string | null; now?: Date }): PortfolioStatus {
  if (proposed === "launched" && o.verifiedLiveUrl) return "launched";
  if (proposed === "archived" && o.lastCommitDate) {
    const ageDays = ((o.now ?? new Date()).getTime() - new Date(`${o.lastCommitDate}T00:00:00Z`).getTime()) / 86_400_000;
    if (ageDays > 365) return "archived";
  }
  if (!proposed && o.verifiedLiveUrl) return "launched";
  return "active";
}

// ---------------------------------------------------------------------------------------------------------------
// Honesty checks (used by the CLI for the model's output and by the dashboard when a version is rewritten)

const HYPE = /\b(excited|thrilled|game[- ]chang\w*|revolutionary|cutting[- ]edge|leverag\w+|unlock\w*|supercharg\w+|seamless\w*|delve\w*|passionate|journey|state[- ]of[- ]the[- ]art|next[- ]level|groundbreaking)\b/i;
const EMOJI = /\p{Extended_Pictographic}/u;
const URL_RE = /https?:\/\/[^\s<>)"',]+[^\s<>)"',.;:!?]/g;

/** What states that the project is not deployed. */
export const NOT_DEPLOYED = /\b(not (?:yet )?(?:been )?deployed|never (?:been )?deployed|isn'?t deployed|no (?:live|deployed|hosted) (?:app|site|url|version|deployment)|(?:only )?runs? (?:only )?locally|not (?:live|hosted|in production)|there is no live)\b/i;
const NEGATED_DEPLOY = /\b(?:not|never|isn'?t|aren'?t|wasn'?t|no|without|hasn'?t|haven'?t)\b[^.\n]{0,40}\b(?:deployed|live|in production|production|hosted|launched|users?|customers?)\b/gi;
const DEPLOY_CLAIM = /\b(in production|production[- ]ready|production deployment|now live|is live|went live|goes live|live (?:app|site|at|on)|deployed (?:to|on|at)|is deployed|was deployed|has been deployed|launched (?:on|in|to)|shipped to production|real[- ]world users|in use by|used by)\b/i;
const USER_CLAIM = /\b\d[\d,.]*\+?\s*(?:active |daily |monthly |weekly |paying |beta |early )*(?:users|customers|downloads|installs|signups|sign-ups|subscribers|visitors|clients)\b/i;

const numbersIn = (s: string): string[] => [...s.replace(URL_RE, " ").matchAll(/\d[\d,]*(?:\.\d+)?/g)].map((m) => m[0]!.replace(/,/g, ""));

/** True if text claims it is deployed, in production or has users (ignoring statements that say it is NOT). */
export function claimsDeployment(text: string): string | null {
  const t = text.replace(NEGATED_DEPLOY, " ");
  return DEPLOY_CLAIM.exec(t)?.[0] ?? USER_CLAIM.exec(t)?.[0] ?? null;
}

export interface HonestyInput {
  title: string;
  shortDescription: string;
  seoTitle: string;
  seoDescription: string;
  sections: PortfolioSections;
  facts: PortfolioFacts;
  /** Everything the project really contains (the text sent to the model, or the stored report). EVIDENCE numbers must appear here or in the facts. */
  sourceText: string;
  /** Numbers that already appeared in the entry before a rewrite (they were vetted then). */
  vettedNumbers?: string[];
}

/** Human-readable problems with generated portfolio text. Empty means the rules hold. */
export function portfolioHonestyIssues(i: HonestyInput): string[] {
  const issues: string[] = [];
  const { sections: s, facts } = i;
  const verified = !!facts.liveUrl;
  const all = [i.title, i.shortDescription, i.seoTitle, i.seoDescription, s.context, s.problem, s.system, s.evidence, s.result, s.learned, s.limits].join("\n");

  // structure
  for (const [k, v] of Object.entries({ context: s.context, problem: s.problem, system: s.system, evidence: s.evidence, result: s.result, "what I learned": s.learned, limits: s.limits })) if (!v.trim()) issues.push(`the ${k} section is empty`);
  if (s.limits.trim() && s.limits.replace(/[-\s]/g, "").length < 20) issues.push("LIMITS must say what is not deployed, untested, or known to be wrong");
  if (i.shortDescription.length > SHORT_DESCRIPTION_MAX) issues.push(`shortDescription is over ${SHORT_DESCRIPTION_MAX} characters`);
  if (/\n/.test(i.shortDescription.trim()) || i.shortDescription.trim().split(/(?<=[.!?])\s+(?=[A-Z])/).length > 1) issues.push("shortDescription must be one sentence");
  if (i.seoTitle.length > SEO_TITLE_MAX) issues.push(`seoTitle is ${i.seoTitle.length} characters (max ${SEO_TITLE_MAX})`);
  if (i.seoDescription.length > SEO_DESCRIPTION_MAX) issues.push(`seoDescription is ${i.seoDescription.length} characters (max ${SEO_DESCRIPTION_MAX})`);

  // tone
  const hype = HYPE.exec(all)?.[0];
  if (hype) issues.push(`contains hype wording (${hype})`);
  if (EMOJI.test(all)) issues.push("contains emoji");
  if (/#\w+/.test(all)) issues.push("contains hashtags");

  // EVIDENCE: only numbers that really exist in the project
  const pool = new Set([...numbersIn(i.sourceText), ...numbersIn(factsToText(facts)), ...(i.vettedNumbers ?? [])]);
  const bad = [...new Set(numbersIn(s.evidence))].filter((n) => !pool.has(n));
  if (bad.length) issues.push(`EVIDENCE contains numbers that are not in the project or the verified facts (${bad.slice(0, 6).join(", ")}). Use only real numbers, or say what was verified instead`);

  // deployment and users
  if (!verified) {
    const claim = claimsDeployment(all);
    if (claim) issues.push(`claims deployment, production use or users ("${claim}") but no live URL was verified`);
    if (!NOT_DEPLOYED.test(`${s.context}\n${s.limits}`)) issues.push("must state plainly that the project is not deployed (in the first line or in LIMITS), because no live URL was verified");
  } else if (USER_CLAIM.exec(all) && !i.sourceText.includes(USER_CLAIM.exec(all)![0])) {
    issues.push(`claims users ("${USER_CLAIM.exec(all)![0]}") that the project does not show`);
  }

  // links: real, or explicit placeholders
  const allowed = new Set([facts.repoUrl, facts.liveUrl?.url, facts.appStoreUrl, facts.playStoreUrl, facts.videoUrl].filter((x): x is string => !!x).map((u) => u.replace(/\/$/, "")));
  const known = (u: string) => allowed.has(u.replace(/\/$/, "")) || i.sourceText.includes(u);
  for (const u of new Set(all.match(URL_RE) ?? [])) if (!known(u)) issues.push(`has a link that is not in the project (${u}); use a placeholder like <ISSUE_LINK> instead`);
  return issues;
}

// ---------------------------------------------------------------------------------------------------------------
// Warnings for the dashboard: things still to fill or check

export interface PortfolioWarning { code: string; field: string; message: string; level: "todo" | "check" }

export const isGenericAlt = (alt: string): boolean => /^Screenshot of (the )?/i.test(alt.trim()) || alt.trim().length < 20;

export function portfolioWarnings(e: PortfolioEntry): PortfolioWarning[] {
  const w: PortfolioWarning[] = [];
  const holders = placeholdersIn([e.fullDescription, e.videoUrl, e.liveUrl ?? "", e.repoUrl ?? "", e.shortDescription].join("\n"));
  for (const h of holders) w.push({ code: "placeholder", field: h === VIDEO_PLACEHOLDER ? "videoUrl" : "fullDescription", message: `Replace ${h} with the real link before you publish.`, level: "todo" });
  if (!e.projectImage) w.push({ code: "no-image", field: "projectImage", message: "No project image: capture the app or add one.", level: "todo" });
  if (!e.gallery.length) w.push({ code: "no-gallery", field: "gallery", message: "The gallery is empty.", level: "check" });
  const generic = e.gallery.filter((g) => isGenericAlt(g.alt)).length;
  if (generic) w.push({ code: "generic-alt", field: "gallery", message: `${generic} gallery image${generic === 1 ? " has" : "s have"} generic alt text. Say what each one shows.`, level: "check" });
  if (!e.startDate || !e.endDate) w.push({ code: "dates", field: "startDate", message: "No dates were found in the git history. Fill them in.", level: "todo" });
  if (!e.repoUrl) w.push({ code: "no-repo", field: "repoUrl", message: "No repository link was found.", level: "check" });
  if (e.status === "launched" && !e.liveUrl) w.push({ code: "launched-no-url", field: "status", message: "Status is launched but there is no verified live URL. Use active.", level: "todo" });
  if (e.liveUrl === null && e.status !== "archived") w.push({ code: "not-deployed", field: "liveUrl", message: "No live URL was verified, so the status stays active and the entry says it is not deployed.", level: "check" });
  const parts = splitFullDescription(e.fullDescription);
  for (const h of SECTION_HEADINGS) if (!e.fullDescription.split("\n").some((l) => l.trim() === h)) w.push({ code: "missing-section", field: "fullDescription", message: `The ${h} section is missing from the full description.`, level: "todo" });
  if (!parts.limits?.trim()) w.push({ code: "no-limits", field: "fullDescription", message: "LIMITS must not be empty: say what is not deployed or not tested.", level: "todo" });
  if (/\*\*|^#{1,6} |```|\]\(https?:/m.test(e.fullDescription)) w.push({ code: "markdown", field: "fullDescription", message: "The full description contains Markdown, which the page will show as plain text.", level: "check" });
  if (e.seoTitle.length > SEO_TITLE_MAX) w.push({ code: "seo-title", field: "seoTitle", message: `SEO title is ${e.seoTitle.length} characters (max ${SEO_TITLE_MAX}).`, level: "check" });
  if (e.seoDescription.length > SEO_DESCRIPTION_MAX) w.push({ code: "seo-description", field: "seoDescription", message: `SEO description is ${e.seoDescription.length} characters (max ${SEO_DESCRIPTION_MAX}).`, level: "check" });
  return w;
}

// ---------------------------------------------------------------------------------------------------------------
// Short version, and moving older entries to this shape

/** The short version: the same entry with fullDescription = shortDescription plus a short summary of 3-4 lines. */
export function shortVersionOf(long: PortfolioEntry, summaryLines: string): PortfolioEntry {
  const summary = toPlainText(summaryLines).split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 4).join("\n");
  return { ...long, fullDescription: [long.shortDescription, summary].filter(Boolean).join("\n\n") };
}

/** A 3-4 line summary made from a long entry's own sections, for entries that have no stored short version. */
export function summaryFromLong(long: PortfolioEntry): string {
  const p = splitFullDescription(long.fullDescription);
  const first = (t?: string) => (t ?? "").split("\n").map((l) => l.replace(/^- /, "").trim()).find(Boolean) ?? "";
  return [first(p.problem), first(p.system), first(p.result), first(p.limits)].filter(Boolean).join("\n");
}

const first = (s: string, n: number): string => {
  const sentences = s.match(/[^.!?]+[.!?]+(\s|$)/g)?.map((x) => x.trim()) ?? [s];
  let out = "";
  for (const x of sentences) { if ((out + " " + x).trim().length > n) break; out = (out + " " + x).trim(); }
  return out || s.slice(0, n);
};

/** Entries saved before this format (title, summary, problem, solution, stack, highlights, links, images). */
const LegacyEntrySchema = z.object({
  title: z.string(), slug: z.string(), summary: z.string(), problem: z.string().default(""), solution: z.string().default(""), stack: z.array(z.string()).default([]),
  highlights: z.array(z.string()).default([]), links: z.object({ live: z.string().nullable().default(null), repo: z.string().nullable().default(null) }).default({ live: null, repo: null }), images: z.array(z.string()).default([]),
});

function fromLegacy(raw: z.infer<typeof LegacyEntrySchema>): PortfolioEntry {
  const bullets = raw.highlights.filter((h) => h.trim()).map((h) => `- ${toPlainText(h)}`).join("\n");
  const sections: PortfolioSections = {
    context: "Project written up before Shipnote's portfolio format existed. Check each section.",
    problem: toPlainText(raw.problem) || "Not recorded.",
    system: toPlainText(raw.solution) || "Not recorded.",
    evidence: bullets || "Nothing was verified for this entry.",
    result: toPlainText(raw.summary),
    learned: "Not recorded.",
    limits: "Not recorded. Check what is not deployed or not tested before you publish this.",
    links: [raw.links.repo ? `Code: ${raw.links.repo}` : "Code: <REPO_LINK>", raw.links.live ? `Live app: ${raw.links.live}` : "", `Demo video: ${VIDEO_PLACEHOLDER}`].filter(Boolean).join("\n"),
  };
  const title = raw.title;
  return {
    title, slug: raw.slug, shortDescription: first(toPlainText(raw.summary).replace(/\n+/g, " "), SHORT_DESCRIPTION_MAX), fullDescription: buildFullDescription(sections),
    projectImage: raw.images[0] ?? null, technologies: raw.stack, category: "Web", status: "active", startDate: null, endDate: null,
    liveUrl: raw.links.live, repoUrl: raw.links.repo, appStoreUrl: null, playStoreUrl: null, featured: false, published: false, sortOrder: 0,
    seoTitle: title.slice(0, SEO_TITLE_MAX), seoDescription: first(toPlainText(raw.summary).replace(/\n+/g, " "), SEO_DESCRIPTION_MAX),
    gallery: raw.images.map((file) => ({ file, alt: "Screenshot of the app" })), videoUrl: VIDEO_PLACEHOLDER,
  };
}

/**
 * Accepts the current shape ({short, long} of the new entry), the previous shape ({short, long} of title/summary/problem/solution
 * entries) or a single older entry. Older entries are converted, with the parts they never recorded stated as "Not recorded".
 */
export function normalizePortfolio(raw: unknown): PortfolioDraft {
  const asDraft = PortfolioDraftSchema.safeParse(raw);
  if (asDraft.success) return asDraft.data;
  if (raw && typeof raw === "object" && "long" in raw && "short" in raw) {
    const r = raw as { short: unknown; long: unknown };
    const long = fromLegacy(LegacyEntrySchema.parse(r.long));
    const short = LegacyEntrySchema.safeParse(r.short);
    return { long, short: shortVersionOf(long, short.success ? [short.data.summary, ...short.data.highlights].join("\n") : summaryFromLong(long)) };
  }
  const single = PortfolioEntrySchema.safeParse(raw);
  if (single.success) return { long: single.data, short: shortVersionOf(single.data, summaryFromLong(single.data)) };
  const long = fromLegacy(LegacyEntrySchema.parse(raw));
  return { long, short: shortVersionOf(long, summaryFromLong(long)) };
}

// ---------------------------------------------------------------------------------------------------------------
// The paste sheet: fields in the CMS form's order, each ready to copy

export interface PasteField { key: string; label: string; value: string; kind: "text" | "multiline" | "list" | "date" | "flag" | "url" }

const dash = (v: string | null | undefined) => (v && v.length ? v : "");

/** Every field, in the order of the portfolio form. Values keep their line breaks. */
export function portfolioPasteFields(e: PortfolioEntry): PasteField[] {
  return [
    { key: "title", label: "Title", value: e.title, kind: "text" },
    { key: "slug", label: "Slug", value: e.slug, kind: "text" },
    { key: "shortDescription", label: "Short description", value: e.shortDescription, kind: "multiline" },
    { key: "fullDescription", label: "Full description", value: e.fullDescription, kind: "multiline" },
    { key: "projectImage", label: "Project image", value: dash(e.projectImage), kind: "text" },
    { key: "technologies", label: "Technologies (comma separated)", value: e.technologies.join(", "), kind: "list" },
    { key: "category", label: "Category", value: e.category, kind: "text" },
    { key: "status", label: "Status", value: e.status, kind: "text" },
    { key: "startDate", label: "Start date", value: dash(e.startDate), kind: "date" },
    { key: "endDate", label: "End date", value: dash(e.endDate), kind: "date" },
    { key: "liveUrl", label: "Live URL", value: dash(e.liveUrl), kind: "url" },
    { key: "repoUrl", label: "GitHub URL", value: dash(e.repoUrl), kind: "url" },
    { key: "appStoreUrl", label: "App Store URL", value: dash(e.appStoreUrl), kind: "url" },
    { key: "playStoreUrl", label: "Google Play URL", value: dash(e.playStoreUrl), kind: "url" },
    { key: "featured", label: "Featured", value: "unticked", kind: "flag" },
    { key: "published", label: "Published", value: "unticked (this keeps it a draft)", kind: "flag" },
    { key: "sortOrder", label: "Sort order", value: String(e.sortOrder), kind: "text" },
    { key: "seoTitle", label: "SEO title", value: e.seoTitle, kind: "text" },
    { key: "seoDescription", label: "SEO description", value: e.seoDescription, kind: "multiline" },
    { key: "videoUrl", label: "Video link", value: e.videoUrl, kind: "url" },
  ];
}

/** The whole entry as a paste sheet in Markdown, in the style of docs/examples/portfolio-relay.md. */
export function portfolioToMarkdown(e: PortfolioEntry): string {
  const fenced = (label: string, v: string, note = "") => `**${label}**${note}\n\`\`\`\n${v}\n\`\`\``;
  const plain = (label: string, v: string) => `**${label}:** ${v || "leave empty"}`;
  const gallery = e.gallery.length
    ? ["| Order | File | Alt text |", "|---|---|---|", ...e.gallery.map((g, i) => `| ${i + 1} | \`${g.file}\` | ${g.alt.replace(/\|/g, "/")} |`)].join("\n")
    : "No screenshots were captured.";
  return [
    `# Portfolio entry: ${e.title} (DRAFT, keep Published unticked)`,
    "",
    fenced("Title", e.title), "",
    fenced("Slug", e.slug), "",
    fenced("Short description", e.shortDescription), "",
    fenced("Full description", e.fullDescription, " (plain text: the page keeps line breaks but does not render Markdown)"), "",
    plain("Project image", e.projectImage ? `upload \`${e.projectImage}\`` : ""), "",
    fenced("Technologies (comma separated)", e.technologies.join(", ")), "",
    fenced("Category", e.category), "",
    `**Status:** \`${e.status}\`${e.status === "launched" ? "" : ". Do not use `launched` unless a live URL has been checked."}`, "",
    plain("Start date", e.startDate ? `\`${e.startDate}\`` : ""), "",
    plain("End date", e.endDate ? `\`${e.endDate}\`` : ""), "",
    plain("Live URL", e.liveUrl ?? ""), "",
    plain("GitHub URL", e.repoUrl ?? ""), "",
    plain("App Store URL", e.appStoreUrl ?? ""), "",
    plain("Google Play URL", e.playStoreUrl ?? ""), "",
    "**Featured:** unticked.", "",
    "**Published:** **unticked (this keeps it a draft).**", "",
    "**Sort order:** `0`", "",
    fenced("SEO title", e.seoTitle), "",
    fenced("SEO description", e.seoDescription), "",
    "---", "",
    "## Gallery (in this order)", "",
    gallery, "",
    "## Video link", "",
    `${e.videoUrl}${e.videoUrl === VIDEO_PLACEHOLDER ? " (replace this with the real link; it is also in the LINKS section above)" : ""}`,
    "",
  ].join("\n");
}

// ---------------------------------------------------------------------------------------------------------------
// Assembling the entry: what the model writes plus what is verified. Facts, links, dates, flags and status come from here, never from the model.

export interface PortfolioModelParts {
  title: string;
  shortDescription: string;
  category: string;
  technologies: string[];
  /** The model's suggestion; resolveStatus decides. */
  status?: string;
  seoTitle: string;
  seoDescription: string;
  sections: Omit<PortfolioSections, "links">;
  /** Extra links the model wants in LINKS, e.g. "The issue". Kept only if the URL is real; otherwise a placeholder. */
  extraLinks?: Array<{ label: string; url: string }>;
  /** File name of the best screenshot. */
  projectImage?: string | null;
  /** The screenshots the model looked at, in the order that tells the story, each with specific alt text. */
  gallery?: Array<{ file: string; alt: string }>;
  /** 3-4 lines for the short version. */
  summary?: string;
}

export interface AssembleContext {
  slug: string;
  facts: PortfolioFacts;
  screenshots: Array<{ file: string; caption: string; route: string }>;
  /** The project's own text: extra links are kept only if their URL appears here or in the facts. */
  sourceText?: string;
  now?: Date;
}

const MAX_GALLERY = 8;

/** Cut at a word boundary, never mid-word, never with an ellipsis. */
export function clampText(s: string, max: number): string {
  const t = s.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max + 1);
  const sp = cut.lastIndexOf(" ");
  return (sp > max * 0.6 ? cut.slice(0, sp) : t.slice(0, max)).replace(/[\s,;:.\-–—]+$/, "");
}

const placeholderFor = (label: string): string => `<${(label.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "OTHER").slice(0, 24)}_LINK>`;
const oneLine = (s: string): string => toPlainText(s).replace(/\s*\n+\s*/g, " ").trim();
const routeName = (r: string): string => (r === "/" || !r ? "home" : r.replace(/^\//, "").replace(/[/-]+/g, " "));

export function assemblePortfolio(p: PortfolioModelParts, c: AssembleContext): PortfolioDraft {
  const f = c.facts;
  const live = f.liveUrl?.url ?? null;

  // LINKS: code and live app from the facts, anything else only if it is real, and the video as a link or an explicit placeholder
  const lines: string[] = [`Code: ${f.repoUrl ?? "<REPO_LINK>"}`];
  if (live) lines.push(`Live app: ${live}`);
  if (f.appStoreUrl) lines.push(`App Store: ${f.appStoreUrl}`);
  if (f.playStoreUrl) lines.push(`Google Play: ${f.playStoreUrl}`);
  const taken = new Set([f.repoUrl, live, f.appStoreUrl, f.playStoreUrl, f.videoUrl].filter((x): x is string => !!x).map((u) => u.replace(/\/$/, "")));
  for (const l of (p.extraLinks ?? []).slice(0, 6)) {
    const label = oneLine(l.label).replace(/:+$/, "");
    if (!label || /^(code|repo|repository|github|live|live app|demo video|video)$/i.test(label)) continue;
    const real = /^https?:\/\//.test(l.url) && (taken.has(l.url.replace(/\/$/, "")) || (c.sourceText ?? "").includes(l.url));
    if (real && taken.has(l.url.replace(/\/$/, ""))) continue;
    lines.push(`${label}: ${real ? l.url : placeholderFor(label)}`);
  }
  lines.push(`Demo video: ${f.videoUrl ?? VIDEO_PLACEHOLDER}`);

  const shortDescription = clampText(oneLine(p.shortDescription), SHORT_DESCRIPTION_MAX);
  const files = new Set(c.screenshots.map((s) => s.file));
  const gallery: PortfolioGalleryItem[] = [];
  for (const g of p.gallery ?? []) {
    if (!files.has(g.file) || gallery.some((x) => x.file === g.file)) continue;
    const alt = clampText(oneLine(g.alt), 200);
    gallery.push({ file: g.file, alt: alt || `Screenshot of the ${routeName(c.screenshots.find((s) => s.file === g.file)?.route ?? "/")} page` });
  }
  for (const s of c.screenshots) if (!gallery.some((g) => g.file === s.file)) gallery.push({ file: s.file, alt: `Screenshot of the ${routeName(s.route)} page` });
  gallery.splice(MAX_GALLERY);

  const long: PortfolioEntry = {
    title: oneLine(p.title) || c.slug,
    slug: c.slug,
    shortDescription,
    fullDescription: buildFullDescription({ ...p.sections, links: lines.join("\n") }),
    projectImage: p.projectImage && gallery.some((g) => g.file === p.projectImage) ? p.projectImage : (gallery[0]?.file ?? null),
    technologies: [...new Set(p.technologies.map((t) => oneLine(t)).filter(Boolean))].slice(0, 20),
    category: oneLine(p.category) || "Web",
    status: resolveStatus(p.status, { verifiedLiveUrl: live, lastCommitDate: f.lastCommitDate, now: c.now }),
    startDate: f.firstCommitDate,
    endDate: f.lastCommitDate,
    liveUrl: live,
    repoUrl: f.repoUrl,
    appStoreUrl: f.appStoreUrl,
    playStoreUrl: f.playStoreUrl,
    featured: false,
    published: false,
    sortOrder: 0,
    seoTitle: clampText(oneLine(p.seoTitle), SEO_TITLE_MAX),
    seoDescription: clampText(oneLine(p.seoDescription), SEO_DESCRIPTION_MAX),
    gallery,
    videoUrl: f.videoUrl ?? VIDEO_PLACEHOLDER,
  };
  const draft = { long, short: shortVersionOf(long, p.summary?.trim() ? p.summary : summaryFromLong(long)) };
  return PortfolioDraftSchema.parse(draft);
}

// ---------------------------------------------------------------------------------------------------------------
// Mapping Shipnote's fields onto a portfolio's own columns

export const PORTFOLIO_FIELDS = [
  "title", "slug", "shortDescription", "fullDescription", "projectImage", "technologies", "category", "status", "startDate", "endDate", "liveUrl", "repoUrl",
  "appStoreUrl", "playStoreUrl", "featured", "published", "sortOrder", "seoTitle", "seoDescription", "videoUrl",
] as const;
export type PortfolioField = (typeof PORTFOLIO_FIELDS)[number];

export const PORTFOLIO_FIELD_LABELS: Record<PortfolioField, string> = {
  title: "Title", slug: "Slug", shortDescription: "Short description", fullDescription: "Full description", projectImage: "Project image", technologies: "Technologies",
  category: "Category", status: "Status", startDate: "Start date", endDate: "End date", liveUrl: "Live URL", repoUrl: "GitHub / repository URL", appStoreUrl: "App Store URL",
  playStoreUrl: "Google Play URL", featured: "Featured", published: "Published", sortOrder: "Sort order", seoTitle: "SEO title", seoDescription: "SEO description", videoUrl: "Video link",
};

/** Where gallery images go: a table with one row per image, a public storage bucket, and an optional media registry. */
export interface GalleryTarget {
  table: string; projectColumn: string; urlColumn: string; altColumn: string; orderColumn: string;
  bucket: string; dir: string;
  /** Optional table that records every uploaded file (the CMS media library). Empty to skip. */
  mediaTable: string;
  /** Largest image to upload, in bytes. Bigger ones are skipped, not shrunk. */
  maxBytes: number;
}

/**
 * The default preset: the portfolio CMS (Next.js + Supabase admin) whose fields are declared in its lib/resources.ts and
 * created by its supabase/migrations/0001_init.sql: table `projects` and `project_images`, public bucket `media`, and a
 * `media` library table. Nothing here publishes: Shipnote always writes published = false.
 */
export const PORTFOLIO_CMS_PRESET: { table: string; mapping: Partial<Record<PortfolioField, string>>; gallery: GalleryTarget } = {
  table: "projects",
  mapping: {
    title: "title", slug: "slug", shortDescription: "short_description", fullDescription: "description", projectImage: "image_url", technologies: "technologies", category: "category",
    status: "status", startDate: "start_date", endDate: "end_date", liveUrl: "live_url", repoUrl: "github_url", appStoreUrl: "app_store_url", playStoreUrl: "play_store_url",
    featured: "featured", published: "published", sortOrder: "sort_order", seoTitle: "seo_title", seoDescription: "seo_description",
  },
  gallery: { table: "project_images", projectColumn: "project_id", urlColumn: "url", altColumn: "alt", orderColumn: "sort_order", bucket: "media", dir: "images", mediaTable: "media", maxBytes: 5 * 1024 * 1024 },
};

// ---------------------------------------------------------------------------------------------------------------
// The instructions the model follows when it writes a portfolio entry (used by the CLI, and by the dashboard when one version is rewritten)

export const PORTFOLIO_PROMPT = `Portfolio entry. This is a DRAFT for the builder's own portfolio site, in the format of a real case study. PLAIN TEXT ONLY in every field: no Markdown (no #, **, backticks or [text](url)); a bullet is a line that starts with "- ". Fields:
- title: the project's display name. category: one or two words ("Web", "AI agents", "Developer tools", "Mobile").
- shortDescription: ONE sentence. The concrete result, and that a person decides, reviews or approves it only if the project really works that way.
- technologies: real technologies seen in the code, most important first.
- status: "active", unless the VERIFIED FACTS say a live URL was verified, in which case it may be "launched". Never "launched" otherwise.
- seoTitle: at most 60 characters. seoDescription: at most 160 characters. Neither may claim what the entry does not.
- context: one or two lines before the first heading: what kind of project it is, when it was built (use the dates in the VERIFIED FACTS) and whether it is deployed.
- problem: who has the problem and why it matters, from the README or code.
- system: how it works: the parts, what runs where, the key decisions. Short paragraphs separated by a blank line are fine.
- evidence: ONLY numbers and results that appear in the project files or in the VERIFIED FACTS (tests defined, coverage from a report, timings or results written in the README, release tags, commit counts and dates). Never estimate, round or invent a number. "Defined" or "counted" tests are not "passing" tests: say which. If the project contains no such numbers, write what was verified instead (for example that the app starts and how many screenshots were captured) and say that nothing was measured.
- result: what works, stated as plainly as the evidence allows.
- learned: two or three honest lessons that the code or git history actually shows. Do not invent hardships.
- limits: ALWAYS present and specific: what is not deployed, what is untested or only counted, sample size, known bugs, missing features.
- extraLinks: other real links (an issue, a release, a paper) ONLY if the exact URL appears in the project text. Never invent a URL; leave a link out rather than guess it.
- gallery: the screenshots you were shown, in the order that tells the story, each with SPECIFIC alt text (what is visible, 8 to 25 words). projectImage: the file name of the single best screenshot, one of those.
- summary: 3 or 4 short lines that summarise the entry, for a shorter version of it.
Honesty: never say the project is deployed, live, in production or used by anyone unless the VERIFIED FACTS say a live URL was verified and the users appear in the project. If no live URL was verified, say plainly, in the context line or in limits, that it is not deployed.`;

export { numbersIn as numbersInText };
