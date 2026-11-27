import type { NextRequest } from "next/server";
import { z } from "zod";
import {
  BriefingSchema, CV_SET_GUIDE, CV_SET_STYLES, CVEntrySchema, LINKEDIN_STYLES, LINKEDIN_STYLE_GUIDE, POST_EDITABLE, PORTFOLIO_PROMPT, PORTFOLIO_VERSIONS, PortfolioFactsSchema,
  SECTION_MAX_TOKENS, VARIANT_MAX_TOKENS, buildFullDescription, clampText, factsToText, normalizePortfolio, numbersInText, portfolioHonestyIssues, shortVersionOf, splitFullDescription,
  toPlainText, type LinkedInStyle, type PortfolioEntry, type PortfolioFacts,
} from "@shipnote/shared";
import { handle } from "@/lib/api";
import { askJson } from "@/lib/llm";
import { HttpError, requireUser } from "@/lib/supabase/server";
import { resolveApiKey } from "@/lib/keyProvider";
import { supabasePostStore } from "@/lib/postStore";
import { toClient } from "@/lib/posts";

const instruction = z.string().min(1).max(500);
/**
 * Rewriting is per variant: one LinkedIn post, one portfolio version, or one CV bullet set. Each is its own model call
 * for just that variant, so asking for a new "short" post never touches (or costs for) the other two.
 */
const Body = z.discriminatedUnion("section", [
  z.object({ section: z.literal("briefing"), instruction }),
  z.object({ section: z.literal("linkedin"), variant: z.enum(LINKEDIN_STYLES), instruction }),
  z.object({ section: z.literal("portfolio"), variant: z.enum(PORTFOLIO_VERSIONS), instruction }),
  z.object({ section: z.literal("cv_entry"), variant: z.enum(CV_SET_STYLES), instruction }),
]);

