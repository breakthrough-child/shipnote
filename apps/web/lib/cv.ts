import { chromium, type Browser } from "playwright-core";
import type { MasterCV } from "@shipnote/shared";
import { cvHtml } from "./cvMerge";

export { cvHtml, mergeCV } from "./cvMerge";

/**
 * Production (Vercel/Lambda): serverless Chromium from @sparticuz/chromium.
 * Local: your installed Google Chrome (or Playwright's own Chromium if present).
 */
async function launchBrowser(): Promise<Browser> {
  if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) {
    const { default: sparticuz } = await import("@sparticuz/chromium");
    return chromium.launch({ args: sparticuz.args, executablePath: await sparticuz.executablePath(), headless: true });
  }
  return chromium.launch({ channel: "chrome" }).catch(() => chromium.launch());
}

export async function renderCvPdf(cv: MasterCV): Promise<Buffer> {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    await page.setContent(cvHtml(cv), { waitUntil: "load" });
    return await page.pdf({ format: "A4", printBackground: false });
  } finally {
    await browser.close();
  }
}
