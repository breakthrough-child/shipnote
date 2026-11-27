#!/usr/bin/env node
import { Command } from "commander";
import path from "node:path";
import { DEFAULT_DASHBOARD_URL, credsPath, loadCreds, login } from "./auth.js";
import { loadEnv } from "./env.js";
import { InterruptedError, installInterruptHandlers } from "./interrupt.js";
import { clearKey, ensureApiKey, maskKey, promptHidden, readSavedKey, saveKey, validateKey } from "./keys.js";
import { log } from "./log.js";
import { closePrompts } from "./prompt.js";
import { isMockModel } from "./mock.js";
import { UserStoppedError, runPipeline } from "./pipeline.js";
import { killAll } from "./runner.js";

loadEnv();
installInterruptHandlers(killAll);

const isLocalhost = (u: string): boolean => /^https?:\/\/(localhost|127\.|0\.0\.0\.0|\[::1\])/i.test(u);

/** Print which dashboard results go to, and warn about a leftover localhost address. */
function printDashboardStatus(): void {
  const creds = loadCreds();
  if (!creds) {
    log.info("Dashboard: not linked (results stay on this machine). Run `shipnote login` to sync them.");
    return;
  }
  log.info(`Dashboard: ${creds.dashboardUrl} (linked)`);
  if (isLocalhost(creds.dashboardUrl)) log.warn(`This is a local address. To use the hosted dashboard run: shipnote login --dashboard ${DEFAULT_DASHBOARD_URL}`);
}

const program = new Command().name("shipnote").description("Turn a finished project into a career package").version("0.2.0");

program
  .command("run [path]")
  .description("Analyze, run and capture a project, then generate briefing, LinkedIn, portfolio and CV content")
  .option("--repo <github-url>", "clone a GitHub repo into a temp dir")
  .option("--url <deployed-url>", "capture this live URL instead of running locally (skips the confirmation)")
  .option("--no-run", "do not start the app")
  .option("--out <dir>", "output directory", "./shipnote-output")
  .option("--voice <file>", "style guide file (default: ~/.config/shipnote/voice.md)")
  .option("--no-upload", "skip uploading to the dashboard")
  .option("-y, --yes", "answer yes to every question (required for non-interactive runs)")
  .option("--dry-run", "analyze and capture, print the estimated cost, make no model call")
  .option("--fresh", "ignore the cache and regenerate the text with a new model call")
  .option("--no-cache", "same as --fresh")
  .option("--max-cost <usd>", "abort if the estimated model cost would exceed this", "1")
  .option("--token-budget <tokens>", "max project-analysis tokens sent to the model", "60000")
  .option("--max-output-tokens <tokens>", "max output tokens for the generation call", "10000")
  .option("--install-timeout <minutes>", "give up on dependency installs after this long", "5")
  .action(async (p: string | undefined, opts: { repo?: string; url?: string; run: boolean; out: string; voice?: string; upload: boolean; yes?: boolean; dryRun?: boolean; fresh?: boolean; cache: boolean; maxCost: string; tokenBudget: string; maxOutputTokens: string; installTimeout: string }) => {
    if (!p && !opts.repo) { log.error("Provide a project <path> or --repo <github-url>"); process.exit(2); }
    try {
      if (!Number.isFinite(Number(opts.maxCost)) || Number(opts.maxCost) <= 0) throw new Error("--max-cost must be a positive number of USD");
      if (isMockModel()) log.info("SHIPNOTE_MOCK_MODEL=1: using the mock model (no API request, nothing is charged).");
      printDashboardStatus();
      if (!opts.dryRun) await ensureApiKey();
      const voiceFile = opts.voice ?? path.join(path.dirname(credsPath()), "voice.md");
      const r = await runPipeline({
        target: p ?? ".", repo: opts.repo, url: opts.url, run: opts.run, outRoot: opts.out, voiceFile, noUpload: !opts.upload,
        yes: opts.yes, dryRun: opts.dryRun, fresh: opts.fresh || !opts.cache,
        maxCostUsd: Number(opts.maxCost), tokenBudget: Number(opts.tokenBudget), maxOutputTokens: Number(opts.maxOutputTokens),
        installTimeoutMs: Math.max(1, Number(opts.installTimeout) || 5) * 60_000,
      });
      closePrompts();
      if (r.dryRun) { log.info(`Dry run complete. Local output: ${r.outDir}`); return; }
      log.info(`Done. Local output: ${r.outDir}`);
      log.info(`Model cost this run: ${r.costSummary}`);
      if (r.dashboardUrl) log.info(`Review in dashboard: ${r.dashboardUrl}`);
    } catch (e) {
      closePrompts();
      if (e instanceof InterruptedError) { log.warn("Interrupted. No model call was started after Ctrl+C and nothing was uploaded."); process.exit(130); }
      if (e instanceof UserStoppedError) { log.info(e.message); process.exit(0); }
      log.error(e instanceof Error ? e.message : String(e));
      process.exit(1);
    }
  });

program
  .command("login")
  .description("Link this CLI to your Shipnote dashboard account")
  .option("--dashboard <url>", "dashboard base URL", DEFAULT_DASHBOARD_URL)
  .action(async (opts: { dashboard: string }) => {
    try {
      if (isLocalhost(opts.dashboard)) log.warn("That is a local address: only use it while developing Shipnote itself.");
      log.info(`Linking to ${opts.dashboard}`);
      const c = await login(opts.dashboard);
      log.info(`Linked to ${c.dashboardUrl}.`, { userId: c.userId });
    } catch (e) {
      if (e instanceof InterruptedError) process.exit(130);
      log.error(e instanceof Error ? e.message : String(e));
      process.exit(1);
    }
  });

program
  .command("key")
  .description("Set, show or remove the Anthropic API key Shipnote uses (stored in ~/.config/shipnote, owner-only)")
  .option("--clear", "remove the saved key")
  .action(async (opts: { clear?: boolean }) => {
    try {
      if (opts.clear) { log.info(clearKey() ? "Saved key removed." : "No saved key."); return; }
      const saved = readSavedKey();
      if (saved && !process.stdin.isTTY) { log.info(`Saved key: ${maskKey(saved)}`); return; }
      if (saved) log.info(`A key is already saved (${maskKey(saved)}). Paste a new one to replace it, or press Ctrl+C.`);
      const key = await promptHidden("Paste your Anthropic API key: ");
      if (!key.startsWith("sk-ant-")) throw new Error("That does not look like an Anthropic key (it should start with sk-ant-).");
      await validateKey(key);
      log.info(`Saved to ${saveKey(key)} (${maskKey(key)})`);
    } catch (e) { log.error(e instanceof Error ? e.message : String(e)); process.exit(1); }
  });

program.parseAsync().catch((e) => { log.error(String(e)); process.exit(1); });
