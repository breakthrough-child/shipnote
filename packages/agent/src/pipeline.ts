import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import type { Capture } from "@shipnote/shared";
import { DEFAULT_TOKEN_BUDGET, analyzeProject, type Analysis } from "./analyze.js";
import { verifyLiveUrl } from "./verify.js";
import { loadCreds } from "./auth.js";
import { cacheKey, gitCommit, readCache, writeCache } from "./cache.js";
import { captureApp, emptyCapture } from "./capture.js";
import { CostTracker, formatUsd } from "./cost.js";
import { needsInstall, type PackageManager } from "./detect.js";
import { DEFAULT_MAX_OUTPUT_TOKENS, assemble, estimateRun, factsKey, generateAll, ModelOutputSchema, qualityIssues, type Generated } from "./generate.js";
import { throwIfInterrupted } from "./interrupt.js";
import { getModel } from "./llm.js";
import { log, Progress } from "./log.js";
import { isMockModel } from "./mock.js";
import { writeOutput } from "./output.js";
import { confirm } from "./prompt.js";
import { installDependencies, isPortFree, isReachable, killProcess, startProcess, waitForPort } from "./runner.js";
import { uploadDraft } from "./upload.js";
import { formatToday, recordSpend, todayTotal } from "./usage.js";

export interface RunOptions {
  target: string;
  repo?: string;
  url?: string;
  run: boolean;
  outRoot: string;
  voiceFile?: string;
  noUpload?: boolean;
  maxCostUsd: number;
  tokenBudget?: number;
  maxOutputTokens?: number;
  /** --fresh: ignore the generation cache and call the model again. */
  fresh?: boolean;
  /** --yes: answer yes to every question (needed for non-interactive runs). */
  yes?: boolean;
  /** --dry-run: analyse and capture, print the estimated cost, make no model call. */
  dryRun?: boolean;
  installTimeoutMs?: number;
}

export interface RunResult {
  outDir: string;
  dashboardUrl: string | null;
  costSummary: string;
  dryRun: boolean;
  /** true when the text came from the cache and no model call was made */
  cached: boolean;
}

/** The user chose not to continue (a declined prompt). Nothing paid happened. */
export class UserStoppedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UserStoppedError";
  }
}

const isLocalhost = (u: string): boolean => /^https?:\/\/(localhost|127\.|0\.0\.0\.0|\[::1\])/i.test(u);

/** Decide whether to use a deployed URL found in package.json / vercel.json / README. Config and --url are trusted; everything else is confirmed. */
export async function resolveDeployedUrl(a: Analysis, o: { url?: string; yes?: boolean }): Promise<string | null> {
  const url = a.report.deployedUrl;
  if (!url) return null;
  if (a.urlSource === "flag" || a.urlSource === "config") return url;
  log.info(`Found a deployed URL in your ${a.urlSource}: ${url}`);
  const ok = await confirm(`Capture ${url} instead of running the app locally?`, { defaultYes: true, yes: o.yes });
  if (!ok) {
    log.info("Not using it. (Pass --url <address> to choose one yourself.)");
    return null;
  }
  if (!(await isReachable(url))) {
    log.warn("That address did not respond, so it will not be used.", { url });
    return null;
  }
  return url;
}

