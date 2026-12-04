import { defineConfig } from "vitest/config";

// Pure-geometry golden tests only: Node, no DOM.
export default defineConfig({
  test: {
    environment: "node",
    include: ["components/**/*.test.ts", "lib/**/*.test.ts"],
  },
});
