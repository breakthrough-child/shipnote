"use client";
import { useMemo, useState } from "react";
import {
  PORTFOLIO_STATUSES, SEO_DESCRIPTION_MAX, SEO_TITLE_MAX, SHORT_DESCRIPTION_MAX, estimateVariantRegenUsd, formatUsd, isGenericAlt, portfolioPasteFields, portfolioSlugFor, portfolioToMarkdown,
  portfolioWarnings, type PortfolioDraft, type PortfolioEntry, type PortfolioVersion,
} from "@shipnote/shared";
import ErrorNote from "@/components/ErrorNote";
import RewriteBox from "@/components/RewriteBox";
import ConfirmDialog from "@/components/posts/ConfirmDialog";
import { api, copyText, problemOf } from "@/lib/clientApi";
import { formatWhen } from "@/lib/schedule";
import { btnPrimary, btnQuiet, btnSecondary, card, hint, label } from "@/lib/ui";

export interface CapturedImage { file: string; caption: string; url?: string }
interface SaveResult { version: PortfolioVersion; slug: string; saved: boolean; created?: boolean; uploaded?: number; skipped?: Array<{ file: string; reason: string }>; filename?: string; content?: string }

const VERSION_INFO: Record<PortfolioVersion, { title: string; blurb: string }> = {
  long: { title: "Long", blurb: "The full entry: context, problem, system, evidence, result, what I learned, limits and links." },
  short: { title: "Short", blurb: "The short description plus a 3 to 4 line summary." },
};

const download = (name: string, text: string, type: string) => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};

/** One field of the paste sheet: its label, the editable value, and a Copy button for exactly that value. */
function Field({ id, name, value, note, copied, onCopy, children }: { id: string; name: string; value: string; note?: string; copied: boolean; onCopy: () => void; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5 rounded-xl border border-line bg-surface p-4">
      <div className="flex items-center justify-between gap-3">
        <label className={label} htmlFor={id}>{name}</label>
        <button type="button" className="rounded-full border border-line px-3 py-1 text-xs font-medium text-muted transition hover:border-primary hover:text-primary" onClick={onCopy} aria-label={`Copy ${name}`} aria-live="polite" disabled={!value}>{copied ? "Copied" : "Copy"}</button>
      </div>
      {children}
      {note && <p className="text-xs text-muted">{note}</p>}
    </div>
  );
}

/**
 * The portfolio entry as a paste sheet: every field of the portfolio form, in its order, each with its own Copy button and
 * its line breaks intact; the gallery in order with alt text; warnings for what is still to fill; and exports. It is always a
 * draft: saving to a portfolio target writes Published unticked, and nothing here can publish.
 */
