// Click-through of the variant UI against /dev/preview/project with the API mocked: schedule one post (with the 24 hour
// warning), publish another now, and check that the other cards are untouched. Needs `pnpm dev`.
// Usage: node scripts/variants-interaction.mjs [baseUrl]
import { chromium } from "playwright-core";

const base = process.argv[2] ?? "http://localhost:3000";
const results = [];
const check = (name, ok, detail = "") => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  ${detail}`}`); };

const browser = await chromium.launch({ channel: "chrome" });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, timezoneId: "Europe/London", reducedMotion: "reduce" });
await ctx.addCookies([{ name: "shipnote-preview", value: "signed-in", url: base }]);
const page = await ctx.newPage();
const calls = [];
// Echo what the real route would return, so the UI can be checked without a database.
await page.route("**/api/projects/*/posts/*", async (route) => {
  const req = route.request();
  const style = new URL(req.url()).pathname.split("/").pop();
  const body = req.postDataJSON?.() ?? {};
  calls.push({ method: req.method(), style, body });
  const post = (patch) => ({ id: `preview-${style}`, project_id: "preview", style, text: "x", attachments: [], status: "draft", scheduled_at: null, timezone: null, confirmed_at: null, published_at: null, post_url: null, post_urn: null, error: null, error_code: null, attempts: 0, updated_at: new Date().toISOString(), ...patch });
  const text = await page.locator(`#text-${style}`).inputValue();
  if (body.action === "schedule") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ post: post({ text, status: "scheduled", scheduled_at: body.scheduledAt, timezone: body.timezone, confirmed_at: new Date().toISOString() }), warnings: [] }) });
  if (body.action === "publish") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ post: post({ text, status: "published", published_at: new Date().toISOString(), post_url: "https://www.linkedin.com/feed/update/urn:li:share:999/" }) }) });
  return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ post: post({ text }) }) });
});
await page.goto(base + "/dev/preview/project", { waitUntil: "load", timeout: 90000 });
await page.addStyleTag({ content: "nextjs-portal,[data-nextjs-dev-tools-button]{display:none!important}" });
await page.getByRole("tab", { name: "LinkedIn", exact: true }).click();
await page.waitForTimeout(800);

const chip = (style) => page.locator(`#post-${style} header span`).last();
check("starts with story published, technical scheduled, short draft", (await chip("story").innerText()) === "published" && (await chip("technical").innerText()) === "scheduled" && (await chip("short").innerText()) === "draft");
check("a published card has no publish button but shows the LinkedIn link", (await page.locator("#post-story").getByRole("button", { name: "Publish now" }).count()) === 0 && (await page.locator("#post-story").getByRole("link", { name: /View the post on LinkedIn/ }).count()) === 1);
check("a scheduled card's text is read-only", await page.locator("#text-technical").isDisabled());

// --- schedule the short post
await page.locator("#post-short").getByRole("button", { name: "Schedule…" }).click();
const dlg = page.getByRole("dialog");
await dlg.waitFor();
const suggested = await dlg.locator("input[type=datetime-local]").inputValue();
check("the schedule dialog opens with a suggested time", /^\d{4}-\d\d-\d\dT09:00$/.test(suggested), suggested);
check("the dialog shows the exact post text", (await dlg.locator("pre").innerText()).length > 20);
// pick a time within 24 hours of the scheduled technical post (the preview schedules it 3 days out at 09:00 UTC = 09:00 London in winter)
const tech = new Date(); tech.setUTCDate(tech.getUTCDate() + 3);
const near = `${tech.getUTCFullYear()}-${String(tech.getUTCMonth() + 1).padStart(2, "0")}-${String(tech.getUTCDate()).padStart(2, "0")}T18:00`;
await dlg.locator("input[type=datetime-local]").fill(near);
check("a time less than 24 hours from another post shows a warning but can still be confirmed", (await dlg.getByText(/Less than 24 hours from your technical post/).count()) === 1 && (await dlg.getByRole("button", { name: "Yes, schedule it" }).isEnabled()));
await dlg.locator("input[type=datetime-local]").fill("2020-01-01T09:00");
check("a time in the past is refused", (await dlg.getByText("Choose a time in the future.").count()) === 1 && (await dlg.getByRole("button", { name: "Yes, schedule it" }).isDisabled()));
await dlg.getByRole("button", { name: "Suggest a time" }).click();
await dlg.getByRole("button", { name: "Yes, schedule it" }).click();
await page.waitForTimeout(800);
const sched = calls.find((c) => c.body.action === "schedule");
check("scheduling sends confirm:true, an ISO time and the timezone, to the short post only", !!sched && sched.style === "short" && sched.body.confirm === true && /Z$|[+-]\d\d:\d\d$/.test(sched.body.scheduledAt) && sched.body.timezone === "Europe/London", JSON.stringify(sched));
check("the short card is now scheduled, the others are unchanged", (await chip("short").innerText()) === "scheduled" && (await chip("story").innerText()) === "published" && (await chip("technical").innerText()) === "scheduled");

