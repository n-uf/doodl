/**
 * `@n-uf/doodl-notes/lazy`: the notes, loaded when they are wanted.
 *
 *   import { mountLazy } from "@n-uf/doodl-notes/lazy";
 *   const notes = mountLazy({ position: "bottom-left" });
 *
 * It puts a small "Notes" button on the page and gets the rest with a dynamic `import()` (see `lazy-core.ts` for when).
 * Importing it reads neither `window` nor `document`; `mountLazy` needs a page, as `mount` does.
 */

import { createLazy } from "./lazy-core";
import type { LazyMountOptions, LazyNotesOverlay } from "./lazy-core";

export type { LazyMountOptions, LazyNotesOverlay } from "./lazy-core";

const load = () => import("./overlay").then(({ mount }) => mount);

/** Put the button on the page. Calling it twice returns the handle already there. */
export function mountLazy(options: LazyMountOptions = {}): LazyNotesOverlay {
  // (The browser and the bundler keep one copy of a module, so asking ahead is all there is to warming up.)
  return createLazy(options, { load, warm: () => void load().catch(() => {}) });
}
