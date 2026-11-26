import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { CaptureSchema, type Capture, type LoginConfig, type ShipnoteConfig } from "@shipnote/shared";
import { isLowValueRoute } from "./detect.js";
import { isInterrupted, onInterrupt } from "./interrupt.js";
import { log } from "./log.js";
import { framesToMp4, hasFfmpeg, toGif } from "./media.js";

const VIEWPORT = { width: 1280, height: 800 };
const FRAME_FPS = 6;

/** Records the page as a JPEG frame sequence (no Playwright video/ffmpeg download needed). Returns a stop function. */
function startFrameRecorder(page: Page, dir: string): () => Promise<number> {
  let running = true;
  let n = 0;
  const loop = (async () => {
    while (running) {
      const t = Date.now();
      try {
        const buf = await page.screenshot({ type: "jpeg", quality: 70 });
        fs.writeFileSync(path.join(dir, `${String(n++).padStart(5, "0")}.jpg`), buf);
      } catch { /* page navigating; skip frame */ }
      await new Promise((r) => setTimeout(r, Math.max(0, 1000 / FRAME_FPS - (Date.now() - t))));
    }
  })();
  return async () => { running = false; await loop; return n; };
}
const SENSITIVE = /sk-[A-Za-z0-9_-]{16,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}|(?:ghp|gho)_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|\+?\d[\d\s().-]{9,}\d/i;

/** Blur any element whose own text looks like a secret, email or phone number. Returns the number blurred. */
export async function redactPage(page: Page): Promise<number> {
  return page.evaluate((src) => {
    const re = new RegExp(src, "i");
    let n = 0;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const hit = new Set<HTMLElement>();
    for (let t = walker.nextNode(); t; t = walker.nextNode()) {
      if (t.textContent && re.test(t.textContent) && t.parentElement) hit.add(t.parentElement);
    }
    for (const el of document.querySelectorAll<HTMLInputElement>("input, textarea")) {
      if (el.type === "password" || re.test(el.value ?? "")) hit.add(el);
    }
    for (const el of hit) { el.style.filter = "blur(8px)"; n++; }
    return n;
  }, SENSITIVE.source);
}

async function looksEmptyOrError(page: Page): Promise<boolean> {
  const text = (await page.evaluate(() => document.body.innerText)).trim();
  return text.length < 40 || /\b(404|page not found|application error|internal server error)\b/i.test(text.slice(0, 400));
}

/**
 * Navigate without hanging on pages that never go network-idle (analytics, websockets, 3D scenes):
 * wait for DOM content (45s cap), then give "load" and "network idle" a short capped settle. One retry, then give up on the page.
 */
export async function gotoSettled(page: Page, url: string): Promise<void> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45_000 });
      await page.waitForLoadState("load", { timeout: 10_000 }).catch(() => undefined);
      await page.waitForLoadState("networkidle", { timeout: 5_000 }).catch(() => undefined);
      return;
    } catch (e) {
      if (attempt === 1 || isInterrupted()) throw e;
      log.info(`Slow response from ${url}; retrying once`);
    }
  }
}

/** Login settings from the config: the new `login` section, or the older `demoCredentials`. */
export function loginFromConfig(cfg: ShipnoteConfig | null): LoginConfig | null {
  if (cfg?.login) return cfg.login;
  if (cfg?.demoCredentials) return { path: cfg.demoCredentials.loginPath, email: cfg.demoCredentials.email, password: cfg.demoCredentials.password };
  return null;
}

async function login(page: Page, base: string, cfg: LoginConfig): Promise<boolean> {
  try {
    await gotoSettled(page, new URL(cfg.path, base).toString());
    await page.locator(cfg.emailSelector ?? 'input[type="email"], input[name*="email" i], input[name*="user" i], input[autocomplete="username"]').first().fill(cfg.email);
    await page.locator(cfg.passwordSelector ?? 'input[type="password"]').first().fill(cfg.password);
    await page.locator(cfg.submitSelector ?? 'button[type="submit"], button:has-text("Log in"), button:has-text("Sign in")').first().click();
    if (cfg.waitForPath) await page.waitForURL((u) => u.pathname.startsWith(cfg.waitForPath!), { timeout: 20_000 });
    else await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
    return true;
  } catch (e) {
    log.warn("Login failed; capturing public pages only", { error: String(e).split("\n")[0] });
    return false;
  }
}

/** Prefer Playwright's Chromium, then an installed Chrome or Edge. Quiet when it falls back; exact instructions when nothing works. */
export async function launchBrowser(): Promise<Browser> {
  try {
    return await chromium.launch();
  } catch { /* try installed browsers */ }
  for (const channel of ["chrome", "msedge"] as const) {
    try {
      const b = await chromium.launch({ channel });
      log.info(`Using installed browser (${channel === "chrome" ? "Google Chrome" : "Microsoft Edge"})`);
      return b;
    } catch { /* next */ }
  }
  throw new Error("No browser found to take screenshots. Install Google Chrome, or run: npx playwright install chromium");
}

