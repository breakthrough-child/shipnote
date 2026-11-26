import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

let tmp: string;
let savedXdg: string | undefined;
beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), "shipnote-keys-")); savedXdg = process.env["XDG_CONFIG_HOME"]; process.env["XDG_CONFIG_HOME"] = tmp; });
afterEach(() => { if (savedXdg === undefined) delete process.env["XDG_CONFIG_HOME"]; else process.env["XDG_CONFIG_HOME"] = savedXdg; });

describe("saved API key (bring your own key)", () => {
  it("is written to ~/.config/shipnote with owner-only permissions", async () => {
    const { saveKey, readSavedKey, clearKey, maskKey } = await import("../src/keys.js");
    const file = saveKey("sk-ant-test-1234567890WXYZ");
    expect(file).toBe(path.join(tmp, "shipnote", "anthropic.json"));
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    expect(fs.statSync(path.dirname(file)).mode & 0o777).toBe(0o700);
    expect(readSavedKey()).toBe("sk-ant-test-1234567890WXYZ");
    expect(maskKey("sk-ant-test-1234567890WXYZ")).toBe("sk-ant-…WXYZ");
    expect(clearKey()).toBe(true);
    expect(readSavedKey()).toBeNull();
  });
  it("re-tightens permissions when overwriting a loose file", async () => {
    const { saveKey } = await import("../src/keys.js");
    const dir = path.join(tmp, "shipnote");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "anthropic.json"), "{}", { mode: 0o644 });
    saveKey("sk-ant-test-1234567890WXYZ");
    expect(fs.statSync(path.join(dir, "anthropic.json")).mode & 0o777).toBe(0o600);
  });
  it("rejects values that are not Anthropic keys when reading", async () => {
    const { readSavedKey } = await import("../src/keys.js");
    fs.mkdirSync(path.join(tmp, "shipnote"), { recursive: true });
    fs.writeFileSync(path.join(tmp, "shipnote", "anthropic.json"), JSON.stringify({ apiKey: "not-a-key" }));
    expect(readSavedKey()).toBeNull();
  });
});

describe("legacy names", () => {
  it("reads ~/.config/proofwork when the shipnote file does not exist", async () => {
    const { configFile } = await import("../src/env.js");
    fs.mkdirSync(path.join(tmp, "proofwork"), { recursive: true });
    fs.writeFileSync(path.join(tmp, "proofwork", "credentials.json"), "{}");
    expect(configFile("credentials.json")).toBe(path.join(tmp, "proofwork", "credentials.json"));
    fs.mkdirSync(path.join(tmp, "shipnote"), { recursive: true });
    fs.writeFileSync(path.join(tmp, "shipnote", "credentials.json"), "{}");
    expect(configFile("credentials.json")).toBe(path.join(tmp, "shipnote", "credentials.json"));
  });
  it("PROOFWORK_* env vars act as fallbacks for SHIPNOTE_*", async () => {
    const { applyLegacyEnv } = await import("../src/env.js");
    process.env["PROOFWORK_MODEL"] = "claude-haiku-5-5";
    delete process.env["SHIPNOTE_MODEL"];
    applyLegacyEnv();
    expect(process.env["SHIPNOTE_MODEL"]).toBe("claude-haiku-5-5");
    process.env["SHIPNOTE_MODEL"] = "claude-sonnet-5-5";
    applyLegacyEnv();
    expect(process.env["SHIPNOTE_MODEL"]).toBe("claude-sonnet-5-5"); // never overrides the new name
    delete process.env["PROOFWORK_MODEL"];
    delete process.env["SHIPNOTE_MODEL"];
  });
});
