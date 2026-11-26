import { defineConfig } from "vitest/config";

// The end-to-end tests start real apps on fixed ports, so test files must not run at the same time.
export default defineConfig({ test: { fileParallelism: false, testTimeout: 30_000 } });
