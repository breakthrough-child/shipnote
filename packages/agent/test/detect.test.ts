import { describe, expect, it } from "vitest";
import { detectDeployedUrl, detectPackageManager, detectPort, detectStartCommand, isSecretFile, redactSecrets, routesFromFiles } from "../src/detect.js";

describe("detectPackageManager", () => {
  it("prefers packageManager field", () => expect(detectPackageManager([], { packageManager: "pnpm@10.0.0" } as never)).toBe("pnpm"));
  it("uses lockfiles", () => {
    expect(detectPackageManager(["yarn.lock"])).toBe("yarn");
    expect(detectPackageManager(["pnpm-lock.yaml"])).toBe("pnpm");
    expect(detectPackageManager(["bun.lock"])).toBe("bun");
  });
  it("defaults to npm", () => expect(detectPackageManager([])).toBe("npm"));
});

describe("detectStartCommand", () => {
  it("prefers dev over start", () => {
    const r = detectStartCommand({ scripts: { start: "node a", dev: "next dev -p 4000" } }, "pnpm");
    expect(r).toEqual({ command: "pnpm run dev", script: "dev", port: 4000 });
  });
  it("returns null with no scripts", () => expect(detectStartCommand({}, "npm")).toBeNull());
  it("formats yarn/npm", () => {
    expect(detectStartCommand({ scripts: { start: "x" } }, "yarn")?.command).toBe("yarn start");
    expect(detectStartCommand({ scripts: { start: "x" } }, "npm")?.command).toBe("npm run start");
  });
  it("infers vite port", () => expect(detectPort("vite", { devDependencies: { vite: "1" } })).toBe(5173));
});

describe("routesFromFiles", () => {
  it("handles app router, groups and dynamic routes", () => {
    const r = routesFromFiles(["app/page.tsx", "app/(shop)/cart/page.tsx", "app/blog/[slug]/page.tsx", "src/app/about/page.tsx", "app/layout.tsx"]);
    expect(r).toEqual(["/", "/cart", "/about"].sort((a, b) => a.length - b.length));
  });
  it("handles pages router", () => {
    expect(routesFromFiles(["pages/index.tsx", "pages/api/x.ts", "pages/docs/index.tsx", "pages/_app.tsx"])).toEqual(["/", "/docs"]);
  });
});

describe("detectDeployedUrl", () => {
  it("uses homepage", () => expect(detectDeployedUrl({ homepage: "https://x.app" }, "")).toBe("https://x.app"));
  it("ignores github homepage", () => expect(detectDeployedUrl({ homepage: "https://github.com/a/b" }, "")).toBeNull());
  it("scans README", () => expect(detectDeployedUrl(undefined, "Live: https://habits-live.vercel.app/demo.")).toBe("https://habits-live.vercel.app/demo"));
  it("reads vercel alias", () => expect(detectDeployedUrl(undefined, "", { alias: ["habit-app.com"] })).toBe("https://habit-app.com"));
});

describe("secrets", () => {
  it("redacts keys", () => {
    expect(redactSecrets("key sk-abcdefghijklmnopqrstuv end")).toContain("[REDACTED]");
    expect(redactSecrets("API_KEY=abcdef1234567890abcd")).toBe("API_KEY=[REDACTED]");
  });
  it("flags env files", () => {
    expect(isSecretFile(".env")).toBe(true);
    expect(isSecretFile("apps/web/.env.local")).toBe(true);
    expect(isSecretFile(".env.example")).toBe(false);
  });
});
