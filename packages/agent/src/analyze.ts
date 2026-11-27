import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { ProjectReportSchema, ShipnoteConfigSchema, slugify, type ProjectReport, type ShipnoteConfig } from "@shipnote/shared";
import { estimateTokens } from "./cost.js";
import { gatherFacts } from "./facts.js";
import { detectDeployedUrlDetailed, detectInstallCommand, detectNonJs, detectPackageManager, detectPort, detectStartCommand, detectWorkspaces, isSecretFile, pickMainApp, redactSecrets, routesFromFiles, walkFiles, workspaceStartCommand, type PkgJson, type UrlSource } from "./detect.js";
import { log } from "./log.js";

export const DEFAULT_TOKEN_BUDGET = 60_000;

export interface Analysis {
  report: ProjectReport;
  config: ShipnoteConfig | null;
  installCommand: string | null;
  port: number;
  /** Where the deployed URL came from; only "flag" and "config" are trusted without asking the user. */
  urlSource: UrlSource | null;
  /** Routes to screenshot when the config names them (captureRoutes); otherwise discovery decides. */
  captureRoutes: string[] | null;
  /** Workspace package chosen as the main app in a monorepo, if any. */
  mainApp: { name: string; dir: string } | null;
  /** Sanitised, budget-capped source excerpts for the model. Never contains .env contents. */
  context: string;
  contextTokens: number;
}

const MAX_FILE_BYTES = 100_000;
const TEXT_EXT = /\.(tsx?|jsx?|mjs|cjs|py|rb|go|rs|java|kt|php|vue|svelte|astro|sql|prisma|md|mdx|json|ya?ml|toml|css|scss|html)$/i;
const LOCKFILES = /(^|\/)(pnpm-lock\.yaml|package-lock\.json|yarn\.lock|bun\.lockb?|Cargo\.lock|poetry\.lock|Gemfile\.lock|composer\.lock|go\.sum)$/;
const GENERATED = /(\.min\.|\.map$|\.d\.ts$|\.snap$|\.generated\.|next-env\.d\.ts$|(^|\/)(dist|build|out|coverage|\.next|\.turbo|\.vercel)\/)/;

/** Files allowed into the model context at all. */
export function isAnalyzable(rel: string, size: number): boolean {
  return !isSecretFile(rel) && !LOCKFILES.test(rel) && !GENERATED.test(rel) && TEXT_EXT.test(rel) && size <= MAX_FILE_BYTES;
}

/** Higher = more valuable for understanding the project. 0 = never include on its own. */
export function priority(rel: string): number {
  const f = rel.replace(/\\/g, "/");
  if (/(^|\/)(test|tests|__tests__|e2e)\/|\.(test|spec)\./.test(f)) return 5;
  if (/^readme(\.md)?$/i.test(f)) return 100;
  if (/(^|\/)package\.json$/.test(f)) return f.includes("/") ? 80 : 95;
  if (/(schema|migrations?)\b.*\.(sql|prisma|ts)$|\.sql$|schema\.prisma$/.test(f)) return 90;
  if (/(^|\/)(app|pages)\/.*\b(page|index|route)\.(tsx|jsx|ts|js|mdx)$/.test(f)) return 85;
  if (/(^|\/)(app|pages)\/.*\b(layout|_app)\.(tsx|jsx|ts|js)$/.test(f)) return 70;
  if (/(^|\/)(components|lib|src|packages)\/.*\.(tsx?|jsx?|py|go|rs|vue|svelte)$/.test(f)) return 60;
  if (/(vercel\.json|next\.config|vite\.config|docker|shipnote\.config)/i.test(f)) return 40;
  if (/\.(md|mdx)$/.test(f)) return 30;
  if (/\.(tsx?|jsx?|py|go|rs)$/.test(f)) return 25;
  return 0;
}

function readSafe(root: string, rel: string, max: number): string | null {
  if (isSecretFile(rel)) return null;
  try {
    const t = fs.readFileSync(path.join(root, rel), "utf8");
    if (t.slice(0, 300).includes("@generated")) return null;
    return redactSecrets(t.length > max ? t.slice(0, max) + "\n…[truncated]" : t);
  } catch {
    return null;
  }
}