// --- publish the short post now instead (it is scheduled, publishing now is allowed)
await page.locator("#post-short").getByRole("button", { name: "Publish now" }).click();
const dlg2 = page.getByRole("dialog");
await dlg2.waitFor();
check("publish now asks for confirmation first, and nothing was sent yet", (await dlg2.getByText("Publish to LinkedIn?").count()) === 1 && !calls.some((c) => c.body.action === "publish"));
await dlg2.getByRole("button", { name: "Yes, publish now" }).click();
await page.waitForTimeout(800);
check("publishing the short post leaves the technical post scheduled", (await chip("short").innerText()) === "published" && (await chip("technical").innerText()) === "scheduled");
check("the published card shows the LinkedIn link", (await page.locator("#post-short").getByRole("link", { name: /View the post on LinkedIn/ }).count()) === 1);
check("only one publish request was made", calls.filter((c) => c.body.action === "publish").length === 1);

// --- the plan reflects all of it
await page.getByRole("tab", { name: "Post plan", exact: true }).click();
await page.waitForTimeout(500);
const plan = await page.locator("main").innerText();
check("the Post plan lists all three posts with their status", /Story/.test(plan) && /Technical/.test(plan) && /Short/.test(plan) && /Published/.test(plan) && /Scheduled/.test(plan));

// ---------- regression: buttons are never hidden ----------
async function open(path, tabName) {
  const pg = await ctx.newPage();
  await pg.route("**/api/**", (r) => r.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
  await pg.goto(base + path, { waitUntil: "load", timeout: 90000 });
  await pg.addStyleTag({ content: "nextjs-portal,[data-nextjs-dev-tools-button]{display:none!important}" });
  await pg.getByRole("tab", { name: tabName, exact: true }).click();
  await pg.waitForTimeout(900);
  return pg;
}
const STYLES = ["story", "technical", "short"];
{
  const pg = await open("/dev/preview/project-migration", "LinkedIn");
  check("database update missing: a clear notice names the exact file", (await pg.getByRole("alert").first().innerText()).includes("Database update needed") && (await pg.getByText("supabase/migrations/0004_post_variants.sql").count()) >= 1);
  let ok = true;
  for (const s of STYLES) { const c = pg.locator(`#post-${s}`); ok = ok && (await c.getByRole("button", { name: "Publish now" }).count()) === 1 && (await c.getByRole("button", { name: "Schedule…" }).count()) === 1 && (await c.getByRole("button", { name: "Publish now" }).isDisabled()); }
  check("database update missing: every card still shows Publish now and Schedule… (disabled, not hidden)", ok);
  await pg.close();
}
{
  const pg = await open("/dev/preview/project-disconnected", "LinkedIn");
  check("LinkedIn not connected: a Connect LinkedIn banner is shown", (await pg.getByRole("link", { name: "Connect LinkedIn", exact: true }).count()) >= 1 && (await pg.getByText("Connect LinkedIn to publish").count()) >= 1);
  let ok = true;
  for (const s of STYLES) { const c = pg.locator(`#post-${s}`); ok = ok && (await c.getByRole("button", { name: "Publish now" }).isEnabled()) && (await c.getByRole("button", { name: "Schedule…" }).isEnabled()); }
  check("LinkedIn not connected: Publish now and Schedule… are on all three cards, enabled", ok);
  await pg.locator("#post-story").getByRole("button", { name: "Publish now" }).click();
  const d = pg.getByRole("dialog");
  await d.waitFor();
  check("Publish now without LinkedIn explains and offers Connect, and cannot be confirmed", (await d.getByText(/isn.t connected yet/).count()) === 1 && (await d.getByRole("link", { name: "Connect LinkedIn" }).count()) === 1 && (await d.getByRole("button", { name: "Yes, publish now" }).isDisabled()));
  await pg.close();
}
{
  const pg = await open("/dev/preview/project-expired", "LinkedIn");
  check("LinkedIn expired: a Reconnect prompt, buttons still there", (await pg.getByText("Reconnect LinkedIn to publish").count()) >= 1 && (await pg.locator("#post-story").getByRole("button", { name: "Publish now" }).count()) === 1);
  await pg.close();
}

// ---------- regression: Add to my CV really adds, and shows the entry ----------
{
  const pg = await ctx.newPage();
  const cvCalls = [];
  await pg.route("**/api/cv/projects", async (r) => { const b = r.request().postDataJSON(); cvCalls.push(b); await r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ accepted_projects: ["x"], updated_at: new Date().toISOString(), added: ["Habit Tracker"], inCv: b.action === "add" }) }); });
  await pg.route("**/api/projects/*", (r) => r.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
  await pg.goto(base + "/dev/preview/project", { waitUntil: "load", timeout: 90000 });
  await pg.addStyleTag({ content: "nextjs-portal,[data-nextjs-dev-tools-button]{display:none!important}" });
  await pg.getByRole("tab", { name: "CV", exact: true }).click();
  await pg.waitForTimeout(900);
  check("CV tab has a real Add to my CV button and no 'added' panel yet", (await pg.getByRole("button", { name: "Add to my CV" }).count()) === 1 && (await pg.getByText("Added to your CV").count()) === 0);
  await pg.getByRole("button", { name: "Use this set" }).nth(1).click(); // pick the technical set
  await pg.getByRole("button", { name: "Add to my CV" }).click();
  await pg.waitForTimeout(900);
  check("Add to my CV sends the project to the server", cvCalls.length === 1 && cvCalls[0].action === "add" && /^[\w-]+$/.test(cvCalls[0].projectId));
  check("the entry is visible straight away under 'Added to your CV', with the chosen bullets", (await pg.getByRole("heading", { name: "Added to your CV" }).count()) === 1 && (await pg.getByText("Rendered weekly completion as percentage-sized divs").count()) >= 1 && (await pg.getByRole("button", { name: "Remove from my CV" }).count()) === 1);
  await pg.close();
  const nm = await open("/dev/preview/project-cv-nomaster", "CV");
  check("no master CV: Add is visible but disabled, with a link to upload one", (await nm.getByRole("button", { name: "Add to my CV" }).isDisabled()) && (await nm.getByRole("link", { name: "Upload your CV first" }).count()) === 1);
  await nm.close();
}

