"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { estimateVariantRegenUsd, formatUsd, POST_EDITABLE, type LinkedInPost } from "@shipnote/shared";
import type { ConnectionState } from "@/lib/posts";
import ErrorNote from "@/components/ErrorNote";
import RewriteBox from "@/components/RewriteBox";
import ConfirmDialog from "@/components/posts/ConfirmDialog";
import { api, copyText, problemOf } from "@/lib/clientApi";
import { cadenceText, closeConflicts, lateText, formatWhen, fromLocalInput, othersOf, relativeTo, scheduleProblem, suggestSlot, toLocalInput, type Conflict } from "@/lib/schedule";
import { btnPrimary, btnQuiet, btnSecondary, card, hint, label } from "@/lib/ui";

export interface MediaItem { file: string; caption: string; url?: string }

const CHIP: Record<LinkedInPost["status"], { text: string; cls: string }> = {
  draft: { text: "draft", cls: "border-line text-muted" },
  scheduled: { text: "scheduled", cls: "border-primary text-primary" },
  publishing: { text: "publishing…", cls: "border-gold text-goldink" },
  published: { text: "published", cls: "border-success text-success" },
  failed: { text: "failed", cls: "border-danger text-danger" },
  needs_reconnect: { text: "needs reconnect", cls: "border-danger text-danger" },
};

const TITLE = { story: "Story", technical: "Technical", short: "Short" } as const;
const BLURB = { story: "The problem, a real decision, what it does now.", technical: "One technical choice and why.", short: "Two plain sentences." } as const;

const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * One LinkedIn variant as its own card: its own text, media and status, with its own actions. Publishing or
 * scheduling this card never changes the others.
 */
