import { describe, expect, it } from "vitest";
import type { LinkedInStyle } from "@shipnote/shared";
import { MATCH_MARGIN, MATCH_MIN, matchPostedVariant, parsePostLink, postedAtFromUrn, similarity, urnFromUrl, words } from "./matchPost";

/**
 * Regression: the first 0004 marked the wrong variant as published, because it trusted the old `selected` field (which
 * only recorded which tab was highlighted when the draft was last saved). Which variant was posted must be decided by
 * comparing the text that was posted with each variant, never by position or by `selected`.
 */
const story = `This is for the developers who barely have the spare time to update their socials and portfolios after shipping something. I kept finishing projects and then never writing them up, so the work stayed invisible. Shipnote reads a finished project on your own machine, runs the app, captures real screenshots, and drafts a briefing, three LinkedIn posts, a portfolio entry and a CV line from what is actually in the code. You review every word before anything is published, and it only ever creates posts, it never touches your profile. There is a live demo on a small habit tracker app, so you can see the output without an account.

https://shipnote.example.app`;
const technical = `One choice in this tool I would defend in review: secrets are unreachable from the browser. The Anthropic key is encrypted with AES-256-GCM before it is stored, and only the server role can ever read the ciphertext, because the table has row level security enabled with no policies at all. LinkedIn tokens follow the same rule. Everything generated happens in a single structured call, so the cost is known before it is spent, and the command line asks before it spends anything.`;
const short = `Shipnote is a CLI and dashboard that reads a finished project, captures screenshots and drafts your briefing, LinkedIn posts, portfolio entry and CV line. You approve every word.`;
const variants: Array<{ style: LinkedInStyle; text: string }> = [{ style: "story", text: story }, { style: "technical", text: technical }, { style: "short", text: short }];

/** What the public LinkedIn page shows for a posted `story`: hashtags added, the link rewritten as a lnkd.in short link, extra blank lines. */
const postedStory = story.replace("\n\nhttps://shipnote.example.app", "\n#BuildInPublic #DeveloperTools #AI\n \n\nhttps://lnkd.in/e9pRMegs");

describe("which variant was posted? decided by content", () => {
  it("finds the story even though LinkedIn added hashtags and rewrote the link (the real bug)", () => {
    const r = matchPostedVariant(postedStory, variants);
    expect(r.style).toBe("story");
    expect(r.verdict).toBe("match");
    expect(r.scores.story).toBeGreaterThan(0.95);
    expect(r.scores.technical).toBeLessThan(0.1);
  });

  it("an exact copy of each variant matches that variant", () => {
    for (const v of variants) expect(matchPostedVariant(v.text, variants).style).toBe(v.style);
  });

  it("does not depend on position: reorder the variants and the answer is the same", () => {
    const reversed = [...variants].reverse();
    expect(matchPostedVariant(postedStory, reversed).style).toBe("story");
    expect(matchPostedVariant(technical, reversed).style).toBe("technical");
    expect(matchPostedVariant(short, [variants[2]!, variants[0]!, variants[1]!]).style).toBe("short");
  });

  it("never falls back to the first variant, nor to anything else, when the text matches none", () => {
    const r = matchPostedVariant("Completely different words about gardening, soil and tomatoes, written on another day entirely.", variants);
    expect(r.style).toBeNull();
    expect(r.verdict).toBe("no_match");
  });

  it("ignores case, punctuation, whitespace, links and hashtags", () => {
    const messy = story.toUpperCase().replace(/\./g, " ...").replace(/\s+/g, "  ") + "\n\n#One #Two\nhttps://example.com/x?y=1";
    expect(matchPostedVariant(messy, variants).style).toBe("story");
    expect(words("Hello, WORLD!  https://x.y/z #tag @someone")).toEqual(["hello", "world", "someone"]);
  });

  it("tolerates a small edit after posting", () => {
    const edited = postedStory.replace("I kept finishing projects and then never writing them up, so the work stayed invisible.", "I kept finishing projects and never wrote them up.");
    const r = matchPostedVariant(edited, variants);
    expect(r.style).toBe("story");
    expect(r.scores.story).toBeGreaterThan(MATCH_MIN);
  });

  it("two near-identical variants are AMBIGUOUS: nothing is chosen", () => {
    const twin = story.replace("There is a live demo", "There is also a live demo");
    const r = matchPostedVariant(postedStory, [{ style: "story", text: story }, { style: "technical", text: twin }, { style: "short", text: short }]);
    expect(r.style).toBeNull();
    expect(r.verdict).toBe("ambiguous");
    expect(r.best - r.second).toBeLessThan(MATCH_MARGIN);
  });

  it("identical variants are ambiguous too", () => {
    const r = matchPostedVariant(story, [{ style: "story", text: story }, { style: "technical", text: story }]);
    expect(r.style).toBeNull();
    expect(r.verdict).toBe("ambiguous");
  });

  it("a weak partial overlap is not enough", () => {
    const r = matchPostedVariant("Shipnote is a CLI and dashboard.", [{ style: "story", text: story }, { style: "technical", text: technical }]);
    expect(r.style).toBeNull();
  });

  it("no text, nothing chosen", () => {
    expect(matchPostedVariant(null, variants).verdict).toBe("no_text");
    expect(matchPostedVariant("  #only #hashtags https://x.y ", variants).style).toBeNull();
  });

  it("works for a very short post that equals the short variant", () => {
    const tiny = [{ style: "story" as const, text: story }, { style: "short" as const, text: "Shipped a small tool today." }];
    expect(matchPostedVariant("Shipped a small tool today. #buildinpublic", tiny).style).toBe("short");
  });

  it("similarity is symmetric and bounded", () => {
    expect(similarity(story, story)).toBe(1);
    expect(similarity(story, technical)).toBeCloseTo(similarity(technical, story), 10);
    expect(similarity("", story)).toBe(0);
  });
});