const PostText = z.object({ text: z.string().min(20).max(3000) });
/** Rewriting the long version regenerates its text only: the links, dates, gallery, status and flags stay as they are. */
const LongParts = z.object({ shortDescription: z.string(), seoTitle: z.string(), seoDescription: z.string(), context: z.string(), problem: z.string(), system: z.string(), evidence: z.string(), result: z.string(), learned: z.string(), limits: z.string(), summary: z.string() });
const ShortParts = z.object({ shortDescription: z.string(), summary: z.string() });
const BulletSet = z.object({ bullets: z.array(z.string().min(1)).min(1).max(5) });

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params;
    const body = Body.parse(await req.json());
    const { sb, user } = await requireUser();
    const { apiKey } = await resolveApiKey(user.id); // fails fast with NO_API_KEY before any project data is read
    const { data: p } = await sb.from("projects").select("*").eq("id", id).single();
    if (!p) throw new HttpError(404, "Project not found");
    const { data: voice } = await sb.from("voice_profiles").select("style_guide").eq("user_id", user.id).maybeSingle();
    const system = `You revise career material grounded in a real project. Keep every claim factual with respect to the project report; never invent metrics. No hype words, no emoji.${voice?.style_guide ? `\nVoice style guide:\n${voice.style_guide}` : ""}`;
    // Stable project facts go in the cached context; only the variant being revised is sent as the task.
    const context = `Project report (facts):\n${JSON.stringify(p.report).slice(0, 12000)}`;
    const now = new Date().toISOString();
    const save = async (patch: Record<string, unknown>) => {
      const { error } = await sb.from("projects").update({ ...patch, updated_at: now }).eq("id", id);
      if (error) throw new Error(error.message);
    };

    if (body.section === "briefing") {
      const { value, costUsd } = await askJson(BriefingSchema, system, `Current briefing:\n${JSON.stringify(p.briefing)}\n\nRevise it per the instruction: "${body.instruction}". Return the full revised object.`, { apiKey, context, maxTokens: SECTION_MAX_TOKENS.briefing });
      await save({ briefing: value });
      return { briefing: value, costUsd };
    }

    if (body.section === "linkedin") {
      const store = supabasePostStore();
      const post = await store.get(user.id, id, body.variant as LinkedInStyle);
      if (!post) throw new HttpError(404, "That post was not found. Reload the project and try again.");
      if (!POST_EDITABLE.includes(post.status)) throw new HttpError(409, post.status === "scheduled" ? "This post is scheduled. Unschedule it before rewriting it." : "This post is already published or being published, so it can't be rewritten.");
      const { value, costUsd } = await askJson(
        PostText, system,
        `Rewrite ONLY the "${body.variant}" LinkedIn post. What this variant is: ${LINKEDIN_STYLE_GUIDE[body.variant]}\n\nCurrent text:\n${post.text}\n\nInstruction: "${body.instruction}". Return {"text": "..."} with the full new post text.`,
        { apiKey, context, maxTokens: VARIANT_MAX_TOKENS.linkedin },
      );
      const updated = await store.transition(user.id, post.id, POST_EDITABLE, { text: value.text.trim(), updated_at: now });
      if (!updated) throw new HttpError(409, "This post changed while it was being rewritten. Reload and try again.");
      return { post: toClient(updated), costUsd };
    }

    if (body.section === "portfolio") {
      const draft = normalizePortfolio(p.portfolio);
      const long = draft.long;
      const cur = splitFullDescription(long.fullDescription);
      const facts = factsOf(p.report as { facts?: unknown; commitCount?: number }, long);
      const isShort = body.variant === "short";
      const sourceText = JSON.stringify(p.report).slice(0, 24_000);
      const vettedNumbers = numbersInText(cur.evidence ?? "");
      const rules = `${PORTFOLIO_PROMPT}\n\nVERIFIED FACTS:\n${factsToText(facts)}`;
      const prompt = isShort
        ? `Rewrite ONLY the short version of the portfolio entry: the one-sentence shortDescription and a 3 or 4 line summary. Current shortDescription: ${long.shortDescription}\nCurrent summary:\n${draft.short.fullDescription.split("\n\n").slice(1).join("\n\n")}\n\nInstruction: "${body.instruction}". Return {"shortDescription": "...", "summary": "..."}.`
        : `Rewrite ONLY the text of the long portfolio entry. Current entry sections as JSON:\n${JSON.stringify({ shortDescription: long.shortDescription, seoTitle: long.seoTitle, seoDescription: long.seoDescription, context: cur.context, problem: cur.problem, system: cur.system, evidence: cur.evidence, result: cur.result, learned: cur.learned, limits: cur.limits })}\n\nInstruction: "${body.instruction}". Keep every fact grounded in the project. Return the same fields plus a 3 or 4 line "summary".`;
      let feedback = "";
      let total = 0;
      for (let attempt = 0; attempt < 2; attempt++) {
        const { value, costUsd } = await askJson(isShort ? ShortParts : LongParts, `${system}\n\n${rules}`, `${prompt}${feedback}`, { apiKey, context, maxTokens: isShort ? VARIANT_MAX_TOKENS.portfolio_short : VARIANT_MAX_TOKENS.portfolio_long });
        total += costUsd;
        const parts = { shortDescription: value.shortDescription, summary: value.summary, ...(isShort ? {} : (value as z.infer<typeof LongParts>)) };
        const sections = isShort ? cur : { ...cur, ...(value as z.infer<typeof LongParts>) };
        // the same honesty checks the CLI applies: invented evidence numbers, deployment or user claims, links that are not real, missing LIMITS
        const issues = portfolioHonestyIssues({
          title: long.title, shortDescription: parts.shortDescription, seoTitle: isShort ? long.seoTitle : (value as z.infer<typeof LongParts>).seoTitle, seoDescription: isShort ? long.seoDescription : (value as z.infer<typeof LongParts>).seoDescription,
          sections: { context: sections.context ?? "", problem: sections.problem ?? "", system: sections.system ?? "", evidence: sections.evidence ?? "", result: sections.result ?? "", learned: sections.learned ?? "", limits: sections.limits ?? "", links: sections.links ?? "" },
          facts, sourceText: `${sourceText}\n${long.fullDescription}`, vettedNumbers,
        });
        if (issues.length) { feedback = `\n\nYour previous answer broke the honesty rules: ${issues.join("; ").slice(0, 600)}. Return corrected JSON only.`; continue; }
        const nextLong: PortfolioEntry = { ...long, shortDescription: clampText(toPlainText(parts.shortDescription).replace(/\s*\n+\s*/g, " "), 300) };
        if (!isShort) {
          const v = value as z.infer<typeof LongParts>;
          nextLong.seoTitle = clampText(toPlainText(v.seoTitle), 60);
          nextLong.seoDescription = clampText(toPlainText(v.seoDescription), 160);
          nextLong.fullDescription = buildFullDescription({ context: v.context, problem: v.problem, system: v.system, evidence: v.evidence, result: v.result, learned: v.learned, limits: v.limits, links: cur.links ?? "" });
        }
        const next = { long: nextLong, short: shortVersionOf(nextLong, parts.summary) };
        await save({ portfolio: next });
        return { portfolio: next, costUsd: total };
      }
      throw new HttpError(422, `The rewrite broke the honesty rules, so nothing was changed: ${feedback.replace(/^[^:]+: /, "").slice(0, 300)}`, "PORTFOLIO_HONESTY");
    }

    const entry = CVEntrySchema.parse(p.cv_entry);
    const style = body.variant;
    const current = entry.alternatives.find((a) => a.style === style);
    const { value, costUsd } = await askJson(
      BulletSet, system,
      `Rewrite ONLY the "${style}" CV bullet set for this project. What this set is: ${CV_SET_GUIDE[style]}\n\nCurrent bullets:\n${JSON.stringify(current?.bullets ?? entry.bullets)}\n\nInstruction: "${body.instruction}". Return {"bullets": [...]}.`,
      { apiKey, context, maxTokens: VARIANT_MAX_TOKENS.cv_set },
    );
    const alternatives = current ? entry.alternatives.map((a) => (a.style === style ? { ...a, bullets: value.bullets } : a)) : [...entry.alternatives, { style, bullets: value.bullets }];
    // If the CV was using this set unchanged, it follows the rewrite; a hand-picked or combined list is left alone.
    const usingIt = current && JSON.stringify(current.bullets) === JSON.stringify(entry.bullets);
    const next = { ...entry, alternatives, bullets: usingIt ? value.bullets : entry.bullets };
    await save({ cv_entry: next });
    return { cv_entry: next, costUsd };
  });
}

/** The verified facts stored with the project, or, for older projects, what can be said from the entry itself. */
function factsOf(report: { facts?: unknown; commitCount?: number }, long: PortfolioEntry): PortfolioFacts {
  const stored = PortfolioFactsSchema.safeParse(report.facts);
  if (stored.success) return stored.data;
  return PortfolioFactsSchema.parse({ commitCount: report.commitCount ?? 0, firstCommitDate: long.startDate, lastCommitDate: long.endDate, repoUrl: long.repoUrl, liveUrl: long.liveUrl ? { url: long.liveUrl, status: 200 } : null, appStoreUrl: long.appStoreUrl, playStoreUrl: long.playStoreUrl });
}
