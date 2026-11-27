// Click-through of the Portfolio tab (paste sheet) against /dev/preview/project-portfolio with the API mocked. Needs `pnpm dev`.
// Usage: node scripts/portfolio-interaction.mjs [baseUrl]
import fs from "node:fs";
import { chromium } from "playwright-core";

const base = process.argv[2] ?? "http://localhost:3000";
const results = [];
const check = (name, ok, detail = "") => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  ${String(detail).slice(0, 300)}`}`); };

const browser = await chromium.launch({ channel: "chrome" });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce", acceptDownloads: true, permissions: ["clipboard-read", "clipboard-write"] });
await ctx.addCookies([{ name: "shipnote-preview", value: "signed-in", url: base }]);
await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: base });
const page = await ctx.newPage();
const calls = [];
await page.route("**/api/projects/*/publish/portfolio", async (r) => {
  calls.push(r.request().postDataJSON());
  await r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ mode: "supabase", results: [{ version: "long", slug: "habit-tracker", saved: true, created: true, uploaded: 1, skipped: [] }], published: { long: new Date().toISOString() } }) });
});
await page.route("**/api/projects/*", (r) => r.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
await page.goto(base + "/dev/preview/project-portfolio", { waitUntil: "load", timeout: 90000 });
await page.addStyleTag({ content: "nextjs-portal,[data-nextjs-dev-tools-button]{display:none!important}" });
await page.getByRole("tab", { name: "Portfolio", exact: true }).click();
await page.waitForTimeout(900);
const clip = () => page.evaluate(() => navigator.clipboard.readText());

// ---- the paste sheet
const labels = ["Title", "Slug", "Short description", "Full description", "Project image", "Technologies (comma separated)", "Category", "Status", "Start date", "End date", "Live URL", "GitHub URL", "App Store URL", "Google Play URL", "Featured", "Published", "Sort order", "SEO title", "SEO description", "Video link"];
const found = await Promise.all(labels.map(async (l) => (await page.getByText(l, { exact: true }).count()) > 0));
check("every field of the portfolio form is on the page", found.every(Boolean), labels.filter((_, i) => !found[i]).join(", "));
check("each field has its own Copy button", (await page.getByRole("button", { name: /^Copy / }).count()) >= 20);
const fullValue = await page.locator("#pf-full").inputValue();
await page.getByRole("button", { name: "Copy Full description" }).click();
const copiedFull = await clip();
check("Copy on the full description copies exactly that text, line breaks and all", copiedFull === fullValue && copiedFull.split("\n").length > 15 && copiedFull.includes("\n\nPROBLEM\n") && copiedFull.includes("\nWHAT I LEARNED\n"), copiedFull.slice(0, 80));
check("the sections come in the required order", ["PROBLEM", "SYSTEM", "EVIDENCE", "RESULT", "WHAT I LEARNED", "LIMITS", "LINKS"].map((h) => copiedFull.indexOf(`\n${h}\n`)).every((i, n, a) => i > 0 && (n === 0 || i > a[n - 1])));
check("the text is plain: no Markdown", !/\*\*|```|^#{1,6} /m.test(copiedFull));
await page.getByRole("button", { name: "Copy SEO title" }).click();
check("Copy on a short field copies just that field", (await clip()) === (await page.locator("#pf-seot").inputValue()));
await page.getByRole("button", { name: "Copy all" }).click();
const all = await clip();
check("Copy all puts the whole paste sheet on the clipboard, marked as a draft", /^# Portfolio entry: Habit Tracker \(DRAFT, keep Published unticked\)/.test(all) && all.includes("**Published:** **unticked (this keeps it a draft).**") && all.includes(fullValue), all.slice(0, 100));

// ---- warnings
const warn = await page.getByRole("region", { name: "Before you publish" }).innerText();
check("warnings list the video placeholder, generic alt text and the missing live URL", /<VIDEO_LINK>/.test(warn) && /generic alt text/.test(warn) && /No live URL was verified/.test(warn), warn);

// ---- fields and rules
check("it is plainly a draft: Published unticked, Sort order 0", (await page.locator("#pf-published").innerText()).includes("unticked") && (await page.locator("#pf-sortOrder").innerText()) === "0");
await page.locator("#pf-seot").fill("x".repeat(90));
check("the SEO title cannot go over 60 characters", (await page.locator("#pf-seot").inputValue()).length === 60);
await page.locator("#pf-seod").fill("y".repeat(200));
check("the SEO description cannot go over 160 characters", (await page.locator("#pf-seod").inputValue()).length === 160);
check("status launched is disabled without a live URL", await page.locator("#pf-status option[value=launched]").evaluate((o) => o.disabled));
await page.locator("#pf-liveUrl").fill("https://habit.example.com");
check("it becomes available once a live URL is set", !(await page.locator("#pf-status option[value=launched]").evaluate((o) => o.disabled)));
await page.locator("#pf-status").selectOption("launched");
await page.locator("#pf-liveUrl").fill("");
check("clearing the live URL puts the status back to active", (await page.locator("#pf-status").inputValue()) === "active");
await page.locator("#pf-video").fill("https://youtu.be/abc123");
check("setting the video link updates the LINKS section too, and clears that warning", (await page.locator("#pf-full").inputValue()).includes("Demo video: https://youtu.be/abc123") && !(await page.getByRole("region", { name: "Before you publish" }).innerText()).includes("<VIDEO_LINK>"));

// ---- gallery
const alt0 = page.locator("#alt-0");
check("the gallery shows its image with specific alt text, not marked generic", (await alt0.inputValue()).startsWith("The Today page listing four habits") && (await page.getByText("1.", { exact: false }).count()) > 0);
await alt0.fill("Short");
check("an alt text that is too short is flagged as generic", (await page.getByText("generic", { exact: true }).count()) >= 1);

// ---- exports
const dl = async (name) => { const [d] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name }).click()]); return { name: d.suggestedFilename(), text: fs.readFileSync(await d.path(), "utf8") }; };
const json = await dl("Download JSON");
const entry = JSON.parse(json.text);
check("JSON export has the exact field names and is a draft", json.name === "habit-tracker.json" && Object.keys(entry).sort().join() === ["appStoreUrl", "category", "endDate", "featured", "fullDescription", "gallery", "liveUrl", "playStoreUrl", "projectImage", "published", "repoUrl", "seoDescription", "seoTitle", "shortDescription", "slug", "sortOrder", "startDate", "status", "technologies", "title", "videoUrl"].join() && entry.published === false && entry.featured === false && entry.sortOrder === 0, json.name + Object.keys(entry).join());
check("JSON keeps the full description's line breaks and the edited values", entry.fullDescription.includes("\n\nPROBLEM\n") && entry.seoTitle.length === 60 && entry.videoUrl === "https://youtu.be/abc123" && entry.gallery[0].alt === "Short");
const md = await dl("Download Markdown");
check("Markdown export is the paste sheet", md.name === "habit-tracker.md" && md.text.startsWith("# Portfolio entry: Habit Tracker (DRAFT, keep Published unticked)") && md.text.includes("| 1 | `media/") && md.text.includes("```\n" + entry.fullDescription + "\n```"));

// ---- save as a draft: confirmation, nothing goes live
await page.getByRole("button", { name: "Save as draft to my portfolio" }).click();
const dialog = page.getByRole("dialog");
await dialog.waitFor();
check("saving asks first, and says it is a draft that never goes live", (await dialog.getByText(/Published unticked/).count()) >= 1 && (await dialog.getByText(/never changed|live entry is never changed/).count()) >= 1 && calls.length === 0);
await dialog.getByRole("button", { name: "Yes, save the draft" }).click();
await page.waitForTimeout(900);
check("it sends the confirmation with the version and no way to publish", calls.length === 1 && calls[0].confirm === true && calls[0].versions.join() === "long" && !("published" in calls[0]), JSON.stringify(calls[0]));
check("the result says it was saved as a draft and nothing is published", (await page.getByText(/saved to your portfolio as a draft\. Nothing is published/).count()) === 1);
check("there is no Publish-live button anywhere", (await page.getByRole("button", { name: /^Publish/ }).count()) === 0);

// ---- short version
await page.getByRole("radio", { name: /^Short/ }).click();
await page.waitForTimeout(400);
const shortFull = await page.locator("#pf-full").inputValue();
const short = await page.locator("#pf-short").inputValue();
check("the short version is the short description plus a 3 to 4 line summary", shortFull.startsWith(short + "\n\n") && shortFull.split("\n\n")[1].split("\n").length >= 3 && shortFull.split("\n\n")[1].split("\n").length <= 4, shortFull);
check("the short version is saved under its own slug", (await page.getByText("habit-tracker-short", { exact: false }).count()) > 0);

await browser.close();
const failed = results.filter((x) => !x).length;
console.log(failed ? `${failed} check(s) failed` : `all ${results.length} checks passed`);
process.exit(failed ? 1 : 0);
