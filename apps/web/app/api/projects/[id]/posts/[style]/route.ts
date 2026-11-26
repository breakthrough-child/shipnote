import type { NextRequest } from "next/server";
import { z } from "zod";
import { LINKEDIN_STYLES, LinkedInDraftSchema, type LinkedInStyle } from "@shipnote/shared";
import { handle } from "@/lib/api";
import { HttpError, requireUser } from "@/lib/supabase/server";
import { livePostDeps } from "@/lib/postStore";
import { editPost, markNotPublished, markPublished, publishNow, schedulePost, toClient, unschedulePost } from "@/lib/posts";

export const maxDuration = 60;

const Style = z.enum(LINKEDIN_STYLES);

/** Edit the text or media of one variant. Scheduled and published posts are read-only. */
const Edit = z.object({ text: z.string().max(3000).optional(), attachments: z.array(z.string()).max(12).optional() }).strict();

/**
 * Publishing and scheduling both require confirm: true, which the UI only sends after the person has seen the
 * confirmation dialog with the exact text and media. Nothing public happens without it.
 */
const Action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("publish"), confirm: z.literal(true), dryRun: z.boolean().optional() }),
  z.object({ action: z.literal("schedule"), confirm: z.literal(true), scheduledAt: z.iso.datetime({ offset: true }), timezone: z.string().min(1).max(64) }),
  z.object({ action: z.literal("unschedule") }),
  // Correct what Shipnote shows. Neither of these ever sends anything to LinkedIn.
  z.object({ action: z.literal("mark_published"), confirm: z.literal(true), link: z.string().max(500).optional() }),
  z.object({ action: z.literal("mark_unpublished"), confirm: z.literal(true) }),
]);

async function context(req: NextRequest, ctx: { params: Promise<{ id: string; style: string }> }) {
  const { id, style } = await ctx.params;
  const parsed = Style.safeParse(style);
  if (!parsed.success) throw new HttpError(404, "Unknown post variant");
  const { sb, user } = await requireUser();
  void req;
  // The project is read with the person's own session, so row level security proves they own it.
  const { data: p } = await sb.from("projects").select("id,status,capture,linkedin").eq("id", id).single();
  if (!p) throw new HttpError(404, "Project not found");
  const cap = p.capture as { screenshots: Array<{ file: string }>; video: string | null };
  const validFiles = [...cap.screenshots.map((s) => s.file), ...(cap.video ? [cap.video] : [])];
  LinkedInDraftSchema.parse(p.linkedin);
  return { ref: { userId: user.id, projectId: id, style: parsed.data as LinkedInStyle }, status: p.status as string, validFiles };
}

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string; style: string }> }) {
  return handle(async () => {
    const body = Edit.parse(await req.json());
    const { ref, validFiles } = await context(req, ctx);
    const post = await editPost(livePostDeps(), ref, { ...body, validFiles });
    return { post: toClient(post) };
  });
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string; style: string }> }) {
  return handle(async () => {
    const body = Action.parse(await req.json());
    const { ref, status } = await context(req, ctx);
    const deps = livePostDeps();
    if (body.action === "unschedule") return { post: toClient(await unschedulePost(deps, ref)) };
    // Recording what is already on LinkedIn posts nothing, so it does not need the project to be approved.
    if (body.action === "mark_published") return { post: toClient(await markPublished(deps, ref, { link: body.link })) };
    if (body.action === "mark_unpublished") return { post: toClient(await markNotPublished(deps, ref)) };
    const dry = body.action === "publish" && body.dryRun === true;
    if (!dry && status === "draft") throw new HttpError(409, "Approve the project before publishing or scheduling.");
    if (body.action === "schedule") {
      const { post, warnings } = await schedulePost(deps, ref, { scheduledAt: new Date(body.scheduledAt), timezone: body.timezone });
      return { post: toClient(post), warnings };
    }
    const r = await publishNow(deps, ref, { dryRun: dry });
    if ("dryRun" in r) return { dryRun: true, request: r.result.request, uploaded: r.result.uploaded };
    return { post: toClient(r.post) };
  });
}
