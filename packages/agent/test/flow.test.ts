import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { analyzeProject } from "../src/analyze.js";
import { detectNonJs, detectWorkspaces, needsInstall, pickMainApp, workspaceStartCommand } from "../src/detect.js";
import { InterruptedError, installInterruptHandlers, isInterrupted, resetInterruptForTests, throwIfInterrupted } from "../src/interrupt.js";
import { mockOutput } from "../src/mock.js";
import { ModelOutputSchema, qualityIssues } from "../src/generate.js";
import { confirm } from "../src/prompt.js";
import { formatToday, recordSpend, todayTotal } from "../src/usage.js";
import { resolveDeployedUrl } from "../src/pipeline.js";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "shipnote-t-"));
const write = (root: string, rel: string, content: string) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), content);
};

describe("confirm()", () => {
  const ask = async (answer: string | null, opts: { defaultYes: boolean; yes?: boolean }) => {
    const input = new PassThrough();
    const output = new PassThrough();
    const p = confirm("Continue?", { ...opts, input, output });
    if (answer === null) input.end();
    else input.end(answer + "\n");
    return p;
  };
  it("--yes answers yes without reading input", async () => expect(await confirm("Q?", { defaultYes: false, yes: true, output: new PassThrough() })).toBe(true));
  it("y / yes / n / no", async () => {
    expect(await ask("y", { defaultYes: false })).toBe(true);
    expect(await ask("Yes", { defaultYes: false })).toBe(true);
    expect(await ask("n", { defaultYes: true })).toBe(false);
    expect(await ask("no", { defaultYes: true })).toBe(false);
  });
  it("empty line uses the default", async () => {
    expect(await ask("", { defaultYes: true })).toBe(true);
    expect(await ask("", { defaultYes: false })).toBe(false);
  });
  it("garbage is never treated as yes", async () => expect(await ask("maybe", { defaultYes: true })).toBe(false));
  it("no answer available (closed stdin) is No even when the default is Yes", async () => expect(await ask(null, { defaultYes: true })).toBe(false));
});

describe("resolveDeployedUrl", () => {
  const analysis = (urlSource: "flag" | "config" | "readme" | null, url: string | null) => ({ report: { deployedUrl: url }, urlSource }) as never;
  it("trusts --url and config without asking", async () => {
    expect(await resolveDeployedUrl(analysis("flag", "https://a.vercel.app"), {})).toBe("https://a.vercel.app");
    expect(await resolveDeployedUrl(analysis("config", "https://a.vercel.app"), {})).toBe("https://a.vercel.app");
  });
  it("returns null when nothing was found", async () => expect(await resolveDeployedUrl(analysis(null, null), {})).toBeNull());
  it("an auto-detected URL is not used when nobody confirms it", async () => {
    process.env["SHIPNOTE_PROMPT_TIMEOUT_MS"] = "150";
    // stdin is not a TTY under vitest and nothing is piped: the answer is No, so the URL must not be used
    expect(await resolveDeployedUrl(analysis("readme", "https://cool-site.vercel.app"), {})).toBeNull();
  });
});

