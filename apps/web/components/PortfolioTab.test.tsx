import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { PortfolioFactsSchema, assemblePortfolio, type PortfolioDraft } from "@shipnote/shared";
import PortfolioTab from "./PortfolioTab";

const facts = PortfolioFactsSchema.parse({ commitCount: 31, firstCommitDate: "2026-10-26", lastCommitDate: "2026-10-27", repoUrl: "https://github.com/me/proj" });
const shots = [{ file: "media/screenshot-01.png", caption: "Home", route: "/" }, { file: "media/screenshot-02.png", caption: "Dashboard", route: "/dashboard" }];
const draft: PortfolioDraft = assemblePortfolio({
  title: "Proj", shortDescription: "A CLI that turns a finished project into a draft entry, and a person approves it.", category: "Developer tools", technologies: ["TypeScript", "Node.js"], seoTitle: "Proj: a draft entry", seoDescription: "A CLI that drafts an entry.",
  sections: { context: "Personal project. Not deployed: no live URL was verified.", problem: "Writing up work gets skipped.", system: "A CLI reads the project.\n\nIt drafts the entry.", evidence: "- 31 commits.", result: "It works.", learned: "- Say only what is verified.", limits: "- Not deployed.\n- One project." },
  gallery: [{ file: "media/screenshot-02.png", alt: "The dashboard listing three drafts with their status" }], projectImage: "media/screenshot-02.png", summary: "Reads a project.\nDrafts an entry.\nA person approves.",
}, { slug: "proj", facts, screenshots: shots });

const render = (over: Partial<Parameters<typeof PortfolioTab>[0]> = {}) => renderToStaticMarkup(
  <PortfolioTab projectId="p1" draft={draft} onChange={() => {}} published={{}} onPublished={() => {}} mode="export" readOnly={false} model="claude-sonnet-5-5" reportChars={5000} clock={null} images={shots.map((s) => ({ ...s, url: `https://img/${s.file}` }))} {...over} />,
);
const btn = (m: string, text: string) => new RegExp(`<button[^>]*>${text}</button>`).exec(m)?.[0];

