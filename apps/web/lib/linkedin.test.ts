import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Anthropic from "@anthropic-ai/sdk";
import { HttpError } from "./httpError";
import { friendlyAnthropicError, linkedInHttpError } from "./errors";
import { LinkedInError, buildPostBody, publishPost } from "./linkedin";

interface Call { method: string; url: string; headers: Record<string, string>; body?: string }

/** A fake LinkedIn: records every request and answers like the real API's documented happy path. */
function fakeLinkedIn(opts: { userinfoStatus?: number; postsStatus?: number } = {}) {
  const calls: Call[] = [];
  let n = 0;
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>));
    calls.push({ method, url, headers, body: typeof init?.body === "string" ? init.body : undefined });
    const json = (o: unknown, status = 200, h: Record<string, string> = {}) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", ...h } });
    if (url.endsWith("/v2/userinfo")) return opts.userinfoStatus && opts.userinfoStatus !== 200 ? json({ message: "invalid token" }, opts.userinfoStatus) : json({ sub: "abc123" });
    if (url.includes("/rest/images?action=initializeUpload")) { n++; return json({ value: { uploadUrl: `https://upload.example/img/${n}`, image: `urn:li:image:${n}` } }); }
    if (url.startsWith("https://upload.example/img/")) return new Response(null, { status: 201 });
    if (url.includes("/rest/videos?action=initializeUpload")) return json({ value: { video: "urn:li:video:V1", uploadToken: "", uploadInstructions: [{ uploadUrl: "https://upload.example/video/0", firstByte: 0, lastByte: 9 }] } });
    if (url.startsWith("https://upload.example/video/")) return new Response(null, { status: 200, headers: { etag: '"part-etag-0"' } });
    if (url.includes("/rest/videos?action=finalizeUpload")) return json({});
    if (url.endsWith("/rest/posts")) return opts.postsStatus && opts.postsStatus !== 201 ? json({ message: "nope" }, opts.postsStatus) : new Response(null, { status: 201, headers: { "x-restli-id": "urn:li:share:999" } });
    return json({ message: `unexpected ${method} ${url}` }, 500);
  }));
  return calls;
}

const bytes = (n: number) => new Uint8Array(n).fill(7);
const base = { token: "tok-secret-123", author: "urn:li:person:abc123", text: "Hello LinkedIn" };

beforeEach(() => { vi.unstubAllGlobals(); });
afterEach(() => { vi.unstubAllGlobals(); });

describe("publishPost: dry run stops before the public POST", () => {
  it("checks the token, uploads images, builds the exact multi-image request, and never calls POST /rest/posts", async () => {
    const calls = fakeLinkedIn();
    const r = await publishPost({ ...base, images: [bytes(5), bytes(6)], dryRun: true });
    expect(r.dryRun).toBe(true);
    if (!r.dryRun) throw new Error("unreachable");
    expect(calls[0]!.url).toMatch(/\/v2\/userinfo$/); // token verified before any upload
    expect(calls.filter((c) => c.url.includes("initializeUpload"))).toHaveLength(2);
    expect(calls.some((c) => c.url.endsWith("/rest/posts"))).toBe(false); // nothing posted
    expect(r.uploaded.images).toEqual(["urn:li:image:1", "urn:li:image:2"]);
    expect(r.request.url).toBe("https://api.linkedin.com/rest/posts");
    expect(r.request.headers["Authorization"]).toBe("Bearer <redacted>");
    expect(JSON.stringify(r)).not.toContain("tok-secret-123");
    expect(r.request.headers["X-Restli-Protocol-Version"]).toBe("2.0.0");
    expect(r.request.headers["LinkedIn-Version"]).toMatch(/^\d{6}$/);
    expect(r.request.body).toMatchObject({
      author: base.author, commentary: "Hello LinkedIn", visibility: "PUBLIC", lifecycleState: "PUBLISHED",
      distribution: { feedDistribution: "MAIN_FEED" },
      content: { multiImage: { images: [{ id: "urn:li:image:1" }, { id: "urn:li:image:2" }] } },
    });
  });
  it("a video wins over images and goes through initialize, chunk upload with ETag, then finalize", async () => {
    const calls = fakeLinkedIn();
    const r = await publishPost({ ...base, images: [bytes(3)], video: bytes(10), dryRun: true });
    if (!r.dryRun) throw new Error("unreachable");
    expect(r.uploaded).toEqual({ video: "urn:li:video:V1", images: [] });
    const order = calls.map((c) => c.url.replace("https://api.linkedin.com", "").replace(/^https:\/\/upload\.example/, "UPLOAD"));
    expect(order).toEqual(["/v2/userinfo", "/rest/videos?action=initializeUpload", "UPLOAD/video/0", "/rest/videos?action=finalizeUpload"]);
    const finalize = JSON.parse(calls.at(-1)!.body!);
    expect(finalize.finalizeUploadRequest).toMatchObject({ video: "urn:li:video:V1", uploadedPartIds: ["part-etag-0"] });
    expect(r.request.body.content).toEqual({ media: { id: "urn:li:video:V1" } });
  });
  it("a single image uses the plain media form; no media posts text only", async () => {
    fakeLinkedIn();
    const one = await publishPost({ ...base, images: [bytes(3)], dryRun: true });
    if (!one.dryRun) throw new Error("unreachable");
    expect(one.request.body.content).toEqual({ media: { id: "urn:li:image:1" } });
    const none = await publishPost({ ...base, images: [], dryRun: true });
    if (!none.dryRun) throw new Error("unreachable");
    expect(none.request.body.content).toBeUndefined();
  });
});

