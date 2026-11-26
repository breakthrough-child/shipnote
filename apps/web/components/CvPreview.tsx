import type { MasterCV } from "@shipnote/shared";
import { card, eyebrow, hint } from "@/lib/ui";

/** A read-only view of the CV exactly as the PDF will contain it. Projects you added from Shipnote are marked. */
export default function CvPreview({ cv, added }: { cv: MasterCV; added: string[] }) {
  const h = "mt-5 border-b border-line pb-1 text-xs font-semibold uppercase tracking-[0.14em] text-muted";
  return (
    <section className={`${card} space-y-1`} aria-labelledby="cv-preview-h">
      <p className={eyebrow}>Preview</p>
      <h2 id="cv-preview-h" className="text-2xl">Your CV as it will download</h2>
      <p className={hint}>{added.length ? `Includes ${added.length} Shipnote project${added.length === 1 ? "" : "s"}: ${added.join(", ")}.` : "No Shipnote project is on your CV yet. Add one above and it appears here straight away."}</p>
      <div className="mt-4 space-y-1 rounded-xl border border-line bg-bg p-5 text-[0.92rem]">
        <p className="font-display text-2xl">{cv.name}</p>
        {cv.headline && <p className="text-muted">{cv.headline}</p>}
        {cv.contact.length > 0 && <p className="break-words text-muted">{cv.contact.join(" | ")}</p>}
        {cv.summary && <><h3 className={h}>Summary</h3><p>{cv.summary}</p></>}
        {cv.experience.length > 0 && <h3 className={h}>Experience</h3>}
        {cv.experience.map((e, i) => (
          <div key={i} className="pt-2"><p className="font-semibold">{e.role}, {e.company} <span className="font-normal text-muted">{e.dates}</span></p><ul className="ml-5 list-disc">{e.bullets.map((b, j) => <li key={j}>{b}</li>)}</ul></div>
        ))}
        {cv.projects.length > 0 && <h3 className={h}>Projects</h3>}
        {cv.projects.map((p, i) => {
          const isAdded = added.includes(p.name);
          return (
            <div key={`${p.name}-${i}`} className={`pt-2 ${isAdded ? "rounded-lg border border-[var(--line-strong)] bg-surface2 p-3" : ""}`} data-added={isAdded || undefined}>
              <p className="font-semibold">{p.name}{p.role ? `, ${p.role}` : ""} {p.dates && <span className="font-normal text-muted">{p.dates}</span>} {isAdded && <span className="ml-1 rounded-full border border-success px-2 py-0.5 align-middle text-xs font-medium text-success">added from Shipnote</span>}</p>
              {p.url && <p className="break-all text-muted">{p.url}</p>}
              <ul className="ml-5 list-disc">{p.bullets.map((b, j) => <li key={j}>{b}</li>)}</ul>
              {p.tech.length > 0 && <p className="text-muted">Tech: {p.tech.join(", ")}</p>}
            </div>
          );
        })}
        {cv.education.length > 0 && <h3 className={h}>Education</h3>}
        {cv.education.map((e, i) => <p key={i} className="pt-1"><span className="font-semibold">{e.degree}, {e.school}</span> <span className="text-muted">{e.dates}</span></p>)}
        {cv.skills.length > 0 && <><h3 className={h}>Skills</h3><p>{cv.skills.join(", ")}</p></>}
      </div>
    </section>
  );
}
