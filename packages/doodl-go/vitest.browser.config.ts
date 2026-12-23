import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

/**
 * Browser-mode checks (real Chromium via Playwright, headless).
 *
 * Run with `pnpm --filter @n-uf/doodl-go test:browser`. The default `test`
 * script stays off `src/__browser__`.
 *
 * `@n-uf/doodl`, `@n-uf/doodl-react` and `@n-uf/doodl-react-pdf` resolve to
 * their TypeScript source (the `@n-uf/source` export condition), so these
 * checks need no prior `build`. There is deliberately no Tailwind here.
 */
export default defineConfig({
  resolve: {
    conditions: ["@n-uf/source", "module", "browser", "development|production"],
  },
  optimizeDeps: {
    include: [
      "react",
      "react/jsx-dev-runtime",
      "react-dom",
      "react-dom/client",
      "react-pdf",
    ],
  },
  test: {
    name: "doodl-go-browser",
    include: ["src/__browser__/**/*.browser.test.{ts,tsx}"],
    exclude: ["node_modules", "dist", "coverage"],
    browser: {
      enabled: true,
      headless: true,
      provider: playwright(),
      instances: [{ browser: "chromium" }],
      viewport: { width: 1000, height: 900 },
      screenshotFailures: false,
    },
  },
});
