/**
 * A production build of the Vite fixture app with default settings (`<DoodlNotes />`) holds no overlay code: the
 * dynamic `import()` is dead code behind `process.env.NODE_ENV`, so the overlay's chunk is not even emitted. The app
 * imports the package as tsup ships it (`react.mjs`, which loads `index.mjs`).
 * (The same app in development, the Next app (and its `next build`) and the draw checks are in `__e2e__/react.e2e.test.ts`.)
 */
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

const apps = await import(pathToFileURL(join(__dirname, "..", "..", "scripts", "react-apps.mjs")).href);

/** Strings only the overlay has (not `attachShadow`: Next's route announcer uses it). */
const MARKERS: string[] = apps.OVERLAY_MARKERS;

describe("a production build of the Vite fixture", () => {
  it("contains the app and the wrapper, and no overlay code", async () => {
    const built = await apps.buildViteProduction();
    try {
      const js = built.files.filter((file: { path: string }) => file.path.endsWith(".js"));
      // The app's own code is there (the wrapper is what it imported) ...
      expect(js.some((file: { text: string }) => file.text.includes("Vite fixture"))).toBe(true);
      // ... and one script only: no chunk was split off for the overlay.
      expect(js.map((file: { path: string }) => file.path)).toHaveLength(1);
      for (const file of built.files) {
        for (const marker of MARKERS) expect(file.text, `${file.path} holds "${marker}"`).not.toContain(marker);
      }
    } finally {
      await built.close();
    }
  }, 120_000);

  // The control: the grep finds the markers when the overlay is there, so an empty result above means something.
  it("(control) holds the overlay when built for development", async () => {
    const built = await apps.buildViteProduction({ development: true });
    try {
      const all = built.files.map((file: { text: string }) => file.text).join("\n");
      for (const marker of MARKERS) expect(all, marker).toContain(marker);
    } finally {
      await built.close();
    }
  }, 120_000);
});
