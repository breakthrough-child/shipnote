"use client";
import { useEffect, useState } from "react";
import { btnDanger, btnPrimary, btnSecondary, card, eyebrow, hint, label } from "@/lib/ui";

const j = (m: string, b: unknown) => ({ method: m, headers: { "content-type": "application/json" }, body: JSON.stringify(b) });
type Note = { ok: boolean; text: string } | null;

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return <section id={id} className={`${card} scroll-mt-24 space-y-4`}><h2 className="text-2xl">{title}</h2>{children}</section>;
}

export default function Settings() {
  const [key, setKey] = useState<{ set: boolean; last4: string | null; model?: string } | null>(null);
  const [keyInput, setKeyInput] = useState("");
  const [keyNote, setKeyNote] = useState<Note>(null);
  const [samples, setSamples] = useState("");
  const [style, setStyle] = useState("");
  const [target, setTarget] = useState({ mode: "export", config: { url: "", key: "", table: "", mapping: {} as Record<string, string> } });
  const [mapping, setMapping] = useState("{}");
  const [hasPortfolioKey, setHasPortfolioKey] = useState(false);
  const [note, setNote] = useState<Note>(null);

  useEffect(() => {
    void fetch("/api/settings/key").then((r) => r.json()).then(setKey);
    void fetch("/api/voice").then((r) => r.json()).then((v) => { setSamples((v.samples ?? []).join("\n\n=====\n\n")); setStyle(v.style_guide ?? ""); });
    void fetch("/api/portfolio-target").then((r) => r.json()).then((t) => { setTarget({ mode: t.mode, config: { url: "", key: "", table: "", mapping: {}, ...t.config } }); setMapping(JSON.stringify(t.config?.mapping ?? {}, null, 2)); setHasPortfolioKey(!!t.hasKey); });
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
    let m: Record<string, string>;
    try { m = JSON.parse(mapping); } catch { return setNote({ ok: false, text: "Mapping must be valid JSON." }); }
    const r = await fetch("/api/portfolio-target", j("PUT", { ...target, config: { ...target.config, mapping: m } }));
    setNote(r.ok ? { ok: true, text: "Portfolio target saved." } : { ok: false, text: (await r.json()).error });
  }
  const cfg = (k: "url" | "key" | "table", v: string) => setTarget({ ...target, config: { ...target.config, [k]: v } });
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
        <label className={label} htmlFor="mode">Publish to</label>
        <select id="mode" value={target.mode} onChange={(e) => setTarget({ ...target, mode: e.target.value })}><option value="export">Download an MDX or JSON file</option><option value="supabase">A Supabase table</option></select>
        {target.mode === "supabase" && (
          <div className="grid gap-3">
            <input aria-label="Supabase URL" placeholder="https://xyz.supabase.co" value={target.config.url} onChange={(e) => cfg("url", e.target.value)} />
            <input aria-label="Supabase key" placeholder={hasPortfolioKey ? "Key saved (encrypted). Leave blank to keep it." : "key for your portfolio project"} type="password" value={target.config.key} onChange={(e) => cfg("key", e.target.value)} />
            <input aria-label="Table name" placeholder="table name" value={target.config.table} onChange={(e) => cfg("table", e.target.value)} />
            <label className={label} htmlFor="map">Field mapping: column to title, slug, summary, problem, solution, stack, highlights, links or images</label>
            <textarea id="map" rows={5} className="font-mono text-xs" value={mapping} onChange={(e) => setMapping(e.target.value)} />
          </div>
        )}
        <button className={`${btnSecondary} w-fit`} onClick={() => void saveTarget()}>Save target</button>
      </Section>
      <NoteLine n={note} />
    </div>
  );
}
