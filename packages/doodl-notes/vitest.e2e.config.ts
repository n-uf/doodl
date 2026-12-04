import { defineConfig } from "vitest/config";

/**
 * End-to-end checks of the overlay in real Chromium, driven by Playwright with
 * real mouse, wheel and keyboard input (the draw session needs all three, and
 * the browser-mode runner cannot send them to a page it does not own).
 *
 * Run with `pnpm --filter @n-uf/doodl-notes test:e2e`. It builds the fixture
 * bundles and serves them itself (`scripts/try.mjs`). `DOODL_CHROMIUM` is
 * optional: unset, Playwright launches its own Chromium (in CI, the headless
 * shell the browser job installs); set it to an executable to use another one.
 * Not part of `test` (Node only); it is a step of the CI browser job.
 */
export default defineConfig({
  test: {
    name: "doodl-notes-e2e",
    environment: "node",
    include: ["src/__e2e__/**/*.e2e.test.ts"],
    testTimeout: 60_000,
    hookTimeout: 120_000,
    fileParallelism: false,
  },
});
