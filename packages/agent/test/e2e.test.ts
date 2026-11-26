import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { analyzeProject } from "../src/analyze.js";
import { captureApp } from "../src/capture.js";
import { killProcess, startProcess, waitForPort } from "../src/runner.js";

const sample = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../examples/sample-app");
const enabled = process.env["SHIPNOTE_E2E"] === "1";

describe("analyze (sample app)", () => {
  it("detects routes, stack and start command", () => {
    const a = analyzeProject(sample);
    expect(a.report.routes).toEqual(expect.arrayContaining(["/", "/stats"]));
    expect(a.report.stack).toContain("Next.js");
    expect(a.report.startCommand).toContain("next dev");
    expect(a.context).not.toMatch(/sk-[A-Za-z0-9]{16,}/);
  });
});

describe.skipIf(!enabled)("e2e capture (sample app)", () => {
  it("starts the app and captures screenshots, mp4 and gif", async () => {
    const a = analyzeProject(sample);
    const out = fs.mkdtempSync(path.join(os.tmpdir(), "pw-e2e-"));
    const child = startProcess(`PORT=${a.port} ${a.report.startCommand}`, sample);
    try {
      expect(await waitForPort(a.port, 120_000)).toBe(true);
      const c = await captureApp({ baseUrl: `http://127.0.0.1:${a.port}`, mode: "local", routes: a.report.routes, outDir: out, config: a.config });
      expect(c.screenshots.length).toBeGreaterThanOrEqual(2);
      expect(fs.existsSync(path.join(out, c.video!))).toBe(true);
      expect(fs.existsSync(path.join(out, c.gif!))).toBe(true);
    } finally {
      killProcess(child);
    }
  }, 240_000);
});