describe("workspaces and monorepos", () => {
  it("detects pnpm workspaces, picks the framework app and builds the start command", () => {
    const root = tmp();
    write(root, "pnpm-workspace.yaml", "packages:\n  - packages/*\n  - apps/*\n  - '!apps/ignored'\n");
    write(root, "package.json", JSON.stringify({ name: "mono", packageManager: "pnpm@10.0.0" }));
    write(root, "apps/web/package.json", JSON.stringify({ name: "@mono/web", scripts: { dev: "next dev -p 3100" }, dependencies: { next: "1", react: "1" } }));
    write(root, "packages/shared/package.json", JSON.stringify({ name: "@mono/shared", dependencies: { zod: "1" } }));
    write(root, "apps/web/app/page.tsx", "export default function P(){return null}");
    const ws = detectWorkspaces(root);
    expect(ws.kind).toBe("pnpm");
    expect(ws.packages.map((p) => p.dir).sort()).toEqual(["apps/web", "packages/shared"]);
    const main = pickMainApp(ws.packages)!;
    expect(main.name).toBe("@mono/web");
    expect(workspaceStartCommand("pnpm", main.name, "dev")).toBe("pnpm --filter @mono/web run dev");
    const a = analyzeProject(root);
    expect(a.mainApp?.dir).toBe("apps/web");
    expect(a.report.stack).toEqual(expect.arrayContaining(["Next.js", "React", "Zod"]));
    expect(a.report.startCommand).toBe("pnpm --filter @mono/web run dev");
    expect(a.port).toBe(3100);
    expect(a.report.routes).toEqual(["/"]);
  });
  it("detects npm/yarn workspaces and turborepo", () => {
    const root = tmp();
    write(root, "package.json", JSON.stringify({ name: "r", workspaces: ["packages/*"] }));
    write(root, "turbo.json", "{}");
    write(root, "yarn.lock", "");
    write(root, "packages/site/package.json", JSON.stringify({ name: "site", dependencies: { astro: "1" } }));
    const ws = detectWorkspaces(root);
    expect(ws).toMatchObject({ kind: "yarn", turbo: true });
    expect(pickMainApp(ws.packages)?.name).toBe("site");
    expect(workspaceStartCommand("yarn", "site", "dev")).toBe("yarn workspace site run dev");
    expect(workspaceStartCommand("npm", "site", "dev")).toBe("npm run dev --workspace site");
  });
  it("does not pick an examples/ package over the real app", () => {
    const root = tmp();
    write(root, "pnpm-workspace.yaml", "packages:\n  - apps/*\n  - examples/*\n");
    write(root, "package.json", JSON.stringify({ name: "r" }));
    write(root, "apps/web/package.json", JSON.stringify({ name: "web", scripts: { dev: "next dev" }, dependencies: { next: "1" } }));
    write(root, "examples/sample/package.json", JSON.stringify({ name: "sample", scripts: { dev: "next dev" }, dependencies: { next: "1" } }));
    expect(pickMainApp(detectWorkspaces(root).packages)?.name).toBe("web");
  });
  it("returns nothing for a plain repo", () => {
    const root = tmp();
    write(root, "package.json", JSON.stringify({ name: "solo" }));
    expect(detectWorkspaces(root)).toMatchObject({ kind: null, packages: [] });
  });
});

describe("non-JavaScript projects", () => {
  const project = (files: Record<string, string>) => {
    const root = tmp();
    for (const [f, c] of Object.entries(files)) write(root, f, c);
    return { root, files: Object.keys(files) };
  };
  it("Django", () => {
    const p = project({ "manage.py": "", "requirements.txt": "Django==5\n" });
    expect(detectNonJs(p.root, p.files)).toMatchObject({ stack: ["Python", "Django"], start: { command: "python manage.py runserver {port}", port: 8000 } });
  });
  it("FastAPI finds the module", () => {
    const p = project({ "requirements.txt": "fastapi\nuvicorn\n", "main.py": "app = FastAPI()\n" });
    expect(detectNonJs(p.root, p.files)).toMatchObject({ stack: ["Python", "FastAPI"], start: { command: "uvicorn main:app --port {port}" } });
  });
  it("Flask", () => {
    const p = project({ "requirements.txt": "flask\n", "app.py": "app = Flask(__name__)\n" });
    expect(detectNonJs(p.root, p.files)?.stack).toEqual(["Python", "Flask"]);
  });
  it("Go with a framework", () => {
    const p = project({ "go.mod": "module x\nrequire github.com/gin-gonic/gin v1.9.0\n", "main.go": "package main" });
    expect(detectNonJs(p.root, p.files)).toMatchObject({ stack: ["Go", "Gin"], start: { command: "go run ." } });
  });
  it("Rust with a framework", () => {
    const p = project({ "Cargo.toml": "[dependencies]\naxum = \"0.7\"\n" });
    expect(detectNonJs(p.root, p.files)).toMatchObject({ stack: ["Rust", "Axum"], start: { command: "cargo run" } });
  });
  it("plain HTML", () => {
    const p = project({ "index.html": "<h1>hi</h1>", "about.html": "<h1>about</h1>" });
    expect(detectNonJs(p.root, p.files)).toMatchObject({ stack: ["HTML", "CSS", "JavaScript"], routes: ["/", "/about.html"], start: { command: "python3 -m http.server {port}" } });
  });
  it("is used by the analyzer when there is no package.json", () => {
    const p = project({ "manage.py": "", "requirements.txt": "django\n", "README.md": "# Shop\nA shop." });
    const a = analyzeProject(p.root);
    expect(a.report.stack).toEqual(expect.arrayContaining(["Python", "Django"]));
    expect(a.report.startCommand).toContain("runserver");
    expect(a.installCommand).toBeNull();
  });
  it("returns null for something it does not recognise", () => expect(detectNonJs(tmp(), [])).toBeNull());
});

