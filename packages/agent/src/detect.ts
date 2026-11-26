import fs from "node:fs";
import path from "node:path";

export type PackageManager = "pnpm" | "npm" | "yarn" | "bun";

export interface PkgJson {
  name?: string;
  homepage?: string;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  repository?: string | { url?: string };
}

export function detectPackageManager(files: string[], pkg?: PkgJson & { packageManager?: string }): PackageManager {
  const pm = (pkg as { packageManager?: string } | undefined)?.packageManager;
  if (pm) {
    const n = pm.split("@")[0];
    if (n === "pnpm" || n === "yarn" || n === "bun" || n === "npm") return n;
  }
  if (files.includes("pnpm-lock.yaml")) return "pnpm";
  if (files.includes("yarn.lock")) return "yarn";
  if (files.includes("bun.lockb") || files.includes("bun.lock")) return "bun";
  return "npm";
}

export interface StartPlan {
  command: string;
  script: string;
  port: number;
}

const SCRIPT_PRIORITY = ["dev", "start", "serve", "preview"];

export function detectStartCommand(pkg: PkgJson, pm: PackageManager): StartPlan | null {
  const scripts = pkg.scripts ?? {};
  const script = SCRIPT_PRIORITY.find((s) => scripts[s]);
  if (!script) return null;
  const run = pm === "npm" ? `npm run ${script}` : pm === "yarn" ? `yarn ${script}` : `${pm} run ${script}`;
  return { command: run, script, port: detectPort(scripts[script] ?? "", pkg) };
}

export function detectPort(scriptBody: string, pkg: PkgJson = {}): number {
  const m = scriptBody.match(/(?:--port|-p)[= ](\d{2,5})/) ?? scriptBody.match(/PORT=(\d{2,5})/);
  if (m?.[1]) return Number(m[1]);
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  if (deps["vite"] || deps["@sveltejs/kit"]) return 5173;
  if (deps["astro"]) return 4321;
  if (deps["react-scripts"]) return 3000;
  return 3000;
}

export function detectInstallCommand(pm: PackageManager): string {
  return pm === "npm" ? "npm install" : `${pm} install`;
}

const IGNORED_DIRS = new Set(["node_modules", ".next", ".git", "dist", "build", "out", "coverage", ".turbo", ".vercel", ".cache", "__pycache__", "shipnote-output", ".shipnote-cache", "self-run"]);

/** Discover page routes from Next.js app/pages dirs, given a list of relative file paths. */
export function routesFromFiles(files: string[]): string[] {
  const routes = new Set<string>();
  for (const f of files) {
    const norm = f.replace(/\\/g, "/").replace(/^src\//, "");
    let m = norm.match(/^(?:.*\/)?(?:src\/)?app\/(.*?)\/?page\.(tsx|jsx|ts|js|mdx)$/);
    if (m) {
      const segs = (m[1] ?? "").split("/").filter((s) => s && !/^\(.*\)$/.test(s) && !s.startsWith("@"));
      if (segs.some((s) => /^\[.*\]$/.test(s))) continue; // dynamic routes need data
      routes.add("/" + segs.join("/"));
      continue;
    }
    m = norm.match(/^pages\/(.*)\.(tsx|jsx|ts|js)$/);
    if (m) {
      const p = m[1] ?? "";
      if (p.startsWith("api/") || p.startsWith("_") || /\[.*\]/.test(p)) continue;
      routes.add("/" + p.replace(/(^|\/)index$/, ""));
    }
  }
  return [...routes]
    .map((r) => (r === "/" ? r : r.replace(/\/$/, "")))
    .filter((r) => !/^\/(dev|debug|test|tests|__[^/]*)(\/|$)/.test(r)) // internal pages are not worth capturing
    .sort((a, b) => a.length - b.length);
}

export function isLowValueRoute(route: string): boolean {
  return /\/(login|signin|sign-in|signup|sign-up|register|404|500|error|auth|forgot|reset)(\/|$)/i.test(route);
}

export function walkFiles(root: string, max = 2000): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (out.length >= max) return;
      if (e.isDirectory()) {
        if (IGNORED_DIRS.has(e.name)) continue;
        walk(path.join(dir, e.name));
      } else out.push(path.relative(root, path.join(dir, e.name)));
    }
  };
  walk(root);
  return out;
}

const URL_RE = /https?:\/\/[a-z0-9][a-z0-9.-]*\.(?:vercel\.app|netlify\.app|pages\.dev|onrender\.com|fly\.dev|railway\.app|herokuapp\.com|web\.app|firebaseapp\.com|github\.io|surge\.sh)[^\s)"'<>\]]*/gi;