export default function PortfolioTab({ projectId, draft, onChange, published, onPublished, mode, readOnly, model, reportChars, clock, images }: {
  projectId: string; draft: PortfolioDraft; onChange: (d: PortfolioDraft) => void; published: Record<string, string>; onPublished: (p: Record<string, string>) => void;
  mode: "export" | "supabase"; readOnly: boolean; model: string; reportChars: number; clock: { tz: string; now: Date } | null; images: CapturedImage[];
}) {
  const [version, setVersion] = useState<PortfolioVersion>("long");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; message: string; code?: string } | null>(null);
  const [pending, setPending] = useState<PortfolioVersion[] | null>(null);
  const [dirty, setDirty] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);

  const e = draft[version];
  const ro = readOnly;
  const urlOf = useMemo(() => Object.fromEntries(images.map((i) => [i.file, i.url])), [images]);
  const warnings = useMemo(() => portfolioWarnings(e), [e]);
  const withSlug = (x: PortfolioEntry, v: PortfolioVersion): PortfolioEntry => ({ ...x, slug: portfolioSlugFor(x, v) });

  /** Edit one field. Everything except the full description is shared by both versions, so it is applied to both. */
  const edit = (patch: Partial<PortfolioEntry>, onlyThis = false) => {
    const next = onlyThis ? { ...draft, [version]: { ...e, ...patch } } : { short: { ...draft.short, ...patch }, long: { ...draft.long, ...patch } };
    onChange(next as PortfolioDraft);
    setDirty(true);
  };
  const run = async (fn: () => Promise<void>) => { setBusy(true); setNote(null); try { await fn(); } catch (err) { setNote({ ok: false, ...problemOf(err) }); } finally { setBusy(false); } };
  const copy = async (key: string, text: string) => { if (await copyText(text)) { setCopied(key); setTimeout(() => setCopied((c) => (c === key ? null : c)), 1600); } };
  const save = () => run(async () => { await api(`/api/projects/${projectId}`, "PATCH", { portfolio: draft }); setDirty(false); setNote({ ok: true, message: "Saved." }); });
  const send = (versions: PortfolioVersion[], format: "md" | "json") => run(async () => {
    if (dirty) { await api(`/api/projects/${projectId}`, "PATCH", { portfolio: draft }); setDirty(false); }
    const r = await api<{ mode: string; results: SaveResult[]; published: Record<string, string> }>(`/api/projects/${projectId}/publish/portfolio`, "POST", { confirm: true, format, versions });
    r.results.filter((x) => !x.saved && x.content).forEach((x, i) => setTimeout(() => download(x.filename!, x.content!, format === "md" ? "text/markdown" : "application/json"), i * 250));
    onPublished(r.published); setPending(null);
    const saved = r.results.filter((x) => x.saved);
    if (saved.length) {
      const skipped = saved.flatMap((x) => x.skipped ?? []);
      setNote({ ok: true, message: `${saved.map((x) => `“${x.slug}” (${x.created ? "new draft" : "draft updated"}, ${x.uploaded ?? 0} image${x.uploaded === 1 ? "" : "s"})`).join(" and ")} saved to your portfolio as a draft. Nothing is published: open your admin, check it, and tick Published yourself.${skipped.length ? ` Skipped: ${skipped.map((s) => `${s.file} (${s.reason})`).join(", ")}.` : ""}` });
    } else setNote({ ok: true, message: `${r.results.length === 1 ? "File" : "Files"} ready to download.` });
  });
  const rewrite = async (instruction: string) => {
    const r = await api<{ portfolio: PortfolioDraft; costUsd?: number }>(`/api/projects/${projectId}/regenerate`, "POST", { section: "portfolio", variant: version, instruction });
    onChange(r.portfolio); setDirty(false);
    return { costUsd: r.costUsd };
  };

  /** The video link is shared by both versions; only the long version has a LINKS section to keep in step. */
  const setVideo = (v: string) => {
    onChange({ short: { ...draft.short, videoUrl: v }, long: { ...draft.long, videoUrl: v, fullDescription: draft.long.fullDescription.replace(/^(Demo video: ).*$/m, `$1${v}`) } });
    setDirty(true);
  };
  const f = (key: string) => portfolioPasteFields(e).find((x) => x.key === key)!;
  const when = (v: PortfolioVersion) => (published[v] && clock ? formatWhen(new Date(published[v]), clock.tz, true) : null);
  const input = "w-full";
  const gallery = e.gallery;
  const move = (i: number, d: number) => { const g = [...gallery]; const j = i + d; if (j < 0 || j >= g.length) return; [g[i], g[j]] = [g[j]!, g[i]!]; edit({ gallery: g }); };
  const available = images.filter((i) => !gallery.some((g) => g.file === i.file) && !i.file.endsWith(".mp4") && !i.file.endsWith(".gif"));
  const todo = warnings.filter((w) => w.level === "todo");
  const check = warnings.filter((w) => w.level === "check");
  const slugOk = /^[a-z0-9]+(-[a-z0-9]+)*$/.test(e.slug);

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <p className={hint}>A draft for your portfolio, in the format of a case study. It is <strong className="font-semibold text-text">never published automatically</strong>: copy it, or save it to your portfolio with Published unticked.</p>
        <div role="radiogroup" aria-label="Version" className="flex flex-wrap gap-2">
          {(["long", "short"] as const).map((v) => (
            <button key={v} type="button" role="radio" aria-checked={version === v} onClick={() => setVersion(v)} className={`rounded-full border px-4 py-1.5 text-sm transition ${version === v ? "border-primary bg-primary text-onprimary" : "border-line text-muted hover:border-primary hover:text-primary"}`}>
              {VERSION_INFO[v].title}{when(v) ? " ✓" : ""}
            </button>
          ))}
        </div>
        <p className={hint}>{VERSION_INFO[version].blurb} {when(version) && <span className="text-success">{mode === "supabase" ? "Saved as a draft" : "Exported"} {when(version)}.</span>}</p>
      </div>

      {(todo.length > 0 || check.length > 0) && (
        <section aria-labelledby="pf-warnings" className={`${card} space-y-3 !border-[var(--line-strong)]`}>
          <h2 id="pf-warnings" className="text-xl">Before you publish</h2>
          <ul className="space-y-2 text-sm">
            {todo.map((w, i) => <li key={`t${i}`} className="flex gap-2"><span className="mt-0.5 shrink-0 rounded-full border border-danger px-2 py-0.5 text-xs font-medium text-danger">to fill</span><span>{w.message}</span></li>)}
            {check.map((w, i) => <li key={`c${i}`} className="flex gap-2"><span className="mt-0.5 shrink-0 rounded-full border border-line px-2 py-0.5 text-xs font-medium text-muted">check</span><span className="text-muted">{w.message}</span></li>)}
          </ul>
        </section>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={btnPrimary} onClick={() => void copy("all", portfolioToMarkdown(withSlug(e, version)))} aria-live="polite">{copied === "all" ? "Copied" : "Copy all"}</button>
        <button type="button" className={btnSecondary} onClick={() => download(`${portfolioSlugFor(e, version)}.md`, portfolioToMarkdown(withSlug(e, version)), "text/markdown")}>Download Markdown</button>
        <button type="button" className={btnSecondary} onClick={() => download(`${portfolioSlugFor(e, version)}.json`, JSON.stringify(withSlug(e, version), null, 2), "application/json")}>Download JSON</button>
        {!ro && mode === "supabase" && <button type="button" className={btnSecondary} disabled={busy} onClick={() => setPending([version])}>Save as draft to my portfolio</button>}
        {!ro && mode === "supabase" && <button type="button" className={btnQuiet} disabled={busy} onClick={() => setPending(["short", "long"])}>Save both as drafts</button>}
        {!ro && dirty && <button type="button" className={btnSecondary} disabled={busy} onClick={save}>Save changes</button>}
      </div>
      {note && (note.ok ? <p role="status" className="text-sm text-success">{note.message}</p> : <ErrorNote problem={note} />)}

      <div className="space-y-3" aria-label="Paste sheet">
        <Field id="pf-title" name="Title" value={e.title} copied={copied === "title"} onCopy={() => void copy("title", e.title)}>
          <input id="pf-title" className={input} disabled={ro} value={e.title} onChange={(x) => edit({ title: x.target.value })} />
        </Field>
        <Field id="pf-slug" name="Slug" value={f("slug").value} note={version === "short" ? `The short version is saved as “${portfolioSlugFor(e, "short")}” so both can sit side by side.` : "Lowercase letters, numbers and dashes."} copied={copied === "slug"} onCopy={() => void copy("slug", f("slug").value)}>
          <input id="pf-slug" className={input} disabled={ro} value={e.slug} aria-invalid={!slugOk} onChange={(x) => edit({ slug: x.target.value.toLowerCase().replace(/\s+/g, "-") })} />
          {!slugOk && <p role="alert" className="text-xs text-danger">Use lowercase letters, numbers and single dashes only.</p>}
        </Field>
        <Field id="pf-short" name="Short description" value={e.shortDescription} note={`${e.shortDescription.length} of ${SHORT_DESCRIPTION_MAX} characters. One sentence.`} copied={copied === "short"} onCopy={() => void copy("short", e.shortDescription)}>
          <textarea id="pf-short" className={input} rows={3} maxLength={SHORT_DESCRIPTION_MAX} disabled={ro} value={e.shortDescription} onChange={(x) => edit({ shortDescription: x.target.value.replace(/\n+/g, " ") })} />
        </Field>
        <Field id="pf-full" name="Full description" value={e.fullDescription} note="Plain text: the page keeps the line breaks but does not render Markdown. Headings are the uppercase lines." copied={copied === "full"} onCopy={() => void copy("full", e.fullDescription)}>
          <textarea id="pf-full" className={`${input} whitespace-pre-wrap font-mono text-[0.85rem] leading-6`} rows={version === "long" ? 26 : 8} disabled={ro} value={e.fullDescription} onChange={(x) => edit({ fullDescription: x.target.value }, true)} spellCheck />
        </Field>
        <Field id="pf-image" name="Project image" value={e.projectImage ?? ""} note="The best screenshot. Upload this file in your portfolio's image field." copied={copied === "image"} onCopy={() => void copy("image", e.projectImage ?? "")}>
          <div className="flex items-center gap-3">
            {e.projectImage && urlOf[e.projectImage] && <img src={urlOf[e.projectImage]} alt="" className="h-14 w-24 rounded-lg border border-line object-cover object-top" />}
            <select id="pf-image" className="min-w-0 flex-1" disabled={ro} value={e.projectImage ?? ""} onChange={(x) => edit({ projectImage: x.target.value || null })}>
              <option value="">None</option>
              {gallery.map((g) => <option key={g.file} value={g.file}>{g.file}</option>)}
            </select>
          </div>
        </Field>
        <Field id="pf-tech" name="Technologies (comma separated)" value={f("technologies").value} copied={copied === "tech"} onCopy={() => void copy("tech", f("technologies").value)}>
          <input id="pf-tech" className={input} disabled={ro} value={e.technologies.join(", ")} onChange={(x) => edit({ technologies: x.target.value.split(",").map((t) => t.trim()).filter(Boolean) })} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="pf-cat" name="Category" value={e.category} copied={copied === "cat"} onCopy={() => void copy("cat", e.category)}>
            <input id="pf-cat" className={input} disabled={ro} value={e.category} onChange={(x) => edit({ category: x.target.value })} />
          </Field>
          <Field id="pf-status" name="Status" value={e.status} note={e.liveUrl ? "launched is allowed: a live URL is set." : "launched needs a live URL you have checked, so only active is available."} copied={copied === "status"} onCopy={() => void copy("status", e.status)}>
            <select id="pf-status" className={input} disabled={ro} value={e.status} onChange={(x) => edit({ status: x.target.value as PortfolioEntry["status"] })}>
              {PORTFOLIO_STATUSES.map((s) => <option key={s} value={s} disabled={s === "launched" && !e.liveUrl}>{s}</option>)}
            </select>
          </Field>
          <Field id="pf-start" name="Start date" value={e.startDate ?? ""} note="From the first commit." copied={copied === "start"} onCopy={() => void copy("start", e.startDate ?? "")}>
            <input id="pf-start" type="date" className={input} disabled={ro} value={e.startDate ?? ""} onChange={(x) => edit({ startDate: x.target.value || null })} />
          </Field>
          <Field id="pf-end" name="End date" value={e.endDate ?? ""} note="From the last commit." copied={copied === "end"} onCopy={() => void copy("end", e.endDate ?? "")}>
            <input id="pf-end" type="date" className={input} disabled={ro} value={e.endDate ?? ""} onChange={(x) => edit({ endDate: x.target.value || null })} />
          </Field>
        </div>
        {([["liveUrl", "Live URL", "Only a URL that was checked and answered. Empty means not deployed."], ["repoUrl", "GitHub URL", ""], ["appStoreUrl", "App Store URL", ""], ["playStoreUrl", "Google Play URL", ""]] as const).map(([k, name, n]) => (
          <Field key={k} id={`pf-${k}`} name={name} value={e[k] ?? ""} note={n} copied={copied === k} onCopy={() => void copy(k, e[k] ?? "")}>
            <input id={`pf-${k}`} type="url" className={input} disabled={ro} placeholder="leave empty" value={e[k] ?? ""} onChange={(x) => { const v = x.target.value.trim() || null; edit(k === "liveUrl" && !v && e.status === "launched" ? { liveUrl: v, status: "active" } : { [k]: v }); }} />
          </Field>
        ))}
        <div className="grid gap-3 sm:grid-cols-3">
          {(["featured", "published", "sortOrder"] as const).map((k) => (
            <Field key={k} id={`pf-${k}`} name={f(k).label} value={f(k).value} copied={copied === k} onCopy={() => void copy(k, f(k).value)}>
              <p id={`pf-${k}`} className="text-sm">{f(k).value}</p>
            </Field>
          ))}
        </div>
        <Field id="pf-seot" name="SEO title" value={e.seoTitle} note={`${e.seoTitle.length} of ${SEO_TITLE_MAX} characters.`} copied={copied === "seot"} onCopy={() => void copy("seot", e.seoTitle)}>
          <input id="pf-seot" className={input} maxLength={SEO_TITLE_MAX} disabled={ro} value={e.seoTitle} onChange={(x) => edit({ seoTitle: x.target.value })} />
        </Field>
        <Field id="pf-seod" name="SEO description" value={e.seoDescription} note={`${e.seoDescription.length} of ${SEO_DESCRIPTION_MAX} characters.`} copied={copied === "seod"} onCopy={() => void copy("seod", e.seoDescription)}>
          <textarea id="pf-seod" className={input} rows={3} maxLength={SEO_DESCRIPTION_MAX} disabled={ro} value={e.seoDescription} onChange={(x) => edit({ seoDescription: x.target.value.replace(/\n+/g, " ") })} />
        </Field>
        <Field id="pf-video" name="Video link" value={e.videoUrl} note="Your form has no video field, so the link also sits in the LINKS section of the full description." copied={copied === "video"} onCopy={() => void copy("video", e.videoUrl)}>
          <input id="pf-video" className={input} disabled={ro} value={e.videoUrl} onChange={(x) => setVideo(x.target.value)} />
        </Field>
      </div>

      <section aria-labelledby="pf-gallery" className={`${card} space-y-4`}>
        <div><h2 id="pf-gallery" className="text-2xl">Gallery</h2><p className={hint}>Upload in this order. Each image needs alt text that says what it shows.</p></div>
        {gallery.length === 0 && <p className="text-muted">No screenshots were captured. Run Shipnote on the app, or add one below.</p>}
        <ol className="space-y-3">
          {gallery.map((g, i) => (
            <li key={g.file} className="grid gap-3 rounded-xl border border-line p-3 sm:grid-cols-[7rem_1fr]">
              <div className="space-y-1">
                {urlOf[g.file] ? <img src={urlOf[g.file]} alt="" className="aspect-[16/10] w-full rounded-lg border border-line object-cover object-top" /> : <div className="aspect-[16/10] rounded-lg bg-bg" />}
                <p className="text-xs text-muted">{i + 1}. <code className="break-all">{g.file}</code></p>
              </div>
              <div className="min-w-0 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-sm font-medium" htmlFor={`alt-${i}`}>Alt text {isGenericAlt(g.alt) && <span className="ml-1 rounded-full border border-line px-2 py-0.5 text-xs font-normal text-muted">generic</span>}{e.projectImage === g.file && <span className="ml-1 rounded-full border border-success px-2 py-0.5 text-xs font-normal text-success">project image</span>}</label>
                  <button type="button" className="rounded-full border border-line px-3 py-1 text-xs font-medium text-muted hover:border-primary hover:text-primary" onClick={() => void copy(`alt${i}`, g.alt)} aria-label={`Copy alt text ${i + 1}`}>{copied === `alt${i}` ? "Copied" : "Copy"}</button>
                </div>
                <textarea id={`alt-${i}`} rows={2} className={input} maxLength={200} disabled={ro} value={g.alt} onChange={(x) => edit({ gallery: gallery.map((y, j) => (j === i ? { ...y, alt: x.target.value.replace(/\n+/g, " ") } : y)) })} />
                {!ro && (
                  <div className="flex flex-wrap gap-3 text-sm">
                    <button type="button" className={btnQuiet} disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move image ${i + 1} up`}>Move up</button>
                    <button type="button" className={btnQuiet} disabled={i === gallery.length - 1} onClick={() => move(i, 1)} aria-label={`Move image ${i + 1} down`}>Move down</button>
                    <button type="button" className={btnQuiet} disabled={e.projectImage === g.file} onClick={() => edit({ projectImage: g.file })}>Use as project image</button>
                    <button type="button" className={btnQuiet} onClick={() => edit({ gallery: gallery.filter((_, j) => j !== i), projectImage: e.projectImage === g.file ? (gallery.find((_, j) => j !== i)?.file ?? null) : e.projectImage })}>Remove</button>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ol>
        {!ro && available.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-sm"><span className="text-muted">Add a captured screenshot:</span>
            {available.map((a) => <button key={a.file} type="button" className={btnSecondary} onClick={() => edit({ gallery: [...gallery, { file: a.file, alt: `Screenshot of ${a.caption || a.file}` }] })}>{a.caption || a.file}</button>)}
          </div>
        )}
      </section>

      {!ro && <RewriteBox noun={`${version} version`} cost={formatUsd(estimateVariantRegenUsd(model, version === "short" ? "portfolio_short" : "portfolio_long", reportChars))} run={rewrite} disabled={dirty} disabledReason="Save your changes before rewriting." />}

      <ConfirmDialog open={!!pending} title="Save to your portfolio as a draft?" subtitle="It is saved with Published unticked. Nothing goes live, and a live entry is never changed." confirmLabel={pending && pending.length > 1 ? "Yes, save both as drafts" : "Yes, save the draft"} busy={busy} onConfirm={() => pending && void send(pending, "md")} onCancel={() => setPending(null)}>
        <div className="space-y-3">
          {pending?.map((v) => (
            <div key={v} className="rounded-xl border border-line bg-bg p-4 text-sm">
              <p className="font-medium">{VERSION_INFO[v].title}: {draft[v].title}</p>
              <p className="mt-1 text-muted">{draft[v].shortDescription}</p>
              <p className="mt-2 text-xs text-muted">Slug “{portfolioSlugFor(draft[v], v)}”, status {draft[v].status}, {draft[v].gallery.length} gallery image{draft[v].gallery.length === 1 ? "" : "s"} uploaded in this order with their alt text. Saving again updates this draft.</p>
            </div>
          ))}
          {warnings.some((w) => w.level === "todo") && <p role="status" className="rounded-xl border border-[var(--line-strong)] bg-surface2 px-3 py-2 text-sm text-goldink">{todo.length} thing{todo.length === 1 ? " is" : "s are"} still to fill in (for example the video link). You can fill them after saving.</p>}
        </div>
        {note && !note.ok && <ErrorNote problem={note} />}
      </ConfirmDialog>
    </div>
  );
}
