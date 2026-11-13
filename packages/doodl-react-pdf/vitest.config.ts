import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    // Resolve the workspace packages to their TypeScript source, so the unit tests
    // need no prior `build`.
    conditions: ["@n-uf/source", "module", "browser", "development|production"],
  },
  test: {
    name: "doodl-react-pdf",
    globals: true,
    environment: "jsdom",
    include: [
      "src/**/*.test.{ts,tsx}",
      "src/**/__tests__/**/*.test.{ts,tsx}",
    ],
    // `__browser__` runs in real Chromium via vitest.browser.config.ts.
    exclude: ["node_modules", "dist", "coverage", "src/__browser__/**"],
    passWithNoTests: true,
  },
});