export interface CaptureOptions {
  baseUrl: string;
  mode: "deployed" | "local";
  routes: string[];
  /** Routes ranked by the model, best first. */
  preferred?: Array<{ route: string; caption: string }>;
  /** Routes named in shipnote.config.json (captureRoutes): captured exactly, in order. */
  captureRoutes?: string[] | null;
  outDir: string;
  config: ShipnoteConfig | null;
}

export async function captureApp(opts: CaptureOptions): Promise<Capture> {
  const mediaDir = path.join(opts.outDir, "media");
  fs.mkdirSync(mediaDir, { recursive: true });
  const notes: string[] = [];
  let redactions = 0;
  const browser = await launchBrowser();
  const offInterrupt = onInterrupt(() => { void browser.close().catch(() => undefined); });
  const context = await browser.newContext({ viewport: VIEWPORT });
  const page = await context.newPage();
  const shots: Capture["screenshots"] = [];
  const framesDir = path.join(opts.outDir, ".frames");
  fs.rmSync(framesDir, { recursive: true, force: true });
  fs.mkdirSync(framesDir, { recursive: true });
  let stopFrames: () => Promise<number> = async () => 0;

  try {
    stopFrames = startFrameRecorder(page, framesDir);
    const loginCfg = loginFromConfig(opts.config);
    const loggedIn = loginCfg ? await login(page, opts.baseUrl, loginCfg) : false;
    if (!loginCfg) notes.push("No login section in shipnote.config.json; captured public pages only.");
    else if (loggedIn) notes.push("Logged in with the login section of shipnote.config.json.");

    const caption = (r: string) => (r === "/" ? "Home" : r.slice(1).replace(/[-_/]/g, " "));
    const explicit = opts.captureRoutes?.length ? opts.captureRoutes.map((r) => ({ route: r, caption: caption(r) })) : null;
    const wanted = explicit
      ?? (opts.preferred?.length ? opts.preferred : opts.routes.filter((r) => !isLowValueRoute(r)).map((r) => ({ route: r, caption: caption(r) }))).filter((r) => !isLowValueRoute(r.route) || loggedIn);
    if (!explicit && !wanted.some((w) => w.route === "/")) wanted.unshift({ route: "/", caption: "Home" });

    for (const r of wanted) {
      if (shots.length >= 8 || isInterrupted()) break;
      try {
        await gotoSettled(page, new URL(r.route, opts.baseUrl).toString());
        await page.waitForTimeout(800);
        if (await looksEmptyOrError(page)) { notes.push(`Skipped ${r.route}: empty or error page.`); continue; }
        redactions += await redactPage(page);
        const file = `screenshot-${String(shots.length + 1).padStart(2, "0")}.png`;
        await page.screenshot({ path: path.join(mediaDir, file) });
        shots.push({ file: `media/${file}`, caption: r.caption, route: r.route });
        // Walkthrough: scroll each screen so the video shows movement.
        for (const y of [400, 800, 0]) { await page.mouse.wheel(0, y === 0 ? -2000 : 400); await page.waitForTimeout(1200); }
      } catch (e) {
        notes.push(`Could not capture ${r.route}: ${String(e).split("\n")[0]}`);
      }
    }
    // Pad the walkthrough to >= 30s by revisiting the first screens slowly.
    const startedAt = Date.now();
    for (const s of shots.slice(0, 3)) {
      if (Date.now() - startedAt > 12_000 || isInterrupted()) break;
      await gotoSettled(page, new URL(s.route, opts.baseUrl).toString()).catch(() => undefined);
      await page.waitForTimeout(3000);
    }
  } finally {
    offInterrupt();
    await stopFrames();
    await context.close().catch(() => undefined);
    await browser.close().catch(() => undefined);
  }

  let video: string | null = null;
  let gif: string | null = null;
  if (fs.readdirSync(framesDir).length > 10) {
    if (hasFfmpeg()) {
      try {
        framesToMp4(framesDir, FRAME_FPS, path.join(mediaDir, "walkthrough.mp4"));
        video = "media/walkthrough.mp4";
        toGif(path.join(mediaDir, "walkthrough.mp4"), path.join(mediaDir, "walkthrough.gif"));
        gif = "media/walkthrough.gif";
      } catch (e) {
        notes.push(`ffmpeg conversion failed: ${String(e).split("\n")[0]}`);
      }
    } else notes.push("ffmpeg not found; video not produced.");
  }
  fs.rmSync(framesDir, { recursive: true, force: true });
  if (redactions) notes.push(`Blurred ${redactions} element(s) that looked like secrets or personal data.`);
  return CaptureSchema.parse({ mode: opts.mode, baseUrl: opts.baseUrl, screenshots: shots, video, gif, notes, redactions });
}

export function emptyCapture(note: string): Capture {
  return CaptureSchema.parse({ mode: "none", baseUrl: null, screenshots: [], video: null, gif: null, notes: [note], redactions: 0 });
}
