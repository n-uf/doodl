import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "doodl-go",
    // `__browser__` runs in real Chromium via vitest.browser.config.ts.
    exclude: [...configDefaults.exclude, "src/__browser__/**"],
  },
});
