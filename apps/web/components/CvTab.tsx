"use client";
import { useState } from "react";
import Link from "next/link";
import { CV_SET_GUIDE, estimateVariantRegenUsd, formatUsd, type CVEntry, type CVSetStyle } from "@shipnote/shared";
import ErrorNote from "@/components/ErrorNote";
import RewriteBox from "@/components/RewriteBox";
import { api, problemOf } from "@/lib/clientApi";
import { btnPrimary, btnQuiet, btnSecondary, card, hint, label } from "@/lib/ui";

const NAME: Record<CVSetStyle, string> = { balanced: "Balanced", technical: "Technical", concise: "Concise" };
const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * Alternative bullet sets for this project. Use one as it is, or add single bullets from any set; what is in
 * "Your CV bullets" is exactly what goes on the master CV.
 */
export default function CvTab({ projectId, entry, onChange, readOnly, model, reportChars, hasMasterCv = true, initiallyInCv = false }: {
  projectId: string; entry: CVEntry; onChange: (e: CVEntry) => void; readOnly: boolean; model: string; reportChars: number;
  /** Has the person uploaded and confirmed a master CV? Adding needs one. */
  hasMasterCv?: boolean; initiallyInCv?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; message: string; code?: string } | null>(null);
  const [dirty, setDirty] = useState(false);
  const [inCv, setInCv] = useState(initiallyInCv);

  const setBullets = (bullets: string[]) => { onChange({ ...entry, bullets }); setDirty(true); };
  const save = async () => {
    setBusy(true); setNote(null);
    try {
      const bullets = entry.bullets.map((b) => b.trim()).filter(Boolean);
      if (!bullets.length) throw new Error("Keep at least one bullet.");
      await api(`/api/projects/${projectId}`, "PATCH", { cv_entry: { ...entry, bullets } });
      onChange({ ...entry, bullets }); setDirty(false); setNote({ ok: true, message: "Saved." });
    } catch (e) { setNote({ ok: false, ...problemOf(e) }); } finally { setBusy(false); }
  };
  /** Saves any unsaved bullet edits, then adds the project to the master CV in the database, and reads the result back. */
  const addToCv = async (action: "add" | "remove") => {
    setBusy(true); setNote(null);
    try {
      if (dirty) await save();
      const r = await api<{ inCv: boolean }>("/api/cv/projects", "POST", { projectId, action });
      setInCv(r.inCv);
      setNote({ ok: true, message: r.inCv ? "Added to your CV. It is saved." : "Removed from your CV." });
    } catch (e) { setNote({ ok: false, ...problemOf(e) }); } finally { setBusy(false); }
  };
  const rewrite = (style: CVSetStyle) => async (instruction: string) => {
    const r = await api<{ cv_entry: CVEntry; costUsd?: number }>(`/api/projects/${projectId}/regenerate`, "POST", { section: "cv_entry", variant: style, instruction });
    onChange(r.cv_entry); setDirty(false);
    return { costUsd: r.costUsd };
  };

  return (
    <div className="space-y-6">
      {entry.alternatives.length > 0 ? (
        <>
          <p className={hint}>Three ways to write this project up. Use a whole set, or add single bullets from any of them.</p>
          <div className="grid gap-5 lg:grid-cols-3">
            {entry.alternatives.map((set) => {
              const inUse = sameList(set.bullets, entry.bullets);
              return (
                <section key={set.style} aria-labelledby={`cv-${set.style}`} className={`${card} flex flex-col gap-4 ${inUse ? "!border-[var(--line-strong)]" : ""}`}>
                  <header className="space-y-1">
                    <div className="flex items-center justify-between gap-2"><h3 id={`cv-${set.style}`} className="text-2xl">{NAME[set.style]}</h3>{inUse && <span className="rounded-full border border-success px-2.5 py-0.5 text-xs font-medium text-success">in use</span>}</div>
                    <p className={hint}>{CV_SET_GUIDE[set.style]}</p>
                  </header>
                  <ul className="space-y-3">
                    {set.bullets.map((b, i) => {
                      const has = entry.bullets.includes(b);
                      return (
                        <li key={i} className="flex gap-3 text-[0.95rem]">
                          <span className="flex-1 break-words">{b}</span>
                          {!readOnly && <button type="button" className={`${btnQuiet} shrink-0 self-start disabled:no-underline disabled:opacity-50`} disabled={has} onClick={() => setBullets([...entry.bullets, b])} aria-label={`Add bullet: ${b}`}>{has ? "Added" : "Add"}</button>}
                        </li>
                      );
                    })}
                  </ul>
                  {!readOnly && (
                    <div className="mt-auto space-y-3">
                      <button type="button" className={btnSecondary} disabled={inUse || busy} onClick={() => setBullets(set.bullets)}>Use this set</button>
                      <RewriteBox noun={`${set.style} set`} cost={formatUsd(estimateVariantRegenUsd(model, "cv_set", reportChars))} run={rewrite(set.style)} disabled={dirty} disabledReason="Save your changes before rewriting." />
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        </>
      ) : (
        <p className={hint}>This project was written before alternative bullet sets existed. Run Shipnote on it again to get three sets to choose from.</p>
      )}

      <section className={`${card} space-y-4`} aria-labelledby="cv-final">
        <h3 id="cv-final" className="text-2xl">Your CV bullets</h3>
        <div className="space-y-1.5">
          <label className={label} htmlFor="cv-b">One per line. This is exactly what goes on your CV.</label>
          <textarea id="cv-b" disabled={readOnly} rows={7} value={entry.bullets.join("\n")} onChange={(e) => setBullets(e.target.value.split("\n"))} />
        </div>
        {note && (note.ok ? <p role="status" className="text-sm text-success">{note.message}</p> : <ErrorNote problem={note} />)}
        {!readOnly && (
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className={btnSecondary} disabled={busy || !dirty} onClick={() => void save()}>Save bullets</button>
            {!inCv
              ? <button type="button" className={btnPrimary} disabled={busy || !hasMasterCv} title={hasMasterCv ? "" : "Upload your CV first"} onClick={() => void addToCv("add")}>Add to my CV</button>
              : <button type="button" className={btnSecondary} disabled={busy} onClick={() => void addToCv("remove")}>Remove from my CV</button>}
            {dirty && <span className={hint}>Your unsaved edits are saved when you add it.</span>}
          </div>
        )}
        {!readOnly && !hasMasterCv && <p className={hint}>Adding needs your master CV. <Link className={btnQuiet} href="/cv">Upload your CV first</Link>, then come back.</p>}
      </section>

      {!readOnly && inCv && (
        <section className={`${card} space-y-3 !border-[var(--line-strong)]`} aria-labelledby="cv-added" role="status">
          <div className="flex flex-wrap items-center justify-between gap-2"><h3 id="cv-added" className="text-2xl">Added to your CV</h3><span className="rounded-full border border-success px-2.5 py-0.5 text-xs font-medium text-success">saved</span></div>
          <p className={hint}>This is the entry that goes in the Projects section of your CV.</p>
          <div className="rounded-xl border border-line bg-bg p-4 text-[0.92rem]">
            <p className="font-semibold">{entry.name}{entry.role ? `, ${entry.role}` : ""}</p>
            <ul className="ml-5 list-disc">{entry.bullets.map((b, i) => <li key={i}>{b}</li>)}</ul>
            {entry.tech.length > 0 && <p className="text-muted">Tech: {entry.tech.join(", ")}</p>}
          </div>
          <div className="flex flex-wrap gap-4"><Link className={btnQuiet} href="/cv">See it in your CV preview and download the PDF</Link></div>
        </section>
      )}
    </div>
  );
}
