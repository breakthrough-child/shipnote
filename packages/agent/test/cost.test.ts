import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { cacheKey, readCache, writeCache } from "../src/cache.js";
import { CostTracker, costUsd, estimateCostUsd } from "../src/cost.js";
import { parseEnv } from "../src/env.js";
import { buildContext, isAnalyzable, priority } from "../src/analyze.js";
import { PortfolioFactsSchema } from "@shipnote/shared";
import { ModelOutputSchema, qualityIssues, type ModelOutput } from "../src/generate.js";
import { pickForModel } from "../src/images.js";
import { detectDeployedUrl } from "../src/detect.js";

describe("cost", () => {
  it("prices Sonnet 5.5 usage", () => {
    // 10k uncached in, 1k out, 20k cache read, 5k cache write
    const c = costUsd("claude-sonnet-5-5", { input: 10_000, output: 1000, cacheRead: 20_000, cacheCreation: 5000 });
    expect(c).toBeCloseTo((10_000 * 2 + 5000 * 2.5 + 20_000 * 0.1 + 1000 * 10) / 1e6, 6);
  });
  it("guard aborts when the worst case exceeds --max-cost", () => {
    const t = new CostTracker("claude-sonnet-5-5", 0.05);
    expect(() => t.guard(60_000, 8000)).toThrow(/exceeds --max-cost/);
    expect(() => new CostTracker("claude-sonnet-5-5", 1).guard(60_000, 8000)).not.toThrow();
    expect(estimateCostUsd("claude-sonnet-5-5", 60_000, 8000)).toBeLessThan(0.3);
  });
});

describe("env parsing", () => {
  it("only reads allow-listed keys and tolerates junk lines", () => {
    const v = parseEnv(`# c\nANTHROPIC_API_KEY="abc"\nSUPABASE_SERVICE_ROLE_KEY=nope\nhttps://junk.example/line\nSHIPNOTE_MODEL=claude-sonnet-5-5 # note\nexport SHIPNOTE_X=1`);
    expect(v).toEqual({ ANTHROPIC_API_KEY: "abc", SHIPNOTE_MODEL: "claude-sonnet-5-5", SHIPNOTE_X: "1" });
  });
});

describe("analysis budget", () => {
  it("excludes lockfiles, generated, binaries, secrets and big files", () => {
    expect(isAnalyzable("pnpm-lock.yaml", 10)).toBe(false);
    expect(isAnalyzable("dist/a.js", 10)).toBe(false);
    expect(isAnalyzable("logo.png", 10)).toBe(false);
    expect(isAnalyzable(".env.local", 10)).toBe(false);
    expect(isAnalyzable("src/a.ts", 500_000)).toBe(false);
    expect(isAnalyzable("src/a.d.ts", 10)).toBe(false);
    expect(isAnalyzable("src/a.ts", 100)).toBe(true);
  });
  it("ranks README and schema above components and tests", () => {
    expect(priority("README.md")).toBeGreaterThan(priority("supabase/migrations/1.sql"));
    expect(priority("supabase/migrations/1.sql")).toBeGreaterThan(priority("app/page.tsx"));
    expect(priority("app/page.tsx")).toBeGreaterThan(priority("components/a.tsx"));
    expect(priority("components/a.tsx")).toBeGreaterThan(priority("test/a.test.ts"));
  });
  it("stays within the token budget and keeps README first", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pw-ctx-"));
    fs.writeFileSync(path.join(dir, "README.md"), "# Hi\nreadme body");
    fs.mkdirSync(path.join(dir, "src"));
    for (let i = 0; i < 40; i++) fs.writeFileSync(path.join(dir, "src", `f${i}.ts`), "x".repeat(3000));
    const files = ["README.md", ...Array.from({ length: 40 }, (_, i) => `src/f${i}.ts`)];
    const r = buildContext(dir, files, 5000, []);
    expect(r.text.length / 2.4).toBeLessThanOrEqual(5100);
    expect(r.text.indexOf("### README.md")).toBe(0);
    expect(r.omitted).toBeGreaterThan(0);
  });
});

describe("generation cache", () => {
  it("hits on same commit+content, misses on any change", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pw-cache-"));
    const k = cacheKey("abc123", "ctx", ["m", "8000", ""]);
    writeCache(dir, "p", k, { hello: 1 });
    expect(readCache(dir, "p", k)).toEqual({ hello: 1 });
    expect(readCache(dir, "p", cacheKey("abc123", "ctx2", ["m", "8000", ""]))).toBeNull();
    expect(readCache(dir, "p", cacheKey("def456", "ctx", ["m", "8000", ""]))).toBeNull();
    expect(readCache(dir, "p", cacheKey("abc123", "ctx", ["other-model", "8000", ""]))).toBeNull();
  });
});

describe("deployed url detection", () => {
  it("ignores placeholder hosts but keeps real ones", () => {
    expect(detectDeployedUrl(undefined, "run --url https://proj.vercel.app --no-run")).toBeNull();
    expect(detectDeployedUrl(undefined, "see https://proj.vercel.app and live at https://real-thing.vercel.app")).toBe("https://real-thing.vercel.app");
  });
});

describe("images", () => {
  it("sends at most 4 screenshots, spread across the list", () => {
    expect(pickForModel([1, 2, 3, 4, 5, 6, 7, 8], 4)).toEqual([1, 3, 6, 8]);
    expect(pickForModel([1, 2], 4)).toEqual([1, 2]);
  });
});

