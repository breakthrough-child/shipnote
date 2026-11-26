import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// `@/` matches tsconfig, so route handlers and components can be imported by the tests exactly as the app imports them.
export default defineConfig({
  oxc: { jsx: { runtime: "automatic" } },
  resolve: { alias: { "@": fileURLToPath(new URL(".", import.meta.url)) } },
});
