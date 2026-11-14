import { defineConfig } from "vitest/config";
import { mouse } from "./src/__browser__/mouse-command";

/**
 * Browser-mode checks (real Chromium via Playwright, headless).
 *
 * Run with `pnpm --filter @n-uf/doodl-react-pdf test:browser`. The default `test`
 * script stays on jsdom and never picks up `src/__browser__`.
 *
 * `@n-uf/doodl` and `@n-uf/doodl-react` resolve to their TypeScript source (the
 * `@n-uf/source` export condition), so these checks exercise the libraries as they
 * are in the working tree and need no prior `build`.
 */
export default defineConfig({
  resolve: {
    conditions: ["@n-uf/source", "module", "browser", "development|production"],
  },
  optimizeDeps: {
    // Pre-bundled up front: a dependency found mid-run makes Vite reload the page.
    include: [
      "react",
      "react/jsx-dev-runtime",
      "react-dom",
      "react-dom/client",
      "react-pdf",
      "pdfjs-dist",
    ],
  },
  test: {
    name: "doodl-react-pdf-browser",
    include: ["src/__browser__/**/*.browser.test.{ts,tsx}"],
    exclude: ["node_modules", "dist", "coverage"],
    browser: {
      enabled: true,
      headless: true,
      provider: "playwright",
      instances: [{ browser: "chromium" }],
      viewport: { width: 800, height: 900 },
      screenshotFailures: false,
      // a real mouse a test can hold down while it scrolls (src/__browser__/mouse.ts)
      commands: { mouse },
    },
  },
});
