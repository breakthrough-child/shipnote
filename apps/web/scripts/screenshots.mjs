// Captures review screenshots of the landing page and the dashboard (read-only demo project) in light and dark.
// Usage: start the app (`pnpm dev` or `pnpm start`), then `node scripts/screenshots.mjs [baseUrl]`.
// Uses installed Google Chrome with software WebGL so the 3D hero renders headlessly.
import { chromium } from "playwright-core";
import fs from "node:fs";

const base = process.argv[2] ?? "http://localhost:3000";
const outDir = new URL("../../../docs/screenshots/", import.meta.url).pathname;
fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ channel: "chrome", args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const HIDE_DEV = "nextjs-portal,[data-nextjs-dev-tools-button]{display:none!important}";

async function shot(name, { theme, path, width = 1440, height = 900, full = false, setup }) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, colorScheme: theme, reducedMotion: "no-preference" });
  await ctx.addInitScript((t) => localStorage.setItem("shipnote-theme", t), theme);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.error(`[${name}] page error:`, e.message));
  await page.goto(base + path, { waitUntil: "networkidle" });
  await page.addStyleTag({ content: HIDE_DEV });
  await setup?.(page);
  await page.screenshot({ path: `${outDir}${name}.png`, fullPage: full, timeout: 150000 });
  const info = await page.evaluate(() => ({ theme: document.documentElement.dataset.theme, canvas: !!document.querySelector("canvas") }));
  console.log(name, info);
  await ctx.close();
}

const waitHero = async (page) => {
  try { await page.waitForSelector("canvas", { timeout: 20000 }); } catch { console.warn("  (no 3D canvas: static fallback)"); }
  await page.waitForTimeout(3500); // textures load, fade-in completes
  // scroll slowly so every scroll-reveal fires, then return to the top
  const h = await page.evaluate(() => document.body.scrollHeight);
  for (let y = 0; y < h; y += 300) { await page.evaluate((v) => window.scrollTo(0, v), y); await page.waitForTimeout(700); }
  await page.waitForTimeout(1500);
  const hidden = await page.evaluate(() => [...document.querySelectorAll('[style*="opacity: 0"]')].length);
  console.log('  still-hidden reveal blocks:', hidden);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(800);
};

for (const theme of ["light", "dark"]) {
  await shot(`landing-${theme}`, { theme, path: "/?webgl=1", setup: waitHero });
  for (const [i, y] of [[1, 780], [2, 1560]]) {
    await shot(`landing-section${i}-${theme}`, { theme, path: "/?webgl=1", setup: async (p) => { await waitHero(p); await p.evaluate((v) => window.scrollTo(0, v), y); await p.waitForTimeout(7000); } });
  }
  await shot(`dashboard-${theme}`, { theme, path: "/demo", setup: async (p) => { await p.getByRole("tab", { name: "LinkedIn" }).click(); await p.waitForTimeout(600); } });
  await shot(`landing-mobile-${theme}`, { theme, path: "/", width: 390, height: 844, setup: async (p) => { await p.waitForTimeout(1500); } });
}
await browser.close();