/** Words that mean "fill in your own name here". A host whose name is made only of these is an example, not a site. */
const PLACEHOLDER_WORDS = new Set([
  "my", "your", "our", "the", "a", "an", "some", "sample", "samples", "example", "examples", "test", "testing", "demo", "foo", "bar", "baz", "qux",
  "xxx", "xyz", "abc", "name", "project", "projects", "proj", "app", "apps", "site", "website", "webapp", "web", "yourapp", "yourproject", "yoursite",
  "myapp", "myproject", "mysite", "username", "user", "org", "company", "acme", "placeholder", "todo", "tbd", "changeme", "localhost", "host", "domain",
  "repo", "service", "api", "next", "vite", "hello", "world", "starter", "template", "boilerplate", "default", "new", "here", "url", "link",
]);

/** True for example/placeholder URLs such as https://my-project.vercel.app, https://<your-app>.vercel.app or localhost. */
export function isPlaceholderUrl(url: string): boolean {
  if (/[<>{}[\]$]/.test(url)) return true;
  let host: string;
  try { host = new URL(url).hostname.toLowerCase(); } catch { return true; }
  if (host === "localhost" || host.endsWith(".local") || /^(127\.|0\.0\.0\.0|10\.|192\.168\.)/.test(host)) return true;
  const label = host.split(".")[0] ?? "";
  const tokens = label.split(/[-_]/).filter(Boolean);
  if (tokens.length === 0) return true;
  if (tokens.every((t) => PLACEHOLDER_WORDS.has(t))) return true;
  return tokens[0] === "your" || tokens[0] === "yourapp" || tokens[0] === "yourproject";
}

/** Remove fenced and inline code: usage examples live there and are never the project's own URL. */
export function stripCode(markdown: string): string {
  return markdown.replace(/```[\s\S]*?```/g, " ").replace(/~~~[\s\S]*?~~~/g, " ").replace(/`[^`\n]*`/g, " ");
}

export type UrlSource = "flag" | "config" | "package.json" | "vercel.json" | "readme";
export interface DetectedUrl { url: string; source: UrlSource }

/** Find a likely deployed URL from package.json homepage, vercel.json aliases or the README prose. Placeholders and code samples are ignored. */
export function detectDeployedUrlDetailed(pkg: PkgJson | undefined, readme: string, vercelJson?: { alias?: string[] }): DetectedUrl | null {
  if (pkg?.homepage && /^https?:\/\//.test(pkg.homepage) && !/github\.com/.test(pkg.homepage) && !isPlaceholderUrl(pkg.homepage)) return { url: pkg.homepage, source: "package.json" };
  const alias = vercelJson?.alias?.[0];
  if (alias) {
    const url = alias.startsWith("http") ? alias : `https://${alias}`;
    if (!isPlaceholderUrl(url)) return { url, source: "vercel.json" };
  }
  for (const m of stripCode(readme).matchAll(URL_RE)) {
    const url = m[0].replace(/[.,;:!?]+$/, "");
    if (!isPlaceholderUrl(url)) return { url, source: "readme" };
  }
  return null;
}

export function detectDeployedUrl(pkg: PkgJson | undefined, readme: string, vercelJson?: { alias?: string[] }): string | null {
  return detectDeployedUrlDetailed(pkg, readme, vercelJson)?.url ?? null;
}

