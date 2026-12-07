import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Node tests, no DOM. `@/` resolves to this app's root, as in tsconfig.json.
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL(".", import.meta.url)) } },
  test: {
    environment: "node",
    include: ["components/**/*.test.ts", "lib/**/*.test.ts"],
  },
});