// ---------- manual override + "which version did you publish?" ----------
const LINK = "https://www.linkedin.com/feed/update/urn:li:ugcPost:7530944586077306881/";
const stylePost = (style, patch = {}) => ({ id: `preview-${style}`, project_id: "preview", style, text: "x", attachments: [], status: "draft", scheduled_at: null, timezone: null, confirmed_at: null, published_at: null, post_url: null, post_urn: null, error: null, error_code: null, attempts: 0, updated_at: new Date().toISOString(), ...patch });
{
  const pg = await ctx.newPage();
  const calls = [];
  await pg.route("**/api/projects/*/posts/*", async (r) => {
    const style = new URL(r.request().url()).pathname.split("/").pop();
    const b = r.request().postDataJSON();
    calls.push({ style, ...b });
    const text = await pg.locator(`#text-${style}`).inputValue().catch(() => "x");
    if (b.action === "mark_published" && b.link && !/linkedin\.com/.test(b.link)) return r.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "That isn't a linkedin.com link. Paste the link of your LinkedIn post, or leave it empty.", code: "BAD_POST_LINK" }) });
    if (b.action === "mark_published") return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ post: stylePost(style, { text, status: "published", post_url: b.link ?? null, published_at: "2026-11-24T10:45:07.505Z" }) }) });
    if (b.action === "mark_unpublished") return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ post: stylePost(style, { text }) }) });
    return r.fulfill({ status: 200, contentType: "application/json", body: "{}" });
  });
  await pg.route("**/api/projects/*/past-post", async (r) => { calls.push({ style: "past-post", ...r.request().postDataJSON() }); await r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) }); });
  await pg.goto(base + "/dev/preview/project-pastpost", { waitUntil: "load", timeout: 90000 });
  await pg.addStyleTag({ content: "nextjs-portal,[data-nextjs-dev-tools-button]{display:none!important}" });
  await pg.getByRole("tab", { name: "LinkedIn", exact: true }).click();
  await pg.waitForTimeout(900);
  const region = pg.getByRole("region", { name: /Which version did you publish/ });
  check("an unmatched past post asks 'which version did you publish?' with a picker and nothing preselected", (await region.count()) === 1 && (await region.getByRole("button", { name: "This is the one I published" }).count()) === 3 && (await region.getByRole("link", { name: /View that post on LinkedIn/ }).count()) === 1);
  check("no card is marked published before the person answers", (await pg.locator("#post-story header span").last().innerText()) === "draft" && (await pg.locator("#post-technical header span").last().innerText()) === "draft");
  await region.getByRole("button", { name: "This is the one I published" }).nth(1).click(); // technical
  const d = pg.getByRole("dialog"); await d.waitFor();
  check("choosing a version asks for confirmation and says nothing is posted; nothing is sent yet", (await d.getByText(/Nothing is posted/).count()) >= 1 && calls.length === 0);
  await d.getByRole("button", { name: "Yes, mark as published" }).click();
  await pg.waitForTimeout(900);
  const mp = calls.find((c) => c.action === "mark_published");
  check("confirming marks THAT variant, with confirm:true and the found link, and posts nothing", !!mp && mp.style === "technical" && mp.confirm === true && mp.link === LINK && !calls.some((c) => c.action === "publish"), JSON.stringify(mp));
  check("the notice disappears and the technical card shows Published with the link; the others are untouched", (await pg.getByRole("region", { name: /Which version did you publish/ }).count()) === 0 && (await pg.locator("#post-technical header span").last().innerText()) === "published" && (await pg.locator("#post-technical").getByRole("link", { name: /View the post on LinkedIn/ }).count()) === 1 && (await pg.locator("#post-story header span").last().innerText()) === "draft");

  // --- menu on a draft card: bad link first, then a good one
  await pg.locator("#post-story summary", { hasText: "More actions" }).click();
  await pg.locator("#post-story").getByRole("button", { name: "Mark as already published…" }).click();
  const d2 = pg.getByRole("dialog"); await d2.waitFor();
  check("the dialog explains nothing is posted and the link is optional", (await d2.getByText(/Nothing is posted/).count()) >= 1 && (await d2.getByLabel(/Link to the LinkedIn post \(optional\)/).count()) === 1);
  await d2.getByLabel(/Link to the LinkedIn post/).fill("https://example.com/not-linkedin");
  await d2.getByRole("button", { name: "Yes, mark as published" }).click();
  await pg.waitForTimeout(700);
  check("a bad link shows the plain error inside the dialog and nothing is marked", (await d2.getByText(/isn't a linkedin\.com link/).count()) >= 1 && (await pg.locator("#post-story header span").last().innerText()) === "draft");
  await d2.getByLabel(/Link to the LinkedIn post/).fill("");
  await d2.getByRole("button", { name: "Yes, mark as published" }).click();
  await pg.waitForTimeout(900);
  check("with no link it is marked published without a View-post link", (await pg.locator("#post-story header span").last().innerText()) === "published" && (await pg.locator("#post-story").getByRole("link", { name: /View the post on LinkedIn/ }).count()) === 0);

  // --- undo
  await pg.locator("#post-story summary", { hasText: "More actions" }).click();
  await pg.locator("#post-story").getByRole("button", { name: "Mark as not published…" }).click();
  const d3 = pg.getByRole("dialog"); await d3.waitFor();
  check("un-marking asks first and says nothing is deleted on LinkedIn", (await d3.getByText(/Nothing is deleted on LinkedIn/).count()) >= 1 && !calls.some((c) => c.action === "mark_unpublished"));
  await d3.getByRole("button", { name: "Yes, mark as not published" }).click();
  await pg.waitForTimeout(900);
  check("the card is a draft again with its Publish now button back", (await pg.locator("#post-story header span").last().innerText()) === "draft" && (await pg.locator("#post-story").getByRole("button", { name: "Publish now" }).count()) === 1 && calls.some((c) => c.action === "mark_unpublished" && c.confirm === true));
  await pg.close();

  // --- "None of these"
  const pg2 = await ctx.newPage();
  const calls2 = [];
  await pg2.route("**/api/projects/*/past-post", async (r) => { calls2.push(r.request().postDataJSON()); await r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) }); });
  await pg2.goto(base + "/dev/preview/project-pastpost", { waitUntil: "load", timeout: 90000 });
  await pg2.addStyleTag({ content: "nextjs-portal,[data-nextjs-dev-tools-button]{display:none!important}" });
  await pg2.getByRole("tab", { name: "LinkedIn", exact: true }).click();
  await pg2.waitForTimeout(800);
  await pg2.getByRole("button", { name: "None of these" }).click();
  await pg2.getByRole("dialog").getByRole("button", { name: "Yes, none of these" }).click();
  await pg2.waitForTimeout(800);
  check("'None of these' asks first, then dismisses the question for good and marks nothing", calls2.length === 1 && calls2[0].action === "dismiss" && calls2[0].confirm === true && (await pg2.getByRole("region", { name: /Which version did you publish/ }).count()) === 0 && (await pg2.locator("#post-story header span").last().innerText()) === "draft");
  await pg2.close();
}
await browser.close();
const failed = results.filter((x) => !x).length;
console.log(failed ? `${failed} check(s) failed` : `all ${results.length} checks passed`);
process.exit(failed ? 1 : 0);