// ---------- Secret redaction ----------
const SECRET_PATTERNS: RegExp[] = [
  /sk-[A-Za-z0-9_-]{16,}/g,
  /(?:ghp|gho|ghs|github_pat)_[A-Za-z0-9_]{20,}/g,
  /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
  /AKIA[0-9A-Z]{16}/g,
  /xox[abp]-[A-Za-z0-9-]{10,}/g,
  /(?<=(?:KEY|SECRET|TOKEN|PASSWORD|PASSWD)["']?\s*[:=]\s*["']?)[A-Za-z0-9_\-/+=]{12,}/gi,
];

export function redactSecrets(text: string): string {
  return SECRET_PATTERNS.reduce((t, re) => t.replace(re, "[REDACTED]"), text);
}

export function isSecretFile(rel: string): boolean {
  const b = path.basename(rel);
  return /^\.env(\..*)?$/.test(b) && !/\.(example|sample|template)$/.test(b) || /\.(pem|key|p12)$/.test(b) || b === "id_rsa";
}


// ---------- Workspaces / monorepos ----------
export interface WorkspacePkg { dir: string; name: string; pkg: PkgJson }
export interface Workspaces { kind: "pnpm" | "npm" | "yarn" | "bun" | null; turbo: boolean; packages: WorkspacePkg[] }

const readJson = <T>(file: string): T | null => {
  try { return JSON.parse(fs.readFileSync(file, "utf8")) as T; } catch { return null; }
};

function pnpmGlobs(yaml: string): string[] {
  const out: string[] = [];
  let inPackages = false;
  for (const line of yaml.split(/\r?\n/)) {
    if (/^packages\s*:/.test(line)) { inPackages = true; continue; }
    if (inPackages) {
      const m = line.match(/^\s*-\s*['"]?([^'"#\s]+)['"]?/);
      if (m?.[1]) out.push(m[1]);
      else if (/^\S/.test(line) && line.trim() !== "") inPackages = false;
    }
  }
  return out;
}

function expandGlob(root: string, pattern: string): string[] {
  if (pattern.startsWith("!")) return [];
  const clean = pattern.replace(/\/+$/, "");
  const wild = clean.match(/^(.*?)\/\*{1,2}$/);
  if (wild) {
    const base = path.join(root, wild[1] ?? "");
    if (!fs.existsSync(base)) return [];
    return fs.readdirSync(base, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !IGNORED_DIRS.has(e.name))
      .map((e) => path.posix.join(wild[1] ?? "", e.name))
      .filter((d) => fs.existsSync(path.join(root, d, "package.json")));
  }
  return fs.existsSync(path.join(root, clean, "package.json")) ? [clean] : [];
}

/** Detect pnpm / npm / yarn / bun workspaces and turborepo, and read every workspace package.json. */
export function detectWorkspaces(root: string): Workspaces {
  const turbo = fs.existsSync(path.join(root, "turbo.json"));
  const rootPkg = readJson<PkgJson & { workspaces?: string[] | { packages?: string[] } }>(path.join(root, "package.json"));
  let globs: string[] = [];
  let kind: Workspaces["kind"] = null;
  if (fs.existsSync(path.join(root, "pnpm-workspace.yaml"))) {
    kind = "pnpm";
    globs = pnpmGlobs(fs.readFileSync(path.join(root, "pnpm-workspace.yaml"), "utf8"));
  } else if (rootPkg?.workspaces) {
    globs = Array.isArray(rootPkg.workspaces) ? rootPkg.workspaces : (rootPkg.workspaces.packages ?? []);
    kind = fs.existsSync(path.join(root, "yarn.lock")) ? "yarn" : fs.existsSync(path.join(root, "bun.lock")) || fs.existsSync(path.join(root, "bun.lockb")) ? "bun" : "npm";
  }
  const dirs = [...new Set(globs.flatMap((g) => expandGlob(root, g)))];
  const packages = dirs.flatMap((dir) => {
    const pkg = readJson<PkgJson>(path.join(root, dir, "package.json"));
    return pkg ? [{ dir, name: pkg.name ?? path.basename(dir), pkg }] : [];
  });
  return { kind, turbo, packages };
}

const FRAMEWORK_SCORES: Array<[string, number]> = [
  ["next", 10], ["nuxt", 10], ["@remix-run/react", 9], ["astro", 9], ["@sveltejs/kit", 9], ["gatsby", 8], ["@angular/core", 8],
  ["vite", 6], ["react-scripts", 6], ["express", 4], ["fastify", 4], ["hono", 4], ["koa", 4], ["vue", 3], ["react", 3], ["svelte", 3],
];

/** The workspace package that is the main deployable app: a framework app, preferably under apps/ and named web/app/site. */
export function pickMainApp(packages: WorkspacePkg[]): WorkspacePkg | null {
  let best: { p: WorkspacePkg; score: number } | null = null;
  for (const p of packages) {
    const deps = { ...p.pkg.dependencies, ...p.pkg.devDependencies };
    let score = FRAMEWORK_SCORES.reduce((n, [k, v]) => (deps[k] ? Math.max(n, v) : n), 0);
    if (score === 0) continue;
    if (p.pkg.scripts?.["dev"] || p.pkg.scripts?.["start"]) score += 2;
    if (p.dir.startsWith("apps/")) score += 3;
    if (/(^|\/)(web|app|site|frontend|client|www|dashboard)$/.test(p.dir)) score += 2;
    if (/(^|\/)(examples?|docs?|e2e|tests?)(\/|$)/.test(p.dir)) score -= 6;
    if (!best || score > best.score) best = { p, score };
  }
  return best && best.score >= 6 ? best.p : null;
}

/** The command that starts one workspace package's script from the repo root, for the repo's package manager. */
export function workspaceStartCommand(pm: PackageManager, name: string, script: string): string {
  if (pm === "pnpm") return `pnpm --filter ${name} run ${script}`;
  if (pm === "yarn") return `yarn workspace ${name} run ${script}`;
  if (pm === "bun") return `bun run --filter ${name} ${script}`;
  return `npm run ${script} --workspace ${name}`;
}

// ---------- Non-JS projects ----------
export interface NonJsDetection { stack: string[]; start: { command: string; port: number } | null; routes: string[] }

function read(root: string, rel: string): string {
  try { return fs.readFileSync(path.join(root, rel), "utf8"); } catch { return ""; }
}

/** Stack and start command for Python (Django/Flask/FastAPI/Streamlit), Go, Rust and plain HTML projects. */
export function detectNonJs(root: string, files: string[]): NonJsDetection | null {
  const has = (f: string) => files.includes(f);
  const stack: string[] = [];

  const pyDeps = ["requirements.txt", "pyproject.toml", "Pipfile", "setup.py"].map((f) => read(root, f)).join("\n").toLowerCase();
  if (has("requirements.txt") || has("pyproject.toml") || has("Pipfile") || has("manage.py")) {
    stack.push("Python");
    const entry = ["main.py", "app.py", "src/main.py", "api/main.py", "server.py"].find((f) => has(f));
    const src = entry ? read(root, entry) : "";
    if (has("manage.py") || /\bdjango\b/.test(pyDeps)) {
      stack.push("Django");
      return { stack, start: { command: "python manage.py runserver {port}", port: 8000 }, routes: ["/"] };
    }
    if (/\bfastapi\b/.test(pyDeps) || /FastAPI\(/.test(src)) {
      stack.push("FastAPI");
      const mod = entry ? entry.replace(/\.py$/, "").replace(/\//g, ".") : "main";
      return { stack, start: { command: `uvicorn ${mod}:app --port {port}`, port: 8000 }, routes: ["/", "/docs"] };
    }
    if (/\bflask\b/.test(pyDeps) || /Flask\(/.test(src)) {
      stack.push("Flask");
      return { stack, start: { command: "flask run --port {port}", port: 5000 }, routes: ["/"] };
    }
    if (/\bstreamlit\b/.test(pyDeps)) {
      stack.push("Streamlit");
      return { stack, start: { command: `streamlit run ${entry ?? "app.py"} --server.port {port}`, port: 8501 }, routes: ["/"] };
    }
    return { stack, start: null, routes: [] };
  }
  if (has("go.mod")) {
    stack.push("Go");
    const mod = read(root, "go.mod");
    for (const [k, v] of [["gin-gonic/gin", "Gin"], ["labstack/echo", "Echo"], ["gofiber/fiber", "Fiber"], ["go-chi/chi", "chi"]] as const) if (mod.includes(k)) stack.push(v);
    return { stack, start: { command: "go run .", port: 8080 }, routes: ["/"] };
  }
  if (has("Cargo.toml")) {
    stack.push("Rust");
    const toml = read(root, "Cargo.toml");
    for (const [k, v] of [["actix-web", "Actix Web"], ["axum", "Axum"], ["rocket", "Rocket"], ["leptos", "Leptos"]] as const) if (toml.includes(k)) stack.push(v);
    return { stack, start: { command: "cargo run", port: 8080 }, routes: ["/"] };
  }
  if (has("index.html") && !has("package.json")) {
    const pages = files.filter((f) => /^[^/]+\.html$/.test(f));
    const routes = pages.map((f) => (f === "index.html" ? "/" : `/${f}`));
    return { stack: ["HTML", "CSS", "JavaScript"], start: { command: "python3 -m http.server {port}", port: 8000 }, routes };
  }
  return null;
}

// ---------- Dependency installs ----------
const LOCKFILE: Record<PackageManager, string[]> = {
  pnpm: ["pnpm-lock.yaml"], yarn: ["yarn.lock"], bun: ["bun.lock", "bun.lockb"], npm: ["package-lock.json", "npm-shrinkwrap.json"],
};
const INSTALL_MARKER: Record<PackageManager, string> = {
  pnpm: "node_modules/.modules.yaml", npm: "node_modules/.package-lock.json", yarn: "node_modules/.yarn-integrity", bun: "node_modules/.bin",
};

/** True if dependencies must be installed: no node_modules, or the lockfile / package.json is newer than the last install. */
export function needsInstall(root: string, pm: PackageManager): boolean {
  if (!fs.existsSync(path.join(root, "node_modules"))) return true;
  const mtime = (rel: string): number => { try { return fs.statSync(path.join(root, rel)).mtimeMs; } catch { return 0; } };
  const marker = mtime(INSTALL_MARKER[pm]) || mtime("node_modules");
  const newest = Math.max(mtime("package.json"), ...LOCKFILE[pm].map(mtime));
  return newest > marker + 1000;
}
