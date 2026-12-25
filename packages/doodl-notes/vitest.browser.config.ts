import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

/**
 * Browser-mode checks (real Chromium via Playwright, headless).
 *
 * Run with `pnpm --filter @n-uf/doodl-notes test:browser`. The default `test`
 * script stays on Node and never picks up `src/__browser__`.
 *
 * Anchoring needs real layout (element boxes, text ranges, reflow), so these
 * tests load each fixture page into an iframe whose width they control.
 *
 * Every test runs twice: at a device pixel ratio of 1 and of 2, because the
 * place of the text under a mark (see `text-offset.browser.test.ts`) is read from
 * layout and must not depend on it.
 */
export default defineConfig({
  resolve: {
    conditions: ["@n-uf/source", "module", "browser", "development|production"],
  },
  test: {
    name: "doodl-notes-browser",
    include: ["src/__browser__/**/*.browser.test.ts"],
    exclude: ["node_modules", "dist", "coverage"],
    browser: {
      enabled: true,
      headless: true,
      provider: playwright(),
      instances: [
        // `provide` tells the tests which ratio their instance asked for (`inject("devicePixelRatio")`).
        { browser: "chromium", name: "dpr1", provide: { devicePixelRatio: 1 }, provider: playwright({ contextOptions: { deviceScaleFactor: 1 } }) },
        { browser: "chromium", name: "dpr2", provide: { devicePixelRatio: 2 }, provider: playwright({ contextOptions: { deviceScaleFactor: 2 } }) },
      ],
      viewport: { width: 800, height: 900 },
      screenshotFailures: false,
    },
  },
});
