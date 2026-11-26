"use client";
import { useState } from "react";
import type { LinkedInPost } from "@shipnote/shared";
import ErrorNote from "@/components/ErrorNote";
import ConfirmDialog from "@/components/posts/ConfirmDialog";
import { api, problemOf } from "@/lib/clientApi";
import { btnQuiet, btnSecondary, card, hint } from "@/lib/ui";

const TITLE = { story: "Story", technical: "Technical", short: "Short" } as const;

/**
 * A project that was posted by an older version of Shipnote has a link but no record of WHICH version it was, and the
 * posted text could not be matched to one with confidence. Never guessed: the person says which one it was.
 */
export default function PastPostNotice({ projectId, url, posts, onMarked, onDismissed }: {
  projectId: string; url: string; posts: LinkedInPost[]; onMarked: (p: LinkedInPost) => void; onDismissed: () => void;
}) {
  const [pick, setPick] = useState<LinkedInPost | "none" | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<{ message: string; code?: string } | null>(null);
  const run = async (fn: () => Promise<void>) => { setBusy(true); setErr(null); try { await fn(); setPick(null); } catch (e) { setErr(problemOf(e)); } finally { setBusy(false); } };
  const confirm = () => run(async () => {
    if (pick === "none") { await api(`/api/projects/${projectId}/past-post`, "POST", { action: "dismiss", confirm: true }); onDismissed(); return; }
    if (!pick) return;
    const r = await api<{ post: LinkedInPost }>(`/api/projects/${projectId}/posts/${pick.style}`, "POST", { action: "mark_published", confirm: true, link: url });
    onMarked(r.post);
  });
  return (
    <section role="region" aria-labelledby="past-post-h" className={`${card} space-y-4 !border-[var(--line-strong)]`}>
      <div className="space-y-1">
        <h2 id="past-post-h" className="text-2xl">We found a past post for this project. Which version did you publish?</h2>
        <p className="text-muted">This project was posted to LinkedIn before Shipnote kept each version separately, and the text could not be matched to one version with confidence, so nothing is marked yet. <a href={url} target="_blank" rel="noreferrer" className="font-medium">View that post on LinkedIn</a>. Choosing a version only records it: nothing is posted.</p>
      </div>
      <ul className="grid gap-3 md:grid-cols-3">
        {posts.map((p) => (
          <li key={p.id} className="flex flex-col gap-3 rounded-xl border border-line p-4">
            <p className="font-display text-lg">{TITLE[p.style]}</p>
            <p className="line-clamp-4 text-sm text-muted">{p.text}</p>
            <button type="button" className={`${btnSecondary} mt-auto`} disabled={busy || p.status === "published"} onClick={() => { setErr(null); setPick(p); }}>This is the one I published</button>
          </li>
        ))}
      </ul>
      <button type="button" className={btnQuiet} disabled={busy} onClick={() => { setErr(null); setPick("none"); }}>None of these</button>

      <ConfirmDialog
        open={!!pick}
        title={pick === "none" ? "None of these?" : pick ? `Mark ${TITLE[pick.style]} as published?` : ""}
        subtitle={pick === "none" ? "We will stop asking about this past post. Nothing is changed on LinkedIn." : "Nothing is posted. This only records that this version is the one already on LinkedIn."}
        confirmLabel={pick === "none" ? "Yes, none of these" : "Yes, mark as published"} busy={busy} onConfirm={confirm} onCancel={() => setPick(null)}>
        {pick && pick !== "none" && <pre className="max-h-56 overflow-y-auto whitespace-pre-wrap rounded-xl border border-line bg-bg p-4 font-sans text-sm text-text">{pick.text}</pre>}
        <p className={hint}>Linked post: <a href={url} target="_blank" rel="noreferrer" className="break-all">{url}</a></p>
        {err && <ErrorNote problem={err} />}
      </ConfirmDialog>
    </section>
  );
}
