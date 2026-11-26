import { describe, expect, it } from "vitest";
import { CVEntrySchema, MasterCVSchema, PortfolioEntrySchema, deriveShortPortfolio, normalizePortfolio, portfolioSlugFor, portfolioToMdx, type CVEntry, type PortfolioEntry } from "@shipnote/shared";
import { mergeCV } from "./cv";

const long: PortfolioEntry = {
  title: "Habit Tracker", slug: "habit-tracker",
  summary: "A two-page Next.js app showing daily habits with streaks. It also draws a weekly completion bar chart from plain divs. The data lives in one module so it can be swapped for a database later, and every page is a server component with no client state at all.",
  problem: "I wanted a small fixture app.", solution: "Server components and static data.", stack: ["Next.js"],
  highlights: ["No chart library", "Derived counts", "Minimal deps", "Fixed port"], links: { live: null, repo: null }, images: ["media/a.png", "media/b.png"],
};

describe("portfolio versions", () => {
  it("an older single entry becomes the long version and gets a derived short one", () => {
    const d = normalizePortfolio(long);
    expect(d.long).toEqual(long);
    expect(d.short.summary.length).toBeLessThanOrEqual(240);
    expect(d.short.summary.endsWith(".")).toBe(true);
    expect(d.short.problem).toBe("");
    expect(d.short.solution).toBe("");
    expect(d.short.highlights).toHaveLength(3);
    expect(d.short.images).toEqual(["media/a.png"]);
    expect(d.short.slug).toBe("habit-tracker");
  });
  it("keeps the current {short, long} shape as is", () => {
    const short = { ...long, summary: "Tiny.", problem: "", solution: "" };
    expect(normalizePortfolio({ short, long })).toEqual({ short, long });
  });
  it("rejects garbage", () => expect(() => normalizePortfolio({ nope: 1 })).toThrow());
  it("derives a short summary even when the first sentence is long", () => {
    const s = deriveShortPortfolio({ ...long, summary: "x".repeat(400) });
    expect(s.summary).toHaveLength(240);
  });
  it("MDX leaves out empty sections, so a short entry has no blank Problem or Solution", () => {
    const mdx = portfolioToMdx(normalizePortfolio(long).short);
    expect(mdx).not.toContain("## Problem");
    expect(mdx).not.toContain("## Solution");
    expect(mdx).toContain("## Highlights");
    expect(portfolioToMdx(long)).toContain("## Problem\nI wanted a small fixture app.");
  });
  it("gives the short version its own slug so both can be stored side by side", () => {
    expect(portfolioSlugFor(long, "long")).toBe("habit-tracker");
    expect(portfolioSlugFor(long, "short")).toBe("habit-tracker-short");
    expect(PortfolioEntrySchema.parse(long).slug).toBe("habit-tracker");
  });
});

describe("CV bullet sets", () => {
  const sets = [
    { style: "balanced" as const, bullets: ["Built A.", "Shipped B."] },
    { style: "technical" as const, bullets: ["Wrote C in TypeScript."] },
    { style: "concise" as const, bullets: ["Built D."] },
  ];
  it("an older entry without alternatives still parses", () => {
    const e = CVEntrySchema.parse({ name: "X", bullets: ["Did x."] });
    expect(e.alternatives).toEqual([]);
  });
  it("keeps the alternatives on the project entry", () => {
    const e = CVEntrySchema.parse({ name: "X", bullets: sets[0]!.bullets, alternatives: sets });
    expect(e.alternatives).toHaveLength(3);
  });
  it("only the chosen bullets reach the master CV, never the alternatives", () => {
    const base = MasterCVSchema.parse({ name: "Ada" });
    const entry: CVEntry = CVEntrySchema.parse({ name: "X", bullets: ["Combined one.", "Combined two."], alternatives: sets });
    const merged = mergeCV(base, [entry]);
    expect(merged.projects[0]).not.toHaveProperty("alternatives");
    expect(merged.projects[0]!.bullets).toEqual(["Combined one.", "Combined two."]);
    expect(MasterCVSchema.parse(merged).projects[0]).not.toHaveProperty("alternatives");
  });
});
