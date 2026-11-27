import { z } from "zod";
import {
  BriefingSchema, CVEntrySchema, CV_SET_GUIDE, CV_SET_STYLES, LINKEDIN_STYLE_GUIDE, LinkedInDraftSchema, PORTFOLIO_PROMPT, PortfolioFactsSchema, assemblePortfolio, portfolioHonestyIssues,
  type Briefing, type Capture, type GeneratedContent, type PortfolioFacts,
} from "@shipnote/shared";
import type { Analysis } from "./analyze.js";
import type { CostTracker } from "./cost.js";
import { estimateCostUsd, estimateTokens } from "./cost.js";
import { downscaleForModel, pickForModel } from "./images.js";
import { log } from "./log.js";
import { isMockModel, mockOutput, mockUsage } from "./mock.js";
import { callJson } from "./llm.js";
import path from "node:path";

/** The full portfolio entry is longer than the old one, so the reply cap is higher. */
export const DEFAULT_MAX_OUTPUT_TOKENS = 10_000;

/**
 * Everything is generated in ONE call. Fields the code can fill in itself (links, dates, flags, status, slug, attachments,
 * the live URL) are not requested: they come from what Shipnote verified, never from the model.
 */
export const ModelOutputSchema = z.object({
  briefing: z.object({
    whatIBuilt: z.string(),
    stack: z.array(z.string()),
    keyDecisions: z.array(z.object({ decision: z.string(), why: z.string() })),
    impressive: z.array(z.string()),
    interviewQuestions: z.array(z.object({ question: z.string(), answer: z.string() })),
    shouldBeAbleToExplain: z.array(z.string()),
  }),
  linkedinVariants: z.array(z.object({ style: z.enum(["story", "technical", "short"]), text: z.string() })),
  /** The portfolio entry, as the parts the model writes. The short version is its 3-4 line `summary`. */
  portfolio: z.object({
    title: z.string(),
    shortDescription: z.string(),
    category: z.string(),
    technologies: z.array(z.string()),
    status: z.enum(["active", "launched", "archived"]),
    seoTitle: z.string(),
    seoDescription: z.string(),
    context: z.string(),
    problem: z.string(),
    system: z.string(),
    evidence: z.string(),
    result: z.string(),
    learned: z.string(),
    limits: z.string(),
    extraLinks: z.array(z.object({ label: z.string(), url: z.string() })),
    projectImage: z.string().nullable(),
    gallery: z.array(z.object({ file: z.string(), alt: z.string() })),
    summary: z.string(),
  }),
  /** Three alternative bullet sets; the person picks one or combines bullets. */
  cv: z.object({
    name: z.string(),
    role: z.string(),
    tech: z.array(z.string()),
    bulletSets: z.array(z.object({ style: z.enum(CV_SET_STYLES), bullets: z.array(z.string()) })),
  }),
});
export type ModelOutput = z.infer<typeof ModelOutputSchema>;

export const SYSTEM = `You are Shipnote. You write career material for a software builder, strictly from the real project analysis and screenshots provided.

Hard rules:
- Ground every claim in the provided files, routes, git log or screenshots. Name real things (file names, routes, libraries, features). Never invent metrics, users, performance numbers or outcomes. If something is unknown, leave it out.
- Write in first person as the builder ("I built...", "I chose...").
- Forbidden: hype or filler words (excited, thrilled, game-changing, revolutionary, cutting-edge, leverage, unlock, supercharge, seamless, robust, delve, journey, passionate, "excited to share/announce"), emoji, em-dash chains, rhetorical questions as openers, more than 2 hashtags (none at all in the portfolio entry), placeholder text like [link] or <url> in posts.
- Prefer concrete, plain sentences. State a real trade-off or decision where the code shows one.
- Never output secrets, keys or credentials.

LinkedIn variants (exactly three, each can be posted on its own):
- "story": ${LINKEDIN_STYLE_GUIDE.story}
- "technical": ${LINKEDIN_STYLE_GUIDE.technical}
- "short": ${LINKEDIN_STYLE_GUIDE.short}
Include the live or repo URL on its own line at the end only if one is given in the task.

${PORTFOLIO_PROMPT}

Briefing: 3-5 key decisions with the reason, 3-5 impressive points a reviewer would verify in the code, 5-7 interview questions with strong answers an engineer could actually give, and what the builder should be able to explain.
CV: exactly three alternative bullet sets, each concrete and verifiable from the code, so the builder can pick one or combine bullets:
- "balanced": ${CV_SET_GUIDE.balanced}
- "technical": ${CV_SET_GUIDE.technical}
- "concise": ${CV_SET_GUIDE.concise}`;

const HYPE = /\b(excited|thrilled|game[- ]chang\w*|revolutionary|cutting[- ]edge|leverag\w+|unlock\w*|supercharg\w+|seamless\w*|delve\w*|passionate|journey|state[- ]of[- ]the[- ]art|next[- ]level|groundbreaking)\b/i;
const EMOJI = /\p{Extended_Pictographic}/u;

