import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

/**
 * Browser-mode checks (real Chromium via Playwright, headless): `pnpm --filter @n-uf/doodl-notes-live test:browser`.
 * The pointers need a real page: their places are read from its layout. The connection is tried over relays on this
 * machine (`scripts/relays.setup.mjs`): nothing here goes to the network.
 */
export default defineConfig({
  resolve: { conditions: ["@n-uf/source", "module", "browser", "development|production"] },
  test: {
    name: "doodl-notes-live-browser",
    include: ["src/__browser__/**/*.browser.test.ts"],
    globalSetup: ["scripts/relays.setup.mjs"],
    browser: {
      enabled: true,
      headless: true,
      // (The frames of one page connect to each other by their own addresses, not by names a network has to resolve.)
      provider: playwright({ launchOptions: { args: ["--disable-features=WebRtcHideLocalIpsWithMdns"] } }),
      instances: [{ browser: "chromium" }],
      viewport: { width: 800, height: 900 },
      screenshotFailures: false,
    },
  },
});
