import type {} from "@vitest/browser/providers/playwright";
import { defineConfig } from "vitest/config";

/**
 * Browser-mode checks (real Chromium via Playwright, headless): `pnpm --filter @n-uf/doodl-notes-live test:browser`.
 * Only the pointers need a real page: their places are read from its layout. Nothing here connects to anything.
 */
export default defineConfig({
  resolve: { conditions: ["@n-uf/source", "module", "browser", "development|production"] },
  test: {
    name: "doodl-notes-live-browser",
    include: ["src/__browser__/**/*.browser.test.ts"],
    browser: {
      enabled: true,
      headless: true,
      provider: "playwright",
      instances: [{ browser: "chromium" }],
      viewport: { width: 800, height: 900 },
      screenshotFailures: false,
    },
  },
});