describe("publishPost: the real publish", () => {
  it("posts exactly once, after the uploads, and returns the public URL", async () => {
    const calls = fakeLinkedIn();
    const r = await publishPost({ ...base, images: [bytes(4)] });
    expect(r).toEqual({ dryRun: false, urn: "urn:li:share:999", url: "https://www.linkedin.com/feed/update/urn:li:share:999/" });
    const posts = calls.filter((c) => c.url.endsWith("/rest/posts"));
    expect(posts).toHaveLength(1);
    expect(calls.at(-1)).toBe(posts[0]);
    expect(posts[0]!.headers["Authorization"]).toBe("Bearer tok-secret-123");
    expect(JSON.parse(posts[0]!.body!)).toEqual(buildPostBody({ ...base, imageUrns: ["urn:li:image:1"] }));
  });
});

describe("expired or revoked tokens", () => {
  it("a 401 on the token check stops everything: no uploads, no post, and asks to reconnect", async () => {
    const calls = fakeLinkedIn({ userinfoStatus: 401 });
    const err = await publishPost({ ...base, images: [bytes(4)] }).catch((e) => e);
    expect(err).toBeInstanceOf(LinkedInError);
    expect((err as LinkedInError).needsReconnect).toBe(true);
    expect(calls).toHaveLength(1);
    const http = linkedInHttpError(err);
    expect(http).toBeInstanceOf(HttpError);
    expect(http.code).toBe("LINKEDIN_RECONNECT");
    expect(http.message).toMatch(/Reconnect LinkedIn/);
    expect(http.message).toMatch(/draft is safe/);
  });
  it("maps other LinkedIn failures to what the user should do", () => {
    expect(linkedInHttpError(new LinkedInError(403, "x", "create post")).code).toBe("LINKEDIN_PERMISSION");
    expect(linkedInHttpError(new LinkedInError(429, "x", "create post")).code).toBe("LINKEDIN_RATE_LIMITED");
    expect(linkedInHttpError(new LinkedInError(500, "boom", "create post")).code).toBe("LINKEDIN_ERROR");
  });
  it("a 401 at the final POST (token died mid-flow) is also a reconnect", async () => {
    fakeLinkedIn({ postsStatus: 401 });
    const err = await publishPost({ ...base, images: [] }).catch((e) => e);
    expect(linkedInHttpError(err).code).toBe("LINKEDIN_RECONNECT");
  });
});

describe("friendlyAnthropicError", () => {
  const gen = (status: number, type: string, message: string) => Anthropic.APIError.generate(status, { type: "error", error: { type, message } }, `${status} ${message}`, new Headers());
  it("bad key", () => {
    const e = friendlyAnthropicError(gen(401, "authentication_error", "invalid x-api-key"));
    expect(e).toMatchObject({ status: 401, code: "INVALID_API_KEY" });
    expect(e.message).toMatch(/Settings/);
  });
  it("out of credit", () => {
    const e = friendlyAnthropicError(gen(400, "invalid_request_error", "Your credit balance is too low to access the Anthropic API."));
    expect(e).toMatchObject({ status: 402, code: "OUT_OF_CREDIT" });
    expect(e.message).toMatch(/Billing/i);
  });
  it("account usage limit reached (the real message Anthropic sent)", () => {
    const e = friendlyAnthropicError(gen(400, "invalid_request_error", "You have reached your specified API usage limits. You will regain access on 2026-12-01 at 00:00 UTC."));
    expect(e).toMatchObject({ status: 402, code: "USAGE_LIMIT_REACHED" });
    expect(e.message).toMatch(/resets on 2026-12-01/);
    expect(e.message).toMatch(/Limits/);
  });
  it("rate limit and overload", () => {
    expect(friendlyAnthropicError(gen(429, "rate_limit_error", "slow down")).code).toBe("RATE_LIMITED");
    expect(friendlyAnthropicError(gen(529, "overloaded_error", "Overloaded")).code).toBe("MODEL_OVERLOADED");
  });
  it("passes HttpErrors through and keeps unknown errors readable", () => {
    const h = new HttpError(412, "x", "NO_API_KEY");
    expect(friendlyAnthropicError(h)).toBe(h);
    expect(friendlyAnthropicError(new Error("weird")).message).toBe("weird");
  });
});
