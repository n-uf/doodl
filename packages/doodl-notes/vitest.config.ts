import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "doodl-notes",
    globals: true,
    environment: "node",
    include: [
      "src/**/*.test.{ts,tsx}",
      "src/**/__tests__/**/*.test.{ts,tsx}",
    ],
    // `__browser__` runs in real Chromium via vitest.browser.config.ts;
    // `__e2e__` drives the overlay with Playwright via vitest.e2e.config.ts.
    exclude: ["node_modules", "dist", "coverage", "src/__browser__/**", "src/__e2e__/**"],
    passWithNoTests: true,
  },
});
