import { defineConfig } from "vitest/config";

/**
 * The smoke test of the demo, in real Chromium driven by Playwright: it builds `dist`, serves it and uses the page.
 * Run with `pnpm --filter @n-uf/doodl-notes-demo test:e2e`. `DOODL_CHROMIUM` is optional: unset, Playwright launches
 * its own Chromium (in CI, the headless shell the end-to-end job installs). Not part of any `test` task.
 */
export default defineConfig({
  test: {
    name: "doodl-notes-demo-e2e",
    environment: "node",
    include: ["src/__e2e__/**/*.e2e.test.ts"],
    testTimeout: 60_000,
    hookTimeout: 120_000,
    fileParallelism: false,
  },
});
