import { describe, expect, it } from "vitest";
import { detectDeployedUrl, detectDeployedUrlDetailed, isPlaceholderUrl, stripCode } from "../src/detect.js";

describe("isPlaceholderUrl", () => {
  it.each([
    "https://my-project.vercel.app", // the reported bug
    "https://my-app.vercel.app",
    "https://your-app.vercel.app",
    "https://<your-app>.vercel.app",
    "https://project.vercel.app",
    "https://proj.vercel.app",
    "https://example.vercel.app",
    "https://demo.netlify.app",
    "https://demo-app.vercel.app",
    "https://test.vercel.app",
    "https://foo.vercel.app",
    "https://bar-baz.vercel.app",
    "https://myproject.vercel.app",
    "https://yourapp.vercel.app",
    "https://your-portfolio.vercel.app",
    "https://app.herokuapp.com",
    "http://localhost:3000",
    "http://127.0.0.1:8080",
    "http://192.168.1.5:3000",
    "not a url",
  ])("%s is a placeholder", (u) => expect(isPlaceholderUrl(u)).toBe(true));

  it.each([
    "https://shipnote-flax.vercel.app",
    "https://habits-live.vercel.app/demo",
    "https://divine-portfolio.vercel.app",
    "https://acme-billing-dashboard.netlify.app",
    "https://cool-tracker.pages.dev",
  ])("%s is a real site", (u) => expect(isPlaceholderUrl(u)).toBe(false));
});

describe("stripCode", () => {
  it("removes fenced and inline code", () => {
    const md = "Intro\n```bash\nshipnote run . --url https://my-project.vercel.app\n```\nUse `https://foo.vercel.app` too.\nLive: https://real-thing.vercel.app";
    const out = stripCode(md);
    expect(out).not.toContain("my-project");
    expect(out).not.toContain("foo.vercel");
    expect(out).toContain("real-thing.vercel.app");
  });
});

describe("detectDeployedUrl", () => {
  it("ignores the placeholder from a README usage example (the reported bug)", () => {
    const readme = "# Tool\n```bash\nshipnote run ./proj --url https://my-project.vercel.app --no-run\n```\n";
    expect(detectDeployedUrl(undefined, readme)).toBeNull();
  });
  it("ignores placeholders even outside code blocks", () => {
    expect(detectDeployedUrl(undefined, "Deploy it to https://my-project.vercel.app yourself.")).toBeNull();
  });
  it("finds a real URL in README prose and reports its source", () => {
    expect(detectDeployedUrlDetailed(undefined, "Live at https://shipnote-flax.vercel.app now")).toEqual({ url: "https://shipnote-flax.vercel.app", source: "readme" });
  });
  it("prefers package.json homepage, but not if it is a placeholder or GitHub", () => {
    expect(detectDeployedUrlDetailed({ homepage: "https://cool-site.vercel.app" }, "")).toEqual({ url: "https://cool-site.vercel.app", source: "package.json" });
    expect(detectDeployedUrl({ homepage: "https://my-app.vercel.app" }, "")).toBeNull();
    expect(detectDeployedUrl({ homepage: "https://github.com/a/b" }, "")).toBeNull();
  });
  it("reads vercel.json aliases and skips placeholder ones", () => {
    expect(detectDeployedUrlDetailed(undefined, "", { alias: ["real-site.com"] })).toEqual({ url: "https://real-site.com", source: "vercel.json" });
    expect(detectDeployedUrl(undefined, "", { alias: ["my-project.vercel.app"] })).toBeNull();
  });
});