/** What the checks need to know about the real project: the verified facts and the project's own text. */
export interface QualityContext { facts: PortfolioFacts; sourceText: string }

/** Deterministic checks on generated text. Returns human-readable issues. */
export function qualityIssues(out: ModelOutput, ctx?: QualityContext): string[] {
  const issues: string[] = [];
  const styles = out.linkedinVariants.map((v) => v.style).sort().join(",");
  if (styles !== "short,story,technical") issues.push("linkedinVariants must be exactly story, technical, short");
  for (const v of out.linkedinVariants) {
    if (HYPE.test(v.text)) issues.push(`${v.style} post contains hype wording (${v.text.match(HYPE)?.[0]})`);
    if (EMOJI.test(v.text)) issues.push(`${v.style} post contains emoji`);
    if ((v.text.match(/#\w+/g) ?? []).length > 2) issues.push(`${v.style} post has more than 2 hashtags`);
    if (/\[[^\]]*(link|url)[^\]]*\]|<url>/i.test(v.text)) issues.push(`${v.style} post has a placeholder`);
    if (v.style === "short" && v.text.length > 600) issues.push("short post is over 600 characters");
    if (v.text.length > 3000) issues.push(`${v.style} post exceeds LinkedIn's 3000 character limit`);
  }
  const cvBullets = out.cv.bulletSets.flatMap((x) => x.bullets);
  const prose = [out.briefing.whatIBuilt, ...cvBullets].join(" ");
  if (HYPE.test(prose)) issues.push(`briefing/CV text contains hype wording (${prose.match(HYPE)?.[0]})`);
  const setStyles = out.cv.bulletSets.map((x) => x.style).sort().join(",");
  if (setStyles !== [...CV_SET_STYLES].sort().join(",")) issues.push("cv.bulletSets must be exactly balanced, technical, concise");
  for (const set of out.cv.bulletSets) {
    if (set.bullets.length < 1) issues.push(`CV ${set.style} set needs at least 1 bullet`);
    if (set.style !== "concise" && set.bullets.length < 2) issues.push(`CV ${set.style} set needs at least 2 bullets`);
    if (set.style === "concise" && set.bullets.some((b) => b.split(/\s+/).length > 25)) issues.push("CV concise bullets must be short (about 18 words)");
  }

  // the portfolio entry: honesty rules, checked against what is really in the project
  if (ctx) {
    const pf = out.portfolio;
    const found = portfolioHonestyIssues({
      title: pf.title, shortDescription: pf.shortDescription, seoTitle: pf.seoTitle, seoDescription: pf.seoDescription,
      sections: { context: pf.context, problem: pf.problem, system: pf.system, evidence: pf.evidence, result: pf.result, learned: pf.learned, limits: pf.limits, links: "" },
      facts: ctx.facts, sourceText: ctx.sourceText,
    });
    for (const i of found) issues.push(`portfolio: ${i}`);
    if (pf.summary.split("\n").filter((l) => l.trim()).length < 2) issues.push("portfolio summary needs 3 or 4 short lines");
  }
  return issues;
}

/** The facts that should invalidate cached text when they change (not the screenshot count or video link, which vary run to run). */
export const factsKey = (f: PortfolioFacts): string => JSON.stringify([f.commitCount, f.firstCommitDate, f.lastCommitDate, f.tagCount, f.testFiles, f.testCases, f.coveragePct, f.liveUrl?.url ?? null, f.repoUrl]);

const DEFAULT_FACTS: PortfolioFacts = PortfolioFactsSchema.parse({ commitCount: 0 });

export interface Generated {
  briefing: Briefing;
  content: GeneratedContent;
}

/** Combine model output with facts the code already knows (links, dates, live URL, images, attachments). */
export function assemble(a: Analysis, capture: Capture, out: ModelOutput): Generated {
  const briefing = BriefingSchema.parse(out.briefing);
  const attachments = [capture.video, ...capture.screenshots.slice(0, 3).map((s) => s.file)].filter((x): x is string => !!x).slice(0, 4);
  const linkedin = LinkedInDraftSchema.parse({ variants: out.linkedinVariants, selected: "story", attachments });
  const pf = out.portfolio;
  const portfolio = assemblePortfolio(
    {
      title: pf.title, shortDescription: pf.shortDescription, category: pf.category, technologies: pf.technologies, status: pf.status, seoTitle: pf.seoTitle, seoDescription: pf.seoDescription,
      sections: { context: pf.context, problem: pf.problem, system: pf.system, evidence: pf.evidence, result: pf.result, learned: pf.learned, limits: pf.limits },
      extraLinks: pf.extraLinks, projectImage: pf.projectImage, gallery: pf.gallery, summary: pf.summary,
    },
    { slug: a.report.slug, facts: a.report.facts ?? DEFAULT_FACTS, screenshots: capture.screenshots, sourceText: a.context },
  );
  const alternatives = [...out.cv.bulletSets]
    .sort((x, y) => CV_SET_STYLES.indexOf(x.style) - CV_SET_STYLES.indexOf(y.style))
    .map((x) => ({ style: x.style, bullets: x.bullets.map((b) => b.trim()).filter(Boolean) }));
  const cv = CVEntrySchema.parse({
    name: out.cv.name.trim() || out.portfolio.title, role: out.cv.role, tech: out.cv.tech, dates: "", url: a.report.facts?.liveUrl?.url ?? a.report.repoUrl,
    bullets: (alternatives.find((x) => x.style === "balanced") ?? alternatives[0])?.bullets ?? [],
    alternatives,
  });
  return { briefing, content: { linkedin, portfolio, cv } };
}

export interface RunEstimate { inputTokens: number; images: number; typicalUsd: number; worstUsd: number }

/** What the paid call is expected to cost, shown before asking to continue and by --dry-run. */
export function estimateRun(a: Analysis, capture: Capture, model: string, maxTokens: number): RunEstimate {
  const images = Math.min(4, capture.screenshots.length);
  const inputTokens = a.contextTokens + estimateTokens(SYSTEM.length + 1400) + images * 900;
  const typicalOutput = Math.min(maxTokens, 6500);
  return { inputTokens, images, typicalUsd: estimateCostUsd(model, inputTokens, typicalOutput), worstUsd: estimateCostUsd(model, inputTokens, maxTokens) };
}

export async function generateAll(a: Analysis, capture: Capture, outDir: string, voice: string | null, tracker: CostTracker, maxTokens: number): Promise<{ generated: Generated; raw: ModelOutput }> {
  // At most 4 screenshots, downscaled; full-size originals stay on disk for posting.
  const picked = pickForModel(capture.screenshots, 4);
  if (isMockModel()) {
    log.info("Mock model (SHIPNOTE_MOCK_MODEL=1): no API request is made and nothing is charged");
    const raw = mockOutput(a);
    tracker.add(mockUsage(a, picked.length));
    return { generated: assemble(a, capture, raw), raw };
  }
  const images = await Promise.all(picked.map((s) => downscaleForModel(path.join(outDir, s.file))));
  const facts = a.report.facts ?? DEFAULT_FACTS;
  const links = [facts.liveUrl?.url, a.report.repoUrl].filter(Boolean).join(" and ");
  const task = [
    `Project: ${a.report.name}. Detected stack: ${a.report.stack.join(", ") || "unknown"}. Commits: ${a.report.commitCount}.`,
    `Routes found: ${a.report.routes.join(", ") || "none"}.`,
    "VERIFIED FACTS (everything the portfolio EVIDENCE may use besides the project files):",
    factsLines(facts),
    images.length ? `${images.length} screenshots of the running app are attached, in this order: ${picked.map((s) => `${s.file} (${s.route}: ${s.caption})`).join("; ")}. Describe only what is visible or in the code. Use these exact file names in the portfolio gallery and projectImage.` : "No screenshots are available; rely on the code and leave the gallery empty.",
    links ? `URL(s) to end the LinkedIn posts with: ${links}.` : "No public URL is known; do not include any link in the posts.",
    voice ? `Match this author's voice (style guide):\n${voice}` : "",
    "Generate the briefing, the three LinkedIn variants, the portfolio entry (all its fields and the 3-4 line summary) and the three CV bullet sets.",
  ].filter(Boolean).join("\n");
  const out = await callJson({ tracker, schema: ModelOutputSchema, system: SYSTEM, context: a.context, task, images, maxTokens, check: (v) => qualityIssues(v, { facts, sourceText: a.context }) });
  return { generated: assemble(a, capture, out), raw: out };
}

function factsLines(f: PortfolioFacts): string {
  const L = [`- Commits: ${f.commitCount}.`];
  if (f.firstCommitDate) L.push(`- First commit ${f.firstCommitDate}; last commit ${f.lastCommitDate ?? f.firstCommitDate}.`);
  if (f.tagCount) L.push(`- Release tags: ${f.tagCount} (newest: ${f.tags.slice(0, 3).join(", ")}).`);
  if (f.testFiles) L.push(`- Test files: ${f.testFiles}.${f.testCases ? ` Test cases defined: ${f.testCases} (counted in the code, NOT run).` : ""}`);
  if (f.ciWorkflows.length) L.push(`- CI is configured (${f.ciWorkflows.join(", ")}); its results were not checked.`);
  if (f.coveragePct !== null) L.push(`- The project's own coverage report says ${f.coveragePct}% line coverage.`);
  L.push(f.liveUrl ? `- A live URL was VERIFIED reachable: ${f.liveUrl.url} (HTTP ${f.liveUrl.status}).` : "- NO live URL was verified: do not present the project as deployed or live.");
  if (f.unverifiedUrl) L.push(`- A URL was found but could not be verified, so do not call it live: ${f.unverifiedUrl}.`);
  L.push(`- Screenshots captured: ${f.screenshotCount}.`);
  return L.join("\n");
}
