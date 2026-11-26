import { describe, expect, it } from "vitest";
import { MasterCVSchema, portfolioToMdx, type CVEntry, type PortfolioEntry } from "@shipnote/shared";
import { cvHtml, mergeCV, renderCvPdf } from "./cv";
import { mapEntry } from "./portfolio";

const entry: PortfolioEntry = {
  title: "Habit Tracker", slug: "habit-tracker", summary: "s", problem: "p", solution: "x", stack: ["Next.js"], highlights: ["a", "b"],
  links: { live: null, repo: "https://github.com/a/b" }, images: ["media/screenshot-01.png"],
};
const cv = MasterCVSchema.parse({
  name: "Ada Lovelace", headline: "Engineer", contact: ["ada@example.com"], summary: "Builds things.",
  experience: [{ company: "Acme", role: "Dev", dates: "2020-2024", bullets: ["Shipped x"] }],
  projects: [{ name: "Old", bullets: ["Did old"] }], skills: ["TypeScript"],
});
const proj = (name: string): CVEntry => ({ name, role: "", dates: "", url: null, bullets: [`Built ${name}`], tech: ["Next.js"], alternatives: [] });

describe("portfolio", () => {
  it("exports MDX with front matter and sections", () => {
    const mdx = portfolioToMdx(entry);
    expect(mdx).toMatch(/^---\n/);
    expect(mdx).toContain('"slug": "habit-tracker"');
    expect(mdx).toContain("## Highlights\n- a\n- b");
  });
  it("maps fields to a custom table schema", () => {
    expect(mapEntry(entry, { name: "title", tags: "stack", body: "solution" })).toEqual({ name: "Habit Tracker", tags: ["Next.js"], body: "x" });
  });
  it("defaults to all fields when no mapping is given", () => {
    expect(Object.keys(mapEntry(entry, {}))).toContain("highlights");
  });
});

describe("cv", () => {
  it("places new projects first, in accepted order, without duplicating", () => {
    const merged = mergeCV(cv, [proj("B"), proj("A")]);
    expect(merged.projects.map((p) => p.name)).toEqual(["B", "A", "Old"]);
    expect(mergeCV(merged, [proj("Old")]).projects.map((p) => p.name)).toEqual(["Old", "B", "A"]);
  });
  it("renders single-column ATS-safe HTML (no tables or images) and escapes input", () => {
    const html = cvHtml({ ...cv, summary: "<script>alert(1)</script>" });
    expect(html).not.toMatch(/<table|<img/);
    expect(html).not.toContain("<script>");
    expect(html).toContain("Ada Lovelace");
  });
  it("renders a real PDF", async () => {
    const pdf = await renderCvPdf(mergeCV(cv, [proj("Habit Tracker")]));
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdf.length).toBeGreaterThan(5000);
  }, 60_000);
});