export async function runPipeline(o: RunOptions): Promise<RunResult> {
  const progress = new Progress(5);
  let root = path.resolve(o.target);
  let tmp: string | null = null;

  if (o.repo) {
    if (!/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+/.test(o.repo)) throw new Error(`Expected a https://github.com/<owner>/<repo> URL, got: ${o.repo}`);
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "shipnote-"));
    log.info("Cloning repo", { repo: o.repo });
    execFileSync("git", ["clone", "--depth", "50", o.repo, tmp], { stdio: "ignore" });
    root = tmp;
  }
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) throw new Error(`Project path not found: ${root}`);

  try {
    // 1. Analyse
    progress.step("Analyzing project");
    const a = analyzeProject(root, { repoUrl: o.repo ?? null, urlOverride: o.url ?? null, tokenBudget: o.tokenBudget ?? DEFAULT_TOKEN_BUDGET });
    log.info("Detected", { name: a.report.name, stack: a.report.stack.slice(0, 8), start: a.report.startCommand, routes: a.report.routes.length, mainApp: a.mainApp?.dir ?? null, contextTokens: a.contextTokens });
    const deployedUrl = await resolveDeployedUrl(a, o);
    a.report.deployedUrl = deployedUrl;
    const outDir = path.resolve(o.outRoot, a.report.slug);
    fs.mkdirSync(outDir, { recursive: true });
    throwIfInterrupted();

    // 2. Run and capture
    progress.step("Running & capturing");
    let capture: Capture;
    if (deployedUrl) {
      log.info("Capturing the deployed URL", { url: deployedUrl });
      capture = await captureApp({ baseUrl: deployedUrl, mode: "deployed", routes: a.report.routes.length ? a.report.routes : ["/"], captureRoutes: a.captureRoutes, outDir, config: a.config });
    } else if (o.run && a.report.startCommand) {
      capture = await captureLocal(root, a, outDir, o);
    } else {
      capture = emptyCapture(o.run ? "No start command or deployed URL detected." : "Skipped running the app (--no-run).");
    }
    for (const n of capture.notes) log.info(n);
    // "Live" has to mean live: only a public address that really answered counts, and only that can make the portfolio entry say launched.
    const live = deployedUrl ? await verifyLiveUrl(deployedUrl) : null;
    a.report.facts = { ...a.report.facts!, liveUrl: live, unverifiedUrl: deployedUrl && !live ? deployedUrl : a.report.facts?.unverifiedUrl ?? null, screenshotCount: capture.screenshots.length };
    if (deployedUrl) log.info(live ? `Verified the live URL (HTTP ${live.status}).` : "That address could not be verified as a public live site, so the portfolio entry will not call the project live.", { url: deployedUrl });
    throwIfInterrupted();

    // 3. Generate (the only paid step)
    progress.step("Generating briefing, LinkedIn, portfolio and CV");
    const voice = o.voiceFile && fs.existsSync(o.voiceFile) ? fs.readFileSync(o.voiceFile, "utf8") : null;
    const model = getModel();
    const mock = isMockModel();
    const tracker = new CostTracker(model, o.maxCostUsd);
    const maxTokens = o.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS;
    const commit = gitCommit(root);
    const cacheDir = path.join(o.outRoot, ".cache");
    const key = cacheKey(commit, a.context, [model, String(maxTokens), voice ?? "", mock ? "mock" : "real", factsKey(a.report.facts!)]);
    const cachedOut = o.fresh ? null : readCache<unknown>(cacheDir, a.report.slug, key);
    const parsedCached = cachedOut ? ModelOutputSchema.safeParse(cachedOut) : null;
    // Cached text must still pass today's honesty checks (a live URL may have stopped answering since): otherwise it is not reused.
    const staleIssues = parsedCached?.success ? qualityIssues(parsedCached.data, { facts: a.report.facts!, sourceText: a.context }) : [];
    if (staleIssues.length) log.info("The cached text no longer passes the checks, so it will be written again.", { issues: staleIssues.slice(0, 3) });
    const cacheHit = !!parsedCached?.success && staleIssues.length === 0;
    const est = estimateRun(a, capture, model, maxTokens);

    if (o.dryRun) {
      log.info("Dry run: analysis and capture are done; no model call is made and nothing is uploaded.");
      if (cacheHit) log.info("The text for this project is already cached, so a real run would cost $0 (only new media would be attached).");
      else log.info(`A real run would send ~${est.inputTokens} input tokens and ${est.images} screenshot(s) to ${model}: about ${formatUsd(est.typicalUsd)} (worst case ${formatUsd(est.worstUsd)}, your cap is ${formatUsd(o.maxCostUsd)}).`);
      return { outDir, dashboardUrl: null, costSummary: "dry run: nothing spent", dryRun: true, cached: cacheHit };
    }

    let generated: Generated;
    if (cacheHit) {
      log.info("Project text unchanged (same commit and content): reusing the cached text and attaching the current media. No model call.", { commit: commit?.slice(0, 8) ?? null });
      generated = assemble(a, capture, parsedCached!.data);
    } else {
      await confirmPaidStep({ a, capture, model, est, maxCostUsd: o.maxCostUsd, mock, o });
      throwIfInterrupted();
      const g = await generateAll(a, capture, outDir, voice, tracker, maxTokens);
      generated = g.generated;
      writeCache(cacheDir, a.report.slug, key, g.raw);
    }
    const { briefing, content } = generated;
    const u = tracker.usage;
    a.report.usage = { model, inputTokens: u.input, outputTokens: u.output, cacheCreationTokens: u.cacheCreation, cacheReadTokens: u.cacheRead, costUsd: Number(tracker.spent.toFixed(6)), cached: cacheHit, commit };
    const runCost = cacheHit ? "$0.0000 (cache hit, no model call)" : mock ? `${tracker.summary()} (mock: nothing charged)` : tracker.summary();
    log.info(`Cost this run: ${runCost}`);
    if (!cacheHit && !mock) log.info(`Today: ${formatToday(recordSpend(tracker.spent))}`);
    else if (!mock) log.info(`Today: ${formatToday(todayTotal())}`);

    // 4. Save locally
    throwIfInterrupted();
    progress.step("Saving locally");
    writeOutput(outDir, a.report, briefing, capture, content);

    // 5. Upload
    throwIfInterrupted();
    progress.step("Uploading draft");
    const dashboardUrl = o.noUpload ? null : await uploadDraft(outDir, a.report, briefing, capture, content);
    return { outDir, dashboardUrl, costSummary: runCost, dryRun: false, cached: cacheHit };
  } finally {
    if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** Print what is about to be paid for and ask. Never proceeds silently without --yes. */
async function confirmPaidStep(p: { a: Analysis; capture: Capture; model: string; est: ReturnType<typeof estimateRun>; maxCostUsd: number; mock: boolean; o: RunOptions }): Promise<void> {
  const { a, capture, model, est, mock, o } = p;
  const creds = loadCreds();
  const shots = capture.screenshots.length;
  const lines = [
    "About to call the model (the only paid step):",
    `  Project:      ${a.report.name}${a.report.stack.length ? ` (${a.report.stack.slice(0, 5).join(", ")})` : ""}`,
    `  Screenshots:  ${shots} captured${shots ? `, ${est.images} sent to the model (downscaled)` : ""}`,
    mock ? "  Model:        MOCK (SHIPNOTE_MOCK_MODEL=1): no API request, nothing is charged" : `  Model:        ${model}`,
    mock ? "  Estimated:    $0 (mock)" : `  Estimated:    about ${formatUsd(est.typicalUsd)} (worst case ${formatUsd(est.worstUsd)}; your cap is ${formatUsd(p.maxCostUsd)})`,
    ...(mock ? [] : [`  Today so far: ${formatToday(todayTotal())}`]),
    creds
      ? `  Dashboard:    ${creds.dashboardUrl}${isLocalhost(creds.dashboardUrl) ? "  (WARNING: this is a local address; run `shipnote login --dashboard https://shipnote-flax.vercel.app`)" : " (linked)"}`
      : "  Dashboard:    NOT linked. Results will stay on this machine. Run `shipnote login` to sync them.",
  ];
  for (const l of lines) log.info(l);
  if (shots === 0) {
    log.warn("No screenshots were captured, so the draft would have no images. Check the notes above, or use --url / --no-run deliberately.");
  }
  const ok = await confirm(shots === 0 ? "Spend the credit anyway?" : "Continue?", { defaultYes: shots > 0, yes: o.yes });
  if (!ok) throw new UserStoppedError("Stopped before the paid step. No model call was made and nothing was spent.");
}

async function captureLocal(root: string, a: Analysis, outDir: string, o: RunOptions): Promise<Capture> {
  const pm = (a.report.packageManager ?? "npm") as PackageManager;
  if (a.installCommand && needsInstall(root, pm)) {
    log.info(`Installing dependencies with ${pm} (timeout ${Math.round((o.installTimeoutMs ?? 300_000) / 60_000)} min): ${a.installCommand}`);
    const r = await installDependencies(a.installCommand, root, { timeoutMs: o.installTimeoutMs, progress: (line) => log.info(`  install: ${line.slice(0, 110)}`) });
    throwIfInterrupted();
    if (!r.ok) {
      log.warn(`Dependency install ${r.reason === "timeout" ? "timed out" : "failed"}${r.detail ? `: ${r.detail}` : ""}`);
      const cont = await confirm("Continue without running the app (no screenshots from it)?", { defaultYes: true, yes: o.yes });
      if (!cont) throw new UserStoppedError("Stopped: dependencies could not be installed. Try again, install them yourself, or use --no-run or --url <deployed address>.");
      return emptyCapture("Dependencies could not be installed, so the app was not run. Use --url <deployed address> to capture a live site.");
    }
  } else if (a.installCommand) {
    log.info("Dependencies are already installed and up to date; skipping install.");
  }

  let port = a.port;
  if (!(await isPortFree(port))) {
    const alt = port + 1000;
    log.warn(`Port ${port} is busy; trying ${alt}`);
    port = alt;
  }
  const command = a.report.startCommand!.replace(/\{port\}/g, String(port));
  const child = startProcess(`PORT=${port} ${command}`, root);
  try {
    log.info("Starting app", { cmd: command, port });
    const up = await waitForPort(port, 90_000, () => !!child.exitCode || throwIfInterruptedBool());
    throwIfInterrupted();
    if (!up) return emptyCapture(`The app did not open port ${port} within 90s${child.exitCode ? ` (it exited with code ${child.exitCode})` : ""}. Start it yourself and pass --url http://localhost:${port}, or set startCommand in shipnote.config.json.`);
    return await captureApp({ baseUrl: `http://127.0.0.1:${port}`, mode: "local", routes: a.report.routes.length ? a.report.routes : ["/"], captureRoutes: a.captureRoutes, outDir, config: a.config });
  } finally {
    killProcess(child);
  }
}

function throwIfInterruptedBool(): boolean {
  try {
    throwIfInterrupted();
    return false;
  } catch {
    return true;
  }
}
