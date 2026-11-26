// Captures Shipnote's own dashboard as the floating cards in the 3D hero (public/screens/shipnote-*.png), 1024x640 (16:10).
// Mixed light and dark on purpose so the cards sit well on either theme. Needs `pnpm dev`; pages behind login are
// rendered through the dev-only /dev/preview/* routes with mocked API responses.
// Usage: node scripts/hero-cards.mjs [baseUrl]
import { chromium } from "playwright-core";

const base = process.argv[2] ?? "http://localhost:3000";
const out = new URL("../public/screens/", import.meta.url).pathname;
const json = (body) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const MOCKS = [
  ["**/api/settings/key", () => json({ set: true, last4: "k4Xz", model: "claude-sonnet-5-5" })],
  ["**/api/voice", () => json({ samples: ["Shipped a thing today. Here is what I learned about caching."], style_guide: "Short, plain sentences. Opens with the result. Avoids adjectives and exclamation marks." })],
  ["**/api/portfolio-target", () => json({ mode: "export", config: { mapping: {} }, hasKey: false })],
];

const CARDS = [
  { file: "shipnote-briefing.png", theme: "light", path: "/demo" },
  { file: "shipnote-linkedin.png", theme: "dark", path: "/demo", tab: "LinkedIn" },
  { file: "shipnote-projects.png", theme: "light", path: "/dev/preview/projects" },
  { file: "shipnote-settings.png", theme: "dark", path: "/dev/preview/settings" },
];

const browser = await chromium.launch({ channel: "chrome" });
for (const c of CARDS) {
  const ctx = await browser.newContext({ viewport: { width: 1024, height: 640 }, deviceScaleFactor: 1, colorScheme: c.theme, reducedMotion: "reduce" });
  await ctx.addInitScript((t) => localStorage.setItem("shipnote-theme", t), c.theme);
  await ctx.addCookies([{ name: "shipnote-preview", value: "signed-in", url: base }]); // dev only: shows the signed-in header
  const page = await ctx.newPage();
  for (const [glob, handler] of MOCKS) await page.route(glob, (route) => route.fulfill(handler()));
  await page.goto(base + c.path, { waitUntil: "load", timeout: 90000 });
  await page.addStyleTag({ content: "nextjs-portal,[data-nextjs-dev-tools-button]{display:none!important}" });
  if (c.tab) await page.getByRole("tab", { name: c.tab }).click();
  await page.waitForTimeout(1800);
  await page.screenshot({ path: out + c.file, timeout: 120000 });
  console.log("wrote", c.file, c.theme);
  await ctx.close();
}
await browser.close();
