"use client";
import { useEffect, useState } from "react";
import type { CVEntry, MasterCV } from "@shipnote/shared";
import ErrorNote from "@/components/ErrorNote";
import { supabaseBrowser } from "@/lib/supabase/client";
import CvPreview from "@/components/CvPreview";
import { buildCv } from "@/lib/cvBuild";
import { btnPrimary, card, eyebrow, hint, label } from "@/lib/ui";

interface Proj { id: string; name: string; cv_entry: CVEntry }

export default function CvPage() {
  const [cv, setCv] = useState<MasterCV | null>(null);
  const [proposal, setProposal] = useState<MasterCV | null>(null);
  const [accepted, setAccepted] = useState<string[]>([]);
  const [projects, setProjects] = useState<Proj[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; code?: string } | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    void (async () => {
      const r = await fetch("/api/cv").then((x) => x.json());
      if (r) { setCv(r.data); setAccepted(r.accepted_projects ?? []); setSavedAt(r.updated_at ?? null); }
      const { data } = await supabaseBrowser().from("projects").select("id,name,cv_entry");
      setProjects((data as Proj[]) ?? []);
    })();
  }, []);

  async function upload(f: File) {
    setMsg({ ok: true, text: "Reading your CV…" });
    const fd = new FormData();
    fd.append("file", f);
    const r = await fetch("/api/cv/parse", { method: "POST", body: fd });
    const j = await r.json();
    if (!r.ok) return setMsg({ ok: false, text: j.error, code: j.code });
    setProposal(j.cv);
    setMsg({ ok: true, text: `Review the parsed CV below, then confirm. This cost $${(j.costUsd ?? 0).toFixed(4)} on your key.` });
  }
  async function save(data: MasterCV, acc = accepted) {
    const r = await fetch("/api/cv", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ data, accepted_projects: acc }) });
    const j = await r.json();
    setMsg(r.ok ? { ok: true, text: "Saved." } : { ok: false, text: j.error });
    if (r.ok) { setCv(data); setProposal(null); setSavedAt(j.updated_at ?? null); }
  }
  /** Save the list of projects on the CV straight away, so what you see is what is saved. */
  async function persist(acc: string[], text: string) {
    if (!cv) return;
    const r = await fetch("/api/cv", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ data: cv, accepted_projects: acc }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return setMsg({ ok: false, text: j.error ?? "Could not save. Try again." });
    setAccepted(acc); setSavedAt(j.updated_at ?? null); setMsg({ ok: true, text });
  }
  async function download() {
    setDownloading(true); setMsg(null);
    try {
      const r = await fetch(`/api/cv/pdf?v=${Date.now()}`, { cache: "no-store" });
      if (!r.ok) {
        const j = await r.json().catch(() => ({}));
        return setMsg({ ok: false, text: j.error ?? `The PDF could not be created (${r.status}).`, code: j.code });
      }
      const names: string[] = JSON.parse(decodeURIComponent(r.headers.get("x-cv-projects") ?? "[]"));
      const file = /filename="([^"]+)"/.exec(r.headers.get("content-disposition") ?? "")?.[1] ?? "cv.pdf";
      const a = document.createElement("a");
      a.href = URL.createObjectURL(await r.blob()); a.download = file; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      setMsg({ ok: true, text: names.length ? `Downloaded ${file} with ${names.length} Shipnote project${names.length === 1 ? "" : "s"}: ${names.join(", ")}.` : `Downloaded ${file}. It has none of your Shipnote projects yet: tick one above first.` });
    } catch {
      setMsg({ ok: false, text: "The download did not complete. Check your connection and try again." });
    } finally { setDownloading(false); }
  }
  const move = (i: number, d: number) => {
    const a = [...accepted];
    const j = i + d;
    if (j < 0 || j >= a.length) return;
    [a[i], a[j]] = [a[j]!, a[i]!];
    void persist(a, "Order saved.");
  };
  const toggle = (id: string) => {
    const on = accepted.includes(id);
    const name = projects.find((p) => p.id === id)?.name ?? "Project";
    void persist(on ? accepted.filter((x) => x !== id) : [...accepted, id], on ? `Removed ${name} from your CV.` : `Added ${name} to your CV. It is in the preview below.`);
  };
  const built = cv ? buildCv(cv, accepted, projects) : null;

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <div className="space-y-2"><p className={eyebrow}>Your record</p><h1 className="text-4xl">Master CV</h1></div>
      {msg && (msg.ok ? <p role="status" className="text-sm text-muted">{msg.text}</p> : <ErrorNote problem={{ message: msg.text, code: msg.code }} />)}
      <div className={`${card} space-y-3`}>
        <label className={label} htmlFor="cvfile">Upload your CV (PDF, DOCX or text)</label>
        <input id="cvfile" type="file" accept=".pdf,.docx,.txt,.md" onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} />
        <p className={hint}>Parsed with your own Anthropic key. You review and confirm the result before anything is saved.</p>
      </div>
      {proposal && (
        <div className={`${card} space-y-3 !border-[var(--line-strong)]`}>
          <h2 className="text-2xl">Check the parsed CV</h2>
          <textarea aria-label="Parsed CV as JSON" className="h-80 font-mono text-xs" defaultValue={JSON.stringify(proposal, null, 2)} onChange={(e) => { try { setProposal(JSON.parse(e.target.value)); } catch { /* keep last valid */ } }} />
          <button className={btnPrimary} onClick={() => void save(proposal)}>Confirm as my master CV</button>
        </div>
      )}
      {cv && (
        <div className={`${card} space-y-5`}>
          <h2 className="text-2xl">Projects on your CV</h2>
          {projects.length === 0 && <p className="text-muted">No projects yet. Run <code>shipnote run .</code> on one.</p>}
          <ul className="space-y-2">
            {projects.map((p) => (
              <li key={p.id} className="flex items-center gap-3">
                <input id={`p-${p.id}`} type="checkbox" checked={accepted.includes(p.id)} onChange={() => toggle(p.id)} />
                <label htmlFor={`p-${p.id}`}>{p.name}{accepted.includes(p.id) && <span className="ml-2 text-sm text-success">on your CV</span>}</label>
              </li>
            ))}
          </ul>
          {accepted.length > 1 && (
            <>
              <hr className="rule" />
              <h3 className="text-lg">Order</h3>
              <ol className="list-decimal space-y-1 pl-5">
                {accepted.map((id, i) => (
                  <li key={id}>
                    {projects.find((p) => p.id === id)?.name}{" "}
                    <button className="px-1 text-primary" aria-label="Move up" onClick={() => move(i, -1)}>↑</button>
                    <button className="px-1 text-primary" aria-label="Move down" onClick={() => move(i, 1)}>↓</button>
                  </li>
                ))}
              </ol>
            </>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <button className={btnPrimary} disabled={downloading} onClick={() => void download()}>{downloading ? "Creating PDF…" : "Download PDF"}</button>
            {savedAt && <span className={hint}>Saved {new Date(savedAt).toLocaleString()}. Every download is created fresh from this.</span>}
          </div>
        </div>
      )}
      {cv && built && <CvPreview cv={built.cv} added={built.added} />}
    </div>
  );
}
