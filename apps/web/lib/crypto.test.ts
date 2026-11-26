import { afterEach, beforeEach, describe, expect, it } from "vitest";
import crypto from "node:crypto";
import { decrypt, encrypt, isEncrypted, last4 } from "./crypto";

const KEY = crypto.randomBytes(32).toString("base64");
let saved: string | undefined;
beforeEach(() => { saved = process.env.SHIPNOTE_ENCRYPTION_KEY; process.env.SHIPNOTE_ENCRYPTION_KEY = KEY; });
afterEach(() => { if (saved === undefined) delete process.env.SHIPNOTE_ENCRYPTION_KEY; else process.env.SHIPNOTE_ENCRYPTION_KEY = saved; });

describe("encryption at rest", () => {
  it("round-trips and never stores plaintext", () => {
    const secret = "sk-ant-api03-abcdefghijklmnopqrstuvwxyz";
    const blob = encrypt(secret);
    expect(isEncrypted(blob)).toBe(true);
    expect(blob).not.toContain(secret);
    expect(blob).not.toContain("sk-ant");
    expect(decrypt(blob)).toBe(secret);
  });
  it("uses a fresh IV each time", () => {
    expect(encrypt("same")).not.toBe(encrypt("same"));
  });
  it("detects tampering (GCM auth tag)", () => {
    const [v, iv, tag, data] = encrypt("hello world").split(":");
    const flipped = Buffer.from(data!, "base64");
    flipped[0] = flipped[0]! ^ 1;
    expect(() => decrypt([v, iv, tag, flipped.toString("base64")].join(":"))).toThrow();
  });
  it("cannot be decrypted with a different key", () => {
    const blob = encrypt("secret");
    process.env.SHIPNOTE_ENCRYPTION_KEY = crypto.randomBytes(32).toString("base64");
    expect(() => decrypt(blob)).toThrow();
  });
  it("passes legacy plaintext through so old rows keep working", () => {
    expect(decrypt("legacy-token")).toBe("legacy-token");
  });
  it("fails loudly when the key is missing or the wrong size", () => {
    delete process.env.SHIPNOTE_ENCRYPTION_KEY;
    expect(() => encrypt("x")).toThrow(/SHIPNOTE_ENCRYPTION_KEY/);
    process.env.SHIPNOTE_ENCRYPTION_KEY = Buffer.from("short").toString("base64");
    expect(() => encrypt("x")).toThrow(/32 bytes/);
  });
  it("last4 shows only the end of a key", () => {
    expect(last4("sk-ant-abcdWXYZ")).toBe("WXYZ");
  });
});
