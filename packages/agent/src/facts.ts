import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { PortfolioFactsSchema, type PortfolioFacts } from "@shipnote/shared";

/**
 * Things Shipnote can verify about a project without trusting anyone: git history, release tags, how many tests exist,
 * which CI is configured, a coverage report if one is in the folder, and store or video links named in the README.
 * Portfolio EVIDENCE may use only these numbers and the project's own text, so nothing here is estimated.
 */
function git(root: string, args: string[]): string {
  try {
    return execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 15_000, maxBuffer: 32 * 1024 * 1024 }).trim();
  } catch {
    return "";
  }
}

const TEST_FILE = /(^|\/)(tests?|__tests__|e2e|spec)\/|\.(test|spec)\.[cm]?[jt]sx?$|(^|\/)test_[^/]+\.py$|_test\.(go|py)$|(^|\/)[^/]+Tests?\.(java|kt|swift)$/i;
const CI_FILE = /^(\.github\/workflows\/[^/]+\.ya?ml|\.gitlab-ci\.ya?ml|Jenkinsfile|\.circleci\/config\.ya?ml|azure-pipelines\.ya?ml|bitbucket-pipelines\.ya?ml)$/;
const MAX_TEST_FILE_BYTES = 300_000;

/** it()/test() definitions in JS and TS, def test_ in Python, func Test in Go, #[test] in Rust. A count of definitions, not of passes. */
export function countTestCases(file: string, text: string): number {
  if (/\.py$/.test(file)) return (text.match(/^\s*(?:async\s+)?def\s+test_\w+/gm) ?? []).length;
  if (/\.go$/.test(file)) return (text.match(/^func\s+Test\w+\(/gm) ?? []).length;
  if (/\.rs$/.test(file)) return (text.match(/#\[test\]/g) ?? []).length;
  return (text.match(/(?:^|[^\w.])(?:it|test)(?:\.(?:each|only|skip|concurrent))*\s*(?:<[^>]*>)?\s*\(/gm) ?? []).length;
}

export interface FactInputs {
  /** Relative paths of the project's files (as walkFiles returns them). */
  files: string[];
  readme: string;
  /** Other text that may name links (package.json homepage, etc.). */
  extraText?: string;
  repoUrl: string | null;
  commitCount: number;
}

export function gatherFacts(root: string, i: FactInputs): PortfolioFacts {
  const dates = git(root, ["log", "--format=%as"]).split("\n").filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));
  const tags = git(root, ["tag", "--sort=-creatordate"]).split("\n").filter(Boolean);
  const testFiles = i.files.filter((f) => TEST_FILE.test(f.replace(/\\/g, "/")) && !/node_modules/.test(f));
  let cases: number | null = null;
  if (testFiles.length) {
    cases = 0;
    for (const f of testFiles.slice(0, 400)) {
      try {
        const full = path.join(root, f);
        if (fs.statSync(full).size > MAX_TEST_FILE_BYTES) continue;
        cases += countTestCases(f, fs.readFileSync(full, "utf8"));
      } catch { /* unreadable: skip */ }
    }
  }
  let coveragePct: number | null = null;
  try {
    const cov = JSON.parse(fs.readFileSync(path.join(root, "coverage", "coverage-summary.json"), "utf8")) as { total?: { lines?: { pct?: number } } };
    if (typeof cov.total?.lines?.pct === "number") coveragePct = cov.total.lines.pct;
  } catch { /* no coverage report */ }
  const text = `${i.readme}\n${i.extraText ?? ""}`;
  const find = (re: RegExp) => text.match(re)?.[0]?.replace(/[).,;:!?]+$/, "") ?? null;
  return PortfolioFactsSchema.parse({
    commitCount: i.commitCount,
    firstCommitDate: dates.length ? dates[dates.length - 1] : null,
    lastCommitDate: dates.length ? dates[0] : null,
    tags: tags.slice(0, 5),
    tagCount: tags.length,
    testFiles: testFiles.length,
    testCases: cases && cases > 0 ? cases : null,
    ciWorkflows: i.files.filter((f) => CI_FILE.test(f.replace(/\\/g, "/"))).map((f) => path.basename(f)).slice(0, 8),
    coveragePct,
    repoUrl: i.repoUrl,
    appStoreUrl: find(/https:\/\/apps\.apple\.com\/[^\s)>"'\]]+/i),
    playStoreUrl: find(/https:\/\/play\.google\.com\/store\/apps\/[^\s)>"'\]]+/i),
    videoUrl: find(/https?:\/\/(?:www\.)?(?:youtube\.com\/watch\?[^\s)>"'\]]+|youtu\.be\/[^\s)>"'\]]+|vimeo\.com\/\d+[^\s)>"'\]]*)/i),
  });
}
