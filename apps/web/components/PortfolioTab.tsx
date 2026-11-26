"use client";
import { useState } from "react";
import { estimateVariantRegenUsd, formatUsd, portfolioSlugFor, type PortfolioDraft, type PortfolioEntry, type PortfolioVersion } from "@shipnote/shared";
import ErrorNote from "@/components/ErrorNote";
import RewriteBox from "@/components/RewriteBox";
import ConfirmDialog from "@/components/posts/ConfirmDialog";
import { api, problemOf } from "@/lib/clientApi";
import { formatWhen } from "@/lib/schedule";
import { btnPrimary, btnSecondary, card, hint, label } from "@/lib/ui";

type Format = "mdx" | "json";
interface Result { version: PortfolioVersion; published: boolean; filename?: string; content?: string }

const META: Record<PortfolioVersion, { title: string; blurb: string }> = {
  short: { title: "Short", blurb: "For a card or an index: title, a sentence or two, a few highlights." },
  long: { title: "Long", blurb: "The full write-up: problem, solution and highlights." },
};

function download(r: Result) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([r.content ?? ""]));
  a.download = r.filename ?? "portfolio.txt";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/**
 * Short and long portfolio versions, kept side by side. Publish or export either one, or both. With a Supabase portfolio
 * target "publish" writes to your table (after the confirmation dialog); otherwise it downloads a file.
 */
