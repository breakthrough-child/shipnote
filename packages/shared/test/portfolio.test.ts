import fs from "node:fs";
import { describe, expect, it } from "vitest";
import {
  PortfolioEntrySchema, SECTION_HEADINGS, VIDEO_PLACEHOLDER, assemblePortfolio, buildFullDescription, claimsDeployment, clampText, factsToText, isGenericAlt,
  normalizePortfolio, placeholdersIn, portfolioHonestyIssues, portfolioPasteFields, portfolioToMarkdown, portfolioWarnings, resolveStatus, shortVersionOf, splitFullDescription,
  toPlainText, PortfolioFactsSchema, type PortfolioModelParts, type PortfolioSections,
} from "../src/index";

const facts = (over: Record<string, unknown> = {}) => PortfolioFactsSchema.parse({ commitCount: 31, firstCommitDate: "2026-10-26", lastCommitDate: "2026-10-27", repoUrl: "https://github.com/me/proj", screenshotCount: 3, tagCount: 2, tags: ["v1.0.1", "v1.0.0"], testFiles: 4, testCases: 22, ...over });
const live = { url: "https://proj.example.com", status: 200 };
const SOURCE = "README: a small app. The test suite has 22 tests. Coverage target 80%. See https://gitlab.com/me/proj/-/issues/2 for the issue.";

const sections = (over: Partial<PortfolioSections> = {}): PortfolioSections => ({
  context: "Personal project, 31 commits from 2026-10-26 to 2026-10-27. Not deployed: there is no live app.",
  problem: "Writing up finished work gets skipped, so it stays invisible.",
  system: "A CLI reads the project, runs it, and drafts the entry.",
  evidence: "- 31 commits between 2026-10-26 and 2026-10-27.\n- 22 test cases are defined across 4 test files (counted, not run).",
  result: "The loop works end to end on one small project.",
  learned: "- Check what the tool claims against what is verified.",
  limits: "- Not deployed.\n- The tests were counted, not run.\n- One project, no outside users.",
  links: "Code: https://github.com/me/proj\nDemo video: <VIDEO_LINK>",
  ...over,
});
const honesty = (o: { sections?: Partial<PortfolioSections>; facts?: ReturnType<typeof facts>; short?: string; seoTitle?: string; seoDescription?: string; source?: string } = {}) =>
  portfolioHonestyIssues({ title: "Proj", shortDescription: o.short ?? "A CLI that turns a finished project into a draft entry, and a person approves it.", seoTitle: o.seoTitle ?? "Proj: finished work as a draft entry", seoDescription: o.seoDescription ?? "A CLI that drafts a portfolio entry from a project.", sections: sections(o.sections), facts: o.facts ?? facts(), sourceText: o.source ?? SOURCE });

describe("the real Relay sheet is the format", () => {
  const md = fs.readFileSync(new URL("../../../docs/examples/portfolio-relay.md", import.meta.url), "utf8");
  const block = /\*\*Full description\*\*[^\n]*\n```\n([\s\S]*?)\n```/.exec(md)![1]!;
  const parts = splitFullDescription(block);
  it("has the required sections in the required order", () => {
    expect(parts.order).toEqual(["PROBLEM", "SYSTEM", "EVIDENCE", "RESULT", "WHAT I LEARNED", "LIMITS", "LINKS"]);
    expect([...SECTION_HEADINGS]).toEqual(parts.order);
    expect(parts.context).toMatch(/Not deployed/);
    expect(parts.limits).toMatch(/Not deployed/);
    expect(parts.links).toContain("<YOUTUBE_LINK>");
  });
  it("is rebuilt byte for byte by buildFullDescription (our format IS the reference format)", () => {
    expect(buildFullDescription({ context: parts.context!, problem: parts.problem!, system: parts.system!, evidence: parts.evidence!, result: parts.result!, learned: parts.learned!, limits: parts.limits!, links: parts.links! })).toBe(block);
  });
  it("the sheet's own field order is the order of portfolioPasteFields", () => {
    const labelsInSheet = [...md.matchAll(/^\*\*(Title|Slug|Short description|Full description|Technologies|Category|Status|Start date|End date|Live URL|GitHub URL|App Store URL|Google Play URL|Featured|Published|Sort order|SEO title|SEO description)\b/gm)].map((m) => m[1]);
    const e = assemblePortfolio({ title: "x", shortDescription: "x", category: "x", technologies: [], seoTitle: "x", seoDescription: "x", sections: sections() }, { slug: "x", facts: facts(), screenshots: [] }).long;
    const ours = portfolioPasteFields(e).map((f) => f.label).filter((l) => labelsInSheet.some((s) => l.startsWith(s!)));
    expect(ours.map((l) => l.split(" (")[0])).toEqual(labelsInSheet.map((l) => l));
  });
});

