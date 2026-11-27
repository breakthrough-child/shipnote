"use client";
import { useEffect, useState } from "react";
import { PORTFOLIO_CMS_PRESET, PORTFOLIO_FIELDS, PORTFOLIO_FIELD_LABELS, type GalleryTarget } from "@shipnote/shared";
import { btnDanger, btnPrimary, btnQuiet, btnSecondary, card, eyebrow, hint, label } from "@/lib/ui";

const j = (m: string, b: unknown) => ({ method: m, headers: { "content-type": "application/json" }, body: JSON.stringify(b) });
type Note = { ok: boolean; text: string } | null;

/** The default: your portfolio CMS (Next.js + Supabase admin), with its own table, column and bucket names. */
function presetConfig() {
  return { url: "", key: "", table: PORTFOLIO_CMS_PRESET.table, mapping: { ...PORTFOLIO_CMS_PRESET.mapping } as Record<string, string>, technologiesAs: "array" as const, gallery: { ...PORTFOLIO_CMS_PRESET.gallery } };
}

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return <section id={id} className={`${card} scroll-mt-24 space-y-4`}><h2 className="text-2xl">{title}</h2>{children}</section>;
}

export default function Settings() {
  const [key, setKey] = useState<{ set: boolean; last4: string | null; model?: string } | null>(null);
  const [keyInput, setKeyInput] = useState("");
  const [keyNote, setKeyNote] = useState<Note>(null);
  const [samples, setSamples] = useState("");
  const [style, setStyle] = useState("");
  const [target, setTarget] = useState<{ mode: string; config: { url: string; key: string; table: string; mapping: Record<string, string>; technologiesAs: "array" | "text"; gallery: GalleryTarget } }>({ mode: "export", config: presetConfig() });
  const [hasPortfolioKey, setHasPortfolioKey] = useState(false);
  const [note, setNote] = useState<Note>(null);

  useEffect(() => {
    void fetch("/api/settings/key").then((r) => r.json()).then(setKey);
    void fetch("/api/voice").then((r) => r.json()).then((v) => { setSamples((v.samples ?? []).join("\n\n=====\n\n")); setStyle(v.style_guide ?? ""); });
    void fetch("/api/portfolio-target").then((r) => r.json()).then((t) => { const d = presetConfig(); setTarget({ mode: t.mode, config: { ...d, ...t.config, url: t.config?.url ?? "", key: "", table: t.config?.table || d.table, mapping: { ...d.mapping, ...(t.config?.mapping ?? {}) }, technologiesAs: t.config?.technologiesAs ?? "array", gallery: { ...d.gallery, ...(t.config?.gallery ?? {}) } } }); setHasPortfolioKey(!!t.hasKey); });
  }, []);

  async function saveKey() {
    setKeyNote({ ok: true, text: "Checking the key with Anthropic…" });
    const r = await fetch("/api/settings/key", j("PUT", { apiKey: keyInput }));
    const d = await r.json();
    if (r.ok) { setKey({ ...key, ...d }); setKeyInput(""); setKeyNote({ ok: true, text: "Key verified and saved. It is encrypted and will not be shown again." }); }
    else setKeyNote({ ok: false, text: d.error });
  }
  async function removeKey() {
    if (!confirm("Remove your Anthropic key? Regeneration and CV import will stop working until you add one.")) return;
    const r = await fetch("/api/settings/key", { method: "DELETE" });
    if (r.ok) { setKey({ ...key, set: false, last4: null }); setKeyNote({ ok: true, text: "Key removed." }); }
  }
  async function saveVoice() {
    setNote({ ok: true, text: "Deriving your style guide…" });
    const r = await fetch("/api/voice", j("PUT", { samples: samples.split(/\n\s*={3,}\s*\n/).map((s) => s.trim()).filter(Boolean) }));
    const d = await r.json();
    if (r.ok) { setStyle(d.style_guide); setNote({ ok: true, text: `Voice profile saved. Cost on your key: $${(d.costUsd ?? 0).toFixed(4)}.` }); }
    else setNote({ ok: false, text: d.code === "NO_API_KEY" ? "Add your Anthropic key above first." : d.error });
  }
  async function saveTarget() {
    const r = await fetch("/api/portfolio-target", j("PUT", target));
    setNote(r.ok ? { ok: true, text: "Portfolio target saved." } : { ok: false, text: (await r.json()).error });
  }
  const cfg = (k: "url" | "key" | "table", v: string) => setTarget({ ...target, config: { ...target.config, [k]: v } });
  const mapField = (field: string, column: string) => setTarget({ ...target, config: { ...target.config, mapping: { ...target.config.mapping, [field]: column } } });
  const gal = (k: keyof GalleryTarget, v: string) => setTarget({ ...target, config: { ...target.config, gallery: { ...target.config.gallery, [k]: k === "maxBytes" ? Math.max(1, Number(v) || 5) * 1024 * 1024 : v } } });
  const NoteLine = ({ n }: { n: Note }) => (n ? <p role={n.ok ? "status" : "alert"} className={`text-sm ${n.ok ? "text-muted" : "text-danger"}`}>{n.text}</p> : null);

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <div className="space-y-2"><p className={eyebrow}>Account</p><h1 className="text-4xl">Settings</h1></div>

      <Section id="key" title="Your Anthropic API key">
        <p className="text-muted">Shipnote runs on your own key, so you pay Anthropic directly and nothing is shared. The key is checked once, stored encrypted, and never sent back to your browser.</p>
        {key?.set ? (
          <p className="rounded-xl border border-line bg-surface2 px-4 py-3 text-sm">Key on file ending <code className="text-text">{key.last4}</code>. Model: <code className="text-text">{key.model}</code>.</p>
        ) : (
          <p role="status" className="rounded-xl border border-[var(--line-strong)] bg-surface2 px-4 py-3 text-sm">No key yet. Add one to use regeneration, CV import and your voice profile.</p>
        )}
        <div className="space-y-2">
          <label className={label} htmlFor="apikey">{key?.set ? "Replace key" : "Paste your key"}</label>
          <div className="flex flex-col gap-3 sm:flex-row">
            <input id="apikey" type="password" autoComplete="off" spellCheck={false} placeholder="sk-ant-…" value={keyInput} onChange={(e) => setKeyInput(e.target.value)} />
            <button className={btnPrimary} disabled={keyInput.length < 20} onClick={saveKey}>Verify &amp; save</button>
            {key?.set && <button className={btnDanger} onClick={removeKey}>Remove</button>}
          </div>
          <NoteLine n={keyNote} />
          <p className={hint}>Create one at <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer">console.anthropic.com</a>. A typical regeneration costs a cent or less; a full run from the CLI costs a few cents.</p>
        </div>
      </Section>

      <Section id="linkedin" title="LinkedIn">
        <p className="text-muted">Connect once to publish approved posts. Shipnote can only create posts. It never edits your profile.</p>
        <a className={`${btnSecondary} w-fit`} href="/api/linkedin/connect">Connect LinkedIn</a>
      </Section>

      <Section id="voice" title="Voice profile">
        <p className="text-muted">Paste 3 to 10 of your past posts, separated by a line containing =====. Shipnote derives a short style guide and uses it when writing.</p>
        <textarea rows={10} value={samples} onChange={(e) => setSamples(e.target.value)} aria-label="Past posts" />
        <button className={`${btnSecondary} w-fit`} onClick={() => void saveVoice()}>Derive &amp; save style guide</button>
        {style && <pre className="whitespace-pre-wrap rounded-xl border border-line bg-bg p-4 font-sans text-sm text-text">{style}</pre>}
      </Section>

      <Section id="portfolio" title="Portfolio target">
        <p className="text-muted">Where your portfolio entries go. Whatever you choose, an entry is only ever saved as a <strong className="font-semibold text-text">draft</strong> (Published unticked). Shipnote never publishes it, and never changes an entry that is already live.</p>
        <label className={label} htmlFor="mode">Save to</label>
        <select id="mode" value={target.mode} onChange={(e) => setTarget({ ...target, mode: e.target.value })}><option value="export">Nothing: I copy it, or download Markdown or JSON</option><option value="supabase">My portfolio (a Supabase project)</option></select>
        {target.mode === "supabase" && (
          <div className="space-y-5">
            <div className="grid gap-3">
              <input aria-label="Supabase URL" placeholder="https://xyz.supabase.co" value={target.config.url} onChange={(e) => cfg("url", e.target.value)} />
              <input aria-label="Supabase key" placeholder={hasPortfolioKey ? "Key saved (encrypted). Leave blank to keep it." : "service role key for your portfolio project"} type="password" autoComplete="off" value={target.config.key} onChange={(e) => cfg("key", e.target.value)} />
              <p className={hint}>The key is encrypted and never shown again. It is used only to write drafts and upload gallery images to your portfolio.</p>
              <div className="space-y-1.5"><label className={label} htmlFor="ptable">Table for projects</label><input id="ptable" placeholder="projects" value={target.config.table} onChange={(e) => cfg("table", e.target.value)} /></div>
            </div>

            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div><h3 className="font-display text-xl">Field mapping</h3><p className={hint}>Which column of your table each Shipnote field goes into. Leave a column empty to skip that field. The defaults match my portfolio CMS (<code>lib/resources.ts</code>).</p></div>
                <button type="button" className={btnQuiet} onClick={() => setTarget({ ...target, config: { ...target.config, mapping: { ...PORTFOLIO_CMS_PRESET.mapping }, table: PORTFOLIO_CMS_PRESET.table, gallery: { ...PORTFOLIO_CMS_PRESET.gallery } } })}>Reset to the CMS preset</button>
              </div>
              <ul className="space-y-2">
                {PORTFOLIO_FIELDS.filter((f) => f !== "videoUrl").map((f) => (
                  <li key={f} className="grid items-center gap-1 sm:grid-cols-[12rem_1fr] sm:gap-3">
                    <label htmlFor={`map-${f}`} className="text-sm font-medium">{PORTFOLIO_FIELD_LABELS[f]}</label>
                    <input id={`map-${f}`} className="font-mono text-sm" placeholder={PORTFOLIO_CMS_PRESET.mapping[f] ?? "(not written)"} value={target.config.mapping[f] ?? ""} onChange={(e) => mapField(f, e.target.value)} />
                  </li>
                ))}
              </ul>
              <p className={hint}>Published, Featured and Sort order are always written as unticked, unticked and 0 on a new entry, and are never touched on an existing one.</p>
              <div className="space-y-1.5"><label className={label} htmlFor="tech-as">Technologies are stored as</label><select id="tech-as" value={target.config.technologiesAs} onChange={(e) => setTarget({ ...target, config: { ...target.config, technologiesAs: e.target.value as "array" | "text" } })}><option value="array">A list column (text[])</option><option value="text">One comma separated text column</option></select></div>
            </div>

            <details className="rounded-xl border border-line px-4 py-3">
              <summary className="cursor-pointer list-none font-medium marker:hidden [&::-webkit-details-marker]:hidden">Gallery: images and alt text</summary>
              <div className="space-y-3 pt-3">
                <p className={hint}>Each screenshot is uploaded to your storage bucket, in order, and gets a row with its alt text and position.</p>
                {([["table", "Gallery table"], ["projectColumn", "Column that points at the project"], ["urlColumn", "Image URL column"], ["altColumn", "Alt text column"], ["orderColumn", "Order column"], ["bucket", "Storage bucket (public)"], ["dir", "Folder in the bucket"], ["mediaTable", "Media library table (empty to skip)"]] as const).map(([k, name]) => (
                  <div key={k} className="grid items-center gap-1 sm:grid-cols-[14rem_1fr] sm:gap-3"><label htmlFor={`gal-${k}`} className="text-sm font-medium">{name}</label><input id={`gal-${k}`} className="font-mono text-sm" value={String(target.config.gallery[k])} onChange={(e) => gal(k, e.target.value)} /></div>
                ))}
                <div className="grid items-center gap-1 sm:grid-cols-[14rem_1fr] sm:gap-3"><label htmlFor="gal-max" className="text-sm font-medium">Largest image (MB)</label><input id="gal-max" type="number" min={1} max={50} value={Math.round(target.config.gallery.maxBytes / 1024 / 1024)} onChange={(e) => gal("maxBytes", e.target.value)} /></div>
              </div>
            </details>
          </div>
        )}
        <button className={`${btnSecondary} w-fit`} onClick={() => void saveTarget()}>Save target</button>
      </Section>
      <NoteLine n={note} />
    </div>
  );
}
