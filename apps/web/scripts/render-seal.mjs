// Renders public/seal-static.png from the live 3D scene (transparent background).
// Usage: start `pnpm dev`, then `node scripts/render-seal.mjs [baseUrl]`. Uses installed Google Chrome with software WebGL.
import { chromium } from "playwright-core";
const base = process.argv[2] ?? "http://localhost:3000";
const browser = await chromium.launch({ channel: "chrome", args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 900, height: 900 }, deviceScaleFactor: 1 });
page.on("pageerror", (e) => console.error("page error:", e.message));
await page.goto(`${base}/dev/seal`, { waitUntil: "networkidle" });
await page.addStyleTag({ content: "html,body{background:transparent!important} header,footer,nextjs-portal,[data-nextjs-dev-tools-button]{display:none!important} main{padding:0!important;max-width:none!important;margin:0!important}" });
await page.waitForSelector("#seal-capture canvas", { timeout: 60000 });
await page.waitForTimeout(2500);
await page.locator("#seal-capture").screenshot({ path: new URL("../public/seal-static.png", import.meta.url).pathname, omitBackground: true });
await browser.close();
console.log("wrote public/seal-static.png");
