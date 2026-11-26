"use client";
import { Fragment } from "react";
import type { LinkedInPost } from "@shipnote/shared";
import { MIN_GAP_MS, cadenceText, formatWhen, gapLabel, relativeTo } from "@/lib/schedule";
import { btnQuiet, card, eyebrow, hint } from "@/lib/ui";

const TITLE = { story: "Story", technical: "Technical", short: "Short" } as const;
const DOT: Record<LinkedInPost["status"], string> = {
  draft: "border-line bg-bg", scheduled: "border-primary bg-primary", publishing: "border-gold bg-gold", published: "border-success bg-success", failed: "border-danger bg-danger", needs_reconnect: "border-danger bg-danger",
};
const LABEL: Record<LinkedInPost["status"], string> = { draft: "Draft", scheduled: "Scheduled", publishing: "Publishing…", published: "Published", failed: "Failed", needs_reconnect: "Needs reconnect" };

const timeOf = (p: LinkedInPost): Date | null => {
  if (p.status === "published" && p.published_at) return new Date(p.published_at);
  if (p.scheduled_at && p.status !== "draft") return new Date(p.scheduled_at);
  return null;
};

/** All variants of the project on one timeline: what is published, what is scheduled and when, what is still unscheduled. */
export default function PostPlan({ posts, clock, onOpen, readOnly }: { posts: LinkedInPost[]; clock: { tz: string; now: Date } | null; onOpen: (style: LinkedInPost["style"]) => void; readOnly: boolean }) {
  const timed = posts.flatMap((p) => { const at = timeOf(p); return at ? [{ p, at }] : []; }).sort((a, b) => a.at.getTime() - b.at.getTime());
  const loose = posts.filter((p) => !timeOf(p));
  const count = (s: LinkedInPost["status"]) => posts.filter((p) => p.status === s).length;
  const summary = [count("published") && `${count("published")} published`, count("scheduled") && `${count("scheduled")} scheduled`, (count("failed") + count("needs_reconnect")) && `${count("failed") + count("needs_reconnect")} need attention`, loose.length && `${loose.length} unscheduled`].filter(Boolean).join(", ");

  return (
    <div className="space-y-5">
      <div className={`${card} space-y-1`}>
        <p className={eyebrow}>Post plan</p>
        <h2 className="text-2xl">{summary || "Nothing planned yet"}</h2>
        <p className={hint}>Each variant is its own post. Spacing them 3 or more days apart keeps your feed from repeating itself. Scheduled posts are checked {cadenceText()}{clock ? `; times are in ${clock.tz}` : ""}.</p>
      </div>

      {timed.length > 0 && (
        <ol className="relative ml-3 space-y-0 border-l border-[var(--line-strong)] pl-6">
          {timed.map(({ p, at }, i) => {
            const prev = timed[i - 1];
            const gap = prev ? at.getTime() - prev.at.getTime() : null;
            const tight = gap !== null && gap < MIN_GAP_MS;
            return (
              <Fragment key={p.id}>
                {gap !== null && (
                  <li aria-hidden={!tight} className={`py-3 text-xs ${tight ? "font-medium text-goldink" : "text-muted"}`}>
                    {gapLabel(gap)}{tight && " · less than 24 hours apart"}
                  </li>
                )}
                <li className="relative">
                  <span aria-hidden className={`absolute -left-[33px] top-5 h-3.5 w-3.5 rounded-full border-2 ${DOT[p.status]}`} />
                  <div className={`${card} space-y-1 !p-4`}>
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                      <h3 className="font-display text-xl">{TITLE[p.style]}</h3>
                      <span className="text-sm text-muted">{LABEL[p.status]}</span>
                    </div>
                    <p className="text-sm">{clock ? formatWhen(at, p.timezone ?? clock.tz, true) : "…"}{clock && <span className="text-muted"> · {relativeTo(at, clock.now)}</span>}</p>
                    {p.error && <p className="text-sm text-danger">{p.error}</p>}
                    <div className="flex flex-wrap gap-4 pt-1">
                      <button type="button" className={btnQuiet} onClick={() => onOpen(p.style)}>Open post</button>
                      {p.post_url && <a className={btnQuiet} href={p.post_url} target="_blank" rel="noreferrer">View on LinkedIn</a>}
                    </div>
                  </div>
                </li>
              </Fragment>
            );
          })}
        </ol>
      )}

      {loose.length > 0 && (
        <div className="space-y-3">
          <h3 className="font-display text-xl">Not scheduled</h3>
          <ul className="grid gap-3 sm:grid-cols-2">
            {loose.map((p) => (
              <li key={p.id} className={`${card} flex items-center justify-between gap-3 !p-4`}>
                <span><span className="font-display text-lg">{TITLE[p.style]}</span><span className="block text-sm text-muted">Draft</span></span>
                <button type="button" className={btnQuiet} onClick={() => onOpen(p.style)}>{readOnly ? "Open" : "Schedule…"}</button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
