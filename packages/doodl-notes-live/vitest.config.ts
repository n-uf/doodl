import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { conditions: ["@n-uf/source"] },
  ssr: { resolve: { conditions: ["@n-uf/source"] } },
  test: { name: "doodl-notes-live", environment: "node", include: ["src/__tests__/**/*.test.ts"] },
});
