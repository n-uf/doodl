"use client";
/**
 * `@n-uf/doodl-notes/react`: the overlay as a React component, for development.
 *
 *   import { DoodlNotes } from "@n-uf/doodl-notes/react";
 *   <DoodlNotes />            // anywhere in the tree, once; renders nothing
 *
 * It loads the overlay with a dynamic `import()` and wraps `mount()` and `unmount()` in an effect, so the overlay
 * never runs on the server and never at build time.
 *
 * Production builds do not include it. The `import()` sits behind `process.env.NODE_ENV !== "production"`, which every
 * bundler replaces with a constant, so the branch (and with it the overlay's chunk) is dead code in a production
 * build: only this wrapper stays (about 0.3 kB). `enabled` (default true) switches the overlay off in development;
 * it cannot switch it on in a production build. To ship it in a staging build, use the script tag (`doodl-notes.js`) or call
 * `mount()` from the main entry yourself.
 *
 * react is an optional peer dependency: the other entries need nothing of it.
 */

import { useEffect, useRef } from "react";
import type { MountOptions, NotesOverlay } from "./overlay";

export interface DoodlNotesProps extends MountOptions {
  /** `false` leaves the overlay off (development builds only; production builds never have it). Default `true`. */
  enabled?: boolean;
  /** `true` puts only a small "Notes" button on the page, and loads the overlay when it is wanted (see `mountLazy`). Default `false`. */
  lazy?: boolean;
}

/** Puts the notes overlay on the page while it is mounted. Renders nothing. The options are `mount()`'s (changing one mounts again; `onChange` and `addons` are the exceptions, and add-ons are read once). */
export function DoodlNotes({ enabled = true, lazy = false, onChange, toggleKey, keys, launcher, position, theme, document, addons }: DoodlNotesProps): null {
  // `onChange` is read when a note is added, so a new function every render does not mount the overlay again.
  const changed = useRef(onChange);
  changed.current = onChange;
  // (The add-ons are read when the overlay is mounted: a new list every render does not mount it again either.)
  const extras = useRef(addons);
  extras.current = addons;
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" && enabled) {
      let overlay: Pick<NotesOverlay, "unmount"> | undefined;
      let cancelled = false;
      const mounter = lazy ? import("./lazy").then(({ mountLazy }) => mountLazy) : import("./overlay").then(({ mount }) => mount);
      void mounter.then((mount) => {
        // (Unmounted, or the options changed, while the overlay was loading.)
        if (cancelled) return;
        overlay = mount({
          ...(toggleKey === undefined ? {} : { toggleKey }),
          ...(keys === undefined ? {} : { keys }),
          ...(launcher === undefined ? {} : { launcher }),
          ...(position === undefined ? {} : { position }),
          ...(theme === undefined ? {} : { theme }),
          ...(document === undefined ? {} : { document }),
          ...(extras.current === undefined ? {} : { addons: extras.current }),
          onChange: (notes) => changed.current?.(notes),
        });
      });
      return () => {
        cancelled = true;
        overlay?.unmount();
      };
    }
    return undefined;
  }, [enabled, lazy, toggleKey, keys, launcher, position, theme, document]);
  return null;
}
