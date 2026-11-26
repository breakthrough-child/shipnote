// Screenshots every page at phone width (375px) in light and dark, and fails loudly if any page scrolls sideways.
// Pages behind login are rendered through the dev-only /dev/preview/* routes with mocked API responses.
// Usage: start `pnpm dev`, then `node scripts/phone-screenshots.mjs [baseUrl]`. Writes docs/screenshots/phone/*.png.
import { chromium } from "playwright-core";
import fs from "node:fs";

/** Width in CSS px of a PNG buffer: phone emulation widens the viewport when content overflows, so compare the real image. */
const pngCssWidth = (buf, dpr) => buf.readUInt32BE(16) / dpr;

const base = process.argv[2] ?? "http://localhost:3000";
const outDir = new URL("../../../docs/screenshots/phone/", import.meta.url).pathname;
fs.mkdirSync(outDir, { recursive: true });

const json = (body, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
const MOCKS = [
  ["**/api/settings/key", () => json({ set: true, last4: "k4Xz", model: "claude-sonnet-5-5" })],
  ["**/api/voice", () => json({ samples: ["Shipped a thing today. Here is what I learned about caching."], style_guide: "Short, plain sentences. Opens with the result. Avoids adjectives and exclamation marks." })],
  ["**/api/portfolio-target", () => json({ mode: "export", config: { mapping: {} }, hasKey: false })],
  ["**/api/cv", () => json({ data: { name: "Ada Lovelace", headline: "Software engineer", contact: ["ada@example.com"], summary: "", experience: [], projects: [], education: [], skills: ["TypeScript"] }, accepted_projects: ["1"] })],
  ["**/rest/v1/projects*", () => json([{ id: "1", name: "Habit Tracker", cv_entry: { name: "Habit Tracker", bullets: ["Built a two-page Next.js app."], tech: [] } }, { id: "2", name: "Shipnote", cv_entry: { name: "Shipnote", bullets: ["Built a CLI."], tech: [] } }])],
];

const PAGES = [
  ["home", "/"], ["login", "/login"], ["signup", "/signup"], ["forgot-password", "/forgot-password"],
  ["check-email", "/check-email?email=ada@example.com"], ["reset-password-expired", "/reset-password"],
  ["privacy", "/privacy"], ["terms", "/terms"], ["demo", "/demo"], ["not-found", "/this-page-does-not-exist"],
  ["projects", "/dev/preview/projects"], ["projects-empty", "/dev/preview/projects-empty"], ["docs", "/docs"],
  ["settings", "/dev/preview/settings"], ["cv", "/dev/preview/cv"],
];

const browser = await chromium.launch({ channel: "chrome" });
let overflowing = 0;
for (const theme of ["light", "dark"]) {
  for (const [name, path] of PAGES) {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2, colorScheme: theme, reducedMotion: "reduce", isMobile: true, hasTouch: true });
    await ctx.addInitScript((t) => localStorage.setItem("shipnote-theme", t), theme);
    await ctx.addCookies([{ name: "shipnote-preview", value: "signed-in", url: base }]); // dev only: signed-in header on the /dev/preview pages
    const page = await ctx.newPage();
    for (const [glob, handler] of MOCKS) await page.route(glob, (route) => route.fulfill(handler()));
    page.on("pageerror", (e) => console.error(`[${theme}/${name}] page error:`, e.message));
    await page.goto(base + path, { waitUntil: "load", timeout: 90000 });
    await page.addStyleTag({ content: "nextjs-portal,[data-nextjs-dev-tools-button]{display:none!important}" });
    await page.waitForTimeout(1800); // fonts, fade-ins, mocked fetches
    const shot = await page.screenshot({ path: `${outDir}${name}-${theme}.png`, fullPage: true, timeout: 120000 });
    const cssW = pngCssWidth(shot, 2);
    const wide = cssW > 375 + 1;
    if (wide) { overflowing++; console.error(`OVERFLOW ${theme}/${name}: page is ${cssW}px wide in a 375px viewport`); }
    console.log(`${wide ? "FAIL" : "ok  "} ${theme.padEnd(5)} ${name.padEnd(24)} ${cssW}px`);
    await ctx.close();
  }
}
await browser.close();
if (overflowing) { console.error(`${overflowing} page(s) overflow horizontally at 375px`); process.exit(1); }
console.log("no page scrolls sideways at 375px");
