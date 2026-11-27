import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { afterAll, describe, expect, it, vi } from "vitest";
import { countTestCases, gatherFacts } from "../src/facts.js";
import { isPublicHttpUrl, verifyLiveUrl } from "../src/verify.js";
import { analyzeProject } from "../src/analyze.js";
import { assemble } from "../src/generate.js";
import { mockOutput } from "../src/mock.js";
import { emptyCapture } from "../src/capture.js";

const dirs: string[] = [];
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), "shipnote-facts-")); dirs.push(d); return d; };
afterAll(() => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));
const write = (root: string, rel: string, text: string) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
const git = (root: string, args: string[], date?: string) => execFileSync("git", args, { cwd: root, stdio: "ignore", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t.io", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t.io", ...(date ? { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } : {}) } });

/** A small real git project with tests, CI, tags, a coverage report and store/video links in the README. */
function project(): { root: string; files: string[]; readme: string } {
  const root = tmp();
  git(root, ["init", "-q", "-b", "main"]);
  const readme = "# Demo\nApp Store: https://apps.apple.com/us/app/demo/id123456789\nGoogle Play: https://play.google.com/store/apps/details?id=com.demo.app\nWatch: https://www.youtube.com/watch?v=abc123XYZ.\n";
  write(root, "README.md", readme);
  write(root, "src/index.ts", "export const a = 1;\n");
  git(root, ["add", "-A"]); git(root, ["commit", "-q", "-m", "first"], "2026-10-26T10:00:00");
  git(root, ["tag", "v0.9.0"]);
  write(root, "src/a.test.ts", 'import { it, test } from "vitest";\nit("one", () => {});\nit("two", () => {});\ntest("three", () => {});\nit.each([1, 2])("each %s", () => {});\nconst ok = /x/.test("x");\n');
  write(root, "tests/test_b.py", "def test_one():\n    pass\n\nasync def test_two():\n    pass\n\ndef helper():\n    pass\n");
  write(root, ".github/workflows/ci.yml", "name: ci\n");
  write(root, "coverage/coverage-summary.json", JSON.stringify({ total: { lines: { pct: 87.5 } } }));
  git(root, ["add", "-A"]); git(root, ["commit", "-q", "-m", "second"], "2026-10-28T09:30:00");
  git(root, ["tag", "v1.0.0"]);
  return { root, readme, files: ["README.md", "src/index.ts", "src/a.test.ts", "tests/test_b.py", ".github/workflows/ci.yml", "coverage/coverage-summary.json"] };
}

describe("facts come from the project, not from anyone's say-so", () => {
  const p = project();
  const f = gatherFacts(p.root, { files: p.files, readme: p.readme, repoUrl: "https://github.com/me/demo", commitCount: 2 });
  it("dates are the first and last commit", () => expect(f).toMatchObject({ firstCommitDate: "2026-10-26", lastCommitDate: "2026-10-28", commitCount: 2 }));
  it("release tags, newest first", () => expect(f).toMatchObject({ tags: ["v1.0.0", "v0.9.0"], tagCount: 2 }));
  it("test files and test cases are COUNTED (definitions), never claimed as passing", () => {
    expect(f.testFiles).toBe(2);
    // JS: it, it, test, it.each = 4 (the regex .test() is not counted). Python: test_one and async test_two = 2.
    expect(f.testCases).toBe(6);
  });
  it("CI configuration and the project's own coverage report", () => {
    expect(f.ciWorkflows).toEqual(["ci.yml"]);
    expect(f.coveragePct).toBe(87.5);
  });
  it("store and video links are read from the README, trailing punctuation removed", () => {
    expect(f).toMatchObject({ appStoreUrl: "https://apps.apple.com/us/app/demo/id123456789", playStoreUrl: "https://play.google.com/store/apps/details?id=com.demo.app", videoUrl: "https://www.youtube.com/watch?v=abc123XYZ", repoUrl: "https://github.com/me/demo" });
  });
  it("nothing is verified live at this stage", () => expect(f).toMatchObject({ liveUrl: null, unverifiedUrl: null }));

  it("a folder with no git, tests, CI or coverage reports only what exists: nulls and zeros, never guesses", () => {
    const root = tmp();
    write(root, "index.html", "<h1>hi</h1>");
    const g = gatherFacts(root, { files: ["index.html"], readme: "", repoUrl: null, commitCount: 0 });
    expect(g).toMatchObject({ firstCommitDate: null, lastCommitDate: null, tags: [], tagCount: 0, testFiles: 0, testCases: null, ciWorkflows: [], coveragePct: null, appStoreUrl: null, playStoreUrl: null, videoUrl: null, liveUrl: null });
  });
});

