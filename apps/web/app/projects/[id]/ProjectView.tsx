"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { CVEntrySchema, LINKEDIN_STYLES, estimateRegenUsd, formatUsd, normalizePortfolio, type Briefing, type Capture, type CVEntry, type LinkedInDraft, type LinkedInPost } from "@shipnote/shared";
import ErrorNote from "@/components/ErrorNote";
import PortfolioTab from "@/components/PortfolioTab";
import CvTab from "@/components/CvTab";
import PostCard, { type MediaItem } from "@/components/posts/PostCard";
import PastPostNotice from "@/components/posts/PastPostNotice";
import PostPlan from "@/components/posts/PostPlan";
import { api, problemOf } from "@/lib/clientApi";
import { draftPosts } from "@/lib/draftPosts";
import type { ConnectionState } from "@/lib/posts";
import { useClock } from "@/lib/useClock";
import { btnPrimary, btnQuiet, btnSecondary, card, eyebrow, hint, label } from "@/lib/ui";

export interface ProjectRow {
  id: string; name: string; status: "draft" | "approved" | "published"; briefing: Briefing; briefing_md: string; capture: Capture;
  linkedin: LinkedInDraft; portfolio: unknown; cv_entry: Omit<CVEntry, "alternatives"> & { alternatives?: CVEntry["alternatives"] };
  linkedin_post_url: string | null; portfolio_published?: Record<string, string> | null;
}
const TABS = ["Briefing", "Media", "LinkedIn", "Post plan", "Portfolio", "CV"] as const;
type Tab = (typeof TABS)[number];

const statusChip: Record<ProjectRow["status"], string> = { draft: "border-line text-muted", approved: "border-primary text-primary", published: "border-success text-success" };