describe("quality checks", () => {
  const ok: ModelOutput = {
    briefing: { whatIBuilt: "A habit tracker.", stack: ["Next.js"], keyDecisions: [], impressive: [], interviewQuestions: [], shouldBeAbleToExplain: [] },
    linkedinVariants: [
      { style: "story", text: "I built a habit tracker in Next.js with a streak counter." },
      { style: "technical", text: "The stats page renders weekly completion as plain divs." },
      { style: "short", text: "A small habit tracker." },
    ],
    portfolio: {
      title: "t", shortDescription: "A habit tracker with a weekly chart that a person reviews.", category: "Web", technologies: ["Next.js"], status: "active",
      seoTitle: "Habit tracker", seoDescription: "A small habit tracker.",
      context: "Personal project, 2 commits. Not deployed: no live URL was verified.", problem: "I wanted a fixture app.", system: "Two server components and one data module.",
      evidence: "- 2 commits.", result: "The app runs locally.", learned: "- Keep data in one module.", limits: "- Not deployed.\n- No tests were run.",
      extraLinks: [], projectImage: null, gallery: [], summary: "A habit tracker.\nTwo pages.\nNot deployed.",
    },
    cv: {
      name: "n", role: "r", tech: [],
      bulletSets: [
        { style: "balanced", bullets: ["Built a", "Wrote b"] },
        { style: "technical", bullets: ["Implemented c in TypeScript", "Organised d"] },
        { style: "concise", bullets: ["Built e."] },
      ],
    },
  };
  const ctx = { facts: PortfolioFactsSchema.parse({ commitCount: 2, firstCommitDate: "2026-10-26", lastCommitDate: "2026-10-27" }), sourceText: "A habit tracker. Two pages." };
  it("accepts clean output", () => {
    expect(ModelOutputSchema.safeParse(ok).success).toBe(true);
    expect(qualityIssues(ok)).toEqual([]);
    expect(qualityIssues(ok, ctx)).toEqual([]);
  });
  it("flags hype, emoji, hashtags and placeholders", () => {
    const bad: ModelOutput = { ...ok, linkedinVariants: [{ style: "story", text: "I'm thrilled to share this 🚀 #a #b #c [link]" }, ...ok.linkedinVariants.slice(1)] };
    const i = qualityIssues(bad).join(" | ");
    expect(i).toMatch(/hype/);
    expect(i).toMatch(/emoji/);
    expect(i).toMatch(/hashtags/);
    expect(i).toMatch(/placeholder/);
  });
  it("needs all three CV bullet sets, with hype checked in every one", () => {
    const missing: ModelOutput = { ...ok, cv: { ...ok.cv, bulletSets: ok.cv.bulletSets.slice(0, 2) } };
    expect(qualityIssues(missing).join(" | ")).toMatch(/balanced, technical, concise/);
    const hyped: ModelOutput = { ...ok, cv: { ...ok.cv, bulletSets: [ok.cv.bulletSets[0]!, ok.cv.bulletSets[1]!, { style: "concise", bullets: ["Leveraged a seamless pipeline."] }] } };
    expect(qualityIssues(hyped).join(" | ")).toMatch(/hype/);
    const wordy: ModelOutput = { ...ok, cv: { ...ok.cv, bulletSets: [ok.cv.bulletSets[0]!, ok.cv.bulletSets[1]!, { style: "concise", bullets: ["Built ".concat("a very long bullet that keeps going ".repeat(4))] }] } };
    expect(qualityIssues(wordy).join(" | ")).toMatch(/concise bullets must be short/);
  });
  const pf = (over: Partial<ModelOutput["portfolio"]>): ModelOutput => ({ ...ok, portfolio: { ...ok.portfolio, ...over } });
  it("portfolio: invented EVIDENCE numbers are caught against the real project", () => {
    expect(qualityIssues(pf({ evidence: "- 97.32% line coverage and 14 new tests." }), ctx).join(" | ")).toMatch(/portfolio: EVIDENCE contains numbers.*97\.32/);
    expect(qualityIssues(pf({ evidence: "- 2 commits between 2026-10-26 and 2026-10-27." }), ctx)).toEqual([]);
  });
  it("portfolio: claiming deployment, production or users without a verified live URL is caught", () => {
    expect(qualityIssues(pf({ result: "It is live in production with 300 users." }), ctx).join(" | ")).toMatch(/claims deployment/);
    expect(qualityIssues(pf({ context: "Personal project, 2 commits.", limits: "- Tests were counted, not run.\n- One person tested it." }), ctx).join(" | ")).toMatch(/not deployed/);
  });
  it("portfolio: LIMITS, one-sentence short description, SEO lengths and hype are enforced", () => {
    expect(qualityIssues(pf({ limits: "" }), ctx).join(" | ")).toMatch(/limits section is empty/);
    expect(qualityIssues(pf({ shortDescription: "First sentence. Second sentence." }), ctx).join(" | ")).toMatch(/one sentence/);
    expect(qualityIssues(pf({ seoTitle: "x".repeat(70) }), ctx).join(" | ")).toMatch(/seoTitle is 70/);
    expect(qualityIssues(pf({ problem: "An exciting, seamless app." }), ctx).join(" | ")).toMatch(/hype/);
  });
  it("portfolio: links that are not in the project are caught", () => {
    expect(qualityIssues(pf({ result: "See https://invented.example.org/x" }), ctx).join(" | ")).toMatch(/not in the project/);
  });
});