export default function PostCard({ projectId, post, others, media, clock, approved, readOnly, model, reportChars, onChange, connection = "unknown", blocked }: {
  projectId: string; post: LinkedInPost; others: LinkedInPost[]; media: MediaItem[]; clock: { tz: string; now: Date } | null;
  approved: boolean; readOnly: boolean; model: string; reportChars: number; onChange: (p: LinkedInPost) => void;
  /** LinkedIn connection. The buttons are always shown; without a connection Publish now explains what to do instead. */
  connection?: ConnectionState;
  /** Why this card can't act yet (e.g. the database update is missing). The buttons stay visible but disabled, with this as the reason. */
  blocked?: string;
}) {
  const [text, setText] = useState(post.text);
  const [attachments, setAttachments] = useState(post.attachments);
  const [dialog, setDialog] = useState<null | "publish" | "schedule" | "mark_published" | "mark_unpublished">(null);
  const [link, setLink] = useState("");
  const menuRef = useRef<HTMLDetailsElement>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; message: string; code?: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [when, setWhen] = useState("");
  const [warnings, setWarnings] = useState<Conflict[]>([]);

  // Pick up changes that come from the server (a rewrite, the cron publishing it, a reload).
  useEffect(() => { setText(post.text); setAttachments(post.attachments); }, [post.text, post.attachments]);

  const editable = !readOnly && !blocked && POST_EDITABLE.includes(post.status);
  const needsConnect = connection === "not_connected" || connection === "expired";
  const dirty = text !== post.text || !sameList(attachments, post.attachments);
  const url = `/api/projects/${projectId}/posts/${post.style}`;
  const sendable = !readOnly && post.status !== "published" && post.status !== "publishing";
  const when1 = (iso: string | null) => (iso && clock ? formatWhen(new Date(iso), post.timezone ?? clock.tz) : "…");
  const publishTitle = blocked ?? (!approved ? "Approve the draft first" : "");
  const off = !approved || busy || !clock || !!blocked;

  const timed = useMemo(() => othersOf(others, post.id), [others, post.id]);

  const chosen = clock && when ? fromLocalInput(when, clock.tz) : null;
  const problem = clock ? scheduleProblem(chosen, clock.now) : "Loading…";
  const liveWarnings = chosen && !problem ? closeConflicts(chosen, timed) : [];

  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setNote(null);
    try { await fn(); } catch (e) { setNote({ ok: false, ...problemOf(e) }); } finally { setBusy(false); }
  };
  const save = () => run(async () => {
    const r = await api<{ post: LinkedInPost }>(url, "PATCH", { text, attachments });
    onChange(r.post); setNote({ ok: true, message: "Saved." });
  });
  const publish = () => run(async () => {
    if (dirty) onChange((await api<{ post: LinkedInPost }>(url, "PATCH", { text, attachments })).post);
    const r = await api<{ post: LinkedInPost }>(url, "POST", { action: "publish", confirm: true });
    onChange(r.post); setDialog(null); setNote({ ok: true, message: "Published to LinkedIn." });
  });
  const schedule = () => run(async () => {
    if (!clock || !chosen) return;
    if (dirty) onChange((await api<{ post: LinkedInPost }>(url, "PATCH", { text, attachments })).post);
    const r = await api<{ post: LinkedInPost; warnings: Conflict[] }>(url, "POST", { action: "schedule", confirm: true, scheduledAt: chosen.toISOString(), timezone: clock.tz });
    onChange(r.post); setWarnings(r.warnings); setDialog(null);
    setNote({ ok: true, message: `Scheduled for ${formatWhen(new Date(r.post.scheduled_at!), clock.tz)}.` });
  });
  const unschedule = () => run(async () => { onChange((await api<{ post: LinkedInPost }>(url, "POST", { action: "unschedule" })).post); setWarnings([]); setNote({ ok: true, message: "Unscheduled. It is a draft again." }); });
  const test = () => run(async () => {
    if (dirty) onChange((await api<{ post: LinkedInPost }>(url, "PATCH", { text, attachments })).post);
    const r = await api<{ uploaded: { video: string | null; images: string[] } }>(url, "POST", { action: "publish", confirm: true, dryRun: true });
    const n = r.uploaded.images.length;
    setNote({ ok: true, message: `LinkedIn accepted the connection and the media (${r.uploaded.video ? "1 video" : `${n} image${n === 1 ? "" : "s"}`}). Nothing was posted.` });
  });
  /** Correct what Shipnote shows. These never post anything and never touch LinkedIn. */
  const markPublished = () => run(async () => {
    const r = await api<{ post: LinkedInPost }>(url, "POST", { action: "mark_published", confirm: true, ...(link.trim() ? { link: link.trim() } : {}) });
    onChange(r.post); setDialog(null); setLink(""); setNote({ ok: true, message: "Marked as published. Nothing was posted." });
  });
  const markNotPublished = () => run(async () => {
    const r = await api<{ post: LinkedInPost }>(url, "POST", { action: "mark_unpublished", confirm: true });
    onChange(r.post); setDialog(null); setNote({ ok: true, message: "Marked as not published. It is a draft again; nothing was changed on LinkedIn." });
  });
  const copy = async () => { if (await copyText(text)) { setCopied(true); setTimeout(() => setCopied(false), 1800); } };
  const rewrite = async (instruction: string) => {
    const r = await api<{ post: LinkedInPost; costUsd?: number }>(`/api/projects/${projectId}/regenerate`, "POST", { section: "linkedin", variant: post.style, instruction });
    onChange(r.post);
    return { costUsd: r.costUsd };
  };

  function openSchedule() {
    if (!clock) return;
    const start = post.status === "scheduled" && post.scheduled_at ? new Date(post.scheduled_at) : suggestSlot({ now: clock.now, tz: clock.tz, others: timed.map((t) => t.at) });
    setWhen(toLocalInput(start, clock.tz)); setNote(null); setDialog("schedule");
  }
  function toggle(item: MediaItem) {
    const isVideo = item.file.endsWith(".mp4");
    const has = attachments.includes(item.file);
    // A LinkedIn post carries one kind of media: a video, or up to 9 images. Choosing one kind clears the other.
    if (has) return setAttachments(attachments.filter((f) => f !== item.file));
    if (isVideo) return setAttachments([item.file]);
    const images = attachments.filter((f) => f.endsWith(".png"));
    if (images.length >= 9) return setNote({ ok: false, message: "A post can have up to 9 images." });
    setAttachments([...images, item.file]);
  }

  const mediaLabel = attachments.length ? (attachments.some((f) => f.endsWith(".mp4")) ? "1 video" : `${attachments.length} image${attachments.length === 1 ? "" : "s"}`) : "none";
  const usable = media.filter((m) => !m.file.endsWith(".gif"));

  return (
    <article id={`post-${post.style}`} className={`${card} scroll-mt-24 space-y-4`} aria-labelledby={`post-${post.style}-h`}>
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <div className="min-w-0">
          <h3 id={`post-${post.style}-h`} className="text-2xl">{TITLE[post.style]}</h3>
          <p className={hint}>{BLURB[post.style]}</p>
        </div>
        <span className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${CHIP[post.status].cls}`}>{CHIP[post.status].text}</span>
      </header>

      {post.status === "scheduled" && post.scheduled_at && (
        <p className="rounded-xl border border-line bg-surface2 px-4 py-2.5 text-sm"><strong className="font-semibold">Scheduled for {when1(post.scheduled_at)}</strong>{clock && <span className="text-muted"> ({relativeTo(new Date(post.scheduled_at), clock.now)}, {post.timezone ?? clock.tz})</span>}. It posts itself {lateText()}. Unschedule it to edit.</p>
      )}
      {post.status === "published" && (
        <p className="rounded-xl border border-line bg-surface2 px-4 py-2.5 text-sm">
          <strong className="font-semibold text-success">Published{post.published_at && clock ? ` ${formatWhen(new Date(post.published_at), clock.tz, true)}` : ""}.</strong>{" "}
          {post.post_url && <a href={post.post_url} target="_blank" rel="noreferrer" className="font-medium">View the post on LinkedIn</a>}
        </p>
      )}
      {(post.status === "failed" || post.status === "needs_reconnect") && post.error && <ErrorNote problem={{ message: post.error, code: post.error_code === "LINKEDIN_NOT_CONNECTED" ? "LINKEDIN_NOT_CONNECTED" : post.status === "needs_reconnect" ? "LINKEDIN_RECONNECT" : post.error_code ?? undefined }} />}

      <div className="space-y-1.5">
        <label className={label} htmlFor={`text-${post.style}`}>Post text</label>
        <textarea id={`text-${post.style}`} rows={post.style === "short" ? 5 : 10} disabled={!editable || busy} value={text} onChange={(e) => setText(e.target.value)} />
        <p className={hint}>{text.length} of 3000 characters · media: {mediaLabel}</p>
      </div>

      {usable.length > 0 && (
        <details className="rounded-xl border border-line px-4 py-2.5">
          <summary className="cursor-pointer list-none text-sm font-medium marker:hidden [&::-webkit-details-marker]:hidden">Media for this post ({mediaLabel})</summary>
          <div className="space-y-3 pt-3">
            <p className={hint}>A video, or up to 9 images. Choosing one kind replaces the other.</p>
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {usable.map((m) => {
                const on = attachments.includes(m.file);
                return (
                  <li key={m.file}>
                    <label className={`block cursor-pointer space-y-1.5 rounded-xl border p-2 text-xs transition ${on ? "border-primary bg-surface2" : "border-line"} ${!editable ? "opacity-70" : ""}`}>
                      {m.file.endsWith(".mp4")
                        ? <video src={m.url} muted preload="metadata" className="aspect-[16/10] w-full rounded-lg bg-bg object-cover" />
                        : m.url ? <img src={m.url} alt="" className="aspect-[16/10] w-full rounded-lg border border-line object-cover object-top" /> : <span className="block aspect-[16/10] rounded-lg bg-bg" />}
                      <span className="flex items-start gap-2"><input type="checkbox" className="mt-0.5" checked={on} disabled={!editable || busy} onChange={() => toggle(m)} /><span className="min-w-0 break-words">{m.caption}</span></span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </div>
        </details>
      )}

      {note && (note.ok ? <p role="status" className="text-sm text-success">{note.message}</p> : <ErrorNote problem={note} />)}
      {warnings.length > 0 && <p role="status" className="text-sm text-goldink">Heads up: this is less than 24 hours from the {warnings.map((w) => w.style).join(" and ")} post. Spacing posts out usually gets them seen more.</p>}

      <div className="flex flex-wrap items-center gap-3">
        {editable && dirty && <button type="button" className={btnSecondary} disabled={busy} onClick={save}>Save changes</button>}
        {sendable && (
          <button type="button" className={btnPrimary} disabled={off} title={publishTitle} onClick={() => { setNote(null); setDialog("publish"); }}>
            {post.status === "failed" || post.status === "needs_reconnect" ? "Retry now" : "Publish now"}
          </button>
        )}
        {sendable && <button type="button" className={btnSecondary} disabled={off} title={publishTitle} onClick={openSchedule}>{post.status === "scheduled" ? "Reschedule…" : "Schedule…"}</button>}
        {!readOnly && post.status === "scheduled" && <button type="button" className={btnQuiet} disabled={busy} onClick={unschedule}>Unschedule</button>}
        <button type="button" className={btnSecondary} onClick={copy} aria-live="polite">{copied ? "Copied" : "Copy text"}</button>
        {post.status === "needs_reconnect" && <a href="/api/linkedin/connect" className={btnQuiet}>Reconnect LinkedIn</a>}
        {editable && post.status === "draft" && <button type="button" className={btnQuiet} disabled={busy || !approved} title={publishTitle} onClick={test}>Test without posting</button>}
        {!readOnly && post.status === "draft" && <Link className={btnQuiet} href="/settings#linkedin">LinkedIn settings</Link>}
      </div>
      {!readOnly && sendable && !blocked && needsConnect && (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-[var(--line-strong)] bg-surface2 px-4 py-2.5 text-sm">
          <span>{connection === "expired" ? "Your LinkedIn connection has expired." : "LinkedIn isn't connected yet."}</span>
          <a href="/api/linkedin/connect" className={btnQuiet}>{connection === "expired" ? "Reconnect LinkedIn to publish" : "Connect LinkedIn to publish"}</a>
        </p>
      )}
      {!readOnly && !blocked && post.status !== "publishing" && (
        <details ref={menuRef} className="group w-fit">
          <summary className="cursor-pointer list-none text-sm font-medium text-muted marker:hidden hover:text-primary [&::-webkit-details-marker]:hidden" aria-label={`More actions for the ${TITLE[post.style].toLowerCase()} post`}>More actions ▾</summary>
          <div className="mt-2 flex flex-col items-start gap-2 rounded-xl border border-line bg-surface2 p-3">
            {post.status === "published"
              ? <button type="button" className={btnQuiet} disabled={busy} onClick={() => { menuRef.current?.removeAttribute("open"); setNote(null); setDialog("mark_unpublished"); }}>Mark as not published…</button>
              : <button type="button" className={btnQuiet} disabled={busy} onClick={() => { menuRef.current?.removeAttribute("open"); setNote(null); setLink(""); setDialog("mark_published"); }}>Mark as already published…</button>}
            <p className="max-w-xs text-xs text-muted">{post.status === "published" ? "Fixes a mistake. It does not delete anything on LinkedIn." : "For a post that is already on LinkedIn. Nothing is posted."}</p>
          </div>
        </details>
      )}
      {!readOnly && !approved && !blocked && post.status !== "published" && <p className={hint}>Approve the draft (top right) to unlock publishing and scheduling.</p>}
      {!readOnly && blocked && <p className={hint}>{blocked}</p>}

      {!readOnly && (
        <RewriteBox noun={`${TITLE[post.style].toLowerCase()} post`} cost={formatUsd(estimateVariantRegenUsd(model, "linkedin", reportChars))} run={rewrite} disabled={!editable || dirty}
          disabledReason={blocked ? "Rewriting needs the database update first." : dirty ? "Save your changes before rewriting." : post.status === "scheduled" ? "Unschedule this post to rewrite it." : "A published post can't be rewritten."} />
      )}

      <ConfirmDialog open={dialog === "publish"} title="Publish to LinkedIn?" subtitle="This posts publicly to your feed and cannot be undone from here." confirmLabel="Yes, publish now" confirmDisabled={needsConnect} busy={busy} onConfirm={publish} onCancel={() => setDialog(null)}>
        {needsConnect && (
          <p role="alert" className="space-y-2 rounded-xl border border-[var(--line-strong)] bg-surface2 px-4 py-3 text-sm">
            <span className="block">{connection === "expired" ? "Your LinkedIn connection has expired, so this can't be posted yet." : "LinkedIn isn't connected yet, so this can't be posted yet."} Your draft is safe.</span>
            <a href="/api/linkedin/connect" className={btnPrimary}>{connection === "expired" ? "Reconnect LinkedIn" : "Connect LinkedIn"}</a>
          </p>
        )}
        <Preview text={text} media={mediaLabel} style={TITLE[post.style]} />
        {note && !note.ok && <ErrorNote problem={note} />}
      </ConfirmDialog>

      <ConfirmDialog open={dialog === "mark_published"} title="Mark as already published?" subtitle="Nothing is posted. This only records that this version is already on LinkedIn, so it won't be offered for posting again." confirmLabel="Yes, mark as published" busy={busy} onConfirm={markPublished} onCancel={() => setDialog(null)}>
        <Preview text={text} media={mediaLabel} style={TITLE[post.style]} />
        <div className="space-y-1.5">
          <label className={label} htmlFor={`link-${post.style}`}>Link to the LinkedIn post (optional)</label>
          <input id={`link-${post.style}`} type="url" inputMode="url" placeholder="https://www.linkedin.com/feed/update/urn:li:share:…" value={link} onChange={(e) => setLink(e.target.value)} className="w-full" />
          <p className={hint}>With the link, the card shows a "View the post" button and the real posting time. Leave it empty if you don't have it.</p>
        </div>
        {note && !note.ok && <ErrorNote problem={note} />}
      </ConfirmDialog>

      <ConfirmDialog open={dialog === "mark_unpublished"} title="Mark as not published?" subtitle="Nothing is deleted on LinkedIn. This only changes what Shipnote shows, and makes this version a draft again." confirmLabel="Yes, mark as not published" busy={busy} onConfirm={markNotPublished} onCancel={() => setDialog(null)}>
        <Preview text={text} media={mediaLabel} style={TITLE[post.style]} />
        {post.post_url && <p className={hint}>Shipnote will forget this link: <a href={post.post_url} target="_blank" rel="noreferrer" className="break-all">{post.post_url}</a></p>}
        {note && !note.ok && <ErrorNote problem={note} />}
      </ConfirmDialog>

      <ConfirmDialog open={dialog === "schedule"} title="Schedule this post?" subtitle={`It will be posted publicly, by itself, at the time you choose. You can unschedule it before then.`} confirmLabel="Yes, schedule it" confirmDisabled={!!problem} busy={busy} onConfirm={schedule} onCancel={() => setDialog(null)}>
        <div className="space-y-2">
          <label className={label} htmlFor={`when-${post.style}`}>Date and time</label>
          <input id={`when-${post.style}`} type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} className="w-full" />
          <p className={hint}>Your timezone: {clock?.tz ?? "…"}. Scheduled posts are checked {cadenceText()}, so it goes out {lateText()}. {chosen && !problem && clock ? `That is ${relativeTo(chosen, clock.now)}.` : ""}</p>
          {when && problem && <p role="alert" className="text-sm text-danger">{problem}</p>}
          {liveWarnings.length > 0 && (
            <p role="status" className="rounded-xl border border-[var(--line-strong)] bg-surface2 px-3 py-2 text-sm text-goldink">
              Less than 24 hours from your {liveWarnings.map((w) => `${w.style} post (${w.kind}, ${w.hours} h apart)`).join(" and ")}. You can still schedule it, but spacing posts out usually works better.
            </p>
          )}
          {clock && <button type="button" className={btnQuiet} onClick={() => setWhen(toLocalInput(suggestSlot({ now: clock.now, tz: clock.tz, others: timed.map((t) => t.at) }), clock.tz))}>Suggest a time</button>}
        </div>
        <Preview text={text} media={mediaLabel} style={TITLE[post.style]} />
        {note && !note.ok && <ErrorNote problem={note} />}
      </ConfirmDialog>
    </article>
  );
}

function Preview({ text, media, style }: { text: string; media: string; style: string }) {
  return (
    <div className="space-y-2">
      <pre className="max-h-56 overflow-y-auto whitespace-pre-wrap rounded-xl border border-line bg-bg p-4 font-sans text-sm text-text">{text}</pre>
      <p className={hint}>{style} post · media: {media}</p>
    </div>
  );
}
