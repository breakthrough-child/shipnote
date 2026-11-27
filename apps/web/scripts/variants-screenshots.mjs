// Screenshots of the variant UI (LinkedIn cards, schedule and publish dialogs, Post plan, Portfolio, CV) at desktop and
// phone width in light and dark. Fails if a page scrolls sideways at phone width. Needs `pnpm dev`; uses /dev/preview/* pages.
// Usage: node scripts/variants-screenshots.mjs [baseUrl] [page-name-regex]   ->   docs/screenshots/variants/*.png
import { chromium } from "playwright-core";
import fs from "node:fs";

const pngCssWidth = (buf, dpr) => buf.readUInt32BE(16) / dpr;
const base = process.argv[2] ?? "http://localhost:3000";
const outDir = new URL("../../../docs/screenshots/variants/", import.meta.url).pathname;
fs.mkdirSync(outDir, { recursive: true });

const json = (body) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const MOCKS = [
  ["**/api/settings/key", () => json({ set: true, last4: "k4Xz", model: "claude-sonnet-5-5" })],
  ["**/api/voice", () => json({ samples: [], style_guide: "" })],
];
const tab = (name) => async (p) => { await p.getByRole("tab", { name, exact: true }).click(); await p.waitForTimeout(600); };

const CV_MASTER = { name: "Ada Lovelace", headline: "Software engineer", contact: ["ada@example.com"], summary: "Builds small, explainable software.", experience: [{ company: "Acme", role: "Developer", dates: "2020-2024", bullets: ["Shipped the billing rewrite."] }], projects: [{ name: "TasteID", role: "", dates: "", url: null, bullets: ["Original uploaded project bullet."], tech: [] }], education: [], skills: ["TypeScript", "React"] };
const entry = (name, bullets) => ({ name, role: "Developer", dates: "", url: null, tech: ["Next.js"], bullets, alternatives: [] });
const CV_PROJECTS = [{ id: "p1", name: "Habit Tracker", cv_entry: entry("Habit Tracker", ["Built a two-page Next.js habit tracker with streaks.", "Drew the weekly chart from plain divs, with no chart library."]) }, { id: "p2", name: "Recipe Box", cv_entry: entry("Recipe Box", ["Built a recipe search service."]) }];
const PAGES = [
  { name: "linkedin-cards", path: "/dev/preview/project", after: tab("LinkedIn") },
  { name: "linkedin-attention", path: "/dev/preview/project-attention", after: tab("LinkedIn") },
  { name: "linkedin-migration-notice", path: "/dev/preview/project-migration", after: tab("LinkedIn") },
  { name: "post-plan", path: "/dev/preview/project", after: tab("Post plan") },
  { name: "post-plan-attention", path: "/dev/preview/project-attention", after: tab("Post plan") },
  { name: "portfolio", path: "/dev/preview/project", after: tab("Portfolio") },
  { name: "cv", path: "/dev/preview/project", after: tab("CV") },
  { name: "linkedin-disconnected", path: "/dev/preview/project-disconnected", after: tab("LinkedIn") },
  { name: "cv-added", path: "/dev/preview/project-cv-added", after: tab("CV") },
  { name: "cv-page-preview", path: "/dev/preview/cv", mocks: [["**/api/cv", () => json({ data: CV_MASTER, accepted_projects: ["p1"], updated_at: new Date().toISOString() })], ["**/rest/v1/projects**", () => json(CV_PROJECTS)]], after: async (p) => { await p.waitForTimeout(1200); } },
  { name: "past-post-picker", path: "/dev/preview/project-pastpost", after: tab("LinkedIn") },
  { name: "dialog-mark-published", path: "/dev/preview/project", dialog: true, after: async (p) => { await tab("LinkedIn")(p); await p.locator("#post-short summary", { hasText: "More actions" }).click(); await p.locator("#post-short").getByRole("button", { name: "Mark as already published…" }).click(); await p.waitForTimeout(900); } },
  { name: "portfolio-sheet", path: "/dev/preview/project-portfolio", after: tab("Portfolio") },
  { name: "settings-portfolio-mapping", path: "/dev/preview/settings", mocks: [["**/api/portfolio-target", () => json({ mode: "supabase", config: { url: "https://yourproject.supabase.co", table: "projects", mapping: {} }, hasKey: true })]], after: async (p) => { await p.waitForTimeout(1200); await p.locator("#portfolio").scrollIntoViewIfNeeded(); } },
  { name: "dialog-schedule", path: "/dev/preview/project", dialog: true, after: async (p) => { await tab("LinkedIn")(p); await p.locator("#post-short").getByRole("button", { name: "Schedule…" }).click(); await p.waitForTimeout(900); } },
  { name: "dialog-publish", path: "/dev/preview/project", dialog: true, after: async (p) => { await tab("LinkedIn")(p); await p.locator("#post-short").getByRole("button", { name: "Publish now" }).click(); await p.waitForTimeout(900); } },
];
const only = process.argv[3] ? new RegExp(process.argv[3]) : null;
const SIZES = [["desktop", 1440, 900, 1], ["phone", 375, 812, 2]];

const browser = await chromium.launch({ channel: "chrome" });
let bad = 0;
for (const theme of ["light", "dark"]) {
  for (const [size, width, height, dpr] of SIZES) {
    for (const pg of PAGES.filter((x) => !only || only.test(x.name))) {
      const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dpr, colorScheme: theme, reducedMotion: "reduce", timezoneId: "Europe/London", ...(size === "phone" ? { isMobile: true, hasTouch: true } : {}) });
      await ctx.addInitScript((t) => localStorage.setItem("shipnote-theme", t), theme);
      await ctx.addCookies([{ name: "shipnote-preview", value: "signed-in", url: base }]);
      const page = await ctx.newPage();
      for (const [glob, h] of [...MOCKS, ...(pg.mocks ?? [])]) await page.route(glob, (r) => r.fulfill(h()));
      page.on("pageerror", (e) => { bad++; console.error(`[${theme}/${size}/${pg.name}] page error:`, e.message); });
      await page.goto(base + pg.path, { waitUntil: "load", timeout: 90000 });
      await page.addStyleTag({ content: "nextjs-portal,[data-nextjs-dev-tools-button]{display:none!important}" });
      await page.waitForTimeout(1500);
      await pg.after(page);
      const file = `${outDir}${pg.name}-${size}-${theme}.png`;
      const shot = await page.screenshot({ path: file, fullPage: !pg.dialog, timeout: 120000 });
      const cssW = pngCssWidth(shot, dpr);
      const wide = cssW > width + 1;
      if (wide) { bad++; console.error(`OVERFLOW ${theme}/${size}/${pg.name}: page is ${cssW}px wide in a ${width}px viewport`); }
      console.log(`${wide ? "FAIL" : "ok  "} ${theme.padEnd(5)} ${size.padEnd(7)} ${pg.name}`);
      await ctx.close();
    }
  }
}
await browser.close();
if (bad) { console.error(`${bad} problem(s)`); process.exit(1); }
console.log("no page scrolls sideways, no page errors");