describe("counting test definitions", () => {
  it("counts it/test calls, not .test() on a regex or words ending in test", () => {
    expect(countTestCases("a.test.ts", 'it("a", f);\ntest("b", f);\nconst x = /y/.test(s);\nlatest("z");\n  it.skip("c", f);\n')).toBe(3);
  });
  it("counts Python, Go and Rust tests", () => {
    expect(countTestCases("t.py", "def test_a():\n  pass\nasync def test_b():\n  pass\ndef other():\n  pass")).toBe(2);
    expect(countTestCases("x_test.go", "func TestA(t *testing.T) {}\nfunc helper() {}\nfunc TestB(t *testing.T) {}")).toBe(2);
    expect(countTestCases("lib.rs", "#[test]\nfn a() {}\n#[test]\nfn b() {}")).toBe(2);
  });
});

describe("a live URL must be public and must answer", () => {
  it("accepts only public http(s) addresses", () => {
    for (const ok of ["https://app.example.com", "https://my-app.vercel.app/path", "http://site.org"]) expect(isPublicHttpUrl(ok), ok).toBe(true);
    for (const bad of ["http://localhost:3000", "http://127.0.0.1:8080", "http://192.168.1.5", "http://10.0.0.2", "http://172.20.0.1", "https://x.local", "https://x.internal", "https://x.example", "http://intranet", "ftp://x.com", "not a url", "https://[::1]/"]) expect(isPublicHttpUrl(bad), bad).toBe(false);
  });
  it("verified only on a 2xx/3xx answer; errors, 404s, 500s and network failures are not", async () => {
    const answer = (status: number) => vi.fn(async () => ({ ok: status >= 200 && status < 300, status }));
    expect(await verifyLiveUrl("https://a.example.com", answer(200))).toEqual({ url: "https://a.example.com", status: 200 });
    for (const s of [301 + 99, 404, 403, 500, 503]) expect(await verifyLiveUrl("https://a.example.com", answer(s)), String(s)).toBeNull();
    expect(await verifyLiveUrl("https://a.example.com", vi.fn(async () => { throw new Error("ECONNREFUSED"); }))).toBeNull();
  });
  it("never even tries a private address", async () => {
    const f = vi.fn(async () => ({ ok: true, status: 200 }));
    expect(await verifyLiveUrl("http://localhost:3000", f)).toBeNull();
    expect(f).not.toHaveBeenCalled();
  });
  it("passes a timeout signal to the request", async () => {
    const f = vi.fn(async (_u: string, init?: { signal?: AbortSignal }) => { expect(init?.signal).toBeInstanceOf(AbortSignal); return { ok: true, status: 200 }; });
    await verifyLiveUrl("https://a.example.com", f);
    expect(f).toHaveBeenCalledTimes(1);
  });
});

describe("the status rule through the real analysis and assembly", () => {
  const demo = () => { const p = project(); write(p.root, "package.json", JSON.stringify({ name: "demo", dependencies: { next: "1", react: "1" }, scripts: { dev: "next dev" } })); write(p.root, "app/page.tsx", "export default function P(){return null}"); return p.root; };
  it("analysis finds the facts; with no verified URL the entry is active and says it is not deployed", () => {
    const a = analyzeProject(demo());
    expect(a.report.facts).toMatchObject({ firstCommitDate: "2026-10-26", lastCommitDate: "2026-10-28", testFiles: 2, liveUrl: null });
    const { content } = assemble(a, emptyCapture("none"), mockOutput(a));
    expect(content.portfolio.long).toMatchObject({ status: "active", liveUrl: null, startDate: "2026-10-26", endDate: "2026-10-28", published: false, featured: false, sortOrder: 0 });
    expect(content.portfolio.long.fullDescription).toMatch(/Not deployed/);
    expect(content.portfolio.long.fullDescription).toContain("Demo video: https://www.youtube.com/watch?v=abc123XYZ");
  });
  it("with a verified live URL the entry is launched and links it; nothing else changes", () => {
    const a = analyzeProject(demo());
    a.report.facts = { ...a.report.facts!, liveUrl: { url: "https://demo.vercel.app", status: 200 } };
    const out = { ...mockOutput(a), portfolio: { ...mockOutput(a).portfolio, status: "launched" as const } };
    const { content } = assemble(a, emptyCapture("none"), out);
    expect(content.portfolio.long).toMatchObject({ status: "launched", liveUrl: "https://demo.vercel.app", published: false });
    expect(content.portfolio.long.fullDescription).toContain("Live app: https://demo.vercel.app");
  });
  it("an unverified URL is never the live URL, whatever the model says", () => {
    const a = analyzeProject(demo());
    a.report.facts = { ...a.report.facts!, unverifiedUrl: "https://maybe.vercel.app" };
    const out = { ...mockOutput(a), portfolio: { ...mockOutput(a).portfolio, status: "launched" as const } };
    const { content } = assemble(a, emptyCapture("none"), out);
    expect(content.portfolio.long).toMatchObject({ status: "active", liveUrl: null });
    expect(JSON.stringify(content.portfolio)).not.toContain("maybe.vercel.app");
  });
});
