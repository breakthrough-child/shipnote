import { describe, expect, it } from "vitest";
import { SITE_DESCRIPTION, SITE_NAME, SITE_TITLE, SOCIAL_TITLE, TITLE_TEMPLATE } from "./seo";

describe("search result title and description", () => {
  it("the title fits in a search result (60 characters), leads with the keywords and ends with the brand", () => {
    expect(SITE_TITLE.length).toBeLessThanOrEqual(60);
    expect(SITE_TITLE.length).toBeGreaterThanOrEqual(40);
    expect(SITE_TITLE.startsWith("Turn Finished Projects")).toBe(true);
    expect(SITE_TITLE.endsWith(`| ${SITE_NAME}`)).toBe(true);
    for (const w of ["LinkedIn", "CV"]) expect(SITE_TITLE).toContain(w);
  });
  it("the description fits (155 characters) and names what it does", () => {
    expect(SITE_DESCRIPTION.length).toBeLessThanOrEqual(155);
    expect(SITE_DESCRIPTION.length).toBeGreaterThanOrEqual(110);
    for (const w of ["LinkedIn", "portfolio", "CV", "screenshots"]) expect(SITE_DESCRIPTION).toContain(w);
  });
  it("is not stuffed: no repeated words in the title, no hype", () => {
    const words = SITE_TITLE.toLowerCase().replace(/[^a-z ]/g, " ").split(/\s+/).filter((w) => w.length > 3);
    expect(new Set(words).size).toBe(words.length);
    expect(`${SITE_TITLE} ${SITE_DESCRIPTION}`).not.toMatch(/\b(best|ultimate|revolutionary|amazing|#1|free)\b/i);
  });
  it("sub-pages get 'Page | Shipnote', and the share title is not just the brand", () => {
    expect(TITLE_TEMPLATE).toBe("%s | Shipnote");
    expect(SOCIAL_TITLE.toLowerCase()).toContain("linkedin");
    expect(SOCIAL_TITLE).not.toBe(SITE_NAME);
  });
});
