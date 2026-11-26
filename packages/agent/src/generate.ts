import { z } from "zod";
import { BriefingSchema, CVEntrySchema, CV_SET_GUIDE, CV_SET_STYLES, LINKEDIN_STYLE_GUIDE, LinkedInDraftSchema, PortfolioEntrySchema, type Briefing, type Capture, type GeneratedContent } from "@shipnote/shared";
import type { Analysis } from "./analyze.js";
import type { CostTracker } from "./cost.js";
import { estimateCostUsd, estimateTokens } from "./cost.js";
import { downscaleForModel, pickForModel } from "./images.js";
import { log } from "./log.js";
import { isMockModel, mockOutput, mockUsage } from "./mock.js";
import { callJson } from "./llm.js";
import path from "node:path";

/** Everything is generated in ONE call. Fields the code can fill in itself (links, images, slug, attachments) are not requested. */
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
  /** Two versions in the same call: "short" for a card or index, "long" for a full write-up. */
  portfolio: z.object({
    short: z.object({ title: z.string(), summary: z.string(), highlights: z.array(z.string()) }),
    long: z.object({
      title: z.string(),
      summary: z.string(),
      problem: z.string(),
      solution: z.string(),
      stack: z.array(z.string()),
      highlights: z.array(z.string()),
    }),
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
- Forbidden: hype or filler words (excited, thrilled, game-changing, revolutionary, cutting-edge, leverage, unlock, supercharge, seamless, robust, delve, journey, passionate, "excited to share/announce"), emoji, em-dash chains, rhetorical questions as openers, more than 2 hashtags, placeholder text like [link] or <url>.
- Prefer concrete, plain sentences. State a real trade-off or decision where the code shows one.
- Never output secrets, keys or credentials.

LinkedIn variants (exactly three, each can be posted on its own):
- "story": ${LINKEDIN_STYLE_GUIDE.story}
- "technical": ${LINKEDIN_STYLE_GUIDE.technical}
- "short": ${LINKEDIN_STYLE_GUIDE.short}
Include the live or repo URL on its own line at the end only if one is given in the task.

Portfolio (two versions):
- "short": for a card or index. A title, a summary of 1-2 sentences and at most 240 characters, and 2-3 highlights.
- "long": a full write-up. Title, summary, the problem, the solution, the stack, and 3-5 highlights.

Briefing: 3-5 key decisions with the reason, 3-5 impressive points a reviewer would verify in the code, 5-7 interview questions with strong answers an engineer could actually give, and what the builder should be able to explain.
CV: exactly three alternative bullet sets, each concrete and verifiable from the code, so the builder can pick one or combine bullets:
- "balanced": ${CV_SET_GUIDE.balanced}
- "technical": ${CV_SET_GUIDE.technical}
- "concise": ${CV_SET_GUIDE.concise}`;

const HYPE = /\b(excited|thrilled|game[- ]chang\w*|revolutionary|cutting[- ]edge|leverag\w+|unlock\w*|supercharg\w+|seamless\w*|delve\w*|passionate|journey|state[- ]of[- ]the[- ]art|next[- ]level|groundbreaking)\b/i;
const EMOJI = /\p{Extended_Pictographic}/u;

/** Deterministic checks on generated text. Returns human-readable issues. */
export function qualityIssues(out: ModelOutput): string[] {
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
  const prose = [out.briefing.whatIBuilt, out.portfolio.long.summary, out.portfolio.long.problem, out.portfolio.long.solution, out.portfolio.short.summary, ...cvBullets].join(" ");
  if (HYPE.test(prose)) issues.push(`portfolio/CV text contains hype wording (${prose.match(HYPE)?.[0]})`);
  if (out.portfolio.short.summary.length > 300) issues.push("short portfolio summary is over 300 characters");
  if (out.portfolio.short.highlights.length < 1 || out.portfolio.short.highlights.length > 4) issues.push("short portfolio needs 1-4 highlights");
  const setStyles = out.cv.bulletSets.map((x) => x.style).sort().join(",");
  if (setStyles !== [...CV_SET_STYLES].sort().join(",")) issues.push("cv.bulletSets must be exactly balanced, technical, concise");
  for (const set of out.cv.bulletSets) {
    if (set.bullets.length < 1) issues.push(`CV ${set.style} set needs at least 1 bullet`);
    if (set.style !== "concise" && set.bullets.length < 2) issues.push(`CV ${set.style} set needs at least 2 bullets`);
    if (set.style === "concise" && set.bullets.some((b) => b.split(/\s+/).length > 25)) issues.push("CV concise bullets must be short (about 18 words)");
  }
  return issues;
}

export interface Generated {
  briefing: Briefing;
  content: GeneratedContent;
}

/** Combine model output with facts the code already knows (links, images, attachments). */
export function assemble(a: Analysis, capture: Capture, out: ModelOutput): Generated {
  const briefing = BriefingSchema.parse(out.briefing);
  const attachments = [capture.video, ...capture.screenshots.slice(0, 3).map((s) => s.file)].filter((x): x is string => !!x).slice(0, 4);
  const linkedin = LinkedInDraftSchema.parse({ variants: out.linkedinVariants, selected: "story", attachments });
  const common = { slug: a.report.slug, links: { live: a.report.deployedUrl, repo: a.report.repoUrl } };
  const long = PortfolioEntrySchema.parse({ ...out.portfolio.long, ...common, images: capture.screenshots.map((s) => s.file) });
  const short = PortfolioEntrySchema.parse({ ...out.portfolio.short, ...common, stack: long.stack, problem: "", solution: "", images: capture.screenshots.slice(0, 1).map((s) => s.file) });
  const portfolio = { short, long };
  const order = new Map(CV_SET_STYLES.map((st, i) => [st, i]));
  const alternatives = [...out.cv.bulletSets].sort((x, y) => order.get(x.style)! - order.get(y.style)!).map((x) => ({ style: x.style, bullets: x.bullets.map((b) => b.trim()).filter(Boolean) }));
  const cv = CVEntrySchema.parse({
    name: out.cv.name.trim() || out.portfolio.long.title, role: out.cv.role, tech: out.cv.tech, dates: "", url: a.report.deployedUrl ?? a.report.repoUrl,
    bullets: (alternatives.find((x) => x.style === "balanced") ?? alternatives[0])?.bullets ?? [],
    alternatives,
  });
  return { briefing, content: { linkedin, portfolio, cv } };
}

export interface RunEstimate { inputTokens: number; images: number; typicalUsd: number; worstUsd: number }

/** What the paid call is expected to cost, shown before asking to continue and by --dry-run. */
export function estimateRun(a: Analysis, capture: Capture, model: string, maxTokens: number): RunEstimate {
  const images = Math.min(4, capture.screenshots.length);
  const inputTokens = a.contextTokens + estimateTokens(SYSTEM.length + 800) + images * 900;
  const typicalOutput = Math.min(maxTokens, 5000);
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
  const links = [a.report.deployedUrl, a.report.repoUrl].filter(Boolean).join(" and ");
  const task = [
    `Project: ${a.report.name}. Detected stack: ${a.report.stack.join(", ") || "unknown"}. Commits: ${a.report.commitCount}.`,
    `Routes found: ${a.report.routes.join(", ") || "none"}.`,
    images.length ? `${images.length} screenshots of the running app are attached (${picked.map((s) => `${s.route}: ${s.caption}`).join("; ")}). Describe only what is visible or in the code.` : "No screenshots are available; rely on the code.",
    links ? `URL(s) to end the posts with: ${links}.` : "No public URL is known; do not include any link.",
    voice ? `Match this author's voice (style guide):\n${voice}` : "",
    "Generate the briefing, the three LinkedIn variants, the short and long portfolio entries and the three CV bullet sets.",
  ].filter(Boolean).join("\n");
  const out = await callJson({ tracker, schema: ModelOutputSchema, system: SYSTEM, context: a.context, task, images, maxTokens, check: qualityIssues });
  return { generated: assemble(a, capture, out), raw: out };
}