export default function ProjectView({ project, urls, model, reportChars, readOnly = false, posts: initialPosts, pastPost = null, postsProblem = null, portfolioMode = "export", linkedinState = "unknown", cvState = { hasMasterCv: true, inCv: false } }: {
  project: ProjectRow; urls: Record<string, string>; model: string; reportChars: number; readOnly?: boolean;
  /** One row per LinkedIn variant. null when the database update (migration 0004) has not been applied yet. */
  posts: LinkedInPost[] | null;
  /** A link from an older version of Shipnote that could not be matched to one variant with confidence. */
  pastPost?: { url: string } | null; postsProblem?: "migration" | "error" | null; portfolioMode?: "export" | "supabase";
  /** Is LinkedIn connected? Drives the "Connect LinkedIn to publish" prompt; the buttons are shown either way. */
  linkedinState?: ConnectionState;
  /** Is there a master CV to add this project to, and is the project already on it? */
  cvState?: { hasMasterCv: boolean; inCv: boolean };
}) {
  const [p, setP] = useState(project);
  const [posts, setPosts] = useState(initialPosts);
  const [portfolio, setPortfolio] = useState(() => normalizePortfolio(project.portfolio));
  const [cv, setCv] = useState(() => CVEntrySchema.parse(project.cv_entry));
  const [published, setPublished] = useState<Record<string, string>>(project.portfolio_published ?? {});
  const [pastDismissed, setPastDismissed] = useState(false);
  const [tab, setTab] = useState<Tab>("Briefing");
  const [msg, setMsg] = useState<{ kind: "ok" | "err" | "busy"; text: string; code?: string } | null>(null);
  const [instr, setInstr] = useState("");
  const [lastCost, setLastCost] = useState<number | null>(null);
  const reduce = useReducedMotion();
  const clock = useClock();

  const run = async (fn: () => Promise<void>, ok = "Done.") => {
    setMsg({ kind: "busy", text: "Working…" });
    try { await fn(); setMsg({ kind: "ok", text: ok }); } catch (e) { const pr = problemOf(e); setMsg({ kind: "err", text: pr.message, code: pr.code }); }
  };
  const approve = () => run(async () => { await api(`/api/projects/${p.id}`, "PATCH", { status: "approved" }); setP((cur) => ({ ...cur, status: "approved" })); }, "Approved. You can publish or schedule now.");
  const saveBriefing = () => run(async () => { await api(`/api/projects/${p.id}`, "PATCH", { briefing: p.briefing }); }, "Saved.");
  const regenBriefing = () => run(async () => {
    const { costUsd, briefing } = await api<{ briefing: Briefing; costUsd?: number }>(`/api/projects/${p.id}/regenerate`, "POST", { section: "briefing", instruction: instr });
    setP((cur) => ({ ...cur, briefing })); setLastCost(costUsd ?? null); setInstr("");
  }, "Regenerated.");

  const ro = readOnly;
  const approved = p.status !== "draft";
  const media: MediaItem[] = useMemo(() => [
    ...p.capture.screenshots.map((s) => ({ file: s.file, caption: s.caption, url: urls[s.file] })),
    ...(p.capture.video ? [{ file: p.capture.video, caption: "Walkthrough video", url: urls[p.capture.video] }] : []),
    ...(p.capture.gif ? [{ file: p.capture.gif, caption: "GIF preview", url: urls[p.capture.gif] }] : []),
  ], [p.capture, urls]);
  const ordered = useMemo(() => (posts ?? []).slice().sort((a, b) => LINKEDIN_STYLES.indexOf(a.style) - LINKEDIN_STYLES.indexOf(b.style)), [posts]);
  const update = (row: LinkedInPost) => {
    const next = (posts ?? []).map((x) => (x.id === row.id ? row : x));
    setPosts(next);
    // the project is "published" while any variant is, as the server decides too
    const published = next.filter((x) => x.status === "published");
    if (published.length) setP((cur) => ({ ...cur, status: cur.status === "draft" ? cur.status : "published", linkedin_post_url: row.status === "published" && row.post_url ? row.post_url : cur.linkedin_post_url }));
    else setP((cur) => (cur.status === "published" ? { ...cur, status: "approved" } : cur));
  };
  const openPost = (style: string) => {
    setTab("LinkedIn");
    setTimeout(() => document.getElementById(`post-${style}`)?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" }), 300);
  };

  return (
    <div className="space-y-8">
      {ro && <p className="rounded-xl border border-line bg-surface2 px-4 py-3 text-sm text-muted">This is a read-only demo using the sample project. Sign in to run Shipnote on your own work.</p>}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <p className={eyebrow}>Project</p>
          <h1 className="text-4xl">{p.name} <span className={`ml-2 inline-block translate-y-[-4px] rounded-full border px-2.5 py-0.5 align-middle font-sans text-xs font-medium ${statusChip[p.status]}`}>{p.status}</span></h1>
        </div>
        {!ro && p.status === "draft" && <button className={btnPrimary} onClick={approve}>Approve draft</button>}
      </div>

      <div role="tablist" aria-label="Sections" className="-mx-4 flex gap-1 overflow-x-auto border-b border-line px-4 sm:mx-0 sm:px-0">
        {TABS.map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`relative whitespace-nowrap px-4 py-2.5 text-sm font-medium transition ${tab === t ? "text-text" : "text-muted hover:text-primary"}`}>
            {t}
            {tab === t && <motion.span layoutId="tab-underline" className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-gold" transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 500, damping: 40 }} />}
          </button>
        ))}
      </div>

      <div aria-live="polite" className="min-h-6 text-sm">
        {msg?.kind === "busy" && <p className="text-muted">{msg.text}</p>}
        {msg?.kind === "ok" && <p className="text-success">{msg.text}</p>}
        {msg?.kind === "err" && <ErrorNote problem={{ message: msg.text, code: msg.code }} />}
      </div>

      <AnimatePresence mode="wait">
        <motion.div key={tab} initial={reduce ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.22 }} className="space-y-6">
          {tab === "Briefing" && (
            <div className="space-y-6">
              {!ro && (
                <div className={`${card} space-y-3`}>
                  <label className={label} htmlFor="instr">Regenerate the briefing</label>
                  <div className="flex flex-col gap-3 sm:flex-row">
                    <input id="instr" className="flex-1" placeholder='e.g. "shorter" or "more technical"' value={instr} onChange={(e) => setInstr(e.target.value)} />
                    <button disabled={!instr} className={btnSecondary} onClick={regenBriefing}>Regenerate</button>
                  </div>
                  <p className={hint}>
                    Only the briefing is regenerated, on your own Anthropic key: up to about {formatUsd(estimateRegenUsd(model, "briefing", reportChars))}.
                    {lastCost !== null && <> Last one cost {formatUsd(lastCost)}.</>}
                  </p>
                </div>
              )}
              <div className={`${card} space-y-3`}>
                <label className={label} htmlFor="built">What I built</label>
                <textarea id="built" disabled={ro} rows={6} value={p.briefing.whatIBuilt} onChange={(e) => setP({ ...p, briefing: { ...p.briefing, whatIBuilt: e.target.value } })} />
                {!ro && <button className={btnSecondary} onClick={saveBriefing}>Save</button>}
              </div>
              <div className={`${card} space-y-4`}>
                <h2 className="text-2xl">Key decisions</h2>
                <ul className="space-y-3">{p.briefing.keyDecisions.map((d, i) => <li key={i}><span className="font-medium">{d.decision}.</span> <span className="text-muted">{d.why}</span></li>)}</ul>
              </div>
              <div className={`${card} space-y-4`}>
                <h2 className="text-2xl">Interview questions</h2>
                <div className="divide-y divide-[var(--line)]">
                  {p.briefing.interviewQuestions.map((q, i) => (
                    <details key={i} className="group py-3"><summary className="cursor-pointer list-none font-medium marker:hidden">{q.question}</summary><p className="mt-2 text-muted">{q.answer}</p></details>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === "Media" && (
            <div className="space-y-4">
              <p className={hint}>Everything captured for this project. Choose which media goes on each LinkedIn post on that post's own card.</p>
              {p.capture.notes.map((n, i) => <p key={i} className="text-sm text-goldink">{n}</p>)}
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {media.map((m) => (
                  <figure key={m.file} className={`${card} !p-3 space-y-3`}>
                    {m.file.endsWith(".mp4") ? <video src={m.url} controls className="w-full rounded-lg" /> : <img src={m.url} alt={m.caption} className="w-full rounded-lg border border-line" />}
                    <figcaption className="text-sm">{m.caption}</figcaption>
                  </figure>
                ))}
              </div>
            </div>
          )}

          {tab === "LinkedIn" && (
            <div className="space-y-6">
              <p className={hint}>Three posts, each its own card. Publish or schedule any of them on its own: the others stay exactly as they are.</p>
              {!ro && posts === null && (
                <div role="alert" className={`${card} space-y-3 !border-[var(--line-strong)]`}>
                  <h2 className="text-2xl">{postsProblem === "error" ? "Posts could not be loaded" : "Database update needed"}</h2>
                  {postsProblem === "error"
                    ? <p className="text-muted">Reload the page. If it keeps happening, check that SUPABASE_SERVICE_ROLE_KEY is set on the server. Your drafts are safe.</p>
                    : (
                      <>
                        <p className="text-muted">Publishing and scheduling each variant needs one update to your database. Your drafts are safe and shown below; the buttons switch on as soon as it is done.</p>
                        <ol className="list-decimal space-y-1 pl-5 text-sm text-muted">
                          <li>Open your Supabase project, then <strong className="font-semibold text-text">SQL Editor</strong>.</li>
                          <li>Paste the contents of <code className="break-all">supabase/migrations/0004_post_variants.sql</code> and press <strong className="font-semibold text-text">Run</strong> (safe to run twice).</li>
                          <li>Reload this page.</li>
                        </ol>
                      </>
                    )}
                </div>
              )}
              {!ro && posts !== null && pastPost && !pastDismissed && !posts.some((x) => x.post_url === pastPost.url) && (
                <PastPostNotice projectId={p.id} url={pastPost.url} posts={ordered} onMarked={update} onDismissed={() => setPastDismissed(true)} />
              )}
              {!ro && posts !== null && (linkedinState === "not_connected" || linkedinState === "expired") && (
                <div className={`${card} flex flex-wrap items-center justify-between gap-3`}>
                  <div><h2 className="text-xl">{linkedinState === "expired" ? "Reconnect LinkedIn to publish" : "Connect LinkedIn to publish"}</h2><p className={hint}>{linkedinState === "expired" ? "Your LinkedIn access has expired." : "Shipnote needs your permission to post for you."} You can edit and schedule posts meanwhile; publishing waits for the connection.</p></div>
                  <a href="/api/linkedin/connect" className={btnPrimary}>{linkedinState === "expired" ? "Reconnect LinkedIn" : "Connect LinkedIn"}</a>
                </div>
              )}
              {(posts === null ? draftPosts(p.id, p.linkedin) : ordered).map((post, _i, all) => (
                <PostCard key={post.id} projectId={p.id} post={post} others={all.filter((x) => x.id !== post.id)} media={media} clock={clock} approved={approved} readOnly={ro} model={model} reportChars={reportChars} onChange={update}
                  connection={linkedinState} blocked={posts === null && !ro ? (postsProblem === "error" ? "Posts could not be loaded. Reload the page." : "Database update needed: run supabase/migrations/0004_post_variants.sql, then reload.") : undefined} />
              ))}
              {!ro && <div className="flex flex-wrap gap-4"><Link className={btnQuiet} href="/settings#linkedin">Connect or reconnect LinkedIn</Link><button type="button" className={btnQuiet} onClick={() => setTab("Post plan")}>See the post plan</button></div>}
            </div>
          )}

          {tab === "Post plan" && (posts === null
            ? <p className={hint}>The post plan appears once the database update (migration 0004) has been applied.</p>
            : <PostPlan posts={ordered} clock={clock} onOpen={openPost} readOnly={ro} />)}

          {tab === "Portfolio" && (
            <PortfolioTab projectId={p.id} draft={portfolio} onChange={setPortfolio} published={published} onPublished={setPublished} mode={portfolioMode} readOnly={ro} model={model} reportChars={reportChars} clock={clock}
              images={p.capture.screenshots.map((s) => ({ file: s.file, caption: s.caption, url: urls[s.file] }))} />
          )}

          {tab === "CV" && <CvTab projectId={p.id} entry={cv} onChange={setCv} readOnly={ro} model={model} reportChars={reportChars} hasMasterCv={cvState.hasMasterCv} initiallyInCv={cvState.inCv} />}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