export default function PortfolioTab({ projectId, draft, onChange, published, onPublished, mode, readOnly, model, reportChars, clock }: {
  projectId: string; draft: PortfolioDraft; onChange: (d: PortfolioDraft) => void; published: Record<string, string>; onPublished: (p: Record<string, string>) => void;
  mode: "export" | "supabase"; readOnly: boolean; model: string; reportChars: number; clock: { tz: string; now: Date } | null;
}) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; message: string; code?: string } | null>(null);
  const [pending, setPending] = useState<PortfolioVersion[] | null>(null);
  const [dirty, setDirty] = useState(false);

  const edit = (v: PortfolioVersion, patch: Partial<PortfolioEntry>) => { onChange({ ...draft, [v]: { ...draft[v], ...patch } }); setDirty(true); };
  const run = async (fn: () => Promise<void>) => { setBusy(true); setNote(null); try { await fn(); } catch (e) { setNote({ ok: false, ...problemOf(e) }); } finally { setBusy(false); } };
  const save = () => run(async () => { await api(`/api/projects/${projectId}`, "PATCH", { portfolio: draft }); setDirty(false); setNote({ ok: true, message: "Saved." }); });
  const send = (versions: PortfolioVersion[], format: Format) => run(async () => {
    if (dirty) { await api(`/api/projects/${projectId}`, "PATCH", { portfolio: draft }); setDirty(false); }
    const r = await api<{ mode: string; results: Result[]; published: Record<string, string> }>(`/api/projects/${projectId}/publish/portfolio`, "POST", { confirm: true, format, versions });
    r.results.filter((x) => !x.published).forEach((x, i) => setTimeout(() => download(x), i * 250));
    onPublished(r.published); setPending(null);
    setNote({ ok: true, message: r.mode === "supabase" ? `Published ${versions.join(" and ")} to your portfolio.` : `${versions.length === 1 ? "File" : "Files"} ready to download.` });
  });
  const rewrite = (v: PortfolioVersion) => async (instruction: string) => {
    const r = await api<{ portfolio: PortfolioDraft; costUsd?: number }>(`/api/projects/${projectId}/regenerate`, "POST", { section: "portfolio", variant: v, instruction });
    onChange(r.portfolio); setDirty(false);
    return { costUsd: r.costUsd };
  };

  const when = (v: PortfolioVersion) => (published[v] && clock ? formatWhen(new Date(published[v]), clock.tz, true) : null);
  const verb = mode === "supabase" ? "Published" : "Exported";

  return (
    <div className="space-y-6">
      <p className={hint}>Two versions were written together. Edit either, then {mode === "supabase" ? "publish" : "export"} one or both. {mode === "supabase" ? `The short version is saved as slug “${portfolioSlugFor(draft.long, "short")}” next to the long one.` : `The short file is named “${portfolioSlugFor(draft.long, "short")}”.`}</p>

      {(["short", "long"] as const).map((v) => {
        const e = draft[v];
        return (
          <section key={v} aria-labelledby={`pf-${v}-h`} className={`${card} space-y-4`}>
            <header className="flex flex-wrap items-start justify-between gap-2">
              <div><h3 id={`pf-${v}-h`} className="text-2xl">{META[v].title}</h3><p className={hint}>{META[v].blurb}</p></div>
              {when(v) && <span className="rounded-full border border-success px-2.5 py-0.5 text-xs font-medium text-success">{verb} {when(v)}</span>}
            </header>
            <div className="space-y-1.5"><label className={label} htmlFor={`pf-${v}-title`}>Title</label><input id={`pf-${v}-title`} disabled={readOnly} value={e.title} onChange={(x) => edit(v, { title: x.target.value })} /></div>
            <div className="space-y-1.5">
              <label className={label} htmlFor={`pf-${v}-summary`}>Summary</label>
              <textarea id={`pf-${v}-summary`} disabled={readOnly} rows={v === "short" ? 3 : 4} value={e.summary} onChange={(x) => edit(v, { summary: x.target.value })} />
              {v === "short" && <p className={e.summary.length > 240 ? "text-sm text-goldink" : hint}>{e.summary.length} characters (aim for 240 or fewer)</p>}
            </div>
            {v === "long" && (
              <>
                <div className="space-y-1.5"><label className={label} htmlFor="pf-long-problem">Problem</label><textarea id="pf-long-problem" disabled={readOnly} rows={3} value={e.problem} onChange={(x) => edit(v, { problem: x.target.value })} /></div>
                <div className="space-y-1.5"><label className={label} htmlFor="pf-long-solution">Solution</label><textarea id="pf-long-solution" disabled={readOnly} rows={3} value={e.solution} onChange={(x) => edit(v, { solution: x.target.value })} /></div>
              </>
            )}
            <div className="space-y-1.5"><label className={label} htmlFor={`pf-${v}-hl`}>Highlights (one per line)</label><textarea id={`pf-${v}-hl`} disabled={readOnly} rows={v === "short" ? 3 : 4} value={e.highlights.join("\n")} onChange={(x) => edit(v, { highlights: x.target.value.split("\n") })} /></div>
            {!readOnly && (
              <div className="flex flex-wrap items-center gap-3">
                {mode === "supabase"
                  ? <button type="button" className={btnPrimary} disabled={busy} onClick={() => setPending([v])}>Publish {v} version</button>
                  : <><button type="button" className={btnPrimary} disabled={busy} onClick={() => void send([v], "mdx")}>Download {v} MDX</button><button type="button" className={btnSecondary} disabled={busy} onClick={() => void send([v], "json")}>Download JSON</button></>}
              </div>
            )}
            {!readOnly && <RewriteBox noun={`${v} version`} cost={formatUsd(estimateVariantRegenUsd(model, v === "short" ? "portfolio_short" : "portfolio_long", reportChars))} run={rewrite(v)} disabled={dirty} disabledReason="Save your changes before rewriting." />}
          </section>
        );
      })}

      {note && (note.ok ? <p role="status" className="text-sm text-success">{note.message}</p> : <ErrorNote problem={note} />)}
      {!readOnly && (
        <div className="flex flex-wrap gap-3">
          {dirty && <button type="button" className={btnSecondary} disabled={busy} onClick={save}>Save changes</button>}
          {mode === "supabase"
            ? <button type="button" className={btnSecondary} disabled={busy} onClick={() => setPending(["short", "long"])}>Publish both</button>
            : <button type="button" className={btnSecondary} disabled={busy} onClick={() => void send(["short", "long"], "mdx")}>Download both (MDX)</button>}
        </div>
      )}

      <ConfirmDialog open={!!pending} title="Publish to your portfolio?" subtitle="This writes to the portfolio table you connected in Settings." confirmLabel={pending && pending.length > 1 ? "Yes, publish both" : "Yes, publish"} busy={busy} onConfirm={() => pending && void send(pending, "mdx")} onCancel={() => setPending(null)}>
        <div className="space-y-3">
          {pending?.map((v) => (
            <div key={v} className="rounded-xl border border-line bg-bg p-4 text-sm">
              <p className="font-medium">{META[v].title}: {draft[v].title}</p>
              <p className="mt-1 text-muted">{draft[v].summary}</p>
              <p className="mt-2 text-xs text-muted">Saved as slug “{portfolioSlugFor(draft[v], v)}”. Publishing again replaces that row.</p>
            </div>
          ))}
        </div>
        {note && !note.ok && <ErrorNote problem={note} />}
      </ConfirmDialog>
    </div>
  );
}
