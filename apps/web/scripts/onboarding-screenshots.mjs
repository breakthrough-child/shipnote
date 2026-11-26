// Screenshots of the onboarding pages (empty-state checklist, /docs, project list with the "Run another project" card)
// at desktop and phone width, light and dark. Needs `pnpm dev`. Writes docs/screenshots/onboarding/*.png.
import { chromium } from "playwright-core";
import fs from "node:fs";

/** Width in CSS px of a PNG buffer: phone emulation widens the viewport when content overflows, so compare the real image. */
const pngCssWidth = (buf, dpr) => buf.readUInt32BE(16) / dpr;

const base = process.argv[2] ?? "http://localhost:3000";
const outDir = new URL("../../../docs/screenshots/onboarding/", import.meta.url).pathname;
fs.mkdirSync(outDir, { recursive: true });

const json = (body) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const MOCKS = [
  ["**/api/settings/key", () => json({ set: true, last4: "k4Xz", model: "claude-sonnet-5-5" })],
  ["**/api/voice", () => json({ samples: [], style_guide: "" })],
  ["**/api/portfolio-target", () => json({ mode: "export", config: { mapping: {} }, hasKey: false })],
];

const PAGES = [
  { name: "get-started-fresh", path: "/dev/preview/projects-empty" },
  { name: "get-started-progress", path: "/dev/preview/projects-progress" },
  { name: "projects-with-run-card", path: "/dev/preview/projects", after: async (p) => { await p.locator("summary", { hasText: "Run another project" }).click(); await p.waitForTimeout(400); } },
  { name: "docs", path: "/docs" },
  { name: "docs-troubleshooting", path: "/docs#troubleshooting", after: async (p) => { await p.locator("#install-timeout summary").click(); await p.waitForTimeout(400); } },
  { name: "landing-how-it-works", path: "/#how", full: false },
];
const SIZES = [["desktop", 1440, 900, 1], ["phone", 375, 812, 2]];

const browser = await chromium.launch({ channel: "chrome" });
let overflow = 0;
for (const theme of ["light", "dark"]) {
  for (const [size, width, height, dpr] of SIZES) {
    for (const pg of PAGES) {
      const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dpr, colorScheme: theme, reducedMotion: "reduce", ...(size === "phone" ? { isMobile: true, hasTouch: true } : {}) });
      await ctx.addInitScript((t) => localStorage.setItem("shipnote-theme", t), theme);
      await ctx.addCookies([{ name: "shipnote-preview", value: "signed-in", url: base }]); // dev only: signed-in header
      const page = await ctx.newPage();
      for (const [glob, h] of MOCKS) await page.route(glob, (r) => r.fulfill(h()));
      page.on("pageerror", (e) => console.error(`[${theme}/${size}/${pg.name}] page error:`, e.message));
      await page.goto(base + pg.path, { waitUntil: "load", timeout: 90000 });
      await page.addStyleTag({ content: "nextjs-portal,[data-nextjs-dev-tools-button]{display:none!important}" });
      await page.waitForTimeout(1500);
      if (pg.after) await pg.after(page);
      const shot = await page.screenshot({ path: `${outDir}${pg.name}-${size}-${theme}.png`, fullPage: pg.full !== false, timeout: 120000 });
      const cssW = pngCssWidth(shot, dpr);
      const wide = cssW > width + 1;
      if (wide) { overflow++; console.error(`OVERFLOW ${theme}/${size}/${pg.name}: page is ${cssW}px wide in a ${width}px viewport`); }
      console.log(`${wide ? "FAIL" : "ok  "} ${theme.padEnd(5)} ${size.padEnd(7)} ${pg.name}`);
      await ctx.close();
    }
  }
}
await browser.close();
if (overflow) { console.error(`${overflow} page(s) scroll sideways`); process.exit(1); }
console.log("no page scrolls sideways");