describe("LinkedIn post links", () => {
  const SHIPNOTE = "https://www.linkedin.com/feed/update/urn:li:ugcPost:7530944586077306881/";
  it("reads the post id from a link", () => {
    expect(urnFromUrl(SHIPNOTE)).toBe("urn:li:ugcPost:7530944586077306881");
    expect(urnFromUrl("https://www.linkedin.com/feed/update/urn%3Ali%3Ashare%3A7123456789012345678/")).toBe("urn:li:share:7123456789012345678");
    expect(urnFromUrl("https://example.com")).toBeNull();
    expect(urnFromUrl(null)).toBeNull();
  });
  it("recovers the real posting time from the id (not the time of the last save)", () => {
    expect(postedAtFromUrn("urn:li:ugcPost:7530944586077306881")!.toISOString()).toBe("2026-11-24T10:45:07.505Z");
    expect(postedAtFromUrn("urn:li:ugcPost:7530683626582130688")!.toISOString()).toBe("2026-11-23T17:28:09.913Z");
    expect(postedAtFromUrn("urn:li:share:123456789012")).toBeNull(); // implausible date: ignored
    expect(postedAtFromUrn(null)).toBeNull();
  });
  it("accepts a LinkedIn post link and normalizes it", () => {
    expect(parsePostLink(`  ${SHIPNOTE}?utm_source=share  `)).toEqual({ url: SHIPNOTE, urn: "urn:li:ugcPost:7530944586077306881" });
  });
  it("refuses anything that is not a LinkedIn post link, with a plain reason", () => {
    expect(() => parsePostLink("not a link")).toThrow(/doesn't look like a link/);
    expect(() => parsePostLink("https://example.com/feed/update/urn:li:share:7123456789012345678/")).toThrow(/isn't a linkedin\.com link/);
    expect(() => parsePostLink("https://evil-linkedin.com/feed/update/urn:li:share:7123456789012345678/")).toThrow(/isn't a linkedin\.com link/);
    expect(() => parsePostLink("http://www.linkedin.com/feed/update/urn:li:share:7123456789012345678/")).toThrow(/linkedin\.com link/);
    expect(() => parsePostLink("https://www.linkedin.com/in/someone")).toThrow(/doesn't point to a LinkedIn post/);
  });
});
