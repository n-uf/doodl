import { defineConfig } from "vitest/config";

const exclude = ["node_modules", "dist", "coverage"];

export default defineConfig({
  test: {
    globals: true,
    passWithNoTests: true,
    projects: [
      {
        test: {
          name: "doodl",
          globals: true,
          include: [
            "src/**/*.test.{ts,tsx}",
            "src/**/__tests__/**/*.test.{ts,tsx}",
          ],
          exclude,
        },
      },
      {
        // The facade parity suite again, on the facade on the document (engine
        // stage 6a): `makeDoodl` reads DOODL_FACADE. Goes with the swap (6b).
        test: {
          name: "doodl-next",
          globals: true,
          include: ["src/__tests__/facade-parity/**/*.test.ts"],
          // reads the declarations only, the same under either facade: once is enough
          exclude: [...exclude, "src/__tests__/facade-parity/api-diff.test.ts"],
          env: { DOODL_FACADE: "next" },
        },
      },
    ],
  },
});
