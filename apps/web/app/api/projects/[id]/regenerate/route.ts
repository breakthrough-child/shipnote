import type { NextRequest } from "next/server";
import { z } from "zod";
import {
  BriefingSchema, CV_SET_GUIDE, CV_SET_STYLES, CVEntrySchema, LINKEDIN_STYLES, LINKEDIN_STYLE_GUIDE, POST_EDITABLE, PORTFOLIO_VERSIONS,
  SECTION_MAX_TOKENS, VARIANT_MAX_TOKENS, normalizePortfolio, type LinkedInStyle,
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
const ShortPortfolio = z.object({ title: z.string(), summary: z.string().max(400), highlights: z.array(z.string()).min(1).max(4) });
const LongPortfolio = z.object({ title: z.string(), summary: z.string(), problem: z.string(), solution: z.string(), stack: z.array(z.string()), highlights: z.array(z.string()) });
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
      const v = body.variant;
      const { value, costUsd } = await askJson(
        v === "short" ? ShortPortfolio : LongPortfolio, system,
        `Rewrite ONLY the ${v} portfolio entry. ${v === "short" ? "It is for a card or index: a title, a summary of 1-2 sentences and at most 240 characters, and 2-3 highlights." : "It is the full write-up: title, summary, problem, solution, stack and highlights."}\n\nCurrent ${v} entry:\n${JSON.stringify({ ...draft[v], slug: undefined, links: undefined, images: undefined })}\n\nInstruction: "${body.instruction}". Return the full revised object.`,
        { apiKey, context, maxTokens: v === "short" ? VARIANT_MAX_TOKENS.portfolio_short : VARIANT_MAX_TOKENS.portfolio_long },
      );
      const next = { ...draft, [v]: { ...draft[v], ...value } };
      await save({ portfolio: next });
      return { portfolio: next, costUsd };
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
