import type { CVEntry, MasterCV } from "@shipnote/shared";

/** Pure CV assembly and HTML, with no browser dependency, so the CV page can preview exactly what the PDF will contain. */
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Merge accepted project entries (already in order) into the master CV. */
export function mergeCV(cv: MasterCV, input: CVEntry[]): MasterCV {
  // The alternative bullet sets belong to the project, not the CV: only the chosen bullets go in.
  const entries = input.map((e) => { const rest: Partial<CVEntry> = { ...e }; delete rest.alternatives; return rest as Omit<CVEntry, "alternatives">; });
  const byName = new Map(cv.projects.map((p) => [p.name, p]));
  for (const e of entries) byName.set(e.name, e);
  const order = [...entries.map((e) => e.name), ...cv.projects.map((p) => p.name).filter((n) => !entries.some((e) => e.name === n))];
  return { ...cv, projects: [...new Set(order)].map((n) => byName.get(n)!) };
}

/** Single-column, text-only HTML: ATS-friendly (no tables, icons or images). */
export function cvHtml(cv: MasterCV): string {
  const sec = (title: string, body: string) => (body ? `<h2>${title}</h2>${body}` : "");
  const bullets = (b: string[]) => `<ul>${b.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(cv.name)} - CV</title><style>
  @page{size:A4;margin:16mm}body{font-family:Arial,Helvetica,sans-serif;font-size:10.5pt;line-height:1.4;color:#111}
  h1{font-size:20pt;margin:0}h2{font-size:11pt;text-transform:uppercase;border-bottom:1px solid #999;margin:14px 0 6px;padding-bottom:2px}
  .sub{color:#444}.row{display:flex;justify-content:space-between;font-weight:bold}ul{margin:3px 0 8px 18px;padding:0}li{margin:1px 0}
  </style></head><body><h1>${esc(cv.name)}</h1><div class="sub">${esc(cv.headline)}</div><div class="sub">${cv.contact.map(esc).join(" | ")}</div>
  ${sec("Summary", cv.summary ? `<p>${esc(cv.summary)}</p>` : "")}
  ${sec("Experience", cv.experience.map((e) => `<div class="row"><span>${esc(e.role)}, ${esc(e.company)}</span><span>${esc(e.dates)}</span></div>${bullets(e.bullets)}`).join(""))}
  ${sec("Projects", cv.projects.map((p) => `<div class="row"><span>${esc(p.name)}${p.role ? `, ${esc(p.role)}` : ""}</span><span>${esc(p.dates)}</span></div>${p.url ? `<div class="sub">${esc(p.url)}</div>` : ""}${bullets(p.bullets)}${p.tech.length ? `<div class="sub">Tech: ${p.tech.map(esc).join(", ")}</div>` : ""}`).join(""))}
  ${sec("Education", cv.education.map((e) => `<div class="row"><span>${esc(e.degree)}, ${esc(e.school)}</span><span>${esc(e.dates)}</span></div>`).join(""))}
  ${sec("Skills", cv.skills.length ? `<p>${cv.skills.map(esc).join(", ")}</p>` : "")}
  </body></html>`;
}