describe("plain text, line breaks preserved", () => {
  it("removes Markdown but keeps line breaks, blank lines and dash bullets", () => {
    const md = "## Heading\n**Bold** and *italic* and `code` and [a link](https://x.io/a)\n\n* one\n* two\n\n```js\nconst a = 1;\n```";
    const out = toPlainText(md);
    expect(out).toBe("Heading\nBold and italic and code and a link (https://x.io/a)\n\n- one\n- two\n\nconst a = 1;");
    expect(out).not.toMatch(/\*\*|`|\]\(|^#/m);
  });
  it("keeps placeholders and underscores in names intact", () => {
    expect(toPlainText("Demo video: <VIDEO_LINK>\nuse snake_case_names")).toBe("Demo video: <VIDEO_LINK>\nuse snake_case_names");
  });
  it("sections are separated by one blank line and each heading is directly above its text", () => {
    const d = buildFullDescription(sections());
    expect(d.split("\n\n")).toHaveLength(8);
    expect(d).toMatch(/\n\nPROBLEM\nWriting up/);
    expect(d.indexOf("PROBLEM")).toBeLessThan(d.indexOf("SYSTEM"));
    expect(d.indexOf("LIMITS")).toBeLessThan(d.indexOf("LINKS"));
    expect(d).not.toMatch(/\n{3,}/);
  });
  it("round-trips through splitFullDescription", () => {
    const s = sections();
    const back = splitFullDescription(buildFullDescription(s));
    expect(back).toMatchObject({ context: s.context, problem: s.problem, system: s.system, evidence: s.evidence, result: s.result, learned: s.learned, limits: s.limits, links: s.links });
  });
});

describe("status rule: launched ONLY with a verified live URL", () => {
  const base = { lastCommitDate: "2026-10-27", now: new Date("2026-11-01T00:00:00Z") };
  it("never launched without a verified URL, whatever the model says", () => {
    expect(resolveStatus("launched", { ...base, verifiedLiveUrl: null })).toBe("active");
    expect(resolveStatus(undefined, { ...base, verifiedLiveUrl: null })).toBe("active");
    expect(resolveStatus("nonsense", { ...base, verifiedLiveUrl: null })).toBe("active");
  });
  it("launched with a verified URL", () => {
    expect(resolveStatus("launched", { ...base, verifiedLiveUrl: "https://a.b" })).toBe("launched");
    expect(resolveStatus(undefined, { ...base, verifiedLiveUrl: "https://a.b" })).toBe("launched");
    expect(resolveStatus("active", { ...base, verifiedLiveUrl: "https://a.b" })).toBe("active");
  });
  it("archived only when the last commit is over a year old", () => {
    expect(resolveStatus("archived", { ...base, verifiedLiveUrl: null })).toBe("active");
    expect(resolveStatus("archived", { verifiedLiveUrl: null, lastCommitDate: "2024-01-01", now: new Date("2026-11-01T00:00:00Z") })).toBe("archived");
  });
});

describe("honesty rules", () => {
  it("a clean entry has no issues", () => expect(honesty()).toEqual([]));

  it("EVIDENCE with an invented number is rejected, with the number named", () => {
    const issues = honesty({ sections: { evidence: "- 97.32% line coverage.\n- 8 new tests." } });
    expect(issues.join(" ")).toMatch(/EVIDENCE contains numbers.*97\.32.*8/);
  });
  it("EVIDENCE numbers that come from the facts or the project's own text pass", () => {
    expect(honesty({ sections: { evidence: "- 31 commits.\n- 22 test cases defined.\n- The README sets an 80% coverage target." } })).toEqual([]);
  });
  it("with no numbers, EVIDENCE can say what was verified instead", () => {
    expect(honesty({ sections: { evidence: "No timings, coverage or CI results exist in the project. Verified: the app starts and 3 screenshots were captured." } })).toEqual([]);
  });
  it("numbers inside links are not mistaken for evidence", () => {
    expect(honesty({ sections: { evidence: "- The issue is at https://gitlab.com/me/proj/-/issues/2." } })).toEqual([]);
  });
  it("a rewrite may keep numbers that were vetted before", () => {
    expect(portfolioHonestyIssues({ title: "P", shortDescription: "A thing.", seoTitle: "P", seoDescription: "P", sections: sections({ evidence: "- 97.32% line coverage." }), facts: facts(), sourceText: SOURCE, vettedNumbers: ["97.32"] })).toEqual([]);
  });

  it("claims of deployment, production or users are rejected when no live URL was verified", () => {
    for (const bad of ["It is live and in production.", "Deployed to Vercel.", "Used by 500 users.", "It went live in October.", "Production-ready."]) {
      expect(honesty({ sections: { result: bad } }).join(" "), bad).toMatch(/claims deployment|users/);
    }
  });
  it("saying it is NOT deployed or has no users is fine", () => {
    expect(honesty({ sections: { result: "Not deployed. It has no users and was never in production.", limits: "- Not deployed.\n- No outside users.\n- Runs only locally." } })).toEqual([]);
    expect(claimsDeployment("There is no live app and it was not deployed.")).toBeNull();
    expect(claimsDeployment("The app is live at the demo link.")).not.toBeNull();
  });
  it("must state plainly that it is not deployed when nothing was verified", () => {
    const issues = honesty({ sections: { context: "Personal project from 2026-10-26.", limits: "- The tests were counted, not run.\n- One project only, no outside feedback." } });
    expect(issues.join(" ")).toMatch(/must state plainly that the project is not deployed/);
  });
  it("with a verified live URL, deployment may be stated, but invented users still may not", () => {
    const f = facts({ liveUrl: live });
    expect(honesty({ facts: f, sections: { context: "Personal project. Live at https://proj.example.com.", limits: "- One project, no outside feedback or load testing.", links: "Code: https://github.com/me/proj" }, source: `${SOURCE} https://proj.example.com` })).toEqual([]);
    expect(honesty({ facts: f, sections: { context: "Personal project, live now.", result: "Over 2,000 users signed up.", limits: "- No load testing was done.\n- One project." } }).join(" ")).toMatch(/users/);
  });
  it("LIMITS must exist and say something", () => {
    expect(honesty({ sections: { limits: "" } }).join(" ")).toMatch(/limits section is empty/);
    expect(honesty({ sections: { limits: "- n/a" } }).join(" ")).toMatch(/LIMITS must say/);
  });
  it("links must be real: one that is not in the project is rejected and should be a placeholder", () => {
    expect(honesty({ sections: { result: "See https://made-up.example.org/case-study." } }).join(" ")).toMatch(/not in the project.*made-up\.example\.org.*placeholder/);
    expect(honesty({ sections: { result: "See https://gitlab.com/me/proj/-/issues/2 and https://github.com/me/proj." } })).toEqual([]);
  });
  it("keeps the banned-hype, emoji and hashtag checks", () => {
    expect(honesty({ sections: { result: "An exciting, seamless tool." } }).join(" ")).toMatch(/hype/);
    expect(honesty({ short: "A tool 🚀 for devs." }).join(" ")).toMatch(/emoji/);
    expect(honesty({ sections: { result: "Great #buildinpublic." } }).join(" ")).toMatch(/hashtags/);
  });
  it("short description is one sentence; SEO fields respect their limits", () => {
    expect(honesty({ short: "A tool. It does things." }).join(" ")).toMatch(/one sentence/);
    expect(honesty({ seoTitle: "x".repeat(61) }).join(" ")).toMatch(/seoTitle is 61/);
    expect(honesty({ seoDescription: "x".repeat(161) }).join(" ")).toMatch(/seoDescription is 161/);
    expect(honesty({ seoTitle: "x".repeat(60), seoDescription: "y".repeat(160) })).toEqual([]);
  });
});

const parts = (over: Partial<PortfolioModelParts> = {}): PortfolioModelParts => ({
  title: "Proj", shortDescription: "A CLI that turns a finished project into a draft entry, and a person approves it.", category: "Developer tools", technologies: ["TypeScript", "Node.js", "TypeScript"],
  status: "launched", seoTitle: "Proj: finished work as a draft entry", seoDescription: "A CLI that drafts a portfolio entry from a project.", sections: { ...sections() }, summary: "Reads a project.\nRuns it.\nDrafts the entry.\nA person approves.\nExtra line that is dropped.", ...over,
});
const shots = [{ file: "media/screenshot-01.png", caption: "Home", route: "/" }, { file: "media/screenshot-02.png", caption: "Dashboard", route: "/dashboard" }, { file: "media/screenshot-03.png", caption: "Settings", route: "/settings" }];

describe("assembling the entry", () => {
  const draft = (p = parts(), f = facts()) => assemblePortfolio(p, { slug: "proj", facts: f, screenshots: shots, sourceText: SOURCE });

  it("produces an entry with every field, valid against the schema, as a DRAFT", () => {
    const { long } = draft();
    expect(PortfolioEntrySchema.safeParse(long).success).toBe(true);
    expect(Object.keys(long).sort()).toEqual(["appStoreUrl", "category", "endDate", "featured", "fullDescription", "gallery", "liveUrl", "playStoreUrl", "projectImage", "published", "repoUrl", "seoDescription", "seoTitle", "shortDescription", "slug", "sortOrder", "startDate", "status", "technologies", "title", "videoUrl"].sort());
    expect(long).toMatchObject({ featured: false, published: false, sortOrder: 0 });
  });
  it("status is active when nothing was verified, even if the model says launched", () => {
    expect(draft(parts({ status: "launched" })).long).toMatchObject({ status: "active", liveUrl: null });
  });
  it("status is launched, with the URL, only when a live URL was verified", () => {
    expect(draft(parts({ status: "launched" }), facts({ liveUrl: live })).long).toMatchObject({ status: "launched", liveUrl: "https://proj.example.com" });
    expect(draft(parts(), facts({ liveUrl: live })).long.fullDescription).toContain("Live app: https://proj.example.com");
  });
  it("an unverified URL is never the live URL", () => {
    const { long } = draft(parts(), facts({ unverifiedUrl: "https://maybe.example.com" }));
    expect(long.liveUrl).toBeNull();
    expect(long.fullDescription).not.toContain("maybe.example.com");
  });
  it("dates come from the git history and links from the facts", () => {
    const { long } = draft();
    expect(long).toMatchObject({ startDate: "2026-10-26", endDate: "2026-10-27", repoUrl: "https://github.com/me/proj", appStoreUrl: null, playStoreUrl: null });
    expect(draft(parts(), facts({ firstCommitDate: null, lastCommitDate: null })).long).toMatchObject({ startDate: null, endDate: null });
  });
  it("the video is a clear placeholder unless a real link exists", () => {
    expect(draft().long).toMatchObject({ videoUrl: VIDEO_PLACEHOLDER });
    expect(draft().long.fullDescription).toMatch(/Demo video: <VIDEO_LINK>$/);
    expect(draft(parts(), facts({ videoUrl: "https://youtu.be/abc123" })).long).toMatchObject({ videoUrl: "https://youtu.be/abc123" });
  });
  it("LINKS: unknown extra links become explicit placeholders; real ones are kept", () => {
    const { long } = draft(parts({ extraLinks: [{ label: "The issue", url: "https://gitlab.com/me/proj/-/issues/2" }, { label: "The release", url: "https://invented.example.org/r/1" }, { label: "Code", url: "https://github.com/me/proj" }] }));
    expect(long.fullDescription).toContain("The issue: https://gitlab.com/me/proj/-/issues/2");
    expect(long.fullDescription).toContain("The release: <THE_RELEASE_LINK>");
    expect(long.fullDescription).not.toContain("invented.example.org");
    expect((long.fullDescription.match(/^Code:/gm) ?? []).length).toBe(1);
  });
  it("no repository link becomes <REPO_LINK>, not an invented URL", () => {
    expect(draft(parts(), facts({ repoUrl: null })).long.fullDescription).toContain("Code: <REPO_LINK>");
  });
  it("the full description has every section, in order, with no Markdown", () => {
    const d = draft(parts({ sections: sections({ result: "**Works** `fine`." }) })).long.fullDescription;
    let at = -1;
    for (const h of SECTION_HEADINGS) { const i = d.indexOf(`\n${h}\n`); expect(i, h).toBeGreaterThan(at); at = i; }
    expect(d).not.toMatch(/\*\*|`/);
    expect(d).toContain("Works fine.");
  });
  it("SEO fields are clamped at a word boundary; the short description is one line", () => {
    const { long } = draft(parts({ seoTitle: "A very long search title that goes well past the sixty character limit for sure", seoDescription: "word ".repeat(60), shortDescription: "Line one\nline two of the same sentence" }));
    expect(long.seoTitle.length).toBeLessThanOrEqual(60);
    expect(long.seoTitle.endsWith("sure")).toBe(false);
    expect(long.seoDescription.length).toBeLessThanOrEqual(160);
    expect(long.shortDescription).not.toContain("\n");
  });
  it("gallery: model order and specific alt text first, then the rest with generic alt; best image is one of them", () => {
    const { long } = draft(parts({ gallery: [{ file: "media/screenshot-02.png", alt: "The dashboard listing three drafts with their status" }, { file: "media/nope.png", alt: "Not captured" }], projectImage: "media/screenshot-02.png" }));
    expect(long.gallery.map((g) => g.file)).toEqual(["media/screenshot-02.png", "media/screenshot-01.png", "media/screenshot-03.png"]);
    expect(long.gallery[0]!.alt).toBe("The dashboard listing three drafts with their status");
    expect(isGenericAlt(long.gallery[1]!.alt)).toBe(true);
    expect(long.projectImage).toBe("media/screenshot-02.png");
    expect(draft(parts({ projectImage: "media/not-a-screenshot.png", gallery: [] })).long.projectImage).toBe("media/screenshot-01.png");
  });
  it("no screenshots: no image, no gallery", () => {
    const d = assemblePortfolio(parts(), { slug: "proj", facts: facts(), screenshots: [] });
    expect(d.long).toMatchObject({ projectImage: null, gallery: [] });
  });
  it("technologies are tidied", () => expect(draft().long.technologies).toEqual(["TypeScript", "Node.js"]));

  it("short version = the same short description plus a 3-4 line summary", () => {
    const { short, long } = draft();
    expect(short.fullDescription).toBe(`${long.shortDescription}\n\nReads a project.\nRuns it.\nDrafts the entry.\nA person approves.`);
    expect(short.shortDescription).toBe(long.shortDescription);
    expect(short.fullDescription.split("\n").slice(2)).toHaveLength(4);
    expect(short).toMatchObject({ slug: long.slug, gallery: long.gallery, published: false });
    expect(shortVersionOf(long, "a\nb").fullDescription).toBe(`${long.shortDescription}\n\na\nb`);
  });
});

describe("warnings still to fix", () => {
  it("flags the video placeholder, generic alt text, missing dates and a missing live URL", () => {
    const e = assemblePortfolio(parts(), { slug: "proj", facts: facts({ firstCommitDate: null, lastCommitDate: null }), screenshots: shots }).long;
    const w = portfolioWarnings(e);
    expect(w.map((x) => x.code)).toEqual(expect.arrayContaining(["placeholder", "generic-alt", "dates", "not-deployed"]));
    expect(w.find((x) => x.code === "placeholder")!.message).toContain("<VIDEO_LINK>");
    expect(w.find((x) => x.code === "generic-alt")!.message).toMatch(/3 gallery images have generic alt text/);
  });
  it("no placeholder warning once the video link is real", () => {
    const e = assemblePortfolio(parts(), { slug: "proj", facts: facts({ videoUrl: "https://youtu.be/abc123" }), screenshots: shots }).long;
    expect(portfolioWarnings(e).some((x) => x.code === "placeholder")).toBe(false);
  });
  it("catches an entry edited into a bad state", () => {
    const e = assemblePortfolio(parts(), { slug: "proj", facts: facts(), screenshots: shots }).long;
    const bad = { ...e, status: "launched" as const, projectImage: null, fullDescription: e.fullDescription.replace("LIMITS\n", "LIMITS\n").replace(/LIMITS\n[\s\S]*?\n\nLINKS/, "LIMITS\n\n\nLINKS") + "\n**bold**" };
    const codes = portfolioWarnings(bad).map((x) => x.code);
    expect(codes).toEqual(expect.arrayContaining(["launched-no-url", "no-image", "no-limits", "markdown"]));
    expect(placeholdersIn("a <VIDEO_LINK> b <ISSUE_LINK> <VIDEO_LINK>")).toEqual(["<VIDEO_LINK>", "<ISSUE_LINK>"]);
  });
});

describe("older entries move to the new format", () => {
  const legacy = { title: "Habit Tracker", slug: "habit-tracker", summary: "A two-page Next.js app. It shows streaks.", problem: "Wanted a fixture app.", solution: "Server components and static data.", stack: ["Next.js"], highlights: ["No chart library"], links: { live: null, repo: "https://github.com/a/b" }, images: ["media/a.png", "media/b.png"] };
  it("a previous {short, long} draft becomes the new shape, with what was never recorded said plainly", () => {
    const d = normalizePortfolio({ short: { ...legacy, summary: "Short one.", problem: "", solution: "", highlights: ["h1"] }, long: legacy });
    expect(PortfolioEntrySchema.safeParse(d.long).success).toBe(true);
    expect(d.long).toMatchObject({ title: "Habit Tracker", slug: "habit-tracker", technologies: ["Next.js"], projectImage: "media/a.png", status: "active", published: false, repoUrl: "https://github.com/a/b", videoUrl: VIDEO_PLACEHOLDER });
    expect(d.long.fullDescription).toMatch(/PROBLEM\nWanted a fixture app\./);
    expect(d.long.fullDescription).toMatch(/LIMITS\nNot recorded/);
    expect(d.long.gallery).toHaveLength(2);
    expect(d.short.fullDescription.startsWith(d.long.shortDescription)).toBe(true);
  });
  it("a single old entry works too, and the current shape passes through unchanged", () => {
    const d = normalizePortfolio(legacy);
    expect(d.long.slug).toBe("habit-tracker");
    expect(d.short.fullDescription.split("\n").length).toBeLessThanOrEqual(7);
    expect(normalizePortfolio(d)).toEqual(d);
  });
  it("rejects garbage", () => expect(() => normalizePortfolio({ nope: 1 })).toThrow());
});

describe("exports", () => {
  const e = assemblePortfolio(parts(), { slug: "proj", facts: facts({ liveUrl: live }), screenshots: shots }).long;
  it("the paste sheet lists every field with its value, line breaks preserved", () => {
    const f = Object.fromEntries(portfolioPasteFields(e).map((x) => [x.key, x.value]));
    expect(f.fullDescription).toBe(e.fullDescription);
    expect(f.fullDescription.split("\n").length).toBeGreaterThan(15);
    expect(f.technologies).toBe("TypeScript, Node.js");
    expect(f).toMatchObject({ title: "Proj", slug: "proj", status: "launched", startDate: "2026-10-26", featured: "unticked", published: "unticked (this keeps it a draft)", sortOrder: "0" });
  });
  it("Markdown export is a paste sheet: fenced fields, a gallery table with alt text, and says it is a draft", () => {
    const md = portfolioToMarkdown(e);
    expect(md).toMatch(/^# Portfolio entry: Proj \(DRAFT, keep Published unticked\)/);
    expect(md).toContain("**Full description** (plain text: the page keeps line breaks but does not render Markdown)\n```\n");
    expect(md).toContain(e.fullDescription);
    expect(md).toMatch(/\| 1 \| `media\/screenshot-01\.png` \| Screenshot of the home page \|/);
    expect(md).toContain("**Published:** **unticked (this keeps it a draft).**");
    expect(md).toContain("**Sort order:** `0`");
  });
  it("factsToText says plainly when nothing was verified as live", () => {
    expect(factsToText(facts())).toMatch(/NOT shown to be deployed/);
    expect(factsToText(facts({ liveUrl: live }))).toMatch(/VERIFIED reachable: https:\/\/proj\.example\.com/);
    expect(clampText("one two three four", 9)).toBe("one two");
  });
});
