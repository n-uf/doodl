import { defineConfig } from "vitest/config";
import e2e from "./vitest.e2e.config";

/**
 * The perf tests only: the e2e tests whose titles start with "perf: " (the idle cost of the animated page, at DPR 1
 * and 2). They time a page that repaints by itself, which a shared CI runner cannot do steadily, so the e2e run skips
 * them unless `DOODL_PERF=1`; this config sets that and selects them.
 *
 * Run with `pnpm --filter @n-uf/doodl-notes test:perf`. The scheduled job `.github/workflows/perf.yml` runs the same
 * command. Setup is the one of `test:e2e` (see `vitest.e2e.config.ts`).
 */
export default defineConfig({
  ...e2e,
  test: {
    ...e2e.test,
    name: "doodl-notes-perf",
    // Only the file that holds them, so no other file's setup starts.
    include: ["src/__e2e__/embed.e2e.test.ts"],
    env: { DOODL_PERF: "1" },
    testNamePattern: "perf: ",
  },
});
