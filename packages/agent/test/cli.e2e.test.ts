/**
 * End-to-end tests that run the real, built CLI (dist/cli.js) as a child process with the MOCK model
 * (SHIPNOTE_MOCK_MODEL=1), so they never call the Anthropic API and never cost anything.
 * They start real apps and use a real browser; the deployed-URL test needs internet.
 *
 *   SHIPNOTE_E2E=1 pnpm --filter shipnote-cli test -- test/cli.e2e.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const enabled = process.env["SHIPNOTE_E2E"] === "1";
const here = path.dirname(fileURLToPath(import.meta.url));
const agentDir = path.resolve(here, "..");
const repoRoot = path.resolve(agentDir, "../..");
const sample = path.join(repoRoot, "examples/sample-app");
const cli = path.join(agentDir, "dist/cli.js");
const LIVE_URL = "https://shipnote-flax.vercel.app";

const work = fs.mkdtempSync(path.join(os.tmpdir(), "shipnote-e2e-"));
const dirs = { cfg: path.join(work, "cfg") }; // an empty config dir: no key, not linked, no usage history

interface Result { code: number | null; out: string }

function run(args: string[], opts: { stdin?: string; env?: Record<string, string>; killWhen?: { match: RegExp; signal?: NodeJS.Signals } } = {}): Promise<Result & { elapsedAfterKillMs?: number }> {
  return new Promise((resolve) => {
    const child = spawn("node", [cli, ...args], {
      cwd: work,
      env: {
        ...process.env, XDG_CONFIG_HOME: dirs.cfg, SHIPNOTE_MOCK_MODEL: "1", SHIPNOTE_PROMPT_TIMEOUT_MS: "3000",
        NODE_OPTIONS: "--dns-result-order=ipv4first --no-network-family-autoselection", ANTHROPIC_API_KEY: "", ...opts.env,
      },
      stdio: ["pipe", "pipe", "pipe"],
    });
    let out = "";
    let killedAt = 0;
    const onData = (d: Buffer) => {
      out += String(d);
      if (opts.killWhen && !killedAt && opts.killWhen.match.test(out)) {
        killedAt = Date.now();
        child.kill(opts.killWhen.signal ?? "SIGINT");
      }
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", onData);
    if (opts.stdin !== undefined) child.stdin.end(opts.stdin);
    else child.stdin.end();
    child.on("error", (e) => resolve({ code: -1, out: `${out}\nspawn error: ${e.message}` }));
    child.on("close", (code) => resolve({ code, out, elapsedAfterKillMs: killedAt ? Date.now() - killedAt : undefined }));
  });
}

const portOpen = (port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const s = net.connect(port, "127.0.0.1");
    s.once("connect", () => { s.destroy(); resolve(true); });
    s.once("error", () => resolve(false));
  });

const read = (dir: string, f: string) => fs.readFileSync(path.join(dir, f), "utf8");
const out = (name: string) => path.join(work, name);

describe.skipIf(!enabled)("CLI end to end (mock model)", () => {
  beforeAll(() => {
    execFileSync("pnpm", ["build"], { cwd: agentDir, stdio: "ignore" });
    expect(fs.existsSync(cli)).toBe(true);
  }, 120_000);

  it("single app: runs it, captures screenshots and video, generates and saves everything, with a cost summary", async () => {
    const r = await run(["run", sample, "--out", out("single"), "--yes"]);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/Mock model/);
    expect(r.out).toMatch(/Model cost this run:/);
    const d = path.join(out("single"), "sample-app");
    for (const f of ["report.json", "briefing.md", "linkedin.json", "portfolio.json", "cv-entry.json", "capture.json", "media/walkthrough.mp4", "media/walkthrough.gif", "media/screenshot-01.png"]) {
      expect(fs.existsSync(path.join(d, f)), f).toBe(true);
    }
    // one generation call produced every version: three LinkedIn posts, short and long portfolio, three CV bullet sets
    for (const f of ["linkedin-story.txt", "linkedin-technical.txt", "linkedin-short.txt", "portfolio-short.md", "portfolio-long.md", "portfolio.md"]) {
      expect(fs.existsSync(path.join(d, f)), f).toBe(true);
    }
    const pf = JSON.parse(read(d, "portfolio.json"));
    // the portfolio entry: every field, in the paste-sheet format, always a DRAFT
    expect(Object.keys(pf.long).sort()).toEqual(["appStoreUrl", "category", "endDate", "featured", "fullDescription", "gallery", "liveUrl", "playStoreUrl", "projectImage", "published", "repoUrl", "seoDescription", "seoTitle", "shortDescription", "slug", "sortOrder", "startDate", "status", "technologies", "title", "videoUrl"]);
    expect(pf.long).toMatchObject({ featured: false, published: false, sortOrder: 0, status: "active", liveUrl: null, videoUrl: "<VIDEO_LINK>" });
    expect(pf.long.startDate).toMatch(/^\d{4}-\d{2}-\d{2}$/); // from the git history
    expect(pf.long.seoTitle.length).toBeLessThanOrEqual(60);
    expect(pf.long.seoDescription.length).toBeLessThanOrEqual(160);
    const headings = ["PROBLEM", "SYSTEM", "EVIDENCE", "RESULT", "WHAT I LEARNED", "LIMITS", "LINKS"].map((h) => pf.long.fullDescription.indexOf(`\n${h}\n`));
    expect(headings.every((i, n) => i > 0 && (n === 0 || i > headings[n - 1]))).toBe(true); // all present, in order
    expect(pf.long.fullDescription).toMatch(/Not deployed/);
    expect(pf.long.fullDescription).not.toMatch(/\*\*|```/); // plain text
    expect(pf.short.shortDescription).toBe(pf.long.shortDescription);
    expect(pf.short.fullDescription.startsWith(`${pf.long.shortDescription}\n\n`)).toBe(true);
    expect(pf.long.gallery.length).toBeGreaterThanOrEqual(2);
    expect(pf.long.gallery.every((g: { file: string; alt: string }) => g.file.startsWith("media/") && g.alt.length > 5)).toBe(true);
    const sheet = read(d, "portfolio-long.md");
    expect(sheet).toMatch(/^# Portfolio entry: .* \(DRAFT, keep Published unticked\)/);
    expect(sheet).toContain("**Published:** **unticked (this keeps it a draft).**");
    expect(sheet).toContain(pf.long.fullDescription); // line breaks preserved inside the fenced block
    expect(read(d, "portfolio-short.md")).toContain(pf.short.fullDescription);
    const cv = JSON.parse(read(d, "cv-entry.json"));
    expect(cv.alternatives.map((x: { style: string }) => x.style)).toEqual(["balanced", "technical", "concise"]);
    expect(cv.bullets).toEqual(cv.alternatives[0].bullets);
    expect(JSON.parse(read(d, "linkedin.json")).variants).toHaveLength(3);
    const cap = JSON.parse(read(d, "capture.json"));
    expect(cap.mode).toBe("local");
    expect(cap.screenshots.length).toBeGreaterThanOrEqual(2);
    expect(JSON.parse(read(d, "report.json")).usage).toMatchObject({ model: "claude-sonnet-5-5", cached: false });
    expect(r.out).toMatch(/Dependencies are already installed/); // used the existing install, did not reinstall
  }, 240_000);

  it("monorepo (this repo): finds the real stack, the main app and its routes", async () => {
    // README prose names the live site: the CLI must ask before using it (n), then stop at the zero-screenshot warning (y = go on anyway).
    const r = await run(["run", repoRoot, "--out", out("mono"), "--no-run", "--no-upload"], { stdin: "n\ny\n" });
    expect(r.out).toMatch(/Found a deployed URL in your readme: https:\/\/shipnote-flax\.vercel\.app/);
    expect(r.out).toMatch(/Capture https:\/\/shipnote-flax\.vercel\.app instead of running the app locally\? \[Y\/n\]/);
    expect(r.out).toMatch(/Not using it/);
    expect(r.code).toBe(0);
    const rep = JSON.parse(read(path.join(out("mono"), "shipnote"), "report.json"));
    expect(rep.stack).toEqual(expect.arrayContaining(["Next.js", "React", "Tailwind CSS", "Supabase", "Three.js", "Claude API"]));
    expect(rep.routes).toEqual(expect.arrayContaining(["/", "/privacy", "/terms", "/demo", "/login"]));
    expect(rep.routes).not.toContain("/stats"); // that is the sample app under examples/, not the product
    expect(rep.startCommand).toMatch(/^pnpm --filter @shipnote\/web (run )?dev$/);
    expect(r.out).toMatch(/mainApp":"apps\/web"/);
  }, 240_000);

  it("deployed URL: captures the live site without starting anything locally", async () => {
    const r = await run(["run", sample, "--url", LIVE_URL, "--out", out("live"), "--no-upload", "--yes"]);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/Capturing the deployed URL/);
    expect(r.out).not.toMatch(/Starting app/);
    const cap = JSON.parse(read(path.join(out("live"), "sample-app"), "capture.json"));
    expect(cap.mode).toBe("deployed");
    expect(cap.baseUrl).toBe(LIVE_URL);
    expect(cap.screenshots.length).toBeGreaterThanOrEqual(1);
    // the status rule, positive case: a PUBLIC address that really answered is verified, so (and only so) the entry may say launched
    expect(r.out).toMatch(/Verified the live URL \(HTTP 200\)/);
    const pf = JSON.parse(read(path.join(out("live"), "sample-app"), "portfolio.json"));
    expect(pf.long).toMatchObject({ status: "launched", liveUrl: LIVE_URL, published: false, featured: false, sortOrder: 0 });
    expect(pf.long.fullDescription).toContain(`Live app: ${LIVE_URL}`);
    expect(pf.long.fullDescription).not.toMatch(/Not deployed/);
    expect(JSON.parse(read(path.join(out("live"), "sample-app"), "report.json")).facts).toMatchObject({ liveUrl: { url: LIVE_URL, status: 200 }, unverifiedUrl: null });
  }, 300_000);

  it("failed capture: warns that nothing was captured, defaults to No, and spends nothing", async () => {
    const broken = path.join(work, "broken-app");
    fs.mkdirSync(path.join(broken, "node_modules"), { recursive: true });
    fs.writeFileSync(path.join(broken, "package.json"), JSON.stringify({ name: "broken-app", scripts: { dev: "node -e \"process.exit(1)\"" }, dependencies: { next: "1" } }));
    fs.writeFileSync(path.join(broken, "package-lock.json"), "{}");
    fs.utimesSync(path.join(broken, "package-lock.json"), new Date(Date.now() - 60_000), new Date(Date.now() - 60_000));
    const r = await run(["run", broken, "--out", out("broken"), "--no-upload"], { stdin: "\n" }); // just press Enter
    expect(r.out).toMatch(/did not open port/);
    expect(r.out).toMatch(/No screenshots were captured/);
    expect(r.out).toMatch(/Spend the credit anyway\? \[y\/N\]/);
    expect(r.out).toMatch(/Stopped before the paid step/);
    expect(r.out).not.toMatch(/Mock model \(SHIPNOTE_MOCK_MODEL=1\): no API request is made/);
    expect(r.code).toBe(0);
    expect(fs.existsSync(path.join(out("broken"), "broken-app", "briefing.md"))).toBe(false);
  }, 240_000);

  it("Ctrl+C mid-run: stops cleanly, no model call, app and browser killed, nothing uploaded", async () => {
    const r = await run(["run", sample, "--out", out("sigint")], { stdin: "y\n", killWhen: { match: /Starting app/ } });
    expect(r.code).toBe(130);
    expect(r.out).toMatch(/Stopping: no further model call or upload will start/);
    expect(r.out).toMatch(/Interrupted\. No model call was started after Ctrl\+C and nothing was uploaded/);
    expect(r.out).not.toMatch(/About to call the model/);
    expect(r.out).not.toMatch(/Mock model \(SHIPNOTE_MOCK_MODEL=1\): no API request is made/);
    expect(r.out).not.toMatch(/Uploading draft/);
    expect(r.elapsedAfterKillMs ?? 0).toBeLessThan(30_000);
    await new Promise((res) => setTimeout(res, 4_000)); // the app's process group gets SIGTERM, then SIGKILL after 3s
    expect(await portOpen(3100), "the sample app's port must be free after Ctrl+C").toBe(false);
    expect(fs.existsSync(path.join(out("sigint"), "sample-app", "briefing.md"))).toBe(false);
  }, 180_000);

  it("cached re-run: same text reused with no new model call; --fresh forces a new one", async () => {
    const o = out("cache");
    const first = await run(["run", sample, "--out", o, "--yes", "--no-upload"]);
    expect(first.out).toMatch(/Mock model \(SHIPNOTE_MOCK_MODEL=1\): no API request is made/);
    const second = await run(["run", sample, "--out", o, "--yes", "--no-upload"]);
    expect(second.code).toBe(0);
    expect(second.out).toMatch(/reusing the cached text and attaching the current media\. No model call\./);
    expect(second.out).not.toMatch(/Mock model \(SHIPNOTE_MOCK_MODEL=1\): no API request is made/);
    expect(second.out).not.toMatch(/About to call the model/); // no prompt either: nothing to pay for
    expect(JSON.parse(read(path.join(o, "sample-app"), "report.json")).usage.cached).toBe(true);
    expect(JSON.parse(read(path.join(o, "sample-app"), "capture.json")).screenshots.length).toBeGreaterThanOrEqual(2);
    const fresh = await run(["run", sample, "--out", o, "--yes", "--no-upload", "--fresh"]);
    expect(fresh.out).toMatch(/Mock model \(SHIPNOTE_MOCK_MODEL=1\): no API request is made/);
    expect(JSON.parse(read(path.join(o, "sample-app"), "report.json")).usage.cached).toBe(false);
  }, 400_000);

  it("--dry-run: captures, prints the estimate, makes no model call and writes no text", async () => {
    const r = await run(["run", sample, "--out", out("dry"), "--dry-run"]);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/Dry run: analysis and capture are done; no model call is made and nothing is uploaded/);
    expect(r.out).toMatch(/A real run would send ~\d+ input tokens and 2 screenshot\(s\) to claude-sonnet-5-5: about \$0\.\d+/);
    expect(r.out).not.toMatch(/Mock model \(SHIPNOTE_MOCK_MODEL=1\): no API request is made/);
    expect(r.out).not.toMatch(/About to call the model/);
    expect(fs.existsSync(path.join(out("dry"), "sample-app", "briefing.md"))).toBe(false);
    expect(fs.existsSync(path.join(out("dry"), "sample-app", "media", "screenshot-01.png"))).toBe(true);
  }, 240_000);

  it("not linked: says so before the paid step, and a non-interactive run without --yes never spends", async () => {
    const r = await run(["run", sample, "--out", out("unlinked"), "--no-upload"], { stdin: "n\n" });
    const iNot = r.out.indexOf("Dashboard:    NOT linked");
    const iAsk = r.out.indexOf("Continue? [Y/n]");
    expect(iNot).toBeGreaterThan(-1);
    expect(iAsk).toBeGreaterThan(iNot); // said before it asks to continue
    expect(r.out).toMatch(/Dashboard: not linked \(results stay on this machine\)/); // and at the very start
    expect(r.out).toMatch(/shipnote login/);
    const silent = await run(["run", sample, "--out", out("silent"), "--no-upload"]); // stdin closed, no --yes
    expect(silent.out).toMatch(/no answer available: treating as No/);
    expect(silent.out).toMatch(/Stopped before the paid step/);
  }, 400_000);

  it("a saved localhost dashboard is called out at the start", async () => {
    const cfg = path.join(work, "cfg-local");
    fs.mkdirSync(path.join(cfg, "shipnote"), { recursive: true });
    fs.writeFileSync(path.join(cfg, "shipnote", "credentials.json"), JSON.stringify({ dashboardUrl: "http://localhost:3000", supabaseUrl: "https://x.supabase.co", anonKey: "a", accessToken: "t", refreshToken: "r", userId: "u" }));
    const r = await run(["run", sample, "--out", out("localdash"), "--dry-run", "--no-run"], { env: { XDG_CONFIG_HOME: cfg } });
    expect(r.out).toMatch(/Dashboard: http:\/\/localhost:3000 \(linked\)/);
    expect(r.out).toMatch(/This is a local address\. To use the hosted dashboard run: shipnote login --dashboard https:\/\/shipnote-flax\.vercel\.app/);
  }, 120_000);
});

// ---------------------------------------------------------------------------------------------------------------------
// The REAL model path (real Anthropic SDK, real request building, real response parsing) against a local fake of the
// Anthropic API, so it is verified without spending anything. The fake checks the request and can return errors.
// ---------------------------------------------------------------------------------------------------------------------
import http from "node:http";

const FAKE_KEY = "sk-ant-fake-key-for-tests-0000000000";
/** A reply that breaks the honesty rules: invented evidence numbers, a production claim and invented users. */
const badOutput = () => ({ ...GOOD_OUTPUT, portfolio: { ...GOOD_OUTPUT.portfolio, evidence: "- 97.32% line coverage.\n- 8 new tests.", result: "Live in production with 500 users." } });
const GOOD_OUTPUT = {
  briefing: { whatIBuilt: "A two-page habit tracker.", stack: ["Next.js"], keyDecisions: [{ decision: "Plain divs for the chart", why: "No chart library needed." }], impressive: ["Small and readable"], interviewQuestions: [{ question: "Why no chart library?", answer: "Seven bars do not justify a dependency." }], shouldBeAbleToExplain: ["How the chart is sized"] },
  linkedinVariants: [
    { style: "story", text: "I built a small habit tracker in Next.js with a Today page and a Stats page, and kept the chart as plain divs." },
    { style: "technical", text: "The weekly chart in app/stats/page.tsx maps an array to divs sized by percentage." },
    { style: "short", text: "A small Next.js habit tracker with a plain-div chart." },
  ],
  portfolio: {
    title: "Habit Tracker", shortDescription: "A two-page Next.js habit tracker with a weekly chart drawn from plain divs, meant to be read and reviewed by a person.",
    category: "Web", technologies: ["Next.js", "React", "TypeScript"], status: "launched", seoTitle: "Habit Tracker: a two-page Next.js app", seoDescription: "A small Next.js habit tracker with streaks and a weekly chart drawn without a chart library.",
    context: "Fixture app for testing Shipnote. Not deployed: no live URL was verified.",
    problem: "I wanted a small app with two screens to run Shipnote on.", system: "Two server components read one data module and draw the weekly chart from divs.",
    evidence: "No timings, coverage or CI results exist in the project. Verified: the app starts and renders its routes.",
    result: "The app runs locally and shows habits with streaks and a weekly chart.", learned: "- Plain divs were enough for seven bars.",
    limits: "- Not deployed.\n- No tests were run by Shipnote.\n- Data is a constant, so nothing is saved.",
    extraLinks: [{ label: "The issue", url: "https://example.invalid/not-in-the-project" }], projectImage: "media/screenshot-02.png",
    gallery: [{ file: "media/screenshot-02.png", alt: "The weekly Stats page with seven bars from Monday to Sunday" }, { file: "media/screenshot-01.png", alt: "The Today page listing four habits with check marks and streaks" }],
    summary: "A two-page habit tracker.\nBuilt with Next.js.\nNot deployed.",
  },
  cv: {
    name: "Habit Tracker", role: "Developer", tech: ["Next.js"],
    bulletSets: [
      { style: "balanced", bullets: ["Built a two-page Next.js app.", "Drew the chart with plain divs."] },
      { style: "technical", bullets: ["Rendered weekly completion with percentage-sized divs.", "Kept data in one module."] },
      { style: "concise", bullets: ["Built a Next.js habit tracker."] },
    ],
  },
};

