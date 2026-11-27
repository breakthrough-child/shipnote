import { describe, expect, it } from "vitest";
import { CVEntrySchema, MasterCVSchema, PortfolioEntrySchema, normalizePortfolio, portfolioSlugFor, type CVEntry } from "@shipnote/shared";
import { mergeCV } from "./cv";

// the previous portfolio shape ({short, long} of title/summary/problem/solution entries) still loads, converted to the new format
const previous = {
  title: "Habit Tracker", slug: "habit-tracker", summary: "A two-page Next.js app showing daily habits with streaks.", problem: "I wanted a small fixture app.", solution: "Server components and static data.",
  stack: ["Next.js"], highlights: ["No chart library"], links: { live: null, repo: null }, images: ["media/a.png", "media/b.png"],
};

describe("portfolio versions", () => {
  it("an older draft is converted to the new entry format, as a draft", () => {
    const d = normalizePortfolio({ short: { ...previous, summary: "Tiny.", problem: "", solution: "", highlights: [] }, long: previous });
    expect(PortfolioEntrySchema.safeParse(d.long).success).toBe(true);
    expect(d.long).toMatchObject({ slug: "habit-tracker", technologies: ["Next.js"], projectImage: "media/a.png", status: "active", published: false, featured: false, sortOrder: 0 });
    expect(d.long.fullDescription).toContain("PROBLEM\nI wanted a small fixture app.");
    expect(d.short.slug).toBe("habit-tracker");
  });
  it("rejects garbage", () => expect(() => normalizePortfolio({ nope: 1 })).toThrow());
  it("gives the short version its own slug so both can be stored side by side", () => {
    expect(portfolioSlugFor({ slug: "habit-tracker" }, "long")).toBe("habit-tracker");
    expect(portfolioSlugFor({ slug: "habit-tracker" }, "short")).toBe("habit-tracker-short");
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
