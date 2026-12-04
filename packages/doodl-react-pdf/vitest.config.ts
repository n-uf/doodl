import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "doodl-react-pdf",
    include: ["src/**/*.test.{ts,tsx}"],
    // `__browser__` runs in real Chromium via vitest.browser.config.ts.
    exclude: ["node_modules", "dist", "coverage", "src/__browser__/**"],
    passWithNoTests: true,
  },
});