describe("needsInstall", () => {
  it("true without node_modules; false when the install marker is newer than the lockfile", () => {
    const root = tmp();
    write(root, "package.json", "{}");
    write(root, "pnpm-lock.yaml", "");
    expect(needsInstall(root, "pnpm")).toBe(true);
    write(root, "node_modules/.modules.yaml", "");
    const future = new Date(Date.now() + 10_000);
    fs.utimesSync(path.join(root, "node_modules/.modules.yaml"), future, future);
    expect(needsInstall(root, "pnpm")).toBe(false);
  });
  it("true when the lockfile changed after the last install", () => {
    const root = tmp();
    write(root, "package.json", "{}");
    write(root, "node_modules/.modules.yaml", "");
    const old = new Date(Date.now() - 60_000);
    fs.utimesSync(path.join(root, "node_modules/.modules.yaml"), old, old);
    write(root, "pnpm-lock.yaml", "");
    expect(needsInstall(root, "pnpm")).toBe(true);
  });
});

describe("daily usage total", () => {
  let saved: string | undefined;
  beforeEach(() => { saved = process.env["XDG_CONFIG_HOME"]; process.env["XDG_CONFIG_HOME"] = tmp(); });
  afterEach(() => { if (saved === undefined) delete process.env["XDG_CONFIG_HOME"]; else process.env["XDG_CONFIG_HOME"] = saved; });
  it("accumulates per day and formats", () => {
    const day = new Date(2026, 10, 24, 12);
    expect(todayTotal(day)).toEqual({ costUsd: 0, runs: 0 });
    recordSpend(0.04, day);
    const t = recordSpend(0.0371, day);
    expect(t).toEqual({ costUsd: 0.0771, runs: 2 });
    expect(todayTotal(day).runs).toBe(2);
    expect(todayTotal(new Date(2026, 10, 25, 9))).toEqual({ costUsd: 0, runs: 0 });
    expect(formatToday(t)).toBe("$0.0771 across 2 paid runs today");
  });
});

describe("interrupt state", () => {
  it("throws once interrupted and can be reset", () => {
    resetInterruptForTests();
    installInterruptHandlers(() => undefined);
    expect(isInterrupted()).toBe(false);
    expect(() => throwIfInterrupted()).not.toThrow();
    process.emit("SIGINT");
    expect(isInterrupted()).toBe(true);
    expect(() => throwIfInterrupted()).toThrow(InterruptedError);
    resetInterruptForTests();
    process.removeAllListeners("SIGINT");
    process.removeAllListeners("SIGTERM");
  });
});

describe("mock model", () => {
  it("returns schema-valid, hype-free output from a real analysis", () => {
    const root = tmp();
    write(root, "package.json", JSON.stringify({ name: "demo-tool", dependencies: { next: "1", react: "1" }, scripts: { dev: "next dev" } }));
    write(root, "app/page.tsx", "export default function P(){return null}");
    const out = mockOutput(analyzeProject(root));
    const a = analyzeProject(root);
    expect(ModelOutputSchema.safeParse(out).success).toBe(true);
    // the mock passes the same honesty checks as real output, against the project's real facts
    expect(qualityIssues(out, { facts: a.report.facts!, sourceText: a.context })).toEqual([]);
    expect(out.portfolio.title).toBe("demo-tool");
    expect(out.portfolio.shortDescription.split(/(?<=[.!?])\s+(?=[A-Z])/)).toHaveLength(1);
    expect(out.portfolio.limits).toMatch(/Not deployed/);
    expect(out.cv.bulletSets.map((x) => x.style).sort()).toEqual(["balanced", "concise", "technical"]);
    expect(out.linkedinVariants.map((v) => v.style).sort()).toEqual(["short", "story", "technical"]);
  });
});