function git(root: string, args: string[]): string {
  try {
    return execFileSync("git", ["-C", root, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "";
  }
}

const STACK_MAP: Array<[string, string]> = [
  ["next", "Next.js"], ["react", "React"], ["vue", "Vue"], ["nuxt", "Nuxt"], ["svelte", "Svelte"], ["@sveltejs/kit", "SvelteKit"], ["astro", "Astro"],
  ["@remix-run/react", "Remix"], ["express", "Express"], ["fastify", "Fastify"], ["hono", "Hono"],
  ["tailwindcss", "Tailwind CSS"], ["typescript", "TypeScript"], ["@supabase/supabase-js", "Supabase"], ["@supabase/ssr", "Supabase"],
  ["prisma", "Prisma"], ["drizzle-orm", "Drizzle"], ["zod", "Zod"], ["playwright", "Playwright"], ["playwright-core", "Playwright"], ["vite", "Vite"],
  ["vitest", "Vitest"], ["three", "Three.js"], ["@react-three/fiber", "React Three Fiber"], ["framer-motion", "Framer Motion"],
  ["@anthropic-ai/sdk", "Claude API"], ["@anthropic-ai/claude-agent-sdk", "Claude Agent SDK"], ["openai", "OpenAI API"], ["stripe", "Stripe"],
  ["commander", "Node CLI"], ["esbuild", "esbuild"],
];

/** Union of the stacks of the root package and every workspace package, in a stable order, without duplicates. */
export function inferStack(pkgs: Array<PkgJson | undefined>, files: string[]): string[] {
  const deps: Record<string, string> = {};
  for (const p of pkgs) Object.assign(deps, p?.dependencies, p?.devDependencies);
  const stack = [...new Set(STACK_MAP.filter(([k]) => deps[k]).map(([, v]) => v))];
  if (files.some((f) => f.endsWith(".py")) && !stack.includes("Python")) stack.push("Python");
  return stack;
}

/**
 * Pack the highest-priority files into the token budget (chars/4 estimate).
 * Order of value: README, package files, schema/migrations, routes, layouts, main components, config.
 */
export function buildContext(root: string, files: string[], budgetTokens: number, header: string[]): { text: string; keyFiles: string[]; omitted: number } {
  const parts: string[] = [...header];
  let used = estimateTokens(parts.join("\n\n").length);
  const keyFiles: string[] = [];
  const sized = files
    .map((f) => ({ f, p: priority(f), size: safeSize(root, f) }))
    .filter((x) => x.p > 0 && isAnalyzable(x.f, x.size))
    // best priority first; within a tier prefer shallower paths (more central)
    .sort((a, b) => b.p - a.p || a.f.split("/").length - b.f.split("/").length || a.f.localeCompare(b.f));
  let omitted = 0;
  for (const { f, p } of sized) {
    const cap = p >= 100 ? 8000 : p >= 90 ? 5000 : 3500;
    const body = readSafe(root, f, cap);
    if (!body) continue;
    const chunk = `### ${f}\n${body}`;
    const t = estimateTokens(chunk.length);
    if (used + t > budgetTokens) { omitted++; continue; }
    parts.push(chunk);
    used += t;
    if (p >= 60) keyFiles.push(f);
  }
  if (omitted) parts.push(`(${omitted} lower-priority files omitted to fit the ${budgetTokens}-token budget)`);
  return { text: parts.join("\n\n"), keyFiles: keyFiles.slice(0, 20), omitted };
}

function safeSize(root: string, rel: string): number {
  try { return fs.statSync(path.join(root, rel)).size; } catch { return Infinity; }
}

export function analyzeProject(root: string, opts: { repoUrl?: string | null; urlOverride?: string | null; tokenBudget?: number } = {}): Analysis {
  const budget = opts.tokenBudget ?? DEFAULT_TOKEN_BUDGET;
  const files = walkFiles(root);
  const top = fs.readdirSync(root);
  const pkgRaw = readSafe(root, "package.json", 50_000);
  let pkg: (PkgJson & { packageManager?: string }) | undefined;
  try {
    pkg = pkgRaw ? JSON.parse(pkgRaw) : undefined;
  } catch (e) {
    log.warn("package.json is not valid JSON", { error: String(e) });
  }

  let config: ShipnoteConfig | null = null;
  const legacyCfg = path.join(root, "proofwork.config.json");
  const cfgPath = fs.existsSync(path.join(root, "shipnote.config.json")) ? path.join(root, "shipnote.config.json") : legacyCfg;
  if (fs.existsSync(cfgPath)) {
    const parsed = ShipnoteConfigSchema.safeParse(JSON.parse(fs.readFileSync(cfgPath, "utf8")));
    if (parsed.success) config = parsed.data;
    else log.warn("Invalid shipnote.config.json, ignoring", { issues: parsed.error.issues.map((i) => i.message) });
  }

  const readmeName = top.find((f) => /^readme(\.md)?$/i.test(f));
  const readme = readmeName ? (readSafe(root, readmeName, 8000) ?? "") : "";
  let vercel: { alias?: string[] } | undefined;
  try {
    vercel = fs.existsSync(path.join(root, "vercel.json")) ? JSON.parse(fs.readFileSync(path.join(root, "vercel.json"), "utf8")) : undefined;
  } catch { /* ignore */ }

  // Monorepos: find the main app so the start command, port and stack come from it, not the bare root package.
  const ws = detectWorkspaces(root);
  const main = ws.packages.length ? pickMainApp(ws.packages) : null;
  const pm = pkg ? detectPackageManager(top, pkg) : null;
  let plan = pkg && pm ? detectStartCommand(pkg, pm) : null;
  if (main && pm) {
    const script = ["dev", "start", "serve", "preview"].find((sc) => main.pkg.scripts?.[sc]);
    if (script && (!plan || ws.kind)) plan = { command: workspaceStartCommand(pm, main.name, script), script, port: detectPort(main.pkg.scripts?.[script] ?? "", main.pkg) };
  }
  const nonJs = !pkg ? detectNonJs(root, files) : null;
  // In a monorepo only the main app's pages are the product's routes (not examples or docs sites).
  const appFiles = main ? files.filter((f) => f.startsWith(`${main.dir}/`)).map((f) => f.slice(main.dir.length + 1)) : files;
  const discovered = routesFromFiles(appFiles);
  const routes = discovered.length ? discovered : (nonJs?.routes ?? []);
  const found = detectDeployedUrlDetailed(main?.pkg ?? pkg, readme, vercel);
  const deployedUrl = opts.urlOverride ?? config?.url ?? found?.url ?? null;
  const urlSource: UrlSource | null = opts.urlOverride ? "flag" : config?.url ? "config" : (found?.source ?? null);

  const logRaw = git(root, ["log", "--pretty=format:%h|%ad|%s", "--date=short", "-n", "40"]);
  const gitLog = logRaw
    ? logRaw.split("\n").map((l) => { const [hash = "", date = "", ...s] = l.split("|"); return { hash, date, subject: redactSecrets(s.join("|")) }; })
    : [];
  const commitCount = Number(git(root, ["rev-list", "--count", "HEAD"])) || 0;
  const remote = opts.repoUrl ?? (git(root, ["remote", "get-url", "origin"]).replace(/^git@github.com:/, "https://github.com/").replace(/\.git$/, "") || null);
  const schemaHints = files.filter((f) => /\.sql$|schema\.prisma$/.test(f)).slice(0, 10);

  const name = pkg?.name?.replace(/^@[^/]+\//, "") ?? path.basename(path.resolve(root));
  const treeList = files.filter((f) => isAnalyzable(f, 0) && priority(f) > 5).slice(0, 120).join("\n");
  const header = [
    `### File tree (analysable files)\n${treeList}`,
    ...(gitLog.length ? [`### git log (recent)\n${gitLog.slice(0, 25).map((g) => `${g.date} ${g.subject}`).join("\n")}`] : []),
  ];
  const ctx = buildContext(root, files, budget, header);

  const facts = gatherFacts(root, { files, readme, extraText: pkgRaw ?? "", repoUrl: remote, commitCount });
  const report = ProjectReportSchema.parse({
    facts,
    name,
    slug: slugify(name),
    summary: (readme.split("\n").find((l) => l.trim() && !l.startsWith("#")) ?? "").trim(),
    stack: [...new Set([...inferStack([pkg, ...ws.packages.map((w) => w.pkg)], files), ...(nonJs?.stack ?? [])])],
    packageManager: pm,
    startCommand: config?.startCommand ?? plan?.command ?? nonJs?.start?.command ?? null,
    routes,
    deployedUrl,
    repoUrl: remote,
    gitLog,
    commitCount,
    keyFiles: ctx.keyFiles,
    schemaHints,
    generatedAt: new Date().toISOString(),
  });
  return {
    report, config, installCommand: nonJs || !pm ? null : detectInstallCommand(pm), port: config?.port ?? plan?.port ?? nonJs?.start?.port ?? 3000,
    urlSource, captureRoutes: config?.captureRoutes ?? config?.routes ?? null, mainApp: main ? { name: main.name, dir: main.dir } : null,
    context: ctx.text, contextTokens: estimateTokens(ctx.text.length),
  };
}