describe("the Portfolio tab is a paste sheet", () => {
  const m = render();
  it("every field of the portfolio form is there, in the form's order, each with its own Copy button", () => {
    const labels = ["Title", "Slug", "Short description", "Full description", "Project image", "Technologies (comma separated)", "Category", "Status", "Start date", "End date", "Live URL", "GitHub URL", "App Store URL", "Google Play URL", "Featured", "Published", "Sort order", "SEO title", "SEO description", "Video link"];
    let at = -1;
    for (const l of labels) { const i = m.indexOf(`>${l}</label>`) >= 0 ? m.indexOf(`>${l}</label>`) : m.indexOf(`>${l}<`); expect(i, l).toBeGreaterThan(at); at = i; }
    expect((m.match(/aria-label="Copy [^"]+"/g) ?? []).length).toBeGreaterThanOrEqual(labels.length);
    expect(m).toContain('aria-label="Copy Full description"');
    expect(m).toContain('aria-label="Copy SEO title"');
  });
  it("the full description keeps its line breaks and uppercase sections inside an editable text area", () => {
    const ta = /<textarea id="pf-full"[^>]*>([\s\S]*?)<\/textarea>/.exec(m)![1]!;
    expect(ta).toContain("\nPROBLEM\nWriting up work gets skipped.\n\nSYSTEM\nA CLI reads the project.\n\nIt drafts the entry.");
    for (const h of ["PROBLEM", "SYSTEM", "EVIDENCE", "RESULT", "WHAT I LEARNED", "LIMITS", "LINKS"]) expect(ta).toContain(`\n${h}\n`);
    expect(m).toMatch(/<textarea id="pf-full"[^>]*whitespace-pre-wrap/);
  });
  it("shows it is a draft: Featured and Published are unticked and Sort order is 0", () => {
    expect(m).toContain("unticked (this keeps it a draft)");
    expect(m).toMatch(/id="pf-sortOrder"[^>]*>0</);
  });
  it("limits are enforced on the SEO fields and the short description, with a counter", () => {
    expect(m).toMatch(/id="pf-seot"[^>]*maxLength="60"/);
    expect(m).toMatch(/id="pf-seod"[^>]*maxLength="160"/);
    expect(m).toMatch(/id="pf-short"[^>]*maxLength="300"/);
    expect(m).toMatch(/\d+ of 60 characters/);
  });
  it("status 'launched' is not selectable without a live URL", () => {
    expect(/<option value="launched"[^>]*>/.exec(m)?.[0]).toMatch(/\sdisabled=""/);
    expect(/<option value="active"[^>]*>/.exec(m)?.[0]).not.toMatch(/disabled/);
  });
});

describe("gallery: order and alt text", () => {
  const m = render();
  it("lists every screenshot in order with its alt text, and marks generic alt text", () => {
    expect(m.indexOf("1. <code")).toBeLessThan(m.indexOf("2. <code"));
    expect(m).toContain("media/screenshot-02.png");
    expect(m).toContain("The dashboard listing three drafts with their status");
    expect(m).toContain("Screenshot of the home page"); // the unseen one, with generic alt text
    expect(m).toMatch(/>generic</);
    expect(m).toMatch(/>project image</);
    expect(m).toContain('aria-label="Copy alt text 1"');
    expect(m).toContain('aria-label="Move image 1 down"');
    expect(/<button[^>]*aria-label="Move image 1 up"[^>]*>/.exec(m)?.[0]).toMatch(/\sdisabled=""/); // the first cannot go up
  });
  it("shows the thumbnails", () => expect(m).toContain('src="https://img/media/screenshot-02.png"'));
});

describe("warnings for what is still to fill", () => {
  it("lists the video placeholder, missing live URL and generic alt text before you publish", () => {
    const m = render();
    expect(m).toContain("Before you publish");
    expect(m).toMatch(/Replace &lt;VIDEO_LINK&gt; with the real link before you publish\./);
    expect(m).toMatch(/1 gallery image has generic alt text/);
    expect(m).toMatch(/No live URL was verified/);
  });
  it("no warnings section when nothing is left to do", () => {
    const clean: PortfolioDraft = { long: { ...draft.long, videoUrl: "https://youtu.be/x", fullDescription: draft.long.fullDescription.replace("<VIDEO_LINK>", "https://youtu.be/x"), gallery: [{ file: "media/screenshot-02.png", alt: "The dashboard listing three drafts with their status" }], liveUrl: "https://proj.example.com", status: "launched" }, short: draft.short };
    expect(render({ draft: clean })).not.toContain("Before you publish");
  });
});

describe("exports and saving", () => {
  it("offers Copy all, Markdown and JSON", () => {
    const m = render();
    for (const t of ["Copy all", "Download Markdown", "Download JSON"]) expect(btn(m, t), t).toBeTruthy();
  });
  it("with no portfolio connected there is no save button (nothing could be published)", () => expect(btn(render(), "Save as draft to my portfolio")).toBeUndefined());
  it("with a portfolio connected it offers 'Save as draft', never 'Publish'", () => {
    const m = render({ mode: "supabase" });
    expect(btn(m, "Save as draft to my portfolio")).toBeTruthy();
    expect(btn(m, "Save both as drafts")).toBeTruthy();
    expect(m).not.toMatch(/>Publish (now|to my portfolio|live)</i);
  });
  it("the read-only demo can copy and export but not save, rewrite or edit", () => {
    const m = render({ readOnly: true, mode: "supabase" });
    expect(btn(m, "Copy all")).toBeTruthy();
    expect(btn(m, "Save as draft to my portfolio")).toBeUndefined();
    expect(m).not.toContain("Rewrite this");
    expect(/<textarea id="pf-full"[^>]*>/.exec(m)?.[0]).toMatch(/\sdisabled=""/);
  });
  it("shows when a version was saved", () => {
    const m = render({ mode: "supabase", published: { long: "2026-11-24T10:00:00Z" }, clock: { tz: "Europe/London", now: new Date("2026-11-25T12:00:00Z") } });
    expect(m).toMatch(/Saved as a draft .*2026/);
  });
});
