import { defineConfig } from "vitest/config";

/**
 * End-to-end checks of the overlay in real Chromium, driven by Playwright with
 * real mouse, wheel and keyboard input (the draw session needs all three, and
 * the browser-mode runner cannot send them to a page it does not own).
 *
 * Run with `pnpm --filter @n-uf/doodl-notes test:e2e`. It builds the fixture
 * bundles and serves them itself (`scripts/try.mjs`). `DOODL_CHROMIUM` is
 * optional: unset, Playwright launches its own Chromium (in CI, the headless
 * shell the end-to-end job installs); set it to an executable to use another one.
 * Not part of `test` (Node only); it is a step of the CI end-to-end job. The tests titled "perf: " are skipped here
 * unless `DOODL_PERF=1`; they run in the scheduled perf job (`test:perf`, see `vitest.perf.config.ts`).
 *
 * The core is read from its source (the `@n-uf/source` condition), like the bundles the try script builds: the CI
 * step runs with no built core, so a test file that imports a module of this package that imports the core (the
 * share link code) would not find the package's entry otherwise.
 */
export default defineConfig({
  resolve: { conditions: ["@n-uf/source"] },
  ssr: { resolve: { conditions: ["@n-uf/source"] } },
  test: {
    name: "doodl-notes-e2e",
    environment: "node",
    include: ["src/__e2e__/**/*.e2e.test.ts"],
    testTimeout: 60_000,
    hookTimeout: 120_000,
    fileParallelism: false,
  },
});
