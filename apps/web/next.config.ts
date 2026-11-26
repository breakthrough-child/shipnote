import type { NextConfig } from "next";
import path from "node:path";

// Packages with data files or binaries that Next's file tracing cannot see (they are read at runtime), so they are
// force-included for the routes that render PDFs with serverless Chromium.
const PDF_RUNTIME_FILES = [
  "../../node_modules/.pnpm/playwright-core@*/node_modules/playwright-core/**/*",
  "../../node_modules/.pnpm/@sparticuz+chromium@*/node_modules/@sparticuz/chromium/**/*",
  "./node_modules/playwright-core/**/*",
  "./node_modules/@sparticuz/chromium/**/*",
];

const config: NextConfig = {
  transpilePackages: ["@shipnote/shared"],
  // Native/binary packages stay external so Vercel bundles their files as-is.
  serverExternalPackages: ["@sparticuz/chromium", "playwright-core"],
  outputFileTracingRoot: path.join(__dirname, "../.."),
  outputFileTracingIncludes: {
    "/api/cv/pdf": PDF_RUNTIME_FILES,
    "/api/health/pdf": PDF_RUNTIME_FILES,
  },
};
export default config;
