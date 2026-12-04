import { defineConfig } from "vitest/config";

/**
 * End-to-end checks of the overlay in real Chromium, driven by Playwright with
 * real mouse, wheel and keyboard input (the draw session needs all three, and
 * the browser-mode runner cannot send them to a page it does not own).
 *
 * Run with `pnpm --filter @n-uf/doodl-notes test:e2e`. It builds the fixture
 * bundle and serves it itself (`scripts/try.mjs`). To use a Chromium that is
 * not Playwright's default one, set `DOODL_CHROMIUM` to its executable.
 * Not part of `test` (Node only) and not yet a CI step.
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