/** The parts of a Messages API request body that these tests check. */
interface FakeBody {
  model: string; max_tokens: number; system?: Array<{ text: string }>;
  output_config: { format: { type: string; schema: { additionalProperties?: boolean } } };
  messages: Array<{ content: Array<{ type: string; cache_control?: { type: string }; source?: { media_type: string; data: string } }> }>;
}

interface Fake { url: string; requests: Array<{ headers: http.IncomingHttpHeaders; body: FakeBody }>; mode: string; close: () => Promise<void> }

async function startFakeAnthropic(): Promise<Fake> {
  const fake: Fake = { url: "", requests: [], mode: "ok", close: async () => undefined };
  const server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (d) => (raw += d));
    req.on("end", () => {
      const send = (status: number, body: unknown) => { res.writeHead(status, { "content-type": "application/json", "x-should-retry": "false" }); res.end(JSON.stringify(body)); };
      if (req.method !== "POST" || !req.url?.startsWith("/v1/messages")) return send(404, { type: "error", error: { type: "not_found_error", message: "no" } });
      fake.requests.push({ headers: req.headers, body: JSON.parse(raw || "{}") as FakeBody });
      const err = (status: number, type: string, message: string) => send(status, { type: "error", error: { type, message } });
      const reply = (o: unknown) => send(200, { id: "msg_fake", type: "message", role: "assistant", model: "claude-sonnet-5-5", stop_reason: "end_turn", stop_sequence: null, content: [{ type: "text", text: JSON.stringify(o) }], usage: { input_tokens: 1000, output_tokens: 2000, cache_creation_input_tokens: 3000, cache_read_input_tokens: 0 } });
      switch (fake.mode) {
        case "usage_limit": return err(400, "invalid_request_error", "You have reached your specified API usage limits. You will regain access on 2026-12-01 at 00:00 UTC.");
        case "credit": return err(400, "invalid_request_error", "Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.");
        case "invalid_key": return err(401, "authentication_error", "invalid x-api-key");
        case "rate_limit": return err(429, "rate_limit_error", "This request would exceed your rate limit.");
        case "overloaded": return err(529, "overloaded_error", "Overloaded");
        case "invented": return reply(fake.requests.length === 1 ? badOutput() : GOOD_OUTPUT); // breaks the rules once, then fixes it when told
        case "always_invented": return reply(badOutput());
        default:
          return reply(GOOD_OUTPUT);
      }
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  fake.url = `http://127.0.0.1:${(server.address() as net.AddressInfo).port}`;
  fake.close = () => new Promise((r) => server.close(() => r()));
  return fake;
}

describe.skipIf(!enabled)("CLI against a fake Anthropic API (real SDK path, free)", () => {
  let fake: Fake;
  const cfg = path.join(work, "cfg-fake");
  const env = () => ({ SHIPNOTE_MOCK_MODEL: "", ANTHROPIC_BASE_URL: fake.url, ANTHROPIC_API_KEY: FAKE_KEY, XDG_CONFIG_HOME: cfg });
  /** The tests that add extra paid runs use their own config folder, so they do not change the day's running total checked below. */
  const isolated = (name: string) => ({ ...env(), XDG_CONFIG_HOME: path.join(work, `cfg-fake-${name}`) });
  beforeAll(async () => { fake = await startFakeAnthropic(); });
  afterAll(async () => { await fake.close(); });

  it("sends exactly the request it promised, parses the response, and prices it", async () => {
    fake.mode = "ok"; fake.requests.length = 0;
    const r = await run(["run", sample, "--out", out("fake-ok"), "--yes", "--no-upload", "--fresh"], { env: env() });
    expect(r.code).toBe(0);
    expect(fake.requests).toHaveLength(1); // one call, no retry needed
    const { headers, body } = fake.requests[0]!;
    expect(headers["authorization"]).toBe(`Bearer ${FAKE_KEY}`); // the user's own key, nothing else
    expect(body.model).toBe("claude-sonnet-5-5");
    expect(body.max_tokens).toBe(10000); // output capped
    expect(typeof body.system?.[0]?.text).toBe("string");
    expect(body.output_config.format.type).toBe("json_schema");
    expect(body.output_config.format.schema.additionalProperties).toBe(false); // the API rejects schemas without this
    const content = body.messages[0]!.content;
    expect(content[0].cache_control).toEqual({ type: "ephemeral" }); // the big project context is cached
    const images = content.filter((c) => c.type === "image");
    expect(images.length).toBe(2); // at most 4, here both screenshots
    for (const i of images) { expect(i.source?.media_type).toBe("image/jpeg"); expect(i.source?.data.length ?? 0).toBeLessThan(400_000); } // downscaled
    expect(content.at(-1)!.type).toBe("text"); // the per-run task comes after the cached prefix
    // cost: 1000 in + 3000 cache-write (1.25x) + 2000 out at $2/$10 per MTok = $0.0295
    expect(r.out).toMatch(/Cost this run: 1000 in \/ 2000 out \/ 3000 cache-write \/ 0 cache-read tokens on claude-sonnet-5-5 = \$0\.0295/);
    expect(r.out).toMatch(/Today: \$0\.0295 across 1 paid run today/);
    expect(JSON.parse(fs.readFileSync(path.join(cfg, "shipnote", "usage.json"), "utf8"))).toBeTruthy();
    const rep = JSON.parse(read(path.join(out("fake-ok"), "sample-app"), "report.json"));
    expect(rep.usage).toMatchObject({ costUsd: 0.0295, cached: false, inputTokens: 1000, outputTokens: 2000, cacheCreationTokens: 3000 });
    expect(read(path.join(out("fake-ok"), "sample-app"), "linkedin-story.txt")).toMatch(/habit tracker/i);
  }, 240_000);

  it("the prompt carries the honesty rules and the verified facts", async () => {
    fake.mode = "ok"; fake.requests.length = 0;
    await run(["run", sample, "--out", out("fake-prompt"), "--yes", "--no-upload", "--fresh"], { env: isolated("prompt") });
    const { body } = fake.requests[0]!;
    const system = body.system![0]!.text;
    expect(system).toMatch(/PLAIN TEXT ONLY/);
    expect(system).toMatch(/Never estimate, round or invent a number/);
    expect(system).toMatch(/limits: ALWAYS present/);
    expect(system).toMatch(/Never "launched" otherwise/);
    const task = (body.messages[0]!.content.at(-1) as unknown as { text: string }).text;
    expect(task).toMatch(/VERIFIED FACTS/);
    expect(task).toMatch(/NO live URL was verified: do not present the project as deployed or live/);
    expect(task).toMatch(/Commits: \d+/);
    expect(task).toMatch(/media\/screenshot-01\.png/); // the model is told the exact file names for the gallery
  }, 240_000);

  it("a reply with invented numbers or a production claim is rejected, repaired once, and only the honest version is saved", async () => {
    fake.mode = "invented"; fake.requests.length = 0;
    const r = await run(["run", sample, "--out", out("fake-invented"), "--yes", "--no-upload", "--fresh"], { env: isolated("invented") });
    expect(r.code).toBe(0);
    expect(fake.requests).toHaveLength(2); // one repair retry, no more
    const retry = JSON.stringify(fake.requests[1]!.body.messages);
    expect(retry).toMatch(/EVIDENCE contains numbers that are not in the project/);
    expect(retry).toMatch(/claims deployment/);
    const pf = JSON.parse(read(path.join(out("fake-invented"), "sample-app"), "portfolio.json"));
    expect(pf.long.fullDescription).not.toMatch(/97\.32|500 users|production/);
    expect(pf.long.status).toBe("active"); // the model said "launched"; no live URL was verified
    expect(pf.long.fullDescription).not.toContain("example.invalid"); // the invented link became a placeholder
    expect(pf.long.fullDescription).toContain("The issue: <THE_ISSUE_LINK>");
  }, 240_000);

  it("a reply that stays dishonest after the repair is never saved or uploaded", async () => {
    fake.mode = "always_invented"; fake.requests.length = 0;
    const dir = out("fake-dishonest");
    const r = await run(["run", sample, "--out", dir, "--yes", "--no-upload", "--fresh"], { env: isolated("dishonest") });
    expect(r.code).not.toBe(0);
    expect(fake.requests).toHaveLength(2);
    expect(r.out).toMatch(/still invalid after retry/);
    expect(fs.existsSync(path.join(dir, "sample-app", "portfolio.json"))).toBe(false);
  }, 240_000);

  it("a running total builds up across paid runs in a day", async () => {
    fake.mode = "ok";
    const r = await run(["run", sample, "--out", out("fake-ok2"), "--yes", "--no-upload", "--fresh", "--no-run"], { env: env() });
    expect(r.out).toMatch(/Today: \$0\.0590 across 2 paid runs today/);
  }, 120_000);

  it.each([
    ["usage_limit", /reached the usage limit set in its console\. It resets on 2026-12-01\. Raise the limit at https:\/\/console\.anthropic\.com\/settings\/limits/],
    ["credit", /out of credit\. Add credit at https:\/\/console\.anthropic\.com\/settings\/billing/],
    ["invalid_key", /rejected your API key\. Run `shipnote key`/],
    ["rate_limit", /rate-limiting this key\. Wait a minute/],
    ["overloaded", /overloaded or having trouble right now/],
  ])("API failure '%s' is explained in plain words with the next step (and no raw JSON)", async (mode, message) => {
    fake.mode = mode;
    const r = await run(["run", sample, "--out", out(`fake-${mode}`), "--yes", "--no-upload", "--fresh", "--no-run"], { env: env() });
    expect(r.code).toBe(1);
    expect(r.out).toMatch(message);
    expect(r.out).not.toMatch(/"type":"error"/);
    expect(r.out).not.toMatch(/request_id/);
  }, 120_000);

  it("--max-cost stops the run before any request is made", async () => {
    fake.mode = "ok"; fake.requests.length = 0;
    const r = await run(["run", sample, "--out", out("fake-cap"), "--yes", "--no-upload", "--fresh", "--no-run", "--max-cost", "0.001"], { env: env() });
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/exceeds --max-cost \$0\.00/);
    expect(fake.requests).toHaveLength(0);
  }, 120_000);

  it("Ctrl+C during the model call aborts the request and still exits cleanly", async () => {
    fake.mode = "ok"; fake.requests.length = 0;
    const slow = http.createServer(() => { /* never answers */ });
    await new Promise<void>((r) => slow.listen(0, "127.0.0.1", r));
    const slowUrl = `http://127.0.0.1:${(slow.address() as net.AddressInfo).port}`;
    const r = await run(["run", sample, "--out", out("fake-int"), "--yes", "--no-upload", "--fresh", "--no-run"], { env: { ...env(), ANTHROPIC_BASE_URL: slowUrl }, killWhen: { match: /Dashboard: not linked \(results stay[^\n]*\n(?:[^\n]*\n)*[^\n]*Estimated:/ } });
    slow.close();
    expect(r.code).toBe(130);
    expect(r.out).toMatch(/Interrupted\./);
  }, 120_000);
});

// Cleanup for the whole file. It must NOT live inside the first describe: the second one still needs `work`.
afterAll(() => { fs.rmSync(work, { recursive: true, force: true }); });
